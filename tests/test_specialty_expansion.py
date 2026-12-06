import pytest
from nutridesktop.data.database import Database
from nutridesktop.data.repositories import PatientRepository, ClinicalPackRepository
from nutridesktop.services.clinical_packs import save_pack_snapshot, latest_pack_snapshot
from nutridesktop.clinical.packs import PACK_DEFINITIONS
from nutridesktop.clinical.growth import assess, _classify

def test_specialties_extend_existing_prontuario(tmp_path):
    db=Database(tmp_path/'specialties.db');db.initialize()
    pid=PatientRepository(db).create('A','F')
    repo=ClinicalPackRepository(db)
    assert {'vegetariana','geriatrica'} <= set(PACK_DEFINITIONS)
    save_pack_snapshot(pid,'vegetariana',{'padrao_alimentar':'vegano','b12_suplementacao':'registrada','campo_futuro':'x'},repo=repo)
    save_pack_snapshot(pid,'geriatrica',{'forca_preensao_kg':'18,5','queda_recente':True},repo=repo)
    assert latest_pack_snapshot(pid,'geriatrica',repo)['forca_preensao_kg']==18.5
    assert latest_pack_snapshot(pid,'vegetariana',repo)['campo_futuro']=='x'
    assert len(repo.active(pid))==2

def test_invalid_specialty_does_not_activate(tmp_path):
    db=Database(tmp_path/'specialties.db');db.initialize()
    pid=PatientRepository(db).create('A','F')
    repo=ClinicalPackRepository(db)
    with pytest.raises(ValueError):
        save_pack_snapshot(pid,'esportiva',{'duracao_treino_min':-10},repo=repo)
    assert not repo.active(pid)

def test_growth_rejects_invalid_input_and_separates_bmi_classification():
    for weight,height in [(0,100),(float('nan'),100),(10,0),(10,float('inf'))]:
        with pytest.raises(ValueError):assess('F',365,weight,height)
    assert _classify('bmi',1.5,365)=='Risco de sobrepeso'
    assert _classify('bmi',1.5,365*12)=='Sobrepeso'
    assert _classify('bmi',2.5,365)=='Sobrepeso'
    assert _classify('bmi',2.5,365*12)=='Obesidade'

@pytest.mark.parametrize("sex,days,weight,height,indicator,expected",[
    ("F",365,8.9,None,"weight_age",0),
    ("F",365,7.0,None,"weight_age",-2),
    ("M",730,None,87.8,"height_age",0),
    ("M",730,None,93.9,"height_age",2),
    ("M",731,None,87.1,"height_age",0),
    ("M",731,None,93.2,"height_age",2),
])
def test_who_published_reference_points(sex,days,weight,height,indicator,expected):
    # WHO length-for-age (through 730 days) and standing height-for-age (from 731 days).
    # https://www.who.int/tools/child-growth-standards/standards/length-height-for-age
    # Field tables round to 0.1 kg or cm; allow 0.15 z-score.
    result=assess(sex,days,weight,height)[indicator]
    assert result is not None
    assert result.zscore==pytest.approx(expected,abs=.15)


def test_growth_position_conversion():
    expected=assess('M',730,12,87.8)['height_age'].zscore
    assert assess('M',730,12,87.1,measurement_position='standing')['height_age'].zscore==pytest.approx(expected)
    with pytest.raises(ValueError):assess('M',730,12,87.8,measurement_position='invalid')
