import json
import os
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import (
    AIAnalysis,
    DrainageLocation,
    Inspection,
    InspectionImage,
    User,
)
from ..schemas import AIAnalysisOut, InspectionImageOut, InspectionOut, ManualOverrideRequest
from ..security import get_current_user, require_roles, sanitize_text, validate_and_save_image
from ..services.audit_service import create_notification, log_audit
from ..services.cv_service import CLASS_RECOMMENDATIONS, SEVERITY_BASE, cv_service
from ..services.risk_engine import assess_location_risk

router = APIRouter(prefix="/inspections", tags=["AI Inspections"])
settings = get_settings()


def _serialize_inspection(db: Session, insp: Inspection) -> InspectionOut:
    loc = insp.location or db.get(DrainageLocation, insp.location_id)
    inspector = insp.inspector or db.get(User, insp.inspector_id)
    analysis_out = None
    if insp.analysis:
        a = insp.analysis
        try:
            boxes = json.loads(a.bounding_boxes_json or "[]")
        except Exception:
            boxes = []
        analysis_out = AIAnalysisOut(
            id=a.id,
            inspection_id=a.inspection_id,
            predicted_class=a.predicted_class,
            confidence=a.confidence,
            severity_score=a.severity_score,
            explanation=a.explanation,
            bounding_boxes=boxes,
            suggested_action=a.suggested_action,
            inference_mode=a.inference_mode,
            model_version=a.model_version,
            is_uncertain=a.is_uncertain,
            manual_override_class=a.manual_override_class,
            manual_override_notes=a.manual_override_notes,
            reviewed_by_id=a.reviewed_by_id,
            reviewed_at=a.reviewed_at,
            analysed_at=a.analysed_at,
        )

    return InspectionOut(
        id=insp.id,
        location_id=insp.location_id,
        location_name=loc.name if loc else "Unknown",
        location_code=loc.code if loc else "N/A",
        inspector_id=insp.inspector_id,
        inspector_name=inspector.full_name if inspector else "Unknown",
        notes=insp.notes,
        status=insp.status,
        is_synthetic=insp.is_synthetic,
        inspected_at=insp.inspected_at,
        images=[InspectionImageOut.model_validate(im) for im in insp.images],
        analysis=analysis_out,
    )


@router.get("", response_model=List[InspectionOut])
def list_inspections(
    location_id: Optional[int] = None,
    blockage_class: Optional[str] = None,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = (
        db.query(Inspection)
        .join(DrainageLocation)
        .filter(DrainageLocation.organisation_id == current_user.organisation_id)
    )
    if location_id is not None:
        q = q.filter(Inspection.location_id == location_id)
    rows = q.order_by(Inspection.inspected_at.desc()).all()
    out = [_serialize_inspection(db, r) for r in rows]
    if blockage_class:
        out = [
            o for o in out
            if o.analysis and (o.analysis.manual_override_class or o.analysis.predicted_class) == blockage_class
        ]
    return out[skip : skip + limit]


@router.post("", response_model=InspectionOut, status_code=status.HTTP_201_CREATED)
async def create_inspection(
    location_id: int = Form(...),
    notes: str = Form(""),
    run_analysis: bool = Form(True),
    image: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles("administrator", "municipal_operator", "field_inspector", "maintenance_supervisor")
    ),
):
    loc = db.get(DrainageLocation, location_id)
    if not loc or loc.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Selected drainage location not found.")

    saved = await validate_and_save_image(image, subdir="inspections")

    insp = Inspection(
        location_id=loc.id,
        inspector_id=current_user.id,
        notes=sanitize_text(notes, 1500),
        status="Pending Analysis",
        is_synthetic=False,
    )
    db.add(insp)
    db.flush()

    img_rec = InspectionImage(
        inspection_id=insp.id,
        file_path=saved["file_path"],
        original_filename=saved["original_filename"],
        mime_type=saved["mime_type"],
        file_size_bytes=saved["file_size_bytes"],
        width=saved["width"],
        height=saved["height"],
    )
    db.add(img_rec)
    db.flush()

    if run_analysis:
        _execute_analysis(db, insp, saved["disk_path"], loc, current_user)

    log_audit(db, current_user, "inspection_created", "inspection", insp.id, {"location_code": loc.code})
    db.commit()
    db.refresh(insp)
    return _serialize_inspection(db, insp)


