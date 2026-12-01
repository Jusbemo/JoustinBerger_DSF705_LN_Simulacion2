"""Page Object de la pantalla de ingreso (/index.html)."""
from playwright.sync_api import Locator, Page, expect

from paginas.base_pagina import BasePagina
from paginas.catalogo_pagina import CatalogoPagina


class LoginPagina(BasePagina):
    RUTA = "/index.html"

    def __init__(self, page: Page):
        super().__init__(page)
        self.campo_usuario = page.get_by_test_id("campo-usuario")
        self.campo_clave = page.get_by_test_id("campo-clave")
        self.casilla_recordar = page.get_by_test_id("campo-recordar")
        self.boton_ingresar = page.get_by_test_id("btn-ingresar")
        # Mensajes al usuario
        self.aviso_error = page.get_by_test_id("aviso-error")      # role="alert"
        self.titulo_aviso = self.aviso_error.locator("strong")

    def esperar_carga(self) -> "LoginPagina":
        self.page.wait_for_url("**/index.html*")                   # espera explícita
        expect(self.boton_ingresar).to_be_enabled()                # espera explícita
        return self

    def error_de_campo(self, campo: str) -> Locator:
        """Mensaje bajo el campo: data-test="error-usuario" o "error-clave"."""
        return self.page.get_by_test_id(f"error-{campo}")

    def ingresar(self, usuario: str, clave: str) -> None:
        # fill() limpia el campo antes de escribir (escritura con limpieza previa)
        self.campo_usuario.fill(usuario)
        self.campo_clave.fill(clave)
        self.boton_ingresar.click()

    def ingresar_con_exito(self, usuario: str, clave: str) -> CatalogoPagina:
        self.ingresar(usuario, clave)
        return CatalogoPagina(self.page).esperar_carga()
