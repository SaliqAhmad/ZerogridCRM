"""Native PDF geometry and Conduit table readers."""
import re
from bisect import bisect_right
from datetime import datetime

from .schemas import Loads

SYSTEM = re.compile(r"SYSTEM\s+(\d+)")
HEADER = "Sensible Cooling Latent Cooling Total Cooling Total Heating"
NUM = re.compile(
    r"([+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+))"
    r"\s*(?:°?\s*F|%|ft|BTUH|sq\.?\s*ft|cu\.?\s*ft|CFM)?", re.I
)


def number(raw):
    if not raw or raw.strip().lower() in {"-", "—", "n/a"}:
        return None
    match = NUM.fullmatch(raw.strip().replace("−", "-"))
    if not match:
        raise ValueError(f"Unexpected numeric cell {raw!r}")
    value = match[1].replace(",", "")
    return float(value) if "." in value else int(value)


def report_date(raw):
    if not raw:
        return None
    match = re.match(r"([A-Za-z]+)\.? (\d{1,2}), (\d{4})\b", raw)
    if match:
        try:
            return datetime.strptime(
                f"{match[1][:3]} {match[2]} {match[3]}", "%b %d %Y"
            ).date().isoformat()
        except ValueError:
            pass
    for fmt in ("%Y-%m-%d", "%m/%d/%Y"):
        try:
            return datetime.strptime(raw, fmt).date().isoformat()
        except ValueError:
            pass
    return raw


def joined(words):
    return " ".join(w["text"] for w in words)


class Layout:
    def __init__(self, page):
        self.width = page.width
        self.rows = []
        for word in sorted(page.extract_words(), key=lambda w: w["top"]):
            if not self.rows or word["top"] - self.rows[-1][0]["top"] > 3:
                self.rows.append([])
            self.rows[-1].append(word)
        for row in self.rows:
            row.sort(key=lambda w: w["x0"])
        self.lines = [joined(row) for row in self.rows]

    def cell(self, label, *, cover=False, start=0):
        # Label/value gutters measured on both report variants, scaled to page width.
        split = self.width * (0.49 if cover else 0.405)
        for i in range(start, len(self.rows)):
            row = self.rows[i]
            left = joined(w for w in row if w["x0"] < split)
            if left != label:
                continue
            value = [w for w in row if w["x0"] >= split]
            for following in self.rows[i+1:]:
                if following[0]["x0"] < split or following[0]["top"] - row[0]["top"] > 18:
                    break
                value.extend(following)
                row = following
            return joined(value) or None
        return None

    def numeric(self, label, **kwargs):
        return number(self.cell(label, **kwargs))

    def table(self, wanted, end=None):
        headers = self.rows[self.lines.index(HEADER)]
        boundaries = [(headers[i-1]["x1"] + headers[i]["x0"]) / 2 for i in (2, 4, 6)]
        # Numeric cells are right-aligned underneath the two-word headings.
        first = headers[0]["x0"] - 4
        result = {}
        for row in self.rows[self.lines.index(HEADER)+1:end]:
            label = joined(w for w in row if w["x0"] < first)
            if label not in wanted:
                continue
            if label in result:
                raise ValueError(f"Duplicate table row {label}")
            cells = [[] for _ in range(4)]
            for w in row:
                if w["x0"] >= first:
                    cells[bisect_right(boundaries, w["x1"])].append(w)
            result[label] = dict(zip(Loads.model_fields, (number(joined(c)) for c in cells)))
            if result.keys() == wanted:
                break
        if "Total" not in result:
            raise ValueError("Load table is missing its Total row")
        return result

    def weather(self):
        idx = next(i for i,s in enumerate(self.lines) if s.startswith("Outdoor Dry"))
        heads = self.rows[idx]
        starts = [w["x0"]-3 for w in heads if w["text"] in
                  {"Outdoor", "Indoor", "Temperature", "Daily", "Grains"}]
        if len(starts) != 6:
            raise ValueError("Unrecognized design-condition columns")
        result = {}
        for mode in ("Heating", "Cooling"):
            row = next(r for r in self.rows[idx+1:] if r[0]["text"] == mode)
            cells = [[] for _ in starts]
            for w in row[1:]:
                col = bisect_right(starts, w["x0"])-1
                if col >= 0:
                    cells[col].append(w)
            keys = ["outdoor_dry_bulb_f", "indoor_dry_bulb_f", "temp_diff_f"]
            if mode == "Cooling":
                keys.append("indoor_rh_pct")
            result[mode.lower()] = {k:number(joined(c)) for k,c in zip(keys,cells)}
        return result
