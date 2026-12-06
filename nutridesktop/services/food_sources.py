"""Explicit offline imports of curated, per-100-g food records."""
from __future__ import annotations
import hashlib
import json
from nutridesktop.services.plans import nutrient_number

COLUMNS = ("kcal", "proteina", "lipideos", "carboidrato", "fibra", "calcio",
           "magnesio", "fosforo", "ferro", "sodio", "potassio", "cobre", "zinco",
           "tiamina", "riboflavina", "piridoxina", "niacina", "vitamina_c")
EXTENDED_COLUMNS = ("vitamina_a_rae", "vitamina_d", "vitamina_e", "vitamina_k", "vitamina_b12", "folato", "selenio", "triptofano", "treonina", "isoleucina", "leucina", "lisina", "metionina", "cistina", "fenilalanina", "tirosina", "valina", "histidina", "acido_linoleico", "acido_alfa_linolenico", "epa", "dha")
USDA = {
    1008: ("kcal", "kcal"), 1003: ("proteina", "g"), 1004: ("lipideos", "g"),
    1005: ("carboidrato", "g"), 1079: ("fibra", "g"), 1087: ("calcio", "mg"),
    1090: ("magnesio", "mg"), 1091: ("fosforo", "mg"), 1089: ("ferro", "mg"),
    1093: ("sodio", "mg"), 1092: ("potassio", "mg"), 1098: ("cobre", "mg"),
    1095: ("zinco", "mg"), 1165: ("tiamina", "mg"), 1166: ("riboflavina", "mg"),
    1175: ("piridoxina", "mg"), 1167: ("niacina", "mg"), 1162: ("vitamina_c", "mg"),
    1106: ('vitamina_a_rae','ug'), 1114: ('vitamina_d','ug'), 1109: ('vitamina_e','mg'),
    1185: ('vitamina_k','ug'), 1178: ('vitamina_b12','ug'), 1177: ('folato','ug'), 1103: ('selenio','ug'),
    1210: ('triptofano','g'), 1211: ('treonina','g'), 1212: ('isoleucina','g'), 1213: ('leucina','g'),
    1214: ('lisina','g'), 1215: ('metionina','g'), 1216: ('cistina','g'), 1217: ('fenilalanina','g'),
    1218: ('tirosina','g'), 1219: ('valina','g'), 1221: ('histidina','g'),
}
OFF = {
    "energy-kcal": ("kcal", 1), "proteins": ("proteina", 1),
    "fat": ("lipideos", 1), "carbohydrates": ("carboidrato", 1),
    "fiber": ("fibra", 1), "calcium": ("calcio", 1000), "magnesium": ("magnesio", 1000),
    "phosphorus": ("fosforo", 1000), "iron": ("ferro", 1000), "sodium": ("sodio", 1000),
    "potassium": ("potassio", 1000), "copper": ("cobre", 1000), "zinc": ("zinco", 1000),
    "vitamin-b1": ("tiamina", 1000), "vitamin-b2": ("riboflavina", 1000),
    "vitamin-b6": ("piridoxina", 1000), "vitamin-pp": ("niacina", 1000),
    "vitamin-c": ("vitamina_c", 1000),
}

def _base(source_id, name, category=""):
    source_id = str(source_id or "").strip()
    name = str(name or "").strip()
    if not source_id or not name:
        raise ValueError("Alimento exige identificador de origem e descrição.")
    return {"source_id": source_id, "descricao": name, "categoria": str(category or ""),
            **dict.fromkeys(COLUMNS)}

def usda_record(food):
    """FoodData Central JSON export; do not use labelNutrients (per serving)."""
    category = food.get("foodCategory", "")
    if isinstance(category, dict):
        category = category.get("description", "")
    out = _base(food.get("fdcId"), food.get("description"), category)
    seen = set()
    exact_fatty_acids = {'18:2 n-6 c,c': 'acido_linoleico', '18:3 n-3 c,c,c (ala)': 'acido_alfa_linolenico', '20:5 n-3 (epa)': 'epa', '22:6 n-3 (dha)': 'dha'}
    for item in food.get("foodNutrients", []):
        nutrient = item.get("nutrient") or {}
        mapped = USDA.get(nutrient.get("id"))
        if mapped is None:
            name = str(nutrient.get('name','')).lower().removeprefix('pufa ').strip()
            if name in exact_fatty_acids: mapped = (exact_fatty_acids[name], 'g')
        if not mapped:
            continue
        column, unit = mapped
        if str(nutrient.get("unitName", "")).lower().replace('µ','u').replace('μ','u') != unit:
            continue
        value = nutrient_number(item.get("amount"))
        if value is None:
            continue
        if column in EXTENDED_COLUMNS and unit == 'g' and column not in {'acido_linoleico','acido_alfa_linolenico','epa','dha'}: value *= 1000
        if column in seen and out[column] != value:
            raise ValueError(f"Valores conflitantes para {column} em {out['source_id']}")
        seen.add(column)
        out[column] = value
    return out

