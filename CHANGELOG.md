# NutriDesktop 6.6.0 — Interface clínica e evolução nutricional

- Interface renovada com hierarquia visual, superfícies diferenciadas e ícones locais; controles de seleção, calendário e campos numéricos modernizados.
- Dashboard, agenda, prontuário e plano alimentar com informações clínicas e nutricionais em destaque.
- Indicadores de energia e macronutrientes preservam os cálculos existentes e sinalizam dados indisponíveis.
- Mantém o funcionamento local e as funcionalidades clínicas atuais, incluindo as ações avançadas do plano e o acompanhamento do portal.
- Inclui as melhorias clínicas e de persistência integradas à main desde a versão 6.5.6 (schema atual 18); backup e atualização opcional preservados.

# NutriDesktop 6.5.6 — Prontuário legível em Windows e notebooks

- Corrige fundo escuro não intencional em Avaliações, Consulta e demais abas do prontuário, preservando os rótulos e o contraste do tema selecionado.
- Corrige datas cortadas na parte inferior dos gráficos da Evolução, com margem fixa no Matplotlib, altura mínima e rolagem preservada em telas menores.
- Correções visuais sem alterar prontuários, cadastros ou migrações do banco clínico; testes regressivos em PySide6 e Matplotlib.

# NutriDesktop 6.5.5 — Exclusão segura de pacientes

- Ação **Excluir paciente** remove definitivamente cadastros incorretos sem histórico clínico, com confirmação explícita.
- Se houver prontuário, histórico, avaliação, plano, documento ou outro vínculo, a exclusão é substituída por arquivamento seguro, sem perda de dados.
- Filtro **Mostrar arquivados** e ação **Restaurar paciente**, preservando acompanhamento e integridade referencial.
- Migração SQLite 14 → 15 aditiva, sem serviços pagos, com testes de regressão e auditoria sem dados pessoais no evento de exclusão.

# NutriDesktop 6.5.4 — Prontuário adaptado a telas menores

- Corrige o prontuário cortado em notebooks no modo paisagem: as seis abas permitem rolagem vertical e horizontal quando necessário.
- Dimensiona a janela inicial conforme a área disponível da tela, mantendo o fluxo de consultas, avaliações e planos.
- Preserva pacientes, histórico clínico, SQLite schema 14, cálculos e exportações sem migrações.
- Adiciona testes de regressão de viewport e navegação de abas para evitar retorno do problema.

# NutriDesktop 6.5.3 — Navegação clínica e documentos

- Acessos clínicos mais claros para consultas, avaliações, planos, orientações, curvas e materno-infantil.
- Atalhos para os acompanhamentos bariátrico e SIBO no prontuário existente.
- Configurações do consultório e identificação profissional em relatórios, planos e orientações.
- QA P2 com pacientes e dados fictícios em Windows e macOS.

# NutriDesktop 6.5.2 — Atualização integrada e recuperação segura

- Verificação da GitHub Release estável em QThread, sem bloquear a interface principal.
- Download em blocos, progresso e verificação SHA-256, sem publicar arquivos parciais.
- Instalação integrada do Inno Setup no Windows após confirmação explícita do nutricionista e autorização do Windows.
- Backup SQLite consistente antes de instalar; reabertura do programa e verificação de integridade pós-atualização.
- Preservadas a canonicidade clínica da versão 6.5.1, consulta guiada, deduplicações, agenda, PIN local e schema 14.
- Mantidos PySide6, Python, Inno Setup e ferramentas gratuitas, sem Electron ou serviço pago obrigatório.

# NutriDesktop 6.5.1 — Canonicidade clínica e proteção contra duplicações

- Consulta guiada conclui o agendamento existente, com gravação transacional e repetição idempotente.
- Importações de pacientes, avaliações e exames evitam reinserção idêntica; conflitos de identidade exigem revisão.
- Uma única versão ativa por família de planos; migração preserva versões históricas.
- Entrega do plano vinculada ao plano e à versão efetivamente selecionados.
- Medidas nutricionais e crescimento WHO são consultadas por leitura longitudinal com identificação da origem.
- Ações de reavaliação e atualização do plano permanecem pendentes até existir registro clínico real.
- SQLite schema 14, sem alteração de licença e sem dependência paga.

# NutriDesktop 6.5.0 — Execução local sem bloqueio comercial

