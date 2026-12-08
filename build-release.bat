@echo off
rem Compila AlphaSavings y la instala en %LOCALAPPDATA%\AlphaSavings\versiones\<version> con acceso directo en el escritorio.
cd /d "%~dp0"
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
call npx tauri build --no-bundle || goto :fail
node scripts\install.mjs || goto :fail
echo.
echo Listo.
pause
exit /b 0
:fail
echo.
echo No se pudo compilar o instalar AlphaSavings. Revisa los mensajes de arriba.
pause
exit /b 1
