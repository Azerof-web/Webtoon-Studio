# Como gerar o executável Windows (.exe) do Webtoon Studio

Este projeto já vem com Electron (`electron/main.cjs`), `electron-builder.json`, script de empacotamento multiplataforma (`scripts/build-server.mjs`) e o atalho **`criar_exe.bat`**.

## Requisitos no Windows
- **Node.js 22 LTS** ou superior instalado (`node -v`).

## Passo a passo (1 clique)
1. Baixe o novo `.zip` do projeto e extraia em uma pasta (ex.: `Desktop\WebtoonStudio`).
2. Dê dois cliques em **`criar_exe.bat`**.
3. Ele vai automaticamente:
   - Instalar as dependências do projeto e o Electron;
   - Compilar a interface web (`dist/`) e o servidor interno (`dist-server/server.mjs`);
   - Gerar os executáveis na pasta **`release\`** e copiar o arquivo **`chaves_api.txt`** para lá.
4. Abra **`release\chaves_api.txt`** no Bloco de Notas (ou clique em **Configurações > Abrir chaves_api.txt** dentro do programa) e preencha:
   - `GEMINI_API_KEY` (obrigatória)
   - `ELEVENLABS_API_KEY` (opcional)
   - `OPENAI_API_KEY` (opcional)
   Depois salve (`Ctrl+S`) e clique em **Atualizar status** — não precisa nem reiniciar o programa!
5. Dê dois cliques no **`Webtoon Studio 1.0.0.exe`** (portátil) ou instale usando **`Webtoon Studio Setup 1.0.0.exe`**.
   - O executável portátil lê automaticamente o **`chaves_api.txt`** na mesma pasta real do `.exe` (suportando UTF-8 com ou sem BOM).
   - Se a versão instalada estiver em uma pasta somente leitura (como `Program Files`), o arquivo é salvo em `%APPDATA%\Webtoon Studio\chaves_api.txt`.

## Se algo der errado
O script grava todo o histórico em **`build_exe.log`** na mesma pasta e mostra as últimas linhas na tela. Basta copiar essas linhas se precisar de ajuda!
