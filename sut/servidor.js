#!/usr/bin/env node
/* ===========================================================================
   ANDÉN LAB  ·  API v2 + Portal web  ·  servidor único para el curso
   DSF-705 Automatización de Pruebas de Software · Universidad Fidélitas

   Cómo se levanta:   node servidor.js
   Portal web:        http://localhost:3000/
   API:               http://localhost:3000/api/v1
   Otro puerto:       PUERTO=8080 node servidor.js

   SIN DEPENDENCIAS. Solo Node.js 18 o superior.
   Todo el estado vive en memoria: se reinicia con POST /api/v1/admin/reiniciar
   o apagando y volviendo a levantar el servidor.

   COMPATIBILIDAD: todos los endpoints de la v1.0.0 siguen existiendo con la
   misma semántica. Lo nuevo son los roles, la bitácora, los usuarios, la
   configuración y el portal.
   =========================================================================== */

'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PUERTO = Number(process.env.PUERTO || 3000);
const BASE = '/api/v1';
const VERSION = '2.0.0';
const AMBIENTE = process.env.AMBIENTE || 'qa';
const DIR_PORTAL = path.join(__dirname, 'portal');

// Reglas de negocio (se citan en clase y ahora son configurables por super_admin)
const CONFIG_BASE = {
  costo_envio: 2500,            // colones
  envio_gratis_desde: 30000,    // monto mínimo para envío gratis sin cupón
  descuento_maximo: 50,         // tope de porcentaje para un cupón nuevo
  limite_validaciones: Number(process.env.LIMITE_PETICIONES || 60) // por minuto
};

/* ─────────────────────────── MATRIZ DE PERMISOS ───────────────────────────
   Esta tabla es el corazón de la versión 2 y es la que se prueba.
   Se expone tal cual en GET /api/v1/roles, de modo que el portal arma el menú
   leyéndola y las pruebas la pueden usar como oráculo.                      */
const ROLES = ['consultor', 'operador', 'admin', 'super_admin', 'auditor'];

const PERMISOS = {
  'productos:leer':    ['consultor', 'operador', 'admin', 'super_admin', 'auditor'],
  'productos:crear':   ['operador', 'admin', 'super_admin'],
  'productos:editar':  ['operador', 'admin', 'super_admin'],
  'productos:borrar':  ['admin', 'super_admin'],

  'cupones:leer':      ['operador', 'admin', 'super_admin', 'auditor'],
  'cupones:crear':     ['operador', 'admin', 'super_admin'],
  'cupones:editar':    ['operador', 'admin', 'super_admin'],
  'cupones:borrar':    ['admin', 'super_admin'],
  'cupones:validar':   ['operador', 'admin', 'super_admin'],

  'pedidos:leer':      ['operador', 'admin', 'super_admin', 'auditor'],
  'pedidos:crear':     ['operador', 'admin', 'super_admin'],
  'pedidos:estado':    ['operador', 'admin', 'super_admin'],
  'pedidos:borrar':    ['admin', 'super_admin'],

  'usuarios:leer':     ['admin', 'super_admin', 'auditor'],
  'usuarios:crear':    ['admin', 'super_admin'],
  'usuarios:editar':   ['admin', 'super_admin'],
  'usuarios:borrar':   ['super_admin'],

  'bitacora:leer':     ['auditor', 'super_admin'],
  'bitacora:exportar': ['auditor', 'super_admin'],

  'config:leer':       ['admin', 'super_admin', 'auditor'],
  'config:editar':     ['super_admin'],

  'ambiente:reiniciar': ['super_admin', 'admin']
};

const DESCRIPCION_ROLES = {
  consultor:   'Solo consulta el catálogo de productos. No ve cupones, pedidos ni usuarios.',
  operador:    'La operación del día a día: catálogo, cupones y pedidos. No borra nada.',
  admin:       'Todo lo del operador, más borrar productos, cupones y pedidos, y administrar usuarios y roles.',
  super_admin: 'Todo, incluida la configuración del negocio y el reinicio del ambiente.',
  auditor:     'Solo lectura de todo el sistema, más acceso exclusivo a la bitácora y a su exportación. No puede escribir nada.'
};

function permisosDe(rol) {
  return Object.keys(PERMISOS).filter(p => PERMISOS[p].includes(rol));
}

// ───────────────────────────── ESTADO EN MEMORIA ─────────────────────────────
let db, config, secuencias, sesiones, contadorPeticiones, idempotencia;

function semilla() {
  secuencias = { producto: 106, cupon: 205, pedido: 301, bitacora: 0 };
  contadorPeticiones = new Map();
  idempotencia = new Map();
  config = Object.assign({}, CONFIG_BASE);
  // Las sesiones abiertas SOBREVIVEN al reinicio: se restauran los datos, no las credenciales.
  if (!sesiones) sesiones = new Map();

  db = {
    usuarios: [
      { usuario: 'consultor_qa', clave: 'Consulta#2026', rol: 'consultor',   nombre: 'Marta Vega',   activo: true, creado_en: '2026-01-15T08:00:00.000Z' },
      { usuario: 'usuario_qa',   clave: 'Qa#2026',       rol: 'operador',    nombre: 'Ana Rojas',    activo: true, creado_en: '2026-01-15T08:00:00.000Z' },
      { usuario: 'admin_qa',     clave: 'Admin#2026',    rol: 'admin',       nombre: 'Luis Mora',    activo: true, creado_en: '2026-01-15T08:00:00.000Z' },
      { usuario: 'super_qa',     clave: 'Super#2026',    rol: 'super_admin', nombre: 'Rita Campos',  activo: true, creado_en: '2026-01-15T08:00:00.000Z' },
      { usuario: 'auditor_qa',   clave: 'Audita#2026',   rol: 'auditor',     nombre: 'Pablo Jiménez',activo: true, creado_en: '2026-01-15T08:00:00.000Z' },
      { usuario: 'bloqueado_qa', clave: 'Bloqueo#2026',  rol: 'operador',    nombre: 'Sofía Ulate',  activo: false, creado_en: '2026-02-01T08:00:00.000Z' }
    ],
    productos: [
      { id: 'PRD-101', sku: 'arroz-1kg',        nombre: 'Arroz 1 kg',            categoria: 'abarrotes', precio: 1500, inventario: 50, activo: true },
      { id: 'PRD-102', sku: 'frijol-900g',      nombre: 'Frijol negro 900 g',    categoria: 'abarrotes', precio: 1800, inventario: 40, activo: true },
      { id: 'PRD-103', sku: 'leche-1l',         nombre: 'Leche entera 1 L',      categoria: 'lacteos',   precio: 1200, inventario: 60, activo: true },
      { id: 'PRD-104', sku: 'acetaminofen-500', nombre: 'Acetaminofén 500 mg',   categoria: 'farmacia',  precio: 2300, inventario: 25, activo: true },
      { id: 'PRD-105', sku: 'jabon-barra',      nombre: 'Jabón en barra',        categoria: 'limpieza',  precio: 900,  inventario: 0,  activo: true },
      { id: 'PRD-106', sku: 'cafe-500g',        nombre: 'Café molido 500 g',     categoria: 'abarrotes', precio: 4200, inventario: 15, activo: false }
    ],
    cupones: [
      { id: 'CUP-201', codigo: 'DESC20',    porcentaje: 20, envio_gratis: true,  monto_minimo: 10000, vence: '2027-12-31', usos: 0, usos_max: 100, comercio: 'anden',          activo: true },
      { id: 'CUP-202', codigo: 'DESC10',    porcentaje: 10, envio_gratis: false, monto_minimo: 5000,  vence: '2027-12-31', usos: 3, usos_max: 100, comercio: 'anden',          activo: true },
      { id: 'CUP-203', codigo: 'VIEJO10',   porcentaje: 10, envio_gratis: false, monto_minimo: 0,     vence: '2025-12-31', usos: 0, usos_max: 100, comercio: 'anden',          activo: true },
      { id: 'CUP-204', codigo: 'USADO50',   porcentaje: 50, envio_gratis: true,  monto_minimo: 0,     vence: '2027-12-31', usos: 1, usos_max: 1,   comercio: 'anden',          activo: true },
      { id: 'CUP-205', codigo: 'OTROCOM15', porcentaje: 15, envio_gratis: false, monto_minimo: 0,     vence: '2027-12-31', usos: 0, usos_max: 50,  comercio: 'otro_comercio', activo: true },
      { id: 'CUP-206', codigo: 'INACTIVO5', porcentaje: 5,  envio_gratis: false, monto_minimo: 0,     vence: '2027-12-31', usos: 0, usos_max: 100, comercio: 'anden',          activo: false }
    ],
    pedidos: [
      {
        id: 'PED-301', usuario: 'usuario_qa', estado: 'entregado',
        items: [{ sku: 'arroz-1kg', cantidad: 2, precio_unitario: 1500, subtotal: 3000 }],
        cupon: null, monto: 3000, descuento: 0, costo_envio: 2500, total: 5500,
        creado_en: '2026-09-01T10:00:00.000Z'
      }
    ],
    bitacora: []
  };
  anotar({ usuario: 'sistema', rol: 'sistema', accion: 'ambiente.reiniciar', recurso: '-', detalle: 'Estado base cargado' });
}

