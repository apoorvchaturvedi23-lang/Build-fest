import json
from typing import Any, Dict, Optional
from sqlalchemy.orm import Session
from ..models import AuditLog, Notification, User


def log_audit(
    db: Session,
    actor: Optional[User],
    action: str,
    entity_type: str,
    entity_id: Any = "",
    details: Optional[Dict[str, Any]] = None,
) -> None:
    entry = AuditLog(
        actor_id=actor.id if actor else None,
        actor_email=actor.email if actor else "system",
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        details_json=json.dumps(details or {}),
    )
    db.add(entry)


def create_notification(
    db: Session,
    title: str,
    message: str,
    severity: str = "info",
    user_id: Optional[int] = None,
) -> None:
    notif = Notification(
        user_id=user_id,
        title=title,
        message=message,
        severity=severity,
    )
    db.add(notif)
