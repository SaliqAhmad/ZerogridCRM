"""Generate the public renderer payload and the private financial review."""
import argparse
import csv
import hashlib
import io
import os
from decimal import Decimal as D
from pathlib import Path
from tempfile import NamedTemporaryFile
from collections import Counter

from schemas import ROOT, Audit, Config, Job, Proposal, Report, Result, Scope
from energy import energy
from pricing import incentives, investment, pricing

HERE=Path(__file__).resolve().parent
OPTIONS=ROOT/"Equipment Selection Layer"/"options"
CHECKLIST=[
    "Confirm Manual J loads, proposed zone coverage and final equipment matches.",
    "Confirm installation scope, zone quotes, missing equipment and add-on costs.",
    "Confirm market benchmark, selling price, commission and reserves.",
    "Confirm installation date, AHRI certificates, rebate category, controls and bonuses.",
    "Confirm customer fuel bills, electricity tariff, seasonal enrollment and usage assumptions.",
    "Confirm financing eligibility, approved principal, term and customer contribution.",
]

class InapplicableOption(ValueError):
    pass


def build(manual_path,selection_path,intake_path,config_path):
    blobs=[Path(p).read_bytes() for p in (manual_path,selection_path,intake_path,config_path)]
    report,selection,job,cfg=[cls.model_validate_json(raw) for cls,raw in zip((Report,Result,Job,Config),blobs)]
    if job.model_dump(exclude={"rebate_evidence"})!=selection.intake.model_dump():
        raise ValueError("Job intake disagrees with the selected option")
    ductless_systems={s.system_id for s in report.systems if (s.distribution_type or "").lower()=="ductless"}
    ductless_stories={r.story for r in report.rooms if r.system_id in ductless_systems}
    if (not job.allow_new_ductwork_retrofit and
            any(ductless_stories.intersection(z.stories) for z in job.ducted_zones)):
        raise InapplicableOption("New ductwork retrofit was not requested")
    keys=Counter((r.system_id,r.story,r.room_name) for r in report.rooms)
    used=Counter((r.system_id,r.story,r.room_name) for a in selection.assemblies for z in a.zones for r in z.rooms)
    if used!=keys or not keys:
        raise ValueError("Selection coverage differs from Manual J")
    if (selection.heating_design_f!=report.design_conditions.heating.outdoor_dry_bulb_f or
        selection.cooling_design_f!=report.design_conditions.cooling.outdoor_dry_bulb_f):
        raise ValueError("Selection weather differs from Manual J")
    # Catch a selection from a different revision of the same home, even when
    # weather and room names survived the revision.
    rooms={(r.system_id,r.story,r.room_name):r for r in report.rooms}
    systems={s.system_id:s for s in report.systems}
    for assembly in selection.assemblies:
        for z in assembly.zones:
            identities=[(r.system_id,r.story,r.room_name) for r in z.rooms]
            sid=assembly.source_system_id
            if sid not in systems or not identities or any(k[0]!=sid for k in identities):
                raise ValueError("Selection zone refers to a different source system")
            system=systems[sid]
            use_system=(assembly.distribution=="ducted" and (system.distribution_type or "").lower()=="ducted"
                        and len(identities)==sum(k[0]==sid for k in rooms))
            source=[system.loads] if use_system else [rooms[k].loads for k in identities]
            for field,selected in (("total_heating_btuh",z.heating_btuh),("total_cooling_btuh",z.cooling_btuh)):
                values=[getattr(load,field) for load in source]
                if None in values or abs(sum(values)-selected)>1e-6:
                    raise ValueError(f"Selection load differs from Manual J for {sid}/{z.name}")
    sale,ledger,pending=pricing(selection,job,cfg)
    incentive=incentives(selection,job,cfg)
    price,loan=investment(sale,incentive,cfg.financing)
    savings,rows,heat,runtime=energy(report,selection,job,cfg)
    customer_pending=[]
    if sale is None:
        customer_pending.append("Installed project quote and market pricing pending")
    if incentive.eligible_tons is None:
        customer_pending.append("AHRI-certified cooling capacities pending")
    if incentive.status=="conditional":
        customer_pending.append("Rebate eligibility pending")
    public=Proposal(pending_inputs=customer_pending,scope=Scope(equipment_status=selection.status,customer=report.metadata.customer_name,address=report.metadata.property_address,
        option=job.option_type,outdoor_units=[a.outdoor_id for a in selection.assemblies],
        zone_names=[z.name for a in selection.assemblies for z in a.zones]),
        investment=price,incentive=incentive,financing=loan,savings=savings)
    if incentive.status=="conditional":
        pending.append("Obtain rebate eligibility evidence and exact AHRI certified cooling capacity")
    private=Audit(rates_used=cfg.energy_rates,assumptions_used=cfg.model_assumptions,pricebook_source=cfg.pricebook_source,installation_quotes=cfg.job_costs.per_zone_overrides or None,
        market_benchmarks=cfg.market_benchmarks,ahri_cooling_btuh=job.rebate_evidence.ahri_cooling_btuh or None,ledger=ledger,rate_sources=cfg.energy_rates.rate_citations,rebate_source=cfg.rebates.source_note,
        pending=pending+selection.engineering_warnings+selection.rebate_warnings,confirmation_checklist=CHECKLIST,
        year_one_monthly=rows,annual_delivered_heat_btu=heat,annual_strip_runtime_hours=runtime,
        input_sha256={name:hashlib.sha256(blob).hexdigest() for name,blob in
                      zip(("manual_j","selection_result","intake","pricebook_and_rates"),blobs)})
    annual=savings.annual_projection[0]
    if (sum(r.baseline_electric_cents+r.baseline_fuel_cents for r in rows)!=annual.existing_cents or
        sum(r.proposed_electric_cents+r.proposed_fuel_cents for r in rows)!=annual.proposed_cents or
        sum(r.savings_cents for r in rows)!=annual.savings_cents):
        raise ArithmeticError("Year-one monthly audit differs from public savings")
    return public,private

