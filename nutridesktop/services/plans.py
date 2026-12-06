from __future__ import annotations
from collections import defaultdict
from dataclasses import dataclass
from math import isfinite
from nutridesktop.data.repositories import FoodRepository, RecipeRepository, PlanRepository

NUTRIENTS=("kcal","proteina","lipideos","carboidrato","fibra","calcio","ferro","zinco","magnesio","vitamina_c","sodio","potassio","fosforo","cobre","tiamina","riboflavina","piridoxina","niacina","vitamina_a_rae","vitamina_d","vitamina_e","vitamina_k","vitamina_b12","folato","selenio","triptofano","treonina","isoleucina","leucina","lisina","metionina","cistina","fenilalanina","tirosina","valina","histidina","acido_linoleico","acido_alfa_linolenico","epa","dha")

@dataclass(frozen=True)
class NutrientDetail:
    known_subtotal: float
    missing_components: int = 0

    @property
    def value(self):
        return None if self.missing_components else self.known_subtotal

def nutrient_number(value):
    """Zero is measured zero; missing, invalid and non-finite values are unknown."""
    try:
        number = float(value)
        return number if isfinite(number) and number >= 0 else None
    except (ValueError, TypeError, OverflowError):
        return None

def _scaled(row, grams):
    quantity = nutrient_number(grams)
    result = {}
    for name in NUTRIENTS:
        amount = nutrient_number(row[name]) if name in row.keys() else None
        if quantity == 0:
            result[name] = NutrientDetail(0)
        elif quantity is None or amount is None:
            result[name] = NutrientDetail(0, 1)
        else:
            result[name] = NutrientDetail(amount * quantity / 100)
    return result

def _combine(parts):
    totals = {n: NutrientDetail(0) for n in NUTRIENTS}
    for part in parts:
        for n in NUTRIENTS:
            old, new = totals[n], part[n]
            totals[n] = NutrientDetail(old.known_subtotal + new.known_subtotal,
                                       old.missing_components + new.missing_components)
    return totals

def _multiply(details, factor):
    quantity = nutrient_number(factor)
    if quantity is None:
        return {n: NutrientDetail(0, 1) for n in NUTRIENTS}
    return {n: NutrientDetail(v.known_subtotal * quantity,
                             v.missing_components if quantity else 0)
            for n, v in details.items()}

def recipe_nutrient_details(recipe_id, repo=None):
    repo = repo or RecipeRepository()
    rows = repo.ingredients(recipe_id)
    with repo.db.connect() as c:
        rec = c.execute('SELECT porcoes FROM receitas WHERE id=?', (recipe_id,)).fetchone()
    servings = nutrient_number(rec['porcoes']) if rec else None
    if not rows or not servings:
        return {n: NutrientDetail(0, 1) for n in NUTRIENTS}
    return _multiply(_combine(_scaled(r, r['quantidade_g']) for r in rows), 1 / servings)

def recipe_nutrients(recipe_id, repo=None):
    """Legacy numeric interface; use details for clinical decisions."""
    return {n: v.known_subtotal for n, v in recipe_nutrient_details(recipe_id, repo).items()}

def plan_nutrient_details(plan_id, plan_repo=None):
    repo = plan_repo or PlanRepository()
    meals = defaultdict(list)
    for it in repo.items(plan_id):
        if it['alimento_id']:
            values = _scaled(it, it['quantidade_g'])
        elif it['receita_id']:
            values = _multiply(recipe_nutrient_details(it['receita_id'], RecipeRepository(repo.db)),
                               it['quantidade_porcoes'] if it['quantidade_porcoes'] is not None else 1)
        else:
            values = {n: NutrientDetail(0, 1) for n in NUTRIENTS}
        meals[it['refeicao'] or 'Sem refeição'].append(values)
    grouped = {m: _combine(parts) for m, parts in meals.items()}
    return _combine(grouped.values()), grouped

def plan_nutrients(plan_id, plan_repo=None):
    """Preserve legacy numeric consumers, but expose completeness separately."""
    total, meals = plan_nutrient_details(plan_id, plan_repo)
    return ({n: v.known_subtotal for n, v in total.items()},
            {m: {n: v.known_subtotal for n, v in d.items()} for m, d in meals.items()})

