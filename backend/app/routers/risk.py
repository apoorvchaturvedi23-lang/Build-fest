import json
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import DrainageLocation, Organisation, RiskAssessment, User
from ..schemas import RiskAssessmentOut
from ..security import get_current_user, require_roles
from ..services.audit_service import log_audit
from ..services.risk_engine import assess_location_risk

router = APIRouter(prefix="/risk", tags=["Risk Intelligence"])


def _serialize_risk(r: RiskAssessment, loc: DrainageLocation) -> RiskAssessmentOut:
    try:
        weights = json.loads(r.weights_json)
    except Exception:
        weights = {}
    try:
        missing = json.loads(r.missing_inputs_json or "[]")
    except Exception:
        missing = []
    return RiskAssessmentOut(
        id=r.id,
        location_id=loc.id,
        location_code=loc.code,
        location_name=loc.name,
        district=loc.district,
        latitude=loc.latitude,
        longitude=loc.longitude,
        priority_score=r.priority_score,
        priority_level=r.priority_level,
        blockage_severity=r.blockage_severity,
        rainfall_exposure=r.rainfall_exposure,
        terrain_vulnerability=r.terrain_vulnerability,
        historical_waterlogging=r.historical_waterlogging,
        weights=weights,
        data_completeness_pct=r.data_completeness_pct,
        missing_inputs=missing,
        is_partial_data=r.is_partial_data,
        reason=r.reason,
        recommended_action=r.recommended_action,
        assessed_at=r.assessed_at,
    )


@router.get("/locations", response_model=List[RiskAssessmentOut])
def list_risk_locations(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    locs = (
        db.query(DrainageLocation)
        .filter(DrainageLocation.organisation_id == current_user.organisation_id)
        .all()
    )
    results: List[RiskAssessmentOut] = []
    for loc in locs:
        latest = (
            db.query(RiskAssessment)
            .filter(RiskAssessment.location_id == loc.id)
            .order_by(RiskAssessment.assessed_at.desc())
            .first()
        )
        if not latest:
            latest = assess_location_risk(db, loc)
            db.commit()
        results.append(_serialize_risk(latest, loc))
    results.sort(key=lambda x: x.priority_score, reverse=True)
    return results


@router.get("/locations/{location_id}", response_model=RiskAssessmentOut)
def get_location_risk(
    location_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    loc = db.get(DrainageLocation, location_id)
    if not loc or loc.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Location not found.")
    latest = (
        db.query(RiskAssessment)
        .filter(RiskAssessment.location_id == loc.id)
        .order_by(RiskAssessment.assessed_at.desc())
        .first()
    )
    if not latest:
        latest = assess_location_risk(db, loc)
        db.commit()
    return _serialize_risk(latest, loc)


@router.post("/recalculate", response_model=List[RiskAssessmentOut])
def recalculate_all_risks(
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles("administrator", "municipal_operator", "maintenance_supervisor")
    ),
):
    org = db.get(Organisation, current_user.organisation_id)
    locs = (
        db.query(DrainageLocation)
        .filter(DrainageLocation.organisation_id == current_user.organisation_id)
        .all()
    )
    out: List[RiskAssessmentOut] = []
    for loc in locs:
        r = assess_location_risk(db, loc, org)
        out.append(_serialize_risk(r, loc))

    log_audit(db, current_user, "risk_recalculated", "organisation", current_user.organisation_id, {"locations": len(locs)})
    db.commit()
    out.sort(key=lambda x: x.priority_score, reverse=True)
    return out