def write(path,text):
    path.parent.mkdir(parents=True,exist_ok=True)
    temp=None
    try:
        with NamedTemporaryFile(mode="w",encoding="utf-8",newline="",dir=path.parent,delete=False) as f:
            temp=Path(f.name)
            f.write(text)
        os.replace(temp,path)
    finally:
        if temp:
            temp.unlink(missing_ok=True)

def csv_text(results):
    # One row per option. Flatten the typed public projection only.
    def flatten(value,key,row):
        if isinstance(value,dict):
            for name,child in value.items():
                flatten(child,f"{key}_{name}" if key else name,row)
        elif isinstance(value,list):
            for i,child in enumerate(value,1):
                flatten(child,f"{key}_{i}",row)
        elif key.endswith("_cents"):
            row[key[:-6]+"_usd"]="" if value is None else f"{D(value)/100:.2f}"
        else:
            if isinstance(value,str) and value.lstrip().startswith(("=","+","-","@","\t","\r")):
                value="'"+value
            row[key]=value
    rows=[]
    for name,public in results:
        row={"option_id":name}
        flatten(public.model_dump(mode="json"),"",row)
        rows.append(row)
    buf=io.StringIO(newline="")
    writer=csv.DictWriter(buf,fieldnames=list(dict.fromkeys(k for row in rows for k in row)))
    writer.writeheader()
    writer.writerows(rows)
    return buf.getvalue()

def main():
    cli=argparse.ArgumentParser()
    cli.add_argument("--manual-j",type=Path,default=ROOT/"extraction/output.json")
    cli.add_argument("--selection",type=Path)
    cli.add_argument("--intake",type=Path)
    cli.add_argument("--config",type=Path)
    cli.add_argument("--out-dir",type=Path,default=HERE/"results")
    cli.add_argument("--csv",type=Path,default=ROOT/"proposal_comparison.csv")
    args=cli.parse_args()
    singles=(args.selection,args.intake,args.config)
    if any(singles) and not all(singles):
        cli.error("Supply --selection, --intake and --config together")
    if all(singles):
        jobs=[("selected_option",*singles,args.out_dir)]
    else:
        jobs=[(p.name,p/"selection_result.json",p/"intake.json",HERE/"configs"/p.name/"pricebook_and_rates.json",
               args.out_dir/p.name) for p in sorted(OPTIONS.iterdir()) if (p/"selection_result.json").is_file()]
    if not jobs:
        cli.error("No saved options found")
    inputs={Path(path).resolve() for _,s,i,c,_ in jobs for path in [args.manual_j,s,i,c]}
    outputs=[p.resolve() for *_,folder in jobs for p in (folder/"proposal_payload.json",folder/"internal_review.json")]
    outputs.append(args.csv.resolve())
    if inputs.intersection(outputs) or len(set(outputs))!=len(outputs):
        cli.error("Inputs, public outputs and audit outputs require distinct paths")
    results=[]
    skipped=[]
    for name,s,i,c,folder in jobs:
        try:
            pub,audit=build(args.manual_j,s,i,c)
        except InapplicableOption as exc:
            if all(singles):
                cli.error(str(exc))
            skipped.append(folder)
            print(f"Skipped {name}: {exc}")
            continue
        results.append((name,folder,pub,audit))
    for _,folder,pub,audit in results:
        write(folder/"proposal_payload.json",pub.model_dump_json(indent=2)+"\n")
        write(folder/"internal_review.json",audit.model_dump_json(indent=2)+"\n")
    write(args.csv,csv_text([(name,pub) for name,_,pub,_ in results]))
    for folder in skipped:
        for generated in ("proposal_payload.json","internal_review.json"):
            (folder/generated).unlink(missing_ok=True)
    print(f"Saved {len(results)} option(s) and {args.csv.resolve()}")

if __name__=="__main__":
    main()

