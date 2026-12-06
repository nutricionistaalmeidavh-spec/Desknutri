import pytest
from nutridesktop.data.database import Database
from nutridesktop.data.repositories import PatientRepository, PlanRepository, RecipeRepository, FoodRepository
from nutridesktop.services.plans import plan_nutrient_details, target_status, substitute

def test_unknown_is_not_zero_in_food_and_recipe(tmp_path):
    db = Database(tmp_path / "nutrition.db")
    db.initialize()
    pid = PatientRepository(db).create("Teste", "F")
    with db.transaction() as c:
        a = c.execute("INSERT INTO alimentos(descricao,kcal,proteina,ferro) VALUES('A',100,0,NULL)").lastrowid
        b = c.execute("INSERT INTO alimentos(descricao,kcal,proteina,ferro) VALUES('B',200,10,4)").lastrowid
    rr = RecipeRepository(db)
    rid = rr.create("Receita", servings=2)
    rr.add_ingredient(rid, a, 100)
    rr.add_ingredient(rid, b, 100)
    pl = PlanRepository(db)
    plan = pl.create(pid, "Plano", 1800)
    pl.add_recipe(plan, "Almoço", rid, 1)
    detail, meals = plan_nutrient_details(plan, pl)
    assert detail["kcal"].value == pytest.approx(150)
    assert detail["proteina"].value == pytest.approx(5)
    assert detail["ferro"].value is None
    assert detail["ferro"].known_subtotal == pytest.approx(2)
    assert meals["Almoço"]["ferro"].value is None
    pl.set_target(plan, "ferro", 2, "mg", 1, 3)
    assert target_status(plan, pl)[0]["status"] == "incompleto"

def test_substitution_excludes_unknown_protein(tmp_path):
    db = Database(tmp_path / "nutrition.db")
    db.initialize()
    with db.transaction() as c:
        a = c.execute("INSERT INTO alimentos(descricao,kcal,proteina) VALUES('A',100,0)").lastrowid
        b = c.execute("INSERT INTO alimentos(descricao,kcal,proteina) VALUES('B',100,NULL)").lastrowid
    assert not any(x["food_id"] == b for x in substitute(a, 100, food_repo=FoodRepository(db)))