// ───────────────────────────── UTILIDADES ─────────────────────────────
const nuevoId = (tipo, prefijo) => `${prefijo}-${++secuencias[tipo]}`;
const ahora = () => new Date().toISOString();
const redondear = (n) => Math.round(n);
const esEnteroPositivo = (v) => Number.isInteger(v) && v > 0;

function anotar({ usuario, rol, accion, recurso, detalle, peticion }) {
  const linea = {
    id: 'BIT-' + String(++secuencias.bitacora).padStart(5, '0'),
    ts: ahora(),
    usuario: usuario || 'anonimo',
    rol: rol || '-',
    accion, recurso: recurso || '-',
    detalle: detalle || '',
    peticion: peticion || '-'
  };
  db.bitacora.push(linea);
  if (db.bitacora.length > 2000) db.bitacora.shift();
  return linea;
}

function registrar(datos) {
  // Registro ESTRUCTURADO clave=valor (Unidad 6, tema 3).
  const linea = Object.entries(datos)
    .map(([k, v]) => `${k}=${typeof v === 'string' && v.includes(' ') ? JSON.stringify(v) : v}`)
    .join(' ');
  console.log(linea);
}

function responder(ctx, estado, cuerpo, encabezados = {}) {
  const { res, req, idPeticion, inicio } = ctx;
  const base = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Request-Id': idPeticion,
    'X-Api-Version': VERSION,
    'X-Ambiente': AMBIENTE,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': 'X-Request-Id, X-Api-Version, X-Ambiente, Location, X-Idempotencia',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS',
    'Cache-Control': 'no-store'
  };
  const finales = Object.assign(base, encabezados);
  const texto = cuerpo === undefined || cuerpo === null ? '' :
    (typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo, null, 2));
  if (!texto) delete finales['Content-Type'];

  registrar({
    ts: ahora(), peticion: idPeticion, metodo: req.method,
    ruta: req.url.split('?')[0], estado, ms: Date.now() - inicio
  });

  if (req.method === 'HEAD') {
    finales['Content-Length'] = Buffer.byteLength(texto);
    res.writeHead(estado, finales);
    return res.end();
  }
  res.writeHead(estado, finales);
  res.end(texto);
}

function error(ctx, estado, codigo, mensaje, detalle) {
  const cuerpo = { error: { codigo, mensaje, estado, peticion: ctx.idPeticion } };
  if (detalle) cuerpo.error.detalle = detalle;
  return responder(ctx, estado, cuerpo);
}

semilla();   // carga el estado base al arrancar (usa ahora() y anotar(), ya definidos)

// ───────────────────────────── AUTENTICACIÓN Y PERMISOS ─────────────────────
function autenticar(ctx) {
  const cabecera = ctx.req.headers['authorization'] || '';
  if (!cabecera.startsWith('Bearer ')) {
    error(ctx, 401, 'NO_AUTENTICADO', 'Falta el encabezado Authorization con un token Bearer.');
    return null;
  }
  const token = cabecera.slice(7).trim();
  const sesion = sesiones.get(token);
  if (!sesion) {
    error(ctx, 401, 'TOKEN_INVALIDO', 'El token no existe o ya expiró. Vuelva a autenticarse.');
    return null;
  }
  if (Date.now() > sesion.expira) {
    sesiones.delete(token);
    error(ctx, 401, 'TOKEN_EXPIRADO', 'El token expiró. Vuelva a autenticarse.');
    return null;
  }
  return sesion;
}

/* Compatibilidad con la v1: exigirRol sigue existiendo. */
function exigirRol(ctx, sesion, rol) {
  if (sesion.rol !== rol) {
    error(ctx, 403, 'SIN_PERMISO',
      `Su rol es "${sesion.rol}" y esta operación exige el rol "${rol}".`);
    return false;
  }
  return true;
}

function exigirPermiso(ctx, sesion, permiso) {
  const permitidos = PERMISOS[permiso] || [];
  if (!permitidos.includes(sesion.rol)) {
    anotar({ usuario: sesion.usuario, rol: sesion.rol, accion: 'permiso.denegado',
             recurso: permiso, detalle: `Intento rechazado`, peticion: ctx.idPeticion });
    error(ctx, 403, 'SIN_PERMISO',
      `Su rol es "${sesion.rol}" y esta operación exige el permiso "${permiso}". ` +
      `Lo tienen: ${permitidos.join(', ')}.`, { permiso, rol: sesion.rol, roles_con_permiso: permitidos });
    return false;
  }
  return true;
}

// ───────────────────────────── VALIDACIÓN ─────────────────────────────
function validarCampos(cuerpo, reglas) {
  const fallos = [];
  for (const [campo, r] of Object.entries(reglas)) {
    const v = cuerpo ? cuerpo[campo] : undefined;
    if (v === undefined || v === null || v === '') {
      if (r.requerido) fallos.push({ campo, problema: 'es obligatorio' });
      continue;
    }
    if (r.tipo === 'numero' && typeof v !== 'number') {
      fallos.push({ campo, problema: 'debe ser numérico' }); continue;
    }
    if (r.tipo === 'texto' && typeof v !== 'string') {
      fallos.push({ campo, problema: 'debe ser texto' }); continue;
    }
    if (r.tipo === 'booleano' && typeof v !== 'boolean') {
      fallos.push({ campo, problema: 'debe ser booleano' }); continue;
    }
    if (r.tipo === 'lista' && !Array.isArray(v)) {
      fallos.push({ campo, problema: 'debe ser una lista' }); continue;
    }
    if (r.min !== undefined && typeof v === 'number' && v < r.min) {
      fallos.push({ campo, problema: `debe ser mayor o igual a ${r.min}` });
    }
    if (r.max !== undefined && typeof v === 'number' && v > r.max) {
      fallos.push({ campo, problema: `debe ser menor o igual a ${r.max}` });
    }
    if (r.minimo_largo !== undefined && typeof v === 'string' && v.length < r.minimo_largo) {
      fallos.push({ campo, problema: `debe tener al menos ${r.minimo_largo} caracteres` });
    }
    if (r.valores && !r.valores.includes(v)) {
      fallos.push({ campo, problema: `debe ser uno de: ${r.valores.join(', ')}` });
    }
  }
  return fallos;
}

