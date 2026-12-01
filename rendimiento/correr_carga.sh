#!/usr/bin/env bash
# Simulación 2 · Parte B · corre los tres niveles de carga (macOS / Linux)
# Uso:  bash rendimiento/correr_carga.sh      (con el servidor arriba en otra terminal)
set -euo pipefail
cd "$(dirname "$0")"

JMETER="${JMETER:-jmeter}"
DURACION="${DURACION:-300}"

command -v "$JMETER" >/dev/null || { echo "No encuentro JMeter. Use: JMETER=/ruta/apache-jmeter-5.6.3/bin/jmeter bash $0"; exit 1; }
curl -sf http://localhost:3000/api/v1/salud >/dev/null || { echo "El servidor no responde. Levántelo con: node sut/servidor.js"; exit 1; }

for N in ${1:-10 50 100}; do
  echo; echo "===== Nivel de $N usuarios: rampa $N s, duración $DURACION s ====="
  rm -rf "resultados/${N}vu"; mkdir -p "resultados/${N}vu"
  "$JMETER" -n -t plan_campana.jmx -q reporte.properties \
    -Jusuarios="$N" -Jrampa="$N" -Jduracion="$DURACION" \
    -l "resultados/${N}vu/resultados.jtl" -j "resultados/${N}vu/jmeter.log" \
    -e -o "resultados/${N}vu/reporte"
done

python3 resumen_metricas.py
