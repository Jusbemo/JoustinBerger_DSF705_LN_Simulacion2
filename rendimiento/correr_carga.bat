@echo off
setlocal EnableExtensions
REM ==================================================================
REM  Simulacion 2 - Parte B - corre los tres niveles de carga en orden
REM
REM  Hace lo mismo que en clase con la ventana de JMeter: correr el
REM  plan, guardar los resultados en un .jtl y generar el reporte HTML.
REM  La diferencia es que lo hace sin ventana (como recomienda JMeter
REM  para pruebas de carga) y para 10, 50 y 100 usuarios seguidos.
REM
REM  Uso (desde la carpeta del proyecto):  rendimiento\correr_carga.bat
REM  Solo un nivel, por ejemplo 100:      rendimiento\correr_carga.bat 100
REM  Antes: el servidor arriba en otra terminal (node sut\servidor.js)
REM  Tarda unos 16 minutos.
REM ==================================================================
cd /d "%~dp0"
if not defined DURACION set "DURACION=300"

REM --- 1. Ubicar JMeter (acepta la carpeta, la carpeta bin o jmeter.bat; con o sin comillas)
set "JAR="
if not defined JMETER goto buscar_jmeter
set "JMETER=%JMETER:"=%"
if exist "%JMETER%\bin\ApacheJMeter.jar" set "JAR=%JMETER%\bin\ApacheJMeter.jar"
if exist "%JMETER%\ApacheJMeter.jar" set "JAR=%JMETER%\ApacheJMeter.jar"
for %%F in ("%JMETER%") do if exist "%%~dpFApacheJMeter.jar" set "JAR=%%~dpFApacheJMeter.jar"
:buscar_jmeter
if not defined JAR call :probar "%USERPROFILE%\Desktop\JMeter\JMeter\apache-jmeter-5.6.3"
if not defined JAR call :probar "%USERPROFILE%\Desktop\JMeter\apache-jmeter-5.6.3"
if not defined JAR call :probar "%USERPROFILE%\Desktop\apache-jmeter-5.6.3"
if not defined JAR call :probar "%USERPROFILE%\OneDrive\Desktop\JMeter\JMeter\apache-jmeter-5.6.3"
if not defined JAR call :probar "%USERPROFILE%\OneDrive\Desktop\apache-jmeter-5.6.3"
if not defined JAR call :probar "%USERPROFILE%\Downloads\apache-jmeter-5.6.3"
if not defined JAR call :probar "C:\apache-jmeter-5.6.3"
if not defined JAR goto sin_jmeter
echo  JMeter: %JAR%

REM --- 2. Ubicar Java (primero el del PATH; si no, JAVA_HOME)
set "JAVA=java"
java -version >nul 2>nul
if not errorlevel 1 goto java_ok
if not defined JAVA_HOME goto sin_java
set "JAVA_HOME=%JAVA_HOME:"=%"
set "JAVA=%JAVA_HOME%\bin\java.exe"
if exist "%JAVA%" goto java_ok
goto sin_java
:java_ok

REM --- 3. El servidor tiene que estar arriba
curl --noproxy "*" -sf http://localhost:3000/api/v1/salud >nul 2>nul
if errorlevel 1 goto sin_servidor

REM --- 4. Los niveles de carga (o solo uno:  correr_carga.bat 100)
if "%~1"=="" goto todos_los_niveles
call :nivel %~1
if errorlevel 1 exit /b 1
goto tabla
:todos_los_niveles
call :nivel 10
if errorlevel 1 exit /b 1
call :nivel 50
if errorlevel 1 exit /b 1
call :nivel 100
if errorlevel 1 exit /b 1

REM --- 5. Tabla de metricas frente a los umbrales
:tabla
echo.
echo ===== Tabla de metricas frente a los umbrales =====
where python >nul 2>nul
if errorlevel 1 (py resumen_metricas.py) else (python resumen_metricas.py)
echo.
echo  Listo. Reportes HTML en rendimiento\resultados\10vu\reporte\index.html, 50vu y 100vu
echo  Tabla de metricas en rendimiento\resultados\resumen.md
exit /b 0


:nivel
set "N=%~1"
echo.
echo ===== Nivel de %N% usuarios: rampa %N% s, duracion %DURACION% s =====
if exist "resultados\%N%vu" rmdir /s /q "resultados\%N%vu"
mkdir "resultados\%N%vu"
"%JAVA%" -Duser.language=en -Duser.region=EN -Xms512m -Xmx1g -jar "%JAR%" -n -t plan_campana.jmx -q reporte.properties -Jusuarios=%N% -Jrampa=%N% -Jduracion=%DURACION% -l "resultados\%N%vu\resultados.jtl" -j "resultados\%N%vu\jmeter.log" -e -o "resultados\%N%vu\reporte"
if errorlevel 1 goto error_nivel
if not exist "resultados\%N%vu\reporte\index.html" goto error_nivel
exit /b 0

:error_nivel
echo.
echo  JMeter no termino bien el nivel de %N% usuarios.
echo  Mande el archivo rendimiento\resultados\%N%vu\jmeter.log para revisarlo.
exit /b 1

:probar
if exist "%~1\bin\ApacheJMeter.jar" set "JAR=%~1\bin\ApacheJMeter.jar"
exit /b 0

:sin_jmeter
echo.
echo  No encuentro JMeter 5.6.3. Escriba la carpeta donde esta, SIN comillas, y vuelva a correr:
echo    set JMETER=C:\ruta\apache-jmeter-5.6.3
exit /b 1

:sin_java
echo.
echo  No encuentro Java. JMeter necesita Java 11 o superior instalado.
exit /b 1

:sin_servidor
echo.
echo  El servidor no responde en http://localhost:3000
echo  Levantelo en otra terminal con:  node sut\servidor.js
exit /b 1