// ───────────────────────────── CÁLCULO DE CUPONES ─────────────────────────────
function calcularCupon(cupon, monto, envio) {
  const descuento = redondear(monto * cupon.porcentaje / 100);
  const derechoEnvioGratis = cupon.envio_gratis || monto >= config.envio_gratis_desde;
  // El envío sale gratis cuando hay derecho, se haya pedido o no: así POST /cupones/validar
  // y POST /pedidos calculan lo mismo para el mismo cupón.
  const costo_envio = derechoEnvioGratis ? 0 : config.costo_envio;
  return { descuento, costo_envio, total: monto - descuento + costo_envio, derechoEnvioGratis };
}

// ───────────────────────────── MANEJADORES ─────────────────────────────
const manejadores = {};

// ---------- salud e información ----------
manejadores['GET ' + BASE + '/salud'] = (ctx) =>
  responder(ctx, 200, {
    estado: 'ok', version: VERSION, ambiente: AMBIENTE, hora: ahora(),
    recursos: {
      productos: db.productos.length, cupones: db.cupones.length,
      pedidos: db.pedidos.length, usuarios: db.usuarios.length, bitacora: db.bitacora.length
    }
  });

manejadores['GET ' + BASE + '/roles'] = (ctx) =>
  responder(ctx, 200, {
    datos: ROLES.map(r => ({
      rol: r, descripcion: DESCRIPCION_ROLES[r], permisos: permisosDe(r), total_permisos: permisosDe(r).length
    })),
    permisos_disponibles: Object.keys(PERMISOS),
    matriz: PERMISOS,
    total: ROLES.length
  });

// ---------- autenticación ----------
manejadores['POST ' + BASE + '/auth/login'] = (ctx) => {
  const fallos = validarCampos(ctx.cuerpo, {
    usuario: { requerido: true, tipo: 'texto' },
    clave: { requerido: true, tipo: 'texto' }
  });
  if (fallos.length) return error(ctx, 400, 'PETICION_INVALIDA', 'La petición está mal formada.', fallos);

  const u = db.usuarios.find(x => x.usuario === ctx.cuerpo.usuario && x.clave === ctx.cuerpo.clave);
  if (!u) {
    anotar({ usuario: ctx.cuerpo.usuario, rol: '-', accion: 'auth.fallido', recurso: 'login',
             detalle: 'Credenciales incorrectas', peticion: ctx.idPeticion });
    return error(ctx, 401, 'CREDENCIALES_INVALIDAS', 'Usuario o clave incorrectos.');
  }
  if (!u.activo) {
    anotar({ usuario: u.usuario, rol: u.rol, accion: 'auth.bloqueado', recurso: 'login',
             detalle: 'Usuario desactivado', peticion: ctx.idPeticion });
    return error(ctx, 403, 'USUARIO_BLOQUEADO',
      'Esta cuenta está desactivada. Comuníquese con un administrador.');
  }

  const token = crypto.randomBytes(24).toString('hex');
  const expira = Date.now() + 60 * 60 * 1000;
  sesiones.set(token, { usuario: u.usuario, rol: u.rol, nombre: u.nombre, expira });
  anotar({ usuario: u.usuario, rol: u.rol, accion: 'auth.login', recurso: 'sesion',
           detalle: 'Sesión abierta', peticion: ctx.idPeticion });
  return responder(ctx, 200, {
    token, tipo: 'Bearer', expira_en: 3600,
    usuario: u.usuario, rol: u.rol, nombre: u.nombre, permisos: permisosDe(u.rol)
  });
};

manejadores['POST ' + BASE + '/auth/logout'] = (ctx) => {
  const cabecera = ctx.req.headers['authorization'] || '';
  if (cabecera.startsWith('Bearer ')) {
    const t = cabecera.slice(7).trim();
    const s = sesiones.get(t);
    if (s) anotar({ usuario: s.usuario, rol: s.rol, accion: 'auth.logout', recurso: 'sesion',
                    detalle: 'Sesión cerrada', peticion: ctx.idPeticion });
    sesiones.delete(t);
  }
  return responder(ctx, 204, null);
};

manejadores['GET ' + BASE + '/auth/yo'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  const u = db.usuarios.find(x => x.usuario === s.usuario);
  return responder(ctx, 200, {
    usuario: s.usuario, rol: s.rol, nombre: s.nombre,
    activo: u ? u.activo : true,
    permisos: permisosDe(s.rol),
    descripcion_rol: DESCRIPCION_ROLES[s.rol],
    expira_en: Math.max(0, Math.round((s.expira - Date.now()) / 1000))
  });
};

// ---------- productos ----------
manejadores['GET ' + BASE + '/productos'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'productos:leer')) return;
  const q = ctx.consulta;
  let lista = db.productos.slice();

  if (q.get('categoria')) lista = lista.filter(p => p.categoria === q.get('categoria'));
  if (q.get('q')) {
    const t = q.get('q').toLowerCase();
    lista = lista.filter(p => p.nombre.toLowerCase().includes(t) || p.sku.toLowerCase().includes(t));
  }
  if (q.get('activo')) lista = lista.filter(p => String(p.activo) === q.get('activo'));
  const orden = q.get('orden');
  if (orden) {
    const desc = orden.startsWith('-');
    const campo = desc ? orden.slice(1) : orden;
    if (['nombre', 'precio', 'inventario', 'sku', 'categoria'].includes(campo)) {
      lista.sort((a, b) => (a[campo] > b[campo] ? 1 : a[campo] < b[campo] ? -1 : 0) * (desc ? -1 : 1));
    }
  }

  const pagina = Math.max(1, Number(q.get('pagina') || 1));
  const limite = Math.min(100, Math.max(1, Number(q.get('limite') || 10)));
  const total = lista.length;
  const datos = lista.slice((pagina - 1) * limite, pagina * limite);

  return responder(ctx, 200, {
    datos, pagina, limite, total, total_paginas: Math.max(1, Math.ceil(total / limite))
  });
};

