import json
import time
from typing import Any, Dict, Tuple

import httpx
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import DrainageLocation, EnvironmentalData

settings = get_settings()

# Simple in-memory TTL cache keyed by rounded coordinates (lat, lon)
_weather_cache: Dict[Tuple[float, float], Tuple[float, Dict[str, Any]]] = {}


def rainfall_to_exposure_score(rain_24h_mm: float, intensity_mm_hr: float) -> float:
    """
    Normalize rainfall observation/forecast/scenario to a 0-100 Maintenance Rainfall Exposure Indicator.
    - 24h accumulation contributes up to 60 pts (saturates around 100mm/24h).
    - Peak hourly intensity contributes up to 40 pts (saturates around 40mm/hr).
    """
    accum_component = min(60.0, (max(0.0, rain_24h_mm) / 100.0) * 60.0)
    intensity_component = min(40.0, (max(0.0, intensity_mm_hr) / 40.0) * 40.0)
    return round(min(100.0, accum_component + intensity_component), 1)


async def fetch_open_meteo_for_location(db: Session, location: DrainageLocation, weather_enabled: bool = True) -> Dict[str, Any]:
    if not weather_enabled:
        latest = (
            db.query(EnvironmentalData)
            .filter(EnvironmentalData.location_id == location.id)
            .order_by(EnvironmentalData.fetched_at.desc())
            .first()
        )
        return {
            "status": "disabled",
            "message": "External weather integration is disabled in Organisation Settings.",
            "record": _serialize_env(latest) if latest else None,
        }

    key = (round(location.latitude, 3), round(location.longitude, 3))
    now = time.time()
    cached = _weather_cache.get(key)
    if cached and (now - cached[0]) < settings.WEATHER_CACHE_TTL_SECONDS:
        payload = cached[1]
        return _persist_and_return(db, location, payload, from_cache=True)

    params = {
        "latitude": location.latitude,
        "longitude": location.longitude,
        "current": "precipitation,rain",
        "hourly": "precipitation",
        "forecast_days": 2,
        "past_days": 1,
        "timezone": "auto",
    }

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(settings.OPEN_METEO_BASE_URL, params=params)
            resp.raise_for_status()
            data = resp.json()

        current = data.get("current", {})
        observed_now = float(current.get("precipitation", current.get("rain", 0.0)) or 0.0)
        hourly_precip = data.get("hourly", {}).get("precipitation", []) or []
        # Past 24h vs next 24h split (48h total if available)
        next_24 = hourly_precip[24:48] if len(hourly_precip) >= 48 else hourly_precip[:24]
        past_24 = hourly_precip[:24] if len(hourly_precip) >= 24 else []
        forecast_24h = round(sum(float(x or 0.0) for x in next_24), 2)
        observed_24h = round(sum(float(x or 0.0) for x in past_24), 2) if past_24 else observed_now
        peak_intensity = round(max([observed_now] + [float(x or 0.0) for x in next_24]), 2)

        payload = {
            "source": "open_meteo_forecast" if forecast_24h >= observed_24h else "open_meteo_observed",
            "observed_rain_mm": observed_24h,
            "forecast_rain_24h_mm": forecast_24h,
            "intensity_mm_hr": peak_intensity,
            "raw": {
                "provider": "Open-Meteo",
                "latitude": data.get("latitude"),
                "longitude": data.get("longitude"),
                "current_precipitation_mm": observed_now,
                "hourly_points": len(hourly_precip),
            },
        }
        _weather_cache[key] = (now, payload)
        return _persist_and_return(db, location, payload, from_cache=False)

    except Exception as exc:
        latest = (
            db.query(EnvironmentalData)
            .filter(EnvironmentalData.location_id == location.id)
            .order_by(EnvironmentalData.fetched_at.desc())
            .first()
        )
        return {
            "status": "fallback_error",
            "message": f"Open-Meteo live fetch unavailable ({type(exc).__name__}: {str(exc)[:120]}). Showing last recorded/simulated environmental record.",
            "record": _serialize_env(latest) if latest else None,
        }


def _persist_and_return(db: Session, location: DrainageLocation, payload: Dict[str, Any], from_cache: bool) -> Dict[str, Any]:
    exposure = rainfall_to_exposure_score(
        max(payload["observed_rain_mm"], payload["forecast_rain_24h_mm"]),
        payload["intensity_mm_hr"],
    )
    record = EnvironmentalData(
        location_id=location.id,
        source=payload["source"],
        observed_rain_mm=payload["observed_rain_mm"],
        forecast_rain_24h_mm=payload["forecast_rain_24h_mm"],
        intensity_mm_hr=payload["intensity_mm_hr"],
        rainfall_exposure_score=exposure,
        raw_payload_json=json.dumps(payload["raw"]),
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return {
        "status": "cached" if from_cache else "live",
        "message": "Open-Meteo weather data retrieved" + (" (TTL cache)" if from_cache else " (live API)"),
        "record": _serialize_env(record),
    }


def _serialize_env(record: EnvironmentalData) -> Dict[str, Any]:
    return {
        "id": record.id,
        "location_id": record.location_id,
        "source": record.source,
        "observed_rain_mm": record.observed_rain_mm,
        "forecast_rain_24h_mm": record.forecast_rain_24h_mm,
        "intensity_mm_hr": record.intensity_mm_hr,
        "rainfall_exposure_score": record.rainfall_exposure_score,
        "fetched_at": record.fetched_at.isoformat() if record.fetched_at else None,
    }
