from pydantic import BaseModel, ConfigDict, Field

Number = int | float
Cell = Number | None


class Schema(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Metadata(Schema):
    customer_name: str | None
    property_address: str | None
    created_date: str | None
    last_updated_date: str | None
    manual_j_version: str | None


class Temperatures(Schema):
    outdoor_dry_bulb_f: Cell
    indoor_dry_bulb_f: Cell
    temp_diff_f: Cell


class Cooling(Temperatures):
    indoor_rh_pct: Cell


class DesignConditions(Schema):
    ashrae_weather_station: str | None
    elevation_ft: Cell
    heating: Temperatures
    cooling: Cooling


class Loads(Schema):
    sensible_cooling_btuh: Cell
    latent_cooling_btuh: Cell
    total_cooling_btuh: Cell
    total_heating_btuh: Cell


class SystemLoads(Loads):
    blower_heat_btuh: Cell


class Components(Schema):
    ceiling_cooling_btuh: Cell
    ceiling_heating_btuh: Cell
    duct_cooling_btuh: Cell
    duct_heating_btuh: Cell
    blower_heat_btuh: Cell


class WholeHome(Schema):
    total_floor_area_sqft: Cell
    total_volume_cuft: Cell
    sensible_heat_ratio: Cell
    envelope_tightness: str | None
    occupants: Cell
    loads: Loads
    key_components: Components


class System(Schema):
    system_id: str
    floor_area_sqft: Cell
    system_type: str | None
    distribution_type: str | None
    duct_supply_location: str | None
    duct_insulation: str | None
    loads: SystemLoads


class Room(Schema):
    system_id: str
    story: str = Field(min_length=1)
    room_name: str = Field(min_length=1)
    floor_area_sqft: Cell
    ceiling_height_ft: Cell
    design_cfm: Cell
    occupants: Cell
    loads: Loads


class Validation(Schema):
    room_count: int
    room_floor_area_sum_sqft: Number
    room_heating_sum_btuh: Number
    room_cooling_sum_btuh: Number
    warnings: list[str]


class Report(Schema):
    metadata: Metadata
    design_conditions: DesignConditions
    whole_home: WholeHome
    systems: list[System]
    rooms: list[Room]
    validation: Validation
