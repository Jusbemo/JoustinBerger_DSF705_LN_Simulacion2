"""Parte A · Flujo crítico: autenticación + armar pedido en tres pasos + verificación en «Pedidos»."""
import re

import pytest
from playwright.sync_api import expect

from paginas.base_pagina import BasePagina
from paginas.login_pagina import LoginPagina
from soporte.datos import cargar_datos

DATOS = cargar_datos("pedido.json")


@pytest.fixture
def pedido(pagina):
    """Precondición común: el operador inicia sesión y abre «Armar pedido» desde el menú."""
    credenciales = DATOS["usuario"]
    catalogo = LoginPagina(pagina).abrir().ingresar_con_exito(credenciales["usuario"], credenciales["clave"])
    return catalogo.ir_a_armar_pedido()


def test_flujo_critico_pedido_con_cupon(pedido):
    """P01 · Pedido completo con DESC20: carrito, cupón, entrega, confirmación y verificación en «Pedidos»."""
    datos = DATOS["flujo_con_cupon"]
    esperado = datos["esperado"]

    # ── Paso 1 · Productos ──
    for producto in datos["productos"]:
        pedido.agregar_producto(producto["sku"], producto["cantidad"])
        expect(pedido.cantidad_en_carrito(producto["sku"])).to_have_text(str(producto["cantidad"]))
    assert pedido.leer_carrito() == {"articulos": esperado["articulos"], "monto": esperado["monto"]}
    pedido.continuar_a_envio()

    # ── Paso 2 · Envío y cupón ──
    pedido.elegir_envio(datos["envio"])
    assert pedido.aplicar_cupon(datos["cupon"]) == 200
    # Texto COMPLETO: un «contiene 'aplicado'» podría pasar antes de que llegue la respuesta
    expect(pedido.estado_cupon).to_have_text(datos["mensaje_cupon"])
    expect(pedido.toast("Cupón aplicado")).to_be_visible()
    pedido.completar_entrega(**datos["entrega"])

    cobro = pedido.leer_cobro()
    assert cobro == {campo: esperado[campo] for campo in ("monto", "descuento", "envio", "total")}
    assert cobro["total"] == cobro["monto"] - cobro["descuento"] + cobro["envio"]
    pedido.revisar_y_confirmar()

    # ── Paso 3 · Confirmación ──
    revision = pedido.leer_revision()
    assert revision["direccion"] == datos["entrega"]["direccion"]
    assert revision["telefono"] == datos["entrega"]["telefono"]
    assert revision["cupon"] == datos["cupon"]
    assert revision["total"] == esperado["total"]
    expect(pedido.boton_confirmar).to_be_disabled()        # sin aceptar no se puede confirmar
    pedido.aceptar_condiciones()
    numero = pedido.confirmar_pedido()

    expect(pedido.mensaje_exito).to_have_text("¡Pedido confirmado!")
    assert re.fullmatch(r"PED-\d+", numero), f"Número de pedido inesperado: {numero}"
    expect(pedido.total_confirmado).to_contain_text("estado inicial: creado")
    assert BasePagina.a_colones(pedido.total_confirmado.inner_text()) == esperado["total"]
    expect(pedido.toast(f"Pedido {numero} creado")).to_be_visible()

    # ── Verificación · el pedido quedó registrado con el total cobrado ──
    pedidos = pedido.ver_mis_pedidos()
    pedidos.filtrar(estado="creado", usuario=DATOS["usuario"]["usuario"])
    expect(pedidos.fila(numero)).to_be_visible()
    expect(pedidos.estado(numero)).to_have_text("creado")
    assert pedidos.total(numero) == esperado["total"]
    pedidos.abrir_detalle(numero)
    assert pedidos.total_en_detalle() == esperado["total"]
    pedidos.cerrar_detalle_con_escape()


def test_cupon_vencido_muestra_mensaje(pedido):
    """P02 · Cupón vencido: el portal muestra CUPON_VENCIDO, avisa con un toast y no descuenta."""
    datos = DATOS["cupon_vencido"]
    for producto in datos["productos"]:
        pedido.agregar_producto(producto["sku"], producto["cantidad"])
    pedido.continuar_a_envio()
    pedido.elegir_envio(datos["envio"])

    assert pedido.aplicar_cupon(datos["cupon"]) == 409
    expect(pedido.estado_cupon).to_have_text(datos["mensaje_cupon"])
    expect(pedido.toast("Cupón rechazado")).to_be_visible()
    assert pedido.leer_cobro() == datos["esperado"]


def test_datos_de_entrega_obligatorios(pedido):
    """P03 · Sin dirección y con teléfono corto el paso 2 no avanza y explica qué falta."""
    datos = DATOS["entrega_incompleta"]
    for producto in datos["productos"]:
        pedido.agregar_producto(producto["sku"], producto["cantidad"])
    pedido.continuar_a_envio()
    pedido.completar_entrega(**datos["entrega"])
    pedido.intentar_revisar()

    expect(pedido.error_de_campo("direccion")).to_have_text(datos["esperado"]["error_direccion"])
    expect(pedido.error_de_campo("telefono")).to_have_text(datos["esperado"]["error_telefono"])
    expect(pedido.toast(datos["esperado"]["toast"])).to_be_visible()
    expect(pedido.etapa_revision).to_be_hidden()
