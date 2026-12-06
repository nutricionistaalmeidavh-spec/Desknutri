import pytest
from nutridesktop.data.database import Database
from nutridesktop.data.repositories import FoodRepository, PatientRepository, PlanRepository
from nutridesktop.services.food_sources import usda_record, import_records
from nutridesktop.services.advanced_nutrition import analyze_plan, protein_quality, AA_GROUPS

def test_import_and_advanced_plan(tmp_path):
    db=Database(tmp_path/'advanced.db');db.initialize()
    row=usda_record({'fdcId':1,'description':'Teste','foodNutrients':[
        {'nutrient':{'id':1003,'unitName':'g'},'amount':20},
        {'nutrient':{'id':1214,'unitName':'g'},'amount':1.5},
        {'nutrient':{'id':1178,'unitName':'ug'},'amount':2},
    ]})
    import_records(db,'USDA','test',[row])
    food=FoodRepository(db).search('Teste')[0]
    pid=PatientRepository(db).create('Teste','F')
    pl=PlanRepository(db);plan=pl.create(pid,'Plano',1800);pl.add_food(plan,'Almoço',food['id'],200)
    pl.set_target(plan,'vitamina_b12', 3,'µg',3,10)
    data=analyze_plan(plan,pl)
    assert data['nutrients']['lisina'].value==pytest.approx(3000)
    assert data['nutrients']['vitamina_b12'].value==pytest.approx(4)
    assert data['nutrients']['triptofano'].value is None
    assert next(x for x in data['targets'] if x['nutrient']=='vitamina_b12')['status']=='ok'

def test_protein_quality_no_proxy_for_digestibility():
    pattern={key:10 for key in AA_GROUPS}
    values={aa:100 for group in AA_GROUPS.values() for aa in group}
    result=protein_quality(10,values,pattern)
    assert result['diaas'] is None and result['pdcaas'] is None
    assert result['aas']==pytest.approx(100)
    result=protein_quality(10,values,pattern,faecal_digestibility=.8,ileal_digestibility={aa:.9 for aa in values})
    assert result['pdcaas']==pytest.approx(80)
    assert result['diaas']==pytest.approx(90)
    assert protein_quality(10,{},pattern)['aas'] is None
