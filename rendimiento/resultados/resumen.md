# Parte B · Resultados frente a los umbrales

Umbrales acordados antes de ejecutar: p95 < 800 ms por transacción, errores < 1.0 %, validaciones ≥ 1.375/s con 50 y 100 usuarios.

## Resumen por nivel

| Usuarios | p95 más alto (ms) | Error total | Validaciones/s | p95 | Error | Throughput | Nivel |
|---:|---:|---:|---:|---|---|---|---|
| 10 | 4.0 | 0.00 % | 1.12 | ✔ cumple | ✔ cumple | no aplica | **CUMPLE** |
| 50 | 6.4 | 0.00 % | 5.16 | ✔ cumple | ✔ cumple | ✔ cumple | **CUMPLE** |
| 100 | 4.0 | 0.00 % | 9.41 | ✔ cumple | ✔ cumple | ✔ cumple | **CUMPLE** |

## 10 usuarios virtuales
_Fuente: statistics.json del reporte HTML_

| Transacción | Muestras | Promedio (ms) | p90 (ms) | p95 (ms) | Máximo (ms) | Throughput (/s) | Error |
|---|---:|---:|---:|---:|---:|---:|---:|
| 01 Login | 10 | 3.3 | 4.0 | 4.0 | 4.0 | 1.11 | 0.00 % |
| 02 Catalogo | 328 | 1.7 | 2.0 | 3.0 | 50.0 | 1.11 | 0.00 % |
| 03 Validar cupon | 326 | 1.6 | 2.0 | 3.0 | 9.0 | 1.12 | 0.00 % |
| 04 Confirmar pedido | 325 | 1.7 | 3.0 | 3.0 | 7.0 | 1.11 | 0.00 % |
| **Total** | 989 | 1.7 | 2.0 | 3.0 | 50.0 | 3.30 | 0.00 % |

## 50 usuarios virtuales
_Fuente: statistics.json del reporte HTML_

| Transacción | Muestras | Promedio (ms) | p90 (ms) | p95 (ms) | Máximo (ms) | Throughput (/s) | Error |
|---|---:|---:|---:|---:|---:|---:|---:|
| 01 Login | 50 | 3.3 | 4.0 | 6.4 | 24.0 | 1.02 | 0.00 % |
| 02 Catalogo | 1529 | 1.0 | 2.0 | 2.0 | 55.0 | 5.15 | 0.00 % |
| 03 Validar cupon | 1517 | 1.1 | 2.0 | 2.0 | 35.0 | 5.16 | 0.00 % |
| 04 Confirmar pedido | 1496 | 1.2 | 2.0 | 2.0 | 56.0 | 5.13 | 0.00 % |
| **Total** | 4592 | 1.2 | 2.0 | 2.0 | 56.0 | 15.31 | 0.00 % |

## 100 usuarios virtuales
_Fuente: statistics.json del reporte HTML_

| Transacción | Muestras | Promedio (ms) | p90 (ms) | p95 (ms) | Máximo (ms) | Throughput (/s) | Error |
|---|---:|---:|---:|---:|---:|---:|---:|
| 01 Login | 100 | 2.4 | 3.9 | 4.0 | 6.0 | 1.01 | 0.00 % |
| 02 Catalogo | 2805 | 0.8 | 1.0 | 2.0 | 18.0 | 9.46 | 0.00 % |
| 03 Validar cupon | 2767 | 0.8 | 1.0 | 2.0 | 31.0 | 9.41 | 0.00 % |
| 04 Confirmar pedido | 2736 | 0.8 | 1.0 | 2.0 | 29.0 | 9.42 | 0.00 % |
| **Total** | 8408 | 0.8 | 1.0 | 2.0 | 31.0 | 28.02 | 0.00 % |