- Remove a exigência de e-mail liberado, conta, senha comercial e validação de licença antes da abertura.
- Remove as opções "Conta" e de ativação da interface utilizada pelo aplicativo.
- Configuração padrão distribuída não aponta para o serviço antigo de licenciamento nem para o AppDeploy.
- Preserva PIN local opcional, dados e prontuários SQLite, backup, PDF, exportações e atualização opcional via GitHub.
- Mantém o mesmo identificador de instalação, pasta de dados e SCHEMA_VERSION 13; sem migração destrutiva.

# NutriDesktop 6.4.0 — Identidade rosé e comparação corporal restauradas

- Restaura como padrão a identidade clínica clara em vinho/rosé usada no design aprovado: fundo off-white, superfícies brancas, navegação clara e ações em rosé.
- Tema escuro permanece disponível como alternativa e nenhuma regra clínica depende do tema visual.
- Instalações que herdaram o antigo tema escuro padrão da série 6.1–6.3 migram uma única vez para a identidade rosé; escolhas alternativas explícitas são preservadas.
- Evolução passa a priorizar o gráfico aprovado de composição corporal em barras empilhadas: massa livre de gordura + massa gorda, com peso corporal total sobreposto.
- Comparação clínica organizada em Composição corporal, Peso e IMC, Circunferências e % Gordura.
- Cards comparam primeira e última avaliação para Peso, Massa gorda, Massa livre de gordura, % Gordura e Cintura.
- O gráfico longitudinal de linha anterior permanece disponível como visualização secundária, sem perda de funcionalidade.
- Resumo do prontuário e aba Evolução usam a nova comparação; paciente demonstrativo e dados clínicos existentes são preservados.
- Schema SQLite permanece 13; updater, licenciamento, cálculos clínicos e motor WHO não foram alterados.

# NutriDesktop 6.3.1 — Evolução no resumo e paciente demonstrativo

- Gráfico de evolução do paciente passa a aparecer diretamente no Resumo do prontuário.
- Seletor longitudinal para Peso, IMC, Gordura corporal, Massa magra e Cintura, reutilizando o motor clínico já existente.
- Aba Evolução e botão Gráfico de evolução permanecem disponíveis e inalterados.
- Nova instalação vazia recebe um paciente fictício de demonstração com três avaliações e plano exemplo para evidenciar o acompanhamento longitudinal.
- O paciente demonstrativo é criado uma única vez, não é duplicado e não é inserido em bases que já possuam pacientes.
- Sem alteração de schema, regras clínicas, licenciamento ou cálculos.

# NutriDesktop 6.3.0 — Motion, limpeza e release única

- Transições discretas de página em 180 ms, sem alterar handlers, navegação ou persistência.
- Feedback visual de salvamento em 220 ms para preferências, templates, protocolos e política de backup.
- Motion pode ser reduzido por `NUTRIDESK_REDUCE_MOTION=1` sem afetar funcionalidade.
- Removidos scripts one-shot P3/V4, relatórios/matrizes duplicados dessas fases, manifesto estático antigo e documentação obsoleta da chave de update.
- `nutridesktop/version.py` passa a ser a única fonte da versão atual.
- Inno Setup não possui mais fallback numérico; o build injeta `APP_VERSION` obrigatoriamente.
- Build valida que o changelog começa pela mesma `APP_VERSION` antes de empacotar.
- Janela, sidebar, instalador, artefato e GitHub Release continuam derivados de `APP_VERSION`.
- Schema SQLite permanece 13; regras clínicas, licenciamento e paleta verde não foram alterados.

# NutriDesktop 6.2.0 — Atualização simplificada via GitHub

- Atualizador passa a consultar diretamente a última GitHub Release estável.
- Nova versão é apenas avisada; o usuário escolhe se deseja atualizar agora ou depois.
- Download do instalador continua validado por SHA-256 usando `SHA256SUMS.txt` da própria Release.
- Instalação deixa de ser silenciosa e abre o instalador normal do Windows.
- Removida a dependência de `version.json`, chave Ed25519 e `UPDATE_SIGNING_PRIVATE_KEY_B64` para releases futuras.
- Pipeline de release passa a publicar instalador + checksum sem Secrets adicionais.
- Configuração antiga do manifesto padrão é migrada em runtime sem alterar o schema SQLite, que permanece na versão 13.

# NutriDesktop 6.1.0 — Refinamento clínico de UI

