"""Exact-cover CP-SAT packing over catalog-backed, capacity-screened outdoor assemblies."""
from collections import defaultdict
from dataclasses import dataclass
from functools import lru_cache
from itertools import combinations, combinations_with_replacement


from inventory import accessories
from catalog_decoder import climate_allowed, max_ports


@dataclass(frozen=True)
class Pattern:
    outdoor: str
    heads: tuple
    sizes: tuple
    cost: int
    missing: int
    basis: str
    capacity: int
    min_operating_f: float | None


def patterns(inventory, intake, design_f=None):
    subtype = {"wall_mount": "wall", "cassette_4w": "4w_cassette",
               "cassette_1w": "1w_cassette", "ducted_idu": "ducted"}[intake.indoor_head_style]
    heads = {p.id for p in inventory.products(subtype, intake.preferred_brand)}
    result = []

    def add(outdoor, indoor, basis, min_operating_f=None):
        if not climate_allowed(outdoor.model, design_f) or len(indoor) > max_ports(outdoor.model):
            return
        ordered = sorted(indoor, key=lambda h: (h.btu, h.id))
        cost, missing = outdoor.cents, 0
        for head in ordered:
            items, absent = accessories(head, intake.indoor_head_style, intake.want_24v_thermostat, inventory)
            cost += head.cents + sum(inventory.by_id[i].cents for i in items)
            missing += len(absent)
        result.append(Pattern(outdoor.id, tuple(h.id for h in ordered), tuple(h.btu for h in ordered),
                              cost, missing, basis, outdoor.btu, min_operating_f))

    def pair(row):
        brand = row["brand"]
        outdoor = inventory.by_model.get((brand, row["outdoor_model"]))
        head = inventory.by_model.get((brand, row["indoor_model"]))
        if outdoor and outdoor.id in inventory.spec and head and head.id in heads:
            return outdoor, head
        return None

    for row in inventory.singles:
        match = pair(row)
        if match and row["is_purchasable"] == "true" and row["relationship_type"] == "single_zone":
            outdoor, head = match
            lower = row["min_operating_temp_f"]
            add(outdoor, [head], "published single-zone match", float(lower) if lower else None)
    grouped = defaultdict(list)
    for row in inventory.multi:
        match = pair(row)
        if match:
            outdoor, head = match
            grouped[outdoor.id].append((row, head))
    for oid, entries in grouped.items():
        outdoor = inventory.by_id[oid]
        row = entries[0][0]
        sizes = {head.btu: head for _, head in entries}
        allowed = inventory.patterns.get(outdoor.model)
        lower, upper = int(row["min_zones"]), int(row["max_zones"])
        if allowed is None:
            if row["pairing_rule_source"] != "explicit_sku":
                continue
            allowed = (group for n in range(lower, upper+1)
                       for group in combinations_with_replacement(sorted(sizes), n))
            basis = "published head list, port count and connected-capacity limit; verify exact combination"
        else:
            basis = "published nominal head combination and matched indoor models"
        for group in sorted(allowed):
            if (lower <= len(group) <= upper and sum(group) <= float(row["max_connected_btu"])
                    and all(size in sizes for size in group)):
                add(outdoor, [sizes[s] for s in group], basis)
    return sorted(result, key=lambda p:(p.missing, p.cost, sum(p.sizes), p.capacity, p.outdoor, p.heads))


def pack(zones, inventory, intake, performance):
    from ortools.sat.python import cp_model

    if len(zones) > 14:
        raise RuntimeError("Large ductless scope requires manual review")
    by_count = defaultdict(list)
    for pattern in patterns(inventory, intake, performance.design.heating.outdoor_dry_bulb_f):
        by_count[len(pattern.heads)].append(pattern)
    # Stable ordering maps increasing zone requirements to increasing head sizes.
    demand = [max(z.heating_btuh, z.cooling_btuh) if intake.option_type == "full_electric"
              else z.cooling_btuh for z in zones]

    @lru_cache(maxsize=8192)
    def capacities(outdoor, total):
        model = inventory.by_id[outdoor].model
        return (performance.capacity(model, total, "Cooling"),
                performance.capacity(model, total, "Heating"))

    @lru_cache(maxsize=8192)
    def best(sizes, cooling, heating):
        outdoor_load = max(cooling, heating) if intake.option_type == "full_electric" else cooling
        for p in by_count[len(sizes)]:
            winter = performance.design.heating.outdoor_dry_bulb_f
            if (intake.option_type == "full_electric" and winter is not None and
                    p.min_operating_f is not None and winter < p.min_operating_f):
                continue
            if p.capacity >= outdoor_load and all(a >= b for a,b in zip(p.sizes, sizes)):
                cool, heat = capacities(p.outdoor, sum(p.sizes))
                if cool is not None and cool < cooling:
                    continue
                if heat is not None and intake.option_type == "full_electric" and heat < heating:
                    continue
                return p
        return None

    model = cp_model.CpModel()
    candidates, coverage = [], [[] for _ in zones]
    for count in sorted(by_count):
        for group in combinations(range(len(zones)), count):
            ordered = tuple(sorted(group, key=lambda i:(demand[i], i)))
            cool = sum(zones[i].cooling_btuh for i in group)
            heat = sum(zones[i].heating_btuh for i in group)
            p = best(tuple(demand[i] for i in ordered), cool, heat)
            if p is None:
                continue
            use = model.new_bool_var(f"assembly_{len(candidates)}")
            candidates.append((use, ordered, p))
            for i in group:
                coverage[i].append(use)
    if not all(coverage):
        return []
    for choices in coverage:
        model.add_exactly_one(choices)
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.max_time_in_seconds = 7
    solver.parameters.random_seed = 0
    # Separate objectives avoid large weights and protect cents from rounding.
    worst_ratio = model.new_int_var(0, 1_000_000_000, "worst_nominal_cooling_ratio_per_mille")
    for use, group, pattern in candidates:
        cooling = sum(zones[i].cooling_btuh for i in group)
        if cooling:
            penalty = min(1_000_000_000, round(1000*pattern.capacity/cooling))
            model.add(worst_ratio >= penalty).only_enforce_if(use)
    for objective in (sum(v*p.missing for v,_,p in candidates),
                      sum(v*p.cost for v,_,p in candidates), worst_ratio):
        model.minimize(objective)
        status = solver.solve(model)
        if status == cp_model.INFEASIBLE:
            return []
        if status != cp_model.OPTIMAL:
            raise RuntimeError(f"CP-SAT did not prove optimality: {solver.status_name(status)}")
        model.add(objective == solver.value(objective))
    return [(group, p) for v,group,p in candidates if solver.value(v)]

