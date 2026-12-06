from nutridesktop.services.meal_optimizer import Candidate, Target, generate_draft
import pytest

def test_solver_respects_portions_exclusions_and_targets():
    options = [
        Candidate(1, "Almoço", {"kcal": 100, "proteina": 10}, 50, 200, 100),
        Candidate(2, "Almoço", {"kcal": 100, "proteina": None}, 50, 200, 100),
        Candidate(3, "Almoço", {"kcal": 100, "proteina": 10}, 50, 200, 100),
    ]
    result = generate_draft(options, [Target("kcal", 100, 100), Target("proteina", 10, 10)],
                            excluded_ids={3}, step_g=50)
    assert result.status in {"optimal", "feasible"}
    assert [(x.food_id, x.grams) for x in result.items] == [(1, 100)]
    assert result.requires_review
    assert result.totals["kcal"] == pytest.approx(100)

def test_infeasible_does_not_return_partial_diet():
    result = generate_draft([Candidate(1, "Almoço", {"kcal": 100}, 50, 100, 100)],
                            [Target("kcal", 200, 300)], step_g=50)
    assert result.status == "infeasible" and not result.items

def test_unknown_required_nutrient_cannot_be_used_as_zero():
    result = generate_draft([Candidate(1, "Almoço", {"kcal": 100, "sodio": None}, 50, 100, 100)],
                            [Target("kcal", 100, 100), Target("sodio", 0, 0)], step_g=50)
    assert result.status == "infeasible" and not result.items