manejadores['GET ' + BASE + '/productos/:id'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'productos:leer')) return;
  const p = db.productos.find(x => x.id === ctx.params.id || x.sku === ctx.params.id);
  if (!p) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el producto "${ctx.params.id}".`);
  return responder(ctx, 200, p);
};

manejadores['POST ' + BASE + '/productos'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'productos:crear')) return;
  const fallos = validarCampos(ctx.cuerpo, {
    sku: { requerido: true, tipo: 'texto' },
    nombre: { requerido: true, tipo: 'texto', minimo_largo: 3 },
    categoria: { requerido: true, tipo: 'texto', valores: ['abarrotes', 'lacteos', 'farmacia', 'limpieza'] },
    precio: { requerido: true, tipo: 'numero', min: 1 },
    inventario: { requerido: true, tipo: 'numero', min: 0 }
  });
  if (fallos.length) return error(ctx, 400, 'PETICION_INVALIDA', 'La petición está mal formada.', fallos);

  if (db.productos.some(p => p.sku === ctx.cuerpo.sku))
    return error(ctx, 409, 'SKU_DUPLICADO', `Ya existe un producto con el sku "${ctx.cuerpo.sku}".`);
  if (!Number.isInteger(ctx.cuerpo.inventario))
    return error(ctx, 422, 'INVENTARIO_NO_ENTERO', 'El inventario debe ser un número entero de unidades.');

  const p = {
    id: nuevoId('producto', 'PRD'),
    sku: ctx.cuerpo.sku, nombre: ctx.cuerpo.nombre, categoria: ctx.cuerpo.categoria,
    precio: ctx.cuerpo.precio, inventario: ctx.cuerpo.inventario,
    activo: ctx.cuerpo.activo === undefined ? true : !!ctx.cuerpo.activo
  };
  db.productos.push(p);
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'producto.crear', recurso: p.id,
           detalle: `${p.sku} · ${p.nombre}`, peticion: ctx.idPeticion });
  return responder(ctx, 201, p, { Location: `${BASE}/productos/${p.id}` });
};

manejadores['PUT ' + BASE + '/productos/:id'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'productos:editar')) return;
  const i = db.productos.findIndex(x => x.id === ctx.params.id);
  if (i === -1) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el producto "${ctx.params.id}".`);

  const fallos = validarCampos(ctx.cuerpo, {
    sku: { requerido: true, tipo: 'texto' },
    nombre: { requerido: true, tipo: 'texto', minimo_largo: 3 },
    categoria: { requerido: true, tipo: 'texto', valores: ['abarrotes', 'lacteos', 'farmacia', 'limpieza'] },
    precio: { requerido: true, tipo: 'numero', min: 1 },
    inventario: { requerido: true, tipo: 'numero', min: 0 }
  });
  if (fallos.length) return error(ctx, 400, 'PETICION_INVALIDA', 'PUT reemplaza el recurso completo: todos los campos son obligatorios.', fallos);

  const duplicado = db.productos.find(p => p.sku === ctx.cuerpo.sku && p.id !== ctx.params.id);
  if (duplicado) return error(ctx, 409, 'SKU_DUPLICADO', `El sku "${ctx.cuerpo.sku}" ya pertenece a otro producto.`);

  db.productos[i] = {
    id: ctx.params.id, sku: ctx.cuerpo.sku, nombre: ctx.cuerpo.nombre,
    categoria: ctx.cuerpo.categoria, precio: ctx.cuerpo.precio,
    inventario: ctx.cuerpo.inventario,
    activo: ctx.cuerpo.activo === undefined ? true : !!ctx.cuerpo.activo
  };
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'producto.reemplazar', recurso: ctx.params.id,
           detalle: ctx.cuerpo.nombre, peticion: ctx.idPeticion });
  return responder(ctx, 200, db.productos[i]);
};

manejadores['PATCH ' + BASE + '/productos/:id'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'productos:editar')) return;
  const p = db.productos.find(x => x.id === ctx.params.id);
  if (!p) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el producto "${ctx.params.id}".`);
  if (!ctx.cuerpo || Object.keys(ctx.cuerpo).length === 0)
    return error(ctx, 400, 'PETICION_INVALIDA', 'PATCH necesita al menos un campo que modificar.');

  const permitidos = ['nombre', 'categoria', 'precio', 'inventario', 'activo'];
  for (const k of Object.keys(ctx.cuerpo)) {
    if (!permitidos.includes(k))
      return error(ctx, 422, 'CAMPO_NO_MODIFICABLE', `El campo "${k}" no se puede modificar con PATCH.`);
  }
  if (ctx.cuerpo.precio !== undefined && ctx.cuerpo.precio < 1)
    return error(ctx, 422, 'PRECIO_INVALIDO', 'El precio debe ser mayor que cero.');

  Object.assign(p, ctx.cuerpo);
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'producto.modificar', recurso: p.id,
           detalle: Object.keys(ctx.cuerpo).join(','), peticion: ctx.idPeticion });
  return responder(ctx, 200, p);
};

manejadores['DELETE ' + BASE + '/productos/:id'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'productos:borrar')) return;
  const i = db.productos.findIndex(x => x.id === ctx.params.id);
  if (i === -1) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el producto "${ctx.params.id}".`);
  const borrado = db.productos.splice(i, 1)[0];
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'producto.borrar', recurso: borrado.id,
           detalle: `${borrado.sku} · ${borrado.nombre}`, peticion: ctx.idPeticion });
  return responder(ctx, 204, null);
};

// ---------- cupones ----------
manejadores['GET ' + BASE + '/cupones'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'cupones:leer')) return;
  const todos = ctx.consulta.get('todos') === 'true';
  const lista = todos ? db.cupones.slice() : db.cupones.filter(c => c.comercio === 'anden');
  return responder(ctx, 200, { datos: lista, total: lista.length });
};

manejadores['GET ' + BASE + '/cupones/:id'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'cupones:leer')) return;
  const c = db.cupones.find(x => x.id === ctx.params.id || x.codigo === ctx.params.id);
  if (!c) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el cupón "${ctx.params.id}".`);
  return responder(ctx, 200, c);
};

manejadores['POST ' + BASE + '/cupones'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'cupones:crear')) return;
  const fallos = validarCampos(ctx.cuerpo, {
    codigo: { requerido: true, tipo: 'texto', minimo_largo: 4 },
    porcentaje: { requerido: true, tipo: 'numero', min: 1 },
    vence: { requerido: true, tipo: 'texto' },
    monto_minimo: { requerido: false, tipo: 'numero', min: 0 },
    usos_max: { requerido: false, tipo: 'numero', min: 1 },
    envio_gratis: { requerido: false, tipo: 'booleano' }
  });
  if (fallos.length) return error(ctx, 400, 'PETICION_INVALIDA', 'La petición está mal formada.', fallos);

  if (ctx.cuerpo.porcentaje > 100)
    return error(ctx, 422, 'PORCENTAJE_INVALIDO', 'El porcentaje de descuento no puede superar 100.');
  if (ctx.cuerpo.porcentaje > config.descuento_maximo)
    return error(ctx, 422, 'DESCUENTO_SOBRE_EL_TOPE',
      `La configuración del negocio fija un descuento máximo de ${config.descuento_maximo} %. ` +
      `Un super_admin puede cambiarlo en PUT ${BASE}/config.`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ctx.cuerpo.vence))
    return error(ctx, 422, 'FECHA_INVALIDA', 'La fecha de vencimiento debe tener el formato AAAA-MM-DD.');
  if (db.cupones.some(c => c.codigo === ctx.cuerpo.codigo))
    return error(ctx, 409, 'CODIGO_DUPLICADO', `Ya existe un cupón con el código "${ctx.cuerpo.codigo}".`);

  const c = {
    id: nuevoId('cupon', 'CUP'),
    codigo: ctx.cuerpo.codigo,
    porcentaje: ctx.cuerpo.porcentaje,
    envio_gratis: !!ctx.cuerpo.envio_gratis,
    monto_minimo: ctx.cuerpo.monto_minimo || 0,
    vence: ctx.cuerpo.vence,
    usos: 0,
    usos_max: ctx.cuerpo.usos_max || 100,
    comercio: 'anden',
    activo: true
  };
  db.cupones.push(c);
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'cupon.crear', recurso: c.id,
           detalle: `${c.codigo} · ${c.porcentaje} %`, peticion: ctx.idPeticion });
  return responder(ctx, 201, c, { Location: `${BASE}/cupones/${c.id}` });
};

manejadores['PUT ' + BASE + '/cupones/:id'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'cupones:editar')) return;
  const i = db.cupones.findIndex(x => x.id === ctx.params.id);
  if (i === -1) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el cupón "${ctx.params.id}".`);

  const fallos = validarCampos(ctx.cuerpo, {
    codigo: { requerido: true, tipo: 'texto' },
    porcentaje: { requerido: true, tipo: 'numero', min: 1 },
    vence: { requerido: true, tipo: 'texto' }
  });
  if (fallos.length) return error(ctx, 400, 'PETICION_INVALIDA', 'PUT reemplaza el recurso completo.', fallos);
  if (ctx.cuerpo.porcentaje > 100)
    return error(ctx, 422, 'PORCENTAJE_INVALIDO', 'El porcentaje de descuento no puede superar 100.');

  const anterior = db.cupones[i];
  db.cupones[i] = Object.assign({}, anterior, {
    codigo: ctx.cuerpo.codigo,
    porcentaje: ctx.cuerpo.porcentaje,
    vence: ctx.cuerpo.vence,
    envio_gratis: ctx.cuerpo.envio_gratis === undefined ? anterior.envio_gratis : !!ctx.cuerpo.envio_gratis,
    monto_minimo: ctx.cuerpo.monto_minimo === undefined ? anterior.monto_minimo : ctx.cuerpo.monto_minimo,
    usos_max: ctx.cuerpo.usos_max === undefined ? anterior.usos_max : ctx.cuerpo.usos_max,
    activo: ctx.cuerpo.activo === undefined ? anterior.activo : !!ctx.cuerpo.activo
  });
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'cupon.reemplazar', recurso: ctx.params.id,
           detalle: ctx.cuerpo.codigo, peticion: ctx.idPeticion });
  return responder(ctx, 200, db.cupones[i]);
};

