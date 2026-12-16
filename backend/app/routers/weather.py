import json
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    DrainageLocation,
    EnvironmentalData,
    Inspection,
    Organisation,
    RiskAssessment,
    User,
)
from ..schemas import WeatherSimulationRequest
from ..security import get_current_user
from ..services.audit_service import log_audit
from ..services.risk_engine import assess_location_risk, compute_priority_score, parse_weights
from ..services.weather_service import fetch_open_meteo_for_location, rainfall_to_exposure_score

router = APIRouter(prefix="/weather", tags=["Rainfall Lab & Weather"])


@router.get("/location/{location_id}")
async def get_location_weather(
    location_id: int,
    refresh: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    loc = db.get(DrainageLocation, location_id)
    if not loc or loc.organisation_id != current_user.organisation_id:
        raise HTTPException(status_code=404, detail="Location not found.")

    org = db.get(Organisation, current_user.organisation_id)
    history = (
        db.query(EnvironmentalData)
        .filter(EnvironmentalData.location_id == loc.id)
        .order_by(EnvironmentalData.fetched_at.desc())
        .limit(12)
        .all()
    )

    if refresh or not history:
        live = await fetch_open_meteo_for_location(
            db, loc, weather_enabled=org.weather_source_enabled if org else True
        )
        # Re-assess risk if live Open-Meteo data was fetched
        if live["status"] in ("live", "cached"):
            assess_location_risk(db, loc, org)
            db.commit()
        history = (
            db.query(EnvironmentalData)
            .filter(EnvironmentalData.location_id == loc.id)
            .order_by(EnvironmentalData.fetched_at.desc())
            .limit(12)
            .all()
        )
        return {
            "location_id": loc.id,
            "location_code": loc.code,
            "location_name": loc.name,
            "fetch_status": live["status"],
            "fetch_message": live["message"],
            "current": live["record"],
            "history": [_serialize(h) for h in history],
        }

    return {
        "location_id": loc.id,
        "location_code": loc.code,
        "location_name": loc.name,
        "fetch_status": "stored",
        "fetch_message": "Showing latest stored environmental observation/scenario. Click Refresh for live Open-Meteo data.",
        "current": _serialize(history[0]),
        "history": [_serialize(h) for h in history],
    }


@router.post("/simulate")
def simulate_rainfall_scenario(
    payload: WeatherSimulationRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Simulate how changing rainfall assumptions impacts Maintenance Priority Scores.
    Does NOT claim to predict actual flooding.
    Optionally persists a 'user_scenario' record for a specific location if requested.
    """
    org = db.get(Organisation, current_user.organisation_id)
    weights = parse_weights(org)
    sim_exposure = rainfall_to_exposure_score(payload.rainfall_mm_24h, payload.intensity_mm_hr)

    q = db.query(DrainageLocation).filter(DrainageLocation.organisation_id == current_user.organisation_id)
    if payload.location_id is not None:
        q = q.filter(DrainageLocation.id == payload.location_id)
    locs = q.all()
    if not locs:
        raise HTTPException(status_code=404, detail="No matching drainage locations found.")

    results: List[dict] = []
    for loc in locs:
        latest_insp = (
            db.query(Inspection)
            .filter(Inspection.location_id == loc.id)
            .order_by(Inspection.inspected_at.desc())
            .first()
        )
        blockage = latest_insp.analysis.severity_score if (latest_insp and latest_insp.analysis) else None
        baseline_risk = (
            db.query(RiskAssessment)
            .filter(RiskAssessment.location_id == loc.id)
            .order_by(RiskAssessment.assessed_at.desc())
            .first()
        )
        baseline_score = baseline_risk.priority_score if baseline_risk else 0.0

        sim_score, sim_level, completeness, missing, is_partial = compute_priority_score(
            blockage,
            sim_exposure,
            loc.terrain_vulnerability,
            loc.historical_waterlogging,
            weights,
        )

        if payload.save_as_scenario and payload.location_id is not None:
            env = EnvironmentalData(
                location_id=loc.id,
                source="user_scenario",
                observed_rain_mm=None,
                forecast_rain_24h_mm=payload.rainfall_mm_24h,
                intensity_mm_hr=payload.intensity_mm_hr,
                rainfall_exposure_score=sim_exposure,
                raw_payload_json=json.dumps({"entered_by": current_user.email}),
            )
            db.add(env)
            db.flush()
            assess_location_risk(db, loc, org)
            log_audit(db, current_user, "rainfall_scenario_saved", "drainage_location", loc.id, {"exposure": sim_exposure})

        results.append({
            "location_id": loc.id,
            "location_code": loc.code,
            "location_name": loc.name,
            "district": loc.district,
            "baseline_priority_score": baseline_score,
            "simulated_priority_score": sim_score,
            "delta": round(sim_score - baseline_score, 1),
            "simulated_priority_level": sim_level,
            "simulated_rainfall_exposure": sim_exposure,
            "data_completeness_pct": completeness,
            "is_partial_data": is_partial,
        })

    if payload.save_as_scenario:
        db.commit()

    results.sort(key=lambda x: x["simulated_priority_score"], reverse=True)
    return {
        "scenario_source": "user_scenario" if payload.save_as_scenario else "simulated_preview",
        "rainfall_mm_24h": payload.rainfall_mm_24h,
        "intensity_mm_hr": payload.intensity_mm_hr,
        "rainfall_exposure_score": sim_exposure,
        "disclaimer": "Scenario simulation explores Maintenance Priority Score sensitivity only; it does not predict actual flooding.",
        "locations": results,
    }


def _serialize(r: EnvironmentalData) -> dict:
    return {
        "id": r.id,
        "location_id": r.location_id,
        "source": r.source,
        "observed_rain_mm": r.observed_rain_mm,
        "forecast_rain_24h_mm": r.forecast_rain_24h_mm,
        "intensity_mm_hr": r.intensity_mm_hr,
        "rainfall_exposure_score": r.rainfall_exposure_score,
        "fetched_at": r.fetched_at.isoformat() if r.fetched_at else None,
    }
