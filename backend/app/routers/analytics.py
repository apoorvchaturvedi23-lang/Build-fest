import csv
import io
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    DrainageLocation,
    EnvironmentalData,
    Inspection,
    MaintenanceTask,
    RiskAssessment,
    User,
    VerificationRecord,
)
from ..security import get_current_user

router = APIRouter(prefix="/analytics", tags=["Analytics"])


def _filter_locations(db: Session, org_id: int, district: Optional[str], location_id: Optional[int]):
    q = db.query(DrainageLocation).filter(DrainageLocation.organisation_id == org_id)
    if district:
        q = q.filter(DrainageLocation.district == district)
    if location_id is not None:
        q = q.filter(DrainageLocation.id == location_id)
    return q.all()


@router.get("/overview")
def analytics_overview(
    district: Optional[str] = None,
    location_id: Optional[int] = None,
    days: int = Query(default=30, ge=1, le=365),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    locs = _filter_locations(db, current_user.organisation_id, district, location_id)
    loc_ids = [l.id for l in locs]
    since = datetime.now(timezone.utc) - timedelta(days=days)

    if not loc_ids:
        return {
            "total_locations": 0,
            "inspections_completed": 0,
            "open_maintenance_issues": 0,
            "critical_priority_locations": 0,
            "resolved_tasks": 0,
            "verification_pending": 0,
            "avg_resolution_hours": 0.0,
            "completion_rate_pct": 0.0,
            "synthetic_data_present": False,
            "avg_rainfall_exposure": 0.0,
            "recent_activity": [],
            "critical_locations": [],
        }

    inspections = (
        db.query(Inspection)
        .filter(Inspection.location_id.in_(loc_ids), Inspection.inspected_at >= since)
        .order_by(Inspection.inspected_at.desc())
        .all()
    )
    tasks = db.query(MaintenanceTask).filter(MaintenanceTask.location_id.in_(loc_ids)).all()
    verifications = (
        db.query(VerificationRecord)
        .join(MaintenanceTask)
        .filter(MaintenanceTask.location_id.in_(loc_ids))
        .all()
    )

    critical_locs = []
    env_scores = []
    for loc in locs:
        latest_risk = (
            db.query(RiskAssessment)
            .filter(RiskAssessment.location_id == loc.id)
            .order_by(RiskAssessment.assessed_at.desc())
            .first()
        )
        if latest_risk and latest_risk.priority_level == "Critical":
            critical_locs.append({
                "id": loc.id,
                "code": loc.code,
                "name": loc.name,
                "district": loc.district,
                "priority_score": latest_risk.priority_score,
                "reason": latest_risk.reason,
                "is_partial_data": latest_risk.is_partial_data,
            })
        latest_env = (
            db.query(EnvironmentalData)
            .filter(EnvironmentalData.location_id == loc.id)
            .order_by(EnvironmentalData.fetched_at.desc())
            .first()
        )
        if latest_env:
            env_scores.append(latest_env.rainfall_exposure_score)

    open_issues = [t for t in tasks if t.status in ("Open", "Assigned", "In Progress", "Reopened")]
    resolved_tasks = [t for t in tasks if t.status in ("Completed", "Verification Pending", "Verified")]
    ver_pending = [v for v in verifications if v.status == "Pending"]

    res_hours = []
    for t in resolved_tasks:
        if t.resolved_at and t.created_at:
            r_dt = t.resolved_at if t.resolved_at.tzinfo else t.resolved_at.replace(tzinfo=timezone.utc)
            c_dt = t.created_at if t.created_at.tzinfo else t.created_at.replace(tzinfo=timezone.utc)
            diff_h = (r_dt - c_dt).total_seconds() / 3600.0
            if diff_h >= 0:
                res_hours.append(diff_h)

    avg_res_h = round(sum(res_hours) / len(res_hours), 1) if res_hours else 0.0
    completion_rate = round((len(resolved_tasks) / len(tasks)) * 100.0, 1) if tasks else 0.0

    # Unified recent activity feed from inspections, tasks, verifications
    activity = []
    for insp in inspections[:6]:
        cls = (insp.analysis.manual_override_class or insp.analysis.predicted_class) if insp.analysis else "Pending"
        activity.append({
            "type": "inspection",
            "title": f"Inspection at {insp.location.code}",
            "detail": f"Detected: {cls} ({insp.status})",
            "timestamp": insp.inspected_at.isoformat(),
        })
    for t in sorted(tasks, key=lambda x: x.updated_at, reverse=True)[:6]:
        activity.append({
            "type": "task",
            "title": t.title,
            "detail": f"Status: {t.status} · Priority: {t.priority}",
            "timestamp": t.updated_at.isoformat(),
        })
    for v in sorted(verifications, key=lambda x: x.submitted_at, reverse=True)[:4]:
        activity.append({
            "type": "verification",
            "title": f"Verification #{v.id} ({v.status})",
            "detail": f"Task: {v.task.title}",
            "timestamp": (v.reviewed_at or v.submitted_at).isoformat(),
        })
    activity.sort(key=lambda x: x["timestamp"], reverse=True)

    return {
        "total_locations": len(locs),
        "inspections_completed": len(inspections),
        "open_maintenance_issues": len(open_issues),
        "critical_priority_locations": len(critical_locs),
        "resolved_tasks": len(resolved_tasks),
        "verification_pending": len(ver_pending),
        "avg_resolution_hours": avg_res_h,
        "completion_rate_pct": completion_rate,
        "synthetic_data_present": any(l.is_synthetic for l in locs),
        "avg_rainfall_exposure": round(sum(env_scores) / len(env_scores), 1) if env_scores else 0.0,
        "recent_activity": activity[:10],
        "critical_locations": sorted(critical_locs, key=lambda x: x["priority_score"], reverse=True),
    }


@router.get("/trends")
def analytics_trends(
    days: int = Query(default=14, ge=3, le=90),
    district: Optional[str] = None,
    location_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    locs = _filter_locations(db, current_user.organisation_id, district, location_id)
    loc_ids = [l.id for l in locs]
    today = datetime.now(timezone.utc).date()
    start_date = today - timedelta(days=days - 1)

    buckets = {
        (start_date + timedelta(days=i)).isoformat(): {"date": (start_date + timedelta(days=i)).isoformat(), "inspections": 0, "tasks_created": 0, "tasks_resolved": 0}
        for i in range(days)
    }
    if loc_ids:
        for insp in db.query(Inspection).filter(Inspection.location_id.in_(loc_ids)).all():
            d = insp.inspected_at.date().isoformat()
            if d in buckets:
                buckets[d]["inspections"] += 1
        for t in db.query(MaintenanceTask).filter(MaintenanceTask.location_id.in_(loc_ids)).all():
            dc = t.created_at.date().isoformat()
            if dc in buckets:
                buckets[dc]["tasks_created"] += 1
            if t.resolved_at:
                dr = t.resolved_at.date().isoformat()
                if dr in buckets:
                    buckets[dr]["tasks_resolved"] += 1

    return {"days": days, "series": list(buckets.values())}


@router.get("/distribution")
def analytics_distribution(
    district: Optional[str] = None,
    location_id: Optional[int] = None,
    category: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    locs = _filter_locations(db, current_user.organisation_id, district, location_id)
    loc_ids = [l.id for l in locs]

    priority_counts = Counter({"Low": 0, "Moderate": 0, "High": 0, "Critical": 0})
    blockage_counts: Counter = Counter()
    task_status_counts: Counter = Counter()
    verification_counts = Counter({"Pending": 0, "Approved": 0, "Rejected": 0})
    district_clusters = defaultdict(lambda: {"district": "", "locations": 0, "avg_priority_score": 0.0, "scores": [], "open_tasks": 0})

    if loc_ids:
        for loc in locs:
            d_entry = district_clusters[loc.district]
            d_entry["district"] = loc.district
            d_entry["locations"] += 1
            latest_risk = (
                db.query(RiskAssessment)
                .filter(RiskAssessment.location_id == loc.id)
                .order_by(RiskAssessment.assessed_at.desc())
                .first()
            )
            if latest_risk:
                priority_counts[latest_risk.priority_level] += 1
                d_entry["scores"].append(latest_risk.priority_score)

        for insp in db.query(Inspection).filter(Inspection.location_id.in_(loc_ids)).all():
            if insp.analysis:
                cls = insp.analysis.manual_override_class or insp.analysis.predicted_class
                if category and cls != category:
                    continue
                blockage_counts[cls] += 1

        for t in db.query(MaintenanceTask).filter(MaintenanceTask.location_id.in_(loc_ids)).all():
            task_status_counts[t.status] += 1
            if t.status in ("Open", "Assigned", "In Progress", "Reopened"):
                district_clusters[t.location.district]["open_tasks"] += 1

        for v in (
            db.query(VerificationRecord)
            .join(MaintenanceTask)
            .filter(MaintenanceTask.location_id.in_(loc_ids))
            .all()
        ):
            verification_counts[v.status] += 1

    clusters_out = []
    for d in district_clusters.values():
        scores = d.pop("scores")
        d["avg_priority_score"] = round(sum(scores) / len(scores), 1) if scores else 0.0
        clusters_out.append(d)

    return {
        "priority_distribution": [{"name": k, "value": v} for k, v in priority_counts.items()],
        "blockage_distribution": [{"name": k, "value": v} for k, v in blockage_counts.most_common()],
        "task_status_distribution": [{"name": k, "value": v} for k, v in task_status_counts.items()],
        "verification_outcomes": [{"name": k, "value": v} for k, v in verification_counts.items()],
        "district_clusters": sorted(clusters_out, key=lambda x: x["avg_priority_score"], reverse=True),
    }


@router.get("/export.csv")
def export_analytics_csv(
    district: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    locs = _filter_locations(db, current_user.organisation_id, district, None)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "Location Code", "Name", "District", "Asset Type", "Latitude", "Longitude",
        "Priority Score", "Priority Level", "Data Completeness %", "Latest Blockage Class",
        "Rainfall Exposure", "Open Tasks", "Synthetic Sample",
    ])
    for loc in locs:
        r = db.query(RiskAssessment).filter(RiskAssessment.location_id == loc.id).order_by(RiskAssessment.assessed_at.desc()).first()
        insp = db.query(Inspection).filter(Inspection.location_id == loc.id).order_by(Inspection.inspected_at.desc()).first()
        env = db.query(EnvironmentalData).filter(EnvironmentalData.location_id == loc.id).order_by(EnvironmentalData.fetched_at.desc()).first()
        open_t = db.query(MaintenanceTask).filter(MaintenanceTask.location_id == loc.id, MaintenanceTask.status.in_(["Open", "Assigned", "In Progress", "Reopened"])).count()
        cls = (insp.analysis.manual_override_class or insp.analysis.predicted_class) if (insp and insp.analysis) else "Uninspected"
        writer.writerow([
            loc.code, loc.name, loc.district, loc.asset_type, loc.latitude, loc.longitude,
            r.priority_score if r else "", r.priority_level if r else "", r.data_completeness_pct if r else "",
            cls, env.rainfall_exposure_score if env else "", open_t, "Yes" if loc.is_synthetic else "No",
        ])

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=drainsentinel_analytics_report.csv"},
    )