manejadores['DELETE ' + BASE + '/cupones/:id'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'cupones:borrar')) return;
  const i = db.cupones.findIndex(x => x.id === ctx.params.id);
  if (i === -1) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el cupón "${ctx.params.id}".`);
  const borrado = db.cupones.splice(i, 1)[0];
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'cupon.borrar', recurso: borrado.id,
           detalle: borrado.codigo, peticion: ctx.idPeticion });
  return responder(ctx, 204, null);
};

// ---------- LA OPERACIÓN DE NEGOCIO: validar cupón ----------
manejadores['POST ' + BASE + '/cupones/validar'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'cupones:validar')) return;

  const clave = s.usuario;
  const minuto = Math.floor(Date.now() / 60000);
  const reg = contadorPeticiones.get(clave);
  if (!reg || reg.minuto !== minuto) contadorPeticiones.set(clave, { minuto, n: 1 });
  else {
    reg.n++;
    if (reg.n > config.limite_validaciones)
      return error(ctx, 429, 'DEMASIADAS_PETICIONES',
        `Se superó el límite de ${config.limite_validaciones} validaciones por minuto.`);
  }

  const fallos = validarCampos(ctx.cuerpo, {
    codigo: { requerido: true, tipo: 'texto' },
    monto: { requerido: true, tipo: 'numero', min: 1 },
    envio: { requerido: true, tipo: 'texto', valores: ['gratis', 'normal'] }
  });
  if (fallos.length) return error(ctx, 400, 'PETICION_INVALIDA', 'La petición está mal formada.', fallos);

  const c = db.cupones.find(x => x.codigo === ctx.cuerpo.codigo);
  if (!c) return error(ctx, 404, 'CUPON_NO_EXISTE', `El cupón "${ctx.cuerpo.codigo}" no existe.`);
  if (c.comercio !== 'anden')
    return error(ctx, 403, 'CUPON_DE_OTRO_COMERCIO', 'Este cupón pertenece a otro comercio y no se puede aplicar aquí.');
  if (!c.activo)
    return error(ctx, 409, 'CUPON_INACTIVO', 'El cupón está desactivado.');
  if (c.vence < ahora().slice(0, 10))
    return error(ctx, 409, 'CUPON_VENCIDO', `El cupón venció el ${c.vence}.`);
  if (c.usos >= c.usos_max)
    return error(ctx, 409, 'CUPON_AGOTADO', `El cupón ya se usó ${c.usos} de ${c.usos_max} veces.`);
  if (ctx.cuerpo.monto < c.monto_minimo)
    return error(ctx, 422, 'MONTO_INSUFICIENTE',
      `Este cupón exige un monto mínimo de ${c.monto_minimo}; se recibió ${ctx.cuerpo.monto}.`);

  const calc = calcularCupon(c, ctx.cuerpo.monto, ctx.cuerpo.envio);
  if (ctx.cuerpo.envio === 'gratis' && !calc.derechoEnvioGratis)
    return error(ctx, 422, 'SIN_DERECHO_ENVIO_GRATIS',
      `El envío gratis exige un cupón que lo incluya o un monto mínimo de ${config.envio_gratis_desde}.`);

  return responder(ctx, 200, {
    codigo: c.codigo, porcentaje: c.porcentaje, monto: ctx.cuerpo.monto,
    descuento: calc.descuento, costo_envio: calc.costo_envio, total: calc.total,
    envio: ctx.cuerpo.envio, mensaje: 'cupón aplicado'
  });
};

// ---------- pedidos ----------
manejadores['GET ' + BASE + '/pedidos'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'pedidos:leer')) return;
  const q = ctx.consulta;
  let lista = db.pedidos.slice();
  if (q.get('estado')) lista = lista.filter(p => p.estado === q.get('estado'));
  if (q.get('usuario')) lista = lista.filter(p => p.usuario === q.get('usuario'));
  const pagina = Math.max(1, Number(q.get('pagina') || 1));
  const limite = Math.min(100, Math.max(1, Number(q.get('limite') || 50)));
  const total = lista.length;
  const datos = lista.slice((pagina - 1) * limite, pagina * limite);
  return responder(ctx, 200, { datos, pagina, limite, total,
    total_paginas: Math.max(1, Math.ceil(total / limite)) });
};

manejadores['GET ' + BASE + '/pedidos/:id'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'pedidos:leer')) return;
  const p = db.pedidos.find(x => x.id === ctx.params.id);
  if (!p) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el pedido "${ctx.params.id}".`);
  return responder(ctx, 200, p);
};

