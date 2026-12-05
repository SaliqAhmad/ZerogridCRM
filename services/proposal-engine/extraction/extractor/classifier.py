from enum import Enum

from .layout import HEADER, SYSTEM


class PageType(str, Enum):
    COVER_WEATHER = "COVER_WEATHER"
    DESIGN_WHOLE_HOME_META = "DESIGN_WHOLE_HOME_META"
    WHOLE_HOME_LOAD_AND_SYSTEM_HEADER = "WHOLE_HOME_LOAD_AND_SYSTEM_HEADER"
    SYSTEM_DUCT_FACTORS = "SYSTEM_DUCT_FACTORS"
    SYSTEM_LOAD_TABLE = "SYSTEM_LOAD_TABLE"
    ROOM_META = "ROOM_META"
    ROOM_LOAD_TABLE = "ROOM_LOAD_TABLE"
    IGNORE = "IGNORE"


def classify(layout, pending=None):
    lines = layout.lines
    if "Manual J Report" in lines and "Design Conditions" in lines:
        return PageType.COVER_WEATHER
    if "WHOLE HOME" in lines and any(s.startswith("Outdoor Dry") for s in lines):
        return PageType.DESIGN_WHOLE_HOME_META
    if HEADER in lines:
        if pending == "room":
            return PageType.ROOM_LOAD_TABLE
        if pending == "system":
            return PageType.SYSTEM_LOAD_TABLE
        if any(SYSTEM.fullmatch(s) for s in lines):
            return PageType.WHOLE_HOME_LOAD_AND_SYSTEM_HEADER
        return PageType.SYSTEM_LOAD_TABLE
    if any(SYSTEM.fullmatch(s) for s in lines):
        if any(s.endswith(" Load") for s in lines):
            return PageType.ROOM_META
        if "Load Summary" in lines:
            return PageType.WHOLE_HOME_LOAD_AND_SYSTEM_HEADER
    if {"EHLF", "ESGF", "ELG"} <= {s.split()[0] for s in lines}:
        return PageType.SYSTEM_DUCT_FACTORS
    return PageType.IGNORE
