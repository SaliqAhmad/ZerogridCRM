from collections import Counter
from decimal import Decimal
from pathlib import Path
import sys
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationInfo, model_validator

# Reuse the extractor's exact contract, including required nullable fields.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "extraction"))
from extractor.schemas import Report

Text = Annotated[str, Field(min_length=1)]
Positive = Annotated[int, Field(gt=0)]
Amount = Annotated[float, Field(ge=0)]
Brand = Literal["Bosch", "Fujitsu"]
Backup = Literal["keep_existing_furnace", "new_gas_furnace", "electric_strip"]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Item(Model):
    id: Text
    brand: Text
    category: Text
    model: Text
    description: str
    btu: Positive | None
    list: Amount
    cost: Amount

    @property
    def cents(self):
        value = Decimal(str(self.cost)) * 100
        if value != value.to_integral_value():
            raise ValueError(f"Sub-cent cost on {self.id}")
        return int(value)


class DuctZone(Model):
    zone_name: Text
    stories: Annotated[list[Text], Field(min_length=1)]
    backup_mode: Backup
    furnace_cabinet_width_in: Annotated[float, Field(gt=0)] | None


class Merge(Model):
    story: Text
    merge_rooms: Annotated[list[Text], Field(min_length=2)]
    merged_name: Text


class Intake(Model):
    allow_new_ductwork_retrofit: bool = False
    existing_fuel: Literal["oil", "gas", "propane", "electric"]
    option_type: Literal["dual_fuel", "full_electric"]
    preferred_brand: Brand | None
    ducted_zones: list[DuctZone]
    ductless_room_merges: list[Merge]
    indoor_head_style: Literal["wall_mount", "cassette_4w", "cassette_1w", "ducted_idu"]
    want_24v_thermostat: bool
    addons: list[Literal["oil_tank_removal", "heat_pump_water_heater"]]

    @model_validator(mode="after")
    def consistent(self):
        stories = [s for z in self.ducted_zones for s in z.stories]
        for values in (stories, [z.zone_name for z in self.ducted_zones], self.addons):
            if len(values) != len(set(values)):
                raise ValueError("Duplicate story assignment, zone name or add-on")
        for z in self.ducted_zones:
            if self.option_type == "full_electric" and z.backup_mode != "electric_strip":
                raise ValueError("Full-electric option specifies combustion backup")
            if z.backup_mode == "keep_existing_furnace" and self.existing_fuel == "electric":
                raise ValueError("Existing fuel is electric for retained combustion backup")
        if "oil_tank_removal" in self.addons and self.existing_fuel == "oil" and any(
            z.backup_mode == "keep_existing_furnace" for z in self.ducted_zones
        ):
            raise ValueError("Tank removal conflicts with retained oil furnace")
        return self


class RoomKey(Model):
    system_id: Text
    story: Text
    room_name: Text


class Zone(Model):
    name: Text
    rooms: list[RoomKey]
    cooling_btuh: Amount
    heating_btuh: Amount
    head_id: Text | None = None
    nominal_head_to_cooling_load: Amount | None = None


class Assembly(Model):
    source_system_id: Text
    distribution: Literal["ducted", "ductless"]
    zones: list[Zone]
    outdoor_id: Text
    indoor_equipment_ids: list[Text]
    mandatory_accessory_ids: list[Text]
    backup_mode: Backup | None
    nominal_outdoor_to_cooling_load: Amount | None
    nominal_outdoor_to_heating_load: Amount | None
    design_cooling_capacity_ratio: Amount | None = None
    design_heating_capacity_ratio: Amount | None = None
    pairing_basis: Text


class Line(Model):
    id: Text
    model: Text
    role: Literal["outdoor", "indoor", "furnace", "coil", "mandatory_accessory", "addon"]
    quantity: Positive
    unit_cost: Amount
    extended_cost: Amount


class Missing(Model):
    scope: Text
    requirement: Text
    quantity: Positive = 1


class Result(Model):
    status: Literal["preliminary", "incomplete"]
    intake: Intake
    heating_design_f: float | None
    cooling_design_f: float | None
    assemblies: list[Assembly]
    bill_of_materials: list[Line]
    currency: Literal["USD"] = "USD"
    catalog_subtotal: Amount
    total_equipment_cost: Amount | None
    missing_catalog_items: list[Missing]
    engineering_warnings: list[str]
    rebate_warnings: list[str]

    @model_validator(mode="after")
    def reconcile(self, info: ValidationInfo):
        from catalog_decoder import max_ports
        models = {line.id: line.model for line in self.bill_of_materials}
        expected = Counter()
        for assembly in self.assemblies:
            if assembly.distribution == "ductless":
                heads = assembly.indoor_equipment_ids
                if not heads or len(heads) > max_ports(models.get(assembly.outdoor_id, "")):
                    raise ValueError("Ductless outdoor port limit exceeded or unknown")
                if [z.head_id for z in assembly.zones] != heads:
                    raise ValueError("Each exported zone requires exactly one corresponding indoor head")
            expected.update([assembly.outdoor_id, *assembly.indoor_equipment_ids,
                             *assembly.mandatory_accessory_ids])
        selected = Counter()
        subtotal = Decimal("0")
        inventory = (info.context or {}).get("inventory")
        seen = set()
        for line in self.bill_of_materials:
            key = (line.id, line.role)
            if key in seen:
                raise ValueError("Duplicate bill-of-materials line")
            seen.add(key)
            if line.role != "addon":
                selected[line.id] += line.quantity
            if inventory is not None:
                item = inventory.by_id.get(line.id)
                if item is None or item.cost != line.unit_cost or item.model != line.model:
                    raise ValueError("Bill of materials disagrees with the supplied catalog")
            extended = Decimal(str(line.unit_cost))*line.quantity
            if extended != Decimal(str(line.extended_cost)):
                raise ValueError("Incorrect extended cost")
            subtotal += extended
        if selected != expected or subtotal != Decimal(str(self.catalog_subtotal)):
            raise ValueError("Assembly counts or catalog subtotal do not reconcile")
        if self.missing_catalog_items and self.status != "incomplete":
            raise ValueError("Missing equipment requires incomplete status")
        if self.total_equipment_cost != (self.catalog_subtotal if self.status == "preliminary" else None):
            raise ValueError("Invalid total equipment cost for status")
        return self


catalog_adapter = TypeAdapter(list[Item])

