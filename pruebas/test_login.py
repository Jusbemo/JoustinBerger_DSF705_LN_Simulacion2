"""Parte A · Ingreso data driven: 6 filas (2 positivas y 4 negativas) leídas de datos/login.json."""
import re

import pytest
from playwright.sync_api import expect

from paginas.catalogo_pagina import CatalogoPagina
from paginas.login_pagina import LoginPagina
from soporte.datos import cargar_datos

CASOS = cargar_datos("login.json")["casos"]


@pytest.mark.parametrize("caso", CASOS, ids=[f"{c['id']}-{c['tipo']}" for c in CASOS])
def test_ingreso(pagina, caso):
    login = LoginPagina(pagina).abrir()
    login.ingresar(caso["usuario"], caso["clave"])
    esperado = caso["esperado"]

    if esperado["resultado"] == "ingresa":
        catalogo = CatalogoPagina(pagina).esperar_carga()
        expect(catalogo.usuario_sesion).to_have_text(esperado["nombre"])
        expect(catalogo.rol_sesion).to_have_text(esperado["rol"])

    elif esperado["resultado"] == "aviso":
        # Mensaje de usuario: aviso de error (role="alert") con título y texto de la API
        expect(login.aviso_error).to_be_visible()
        expect(login.titulo_aviso).to_have_text(esperado["titulo"])
        expect(login.aviso_error).to_contain_text(esperado["mensaje"])
        expect(pagina).to_have_url(re.compile(r"/index\.html$"))    # no entró
        expect(login.campo_clave).to_have_value("")                 # el portal limpia la clave

    elif esperado["resultado"] == "error_campo":
        # Mensaje de usuario bajo el campo; el portal ni siquiera llama a la API
        expect(login.error_de_campo(esperado["campo"])).to_have_text(esperado["mensaje"])
        expect(login.aviso_error).to_have_count(0)
        expect(pagina).to_have_url(re.compile(r"/index\.html$"))

    else:
        pytest.fail(f"Resultado esperado desconocido en datos/login.json: {esperado['resultado']}")
