from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from ..database import get_db, haversine_km
from ..models import (
    DrainageLocation,
    EnvironmentalData,
    Inspection,
    MaintenanceTask,
    RiskAssessment,
    User,
)
from ..schemas import LocationCreate, LocationSummaryOut, LocationUpdate
from ..security import get_current_user, require_roles, sanitize_text
from ..services.audit_service import log_audit
from ..services.risk_engine import assess_location_risk

router = APIRouter(prefix="/locations", tags=["Drainage Locations"])


def _to_summary(db: Session, loc: DrainageLocation) -> LocationSummaryOut:
    latest_risk = (
        db.query(RiskAssessment)
        .filter(RiskAssessment.location_id == loc.id)
        .order_by(RiskAssessment.assessed_at.desc())
        .first()
    )
    latest_insp = (
        db.query(Inspection)
        .filter(Inspection.location_id == loc.id)
        .order_by(Inspection.inspected_at.desc())
        .first()
    )
    latest_env = (
        db.query(EnvironmentalData)
        .filter(EnvironmentalData.location_id == loc.id)
        .order_by(EnvironmentalData.fetched_at.desc())
        .first()
    )
    open_tasks = (
        db.query(MaintenanceTask)
        .filter(
            MaintenanceTask.location_id == loc.id,
            MaintenanceTask.status.notin_(["Verified"]),
        )
        .count()
    )
    insp_count = db.query(Inspection).filter(Inspection.location_id == loc.id).count()

    blockage_cls = None
    if latest_insp and latest_insp.analysis:
        blockage_cls = latest_insp.analysis.manual_override_class or latest_insp.analysis.predicted_class

    return LocationSummaryOut(
        id=loc.id,
        code=loc.code,
        name=loc.name,
        district=loc.district,
        street_address=loc.street_address,
        asset_type=loc.asset_type,
        latitude=loc.latitude,
        longitude=loc.longitude,
        city_x=loc.city_x,
        city_z=loc.city_z,
        elevation_m=loc.elevation_m,
        terrain_vulnerability=loc.terrain_vulnerability,
        historical_waterlogging=loc.historical_waterlogging,
        status=loc.status,
        is_synthetic=loc.is_synthetic,
        latest_priority_score=latest_risk.priority_score if latest_risk else None,
        latest_priority_level=latest_risk.priority_level if latest_risk else None,
        latest_blockage_class=blockage_cls,
        latest_rainfall_exposure=latest_env.rainfall_exposure_score if latest_env else None,
        open_tasks_count=open_tasks,
        inspections_count=insp_count,
        data_completeness_pct=latest_risk.data_completeness_pct if latest_risk else None,
    )


@router.get("", response_model=List[LocationSummaryOut])
def list_locations(
    district: Optional[str] = None,
    priority: Optional[str] = None,
    search: Optional[str] = None,
    near_lat: Optional[float] = None,
    near_lon: Optional[float] = None,
    radius_km: float = Query(default=5.0, ge=0.1, le=100.0),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(DrainageLocation).filter(DrainageLocation.organisation_id == current_user.organisation_id)
    if district:
        q = q.filter(DrainageLocation.district == district)
    if search:
        term = f"%{search.strip()}%"
        q = q.filter((DrainageLocation.name.ilike(term)) | (DrainageLocation.code.ilike(term)))

    locs = q.order_by(DrainageLocation.code.asc()).all()
    if near_lat is not None and near_lon is not None:
        locs = [l for l in locs if haversine_km(near_lat, near_lon, l.latitude, l.longitude) <= radius_km]

    summaries = [_to_summary(db, l) for l in locs]
    if priority:
        summaries = [s for s in summaries if s.latest_priority_level == priority]

    return summaries[skip : skip + limit]


@router.post("", response_model=LocationSummaryOut, status_code=status.HTTP_201_CREATED)
def create_location(
    payload: LocationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("administrator", "municipal_operator", "maintenance_supervisor")),
):
    code = sanitize_text(payload.code, 40).upper()
    if db.query(DrainageLocation).filter(DrainageLocation.code == code).first():
        raise HTTPException(status_code=400, detail=f"Drainage location code '{code}' already exists.")

    loc = DrainageLocation(
        organisation_id=current_user.organisation_id,
        code=code,
        name=sanitize_text(payload.name, 180),
        district=sanitize_text(payload.district, 120),
        street_address=sanitize_text(payload.street_address, 240),
        asset_type=sanitize_text(payload.asset_type, 60),
        latitude=payload.latitude,
        longitude=payload.longitude,
        city_x=payload.city_x,
        city_z=payload.city_z,
        elevation_m=payload.elevation_m,
        terrain_vulnerability=payload.terrain_vulnerability,
        historical_waterlogging=payload.historical_waterlogging,
        is_synthetic=False,
    )
    db.add(loc)
    db.flush()
    assess_location_risk(db, loc)
    log_audit(db, current_user, "location_created", "drainage_location", loc.id, {"code": loc.code})
    db.commit()
    db.refresh(loc)
    return _to_summary(db, loc)


@router.get("/{location_id}", response_model=LocationSummaryOut)
def get_location(
    location_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    loc = db.get(DrainageLocation, location_id)
    if not loc or loc.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Drainage location not found.")
    return _to_summary(db, loc)


@router.put("/{location_id}", response_model=LocationSummaryOut)
def update_location(
    location_id: int,
    payload: LocationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("administrator", "municipal_operator", "maintenance_supervisor")),
):
    loc = db.get(DrainageLocation, location_id)
    if not loc or loc.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Drainage location not found.")

    if payload.name is not None:
        loc.name = sanitize_text(payload.name, 180)
    if payload.district is not None:
        loc.district = sanitize_text(payload.district, 120)
    if payload.street_address is not None:
        loc.street_address = sanitize_text(payload.street_address, 240)
    if payload.asset_type is not None:
        loc.asset_type = sanitize_text(payload.asset_type, 60)
    if payload.elevation_m is not None:
        loc.elevation_m = payload.elevation_m
    if payload.terrain_vulnerability is not None:
        loc.terrain_vulnerability = payload.terrain_vulnerability
    if payload.historical_waterlogging is not None:
        loc.historical_waterlogging = payload.historical_waterlogging
    if payload.status is not None:
        loc.status = sanitize_text(payload.status, 40)

    assess_location_risk(db, loc)
    log_audit(db, current_user, "location_updated", "drainage_location", loc.id)
    db.commit()
    db.refresh(loc)
    return _to_summary(db, loc)
