@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   Webtoon Studio - Gerador de Executavel Windows
echo ==================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado neste PC.
  echo Instale o Node.js 22 LTS em https://nodejs.org/ e rode este arquivo novamente.
  pause
  exit /b 1
)

for /f "delims=" %%v in ('node -v') do echo Node.js detectado: %%v
echo.

if not exist "chaves_api.txt" if exist "chaves_api.example.txt" copy /y "chaves_api.example.txt" "chaves_api.txt" >nul

echo [1/3] Instalando dependencias do projeto...
echo (Aguarde, pode levar alguns minutos na primeira vez)
call npm install --legacy-peer-deps --no-audit --no-fund > "build_exe.log" 2>&1
if errorlevel 1 goto erro_npm

echo [2/3] Instalando Electron e Electron Builder...
call npm install -D electron electron-builder --legacy-peer-deps --no-audit --no-fund >> "build_exe.log" 2>&1
if errorlevel 1 goto erro_electron

echo [3/3] Compilando interface, servidor e gerando o .exe...
call npm run dist:win >> "build_exe.log" 2>&1
if errorlevel 1 goto erro_build

if not exist "release\*.exe" goto erro_sem_exe

if exist "chaves_api.txt" (
  copy /y "chaves_api.txt" "release\chaves_api.txt" >nul
) else if exist "chaves_api.example.txt" (
  copy /y "chaves_api.example.txt" "release\chaves_api.txt" >nul
)
if exist ".env" copy /y ".env" "release\.env" >nul

echo.
echo ==================================================
echo   PRONTO! Executavel gerado na pasta release\
echo   Abra o arquivo release\chaves_api.txt no Bloco de Notas
echo   e cole sua GEMINI_API_KEY (ou clique em Configuracoes no app).
echo ==================================================
echo.
dir /b "release\*.exe"
echo.
start "" "release"
pause
exit /b 0

:erro_npm
echo [ERRO] Falha ao instalar dependencias (npm install).
goto mostrar_log

:erro_electron
echo [ERRO] Falha ao instalar electron / electron-builder.
goto mostrar_log

:erro_build
echo [ERRO] Falha ao gerar o executavel (npm run dist:win).
goto mostrar_log

:erro_sem_exe
echo [ERRO] O comando terminou, mas nenhum arquivo .exe apareceu na pasta release\.
goto mostrar_log

:mostrar_log
echo.
echo Ultimas linhas de build_exe.log:
echo --------------------------------------------------
powershell -NoProfile -Command "if (Test-Path 'build_exe.log') { Get-Content 'build_exe.log' -Tail 30 }"
echo --------------------------------------------------
echo Abra o arquivo build_exe.log para ver o detalhe completo.
pause
exit /b 1
