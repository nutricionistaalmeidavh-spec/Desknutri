from nutridesktop.data.database import Database
from nutridesktop.services.food_sources import import_records, usda_record, off_record
import pytest

def test_sources_normalize_and_preserve_null(tmp_path):
    db = Database(tmp_path / "food.db")
    db.initialize()
    record = usda_record({"fdcId": 42, "description": "Food", "foodNutrients": [
        {"nutrient": {"id": 1008, "unitName": "kcal"}, "amount": 123},
        {"nutrient": {"id": 1003, "unitName": "g"}, "amount": 0},
        {"nutrient": {"id": 1089, "unitName": "mg"}, "amount": 2.5},
    ]})
    assert import_records(db, "USDA", "2026-test", [record]) == {"inserted": 1, "skipped": 0}
    assert import_records(db, "USDA", "2026-test", [record]) == {"inserted": 0, "skipped": 1}
    with db.connect() as c:
        row = c.execute("SELECT * FROM alimentos").fetchone()
        assert row["kcal"] == 123 and row["proteina"] == 0
        assert row["ferro"] == 2.5 and row["fibra"] is None
        assert c.execute("SELECT source_id FROM food_source_records").fetchone()[0] == "42"

def test_off_minerals_convert_grams_to_mg():
    result = off_record({"code": "0123", "product_name": "Produto", "nutrition_data_per": "100g",
                         "nutriments": {"energy-kcal_100g": 100, "sodium_100g": .12}})
    assert result["source_id"] == "0123"
    assert result["sodio"] == pytest.approx(120)
    assert result["proteina"] is None
    with pytest.raises(ValueError):
        off_record({"code": "1", "product_name": "Bebida", "nutrition_data_per": "100ml"})
