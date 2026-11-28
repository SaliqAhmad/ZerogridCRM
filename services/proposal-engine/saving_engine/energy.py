from decimal import Decimal as D, ROUND_FLOOR, ROUND_HALF_UP
from schemas import Annual, MonthRow, Savings

BTU_KWH = D("3412.142")
HOURS = [744,672,744,720,744,720,744,744,720,744,720,744]

def dec(value):
    return D(str(value))

def cents(dollars):
    return int((dollars*100).to_integral_value(rounding=ROUND_HALF_UP))

def allocate(amounts):
    """Round dollar leaves to cents while conserving the rounded exact total."""
    raw=[v*100 for v in amounts]
    floors=[int(v.to_integral_value(rounding=ROUND_FLOOR)) for v in raw]
    remaining=cents(sum(amounts,D(0)))-sum(floors)
    order=sorted(range(len(raw)), key=lambda i: (-(raw[i]-floors[i]),i))
    for i in order[:remaining]:
        floors[i]+=1
    return floors

def energy(report, selection, job, config):
    a,r=config.model_assumptions,config.energy_rates
    loads=report.whole_home.loads
    outdoor=report.design_conditions.heating.outdoor_dry_bulb_f
    if outdoor is None or loads.total_heating_btuh is None or loads.total_cooling_btuh is None:
        raise ValueError("Annual energy requires the whole-home loads and winter design temperature")
    delta=a.indoor_balance_temp_f-dec(outdoor)
    if delta<=0 or min(loads.total_heating_btuh,loads.total_cooling_btuh)<0:
        raise ValueError("Invalid heating temperature difference or negative load")
    heat=dec(loads.total_heating_btuh)*24*a.annual_hdd*a.heating_load_correction_factor/delta
    cool=dec(loads.total_cooling_btuh)*a.cooling_full_load_hours
    fuel=job.existing_fuel
    fuel_price={"oil":r.oil_price_per_gal,"propane":r.propane_price_per_gal,"gas":r.gas_price_per_therm,"electric":0}[fuel]
    fuel_unit={"oil":D(138500),"propane":D(91500),"gas":D(100000),"electric":BTU_KWH}[fuel]
    system_heat=[sum(dec(z.heating_btuh) for z in assembly.zones) for assembly in selection.assemblies]
    total=sum(system_heat,D(0))
    if total<=0:
        raise ValueError("No selected zone heating loads to model")
    fractions=[h/total for h in system_heat]
    # Each branch consumes the share of building heat associated with its served zones.
    strip_fraction=sum((f for f,s in zip(fractions,selection.assemblies) if s.backup_mode=="electric_strip"),D(0))
    retained=sum((f for f,s in zip(fractions,selection.assemblies) if s.backup_mode=="keep_existing_furnace"),D(0))
    new_gas=sum((f for f,s in zip(fractions,selection.assemblies) if s.backup_mode=="new_gas_furnace"),D(0))
    # Use the specified annual HP shares. Allocate dual-fuel backup among the
    # selected backup modes in proportion to their served heating loads.
    if job.option_type=="dual_fuel":
        backups=retained+new_gas+strip_fraction
        if not backups:
            raise ValueError("Dual-fuel option has no modeled backup equipment")
        fossil_share=(1-a.dual_fuel_hp_share)*(retained+new_gas)/backups
        strip_share=(1-a.dual_fuel_hp_share)*strip_fraction/backups
        cop=a.dual_fuel_hp_cop
    else:
        fossil_share=D(0)
        strip_share=a.full_electric_strip_share
        cop=a.full_electric_hp_cop
    heat_shape = (1100,950,820,500,230,50,5,10,100,380,640,980)
    cool_shape = (0,0,0,0,30,150,290,240,90,10,0,0)
    heat_weights = [D(v)/sum(heat_shape) for v in heat_shape]
    backup_weight=sum(w for m,w in enumerate(heat_weights,1) if m in a.backup_months)
    if strip_share+fossil_share > backup_weight or (strip_share and not a.full_electric_strip_kw):
        raise ValueError("Configured backup capacity or backup months cannot supply modeled share")
    matrix=[]
    strip_hours=D(0)
    for month,w in enumerate(heat_weights,1):
        backup=w/backup_weight if month in a.backup_months and backup_weight else D(0)
        strip=heat*strip_share*backup/BTU_KWH
        runtime=strip/a.full_electric_strip_kw if strip else D(0)
        if runtime>HOURS[month-1]:
            raise ValueError("Required strip hours exceed available hours in month")
        strip_hours+=runtime
        fossil=heat*fossil_share*backup
        hp=(heat*w-strip*BTU_KWH-fossil)/(BTU_KWH*cop)
        cold=cool*cool_shape[month-1]/sum(cool_shape)
        old_units=heat*w/(fuel_unit*a.existing_heating_efficiency)
        standard=r.electric_standard_rate_kwh
        tariff=r.electric_seasonal_rate_kwh if not a.apply_monthly_rate_blend or month in r.seasonal_rate_months else standard
        base_fuel=old_units*fuel_price
        base_el=(cold/(a.old_ac_seer2*1000)+(old_units if fuel=="electric" else 0))*standard
        prop_fuel=D(0)
        if retained+new_gas:
            prop_fuel=fossil/a.existing_heating_efficiency*(retained*fuel_price/fuel_unit+
                      new_gas*r.gas_price_per_therm/100000)/(retained+new_gas)
        prop_el=(hp+strip)*tariff+cold/(a.new_system_seer2*1000)*standard
        matrix.append([base_fuel,base_el,prop_fuel,prop_el])
    annual,monthly=[],[]
    for year in range(10):
        escalators=[(1+r.fossil_fuel_annual_escalation)**year,(1+r.electric_annual_escalation)**year]*2
        sides=[]
        for start in (0,2):
            # Each side has one annual rounding target across all 24 month/component leaves.
            sides.append(allocate([row[k]*escalators[k] for row in matrix for k in (start,start+1)]))
        base,proposed=sides
        annual.append(Annual(year_number=year+1,existing_cents=sum(base),proposed_cents=sum(proposed),
                             savings_cents=sum(base)-sum(proposed)))
        if year==0:
            for i in range(12):
                b,e=base[2*i:2*i+2]; p,q=proposed[2*i:2*i+2]
                monthly.append(MonthRow(month=i+1,baseline_fuel_cents=b,baseline_electric_cents=e,
                    proposed_fuel_cents=p,proposed_electric_cents=q,savings_cents=b+e-p-q))
    rate_note = ("Heating uses the seasonal electric rate in the configured months (" +
                 ", ".join(str(m) for m in r.seasonal_rate_months) + ") and the standard rate otherwise."
                 if a.apply_monthly_rate_blend else "Historical parity uses the flat seasonal electric rate for heating.")
    return Savings(annual_projection=annual,cumulative_savings_cents=sum(v.savings_cents for v in annual),
        assumptions_note="Illustrative HVAC energy costs using the supplied degree days, efficiencies and rates. Monthly heating and cooling use Taunton-area HDD/CDD weights. "+rate_note+" Cooling uses the standard rate. Full-electric scenarios include the configured resistance-backup share. Excludes fixed charges and non-HVAC use."),monthly,heat,strip_hours

