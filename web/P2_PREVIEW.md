# P2 — prévia web de leitura
Navegação e abas baseadas em application_window.py, patient_dialog.py e refinement.py da main 6.5.6; três temas extraídos de ui_kit/theme.py. Não é paridade clínica completa.
- Sessão, dados e cursor somente em memória. Snapshot paginado atômico; tombstones e troca de workspace isolam os dados. Sem cache clínico persistente.
- Login técnico aceita credencial P1 derivada; NÃO substitui o algoritmo de senha original. Primeiro vínculo permanece no desktop. Sem escrita clínica.
- API relativa exige mesma origem; não publicar como site estático independente. Configurar CSP por header (frame-ancestors), HTTPS, no-store e proxy controlado antes do deploy.
- Referência paciente_id inferida do SQLite; confirmar com P0 recuperado. Sem teste real desktop/browser ou verificação visual.
- Atualizações/Exportações/Suporte/Configurações não portados; gráficos, formulários, cálculos, PDF, importação e escrita pendentes.
- Testes: node --test web/sync-client.test.mjs web/record-view.test.mjs.
- Não usar contas reais ou publicar antes da integração original e testes com dados fictícios.