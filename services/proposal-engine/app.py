"""Authenticated HTTP adapter for internal engineering drafts."""
import base64
import hashlib
import hmac
import logging
import os
import sys
from functools import cache
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated, Callable, Literal

from fastapi import FastAPI, HTTPException, Request
from pdfminer.pdfdocument import PDFPasswordIncorrect
from pdfminer.pdfparser import PDFSyntaxError
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from starlette.concurrency import run_in_threadpool

ROOT = Path(__file__).resolve().parent
sys.path[:0] = [str(ROOT / name) for name in ("Equipment Selection Layer", "extraction", "saving_engine")]
from contracts import Intake, Result
from extractor import extract
from inventory import Inventory
from saving_engine.pricing import ABODE_POSITION, TARGET_GROSS_MARGIN

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
MAX_PDF = 4 * 1024 * 1024
MAX_BODY = ((MAX_PDF + 2) // 3) * 4 + 32_768
CATALOG = (ROOT / "Equipment Selection Layer" / "equipment_catalog.json").read_bytes()
CATALOG_REVISION = hashlib.sha256(CATALOG).hexdigest()
logger = logging.getLogger(__name__)


@cache
def equipment_inventory() -> Inventory:
    # The catalog and its reference tables are bundled with the deployed service.
    return Inventory(CATALOG)


class EngineRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    pdf: str
    action: Literal["inspect", "generate"]
    intake: Intake | None = None
    inspected_sha256: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")] | None = None


def process(payload: EngineRequest, extractor: Callable = extract):
    try:
        pdf = base64.b64decode(payload.pdf, validate=True)
    except ValueError as error:
        raise HTTPException(422, "Upload a valid Manual J PDF.") from error
    if not pdf.startswith(b"%PDF-") or len(pdf) > MAX_PDF:
        raise HTTPException(422, "Upload a Manual J PDF up to 4 MB.")
    revision = hashlib.sha256(pdf).hexdigest()
    if payload.action == "generate" and revision != payload.inspected_sha256:
        raise HTTPException(422, "Review this Manual J report before generating.")

    with TemporaryDirectory() as folder:
        path = Path(folder) / "manual-j.pdf"
        path.write_bytes(pdf)
        try:
            report = extractor(path)
        except (ValueError, PDFPasswordIncorrect, PDFSyntaxError) as error:
            raise HTTPException(422, "Could not read this report. Use the original, unlocked Conduit Tech Manual J PDF.") from error

    distribution = {system.system_id: system.distribution_type for system in report.systems}
    summary = {
        "reportSha256": revision,
        "address": report.metadata.property_address,
        "heatingBtuh": report.whole_home.loads.total_heating_btuh,
        "coolingBtuh": report.whole_home.loads.total_cooling_btuh,
        "roomCount": len(report.rooms),
        "warnings": report.validation.warnings,
        "ductedStories": sorted({room.story for room in report.rooms
                                 if (distribution.get(room.system_id) or "").lower() == "ducted"}),
    }
    if payload.action == "inspect":
        return summary
    if payload.intake is None:
        raise HTTPException(422, "Complete the job intake before generating.")
    if not report.rooms or len(report.rooms) > 80:
        raise HTTPException(422, "This report needs manual engineering review. The draft supports 1–80 rooms.")
    if any(not (kind or "").lower() in {"ducted", "ductless"} for kind in distribution.values()):
        raise HTTPException(422, "Confirm system distribution in the Manual J report before sizing.")
    if set(summary["ductedStories"]) != {story for zone in payload.intake.ducted_zones for story in zone.stories}:
        raise HTTPException(422, "Include every ducted story from the Manual J report in the job intake.")
    inventory = equipment_inventory()
    try:
        from selection import select

        selection = select(report, inventory, payload.intake)
        Result.model_validate_json(selection.model_dump_json(), context={"inventory": inventory})
    except ValueError as error:
        raise HTTPException(422, "Equipment selection could not validate this scope. Review the fuel, zone layout, and equipment preferences.") from error
    except RuntimeError as error:
        raise HTTPException(422, "Equipment selection could not finish. Review the job scope and try again.") from error

    return {
        "report": summary,
        "catalogRevision": CATALOG_REVISION,
        "option": payload.intake.option_type,
        "status": selection.status,
        "equipment": [{"model": line.model, "role": line.role, "quantity": line.quantity}
                      for line in selection.bill_of_materials],
        "assemblies": [{"outdoorModel": inventory.by_id[assembly.outdoor_id].model,
                        "distribution": assembly.distribution,
                        "zones": [{"name": zone.name, "heatingBtuh": zone.heating_btuh,
                                   "coolingBtuh": zone.cooling_btuh,
                                   "rooms": [{"name": room.room_name, "story": room.story} for room in zone.rooms]}
                                  for zone in assembly.zones]}
                       for assembly in selection.assemblies],
        "review": [*selection.engineering_warnings, *selection.rebate_warnings,
                   *(f"{item.scope}: {item.requirement}" for item in selection.missing_catalog_items)],
        "pricing": {"status": "pending", "targetGrossMargin": str(TARGET_GROSS_MARGIN),
                    "abodePosition": str(ABODE_POSITION), "ceiling": "abode_high"},
    }


@app.post("/draft")
async def draft(request: Request):
    token = os.environ.get("PROPOSAL_ENGINE_SECRET")
    if not token:
        raise HTTPException(503, "Proposal engine is not configured.")
    actual = request.headers.get("authorization", "").encode()
    if not hmac.compare_digest(actual, f"Bearer {token}".encode()):
        raise HTTPException(401, "Unauthorized.")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_BODY:
            raise HTTPException(413, "Upload a Manual J PDF up to 4 MB.")
        body.extend(chunk)
    try:
        payload = EngineRequest.model_validate_json(body)
        return await run_in_threadpool(process, payload)
    except ValidationError as error:
        raise HTTPException(422, "Check the Manual J and job intake fields.") from error
    except HTTPException:
        raise
    except Exception as error:
        logger.error("Proposal draft failed (%s).", type(error).__name__)
        raise HTTPException(500, "Could not generate the internal proposal draft.") from error
