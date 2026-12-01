/* Portal Andén · núcleo compartido · DSF-705
   Expone window.Anden con todo lo que usan las páginas. */
(function (global) {
  'use strict';

  var BASE = '/api/v1';
  var LLAVE = 'anden.sesion';

  /* ── sesión en sessionStorage: sobrevive la navegación, no el cierre ── */
  function leerSesion() {
    try { return JSON.parse(sessionStorage.getItem(LLAVE) || 'null'); }
    catch (e) { return null; }
  }
  function guardarSesion(s) {
    try { sessionStorage.setItem(LLAVE, JSON.stringify(s)); } catch (e) {}
  }
  function borrarSesion() {
    try { sessionStorage.removeItem(LLAVE); } catch (e) {}
  }

  /* ── peticiones a la API ── */
  function api(metodo, ruta, cuerpo, opciones) {
    opciones = opciones || {};
    var s = leerSesion();
    var cab = { 'Accept': 'application/json' };
    if (cuerpo !== undefined && cuerpo !== null) cab['Content-Type'] = 'application/json';
    if (s && s.token && !opciones.sinToken) cab['Authorization'] = 'Bearer ' + s.token;
    if (opciones.idempotencia) cab['Idempotency-Key'] = opciones.idempotencia;

    return fetch(BASE + ruta, {
      method: metodo, headers: cab,
      body: cuerpo === undefined || cuerpo === null ? undefined : JSON.stringify(cuerpo)
    }).then(function (r) {
      var tipo = r.headers.get('Content-Type') || '';
      var leer = tipo.indexOf('application/json') >= 0 ? r.json() : r.text();
      return leer.then(function (datos) {
        if (!r.ok) {
          var e = new Error((datos && datos.error && datos.error.mensaje) || ('HTTP ' + r.status));
          e.estado = r.status;
          e.codigo = (datos && datos.error && datos.error.codigo) || 'ERROR';
          e.detalle = (datos && datos.error && datos.error.detalle) || null;
          e.peticion = r.headers.get('X-Request-Id');
          throw e;
        }
        return { datos: datos, estado: r.status, cabeceras: r.headers };
      });
    });
  }

  /* ── menú: cada entrada declara el permiso que la habilita ── */
  var MENU = [
    { href: '/catalogo.html',    texto: 'Catálogo',     permiso: 'productos:leer' },
    { href: '/producto.html',    texto: 'Nuevo producto', permiso: 'productos:crear' },
    { href: '/cupones.html',     texto: 'Cupones',      permiso: 'cupones:leer' },
    { href: '/pedido.html',      texto: 'Armar pedido', permiso: 'pedidos:crear' },
    { href: '/pedidos.html',     texto: 'Pedidos',      permiso: 'pedidos:leer' },
    { href: '/usuarios.html',    texto: 'Usuarios',     permiso: 'usuarios:leer' },
    { href: '/bitacora.html',    texto: 'Bitácora',     permiso: 'bitacora:leer' },
    { href: '/config.html',      texto: 'Configuración', permiso: 'config:leer' }
  ];
  /* El laboratorio de selectores NO va en el menú: es material de práctica,
     no una pantalla del negocio. Se entra desde el pie de la pantalla de
     ingreso para que nadie lo confunda con una función del sistema. */

  function puede(permiso) {
    if (!permiso) return true;
    var s = leerSesion();
    return !!(s && s.permisos && s.permisos.indexOf(permiso) >= 0);
  }

  function pintarBarra() {
    var s = leerSesion();
    var actual = location.pathname;
    var nav = MENU.filter(function (m) { return puede(m.permiso); }).map(function (m) {
      var aqui = m.href === actual ? ' aria-current="page"' : '';
      return '<a href="' + m.href + '" data-test="menu-' +
             m.href.replace('/', '').replace('.html', '') + '"' + aqui + '>' + m.texto + '</a>';
    }).join('');

    var html =
      '<div class="logo" data-test="logo">Grupo Andén</div>' +
      '<nav aria-label="Menú principal" data-test="menu-principal">' + nav + '</nav>' +
      '<div class="sesion">' +
        '<span data-test="usuario-sesion">' + (s ? s.nombre : '') + '</span>' +
        '<span class="pastilla-rol" data-test="rol-sesion">' + (s ? s.rol : '') + '</span>' +
        '<button class="mini" id="btn-salir" data-test="btn-salir">Salir</button>' +
      '</div>';

    var barra = document.querySelector('header.barra');
    if (!barra) {
      barra = document.createElement('header');
      barra.className = 'barra';
      document.body.insertBefore(barra, document.body.firstChild);
    }
    barra.innerHTML = html;
    var btn = document.getElementById('btn-salir');
    if (btn) btn.addEventListener('click', salir);
  }

  function salir() {
    api('POST', '/auth/logout').catch(function () {}).then(function () {
      borrarSesion();
      location.href = '/index.html?salida=1';
    });
  }

  /* Protege una página: exige sesión y, opcionalmente, un permiso. */
  function proteger(permiso) {
    var s = leerSesion();
    if (!s) { location.href = '/index.html?motivo=sin-sesion'; return false; }
    pintarBarra();
    if (permiso && !puede(permiso)) {
      var m = document.querySelector('main');
      if (m) m.innerHTML =
        '<div class="aviso error" data-test="sin-permiso" role="alert">' +
        '<strong>No tiene permiso para esta pantalla</strong>' +
        'Su rol es <b data-test="rol-denegado">' + s.rol + '</b> y esta pantalla exige el permiso ' +
        '<code data-test="permiso-exigido">' + permiso + '</code>. ' +
        'Entre con un usuario que lo tenga.</div>' +
        '<p><a href="/catalogo.html" data-test="volver">Volver al catálogo</a></p>';
      return false;
    }
    return true;
  }

  /* ── avisos ── */
  function toast(mensaje, tipo, ms) {
    var caja = document.getElementById('toasts');
    if (!caja) {
      caja = document.createElement('div');
      caja.id = 'toasts';
      document.body.appendChild(caja);
    }
    var t = document.createElement('div');
    t.className = 'toast ' + (tipo || '');
    t.setAttribute('role', 'status');
    t.setAttribute('data-test', 'toast');
    t.textContent = mensaje;
    caja.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, ms || 4000);
    return t;
  }

  function avisar(contenedor, tipo, titulo, texto) {
    var zona = typeof contenedor === 'string' ? document.querySelector(contenedor) : contenedor;
    if (!zona) return;
    zona.innerHTML = '<div class="aviso ' + tipo + '" role="alert" data-test="aviso-' + tipo + '">' +
      (titulo ? '<strong>' + esc(titulo) + '</strong>' : '') + esc(texto) + '</div>';
    zona.classList.remove('oculto');
  }
  function limpiarAviso(sel) {
    var z = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (z) z.innerHTML = '';
  }

  /* ── modal de confirmación propio (no usa confirm() del navegador) ── */
  function confirmar(titulo, texto, textoBoton) {
    return new Promise(function (resolver) {
      var velo = document.createElement('div');
      velo.className = 'velo';
      velo.setAttribute('data-test', 'modal');
      velo.innerHTML =
        '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="t-modal">' +
          '<h2 id="t-modal" data-test="modal-titulo">' + esc(titulo) + '</h2>' +
          '<p data-test="modal-texto">' + esc(texto) + '</p>' +
          '<div class="acciones">' +
            '<button data-test="modal-cancelar">Cancelar</button>' +
            '<button class="peligro" data-test="modal-confirmar">' + esc(textoBoton || 'Confirmar') + '</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(velo);
      var cerrar = function (v) { if (velo.parentNode) velo.parentNode.removeChild(velo); resolver(v); };
      velo.querySelector('[data-test="modal-cancelar"]').addEventListener('click', function () { cerrar(false); });
      velo.querySelector('[data-test="modal-confirmar"]').addEventListener('click', function () { cerrar(true); });
      velo.addEventListener('click', function (e) { if (e.target === velo) cerrar(false); });
      document.addEventListener('keydown', function esc2(e) {
        if (e.key === 'Escape') { document.removeEventListener('keydown', esc2); cerrar(false); }
      });
      velo.querySelector('[data-test="modal-confirmar"]').focus();
    });
  }

  /* ── utilidades ── */
  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  var fmtColones = new Intl.NumberFormat('es-CR', { maximumFractionDigits: 0 });
  function colones(n) { return '₡ ' + fmtColones.format(Number(n) || 0); }
  function fecha(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return d.toLocaleString('es-CR', { dateStyle: 'short', timeStyle: 'medium' });
  }
  function parametro(nombre) {
    return new URLSearchParams(location.search).get(nombre);
  }
  function marcarError(input, mensaje) {
    input.setAttribute('aria-invalid', 'true');
    var id = input.id + '-error';
    var zona = document.getElementById(id);
    if (!zona) {
      zona = document.createElement('div');
      zona.className = 'error-campo';
      zona.id = id;
      zona.setAttribute('data-test', 'error-' + input.id);
      zona.setAttribute('role', 'alert');
      input.parentNode.appendChild(zona);
    }
    zona.textContent = mensaje;
    input.setAttribute('aria-describedby', id);
  }
  function limpiarErrores(form) {
    form.querySelectorAll('[aria-invalid]').forEach(function (i) { i.removeAttribute('aria-invalid'); });
    form.querySelectorAll('.error-campo').forEach(function (e) { e.remove(); });
  }
  /* Traduce el detalle de un 400 de la API a mensajes bajo cada campo. */
  function pintarFallosApi(form, err) {
    if (err.detalle && Array.isArray(err.detalle)) {
      err.detalle.forEach(function (f) {
        var i = form.querySelector('[name="' + f.campo + '"]');
        if (i) marcarError(i, 'Este campo ' + f.problema + '.');
      });
    }
  }

  global.Anden = {
    BASE: BASE, api: api, leerSesion: leerSesion, guardarSesion: guardarSesion,
    borrarSesion: borrarSesion, proteger: proteger, pintarBarra: pintarBarra, puede: puede,
    salir: salir, toast: toast, avisar: avisar, limpiarAviso: limpiarAviso, confirmar: confirmar,
    esc: esc, colones: colones, fecha: fecha, parametro: parametro,
    marcarError: marcarError, limpiarErrores: limpiarErrores, pintarFallosApi: pintarFallosApi,
    MENU: MENU
  };
})(window);