def display_nutrient(detail, decimals=1):
    if detail is None:
        return 'N/D'
    if detail.value is None:
        return f'{detail.known_subtotal:.{decimals}f} (parcial)' if detail.known_subtotal else 'N/D'
    return f'{detail.value:.{decimals}f}'

def substitute(food_id,grams,query="",food_repo=None,tolerance=0.15,limit=12):
    repo=food_repo or FoodRepository(); base=repo.get(food_id)
    if not base:raise KeyError(food_id)
    energy=nutrient_number(base['kcal']); protein=nutrient_number(base['proteina']); grams=nutrient_number(grams)
    if energy is None or energy<=0 or protein is None or not grams:return []
    target=energy*grams/100
    candidates=repo.search(query or '',200); out=[]
    for c in candidates:
        kcal100=nutrient_number(c['kcal']); candidate_protein=nutrient_number(c['proteina'])
        if c['id']==food_id or kcal100 is None or kcal100<=0 or candidate_protein is None:continue
        g=target/kcal100*100
        pbase=protein*grams/100; pc=candidate_protein*g/100
        macro_penalty=abs(pc-pbase)/(max(pbase,5))
        if macro_penalty<=0.8: out.append({'food_id':c['id'],'descricao':c['descricao'],'grams':round(g,1),'kcal':round(target,1),'protein_delta':round(pc-pbase,1),'score':macro_penalty})
    return sorted(out,key=lambda x:x['score'])[:limit]

def target_status(plan_id,plan_repo=None):
    repo=plan_repo or PlanRepository(); totals,_=plan_nutrient_details(plan_id,repo)
    with repo.db.connect() as c:targets=c.execute('SELECT * FROM plano_metas WHERE plano_id=?',(plan_id,)).fetchall()
    result=[]
    for t in targets:
        detail=totals.get(t['nutriente'],NutrientDetail(0,1)); actual=detail.known_subtotal; target=t['meta'] or 0; pct=(actual/target*100) if target and detail.value is not None else None
        status='ok'
        if t['limite_min'] is not None and actual<t['limite_min']:status='baixo'
        if t['limite_max'] is not None and actual>t['limite_max']:status='alto'
        if detail.value is None:status='incompleto'
        result.append({'nutrient':t['nutriente'],'actual':actual,'target':target,'unit':t['unidade'],'pct':pct,'status':status,'complete':detail.value is not None})
    return result

def apply_lifecycle_dri(plan_id,age,sex,pregnant=False,lactating=False,plan_repo=None):
    from nutridesktop.clinical.dri_lifecycle import recommendations
    repo=plan_repo or PlanRepository();refs=recommendations(age,sex,pregnant,lactating)
    column_map={'calcio':'calcio','ferro':'ferro','zinco':'zinco','vitamina_c':'vitamina_c'}
    for nutrient,dri in refs.items():repo.set_target(plan_id,column_map[nutrient],dri.value,dri.unit,0.8*dri.value,None)
    return refs


def meal_distribution_status(plan_id, plan_repo=None):
    repo = plan_repo or PlanRepository()
    totals, meals = plan_nutrient_details(plan_id, repo)
    with repo.db.connect() as c:
        plan = c.execute("SELECT vet_meta FROM planos WHERE id=?", (plan_id,)).fetchone()
        targets = c.execute("SELECT * FROM refeicao_metas WHERE plano_id=? ORDER BY refeicao", (plan_id,)).fetchall()
    vet = float(plan["vet_meta"] or totals['kcal'].value or 0) if plan else 0
    out = []
    for target in targets:
        meal = target["refeicao"]
        pct = float(target["percentual_vet"] or 0)
        expected = vet * pct / 100 if vet else 0
        detail = meals.get(meal, {}).get('kcal', NutrientDetail(0))
        actual = detail.known_subtotal
        delta_pct = ((actual - expected) / expected * 100) if expected and detail.value is not None else None
        status = "ok" if delta_pct is None or abs(delta_pct) <= 20 else ("alto" if delta_pct > 0 else "baixo")
        if detail.value is None: status = "incompleto"
        out.append({"meal": meal, "pct": pct, "expected_kcal": expected, "actual_kcal": actual, "delta_pct": delta_pct, "status": status})
    return out