manejadores['POST ' + BASE + '/pedidos'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'pedidos:crear')) return;

  const llave = ctx.req.headers['idempotency-key'];
  if (llave && idempotencia.has(llave)) {
    const guardado = idempotencia.get(llave);
    return responder(ctx, 200, guardado, { 'X-Idempotencia': 'repetida' });
  }

  const fallos = validarCampos(ctx.cuerpo, { items: { requerido: true, tipo: 'lista' } });
  if (fallos.length) return error(ctx, 400, 'PETICION_INVALIDA', 'La petición está mal formada.', fallos);
  if (ctx.cuerpo.items.length === 0)
    return error(ctx, 422, 'PEDIDO_SIN_ITEMS', 'Un pedido debe tener al menos un ítem.');

  const detalle = [];
  let monto = 0;
  for (const it of ctx.cuerpo.items) {
    if (!it || typeof it.sku !== 'string' || !esEnteroPositivo(it.cantidad))
      return error(ctx, 400, 'ITEM_INVALIDO', 'Cada ítem necesita "sku" (texto) y "cantidad" (entero positivo).');
    const prod = db.productos.find(p => p.sku === it.sku);
    if (!prod) return error(ctx, 404, 'PRODUCTO_NO_EXISTE', `El producto "${it.sku}" no existe.`);
    if (!prod.activo) return error(ctx, 409, 'PRODUCTO_INACTIVO', `El producto "${it.sku}" no está disponible.`);
    if (prod.inventario < it.cantidad)
      return error(ctx, 409, 'INVENTARIO_INSUFICIENTE',
        `Solo quedan ${prod.inventario} unidades de "${it.sku}" y se pidieron ${it.cantidad}.`);
    const subtotal = prod.precio * it.cantidad;
    monto += subtotal;
    detalle.push({ sku: prod.sku, cantidad: it.cantidad, precio_unitario: prod.precio, subtotal });
  }

  let descuento = 0, costo_envio = monto >= config.envio_gratis_desde ? 0 : config.costo_envio, codigoCupon = null;
  if (ctx.cuerpo.cupon) {
    const c = db.cupones.find(x => x.codigo === ctx.cuerpo.cupon);
    if (!c) return error(ctx, 404, 'CUPON_NO_EXISTE', `El cupón "${ctx.cuerpo.cupon}" no existe.`);
    if (c.comercio !== 'anden')
      return error(ctx, 403, 'CUPON_DE_OTRO_COMERCIO', 'Este cupón pertenece a otro comercio.');
    if (!c.activo) return error(ctx, 409, 'CUPON_INACTIVO', 'El cupón está desactivado.');
    if (c.vence < ahora().slice(0, 10))
      return error(ctx, 409, 'CUPON_VENCIDO', `El cupón venció el ${c.vence}.`);
    if (c.usos >= c.usos_max)
      return error(ctx, 409, 'CUPON_AGOTADO', 'El cupón ya alcanzó su máximo de usos.');
    if (monto < c.monto_minimo)
      return error(ctx, 422, 'MONTO_INSUFICIENTE', `Este cupón exige un monto mínimo de ${c.monto_minimo}.`);
    descuento = redondear(monto * c.porcentaje / 100);
    if (c.envio_gratis) costo_envio = 0;
    c.usos++;
    codigoCupon = c.codigo;
  }

  for (const d of detalle) {
    db.productos.find(p => p.sku === d.sku).inventario -= d.cantidad;
  }

  const pedido = {
    id: nuevoId('pedido', 'PED'),
    usuario: s.usuario, estado: 'creado', items: detalle, cupon: codigoCupon,
    monto, descuento, costo_envio, total: monto - descuento + costo_envio,
    creado_en: ahora()
  };
  db.pedidos.push(pedido);
  if (llave) idempotencia.set(llave, pedido);
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'pedido.crear', recurso: pedido.id,
           detalle: `${detalle.length} ítems · total ${pedido.total}`, peticion: ctx.idPeticion });

  return responder(ctx, 201, pedido, { Location: `${BASE}/pedidos/${pedido.id}` });
};

const TRANSICIONES = {
  creado: ['confirmado', 'cancelado'],
  confirmado: ['enviado', 'cancelado'],
  enviado: ['entregado'],
  entregado: [],
  cancelado: []
};

manejadores['PUT ' + BASE + '/pedidos/:id/estado'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'pedidos:estado')) return;
  const p = db.pedidos.find(x => x.id === ctx.params.id);
  if (!p) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el pedido "${ctx.params.id}".`);

  const fallos = validarCampos(ctx.cuerpo, {
    estado: { requerido: true, tipo: 'texto', valores: Object.keys(TRANSICIONES) }
  });
  if (fallos.length) return error(ctx, 400, 'PETICION_INVALIDA', 'La petición está mal formada.', fallos);

  const permitidos = TRANSICIONES[p.estado];
  if (!permitidos.includes(ctx.cuerpo.estado))
    return error(ctx, 409, 'TRANSICION_INVALIDA',
      `Un pedido en estado "${p.estado}" solo puede pasar a: ${permitidos.length ? permitidos.join(', ') : '(ninguno, es un estado final)'}.`);

  if (ctx.cuerpo.estado === 'cancelado') {
    for (const it of p.items) {
      const prod = db.productos.find(x => x.sku === it.sku);
      if (prod) prod.inventario += it.cantidad;
    }
  }
  const anteriorEstado = p.estado;
  p.estado = ctx.cuerpo.estado;
  p.actualizado_en = ahora();
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'pedido.estado', recurso: p.id,
           detalle: `${anteriorEstado} → ${p.estado}`, peticion: ctx.idPeticion });
  return responder(ctx, 200, p);
};

manejadores['DELETE ' + BASE + '/pedidos/:id'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'pedidos:borrar')) return;
  const i = db.pedidos.findIndex(x => x.id === ctx.params.id);
  if (i === -1) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el pedido "${ctx.params.id}".`);
  const borrado = db.pedidos.splice(i, 1)[0];
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'pedido.borrar', recurso: borrado.id,
           detalle: `total ${borrado.total}`, peticion: ctx.idPeticion });
  return responder(ctx, 204, null);
};

// ---------- usuarios y roles ----------
const sinClave = (u) => ({ usuario: u.usuario, nombre: u.nombre, rol: u.rol, activo: u.activo, creado_en: u.creado_en });

manejadores['GET ' + BASE + '/usuarios'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'usuarios:leer')) return;
  let lista = db.usuarios.map(sinClave);
  if (ctx.consulta.get('rol')) lista = lista.filter(u => u.rol === ctx.consulta.get('rol'));
  if (ctx.consulta.get('activo')) lista = lista.filter(u => String(u.activo) === ctx.consulta.get('activo'));
  return responder(ctx, 200, { datos: lista, total: lista.length });
};

