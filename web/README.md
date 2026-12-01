# NutriDesk Web e PWA

A interface segue a versão desktop 6.5.6. Usa o protocolo v1 do Worker P1, os mesmos nomes de registros e os três temas da v6.5.6. O navegador e a PWA usam os mesmos arquivos. O build agrupa as bibliotecas abertas de importação e PDF, sem serviços externos.

## Publicação e desktop

O P2 serve a interface e a API no mesmo [endereço do NutriDesk](https://nutridesk-sync-p1.nutricionistaalmeidavh.workers.dev/). O Worker continua usando os vínculos D1 e R2 do P1. A lista de arquivos públicos aponta para um prefixo separado do R2 e só inclui os arquivos do build. O ponto de entrada `server/worker.mjs` recebe o handler P1 e o manifesto de arquivos da versão.

No desktop com este código, vá a **Configurações → Sincronização**. Entre com a mesma conta da web ou crie uma conta. O vínculo pertence ao banco SQLite deste computador. Com a sessão aberta, o desktop sincroniza em segundo plano a cada 45 segundos, ou imediatamente pelo botão **Sincronizar agora**. A sessão fica em memória e pede novo login quando o aplicativo é reiniciado.

Durante uma interrupção de rede, as gravações clínicas continuam locais. O cliente guarda as operações ainda sem confirmação no SQLite. Em uma edição concorrente do mesmo registro, a versão local é preservada e a sessão exibe o conflito.

## Prévia local

Execute na raiz do repositório, com Node.js 24 ou superior.

```bash
npm --prefix web ci
npm --prefix web run build
NUTRIDESK_SYNC_UPSTREAM=http://127.0.0.1:8191 node web/dev-server.mjs
```

Abra `http://127.0.0.1:4173`. A variável indica a origem de um servidor P1 compatível. Se omitida, a interface abre sem acesso à API. O servidor de prévia disponibiliza apenas os arquivos públicos e as rotas de sincronização usadas pela interface. Para publicar, sirva o conteúdo de `web/dist` por HTTPS com a API na mesma origem. As consultas WHO, a leitura de planilhas e a geração do PDF rodam com arquivos do próprio frontend.

O Worker P1 aceita gravações em consultórios com uma origem de sincronização vinculada. Vincule a conta pelo NutriDesk desktop. A interface web oferece cadastro e login, e preserva o vínculo existente. O logout revoga a sessão quando o servidor estiver acessível.

## Fluxos da versão web

- Dashboard com agenda, pacientes recentes, retornos e pendências registradas.
- Cadastro, edição, arquivamento e reativação de pacientes.
- Prontuário com Resumo, Consulta, Avaliações, Plano alimentar, Evolução e Arquivos.
- Agenda com filtros, agendamento, edição e status de consulta. Anamnese em novas versões.
- Avaliação com IMC, composição corporal, gasto energético e macronutrientes. O formulário rejeita estimativas de porcentagem de gordura fora da faixa de 0 a 100.
- Planos com itens de alimentos ou receitas, totais nutricionais e visualização para impressão ou PDF. O prontuário mostra e permite cadastrar metas e substituições.
- Biblioteca com alimentos personalizados, receitas e planos modelo editáveis, ingredientes, templates padrão por tipo e protocolos versionados.
- Central de importação de CSV e XLSX para pacientes, avaliações, exames e alimentos, com prévia, identificação de duplicatas, erros por linha e histórico. Planilhas XLSX são lidas pela primeira aba. Para vincular a um paciente, use e-mail, nome com nascimento ou o ID sincronizado. O ID numérico do SQLite depende da instalação.
- Prontuário com crescimento WHO, referência para gestação e lactação, sete packs clínicos e registro e revisão de exames laboratoriais.
- Envio e download autenticado de documentos e fotos. Exportações CSV de pacientes e agenda.
- Tela de suporte, sincronização manual, temas, manifest de instalação e cache offline da interface.
- Relatório clínico, plano alimentar e documentos de templates com geração local, download e arquivamento automático do PDF exato no prontuário.

Com a rota de gravação atômica habilitada, a web também oferece consulta guiada, agendamento semanal, quinzenal e mensal, correção e histórico de avaliações e novas versões de planos alimentares. A consulta guiada conclui o agendamento, registra a anamnese, indica a entrega do plano, cria pendências e agenda o retorno conforme os campos preenchidos. A nova versão do plano copia itens, metas, distribuição e substituições, e envia a versão anterior para o histórico.

A sessão e os prontuários ficam em memória. O service worker armazena apenas os arquivos da interface. A preferência de tema usa armazenamento local. As gravações usam o ID estável da operação e a versão base, e conflitos exigem revisão. O uso clínico offline continua no desktop.

## Validação e cobertura

```bash
node --test web/*.test.mjs
```

Para habilitar esses fluxos no Worker, importe `withAtomicSync` de `web/server/atomic-sync.mjs` no entrypoint e exporte `withAtomicSync(p1Worker)` como handler padrão. O adaptador usa o binding `DB` e o esquema P1 existente. A rota verifica o vínculo do consultório, recebe até 64 operações e só confirma a gravação se todas puderem ser aplicadas juntas. O frontend consulta a disponibilidade da rota após o login e na atualização manual.

Os lotes de importação são confirmados individualmente. Se a importação for interrompida após um lote confirmado, uma nova prévia detecta os registros já importados. Arquivos legados `.xls` podem ser convertidos para XLSX ou CSV antes da importação web.

O crescimento usa as tabelas WHO 2006/2007 da dependência `pygrowthstandards==0.1.3`. O exportador `tools/export_web_who.py` interpola as tabelas mensais em dias, com eixo ordenado. Peso por estatura permanece disponível para consulta quando existe em um registro sincronizado, conforme os dados já gravados. A prévia local não publica o Worker nem distribui uma versão do instalador.
