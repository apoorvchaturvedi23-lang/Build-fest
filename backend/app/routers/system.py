from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import AuditLog, Notification, User
from ..security import get_current_user, require_roles
from ..services.cv_service import cv_service

router = APIRouter(tags=["System & Telemetry"])


@router.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "DRAINSENTINEL AI API",
        "cv": cv_service.status_info,
    }


@router.get("/notifications")
def list_notifications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = (
        db.query(Notification)
        .filter((Notification.user_id == None) | (Notification.user_id == current_user.id))  # noqa: E711
        .order_by(Notification.created_at.desc())
        .limit(25)
        .all()
    )
    return [
        {
            "id": n.id,
            "title": n.title,
            "message": n.message,
            "severity": n.severity,
            "is_read": n.is_read,
            "created_at": n.created_at.isoformat(),
        }
        for n in rows
    ]


@router.patch("/notifications/{notif_id}/read")
def mark_notification_read(
    notif_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    n = db.get(Notification, notif_id)
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found.")
    n.is_read = True
    db.commit()
    return {"id": n.id, "is_read": True}


@router.get("/audit-logs")
def list_audit_logs(
    limit: int = 50,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("administrator", "reviewer", "maintenance_supervisor")),
):
    rows = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(min(limit, 200)).all()
    return [
        {
            "id": a.id,
            "actor_email": a.actor_email,
            "action": a.action,
            "entity_type": a.entity_type,
            "entity_id": a.entity_id,
            "details_json": a.details_json,
            "created_at": a.created_at.isoformat(),
        }
        for a in rows
    ]
