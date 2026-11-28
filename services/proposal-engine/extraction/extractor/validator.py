"""Compute diagnostics from source values without changing the extracted records."""
from .schemas import Room, System, Validation, WholeHome, DesignConditions


def validate(home: WholeHome, systems: list[System], rooms: list[Room],
             design: DesignConditions) -> Validation:
    warnings = []

    def required(value, path):
        if value is None:
            warnings.append(f"MISSING_REQUIRED_FIELD:{path}")

    for mode in ("heating", "cooling"):
        required(getattr(design, mode).outdoor_dry_bulb_f,
                 f"design_conditions.{mode}.outdoor_dry_bulb_f")

    summaries = [("whole_home", home.loads)]
    for i, system in enumerate(systems):
        required(system.distribution_type, f"systems[{i}].distribution_type")
        summaries.append((f"systems[{i}]", system.loads))
    summaries.extend((f"rooms[{i}]", room.loads) for i, room in enumerate(rooms))

    cooling_mismatch = False
    for path, loads in summaries:
        required(loads.total_heating_btuh, f"{path}.loads.total_heating_btuh")
        required(loads.total_cooling_btuh, f"{path}.loads.total_cooling_btuh")
        sensible, latent, total = (loads.sensible_cooling_btuh, loads.latent_cooling_btuh,
                                   loads.total_cooling_btuh)
        if None not in (sensible, latent, total) and abs(sensible + latent - total) > 5:
            cooling_mismatch = True

    areas = [r.floor_area_sqft for r in rooms]
    heating = [r.loads.total_heating_btuh for r in rooms]
    cooling = [r.loads.total_cooling_btuh for r in rooms]
    area_sum, heat_sum, cool_sum = (sum(v for v in values if v is not None)
                                   for values in (areas, heating, cooling))
    if None not in areas and home.total_floor_area_sqft is not None:
        if abs(area_sum - home.total_floor_area_sqft) > 10:
            warnings.append("FLOOR_AREA_MISMATCH")
    if None not in heating and home.loads.total_heating_btuh is not None:
        if abs(heat_sum - home.loads.total_heating_btuh) > 25:
            warnings.append("HEATING_SUM_MISMATCH")
    if cooling_mismatch:
        warnings.append("COOLING_ROW_MISMATCH")
    if None not in cooling and home.loads.total_cooling_btuh is not None:
        lower_bound = home.loads.total_cooling_btuh - (home.key_components.blower_heat_btuh or 0) - 25
        if cool_sum < lower_bound:
            warnings.append("COOLING_DIVERSITY_ERROR")
    if home.key_components.ceiling_heating_btuh == 0:
        warnings.append("ZERO_CEILING_LOAD")
    return Validation(room_count=len(rooms), room_floor_area_sum_sqft=area_sum,
                      room_heating_sum_btuh=heat_sum, room_cooling_sum_btuh=cool_sum,
                      warnings=warnings)
