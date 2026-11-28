"""Bounded interpolation of Fujitsu outdoor maximum total-capacity tables."""
from bisect import bisect_left
from collections import defaultdict
import json
from math import exp

from inventory import DATA


def interpolate(values, x, evaluate):
    axis = sorted(values)
    if not axis or x < axis[0] or x > axis[-1]:
        return None
    hi = bisect_left(axis, x)
    if axis[hi] == x:
        return evaluate(axis[hi])
    left, right = axis[hi-1], axis[hi]
    a, b = evaluate(left), evaluate(right)
    if a is None or b is None:
        return None
    return a + (b-a)*(x-left)/(right-left)


def cooling_column(db, rh, elevation):
    # The manufacturer publishes paired indoor DB/WB columns. Accept a column
    # only if the entering WB rounds to that printed degree F at job elevation.
    if None in (db, rh, elevation) or not 0 < rh <= 100:
        return None
    columns = {64:54, 70:60, 75:63, 80:67, 85:71, 90:73}
    if db not in columns:
        return None
    pressure = 101325*(1-6.87535e-6*elevation)**5.2559
    dry = (db-32)*5/9

    def saturation(c):
        return 611.21*exp((18.678-c/234.5)*(c/(257.14+c)))

    vapor = saturation(dry)*rh/100
    target = 0.621945*vapor/(pressure-vapor)
    def humidity(wet_f):
        wet = (wet_f-32)*5/9
        sat = saturation(wet)
        ws = 0.621945*sat/(pressure-sat)
        return ((2501-2.326*wet)*ws-1.006*(dry-wet))/(2501+1.86*dry-4.186*wet)
    wb = columns[db]
    return list(columns).index(db) if humidity(wb-.5) <= target <= humidity(wb+.5) else None


class Performance:
    def __init__(self, design):
        self.design = design
        self.grid = defaultdict(lambda: defaultdict(dict))
        data = json.loads((DATA/"fujitsu_tables.json").read_text())
        for model, mode, size, outdoor, capacities, page in data["rows"]:
            self.grid[model,mode][size][outdoor] = capacities
        self.column = cooling_column(design.cooling.indoor_dry_bulb_f, design.cooling.indoor_rh_pct,
                                     design.elevation_ft)

    def capacity(self, model, connected_btu, mode):
        axis = self.grid.get((model, mode))
        weather = self.design.heating if mode == "Heating" else self.design.cooling
        if not axis or weather.outdoor_dry_bulb_f is None or weather.indoor_dry_bulb_f is None:
            return None
        if mode == "Cooling" and self.column is None:
            return None
        def at_size(size):
            def at_outdoor(outdoor):
                row = axis[size][outdoor]
                if mode == "Cooling":
                    return row[self.column]
                columns = dict(zip([60,65,70,75,78], row, strict=True))
                return interpolate(columns, weather.indoor_dry_bulb_f, columns.get)
            return interpolate(axis[size], weather.outdoor_dry_bulb_f, at_outdoor)
        return interpolate(axis, connected_btu/1000, at_size)

