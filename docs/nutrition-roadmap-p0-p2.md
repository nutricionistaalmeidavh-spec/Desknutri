# NutriDesk — P0–P2: base nutricional offline

## P0
O serviço plans.py oferece detalhes por nutriente, alimento, receita e plano: subtotal conhecido, quantidade de componentes sem dado e valor completo ou NULL. As APIs numéricas legadas continuam retornando subtotais para compatibilidade; não as use para classificar adequação. Os resumos clínicos, PDFs, receitas e metas sinalizam dados parciais. A equivalência energética não é sugerida quando energia/proteína são desconhecidas.

## P1
Migração SQLite 15 → 16 adiciona food_source_records. IDs existentes, pacientes, alimentos, planos e versões não são regravados. TACO já vem no aplicativo; o seed registra código original e identificação da edição pelo hash do CSV. Em bases antigas, somente correspondências exatas e inequívocas são anotadas. Outros registros são mantidos sem inventar origem.

Na biblioteca de alimentos, use Importar base nutricional, selecione fonte, edição e JSON local. USDA aceita uma lista de registros ou um objeto com FoundationFoods, SRLegacyFoods, SurveyFoods ou BrandedFoods. OFF aceita lista de produtos ou objeto products. Use extratos curados pequenos, não o dump integral; esta interface lê JSON na memória. USDA normaliza unidades reconhecidas em foodNutrients por 100 g. OFF exige nutrition_data_per=100g; confirme manualmente que o rótulo é realmente por massa (não por volume), e revise qualidade e valores. Nutrientes desconhecidos ficam NULL. Uma edição é imutável: reimportação idêntica não duplica; atualização de conteúdo exige nova edição, preservando planos antigos. Não há fusão automática entre fontes ou versões.

Fontes:
- USDA FoodData Central: https://fdc.nal.usda.gov/download-datasets/ — CC0, atribuição recomendada.
- Open Food Facts: https://support.openfoodfacts.org/help/en-gb/12-api-data-reuse/94-are-there-conditions-to-use-the-api — ODbL, atribuição e compartilhamento sob condições da licença; não redistribuir base derivada sem cumprir as condições. Não foi incorporado dump externo ao instalador.
- TACO: base existente, preservada.

## P2
Gerar proposta: crie um plano ativo vazio, configure metas macro, e opcionalmente distribuição por refeição. Selecione manualmente alimentos permitidos e porções mínimas, máximas e preferidas. A seleção é uma lista positiva; alergias e contraindicações devem ser conferidas pelo profissional antes da inclusão. O CP-SAT local usa limites rígidos e exclui candidatos com nutrientes obrigatórios desconhecidos. A proposta é revisada e só entra no plano após confirmação explícita, em uma transação. Não há substituição de plano preenchido, envio automático, integração automática com prontuário de alergias ou prescrição autônoma.

OR-Tools é gratuito e roda localmente (https://developers.google.com/optimization/cp/cp_solver/). requirements-dev inclui requirements-optimizer; specs tentam incluir bibliotecas locais. Sem solver instalado o fluxo manual continua disponível. Sem API, conta ou serviço pago para as funções acima.

## Verificação
Executar python -m pytest -q e python -m compileall -q app.py nutridesktop tests. Conferir Windows/macOS empacotado, catálogo real e revisão manual. Não alterar versão de release antes da consolidação. A branch web existente precisa reconciliar o schema e contratos antes de sincronizar novos campos; não implantar migrações remotas automaticamente.
