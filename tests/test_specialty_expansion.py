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
