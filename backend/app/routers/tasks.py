from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import DrainageLocation, MaintenanceTask, TaskComment, User
from ..schemas import TaskCommentCreate, TaskCommentOut, TaskCreate, TaskOut, TaskUpdate
from ..security import get_current_user, require_roles, sanitize_text
from ..services.audit_service import create_notification, log_audit
from ..services.routing_service import optimize_task_route

router = APIRouter(prefix="/tasks", tags=["Maintenance Hub"])


def _is_overdue(t: MaintenanceTask) -> bool:
    if not t.due_date or t.status in ("Completed", "Verification Pending", "Verified"):
        return False
    due = t.due_date
    if due.tzinfo is None:
        due = due.replace(tzinfo=timezone.utc)
    return due < datetime.now(timezone.utc)


def _serialize_task(db: Session, t: MaintenanceTask) -> TaskOut:
    loc = t.location or db.get(DrainageLocation, t.location_id)
    assignee = t.assigned_to or (db.get(User, t.assigned_to_id) if t.assigned_to_id else None)
    comments = [
        TaskCommentOut(
            id=c.id,
            task_id=c.task_id,
            author_id=c.author_id,
            author_name=c.author.full_name if c.author else "User",
            comment=c.comment,
            created_at=c.created_at,
        )
        for c in sorted(t.comments, key=lambda x: x.created_at)
    ]
    return TaskOut(
        id=t.id,
        location_id=t.location_id,
        location_code=loc.code if loc else "N/A",
        location_name=loc.name if loc else "Unknown",
        district=loc.district if loc else "Unknown",
        latitude=loc.latitude if loc else 0.0,
        longitude=loc.longitude if loc else 0.0,
        inspection_id=t.inspection_id,
        created_by_id=t.created_by_id,
        assigned_to_id=t.assigned_to_id,
        assigned_to_name=assignee.full_name if assignee else None,
        title=t.title,
        description=t.description,
        status=t.status,
        priority=t.priority,
        due_date=t.due_date,
        is_overdue=_is_overdue(t),
        maintenance_notes=t.maintenance_notes,
        route_order=t.route_order,
        is_synthetic=t.is_synthetic,
        created_at=t.created_at,
        updated_at=t.updated_at,
        resolved_at=t.resolved_at,
        comments=comments,
    )


@router.get("", response_model=List[TaskOut])
def list_tasks(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    priority: Optional[str] = None,
    overdue_only: bool = False,
    search: Optional[str] = None,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = (
        db.query(MaintenanceTask)
        .join(DrainageLocation)
        .filter(DrainageLocation.organisation_id == current_user.organisation_id)
    )
    if status_filter:
        q = q.filter(MaintenanceTask.status == status_filter)
    if priority:
        q = q.filter(MaintenanceTask.priority == priority)
    if search:
        term = f"%{search.strip()}%"
        q = q.filter(
            (MaintenanceTask.title.ilike(term))
            | (DrainageLocation.name.ilike(term))
            | (DrainageLocation.code.ilike(term))
        )
    rows = q.order_by(MaintenanceTask.created_at.desc()).all()
    out = [_serialize_task(db, t) for t in rows]
    if overdue_only:
        out = [t for t in out if t.is_overdue]
    return out[skip : skip + limit]


@router.post("", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles("administrator", "municipal_operator", "maintenance_supervisor", "field_inspector")
    ),
):
    loc = db.get(DrainageLocation, payload.location_id)
    if not loc or loc.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Location not found.")

    initial_status = "Assigned" if payload.assigned_to_id else "Open"
    task = MaintenanceTask(
        location_id=loc.id,
        inspection_id=payload.inspection_id,
        created_by_id=current_user.id,
        assigned_to_id=payload.assigned_to_id,
        title=sanitize_text(payload.title, 200),
        description=sanitize_text(payload.description, 2000),
        status=initial_status,
        priority=payload.priority,
        due_date=payload.due_date,
        is_synthetic=False,
    )
    db.add(task)
    db.flush()

    db.add(TaskComment(
        task_id=task.id,
        author_id=current_user.id,
        comment=f"Task created ({payload.priority} priority).",
    ))
    if payload.assigned_to_id:
        create_notification(
            db,
            title=f"New Maintenance Assignment: {loc.code}",
            message=f"You have been assigned '{task.title}'.",
            severity="info",
            user_id=payload.assigned_to_id,
        )
    log_audit(db, current_user, "task_created", "maintenance_task", task.id, {"priority": task.priority})
    db.commit()
    db.refresh(task)
    return _serialize_task(db, task)


