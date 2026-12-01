"""Page Object del asistente «Armar pedido» (/pedido.html).

Es el flujo crítico del negocio en tres pasos:
  1 · Productos   -> agregar al carrito
  2 · Envío y cupón -> tipo de envío, cupón, dirección y teléfono
  3 · Confirmación  -> revisar, aceptar y confirmar
"""
from playwright.sync_api import Locator, Page, expect

from paginas.base_pagina import BasePagina


class PedidoPagina(BasePagina):
    RUTA = "/pedido.html"

    def __init__(self, page: Page):
        super().__init__(page)
        # Paso 1 · Productos
        self.etapa_productos = page.get_by_test_id("etapa-1")
        self.buscador = page.get_by_test_id("buscar-producto")
        self.tabla_disponibles = page.get_by_test_id("tabla-disponibles")
        self.boton_continuar = page.get_by_test_id("btn-ir-paso2")
        # Paso 2 · Envío y cupón
        self.etapa_envio = page.get_by_test_id("etapa-2")
        self.campo_cupon = page.get_by_test_id("campo-cupon")
        self.boton_aplicar_cupon = page.get_by_test_id("btn-aplicar-cupon")
        self.estado_cupon = page.get_by_test_id("estado-cupon")
        self.campo_direccion = page.get_by_test_id("campo-direccion")
        self.campo_telefono = page.get_by_test_id("campo-telefono")
        self.boton_revisar = page.get_by_test_id("btn-ir-paso3")
        # Paso 3 · Confirmación
        self.etapa_revision = page.get_by_test_id("etapa-3")
        self.casilla_acepto = page.get_by_test_id("campo-acepto")
        self.boton_confirmar = page.get_by_test_id("btn-confirmar-pedido")
        # Resultado
        self.etapa_confirmado = page.get_by_test_id("etapa-confirmado")
        self.mensaje_exito = page.get_by_test_id("mensaje-exito")
        self.numero_pedido = page.get_by_test_id("numero-pedido")
        self.total_confirmado = page.get_by_test_id("total-confirmado")
        self.boton_ver_pedidos = page.get_by_test_id("btn-ver-pedidos")

    def esperar_carga(self) -> "PedidoPagina":
        self.page.wait_for_url("**/pedido.html")                      # espera explícita
        expect(self.titulo_pagina).to_have_text("Armar un pedido")
        self.etapa_productos.wait_for(state="visible")                # espera explícita
        # la lista de productos llega de la API: se espera a que desaparezca «Cargando…»
        expect(self.tabla_disponibles.get_by_test_id("cargando")).to_have_count(0)
        return self

    # ───────────── Paso 1 · Productos ─────────────
    def agregar_producto(self, sku: str, cantidad: int) -> None:
        self.buscador.fill(sku)                                       # filtra la tabla
        fila = self.page.get_by_test_id(f"disp-{sku}")
        fila.wait_for(state="visible")                                # espera explícita
        self.page.get_by_test_id(f"cantidad-{sku}").fill(str(cantidad))
        self.page.get_by_test_id(f"agregar-{sku}").click()
        self.page.get_by_test_id(f"carrito-{sku}").wait_for(state="visible")

    def cantidad_en_carrito(self, sku: str) -> Locator:
        return self.page.get_by_test_id(f"carrito-cant-{sku}")

    def leer_carrito(self) -> dict:
        return {
            "articulos": int(self.page.get_by_test_id("carrito-articulos").inner_text()),
            "monto": self.leer_colones("carrito-monto"),
        }

    def continuar_a_envio(self) -> None:
        # El botón empieza deshabilitado y se habilita cuando el carrito tiene algo.
        expect(self.boton_continuar).to_be_enabled()                  # espera explícita
        self.boton_continuar.click()
        self.etapa_envio.wait_for(state="visible")                    # espera explícita

    # ───────────── Paso 2 · Envío y cupón ─────────────
    def elegir_envio(self, tipo: str) -> None:
        """tipo = 'normal' o 'gratis' (radio). Elegirlo ANTES del cupón: cambiarlo lo quita."""
        self.page.get_by_test_id(f"envio-{tipo}").check()

    def aplicar_cupon(self, codigo: str) -> int:
        """Escribe el código, pulsa Aplicar y espera la respuesta de la API.
        Devuelve el código HTTP de POST /cupones/validar."""
        self.campo_cupon.fill(codigo)
        with self.page.expect_response(                               # espera explícita (red)
            lambda r: r.url.endswith("/api/v1/cupones/validar")
        ) as respuesta:
            self.boton_aplicar_cupon.click()
        return respuesta.value.status

    def completar_entrega(self, direccion: str, telefono: str) -> None:
        self.campo_direccion.fill(direccion)                          # textarea
        self.campo_telefono.fill(telefono)

    def error_de_campo(self, campo: str) -> Locator:
        """campo = 'direccion' o 'telefono' -> data-test="error-<campo>"."""
        return self.page.get_by_test_id(f"error-{campo}")

    def leer_cobro(self) -> dict:
        return {
            "monto": self.leer_colones("cobro-monto"),
            "descuento": self.leer_colones("cobro-descuento"),
            "envio": self.leer_colones("cobro-envio"),
            "total": self.leer_colones("cobro-total"),
        }

    def intentar_revisar(self) -> None:
        self.boton_revisar.click()

    def revisar_y_confirmar(self) -> None:
        self.boton_revisar.click()
        self.etapa_revision.wait_for(state="visible")                 # espera explícita

    # ───────────── Paso 3 · Confirmación ─────────────
    def leer_revision(self) -> dict:
        return {
            "direccion": self.page.get_by_test_id("rev-direccion").inner_text(),
            "telefono": self.page.get_by_test_id("rev-telefono").inner_text(),
            "cupon": self.page.get_by_test_id("rev-cupon").inner_text(),
            "monto": self.leer_colones("rev-monto"),
            "descuento": self.leer_colones("rev-descuento"),
            "envio": self.leer_colones("rev-envio"),
            "total": self.leer_colones("rev-total"),
        }

    def aceptar_condiciones(self) -> None:
        self.casilla_acepto.check()                                   # checkbox
        expect(self.boton_confirmar).to_be_enabled()                  # espera explícita

    def confirmar_pedido(self) -> str:
        """Pulsa Confirmar, espera el 201 de POST /pedidos y devuelve el número de pedido."""
        with self.page.expect_response(                               # espera explícita (red)
            lambda r: r.url.endswith("/api/v1/pedidos") and r.request.method == "POST"
        ) as respuesta:
            self.boton_confirmar.click()
        assert respuesta.value.status == 201, f"POST /pedidos respondió {respuesta.value.status}"
        self.etapa_confirmado.wait_for(state="visible")               # espera explícita
        return self.numero_pedido.inner_text().strip()

    def ver_mis_pedidos(self):
        from paginas.pedidos_pagina import PedidosPagina
        self.boton_ver_pedidos.click()
        return PedidosPagina(self.page).esperar_carga()
