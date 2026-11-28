"""Extract Conduit reports in reading order, binding each table to its owner."""
import pdfplumber

from .classifier import PageType, classify
from .layout import HEADER, SYSTEM, Layout, report_date
from .schemas import Components, DesignConditions, Metadata, Report, Room, System, WholeHome
from .validator import validate


def parse_cover(layout):
    metadata = Metadata(
        customer_name=layout.cell("Name", cover=True),
        property_address=layout.cell("Address", cover=True),
        manual_j_version=layout.cell("Manual J Version", cover=True),
        created_date=report_date(layout.cell("Created", cover=True)),
        last_updated_date=report_date(layout.cell("Last Updated", cover=True)),
    )
    return metadata, dict(ashrae_weather_station=layout.cell("ASHRAE Weather Station"),
                          elevation_ft=layout.numeric("Elevation"))


def parse_home_meta(layout):
    return dict(total_floor_area_sqft=layout.numeric("Total Floor Area (ft2)"),
                total_volume_cuft=layout.numeric("Total Volume (ft3)"),
                sensible_heat_ratio=layout.numeric("Sensible Heat Ratio (SHR)"),
                envelope_tightness=layout.cell("Envelope Tightness"),
                occupants=layout.numeric("Number of occupants"))


def parse_home_loads(layout, end):
    table = layout.table({"Total", "Ceilings", "Ducts", "Blower Heat"}, end)
    ceilings = table.get("Ceilings", {})
    ducts = table.get("Ducts", {})
    return dict(loads=table["Total"], key_components=Components(
        ceiling_cooling_btuh=ceilings.get("total_cooling_btuh"),
        ceiling_heating_btuh=ceilings.get("total_heating_btuh"),
        duct_cooling_btuh=ducts.get("total_cooling_btuh"),
        duct_heating_btuh=ducts.get("total_heating_btuh"),
        blower_heat_btuh=table.get("Blower Heat", {}).get("total_cooling_btuh"),
    ))


def parse_system_meta(layout, idx):
    return dict(system_id=layout.lines[idx],
                floor_area_sqft=layout.numeric("Total Floor Area (ft2)", start=idx),
                system_type=layout.cell("System Type", start=idx),
                distribution_type=layout.cell("Distribution Type", start=idx),
                duct_supply_location=layout.cell("Supply Run Location", start=idx),
                duct_insulation=layout.cell("Duct Wall Insulation", start=idx))


def parse_system_loads(layout, end):
    table = layout.table({"Total", "Blower Heat"}, end)
    return dict(**table["Total"], blower_heat_btuh=table.get("Blower Heat", {}).get("total_cooling_btuh"))


def parse_room_meta(layout, idx):
    # The story occupies the line between the title and the metadata grid.
    area = next(i for i in range(idx+1, len(layout.lines))
                if layout.lines[i].startswith("Total Floor Area"))
    heading = layout.lines[idx+1:area]
    title = " ".join(heading[:-1])
    if not title.endswith(" Load"):
        raise ValueError("Missing room title or story")
    return dict(system_id=layout.lines[idx], room_name=title[:-5], story=heading[-1],
                floor_area_sqft=layout.numeric("Total Floor Area (ft2)"),
                ceiling_height_ft=layout.numeric("Ceiling height(s) (ft)"),
                design_cfm=layout.numeric("Design CFM"), occupants=layout.numeric("Occupants"))


def extract(path) -> Report:
    metadata = station = design = home = whole = None
    systems, rooms = {}, []
    pending_system = pending_room = None
    trailing = False
    with pdfplumber.open(path) as pdf:
        for index, page in enumerate(pdf.pages, 1):
            try:
                if trailing:
                    continue
                layout = Layout(page)
                lines = layout.lines
                pending = "room" if pending_room else "system" if pending_system else None
                kind = classify(layout, pending)
                idx = next((i for i,s in enumerate(lines) if SYSTEM.fullmatch(s)), None)
                if pending_room and kind != PageType.ROOM_LOAD_TABLE:
                    raise ValueError("Expected room load table after room metadata")
                if pending_system and kind not in {PageType.SYSTEM_LOAD_TABLE, PageType.SYSTEM_DUCT_FACTORS}:
                    raise ValueError("Missing system load table")
                if kind == PageType.IGNORE:
                    trailing = bool(lines and lines[0] in {"Building Materials Breakdown", "Floorplans"})
                elif kind == PageType.COVER_WEATHER:
                    metadata, station = parse_cover(layout)
                elif kind == PageType.DESIGN_WHOLE_HOME_META:
                    if station is None:
                        raise ValueError("Missing report cover")
                    design = DesignConditions(**station, **layout.weather())
                    home = parse_home_meta(layout)
                elif kind == PageType.ROOM_META:
                    pending_room = parse_room_meta(layout, idx)
                    if pending_room["system_id"] not in systems:
                        raise ValueError("Room refers to an unknown system")
                elif kind != PageType.SYSTEM_DUCT_FACTORS:
                    if HEADER in lines:
                        if pending_room:
                            rooms.append(Room(**pending_room, loads=layout.table({"Total"}, idx)["Total"]))
                            pending_room = None
                        elif pending_system:
                            systems[pending_system["system_id"]] = System(
                                **pending_system, loads=parse_system_loads(layout, idx))
                            pending_system = None
                        elif home is not None and whole is None:
                            whole = WholeHome(**home, **parse_home_loads(layout, idx))
                        else:
                            raise ValueError("Unassigned load table")
                    if idx is not None:
                        pending_system = parse_system_meta(layout, idx)
                        if pending_system["system_id"] in systems:
                            raise ValueError("Duplicate system header")
            except (IndexError, StopIteration, ValueError) as exc:
                raise ValueError(f"Page {index}: {exc or 'missing layout anchor'}") from exc
            finally:
                page.close()
    if pending_room or pending_system or whole is None or design is None or not systems:
        raise ValueError("Incomplete or unsupported Manual J report")
    system_list = list(systems.values())
    return Report(metadata=metadata, design_conditions=design, whole_home=whole,
                  systems=system_list, rooms=rooms, validation=validate(whole, system_list, rooms, design))
