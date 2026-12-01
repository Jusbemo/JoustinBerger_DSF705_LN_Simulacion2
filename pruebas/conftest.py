"""Configuración compartida de la suite web.

- Levanta Chromium con Playwright y configura get_by_test_id para el atributo data-test.
- Reinicia el ambiente antes de cada prueba: ninguna prueba depende de lo que dejó otra.
- En cada fallo toma una captura de pantalla completa, la guarda en reportes/capturas/
  y la incrusta en el reporte HTML auto-contenido (pytest-html --self-contained-html).
"""
import base64
import html
import os
import re
from datetime import datetime

import pytest
from playwright.sync_api import expect, sync_playwright

from soporte.ambiente import BASE_URL, CONFIG, RAIZ, reiniciar_ambiente, salud

try:
    import pytest_html
except ImportError:  # sin pytest-html las pruebas corren igual; solo no hay reporte HTML
    pytest_html = None

CAPTURAS = RAIZ / "reportes" / "capturas"
VER_NAVEGADOR = os.getenv("VER_NAVEGADOR") == "1"   # VER_NAVEGADOR=1 -> se ve el navegador
LENTO_MS = int(os.getenv("LENTO_MS", "0"))          # LENTO_MS=300 -> cámara lenta para la defensa

# Tiempo máximo de las esperas explícitas con expect(...)
expect.set_options(timeout=CONFIG["timeout_ms"])


# ───────────────────────────── Ambiente ─────────────────────────────
@pytest.fixture(scope="session", autouse=True)
def sistema_disponible(request):
    """Antes de empezar: el sistema tiene que estar arriba. Si no, se corta con un mensaje claro."""
    try:
        estado = salud()
    except Exception as e:  # noqa: BLE001
        pytest.exit(
            f"No hay conexión con Andén Lab en {BASE_URL} ({e}). "
            "Levántelo en otra terminal con:  node sut/servidor.js",
            returncode=3,
        )
    _anotar_entorno(request.config, "Sistema", f"Andén Lab {estado.get('version')} · ambiente {estado.get('ambiente')}")
    return estado


@pytest.fixture(autouse=True)
def ambiente_limpio():
    """Cada prueba arranca del estado base (inventario, cupones y pedidos sembrados)."""
    reiniciar_ambiente()
    yield


# ───────────────────────────── Navegador ─────────────────────────────
@pytest.fixture(scope="session")
def motor_playwright():
    with sync_playwright() as p:
        # El portal usa data-test (no data-testid): se configura una sola vez.
        p.selectors.set_test_id_attribute("data-test")
        yield p


@pytest.fixture(scope="session")
def navegador(motor_playwright, request):
    nav = motor_playwright.chromium.launch(headless=not VER_NAVEGADOR, slow_mo=LENTO_MS)
    _anotar_entorno(request.config, "Navegador", f"Chromium {nav.version}")
    yield nav
    nav.close()


@pytest.fixture
def pagina(navegador):
    """Una pestaña nueva y limpia por prueba (contexto aislado: sin sesión previa)."""
    contexto = navegador.new_context(base_url=BASE_URL, locale="es-CR", viewport=CONFIG["viewport"])
    contexto.set_default_timeout(CONFIG["timeout_ms"])
    page = contexto.new_page()
    yield page
    contexto.close()


# ───────────────────────────── Evidencia y reporte ─────────────────────────────
@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    resultado = yield
    reporte = resultado.get_result()
    reporte.proposito = _proposito(item)

    if reporte.when not in ("setup", "call") or not reporte.failed:
        return
    page = item.funcargs.get("pagina")
    if page is None or page.is_closed():
        return

    CAPTURAS.mkdir(parents=True, exist_ok=True)
    nombre = re.sub(r"[^A-Za-z0-9_.-]+", "_", item.nodeid.split("::", 1)[-1])[:90]
    archivo = CAPTURAS / f"{datetime.now():%Y%m%d-%H%M%S}_{nombre}.png"
    try:
        png = page.screenshot(path=str(archivo), full_page=True)
    except Exception as e:  # noqa: BLE001
        reporte.sections.append(("Captura del fallo", f"No se pudo tomar la captura: {e}"))
        return

    reporte.sections.append(("Captura del fallo", f"{archivo.relative_to(RAIZ)} · URL: {page.url}"))
    if pytest_html is not None:
        extras = getattr(reporte, "extras", [])
        extras.append(pytest_html.extras.png(base64.b64encode(png).decode("ascii"), "Captura del fallo"))
        extras.append(pytest_html.extras.url(page.url, "URL al fallar"))
        reporte.extras = extras


def _proposito(item) -> str:
    """Propósito del caso: de la fila de datos si es data driven; si no, del docstring."""
    caso = getattr(getattr(item, "callspec", None), "params", {}).get("caso")
    if isinstance(caso, dict) and caso.get("proposito"):
        return caso["proposito"]
    doc = (getattr(item, "function", None).__doc__ or "").strip()
    return doc.splitlines()[0] if doc else ""


def _anotar_entorno(config, clave, valor):
    """Agrega una línea a la tabla «Environment» del reporte (si pytest-html está instalado)."""
    try:
        from pytest_metadata.plugin import metadata_key
        config.stash[metadata_key][clave] = valor
    except Exception:  # noqa: BLE001
        pass


@pytest.hookimpl(optionalhook=True)
def pytest_metadata(metadata, config):
    metadata["URL del portal"] = BASE_URL
    metadata["Ejecutado"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")


@pytest.hookimpl(optionalhook=True)
def pytest_html_report_title(report):
    report.title = "Simulación 2 · Suite Web GUI · Andén Lab"


@pytest.hookimpl(optionalhook=True)
def pytest_html_results_table_header(cells):
    cells.insert(2, "<th>Propósito</th>")


@pytest.hookimpl(optionalhook=True)
def pytest_html_results_table_row(report, cells):
    cells.insert(2, f"<td>{html.escape(getattr(report, 'proposito', ''))}</td>")
