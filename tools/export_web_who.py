"""Export daily LMS parameters from the WHO tables used by NutriDesk 6.5.6."""
from base64 import b64encode
from importlib.metadata import version
import json
from math import ceil
from pathlib import Path
from struct import pack

import numpy as np
from pygrowthstandards.functional.data import DATA, get_table
from scipy.interpolate import interp1d

if version("pygrowthstandards") != "0.1.3":
    raise RuntimeError("Install the version pinned in requirements.txt.")


def daily_lms(table, day):
    samples = np.column_stack((table.L, table.M, table.S))
    exact = np.flatnonzero(table.x == day)
    if exact.size:
        return samples[exact[0]]
    # Sort the four nearest reference points before cubic interpolation.
    # The pinned Python package sometimes passes an unsorted x axis to SciPy.
    neighbors = np.argsort(np.abs(table.x - day), kind="stable")[:4]
    points = neighbors[np.argsort(table.x[neighbors])]
    return interp1d(table.x[points], samples[points], axis=0, kind="cubic", assume_sorted=True)(day)


result = {}
for sex in ("M", "F"):
    result[sex] = {}
    for key, metric in (("waz", "weight"), ("haz", "stature"), ("bmiz", "body_mass_index")):
        series = []
        # Use the child table through its last available day.
        for source, start, end in (("child_growth", 0, 1856), ("growth", 1857, 3652 if key == "waz" else 6940)):
            table = get_table(DATA, (source, metric, sex.lower(), "age"))
            low, high = max(start, ceil(table.x.min())), min(end, int(table.x.max()))
            values = [value for day in range(low, high + 1) for value in daily_lms(table, day)]
            data = b64encode(pack(f"<{len(values)}d", *values)).decode("ascii")
            series.append([low, high, data])
        result[sex][key] = series
out = Path(__file__).resolve().parents[1] / "web" / "who-lms.json"
out.write_text(json.dumps(result, separators=(",", ":")) + "\n", encoding="utf-8")
