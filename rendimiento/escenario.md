# Parte B · Escenario de carga y umbrales

**Acordado el 30 de noviembre de 2026, antes de ejecutar la primera corrida.** El historial de Git lo demuestra: este archivo se sube en un commit anterior al de los resultados.

## El escenario en cinco líneas

1. **Qué se prueba:** el flujo crítico de la campaña en Andén Lab v2.0.0 local (`http://localhost:3000`): iniciar sesión → consultar el catálogo → validar el cupón `CAMPANA20` sobre ₡35 000 → confirmar el pedido.
2. **Quién lo hace:** cada usuario virtual es un cliente con cuenta propia (`carga_1` … `carga_N`, rol operador), porque el límite de 60 validaciones por minuto es **por usuario** y una cuenta compartida falsearía el resultado con errores 429.
3. **Cómo se comporta:** inicia sesión una vez y repite catálogo → validar → pedido con una pausa aleatoria de 2 a 4 s antes de cada paso (ciclo ≈ 9 s), el ritmo de un cliente que llega a las 7 a. m. con la compra decidida.
4. **Cuánta carga:** tres niveles de 5 minutos cada uno con 10, 50 y 100 usuarios simultáneos (100 es la campaña) y una rampa de un usuario por segundo. JMeter y el servidor corren en la misma máquina, y el plan reinicia el ambiente al empezar.
5. **Cuándo se aprueba:** p95 < 800 ms en cada transacción, errores < 1 % y al menos 1,375 validaciones/s con 50 y 100 usuarios. Además se registran el promedio, el p90, el máximo y el throughput.

## Umbrales

| Métrica | Umbral | De dónde sale |
|---|---|---|
| Percentil 95 de cada transacción | **< 800 ms** | Acuerdo de nivel de servicio del caso (especificación del SUT, Tabla IV). Es más estricto que los 2 s del enunciado. |
| Tasa de error total | **< 1 %** | Mismo acuerdo de nivel de servicio. |
| Throughput mínimo de validaciones de cupón | **≥ 1,375 por segundo** con 50 y 100 usuarios | Pico del negocio: 180 000 pedidos × 11 % ÷ 14 400 s (especificación, derivación de la Tabla IV). Con 10 usuarios no aplica, porque ese nivel es la línea base. |

También se registran el promedio, el p90, el máximo y el throughput total, aunque no tienen umbral.

## Criterio de decisión (fijado antes de ver los números)

| Decisión | Cuándo |
|---|---|
| **GO** | Con 100 usuarios se cumplen los tres umbrales y la suite web pasa completa. |
| **GO con condiciones** | Con 100 usuarios se cumplen los umbrales, pero hay un riesgo identificado (en la suite web, en el escenario o en el ambiente) que necesita una mitigación concreta antes o durante la campaña. |
| **NO-GO** | Con 100 usuarios se incumple el p95 o el error, o falla el flujo crítico de la suite web. |

## Transacciones del plan (`plan_campana.jmx`)

| Etiqueta | Petición | Verificación |
|---|---|---|
| `01 Login` | `POST /api/v1/auth/login` (una vez por cliente) | código 200; extrae el token |
| `02 Catalogo` | `GET /api/v1/productos?activo=true&limite=100` | código 200 |
| `03 Validar cupon` | `POST /api/v1/cupones/validar` con `CAMPANA20` y ₡35 000 | código 200 y `total = 28000` |
| `04 Confirmar pedido` | `POST /api/v1/pedidos` con `Idempotency-Key` | código 201 y `total = 28000` |

La preparación (grupo *setUp*) reinicia el ambiente y crea el producto `combo-campana`, el cupón `CAMPANA20` y las cuentas `carga_N`. Sus peticiones empiezan con `00` y el reporte las excluye (`reporte.properties`), así que no afectan las métricas.

## Parámetros (se cambian desde la línea de comandos)

| Parámetro | Por omisión | Ejemplo |
|---|---|---|
| Usuarios | 10 | `-Jusuarios=100` |
| Rampa (s) | 10 | `-Jrampa=100` |
| Duración total (s) | 300 | `-Jduracion=300` |
| Pausa fija (ms) | 2000 | `-Jpausa=2000` |
| Pausa aleatoria adicional (ms) | 2000 | `-Jpausa_rango=2000` |
| Servidor | localhost:3000 | `-Jhost=localhost -Jpuerto=3000` |
