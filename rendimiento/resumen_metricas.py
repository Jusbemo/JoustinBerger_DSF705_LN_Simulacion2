"""Lee el reporte de JMeter de cada nivel de carga y arma la tabla de métricas frente a los umbrales.

Uso (desde la raíz del proyecto o desde /rendimiento):
    python rendimiento/resumen_metricas.py

Busca  rendimiento/resultados/<N>vu/reporte/statistics.json  (lo genera JMeter con -e -o).
Si no existe, calcula las mismas métricas desde  resultados.jtl.
Escribe el resultado en  rendimiento/resultados/resumen.md  y lo muestra en pantalla.
"""
import csv
import json
import math
import re
import sys
from datetime import datetime
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RESULTADOS = AQUI / "resultados"
UMBRALES = json.loads((AQUI / "umbrales.json").read_text(encoding="utf-8"))
PREFIJOS = tuple(UMBRALES["prefijo_transacciones"])


def desde_statistics(ruta: Path) -> dict:
    datos = json.loads(ruta.read_text(encoding="utf-8"))
    filas = {}
    for etiqueta, d in datos.items():
        if etiqueta != "Total" and not etiqueta.startswith(PREFIJOS):
            continue
        filas[etiqueta] = {
            "muestras": d.get("sampleCount", 0),
            "promedio": d.get("meanResTime", 0.0),
            "p90": d.get("pct1ResTime", 0.0),
            "p95": d.get("pct2ResTime", 0.0),
            "maximo": d.get("maxResTime", 0.0),
            "throughput": d.get("throughput", 0.0),
            "error_pct": d.get("errorPct", 0.0),
        }
    return filas


def _percentil(valores_ordenados, p):
    """Percentil por rango más cercano (el mismo criterio que usa JMeter en el reporte)."""
    if not valores_ordenados:
        return 0.0
    k = max(0, math.ceil(p / 100 * len(valores_ordenados)) - 1)
    return float(valores_ordenados[k])


def _milisegundos(valor: str) -> int:
    """timeStamp del .jtl: epoch en ms o fecha (jmeter.save.saveservice.timestamp_format)."""
    if valor.isdigit():
        return int(valor)
    for formato in ("%Y/%m/%d %H:%M:%S.%f", "%Y/%m/%d %H:%M:%S", "%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S"):
        try:
            return int(datetime.strptime(valor, formato).timestamp() * 1000)
        except ValueError:
            continue
    raise ValueError(f"Formato de timeStamp desconocido en el .jtl: {valor}")


def desde_jtl(ruta: Path) -> dict:
    grupos = {}
    with ruta.open(encoding="utf-8", newline="") as f:
        for fila in csv.DictReader(f):
            etiqueta = fila["label"]
            if not etiqueta.startswith(PREFIJOS):
                continue
            for clave in (etiqueta, "Total"):
                g = grupos.setdefault(clave, {"t": [], "ok": 0, "err": 0, "ini": None, "fin": None})
                inicio, duracion = _milisegundos(fila["timeStamp"]), int(fila["elapsed"])
                g["t"].append(duracion)
                g["ok" if fila["success"] == "true" else "err"] += 1
                g["ini"] = inicio if g["ini"] is None else min(g["ini"], inicio)
                g["fin"] = inicio + duracion if g["fin"] is None else max(g["fin"], inicio + duracion)
    filas = {}
    for etiqueta, g in grupos.items():
        t = sorted(g["t"])
        n = len(t)
        segundos = max((g["fin"] - g["ini"]) / 1000, 0.001)
        filas[etiqueta] = {
            "muestras": n,
            "promedio": sum(t) / n,
            "p90": _percentil(t, 90),
            "p95": _percentil(t, 95),
            "maximo": float(t[-1]),
            "throughput": n / segundos,
            "error_pct": 100 * g["err"] / n,
        }
    return filas


