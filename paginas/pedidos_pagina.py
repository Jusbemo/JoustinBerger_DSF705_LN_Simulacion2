"""Page Object del listado de pedidos (/pedidos.html): filtros, tabla y detalle en modal."""
from playwright.sync_api import Locator, Page, expect

from paginas.base_pagina import BasePagina


class PedidosPagina(BasePagina):
    RUTA = "/pedidos.html"

    def __init__(self, page: Page):
        super().__init__(page)
        self.filtro_estado = page.get_by_test_id("filtro-estado")
        self.filtro_usuario = page.get_by_test_id("filtro-usuario")
        self.boton_filtrar = page.get_by_test_id("btn-filtrar")
        self.contador = page.get_by_test_id("contador-pedidos")
        self.tabla = page.get_by_test_id("tabla-pedidos")
        self.modal_detalle = page.get_by_test_id("modal-detalle")

    def esperar_carga(self) -> "PedidosPagina":
        self.page.wait_for_url("**/pedidos.html")                     # espera explícita
        expect(self.titulo_pagina).to_have_text("Pedidos")
        expect(self.tabla.get_by_test_id("cargando")).to_have_count(0)
        return self

    def filtrar(self, estado: str, usuario: str) -> None:
        self.filtro_estado.select_option(estado)                      # lista desplegable
        self.filtro_usuario.fill(usuario)
        with self.page.expect_response(                               # espera explícita (red)
            lambda r: "/api/v1/pedidos?" in r.url and r.request.method == "GET"
        ):
            self.boton_filtrar.click()

    def fila(self, id_pedido: str) -> Locator:
        return self.page.get_by_test_id(f"fila-{id_pedido}")

    def estado(self, id_pedido: str) -> Locator:
        return self.page.get_by_test_id(f"estado-{id_pedido}")

    def total(self, id_pedido: str) -> int:
        return self.leer_colones(f"total-{id_pedido}")

    def abrir_detalle(self, id_pedido: str) -> Locator:
        self.page.get_by_test_id(f"ver-{id_pedido}").click()
        self.modal_detalle.wait_for(state="visible")                  # espera explícita
        return self.modal_detalle

    def total_en_detalle(self) -> int:
        return self.leer_colones("det-total")

    def cerrar_detalle_con_escape(self) -> None:
        self.page.keyboard.press("Escape")                            # interacción por teclado
        self.modal_detalle.wait_for(state="detached")                 # espera explícita
