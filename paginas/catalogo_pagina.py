"""Page Object del catálogo (/catalogo.html): la pantalla a la que llega el login."""
from playwright.sync_api import Locator, Page, expect

from paginas.base_pagina import BasePagina


class CatalogoPagina(BasePagina):
    RUTA = "/catalogo.html"

    def __init__(self, page: Page):
        super().__init__(page)
        self.tabla = page.get_by_test_id("tabla-productos")
        self.cargando = self.tabla.get_by_test_id("cargando")
        self.filtro_estado = page.get_by_test_id("filtro-estado")
        self.boton_filtrar = page.get_by_test_id("btn-filtrar")

    def esperar_carga(self) -> "CatalogoPagina":
        self.page.wait_for_url("**/catalogo.html")                 # espera explícita
        expect(self.titulo_pagina).to_have_text("Catálogo de productos")
        expect(self.cargando).to_have_count(0)                     # la tabla ya llegó de la API
        return self

    def fila(self, sku: str) -> Locator:
        return self.page.get_by_test_id(f"fila-{sku}")

    def mostrar_por_pagina(self, cantidad: int) -> None:
        """Cambia «Productos por página» (lista desplegable) y espera la nueva respuesta de la API.
        Por omisión el catálogo muestra 5: lo que está en la página 2 no se ve."""
        with self.page.expect_response(                               # espera explícita (red)
            lambda r: "/api/v1/productos?" in r.url and r.request.method == "GET"
        ):
            self.page.get_by_test_id("filtro-limite").select_option(str(cantidad))
        expect(self.cargando).to_have_count(0)

    def ir_a_armar_pedido(self):
        from paginas.pedido_pagina import PedidoPagina
        self.ir_al_menu("pedido")
        return PedidoPagina(self.page).esperar_carga()
