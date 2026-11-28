"""Reference profiles establish model applicability; the runtime catalog supplies IDs and prices."""
import csv
import json
from pathlib import Path

from contracts import catalog_adapter

DATA = Path(__file__).resolve().parent / "data"


def rows(name):
    with (DATA / name).open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


class Inventory:
    def __init__(self, raw):
        items = catalog_adapter.validate_json(raw)
        self.by_id = {}
        self.by_model = {}
        for item in sorted(items, key=lambda x: x.id):
            if item.id in self.by_id or (item.brand, item.model) in self.by_model:
                raise ValueError(f"Ambiguous catalog identity for {item.id}")
            _ = item.cents
            self.by_id[item.id] = item
            self.by_model[item.brand, item.model] = item
        self.spec = {}
        for row in rows("components.csv"):
            item = self.by_model.get((row["brand"], row["model"]))
            if item is None or item.category != row["category"]:
                continue
            if row["nominal_btu"] and item.btu != float(row["nominal_btu"]):
                raise ValueError(f"Catalog capacity conflicts with model profile for {item.id}")
            self.spec[item.id] = row
        self.singles = rows("matched_systems.csv")
        self.multi = rows("multizone_rules.csv")
        tables = json.loads((DATA / "nominal_pairing_tables.json").read_text())
        self.patterns = {t["outdoor_model"]: {tuple(sorted(k*1000 for k in c["nominal_kbtu"]))
                         for c in t["combinations"]} for t in tables}

        fujitsu = json.loads((DATA / "fujitsu_tables.json").read_text())
        for model, groups in fujitsu["patterns_kbtu"].items():
            self.patterns[model] = {tuple(k*1000 for k in group) for group in groups}

    def products(self, subtype, brand):
        return [self.by_id[key] for key, row in self.spec.items()
                if row["subtype"] == subtype and (brand is None or row["brand"] == brand)]


def accessories(head, style, want_24v, inventory):
    required = []
    if head.brand == "Bosch":
        if style == "cassette_4w":
            required.append(("cassette grille", "BMS-CCG-XXD" if head.btu <= 18000 else "BMS-RCG-XXD"))
        if style in {"cassette_1w", "cassette_4w", "ducted_idu"} and not want_24v:
            required.append(("wired indoor controller", "BMS-WT2-XXD"))
    if want_24v:
        required.append(("24V thermostat interface", "BMS-DRY-XXD" if head.brand == "Bosch" else None))
    selected, missing = [], []
    for label, model in required:
        item = inventory.by_model.get((head.brand, model))
        if item and inventory.spec.get(item.id, {}).get("unit_role") == "accessory":
            selected.append(item.id)
        else:
            missing.append(label)
    if want_24v:
        thermostats = [i for i in inventory.by_id.values() if i.category.casefold() == "24v thermostat"]
        if len(thermostats) == 1:
            selected.append(thermostats[0].id)
        else:
            missing.append("24V thermostat")
    return selected, missing

