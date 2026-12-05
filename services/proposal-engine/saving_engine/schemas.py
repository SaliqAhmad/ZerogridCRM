"""Strict input contracts and independent renderer and audit contracts."""
import sys
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "Equipment Selection Layer"))
from contracts import Intake, Report, Result

class Strict(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", allow_inf_nan=False)

Nonnegative = Annotated[Decimal, Field(ge=0)]
Positive = Annotated[Decimal, Field(gt=0)]
Share = Annotated[Decimal, Field(ge=0, le=1)]
Month = Annotated[int, Field(ge=1, le=12)]
Text = Annotated[str, Field(min_length=1)]

class ZoneCost(Strict):
    zone_name: Text
    labor_and_materials_cost: Nonnegative
    electrical_cost: Nonnegative
    air_handler_quote_cost: Nonnegative | None
    subcontractor_cost: Nonnegative | None

class Costs(Strict):
    per_zone_overrides: list[ZoneCost]
    addon_costs: dict[Literal["oil_tank_removal","heat_pump_water_heater"],Nonnegative]
    overhead_cost: Nonnegative | None
    warranty_reserve_cost: Nonnegative | None
    commission_rate: Share
    target_gross_margin: Annotated[Decimal, Field(ge=0, lt=1)]

class Benchmarks(Strict):
    abode_low: Nonnegative | None
    abode_high: Nonnegative | None
    abode_position: Share

class Rebates(Strict):
    program_year: int
    rebate_type: Literal["partial_home","whole_home"]
    rate_per_ton: Nonnegative
    max_rebate_cap: Nonnegative | None
    next_year_rate_per_ton: Nonnegative
    next_year_effective_date: date
    next_year_cap: Nonnegative | None = None
    manual_j_sizing_bonus: Nonnegative
    weatherization_bonus: Nonnegative
    include_weatherization_bonus: bool
    source_note: Text

class Finance(Strict):
    program_name: Text
    apr: Nonnegative
    max_loan_amount: Nonnegative
    term_months: Annotated[int, Field(gt=0, le=600)]

class Citations(Strict):
    fuel_source: Text
    electric_source: Text

class Rates(Strict):
    oil_price_per_gal: Positive
    gas_price_per_therm: Positive
    propane_price_per_gal: Positive
    electric_seasonal_rate_kwh: Positive
    electric_standard_rate_kwh: Positive
    seasonal_rate_months: list[Month]
    fossil_fuel_annual_escalation: Annotated[Decimal, Field(gt=-1)]
    electric_annual_escalation: Annotated[Decimal, Field(gt=-1)]
    rate_citations: Citations

class Assumptions(Strict):
    annual_hdd: Positive
    indoor_balance_temp_f: Decimal
    heating_load_correction_factor: Positive
    existing_heating_efficiency: Annotated[Decimal, Field(gt=0,le=1)]
    dual_fuel_hp_share: Share
    dual_fuel_hp_cop: Positive
    full_electric_hp_cop: Positive
    full_electric_strip_share: Share
    full_electric_strip_kw: Nonnegative
    backup_months: list[Month]
    cooling_full_load_hours: Nonnegative
    old_ac_seer2: Positive
    new_system_seer2: Positive
    apply_monthly_rate_blend: bool = True
class Config(Strict):
    pricebook_source: Text | None = None
    job_costs: Costs
    market_benchmarks: Benchmarks
    rebates: Rebates
    financing: Finance
    energy_rates: Rates
    model_assumptions: Assumptions

    @model_validator(mode="after")
    def coherent(self):
        a = self.model_assumptions
        for keys in (a.backup_months, self.energy_rates.seasonal_rate_months,
                     [z.zone_name for z in self.job_costs.per_zone_overrides]):
            if len(set(keys))!=len(keys):
                raise ValueError("Duplicate month or zone cost")
        limits=(self.market_benchmarks.abode_low,self.market_benchmarks.abode_high)
        if (limits[0] is None) != (limits[1] is None):
            raise ValueError("Supply both benchmark bounds together")
        if limits[0] is not None and limits[0] > limits[1]:
            raise ValueError("Reversed market range")
        if self.rebates.next_year_effective_date.year != self.rebates.program_year+1:
            raise ValueError("Rebate date conflicts with program year")
        return self

class Evidence(Strict):
    # One entry per installed outdoor assembly, in Module 2 assembly order.
    ahri_cooling_btuh: list[Positive] = Field(default_factory=list)
    installation_date: date | None = None
    eligibility_confirmed: bool = False
    sizing_bonus_confirmed: bool = False
    weatherization_confirmed: bool = False

class Job(Intake):
    rebate_evidence: Evidence = Field(default_factory=Evidence)

class Annual(Strict):
    year_number: int
    existing_cents: int
    proposed_cents: int
    savings_cents: int

    @model_validator(mode="after")
    def closure(self):
        if self.existing_cents-self.proposed_cents != self.savings_cents:
            raise ValueError("Annual savings do not reconcile")
        return self

class Scope(Strict):
    equipment_status: Literal["preliminary","incomplete"]
    customer: str | None
    address: str | None
    option: Literal["dual_fuel","full_electric"]
    outdoor_units: list[str]
    zone_names: list[str]

class Investment(Strict):
    installed_price_cents: int | None
    rebate_applied_cents: int | None
    net_price_cents: int | None
    status: Literal["estimate","awaiting_quote"]

class Incentive(Strict):
    program_year: int
    rebate_type: Literal["partial_home","whole_home"]
    rate_per_ton_cents: int
    eligible_tons: Decimal | None
    base_estimate_cents: int | None
    sizing_bonus_cents: int | None
    weatherization_bonus_cents: int | None
    status: Literal["conditional","confirmed"]
    next_year_rate_per_ton_cents: int
    next_year_effective_date: date

class Financing(Strict):
    program: str
    apr: Decimal
    months: int
    principal_cents: int | None
    upfront_cents: int | None
    regular_payment_cents: int | None
    higher_payment_count: int | None
    repayment_total_cents: int | None

class Savings(Strict):
    annual_projection: Annotated[list[Annual], Field(min_length=10,max_length=10)]
    cumulative_savings_cents: int
    assumptions_note: str

class Proposal(Strict):
    pending_inputs: list[str]
    scope: Scope
    investment: Investment
    incentive: Incentive
    financing: Financing
    savings: Savings

    @model_validator(mode="after")
    def closure(self):
        p,f=self.investment,self.financing
        if [y.year_number for y in self.savings.annual_projection] != list(range(1,11)):
            raise ValueError("Expected ten sequential projection years")
        if p.installed_price_cents is None and any(v is not None for v in
            (p.net_price_cents,p.rebate_applied_cents,f.principal_cents,f.upfront_cents,
             f.regular_payment_cents,f.higher_payment_count,f.repayment_total_cents)):
            raise ValueError("Unpriced project cannot have a price or loan calculation")
        if sum(y.savings_cents for y in self.savings.annual_projection)!=self.savings.cumulative_savings_cents:
            raise ValueError("Projection does not reconcile")
        if p.installed_price_cents is not None:
            if p.installed_price_cents-p.rebate_applied_cents!=p.net_price_cents or f.principal_cents+f.upfront_cents!=p.net_price_cents:
                raise ValueError("Investment does not reconcile")
            if f.regular_payment_cents*f.months+f.higher_payment_count!=f.repayment_total_cents:
                raise ValueError("Loan payments do not reconcile")
        return self

class MonthRow(Strict):
    month: Month
    baseline_fuel_cents: int
    baseline_electric_cents: int
    proposed_fuel_cents: int
    proposed_electric_cents: int
    savings_cents: int

    @model_validator(mode="after")
    def closes(self):
        if self.savings_cents != self.baseline_fuel_cents+self.baseline_electric_cents-self.proposed_fuel_cents-self.proposed_electric_cents:
            raise ValueError("Monthly energy costs do not reconcile")
        return self

class Ledger(Strict):
    equipment_cents: int
    labor_and_materials_cents: int | None
    electrical_cents: int | None
    air_handler_quotes_cents: int | None
    subcontractor_cents: int | None
    addon_cents: int
    direct_subtotal_cents: int | None
    commission_cents: int | None
    overhead_cents: int | None
    warranty_reserve_cents: int | None
    gross_profit_cents: int | None
    net_profit_cents: int | None
    gross_margin: Decimal | None
    net_margin: Decimal | None

class Audit(Strict):
    pricebook_source: str | None
    installation_quotes: list[ZoneCost] | None
    market_benchmarks: Benchmarks
    ahri_cooling_btuh: list[Positive] | None
    ledger: Ledger
    rates_used: Rates
    assumptions_used: Assumptions
    rate_sources: Citations
    rebate_source: str
    pending: list[str]
    confirmation_checklist: Annotated[list[str], Field(min_length=6,max_length=6)]
    year_one_monthly: Annotated[list[MonthRow],Field(min_length=12,max_length=12)]
    annual_delivered_heat_btu: Decimal
    annual_strip_runtime_hours: Decimal
    input_sha256: dict[str,str]


    @model_validator(mode="after")
    def closes(self):
        if [r.month for r in self.year_one_monthly]!=list(range(1,13)):
            raise ValueError("Expected twelve ordered audit months")
        ledger=self.ledger
        if ledger.direct_subtotal_cents is not None:
            costs=(ledger.equipment_cents,ledger.labor_and_materials_cents,ledger.electrical_cents,
                   ledger.subcontractor_cents,ledger.air_handler_quotes_cents,ledger.addon_cents)
            if None in costs or sum(costs)!=ledger.direct_subtotal_cents:
                raise ValueError("Direct cost breakdown does not reconcile")
        if ledger.net_profit_cents is not None:
            if ledger.net_profit_cents!=ledger.gross_profit_cents-ledger.overhead_cents-ledger.commission_cents-ledger.warranty_reserve_cents:
                raise ValueError("Internal net profit does not reconcile")
        return self
