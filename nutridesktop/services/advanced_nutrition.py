"""Advanced analysis uses the canonical plan totals, not another prescription engine."""
from nutridesktop.services.plans import plan_nutrient_details, target_status, nutrient_number

AA_GROUPS = {
    'histidina': ('histidina',), 'isoleucina': ('isoleucina',), 'leucina': ('leucina',),
    'lisina': ('lisina',), 'sulfurados': ('metionina','cistina'),
    'aromaticos': ('fenilalanina','tirosina'), 'treonina': ('treonina',),
    'triptofano': ('triptofano',), 'valina': ('valina',),
}
FAO_2013_OVER_3 = dict(zip(AA_GROUPS, (16,30,61,48,23,41,25,6.6,40)))
# FAO 1991 preschool reference for conventional PDCAAS, not a DIAAS pattern.
FAO_1991_PDCAAS = dict(zip(AA_GROUPS, (19,28,66,58,25,63,34,11,35)))
FAO_SOURCE = 'https://www.fao.org/4/i3124e/i3124e.pdf'
UNITS = {n:'mg' for group in AA_GROUPS.values() for n in group}
UNITS.update({n:'µg' for n in ('vitamina_a_rae','vitamina_d','vitamina_k','vitamina_b12','folato','selenio')})
UNITS.update({n:'g' for n in ('proteina','lipideos','carboidrato','fibra','acido_linoleico','acido_alfa_linolenico','epa','dha')})
UNITS['kcal']='kcal'

def _fraction(x):
    v=nutrient_number(x)
    return v if v is not None and v<=1 else None

def protein_quality(protein_g, amino_mg, pattern, *, faecal_digestibility=None,
                    ileal_digestibility=None, pdcaas_pattern=None):
    """Scores in percent; coefficients must be measured for the evaluated mixture.
    No coefficient is inferred from protein content or food category.
    """
    result={'aas':None,'limiting':None,'diaas':None,'pdcaas':None}
    protein=nutrient_number(protein_g)
    amounts={aa:nutrient_number(amino_mg.get(aa)) for group in AA_GROUPS.values() for aa in group}
    if not protein or any(v is None for v in amounts.values()):return result
    def ratios(ref, coefficients=None):
        if any(not nutrient_number(ref.get(g)) for g in AA_GROUPS):return None
        return {g:100*sum(amounts[a]*(coefficients[a] if coefficients else 1) for a in group)/protein/float(ref[g])
                for g,group in AA_GROUPS.items()}
    scores=ratios(pattern)
    if scores is None:return result
    limiting=min(scores,key=scores.get)
    result.update(aas=scores[limiting],limiting=limiting)
    digest=_fraction(faecal_digestibility)
    if digest is not None:
        pd_scores=ratios(pdcaas_pattern if pdcaas_pattern is not None else pattern)
        if pd_scores is not None:result['pdcaas']=min(100,min(pd_scores.values())*digest)
    if ileal_digestibility is not None:
        coefficients={a:_fraction(ileal_digestibility.get(a)) for a in amounts}
        if all(v is not None for v in coefficients.values()):
            result['diaas']=min(ratios(pattern,coefficients).values())
    return result

def analyze_plan(plan_id, repo=None):
    nutrients, meals=plan_nutrient_details(plan_id,repo)
    targets=target_status(plan_id,repo)
    guidance=[]
    for target in targets:
        n=target['nutrient'];status=target['status']
        if status=='incompleto':guidance.append(f'{n}: revisar composição antes de avaliar adequação.')
        elif status=='baixo':guidance.append(f'{n}: revisar alimentos e porções para elevar a oferta até a meta definida.')
        elif status=='alto':guidance.append(f'{n}: revisar fontes e porções para respeitar o limite definido.')
    return {'nutrients':nutrients,'meals':meals,'targets':targets,'guidance':guidance}

def analyze_quality(nutrients, *, pattern, faecal_digestibility=None, ileal_digestibility=None):
    return protein_quality(nutrients['proteina'].value,
        {a:nutrients[a].value for group in AA_GROUPS.values() for a in group},pattern,
        faecal_digestibility=faecal_digestibility,ileal_digestibility=ileal_digestibility,
        pdcaas_pattern=FAO_1991_PDCAAS)
