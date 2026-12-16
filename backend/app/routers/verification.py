import os
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import (
    DrainageLocation,
    Inspection,
    MaintenanceTask,
    TaskComment,
    User,
    VerificationRecord,
)
from ..schemas import VerificationDecisionRequest, VerificationOut
from ..security import get_current_user, require_roles, sanitize_text, validate_and_save_image
from ..services.audit_service import create_notification, log_audit
from ..services.cv_service import compute_visual_diff

router = APIRouter(prefix="/verification", tags=["Verification Centre"])
settings = get_settings()


def _resolve_disk_path(file_url: Optional[str]) -> Optional[str]:
    if not file_url:
        return None
    rel = file_url.lstrip("/")
    if rel.startswith("uploads/"):
        rel = rel[len("uploads/"):]
    candidate = str(settings.upload_path / rel)
    return candidate if os.path.exists(candidate) else None


def _serialize_verification(db: Session, v: VerificationRecord) -> VerificationOut:
    task = v.task or db.get(MaintenanceTask, v.task_id)
    loc = task.location if task else None
    submitter = v.submitted_by or db.get(User, v.submitted_by_id)
    reviewer = v.reviewer or (db.get(User, v.reviewer_id) if v.reviewer_id else None)
    return VerificationOut(
        id=v.id,
        task_id=v.task_id,
        task_title=task.title if task else "Unknown Task",
        location_id=loc.id if loc else 0,
        location_name=loc.name if loc else "Unknown",
        location_code=loc.code if loc else "N/A",
        submitted_by_id=v.submitted_by_id,
        submitted_by_name=submitter.full_name if submitter else "Unknown",
        before_image_path=v.before_image_path,
        after_image_path=v.after_image_path,
        visual_diff_score=v.visual_diff_score,
        visual_diff_summary=v.visual_diff_summary,
        status=v.status,
        reviewer_id=v.reviewer_id,
        reviewer_name=reviewer.full_name if reviewer else None,
        reviewer_comments=v.reviewer_comments,
        submitted_at=v.submitted_at,
        reviewed_at=v.reviewed_at,
    )


@router.get("", response_model=List[VerificationOut])
def list_verifications(
    status_filter: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = (
        db.query(VerificationRecord)
        .join(MaintenanceTask)
        .join(DrainageLocation)
        .filter(DrainageLocation.organisation_id == current_user.organisation_id)
    )
    if status_filter:
        q = q.filter(VerificationRecord.status == status_filter)
    rows = q.order_by(VerificationRecord.submitted_at.desc()).all()
    return [_serialize_verification(db, v) for v in rows]


@router.post("", response_model=VerificationOut, status_code=status.HTTP_201_CREATED)
async def submit_verification(
    task_id: int = Form(...),
    notes: str = Form(""),
    after_image: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles("administrator", "municipal_operator", "field_inspector", "maintenance_supervisor")
    ),
):
    task = db.get(MaintenanceTask, task_id)
    if not task or task.location.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Maintenance task not found.")

    saved = await validate_and_save_image(after_image, subdir="verifications")

    # Find linked before-image from task's inspection or latest inspection at location
    before_url: Optional[str] = None
    if task.inspection_id:
        insp = db.get(Inspection, task.inspection_id)
        if insp and insp.images:
            before_url = insp.images[0].file_path
    if not before_url:
        latest_insp = (
            db.query(Inspection)
            .filter(Inspection.location_id == task.location_id)
            .order_by(Inspection.inspected_at.desc())
            .first()
        )
        if latest_insp and latest_insp.images:
            before_url = latest_insp.images[0].file_path

    before_disk = _resolve_disk_path(before_url)
    diff_score, diff_summary = compute_visual_diff(before_disk, saved["disk_path"])

    ver = VerificationRecord(
        task_id=task.id,
        submitted_by_id=current_user.id,
        before_image_path=before_url,
        after_image_path=saved["file_path"],
        visual_diff_score=diff_score,
        visual_diff_summary=diff_summary,
        status="Pending",
        reviewer_comments=sanitize_text(notes, 1000) if notes else "",
    )
    db.add(ver)

    task.status = "Verification Pending"
    task.resolved_at = task.resolved_at or datetime.now(timezone.utc)
    db.add(TaskComment(
        task_id=task.id,
        author_id=current_user.id,
        comment="Submitted after-maintenance photo for verification review.",
    ))
    create_notification(
        db,
        title=f"Verification Submitted: {task.location.code}",
        message=f"Task '{task.title}' has an after-maintenance photo ready for reviewer sign-off.",
        severity="info",
    )
    log_audit(db, current_user, "verification_submitted", "verification_record", task.id, {"diff_score": diff_score})
    db.commit()
    db.refresh(ver)
    return _serialize_verification(db, ver)


@router.patch("/{verification_id}", response_model=VerificationOut)
def review_verification(
    verification_id: int,
    payload: VerificationDecisionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles("administrator", "reviewer", "maintenance_supervisor")
    ),
):
    ver = db.get(VerificationRecord, verification_id)
    if not ver or ver.task.location.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Verification record not found.")

    ver.status = payload.status
    ver.reviewer_id = current_user.id
    ver.reviewer_comments = sanitize_text(payload.reviewer_comments, 1500)
    ver.reviewed_at = datetime.now(timezone.utc)

    task = ver.task
    if payload.status == "Approved":
        task.status = "Verified"
        task.resolved_at = task.resolved_at or datetime.now(timezone.utc)
        note = f"Verification Approved by {current_user.full_name} (visible surface clearance confirmed; underground hydraulics require sensor/flow check)."
    else:
        task.status = "Reopened"
        task.resolved_at = None
        note = f"Verification Rejected by {current_user.full_name}: {ver.reviewer_comments or 'Reopened for follow-up maintenance.'}"

    db.add(TaskComment(task_id=task.id, author_id=current_user.id, comment=note))
    log_audit(db, current_user, f"verification_{payload.status.lower()}", "verification_record", ver.id, {"task_id": task.id})
    db.commit()
    db.refresh(ver)
    return _serialize_verification(db, ver)