@router.get("/cv-status")
def get_cv_status(current_user: User = Depends(get_current_user)):
    return cv_service.status_info


@router.get("/{inspection_id}", response_model=InspectionOut)
def get_inspection(
    inspection_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    insp = db.get(Inspection, inspection_id)
    if not insp or insp.location.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Inspection not found.")
    return _serialize_inspection(db, insp)


@router.post("/{inspection_id}/analyse", response_model=InspectionOut)
def analyse_inspection(
    inspection_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles("administrator", "municipal_operator", "field_inspector", "maintenance_supervisor")
    ),
):
    insp = db.get(Inspection, inspection_id)
    if not insp or insp.location.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Inspection not found.")
    if not insp.images:
        raise HTTPException(status_code=400, detail="Inspection has no uploaded image to analyse.")

    rel = insp.images[0].file_path.lstrip("/")
    disk_path = str(settings.upload_path.parent / rel) if rel.startswith("uploads/") else str(settings.upload_path / rel)
    if not os.path.exists(disk_path):
        # Fallback direct check relative to upload_path
        alt = str(settings.upload_path / rel.replace("uploads/", "", 1))
        if os.path.exists(alt):
            disk_path = alt

    _execute_analysis(db, insp, disk_path, insp.location, current_user)
    log_audit(db, current_user, "inspection_analysed", "inspection", insp.id)
    db.commit()
    db.refresh(insp)
    return _serialize_inspection(db, insp)


@router.post("/{inspection_id}/override", response_model=InspectionOut)
def override_analysis(
    inspection_id: int,
    payload: ManualOverrideRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles("administrator", "municipal_operator", "field_inspector", "maintenance_supervisor", "reviewer")
    ),
):
    insp = db.get(Inspection, inspection_id)
    if not insp or insp.location.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Inspection not found.")
    if not insp.analysis:
        raise HTTPException(status_code=400, detail="Run AI analysis before applying manual correction.")

    a = insp.analysis
    a.manual_override_class = payload.manual_override_class
    a.manual_override_notes = sanitize_text(payload.manual_override_notes, 1000)
    a.severity_score = SEVERITY_BASE.get(payload.manual_override_class, a.severity_score)
    a.suggested_action = CLASS_RECOMMENDATIONS.get(payload.manual_override_class, a.suggested_action)
    a.is_uncertain = False
    a.reviewed_by_id = current_user.id
    a.reviewed_at = datetime.now(timezone.utc)
    insp.status = "Human Reviewed"

    assess_location_risk(db, insp.location)
    log_audit(
        db,
        current_user,
        "inspection_manual_override",
        "inspection",
        insp.id,
        {"override_class": payload.manual_override_class},
    )
    db.commit()
    db.refresh(insp)
    return _serialize_inspection(db, insp)


def _execute_analysis(db: Session, insp: Inspection, disk_path: str, loc: DrainageLocation, actor: User) -> None:
    res = cv_service.analyse_image(disk_path)
    if insp.analysis:
        a = insp.analysis
        a.predicted_class = res["predicted_class"]
        a.confidence = res["confidence"]
        a.severity_score = res["severity_score"]
        a.explanation = res["explanation"]
        a.bounding_boxes_json = json.dumps(res["bounding_boxes"])
        a.suggested_action = res["suggested_action"]
        a.inference_mode = res["inference_mode"]
        a.model_version = res["model_version"]
        a.is_uncertain = res["is_uncertain"]
        a.analysed_at = datetime.now(timezone.utc)
    else:
        a = AIAnalysis(
            inspection_id=insp.id,
            predicted_class=res["predicted_class"],
            confidence=res["confidence"],
            severity_score=res["severity_score"],
            explanation=res["explanation"],
            bounding_boxes_json=json.dumps(res["bounding_boxes"]),
            suggested_action=res["suggested_action"],
            inference_mode=res["inference_mode"],
            model_version=res["model_version"],
            is_uncertain=res["is_uncertain"],
        )
        db.add(a)

    insp.status = "Needs Review" if res["is_uncertain"] else "Analysed"
    db.flush()
    assessment = assess_location_risk(db, loc)
    if assessment.priority_level == "Critical":
        create_notification(
            db,
            title=f"Critical Priority Triggered: {loc.code}",
            message=f"Inspection #{insp.id} raised {loc.name} priority score to {assessment.priority_score}/100.",
            severity="critical",
        )