def evaluar(usuarios: int, filas: dict) -> dict:
    transacciones = {k: v for k, v in filas.items() if k != "Total"}
    p95_peor = max((v["p95"] for v in transacciones.values()), default=0.0)
    error_total = filas.get("Total", {}).get("error_pct", 0.0)
    validar = filas.get(UMBRALES["transaccion_validar"], {}).get("throughput", 0.0)
    aplica_tp = usuarios in UMBRALES["niveles_con_throughput"]
    cumple_p95 = p95_peor < UMBRALES["p95_ms_max"]
    cumple_err = error_total < UMBRALES["error_pct_max"]
    cumple_tp = (validar >= UMBRALES["validaciones_por_s_min"]) if aplica_tp else None
    return {
        "p95_peor": p95_peor, "cumple_p95": cumple_p95,
        "error_total": error_total, "cumple_err": cumple_err,
        "validaciones_s": validar, "cumple_tp": cumple_tp,
        "cumple": cumple_p95 and cumple_err and (cumple_tp in (True, None)),
    }


def marca(valor):
    return "no aplica" if valor is None else ("✔ cumple" if valor else "✘ NO cumple")


def main() -> int:
    niveles = []
    for carpeta in RESULTADOS.glob("*vu"):
        m = re.fullmatch(r"(\d+)vu", carpeta.name)
        if not m:
            continue
        stats, jtl = carpeta / "reporte" / "statistics.json", carpeta / "resultados.jtl"
        if stats.exists():
            filas, fuente = desde_statistics(stats), "statistics.json del reporte HTML"
        elif jtl.exists():
            filas, fuente = desde_jtl(jtl), "resultados.jtl (no se encontró el reporte HTML)"
        else:
            continue
        niveles.append((int(m.group(1)), filas, fuente))

    if not niveles:
        print("No hay resultados todavía. Corra primero:  rendimiento\\correr_carga.bat")
        return 1
    niveles.sort()

    u = UMBRALES
    salida = [
        "# Parte B · Resultados frente a los umbrales",
        "",
        f"Umbrales acordados antes de ejecutar: p95 < {u['p95_ms_max']} ms por transacción, "
        f"errores < {u['error_pct_max']} %, validaciones ≥ {u['validaciones_por_s_min']}/s "
        f"con {' y '.join(map(str, u['niveles_con_throughput']))} usuarios.",
        "",
        "## Resumen por nivel",
        "",
        "| Usuarios | p95 más alto (ms) | Error total | Validaciones/s | p95 | Error | Throughput | Nivel |",
        "|---:|---:|---:|---:|---|---|---|---|",
    ]
    for usuarios, filas, _ in niveles:
        e = evaluar(usuarios, filas)
        salida.append(
            f"| {usuarios} | {e['p95_peor']:.1f} | {e['error_total']:.2f} % | {e['validaciones_s']:.2f} | "
            f"{marca(e['cumple_p95'])} | {marca(e['cumple_err'])} | {marca(e['cumple_tp'])} | "
            f"**{'CUMPLE' if e['cumple'] else 'NO CUMPLE'}** |"
        )

    for usuarios, filas, fuente in niveles:
        salida += [
            "",
            f"## {usuarios} usuarios virtuales",
            f"_Fuente: {fuente}_",
            "",
            "| Transacción | Muestras | Promedio (ms) | p90 (ms) | p95 (ms) | Máximo (ms) | Throughput (/s) | Error |",
            "|---|---:|---:|---:|---:|---:|---:|---:|",
        ]
        for etiqueta in sorted(filas, key=lambda k: (k == "Total", k)):
            f = filas[etiqueta]
            nombre = f"**{etiqueta}**" if etiqueta == "Total" else etiqueta
            salida.append(
                f"| {nombre} | {f['muestras']} | {f['promedio']:.1f} | {f['p90']:.1f} | {f['p95']:.1f} | "
                f"{f['maximo']:.1f} | {f['throughput']:.2f} | {f['error_pct']:.2f} % |"
            )

    texto = "\n".join(salida) + "\n"
    (RESULTADOS / "resumen.md").write_text(texto, encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8") if hasattr(sys.stdout, "reconfigure") else None
    print(texto)
    print(f"Guardado en {RESULTADOS / 'resumen.md'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