def off_record(food):
    """Only explicitly mass-based, non-prepared records; normalized OFF units."""
    if food.get("nutrition_data_per") != "100g":
        raise ValueError("Open Food Facts: confirme dados por 100 g antes de importar.")
    out = _base(food.get("code"), food.get("product_name_pt") or food.get("product_name"))
    nutrients = food.get("nutriments") or {}
    for key, (column, multiplier) in OFF.items():
        value = nutrient_number(nutrients.get(key + "_100g"))
        if value is not None:
            out[column] = value * multiplier
    return out

def import_records(database, source, edition, records):
    """Atomic import. Source snapshots are immutable to preserve old plans."""
    if source not in {"USDA", "Open Food Facts", "TACO"} or not str(edition).strip():
        raise ValueError("Informe fonte reconhecida e edição.")
    edition = str(edition).strip()
    result = {"inserted": 0, "skipped": 0}
    with database.transaction() as c:
        for record in records:
            normalized = _base(record.get("source_id"), record.get("descricao"), record.get("categoria"))
            normalized.update({key: nutrient_number(record.get(key)) for key in COLUMNS})
            normalized.update({key: nutrient_number(record.get(key)) for key in EXTENDED_COLUMNS if nutrient_number(record.get(key)) is not None})
            digest = hashlib.sha256(json.dumps(normalized, sort_keys=True, ensure_ascii=False,
                                                allow_nan=False).encode("utf-8")).hexdigest()
            old = c.execute("SELECT payload_sha256 FROM food_source_records WHERE source=? AND source_id=? AND edition=?",
                            (source, normalized["source_id"], edition)).fetchone()
            if old:
                if old[0] != digest:
                    raise ValueError("Registro alterado na mesma edição; use uma nova edição.")
                result["skipped"] += 1
                continue
            fields = ("descricao", "categoria", "origem") + COLUMNS + EXTENDED_COLUMNS
            values = (normalized["descricao"], normalized["categoria"], source) + tuple(normalized.get(k) for k in COLUMNS + EXTENDED_COLUMNS)
            food_id = c.execute("INSERT INTO alimentos(" + ",".join(fields) + ") VALUES(" +
                                ",".join("?" for _ in fields) + ")", values).lastrowid
            c.execute("INSERT INTO food_source_records(food_id,source,source_id,edition,payload_sha256) VALUES(?,?,?,?,?)",
                      (food_id, source, normalized["source_id"], edition, digest))
            result["inserted"] += 1
    return result

def restore_source_provenance(c, food_id, payload):
    """Restore metadata in the same transaction as the synchronized food."""
    import re
    data=json.loads(payload)
    fields=("source","source_id","edition","payload_sha256","imported_at")
    if not isinstance(data,dict) or set(data)!=set(fields):raise ValueError("Proveniência inválida.")
    if data["source"] not in {"USDA","Open Food Facts","TACO"} or any(not isinstance(data[k],str) or not data[k].strip() or len(data[k])>512 for k in fields):
        raise ValueError("Proveniência inválida.")
    if not re.fullmatch("[0-9a-f]{64}",data["payload_sha256"]):raise ValueError("Hash de proveniência inválido.")
    old=c.execute("SELECT source,source_id,edition,payload_sha256,imported_at FROM food_source_records WHERE food_id=?",(food_id,)).fetchone()
    if old:
        if tuple(old)[:4]!=tuple(data[k] for k in fields[:4]):raise ValueError("Conflito de proveniência; mantenha a fonte original.")
        return
    c.execute("INSERT INTO food_source_records(food_id,source,source_id,edition,payload_sha256,imported_at) VALUES(?,?,?,?,?,?)",(food_id,*(data[k] for k in fields)))
