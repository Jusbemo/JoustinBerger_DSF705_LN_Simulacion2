"""Configuración del ambiente y las dos llamadas a la API que la suite necesita:
comprobar la salud del sistema y devolverlo a su estado base antes de cada prueba."""
import json
import os
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CONFIG = json.loads((RAIZ / "config" / "ambiente.json").read_text(encoding="utf-8"))
BASE_URL = os.getenv("BASE_URL", CONFIG["base_url"]).rstrip("/")
API = BASE_URL + CONFIG["api"]

# El sistema es local: se ignora cualquier proxy configurado en la máquina.
_cliente = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _llamar(metodo: str, ruta: str) -> dict:
    peticion = urllib.request.Request(API + ruta, method=metodo, headers={"Accept": "application/json"})
    with _cliente.open(peticion, timeout=10) as respuesta:
        cuerpo = respuesta.read()
        return json.loads(cuerpo) if cuerpo else {}


def salud() -> dict:
    """GET /salud. Debe responder estado=ok."""
    return _llamar("GET", "/salud")


def reiniciar_ambiente() -> dict:
    """POST /admin/reiniciar sin token: productos, cupones, pedidos y usuarios vuelven al estado base."""
    return _llamar("POST", "/admin/reiniciar")
