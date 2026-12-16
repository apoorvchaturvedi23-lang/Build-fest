import json
from typing import Dict, List, Optional, Tuple
from sqlalchemy.orm import Session

from ..models import (
    DrainageLocation,
    EnvironmentalData,
    Inspection,
    Organisation,
    RiskAssessment,
)

DEFAULT_WEIGHTS: Dict[str, float] = {
    "blockage_severity": 0.35,
    "rainfall_exposure": 0.30,
    "terrain_vulnerability": 0.20,
    "historical_waterlogging": 0.15,
}


def classify_priority(score: float) -> str:
    if score >= 75.0:
        return "Critical"
    if score >= 50.0:
        return "High"
    if score >= 30.0:
        return "Moderate"
    return "Low"


def recommended_action_for_level(level: str, blockage_class: Optional[str]) -> str:
    if level == "Critical":
        return f"Immediate crew dispatch within 6 hours; clear surface obstruction ({blockage_class or 'unspecified'}) and inspect inlet."
    if level == "High":
        return f"Prioritise clearing within 24–48 hours before forecast rainfall ({blockage_class or 'surface debris'})."
    if level == "Moderate":
        return "Include in weekly preventive maintenance route and monitor rainfall changes."
    return "Routine scheduled monitoring; no urgent intervention indicated."


def parse_weights(org: Optional[Organisation]) -> Dict[str, float]:
    if not org or not org.priority_weights_json:
        return dict(DEFAULT_WEIGHTS)
    try:
        parsed = json.loads(org.priority_weights_json)
        return {
            "blockage_severity": float(parsed.get("blockage_severity", 0.35)),
            "rainfall_exposure": float(parsed.get("rainfall_exposure", 0.30)),
            "terrain_vulnerability": float(parsed.get("terrain_vulnerability", 0.20)),
            "historical_waterlogging": float(parsed.get("historical_waterlogging", 0.15)),
        }
    except Exception:
        return dict(DEFAULT_WEIGHTS)


def compute_priority_score(
    blockage_severity: Optional[float],
    rainfall_exposure: Optional[float],
    terrain_vulnerability: Optional[float],
    historical_waterlogging: Optional[float],
    weights: Dict[str, float],
) -> Tuple[float, str, float, List[str], bool]:
    """
    Calculate Maintenance Priority Score (0-100) using configured weights.
    Never silently treats missing inputs as zero: tracks unavailable inputs,
    re-normalizes over available weighted factors, and reports completeness %.
    """
    factors = {
        "blockage_severity": blockage_severity,
        "rainfall_exposure": rainfall_exposure,
        "terrain_vulnerability": terrain_vulnerability,
        "historical_waterlogging": historical_waterlogging,
    }
    missing: List[str] = [k for k, v in factors.items() if v is None]
    available_weight_sum = sum(weights[k] for k, v in factors.items() if v is not None)

    if available_weight_sum <= 0:
        return 0.0, "Low", 0.0, missing, True

    weighted_sum = sum(
        float(v) * weights[k] for k, v in factors.items() if v is not None
    )
    # Re-normalize over available weights so missing data is not silently treated as 0
    score = round(min(100.0, max(0.0, weighted_sum / available_weight_sum)), 1)
    completeness = round(available_weight_sum * 100.0, 1)
    level = classify_priority(score)
    return score, level, completeness, missing, len(missing) > 0


def assess_location_risk(db: Session, location: DrainageLocation, org: Optional[Organisation] = None) -> RiskAssessment:
    if org is None:
        org = db.get(Organisation, location.organisation_id)
    weights = parse_weights(org)

    # Latest inspection analysis
    latest_insp = (
        db.query(Inspection)
        .filter(Inspection.location_id == location.id)
        .order_by(Inspection.inspected_at.desc())
        .first()
    )
    blockage_sev: Optional[float] = None
    blockage_class: Optional[str] = None
    if latest_insp and latest_insp.analysis:
        blockage_sev = latest_insp.analysis.severity_score
        blockage_class = latest_insp.analysis.manual_override_class or latest_insp.analysis.predicted_class

    # Latest environmental data
    latest_env = (
        db.query(EnvironmentalData)
        .filter(EnvironmentalData.location_id == location.id)
        .order_by(EnvironmentalData.fetched_at.desc())
        .first()
    )
    rainfall_exp: Optional[float] = latest_env.rainfall_exposure_score if latest_env else None
    terrain_vuln: Optional[float] = location.terrain_vulnerability
    hist_water: Optional[float] = location.historical_waterlogging

    score, level, completeness, missing, is_partial = compute_priority_score(
        blockage_sev, rainfall_exp, terrain_vuln, hist_water, weights
    )

    parts = []
    if blockage_sev is not None:
        parts.append(f"Blockage severity {blockage_sev:.0f}/100 ({blockage_class or 'assessed'})")
    if rainfall_exp is not None:
        src = latest_env.source if latest_env else "environmental"
        parts.append(f"Rainfall exposure {rainfall_exp:.0f}/100 ({src})")
    if terrain_vuln is not None:
        parts.append(f"Terrain vulnerability {terrain_vuln:.0f}/100")
    if hist_water is not None:
        parts.append(f"Historical waterlogging {hist_water:.0f}/100")

    reason = "; ".join(parts) if parts else "Insufficient input data to explain factors."
    if missing:
        readable_missing = ", ".join(m.replace("_", " ") for m in missing)
        reason += f". Incomplete data disclosure: missing [{readable_missing}] (score normalized over {completeness:.0f}% available weight; missing factors NOT treated as zero)."

    assessment = RiskAssessment(
        location_id=location.id,
        priority_score=score,
        priority_level=level,
        blockage_severity=blockage_sev,
        rainfall_exposure=rainfall_exp,
        terrain_vulnerability=terrain_vuln,
        historical_waterlogging=hist_water,
        weights_json=json.dumps(weights),
        data_completeness_pct=completeness,
        missing_inputs_json=json.dumps(missing),
        is_partial_data=is_partial,
        reason=reason,
        recommended_action=recommended_action_for_level(level, blockage_class),
    )
    db.add(assessment)
    db.flush()
    return assessment
