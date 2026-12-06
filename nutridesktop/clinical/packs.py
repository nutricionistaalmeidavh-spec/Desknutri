from __future__ import annotations
from copy import deepcopy

SIBO_STATUSES=('suspeito_registrado','encaminhado','confirmado_por_registro_externo','resolvido')

PACK_DEFINITIONS={
    'materno_infantil':{
        'label':'Materno-infantil',
        'fields':['fase','dpp','idade_gestacional_semanas','peso_pre_gestacional','altura_cm','peso_atual','lactacao','fase_introducao_alimentar','paciente_relacionado_id','observacoes'],
        'defaults':{'fase':'gestacao','lactacao':False,'fase_introducao_alimentar':'','observacoes':''},
    },
    'esportiva':{
        'label':'Nutrição esportiva',
        'fields':['modalidade','frequencia_semanal','volume_treino','horarios_treino','estrategia_pre','estrategia_intra','estrategia_pos','meta_hidratacao_ml','objetivos_performance','observacoes'],
        'defaults':{'modalidade':'','frequencia_semanal':0,'meta_hidratacao_ml':None,'observacoes':''},
    },
    'metabolica':{
        'label':'Obesidade / Metabólica',
        'fields':['condicoes','meta_peso','meta_cintura','pressao_arterial','barreiras','metas_comportamentais','observacoes'],
        'defaults':{'condicoes':[],'barreiras':[],'metas_comportamentais':[],'observacoes':''},
    },
    'renal':{
        'label':'Nutrição renal',
        'fields':['condicao_renal','estagio_registrado','proteina_meta_g','sodio_meta_mg','potassio_meta_mg','fosforo_meta_mg','liquidos_meta_ml','observacoes'],
        'defaults':{'condicao_renal':'','estagio_registrado':'','observacoes':''},
    },
    'bariatrica':{
        'label':'Bariátrica',
        'fields':['status_cirurgico','data_cirurgia','tipo_cirurgia','fase_consistencia','suplementos','intolerancias','sintomas','observacoes'],
        'defaults':{'status_cirurgico':'pre_operatorio','suplementos':[],'intolerancias':[],'sintomas':[],'observacoes':''},
    },
    'gastrointestinal':{
        'label':'Gastrointestinal',
        'fields':['bristol','evacuacoes_dia','refluxo','constipacao','diarreia','intolerancias','fase_fodmap','sintomas','alimento_sintoma','observacoes'],
        'defaults':{'bristol':4,'evacuacoes_dia':None,'refluxo':False,'constipacao':False,'diarreia':False,'intolerancias':[],'fase_fodmap':'','sintomas':[],'alimento_sintoma':'','observacoes':''},
    },
    'sibo':{
        'label':'SIBO',
        'fields':['status','subtipo_documentado','teste_externo','tratamento_informado','fase_dietetica','gatilhos','reintroducoes','score_sintomas','observacoes'],
        'defaults':{'status':'suspeito_registrado','subtipo_documentado':'','teste_externo':'','tratamento_informado':'','fase_dietetica':'','gatilhos':[],'reintroducoes':[],'score_sintomas':0,'observacoes':''},
    },
}
# Keep stable slugs and previous snapshot fields; new entries are opt-in.
PACK_DEFINITIONS['vegetariana'] = {
    'label':'Vegetarianismo / Veganismo',
    'fields':['padrao_alimentar','tempo_adesao','fontes_proteicas','b12_suplementacao','fortificados','ferro_fontes','calcio_fontes','omega3_fontes','iodo_fontes','vitamina_d_registro','exames_revisados','observacoes'],
    'defaults':{'padrao_alimentar':'','fontes_proteicas':[],'exames_revisados':'','observacoes':''},
}
PACK_DEFINITIONS['geriatrica'] = {
    'label':'Nutrição geriátrica',
    'fields':['perda_peso_involuntaria_kg','periodo_perda_peso','apetite','mastigacao_degluticao','autonomia_alimentar','queda_recente','forca_preensao_kg','circunferencia_panturrilha_cm','mobilidade','hidratacao_registro','suporte_cuidador','triagem_externa','observacoes'],
    'defaults':{'queda_recente':False,'observacoes':''},
}
EXPANDED_FIELDS = {
    'esportiva':['duracao_treino_min','intensidade_treino','peso_pre_treino_kg','peso_pos_treino_kg','liquido_treino_ml','recuperacao','suplementos','ciclo_menstrual_registro'],
    'bariatrica':['tempo_pos_operatorio','volume_refeicao_ml','proteina_ingestao_g','hidratacao_ingestao_ml','vomitos_registro','exames_revisados','seguimento_equipe'],
    'gastrointestinal':['duracao_sintomas','diario_alimentar','horario_sintomas','reintroducoes','sinais_alerta_registrados','encaminhamento'],
    'materno_infantil':['gestacao_multipla','idade_gestacional_nascimento_semanas','aleitamento_registro','idade_corrigida_registro','peso_nascimento_kg','comprimento_nascimento_cm','introducao_textura','suplementacao_registrada','seguimento_pediatrico'],
}
for slug, fields in EXPANDED_FIELDS.items():
    definition=PACK_DEFINITIONS[slug]
    definition['fields'] += [field for field in fields if field not in definition['fields']]
    definition['defaults'].update({field:None for field in fields if field not in definition['defaults']})

# Input validation bounds only; not reference ranges or diagnostic cutoffs.
NUMERIC_FIELDS = {
    'duracao_treino_min':(0,1440),'peso_pre_treino_kg':(0.001,1000),'peso_pos_treino_kg':(0.001,1000),
    'liquido_treino_ml':(0,30000),'volume_refeicao_ml':(0,10000),'proteina_ingestao_g':(0,2000),
    'hidratacao_ingestao_ml':(0,30000),'perda_peso_involuntaria_kg':(0,1000),'forca_preensao_kg':(0,200),
    'circunferencia_panturrilha_cm':(0.001,200),'idade_gestacional_nascimento_semanas':(0,50),
    'peso_nascimento_kg':(0.001,20),'comprimento_nascimento_cm':(0.001,100),
}


def pack_defaults(slug):
    if slug not in PACK_DEFINITIONS:raise KeyError(slug)
    return deepcopy(PACK_DEFINITIONS[slug]['defaults'])
