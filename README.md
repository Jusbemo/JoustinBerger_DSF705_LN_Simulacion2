# Simulación 2 · Noche de lanzamiento · DSF-705

Suite automatizada del flujo crítico web (Parte A) y prueba de carga con umbrales (Parte B) sobre **Andén Lab v2.0.0**, el sistema del curso, corriendo en local y aislado. El objetivo es responder con evidencia la pregunta del gerente: **¿salimos o no salimos?**

| Parte | Herramienta | Resultado |
|---|---|---|
| A · Web GUI | Python + Playwright + pytest + pytest-html | `reportes/reporte.html` (auto-contenido, con captura en cada fallo) |
| B · Rendimiento | Apache JMeter 5.6.3 | `rendimiento/resultados/<N>vu/reporte/index.html` y `rendimiento/resultados/resumen.md` |

## Requisitos

- **Node.js 18 o superior**, para levantar el sistema.
- **Python 3.10 o superior**, para la Parte A.
- **Java 11 o superior y JMeter 5.6.3**, para la Parte B. El script de carga busca JMeter en el Escritorio y en Descargas; si está en otro lado, use `set JMETER=C:\ruta\apache-jmeter-5.6.3` (sin comillas).

## Cómo se ejecuta

**Terminal 1: levantar el sistema** (se deja abierta):

```
node sut\servidor.js
```

**Terminal 2: instalar** (solo la primera vez):

```
python -m pip install -r requirements.txt
python -m playwright install chromium
```

**Parte A · suite web** (≈ 15 s, un solo comando):

```
python -m pytest
```

El reporte queda en `reportes/reporte.html`. Antes de cada prueba el ambiente se reinicia solo.

Evidencia de la captura en cada fallo: este comando corre la prueba de hallazgos, que **falla a propósito** porque encuentra un defecto real:

```
python -m pytest -m defecto --html=reportes/reporte_hallazgos.html --self-contained-html
```

Para ver el navegador durante la defensa: `set VER_NAVEGADOR=1` y `set LENTO_MS=400` antes de `python -m pytest`.

**Parte B · carga** (≈ 16 min, un solo comando):

```
rendimiento\correr_carga.bat
```

Corre 10, 50 y 100 usuarios virtuales (5 minutos por nivel), genera un reporte HTML de JMeter por nivel y al final escribe `rendimiento/resultados/resumen.md` con promedio, p90, p95, máximo, throughput y tasa de error comparados con los umbrales. En macOS o Linux se usa `bash rendimiento/correr_carga.sh`.

Es lo mismo que se hace con la ventana de JMeter (correr el plan, guardar el `.jtl` y usar *Tools → Generate HTML report*), pero sin ventana, porque JMeter recomienda no medir carga con la interfaz abierta: la ventana consume CPU y memoria y altera las métricas. Para **ver** el plan, por ejemplo en la defensa, se abre `rendimiento/plan_campana.jmx` en JMeter con *File → Open*: ahí aparece el árbol como en clase.

## Estructura

```
sut/                   Andén Lab tal cual lo entregó el curso (servidor.js + portal). No se modifica.
config/ambiente.json   URL, navegador y tiempo máximo de espera
paginas/               Page Objects: base, login, catálogo, pedido (3 pasos) y pedidos
pruebas/               conftest.py (navegador, reinicio, capturas) y las pruebas
datos/                 login.json (6 filas: 2 positivas, 4 negativas) y pedido.json
soporte/               lectura de datos y llamadas a la API (salud y reinicio)
reportes/              último reporte HTML de la suite y capturas de fallos
rendimiento/           escenario.md, umbrales.json, plan_campana.jmx, scripts y resultados
informe/               decisión go / no-go argumentada (PDF)
```

## Trazabilidad con el enunciado

| El enunciado pide | Dónde está |
|---|---|
| Flujo crítico: autenticación + flujo de negocio de al menos 3 pasos | `pruebas/test_flujo_pedido.py::test_flujo_critico_pedido_con_cupon`: login, productos, envío y cupón, confirmación y verificación en «Pedidos» |
| Page Objects | `paginas/*.py`. Las pruebas no contienen ni un selector |
| Cero XPath absolutos | Todo se localiza con `get_by_test_id` (atributo `data-test`). No hay XPath de ningún tipo |
| Esperas explícitas | `wait_for_url`, `locator.wait_for(state=...)`, `expect(...).to_be_enabled()` y `expect_response(...)`, marcadas con el comentario `# espera explícita`. No hay ningún `sleep` |
| Interacción completa | escribir con limpieza previa (`fill`), clic, radio, checkbox, lista desplegable (`select_option`), área de texto, teclado (`Escape`) y ventana modal |
| Manejo de un mensaje de usuario | aviso de error del login (`role="alert"`), mensajes bajo el campo, estado del cupón, toasts y «¡Pedido confirmado!» |
| Data driven del login con ≥ 6 filas (2 positivas, 4 negativas) | `datos/login.json` → `pruebas/test_login.py` |
| Reporte auto-contenido con captura en cada fallo | `pytest.ini` (`--self-contained-html`) y el hook `pytest_runtest_makereport` en `pruebas/conftest.py` |
| Escenario en cinco líneas con umbrales acordados antes | `rendimiento/escenario.md` (con su commit anterior al de los resultados) |
| Dos o más niveles de carga con promedio, p90, p95, máximo, throughput y error | 10, 50 y 100 usuarios → `rendimiento/resultados/resumen.md` |
| Lectura frente a umbrales, hipótesis y decisión go / no-go | `informe/` |

## Git

El orden de los commits es parte de la evidencia: los umbrales se suben **antes** que los resultados.

```
git init
git add .
git commit -m "Suite web, datos, plan de carga y escenario con umbrales"
REM ... correr la suite y la carga ...
git add .
git commit -m "Resultados: reporte de la suite y corridas de 10, 50 y 100 usuarios"
git branch -M main
git remote add origin https://github.com/<usuario>/<repo>.git
git push -u origin main
```
