"""Offline meal proposal: never writes or approves a clinical plan."""
from __future__ import annotations
from dataclasses import dataclass
from decimal import Decimal, ROUND_CEILING, ROUND_FLOOR
from typing import Mapping
from nutridesktop.services.plans import NUTRIENTS, nutrient_number

@dataclass(frozen=True)
class Candidate:
    food_id: int
    meal: str
    nutrients: Mapping[str, float | None]
    min_g: int
    max_g: int
    preferred_g: int

@dataclass(frozen=True)
class Target:
    nutrient: str
    minimum: float | None = None
    maximum: float | None = None
    meal: str | None = None

@dataclass(frozen=True)
class DraftItem:
    food_id: int
    meal: str
    grams: int

@dataclass(frozen=True)
class Draft:
    status: str
    items: tuple[DraftItem, ...] = ()
    totals: Mapping[str, float | None] | None = None
    requires_review: bool = True

SCALE = 10000

def _decimal(value):
    if nutrient_number(value) is None:
        raise ValueError("Valor nutricional inválido.")
    return Decimal(str(value))

def generate_draft(candidates, targets, *, excluded_ids=(), step_g=5, timeout_s=5):
    """Hard bounds on totals or per-meal nutrients; unknown constrained foods excluded."""
    from ortools.sat.python import cp_model
    candidates, targets, excluded = list(candidates), list(targets), set(excluded_ids)
    if not isinstance(step_g, int) or not 1 <= step_g <= 100 or not 0 < timeout_s <= 60:
        raise ValueError("Passo ou limite de tempo inválido.")
    if not targets or len(candidates) > 500 or len(targets) > 100:
        raise ValueError("Informe metas e até 500 opções.")
    for t in targets:
        if t.nutrient not in NUTRIENTS or t.minimum is None and t.maximum is None:
            raise ValueError("Meta inválida.")
        for bound in (t.minimum, t.maximum):
            if bound is not None and _decimal(bound) > 1000000:
                raise ValueError("Meta fora do limite.")
        if t.minimum is not None and t.maximum is not None and t.minimum > t.maximum:
            raise ValueError("Intervalo de meta inválido.")
    model = cp_model.CpModel()
    variables = []
    seen = set()
    for c in candidates:
        if c.food_id <= 0 or not c.meal.strip() or (c.food_id, c.meal) in seen:
            raise ValueError("Opção duplicada ou inválida.")
        seen.add((c.food_id, c.meal))
        if not all(isinstance(x, int) for x in (c.min_g, c.max_g, c.preferred_g)) or not 0 < c.min_g <= c.preferred_g <= c.max_g <= 5000:
            raise ValueError("Porções inválidas.")
        if c.food_id in excluded:
            continue
        required = [t.nutrient for t in targets if t.meal is None or t.meal == c.meal]
        if any(nutrient_number(c.nutrients.get(n)) is None for n in required):
            continue
        if any(nutrient_number(c.nutrients.get(n)) is not None and _decimal(c.nutrients[n]) > 1000000 for n in required):
            raise ValueError("Composição fora do limite.")
        lower = (c.min_g + step_g - 1) // step_g
        upper = c.max_g // step_g
        if lower > upper:
            continue
        count = model.NewIntVar(0, upper, f"portion_{len(variables)}")
        used = model.NewBoolVar(f"used_{len(variables)}")
        model.Add(count >= lower * used)
        model.Add(count <= upper * used)
        deviation = model.NewIntVar(0, 5000, f"deviation_{len(variables)}")
        model.AddAbsEquality(deviation, count * step_g - c.preferred_g * used)
        variables.append((c, count, deviation, used))
    if not variables:
        return Draft("infeasible")
    model.Add(sum(v[3] for v in variables) >= 1)
    for target in targets:
        relevant = [(c, x) for c, x, _, _ in variables if target.meal is None or target.meal == c.meal]
        # Round conservatively, so an accepted solution cannot cross a hard bound.
        for bound, lower in ((target.minimum, True), (target.maximum, False)):
            if bound is None:
                continue
            coefficients = [int((_decimal(c.nutrients[target.nutrient]) * step_g * SCALE / 100)
                                .to_integral_value(rounding=ROUND_FLOOR if lower else ROUND_CEILING))
                            for c, _ in relevant]
            value = int((_decimal(bound) * SCALE).to_integral_value(rounding=ROUND_CEILING if lower else ROUND_FLOOR))
            expression = sum(a * x for a, (_, x) in zip(coefficients, relevant))
            model.Add(expression >= value if lower else expression <= value)
    model.Minimize(sum(d + used for _, _, d, used in variables))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = timeout_s
    solver.parameters.num_search_workers = 1
    status = solver.Solve(model)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return Draft("infeasible" if status == cp_model.INFEASIBLE else "unresolved")
    chosen = [(c, solver.Value(x) * step_g) for c, x, _, _ in variables if solver.Value(x)]
    def total(nutrient, meal=None):
        values = [(nutrient_number(c.nutrients.get(nutrient)), grams)
                  for c, grams in chosen if meal is None or meal == c.meal]
        if any(v is None for v, _ in values):
            return None
        return sum(Decimal(str(v)) * g / 100 for v, g in values)
    # Recheck exact decimal totals independently of the solver before returning a proposal.
    for t in targets:
        value = total(t.nutrient, t.meal)
        if value is None or t.minimum is not None and value < _decimal(t.minimum) or t.maximum is not None and value > _decimal(t.maximum):
            return Draft("unresolved")
    totals = {n: None if (v := total(n)) is None else float(v) for n in NUTRIENTS}
    return Draft("optimal" if status == cp_model.OPTIMAL else "feasible",
                 tuple(DraftItem(c.food_id, c.meal, grams) for c, grams in chosen), totals)
