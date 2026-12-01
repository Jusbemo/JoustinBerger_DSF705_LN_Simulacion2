"""Lectura de los archivos de datos externos (carpeta /datos). Ningún dato queda quemado en las pruebas."""
import json
from pathlib import Path

CARPETA_DATOS = Path(__file__).resolve().parent.parent / "datos"


def cargar_datos(nombre_archivo: str) -> dict:
    return json.loads((CARPETA_DATOS / nombre_archivo).read_text(encoding="utf-8"))
