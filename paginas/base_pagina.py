"""Clase base de todos los Page Objects.

Reglas del proyecto:
- Todo selector vive dentro de un Page Object, nunca dentro de una prueba.
- Se localiza por el atributo data-test (get_by_test_id), que el portal pone para
  las pruebas. Cero XPath absolutos; de hecho, cero XPath.
- Antes de leer o interactuar se usa una espera explícita (wait_for, wait_for_url
  o expect(...).to_be_...). Nunca time.sleep().
"""
import re

from playwright.sync_api import Locator, Page, expect


class BasePagina:
    RUTA = "/"

    def __init__(self, page: Page):
        self.page = page
        # Barra superior que comparten todas las pantallas con sesión
        self.usuario_sesion = page.get_by_test_id("usuario-sesion")
        self.rol_sesion = page.get_by_test_id("rol-sesion")
        self.boton_salir = page.get_by_test_id("btn-salir")
        self.titulo_pagina = page.get_by_test_id("titulo-pagina")

    def abrir(self):
        self.page.goto(self.RUTA)
        return self.esperar_carga()

    def esperar_carga(self):
        """Cada página define cómo sabe que ya cargó."""
        raise NotImplementedError

    def ir_al_menu(self, opcion: str) -> None:
        """opcion = catalogo, pedido, pedidos, cupones... (data-test="menu-<opcion>")."""
        enlace = self.page.get_by_test_id(f"menu-{opcion}")
        enlace.wait_for(state="visible")          # espera explícita
        enlace.click()

    def toast(self, texto: str) -> Locator:
        """Aviso temporal (toast). Puede haber varios a la vez: se filtra por texto."""
        return self.page.get_by_test_id("toast").filter(has_text=texto)

    @staticmethod
    def a_colones(texto: str) -> int:
        """'− ₡ 26 500' -> 26500. El portal formatea con espacios especiales; se
        comparan números, no cadenas, para no depender del formato regional."""
        digitos = re.sub(r"\D", "", texto)
        return int(digitos) if digitos else 0

    def leer_colones(self, test_id: str) -> int:
        celda = self.page.get_by_test_id(test_id)
        expect(celda).to_be_visible()            # espera explícita
        return self.a_colones(celda.inner_text())
