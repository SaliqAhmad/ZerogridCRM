from collections import Counter, defaultdict
import re

from contracts import Assembly, Intake, Line, Missing, Report, Result, RoomKey, Zone
from inventory import Inventory, accessories
from packing import pack
from catalog_decoder import climate_allowed
from performance import Performance


def ratio(capacity, load):
    return round(capacity / load, 4) if load else None


def zone(name, rooms, loads=None):
    def total(field):
        values = [getattr(x, field) for x in ([loads] if loads else [r.loads for r in rooms])]
        if any(v is None or v < 0 for v in values):
            raise MissingLoad(f"{name}: missing or negative {field}")
        return sum(values)
    return Zone(name=name, rooms=[RoomKey(system_id=r.system_id, story=r.story, room_name=r.room_name)
                                  for r in rooms], cooling_btuh=total("total_cooling_btuh"),
                heating_btuh=total("total_heating_btuh"))


class IneligibleDesign(ValueError):
    pass


class MissingLoad(ValueError):
    pass


def zoning(report, intake):
    systems = {s.system_id: s for s in report.systems}
    if len(systems) != len(report.systems) or not systems or not report.rooms:
        raise ValueError("Missing systems/rooms or duplicate source system")
    remaining = {}
    for r in report.rooms:
        key = (r.system_id, r.story, r.room_name)
        if key in remaining or r.system_id not in systems:
            raise ValueError(f"Ambiguous or orphaned room {key}")
        remaining[key] = r
    if set(systems) != {r.system_id for r in report.rooms}:
        raise ValueError("Source system has no rooms")
    ducted, ductless, warnings = [], defaultdict(list), []
    for entry in intake.ducted_zones:
        rooms = [r for r in remaining.values() if r.story in entry.stories]
        if set(entry.stories) != {r.story for r in rooms} or len({r.system_id for r in rooms}) != 1:
            raise ValueError(f"{entry.zone_name}: unmatched stories or ambiguous source systems")
        sid = rooms[0].system_id
        same_distribution = (systems[sid].distribution_type or "").lower() == "ducted"
        if (systems[sid].distribution_type or "").lower() == "ductless" and not intake.allow_new_ductwork_retrofit:
            raise IneligibleDesign("NEW_DUCTWORK_RETROFIT_REQUIRED")
        if not same_distribution:
            warnings.append(f"{entry.zone_name}: RECALCULATE_DUCT_LOADS_FOR_PROPOSED_DISTRIBUTION")
        full = same_distribution and len(rooms) == sum(r.system_id == sid for r in report.rooms)
        if not full:
            warnings.append(f"{entry.zone_name}: ROOM_SUM_ZONE_VERIFY_DUCT_AND_SYSTEM_LOAD_ALLOCATION")
        ducted.append((sid, entry, zone(entry.zone_name, rooms, systems[sid].loads if full else None)))
        for r in rooms:
            del remaining[r.system_id, r.story, r.room_name]
    # Attach circulation loads to their largest conditioned neighbor before explicit merges.
    utility = re.compile(r"\b(bathroom|bath|closet|hallway|hall|stairway|stairs|foyer|landing|mudroom|pantry|laundry)\b", re.I)
    attached = defaultdict(list)
    for key, room in list(remaining.items()):
        if not utility.search(room.room_name):
            continue
        hosts = [k for k in remaining if k[:2] == key[:2] and not utility.search(k[2])]
        if not hosts:
            raise IneligibleDesign(f"No conditioned room for {key} on the same story and system")
        host = min(hosts, key=lambda k: (-(remaining[k].floor_area_sqft or 0), k))
        attached[host].append(remaining.pop(key))
    def grouped(room):
        return [room, *attached[room.system_id, room.story, room.room_name]]

    for merge in intake.ductless_room_merges:
        if len(set(merge.merge_rooms)) != len(merge.merge_rooms):
            raise ValueError("Repeated room within merge")
        rooms = []
        for name in merge.merge_rooms:
            matches = [r for r in remaining.values() if (r.story,r.room_name) == (merge.story,name)]
            if len(matches) != 1:
                raise ValueError(f"{merge.story}/{name}: unmatched, reused or ambiguous room")
            rooms.extend(matches)
        if len({r.system_id for r in rooms}) != 1:
            raise ValueError("Merge crosses source systems")
        ductless[rooms[0].system_id].append(zone(merge.merged_name, [r for host in rooms for r in grouped(host)]))
        for r in rooms:
            del remaining[r.system_id, r.story, r.room_name]
    for (sid, _, name), room in remaining.items():
        ductless[sid].append(zone(name, grouped(room)))
    for sid in ductless:
        if (systems[sid].distribution_type or "").lower() != "ductless":
            warnings.append(f"{sid}: REVIEW_CHANGE_TO_DUCTLESS_DISTRIBUTION")
    return ducted, ductless, warnings


