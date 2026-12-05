from decimal import Decimal as D, ROUND_CEILING
from collections import Counter

from schemas import Investment, Incentive, Financing, Ledger
from energy import cents, dec, allocate

TARGET_GROSS_MARGIN = D("0.45")
ABODE_POSITION = D("0.35")


def capped_installed_price(direct_cents, abode_low, abode_high):
    floor = (D(direct_cents) / (1 - TARGET_GROSS_MARGIN)).to_integral_value(rounding=ROUND_CEILING)
    market = cents(abode_low + (abode_high - abode_low) * ABODE_POSITION)
    ceiling = cents(abode_high)
    return min(max(int(floor), market), ceiling), floor > ceiling


def pricing(selection, job, cfg):
    costs=cfg.job_costs
    pending=[]
    if cfg.pricebook_source is None:
        pending.append("2026 MA Price Book pending")
    if costs.overhead_cost is None or costs.warranty_reserve_cost is None:
        pending.append("Overhead and warranty reserve inputs pending")
    if cfg.market_benchmarks.abode_low is None:
        pending.append("Abode market range pending")
    labels=[z.name for a in selection.assemblies for z in a.zones]
    # Repeated names on different stories can be priced separately using full room identity.
    qualified=[f"{a.source_system_id}/{z.rooms[0].story}/{z.name}" for a in selection.assemblies for z in a.zones]
    counts=Counter(labels)
    required={short if counts[short]==1 else full for short,full in zip(labels,qualified)}
    overrides={o.zone_name:o for o in costs.per_zone_overrides}
    unknown=overrides.keys()-required
    if unknown:
        raise ValueError(f"Unknown zone pricing overrides: {sorted(unknown)}")
    pending.extend(f"Installation quote required for {name}" for name in sorted(required-overrides.keys()))
    if selection.status=="incomplete":
        pending.extend(f"{m.scope}: {m.requirement}" for m in selection.missing_catalog_items)
        pending.append("Equipment selection is incomplete")
    addons=D(0)
    for addon in job.addons:
        if addon=="heat_pump_water_heater" and any(l.role=="addon" for l in selection.bill_of_materials):
            # Module 2 already includes the product. Override, when supplied, covers installation only.
            if addon not in costs.addon_costs:
                pending.append("Water heater installation quote required")
        elif addon not in costs.addon_costs:
            pending.append(f"Add-on quote required for {addon}")
        addons+=costs.addon_costs.get(addon,D(0))
    parts=[dec(selection.catalog_subtotal)]
    for field in ("labor_and_materials_cost","electrical_cost","air_handler_quote_cost","subcontractor_cost"):
        parts.append(sum((getattr(o,field) or D(0) for o in overrides.values()),D(0)))
    parts.append(addons)
    equipment,labor,electric,handler,sub,addon=allocate(parts)
    direct=sum((equipment,labor,electric,handler,sub,addon))
    overhead=None if costs.overhead_cost is None else cents(costs.overhead_cost)
    reserve=None if costs.warranty_reserve_cost is None else cents(costs.warranty_reserve_cost)
    if required-overrides.keys() or selection.status=="incomplete":
        direct=None
    if required-overrides.keys():
        labor=electric=handler=sub=None
    sale=commission=gross=net=gm=nm=None
    if not pending:
        market=cfg.market_benchmarks
        sale, below_margin = capped_installed_price(direct, market.abode_low, market.abode_high)
        if below_margin:
            pending.append("Abode ceiling prevents the 45% margin target. Review before quoting.")
        commission=cents(D(sale)/100*costs.commission_rate)
        gross=sale-direct
        net=gross-commission-overhead-reserve
        gm=D(gross)/sale if sale else None
        nm=D(net)/sale if sale else None
    return sale,Ledger(equipment_cents=equipment,labor_and_materials_cents=labor,electrical_cents=electric,
        air_handler_quotes_cents=handler,subcontractor_cents=sub,addon_cents=addon,direct_subtotal_cents=direct,
        commission_cents=commission,overhead_cents=overhead,warranty_reserve_cents=reserve,
        gross_profit_cents=gross,net_profit_cents=net,gross_margin=gm,net_margin=nm),pending


def incentives(selection,job,cfg):
    r=cfg.rebates
    e=job.rebate_evidence
    year=e.installation_date.year if e.installation_date else r.program_year
    if year not in (r.program_year,r.next_year_effective_date.year):
        raise ValueError("Installation outside configured rebate years")
    future=bool(e.installation_date and e.installation_date>=r.next_year_effective_date)
    rate=r.next_year_rate_per_ton if future else r.rate_per_ton
    cap=r.next_year_cap if future else r.max_rebate_cap
    tons=None
    if e.ahri_cooling_btuh:
        if len(e.ahri_cooling_btuh)!=len(selection.assemblies):
            raise ValueError("Provide one AHRI cooling capacity per outdoor assembly")
        tons=sum(e.ahri_cooling_btuh)/12000
    base=None if tons is None else cents(min(rate*tons,cap) if cap is not None else rate*tons)
    partial=r.rebate_type=="partial_home"
    if partial!=(job.option_type=="dual_fuel"):
        raise ValueError("Rebate type conflicts with proposed fuel retention")
    confirmed=bool(e.eligibility_confirmed and e.installation_date and base is not None and selection.status!="incomplete")
    # Bonus amounts here are those supported by the configured program year.
    sizing=cents(r.manual_j_sizing_bonus) if confirmed and partial and not future and e.sizing_bonus_confirmed else 0
    weather=cents(r.weatherization_bonus) if confirmed and partial and not future and r.include_weatherization_bonus and e.weatherization_confirmed else 0
    return Incentive(program_year=year,rebate_type=r.rebate_type,rate_per_ton_cents=cents(rate),
        eligible_tons=tons,base_estimate_cents=base,sizing_bonus_cents=sizing if confirmed else None,weatherization_bonus_cents=weather if confirmed else None,
        status="confirmed" if confirmed else "conditional",next_year_rate_per_ton_cents=cents(r.next_year_rate_per_ton),
        next_year_effective_date=r.next_year_effective_date)


def investment(sale,incentive,plan):
    eligible=(incentive.base_estimate_cents or 0)+(incentive.sizing_bonus_cents or 0)+(incentive.weatherization_bonus_cents or 0)
    applied=min(sale,eligible) if sale is not None and incentive.status=="confirmed" else 0
    net=None if sale is None else sale-applied
    price=Investment(installed_price_cents=sale,rebate_applied_cents=None if sale is None else applied,net_price_cents=net,
                     status="awaiting_quote" if sale is None else "estimate")
    principal=upfront=payment=higher=repayment=None
    if net is not None:
        principal=min(net,cents(plan.max_loan_amount))
        upfront=net-principal
        n=plan.term_months
        m=plan.apr/12
        exact=D(principal)/n if not m else D(principal)*m/(1-(1+m)**(-n))
        allocated=allocate([exact/100]*n)
        repayment=sum(allocated)
        payment,higher=divmod(repayment,n)
    return price,Financing(program=plan.program_name,apr=plan.apr,months=plan.term_months,
        principal_cents=principal,upfront_cents=upfront,regular_payment_cents=payment,
        higher_payment_count=higher,repayment_total_cents=repayment)