manejadores['GET ' + BASE + '/usuarios/:usuario'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'usuarios:leer')) return;
  const u = db.usuarios.find(x => x.usuario === ctx.params.usuario);
  if (!u) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el usuario "${ctx.params.usuario}".`);
  return responder(ctx, 200, Object.assign(sinClave(u), { permisos: permisosDe(u.rol) }));
};

manejadores['POST ' + BASE + '/usuarios'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'usuarios:crear')) return;

  const fallos = validarCampos(ctx.cuerpo, {
    usuario: { requerido: true, tipo: 'texto', minimo_largo: 4 },
    clave: { requerido: true, tipo: 'texto', minimo_largo: 8 },
    nombre: { requerido: true, tipo: 'texto', minimo_largo: 3 },
    rol: { requerido: true, tipo: 'texto', valores: ROLES }
  });
  if (fallos.length) return error(ctx, 400, 'PETICION_INVALIDA', 'La petición está mal formada.', fallos);

  if (!/^[a-z0-9_]+$/.test(ctx.cuerpo.usuario))
    return error(ctx, 422, 'USUARIO_INVALIDO',
      'El nombre de usuario solo admite minúsculas, dígitos y guion bajo.');
  if (db.usuarios.some(u => u.usuario === ctx.cuerpo.usuario))
    return error(ctx, 409, 'USUARIO_DUPLICADO', `Ya existe el usuario "${ctx.cuerpo.usuario}".`);
  // REGLA DE NEGOCIO: solo un super_admin puede crear otro super_admin.
  if (ctx.cuerpo.rol === 'super_admin' && s.rol !== 'super_admin')
    return error(ctx, 403, 'ESCALADA_DE_PRIVILEGIOS',
      'Solo un super_admin puede crear otro super_admin.');

  const u = {
    usuario: ctx.cuerpo.usuario, clave: ctx.cuerpo.clave, nombre: ctx.cuerpo.nombre,
    rol: ctx.cuerpo.rol, activo: ctx.cuerpo.activo === undefined ? true : !!ctx.cuerpo.activo,
    creado_en: ahora()
  };
  db.usuarios.push(u);
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'usuario.crear', recurso: u.usuario,
           detalle: `rol ${u.rol}`, peticion: ctx.idPeticion });
  return responder(ctx, 201, sinClave(u), { Location: `${BASE}/usuarios/${u.usuario}` });
};

manejadores['PATCH ' + BASE + '/usuarios/:usuario'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'usuarios:editar')) return;
  const u = db.usuarios.find(x => x.usuario === ctx.params.usuario);
  if (!u) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el usuario "${ctx.params.usuario}".`);
  if (!ctx.cuerpo || Object.keys(ctx.cuerpo).length === 0)
    return error(ctx, 400, 'PETICION_INVALIDA', 'PATCH necesita al menos un campo que modificar.');

  const permitidos = ['nombre', 'rol', 'activo', 'clave'];
  for (const k of Object.keys(ctx.cuerpo)) {
    if (!permitidos.includes(k))
      return error(ctx, 422, 'CAMPO_NO_MODIFICABLE', `El campo "${k}" no se puede modificar.`);
  }
  if (ctx.cuerpo.rol && !ROLES.includes(ctx.cuerpo.rol))
    return error(ctx, 422, 'ROL_INVALIDO', `El rol debe ser uno de: ${ROLES.join(', ')}.`);
  if (ctx.cuerpo.rol === 'super_admin' && s.rol !== 'super_admin')
    return error(ctx, 403, 'ESCALADA_DE_PRIVILEGIOS', 'Solo un super_admin puede otorgar el rol super_admin.');
  if (u.rol === 'super_admin' && s.rol !== 'super_admin')
    return error(ctx, 403, 'SIN_PERMISO', 'Solo un super_admin puede modificar a otro super_admin.');
  if (u.usuario === s.usuario && ctx.cuerpo.activo === false)
    return error(ctx, 422, 'AUTODESACTIVACION', 'No puede desactivar su propia cuenta.');

  const antes = { rol: u.rol, activo: u.activo };
  Object.assign(u, ctx.cuerpo);
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'usuario.modificar', recurso: u.usuario,
           detalle: `rol ${antes.rol}→${u.rol} · activo ${antes.activo}→${u.activo}`, peticion: ctx.idPeticion });
  return responder(ctx, 200, sinClave(u));
};

manejadores['DELETE ' + BASE + '/usuarios/:usuario'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'usuarios:borrar')) return;
  const i = db.usuarios.findIndex(x => x.usuario === ctx.params.usuario);
  if (i === -1) return error(ctx, 404, 'NO_ENCONTRADO', `No existe el usuario "${ctx.params.usuario}".`);
  if (db.usuarios[i].usuario === s.usuario)
    return error(ctx, 422, 'AUTOBORRADO', 'No puede borrar su propia cuenta.');
  const borrado = db.usuarios.splice(i, 1)[0];
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'usuario.borrar', recurso: borrado.usuario,
           detalle: `rol ${borrado.rol}`, peticion: ctx.idPeticion });
  return responder(ctx, 204, null);
};

// ---------- bitácora (exclusiva del auditor y del super_admin) ----------
manejadores['GET ' + BASE + '/bitacora'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'bitacora:leer')) return;
  const q = ctx.consulta;
  let lista = db.bitacora.slice().reverse();
  if (q.get('usuario')) lista = lista.filter(b => b.usuario === q.get('usuario'));
  if (q.get('accion')) lista = lista.filter(b => b.accion.startsWith(q.get('accion')));
  if (q.get('rol')) lista = lista.filter(b => b.rol === q.get('rol'));
  const pagina = Math.max(1, Number(q.get('pagina') || 1));
  const limite = Math.min(200, Math.max(1, Number(q.get('limite') || 25)));
  const total = lista.length;
  return responder(ctx, 200, {
    datos: lista.slice((pagina - 1) * limite, pagina * limite),
    pagina, limite, total, total_paginas: Math.max(1, Math.ceil(total / limite))
  });
};

manejadores['GET ' + BASE + '/bitacora/exportar'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'bitacora:exportar')) return;
  const cab = 'id,ts,usuario,rol,accion,recurso,detalle\n';
  const filas = db.bitacora.map(b =>
    [b.id, b.ts, b.usuario, b.rol, b.accion, b.recurso, '"' + String(b.detalle).replace(/"/g, '""') + '"'].join(',')
  ).join('\n');
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'bitacora.exportar', recurso: '-',
           detalle: `${db.bitacora.length} líneas`, peticion: ctx.idPeticion });
  return responder(ctx, 200, cab + filas, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="bitacora-anden.csv"'
  });
};

// ---------- configuración del negocio (super_admin) ----------
manejadores['GET ' + BASE + '/config'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'config:leer')) return;
  return responder(ctx, 200, Object.assign({}, config, { editable_por: PERMISOS['config:editar'] }));
};

manejadores['PUT ' + BASE + '/config'] = (ctx) => {
  const s = autenticar(ctx); if (!s) return;
  if (!exigirPermiso(ctx, s, 'config:editar')) return;
  const fallos = validarCampos(ctx.cuerpo, {
    costo_envio: { requerido: true, tipo: 'numero', min: 0 },
    envio_gratis_desde: { requerido: true, tipo: 'numero', min: 0 },
    descuento_maximo: { requerido: true, tipo: 'numero', min: 1, max: 100 },
    limite_validaciones: { requerido: false, tipo: 'numero', min: 1 }
  });
  if (fallos.length) return error(ctx, 400, 'PETICION_INVALIDA', 'La petición está mal formada.', fallos);
  const antes = JSON.stringify(config);
  config = Object.assign({}, config, ctx.cuerpo);
  anotar({ usuario: s.usuario, rol: s.rol, accion: 'config.editar', recurso: 'config',
           detalle: `antes ${antes}`, peticion: ctx.idPeticion });
  return responder(ctx, 200, config);
};

// ---------- utilidades docentes ----------
manejadores['POST ' + BASE + '/admin/reiniciar'] = (ctx) => {
  // Se admite sin token para no romper los materiales de la v1, pero si viene
  // un token se verifica el permiso: así el caso negativo también se puede probar.
  const cabecera = ctx.req.headers['authorization'] || '';
  if (cabecera.startsWith('Bearer ')) {
    const s = autenticar(ctx); if (!s) return;
    if (!exigirPermiso(ctx, s, 'ambiente:reiniciar')) return;
  }
  semilla();
  registrar({ ts: ahora(), evento: 'ambiente_reiniciado' });
  return responder(ctx, 200, { mensaje: 'Ambiente reiniciado al estado base.', hora: ahora(), version: VERSION });
};

manejadores['GET ' + BASE + '/_lento'] = (ctx) => {
  const ms = Math.min(10000, Math.max(0, Number(ctx.consulta.get('ms') || 1500)));
  setTimeout(() => responder(ctx, 200, { mensaje: `Respondí después de ${ms} ms.`, ms }), ms);
};

manejadores['GET ' + BASE + '/_inestable'] = (ctx) => {
  const exito = Math.min(100, Math.max(0, Number(ctx.consulta.get('exito') || 70)));
  if (Math.random() * 100 < exito) return responder(ctx, 200, { mensaje: 'Esta vez funcionó.', exito });
  return error(ctx, 503, 'SERVICIO_NO_DISPONIBLE', 'Fallo simulado: este endpoint es inestable a propósito.');
};