- UI Kit canônico em PySide6/QSS com botões primary/secondary/ghost/danger, badges semânticos, toolbar, FormGrid, PatientHeader, Timeline e estados de salvamento.
- Pacientes reorganizado com toolbar compacta, seleção contextual e redução de espaço vazio.
- Agenda com datas em `dd/MM/yyyy`, calendário alinhado ao tema e estados visuais consistentes.
- Prontuário com contexto persistente do paciente, próxima consulta e timeline clínica.
- Receitas reorganizadas em workspace de duas colunas, preservando ingredientes, categorias, tags, porções e modo de preparo.
- Shell compacto com sidebar de 218 px, topbar, busca global e atalho `Ctrl+K`.
- Dashboard operacional priorizando agenda, pendências e retornos antes dos indicadores gerenciais.
- Paleta verde original preservada; schema SQLite permanece na versão 13.
- Pipeline de verificação Windows com `compileall`, 96 testes e smoke runtime PySide6 em modo offscreen.
- Correção de portabilidade do backup ZIP no Windows e guard de compatibilidade para `weight_stature` no `pygrowthstandards 0.1.3` sem substituir cálculos WHO suportados.

# NutriDesktop 3.0.0 — P3

- Atualizador com manifesto Ed25519, SHA-256, health-check e rollback assistido.
- Versionamento separado de aplicativo, schema, conteúdo clínico e engine WHO.
- Pacotes `.nutri` exportáveis/importáveis com checksums e senha opcional.
- Exportações estruturadas JSON, CSV ZIP e XLSX.
- Central de diagnóstico e pacote de suporte sem banco/prontuários.
- Backup automático diário/semanal com retenção diária, semanal e mensal.
- Pipeline de release: testes, compileall, PyInstaller, Inno Setup, SHA256SUMS e manifesto assinado.

## 4.0.0 — Conta e painel de licenças
- Ativação por e-mail + senha criada pelo cliente no primeiro acesso.
- E-mail pré-autorizado não pode ser reivindicado novamente após criação da senha.
- Limite de dispositivos por licença, desvinculação e bloqueio remoto.
- Token exclusivo por dispositivo; a senha do cliente não é armazenada no desktop.
- Renovação silenciosa e autorização offline assinada com Ed25519.
- Minidashboard web separado para clientes, licenças, dispositivos e histórico.
- Migração compatível com licenças assinadas antigas.
## 5.0.0 — UX clínica P0–P2
- Novo design system e navegação agrupada em Trabalho, Conteúdo e Sistema.
- Dashboard clínico com pendência de plano alimentar não enviado.
- Nova consulta guiada em seis etapas e prontuário reorganizado.
- Plano alimentar com seleção explícita de alimentos e resumo nutricional.
- Idade automática, calendários, prefills e métodos de composição corporal.
- WHO e Materno-infantil contextuais ao paciente.
- Agenda com calendário e configurações categorizadas.
- Estados vazios/loading, erros amigáveis e atalhos Ctrl+N/Ctrl+K/Ctrl+P.
- Marca visível padronizada para NutriDesk, preservando identificadores internos por compatibilidade.
- Painel de licenças passa a registrar status de entrega do e-mail de acesso.
- Troca da senha provisória permanece opcional.


## 6.0.0 — Expansão clínica e operacional

- Exames laboratoriais estruturados por painel, marcador, unidade, referência, sinalização e revisão.
- Comparação longitudinal unificando avaliações, exames, consultas, planos e packs clínicos.
- Pendências inteligentes: plano não enviado, retorno não agendado, avaliação desatualizada, exame a revisar, pack sem acompanhamento e ações manuais.
- Saída para WhatsApp com mensagens pré-preenchidas para plano, retorno, exames e acompanhamento.
- Central de importação CSV/XLSX para pacientes, avaliações e exames, com prévia, duplicidades e histórico.
- Packs clínicos contextuais: Materno-infantil, Esportiva, Obesidade/Metabólica, Renal, Bariátrica, Gastrointestinal e SIBO.
- SIBO documenta status, teste externo, tratamento informado, fase dietética, gatilhos, reintroduções e sintomas sem realizar diagnóstico automático.
- Biblioteca visual de templates com estilos e template padrão por tipo.
- Plano alimentar PDF com estilos visuais, refeições, receitas e substituições persistidas.
- Receitas ampliadas com categoria, tags, porções e modo de preparo.
- Schema SQLite 13 e NutriDesk 6.0.0.