@router.post("/optimize-route")
def optimize_route(
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles("administrator", "municipal_operator", "maintenance_supervisor", "field_inspector")
    ),
):
    active_tasks = (
        db.query(MaintenanceTask)
        .join(DrainageLocation)
        .filter(
            DrainageLocation.organisation_id == current_user.organisation_id,
            MaintenanceTask.status.in_(["Open", "Assigned", "In Progress", "Reopened"]),
        )
        .all()
    )
    result = optimize_task_route(active_tasks)
    for stop in result["ordered_stops"]:
        t = db.get(MaintenanceTask, stop["task_id"])
        if t:
            t.route_order = stop["order"]
    log_audit(db, current_user, "route_optimized", "maintenance_task", "batch", {"stops": len(result["ordered_stops"]), "total_km": result["total_distance_km"]})
    db.commit()
    return result


@router.get("/{task_id}", response_model=TaskOut)
def get_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = db.get(MaintenanceTask, task_id)
    if not task or task.location.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Maintenance task not found.")
    return _serialize_task(db, task)


@router.patch("/{task_id}", response_model=TaskOut)
def update_task(
    task_id: int,
    payload: TaskUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles("administrator", "municipal_operator", "maintenance_supervisor", "field_inspector", "reviewer")
    ),
):
    task = db.get(MaintenanceTask, task_id)
    if not task or task.location.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Maintenance task not found.")

    changes = []
    if payload.assigned_to_id is not None and payload.assigned_to_id != task.assigned_to_id:
        assignee = db.get(User, payload.assigned_to_id)
        if not assignee:
            raise HTTPException(status_code=404, detail="Assigned user not found.")
        task.assigned_to_id = payload.assigned_to_id
        if task.status == "Open" and payload.status is None:
            task.status = "Assigned"
        changes.append(f"Assigned to {assignee.full_name}")

    if payload.status is not None and payload.status != task.status:
        old_status = task.status
        task.status = payload.status
        if payload.status in ("Completed", "Verification Pending", "Verified"):
            task.resolved_at = task.resolved_at or datetime.now(timezone.utc)
        elif payload.status in ("Open", "Assigned", "In Progress", "Reopened"):
            task.resolved_at = None
        changes.append(f"Status changed {old_status} -> {payload.status}")

    if payload.priority is not None and payload.priority != task.priority:
        changes.append(f"Priority {task.priority} -> {payload.priority}")
        task.priority = payload.priority

    if payload.due_date is not None:
        task.due_date = payload.due_date
    if payload.maintenance_notes is not None:
        task.maintenance_notes = sanitize_text(payload.maintenance_notes, 2000)

    if changes:
        db.add(TaskComment(
            task_id=task.id,
            author_id=current_user.id,
            comment="; ".join(changes),
        ))

    log_audit(db, current_user, "task_updated", "maintenance_task", task.id, {"changes": changes, "status": task.status})
    db.commit()
    db.refresh(task)
    return _serialize_task(db, task)


@router.post("/{task_id}/comments", response_model=TaskCommentOut, status_code=status.HTTP_201_CREATED)
def add_task_comment(
    task_id: int,
    payload: TaskCommentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = db.get(MaintenanceTask, task_id)
    if not task or task.location.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Maintenance task not found.")

    c = TaskComment(
        task_id=task.id,
        author_id=current_user.id,
        comment=sanitize_text(payload.comment, 1500),
    )
    db.add(c)
    db.commit()
    db.refresh(c)
    return TaskCommentOut(
        id=c.id,
        task_id=c.task_id,
        author_id=c.author_id,
        author_name=current_user.full_name,
        comment=c.comment,
        created_at=c.created_at,
    )