manejadores['GET ' + BASE + '/_error'] = (ctx) =>
  error(ctx, 500, 'ERROR_INTERNO', 'Fallo interno simulado. Sirve para practicar pruebas negativas de 5xx.');

manejadores['GET ' + BASE + '/_eco'] = (ctx) =>
  responder(ctx, 200, {
    metodo: ctx.req.method, ruta: ctx.req.url,
    consulta: Object.fromEntries(ctx.consulta.entries()),
    encabezados: ctx.req.headers, hora: ahora()
  });

// ───────────────────────────── ENRUTADOR ─────────────────────────────
const RUTAS = Object.keys(manejadores).map(k => {
  const [metodo, patron] = k.split(' ');
  const nombres = [];
  const regexp = new RegExp('^' + patron.replace(/:[a-zA-Z_]+/g, (m) => {
    nombres.push(m.slice(1)); return '([^/]+)';
  }) + '$');
  return { metodo, patron, regexp, nombres, manejador: manejadores[k] };
});

function resolver(metodo, ruta) {
  const efectivo = metodo === 'HEAD' ? 'GET' : metodo;
  // Las rutas sin parámetros ganan sobre las que sí los tienen: /cupones/validar
  // debe resolver antes que /cupones/:id.
  const candidatas = RUTAS.filter(r => r.metodo === efectivo)
    .sort((a, b) => a.nombres.length - b.nombres.length);
  for (const r of candidatas) {
    const m = ruta.match(r.regexp);
    if (m) {
      const params = {};
      r.nombres.forEach((n, i) => { params[n] = decodeURIComponent(m[i + 1]); });
      return { manejador: r.manejador, params };
    }
  }
  return null;
}

function rutaExisteConOtroMetodo(ruta) {
  return RUTAS.filter(r => r.regexp.test(ruta)).map(r => r.metodo);
}

// ───────────────────────────── SERVIDOR DE ARCHIVOS DEL PORTAL ──────────────
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8'
};

function servirEstatico(ctx, ruta) {
  let rel = ruta === '/' ? '/index.html' : ruta;
  if (!path.extname(rel)) rel += '.html';
  const destino = path.normalize(path.join(DIR_PORTAL, rel));
  if (!destino.startsWith(DIR_PORTAL)) {
    return error(ctx, 403, 'RUTA_PROHIBIDA', 'Intento de salir del directorio del portal.');
  }
  fs.readFile(destino, (err, datos) => {
    if (err) {
      ctx.res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      registrar({ ts: ahora(), peticion: ctx.idPeticion, metodo: ctx.req.method, ruta, estado: 404, ms: Date.now() - ctx.inicio });
      return ctx.res.end(
        '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>404 · Portal Andén</title>' +
        '<link rel="stylesheet" href="/estilos.css"></head><body><main class="centrado">' +
        '<h1>404</h1><p data-test="mensaje-404">La página <code>' + rel.replace(/[<>&]/g, '') +
        '</code> no existe en el portal.</p><p><a href="/" data-test="volver-inicio">Volver al inicio</a></p>' +
        '</main></body></html>');
    }
    const tipo = TIPOS[path.extname(destino)] || 'application/octet-stream';
    registrar({ ts: ahora(), peticion: ctx.idPeticion, metodo: ctx.req.method, ruta, estado: 200, ms: Date.now() - ctx.inicio });
    ctx.res.writeHead(200, { 'Content-Type': tipo, 'Cache-Control': 'no-store', 'X-Request-Id': ctx.idPeticion });
    ctx.res.end(ctx.req.method === 'HEAD' ? undefined : datos);
  });
}

// ───────────────────────────── SERVIDOR ─────────────────────────────
const servidor = http.createServer((req, res) => {
  const inicio = Date.now();
  const idPeticion = crypto.randomUUID();
  const url = new URL(req.url, `http://localhost:${PUERTO}`);
  const ctx = { req, res, inicio, idPeticion, consulta: url.searchParams, params: {}, cuerpo: null };

  if (req.method === 'OPTIONS') return responder(ctx, 204, null);

  let bruto = '';
  req.on('data', (c) => { bruto += c; if (bruto.length > 1e6) req.destroy(); });
  req.on('end', () => {
    const ruta = url.pathname.replace(/\/+$/, '') || '/';
    const esApi = ruta === BASE || ruta.startsWith(BASE + '/') || ruta === '/api';

    if (!esApi) return servirEstatico(ctx, url.pathname);

    if (bruto) {
      try { ctx.cuerpo = JSON.parse(bruto); }
      catch (e) { return error(ctx, 400, 'JSON_INVALIDO', 'El cuerpo de la petición no es JSON válido.'); }
    }

    if (ruta === BASE || ruta === '/api') {
      return responder(ctx, 200, {
        nombre: 'API Grupo Andén', version: VERSION, ambiente: AMBIENTE, base: BASE,
        portal: `http://localhost:${PUERTO}/`,
        roles: ROLES,
        documentacion: 'Ver LEEME.md del paquete del curso',
        endpoints: RUTAS.map(r => `${r.metodo} ${r.patron}`).sort()
      });
    }

    const destino = resolver(req.method, ruta);
    if (!destino) {
      const otros = rutaExisteConOtroMetodo(ruta);
      if (otros.length)
        return error(ctx, 405, 'METODO_NO_PERMITIDO',
          `La ruta existe, pero no acepta ${req.method}. Métodos permitidos: ${otros.join(', ')}.`);
      return error(ctx, 404, 'RUTA_NO_ENCONTRADA', `No existe la ruta ${ruta}.`);
    }
    ctx.params = destino.params;
    try { destino.manejador(ctx); }
    catch (e) {
      registrar({ ts: ahora(), peticion: idPeticion, nivel: 'error', mensaje: String(e && e.message) });
      error(ctx, 500, 'ERROR_INTERNO', 'Ocurrió un error inesperado en el servidor.');
    }
  });
});

servidor.listen(PUERTO, () => {
  const L = (t) => console.log('  │  ' + t.padEnd(64) + '│');
  console.log('');
  console.log('  ┌──────────────────────────────────────────────────────────────────┐');
  L('ANDÉN LAB v' + VERSION + '  ·  DSF-705 Automatización de Pruebas');
  console.log('  ├──────────────────────────────────────────────────────────────────┤');
  L('Portal web:  http://localhost:' + PUERTO + '/');
  L('API:         http://localhost:' + PUERTO + BASE);
  L('Salud:       http://localhost:' + PUERTO + BASE + '/salud');
  L('Ambiente:    ' + AMBIENTE);
  console.log('  ├──────────────────────────────────────────────────────────────────┤');
  L('USUARIOS DE PRUEBA                                       ROL');
  L('  consultor_qa / Consulta#2026                    consultor');
  L('  usuario_qa   / Qa#2026                          operador');
  L('  admin_qa     / Admin#2026                       admin');
  L('  super_qa     / Super#2026                       super_admin');
  L('  auditor_qa   / Audita#2026                      auditor');
  L('  bloqueado_qa / Bloqueo#2026                     operador (desactivado)');
  console.log('  ├──────────────────────────────────────────────────────────────────┤');
  L('Reiniciar el ambiente:  POST ' + BASE + '/admin/reiniciar');
  L('Gimnasio de selectores: http://localhost:' + PUERTO + '/laboratorio.html');
  console.log('  └──────────────────────────────────────────────────────────────────┘');
  console.log('');
});
