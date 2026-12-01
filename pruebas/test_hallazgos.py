"""Hallazgos: pruebas que evidencian un defecto conocido del sistema y por eso FALLAN.

No corren con la suite normal (pytest.ini excluye la marca «defecto»). Se ejecutan aparte
y su reporte es la evidencia de que cada fallo deja una captura incrustada:

    pytest -m defecto --html=reportes/reporte_hallazgos.html --self-contained-html
"""
import pytest
from playwright.sync_api import expect

from paginas.login_pagina import LoginPagina


@pytest.mark.defecto
def test_consultor_no_ve_productos_inactivos(pagina):
    """H01 · Según el Anexo A de la especificación, PRD-106 (inactivo) no debe aparecer en el catálogo del consultor."""
    catalogo = LoginPagina(pagina).abrir().ingresar_con_exito("consultor_qa", "Consulta#2026")
    # El catálogo pagina de 5 en 5 y el café está en la página 2: sin este paso la prueba
    # pasaría sin haber mirado (un falso verde).
    catalogo.mostrar_por_pagina(25)
    expect(catalogo.fila("cafe-500g")).to_have_count(0)