def listed_match(inventory, parent, categories, load):
    # For new catalog entries, require an explicit parent model token in the description.
    token = re.compile(r"(?<![A-Z0-9-])" + re.escape(parent.model) + r"(?![A-Z0-9-])", re.I)
    candidates = [i for i in inventory.by_id.values()
                  if i.brand == parent.brand and i.btu and i.btu >= load
                  and i.category.casefold().removeprefix(i.brand.casefold()+" ") in categories
                  and token.search(i.description)]
    return min(candidates, key=lambda i:(i.btu, i.cents, i.id), default=None)


def central(inventory, intake, entry, z, missing, warnings, design_f):
    units = inventory.products("central_hp_od", intake.preferred_brand)
    units = sorted((u for u in units if u.btu >= z.cooling_btuh and climate_allowed(u.model, design_f)), key=lambda u:(u.btu,u.cents,u.id))
    if not units:
        missing.append(Missing(scope=z.name, requirement="Central heat pump meeting nominal cooling screen"))
        return None
    outdoor = units[0]
    parts, controls = [], []
    scope = z.name
    if entry.backup_mode == "electric_strip":
        handler = listed_match(inventory, outdoor, {"air handler", "central air handler"}, outdoor.btu)
        if handler:
            parts.append(handler.id)
        else:
            missing.append(Missing(scope=scope, requirement="Matched central air handler"))
        strip = listed_match(inventory, handler, {"electric strip kit", "heat strip"}, z.heating_btuh) if handler else None
        if strip:
            controls.append(strip.id)
        else:
            missing.append(Missing(scope=scope, requirement="Compatible electric strip kit"))
        warnings.append(f"{scope}: VERIFY_STRIP_CAPACITY_AND_ELECTRICAL_SERVICE")
    else:
        width = entry.furnace_cabinet_width_in
        if entry.backup_mode == "new_gas_furnace":
            furnaces = []
            for item in inventory.products("gas_furnace", outdoor.brand):
                spec = inventory.spec[item.id]
                if (float(spec["heating_output_btu"]) >= z.heating_btuh
                        and float(spec["max_cooling_tons"])*12000 >= outdoor.btu
                        and (width is None or width == float(spec["cabinet_width_in"]))):
                    furnaces.append(item)
            if furnaces:
                furnace = min(furnaces, key=lambda f:(f.btu,f.cents,f.id))
                parts.append(furnace.id)
                width = float(inventory.spec[furnace.id]["cabinet_width_in"])
            else:
                missing.append(Missing(scope=scope, requirement="Gas furnace with adequate output, width and airflow"))
            if intake.existing_fuel != "gas":
                warnings.append(f"{scope}: VERIFY_NEW_GAS_SUPPLY_OR_APPROVED_FUEL_CONVERSION")
        else:
            warnings.append(f"{scope}: VERIFY_RETAINED_FURNACE_OUTPUT_AIRFLOW_AND_DUAL_FUEL_CONTROLS")
        coils = []
        for item in inventory.products("cased_coil", outdoor.brand):
            spec = inventory.spec[item.id]
            if (width == float(spec["cabinet_width_in"]) and
                    float(spec["nominal_ton_min"]) <= outdoor.btu/12000 <= float(spec["nominal_ton_max"])):
                coils.append(item)
        if coils:
            parts.append(min(coils, key=lambda c:(c.cents,c.id)).id)
        elif width is None:
            warnings.append(f"{scope}: CABINET_WIDTH_REQUIRED_FOR_COIL_SELECTION")
        else:
            missing.append(Missing(scope=scope, requirement="Cased coil matching cabinet width and nominal tonnage"))
    if intake.want_24v_thermostat:
        available = [i for i in inventory.by_id.values() if i.category.casefold() == "24v thermostat"]
        if len(available) == 1:
            controls.append(available[0].id)
        else:
            missing.append(Missing(scope=scope, requirement="Compatible 24V zone thermostat"))
    warnings.append(f"{scope}: VERIFY_CENTRAL_MATCH_STATIC_PRESSURE_AND_DESIGN_AIRFLOW")
    return Assembly(source_system_id=z.rooms[0].system_id, distribution="ducted", zones=[z],
                    outdoor_id=outdoor.id, indoor_equipment_ids=parts, mandatory_accessory_ids=controls,
                    backup_mode=entry.backup_mode, nominal_outdoor_to_cooling_load=ratio(outdoor.btu,z.cooling_btuh),
                    nominal_outdoor_to_heating_load=ratio(outdoor.btu,z.heating_btuh),
                    pairing_basis="nominal outdoor size and cabinet fit; exact central match unverified")


