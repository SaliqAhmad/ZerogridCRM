import argparse
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

from contracts import Intake, Report, Result
from inventory import Inventory
from selection import select


def run(manual_j, catalog, intake, output):
    inputs = [Path(p).resolve() for p in (manual_j, catalog, intake)]
    output = Path(output).resolve()
    if output.name.casefold() in {"equipment_catalog.json", "equipment-catalog.json"} or output in inputs or (output.exists() and any(output.samefile(p) for p in inputs)):
        raise ValueError("Output must be distinct from every input")
    report = Report.model_validate_json(inputs[0].read_bytes())
    inventory = Inventory(inputs[1].read_bytes())
    request = Intake.model_validate_json(inputs[2].read_bytes())
    result = select(report, inventory, request)
    payload = result.model_dump_json(indent=2)
    Result.model_validate_json(payload, context={"inventory": inventory})
    output.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=output.parent, delete=False) as file:
            temp = Path(file.name)
            file.write(payload + "\n")
        os.replace(temp, output)
    finally:
        if temp:
            temp.unlink(missing_ok=True)
    return result


def main():
    parser = argparse.ArgumentParser(description="Select and price a catalog-backed HVAC option.")
    parser.add_argument("--manual-j", type=Path, required=True)
    parser.add_argument("--catalog", type=Path, default=Path("equipment_catalog.json"))
    parser.add_argument("--intake", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=Path("selection_result.json"))
    args = parser.parse_args()
    try:
        result = run(args.manual_j, args.catalog, args.intake, args.out)
    except (ValueError, OSError) as exc:
        parser.exit(2, f"Selection failed: {exc}\n")
    print(f"Saved {args.out.resolve()} ({result.status})")


if __name__ == "__main__":
    main()