def select(report: Report, inventory: Inventory, intake: Intake) -> Result:
    try:
        ducted, ductless, warnings = zoning(report, intake)
        design_f = report.design_conditions.heating.outdoor_dry_bulb_f
        for source in report.systems:
            retrofit_zones = [z for sid, _, z in ducted if sid == source.system_id]
            if (source.distribution_type or "").lower() != "ductless" or len(retrofit_zones) < 2:
                continue
            units = [u.btu for u in inventory.products("central_hp_od", intake.preferred_brand)
                     if climate_allowed(u.model, design_f)]
            system_loads = (source.loads.total_heating_btuh, source.loads.total_cooling_btuh)
            if units and None not in system_loads and min(units) >= max(system_loads):
                raise IneligibleDesign("RETROFIT_REQUIRES_SINGLE_SYSTEM_ZONE_DESIGN")
    except (MissingLoad, IneligibleDesign) as exc:
        return Result(status="incomplete", intake=intake,
            heating_design_f=report.design_conditions.heating.outdoor_dry_bulb_f,
            cooling_design_f=report.design_conditions.cooling.outdoor_dry_bulb_f,
            assemblies=[], bill_of_materials=[], catalog_subtotal=0, total_equipment_cost=None,
            missing_catalog_items=[], engineering_warnings=[str(exc), *report.validation.warnings],
            rebate_warnings=["VERIFY_PROGRAM_ELIGIBILITY_AND_EXACT_AHRI_MATCH"])
    warnings += ["DESIGN_POINT_CAPACITIES_UNVERIFIED", "VERIFY_SENSIBLE_LATENT_AND_MINIMUM_MODULATION"]
    if report.validation.room_count != len(report.rooms):
        warnings.append("MANUAL_J_ROOM_COUNT_DISAGREES_WITH_REPORT")
    for mode in ("heating", "cooling"):
        if getattr(report.design_conditions, mode).outdoor_dry_bulb_f is None:
            warnings.append(f"MISSING_OUTDOOR_DESIGN_TEMPERATURE:{mode}")
    warnings.extend(f"MANUAL_J:{msg}" for msg in report.validation.warnings)
    missing, assemblies = [], []
    counts = Counter()
    for sid, entry, z in ducted:
        assembly = central(inventory, intake, entry, z, missing, warnings, design_f)
        if assembly:
            assemblies.append(assembly)
    if intake.option_type == "dual_fuel" and not any(e.backup_mode != "electric_strip" for _,e,_ in ducted):
        warnings.append("VERIFY_DUAL_FUEL_BACKUP_AND_CHANGEOVER")
    performance = Performance(report.design_conditions)
    for sid, zones in ductless.items():
        packs = pack(zones, inventory, intake, performance)
        if not packs:
            missing.append(Missing(scope=sid, requirement="Complete compatible ductless assembly for requested style, brand and zone loads"))
        for indices, pattern in packs:
            group, accessory_ids = [], []
            for i, head_id in zip(indices, pattern.heads):
                z = zones[i]
                head = inventory.by_id[head_id]
                chosen, absent = accessories(head, intake.indoor_head_style, intake.want_24v_thermostat, inventory)
                missing.extend(Missing(scope=f"{sid}/{z.rooms[0].story}/{z.name}", requirement=s) for s in absent)
                accessory_ids.extend(chosen)
                group.append(z.model_copy(update=dict(head_id=head.id, nominal_head_to_cooling_load=ratio(head.btu,z.cooling_btuh))))
            model = inventory.by_id[pattern.outdoor].model
            heat_cap = performance.capacity(model, sum(pattern.sizes), "Heating")
            cool_cap = performance.capacity(model, sum(pattern.sizes), "Cooling")
            if heat_cap is not None or cool_cap is not None:
                warnings.append(f"{model}: OEM_MAX_CAPACITY_AT_REFERENCE_PIPING_VERIFY_FIELD_DERATES_AND_HEAD_ALLOCATION")
            assemblies.append(Assembly(source_system_id=sid, distribution="ductless", zones=group,
                outdoor_id=pattern.outdoor, indoor_equipment_ids=list(pattern.heads), mandatory_accessory_ids=accessory_ids,
                backup_mode=None, nominal_outdoor_to_cooling_load=ratio(pattern.capacity,sum(z.cooling_btuh for z in group)),
                nominal_outdoor_to_heating_load=ratio(pattern.capacity,sum(z.heating_btuh for z in group)),
                design_cooling_capacity_ratio=ratio(cool_cap, sum(z.cooling_btuh for z in group)) if cool_cap is not None else None,
                design_heating_capacity_ratio=ratio(heat_cap, sum(z.heating_btuh for z in group)) if heat_cap is not None else None,
                pairing_basis=pattern.basis))
            if "verify exact" in pattern.basis:
                warnings.append(f"{pattern.outdoor}: VERIFY_EXACT_HEAD_COMBINATION")
            if accessory_ids or any(m.scope.startswith(sid+"/") for m in missing):
                warnings.append(f"{sid}: VERIFY_CONTROL_AND_ACCESSORY_COMPATIBILITY")
    for a in assemblies:
        if (a.nominal_outdoor_to_cooling_load or 0) > 1.3 or any(
                (z.nominal_head_to_cooling_load or 0) > 1.3 for z in a.zones):
            warnings.append(f"{a.source_system_id}/{a.outdoor_id}: REVIEW_COOLING_OVERSIZE_AND_TURNDOWN")
        counts[a.outdoor_id,"outdoor"] += 1
        for key in a.indoor_equipment_ids:
            role = inventory.spec.get(key, {}).get("unit_role", "indoor")
            counts[key, role] += 1
        counts.update((key,"mandatory_accessory") for key in a.mandatory_accessory_ids)
    for addon in intake.addons:
        if addon == "oil_tank_removal":
            warnings.append("OIL_TANK_REMOVAL_SERVICE_EXCLUDED_FROM_EQUIPMENT_COST")
            continue
        candidates = [i for i in inventory.by_id.values() if i.category.casefold() == "heat pump water heater"]
        if len(candidates) == 1:
            counts[candidates[0].id, "addon"] += 1
            warnings.append("VERIFY_WATER_HEATER_STORAGE_AND_RECOVERY")
        else:
            missing.append(Missing(scope="job", requirement="Job-matched heat pump water heater"))
    lines, cents = [], 0
    for (key, role), quantity in sorted(counts.items()):
        item = inventory.by_id[key]
        extended = item.cents * quantity
        cents += extended
        lines.append(Line(id=key, model=item.model, role=role, quantity=quantity,
                          unit_cost=item.cost, extended_cost=extended/100))
    incomplete = bool(missing or any("CABINET_WIDTH_REQUIRED" in w for w in warnings))
    return Result(status="incomplete" if incomplete else "preliminary", intake=intake,
        heating_design_f=report.design_conditions.heating.outdoor_dry_bulb_f,
        cooling_design_f=report.design_conditions.cooling.outdoor_dry_bulb_f,
        assemblies=assemblies, bill_of_materials=lines, catalog_subtotal=cents/100,
        total_equipment_cost=None if incomplete else cents/100, missing_catalog_items=missing,
        engineering_warnings=sorted(set(warnings)),
        rebate_warnings=["VERIFY_PROGRAM_ELIGIBILITY_AND_EXACT_AHRI_MATCH"])

