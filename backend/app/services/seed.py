import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict

import cv2
import numpy as np
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import (
    AIAnalysis,
    DrainageLocation,
    EnvironmentalData,
    Inspection,
    InspectionImage,
    MaintenanceTask,
    Notification,
    Organisation,
    TaskComment,
    User,
    VerificationRecord,
)
from ..security import hash_password
from .audit_service import log_audit
from .cv_service import compute_visual_diff, cv_service
from .risk_engine import assess_location_risk

settings = get_settings()


def _generate_synthetic_drain_images() -> Dict[str, str]:
    """Generate realistic synthetic storm-grate PNG samples for seeded inspections & demo uploads."""
    samples_dir = settings.upload_path / "samples"
    samples_dir.mkdir(parents=True, exist_ok=True)

    paths: Dict[str, str] = {}

    def make_grate_base(w: int = 480, h: int = 360) -> np.ndarray:
        img = np.full((h, w, 3), (62, 66, 72), dtype=np.uint8)
        # Asphalt grain
        rng = np.random.default_rng(42)
        noise = rng.integers(-12, 13, size=(h, w, 3), dtype=np.int16)
        img = np.clip(img.astype(np.int16) + noise, 0, 255).astype(np.uint8)
        # Concrete curb border
        cv2.rectangle(img, (40, 40), (w - 40, h - 40), (96, 100, 108), 10)
        # Dark pit interior
        cv2.rectangle(img, (55, 55), (w - 55, h - 55), (24, 27, 32), -1)
        # Steel grate bars
        for x in range(75, w - 70, 28):
            cv2.rectangle(img, (x, 55), (x + 10, h - 55), (125, 132, 140), -1)
        for y in range(110, h - 70, 80):
            cv2.rectangle(img, (55, y), (w - 55, y + 10), (112, 118, 126), -1)
        return img

    # 1. Clear drain
    clear_img = make_grate_base()
    clear_path = samples_dir / "sample_clear.png"
    cv2.imwrite(str(clear_path), clear_img)
    paths["clear"] = str(clear_path)

    # 2. Leaf blockage
    leaf_img = make_grate_base()
    rng = np.random.default_rng(101)
    for _ in range(95):
        cx, cy = int(rng.integers(60, 420)), int(rng.integers(60, 300))
        color = (int(rng.integers(25, 55)), int(rng.integers(75, 135)), int(rng.integers(70, 145)))
        cv2.ellipse(leaf_img, (cx, cy), (int(rng.integers(10, 24)), int(rng.integers(6, 14))), int(rng.integers(0, 180)), 0, 360, color, -1)
    leaf_path = samples_dir / "sample_leaf_blockage.png"
    cv2.imwrite(str(leaf_path), leaf_img)
    paths["leaves"] = str(leaf_path)

    # 3. Plastic waste
    plastic_img = make_grate_base()
    rng = np.random.default_rng(202)
    palette = [(230, 85, 45), (45, 70, 235), (240, 220, 40), (220, 220, 225), (40, 195, 220)]
    for i in range(28):
        cx, cy = int(rng.integers(70, 410)), int(rng.integers(70, 290))
        col = palette[i % len(palette)]
        pts = np.array([
            [cx, cy],
            [cx + int(rng.integers(16, 38)), cy + int(rng.integers(-10, 15))],
            [cx + int(rng.integers(10, 32)), cy + int(rng.integers(15, 36))],
            [cx - int(rng.integers(5, 18)), cy + int(rng.integers(10, 26))],
        ])
        cv2.fillPoly(plastic_img, [pts], col)
    plastic_path = samples_dir / "sample_plastic_waste.png"
    cv2.imwrite(str(plastic_path), plastic_img)
    paths["plastic"] = str(plastic_path)

    # 4. Sediment accumulation
    sed_img = make_grate_base()
    cv2.ellipse(sed_img, (240, 210), (165, 95), 0, 0, 360, (78, 108, 134), -1)
    cv2.ellipse(sed_img, (200, 190), (110, 65), 12, 0, 360, (92, 122, 148), -1)
    sed_path = samples_dir / "sample_sediment.png"
    cv2.imwrite(str(sed_path), sed_img)
    paths["sediment"] = str(sed_path)

    # 5. Standing water
    water_img = make_grate_base()
    overlay = water_img.copy()
    cv2.rectangle(overlay, (48, 48), (432, 312), (48, 42, 32), -1)
    water_img = cv2.addWeighted(overlay, 0.78, water_img, 0.22, 0)
    cv2.ellipse(water_img, (220, 160), (95, 35), -8, 0, 360, (82, 88, 92), 2)
    water_path = samples_dir / "sample_standing_water.png"
    cv2.imwrite(str(water_path), water_img)
    paths["water"] = str(water_path)

    return paths


def seed_database_if_empty(db: Session) -> None:
    if db.query(Organisation).count() > 0:
        return

    now = datetime.now(timezone.utc)
    sample_paths = _generate_synthetic_drain_images()

    org = Organisation(
        name="Metro Urban Drainage Authority",
        slug="metro-uda",
        city="Central Metro District",
        default_lat=12.9716,
        default_lon=77.5946,
        priority_weights_json=json.dumps({
            "blockage_severity": 0.35,
            "rainfall_exposure": 0.30,
            "terrain_vulnerability": 0.20,
            "historical_waterlogging": 0.15,
        }),
        weather_source_enabled=True,
        demo_mode=True,
    )
    db.add(org)
    db.flush()

    demo_pw = hash_password("SentinelDemo2026!")
    users = {
        "admin": User(
            organisation_id=org.id,
            email="admin@drainsentinel.ai",
            full_name="Aarav Mehta (System Admin)",
            password_hash=demo_pw,
            role="administrator",
        ),
        "operator": User(
            organisation_id=org.id,
            email="operator@drainsentinel.ai",
            full_name="Priya Nair (Command Operator)",
            password_hash=demo_pw,
            role="municipal_operator",
        ),
        "inspector": User(
            organisation_id=org.id,
            email="inspector@drainsentinel.ai",
            full_name="Rohan Kulkarni (Field Inspector)",
            password_hash=demo_pw,
            role="field_inspector",
        ),
        "supervisor": User(
            organisation_id=org.id,
            email="supervisor@drainsentinel.ai",
            full_name="Elena Vasquez (Maintenance Supervisor)",
            password_hash=demo_pw,
            role="maintenance_supervisor",
        ),
        "reviewer": User(
            organisation_id=org.id,
            email="reviewer@drainsentinel.ai",
            full_name="Dr. Marcus Chen (QA Reviewer)",
            password_hash=demo_pw,
            role="reviewer",
        ),
    }
    for u in users.values():
        db.add(u)
    db.flush()

    # 12 synthetic municipal drainage assets positioned on a coherent 3D city grid & real GIS corridor
    loc_defs = [
        ("DRN-101", "MG Road Metro Underpass Inlet", "Central Core", "MG Road & Brigade Crossing", "Storm Curb Inlet", 12.9756, 77.6066, -12.0, -8.0, 912.0, 82.0, 88.0, "leaves", 42.0, 18.0),
        ("DRN-102", "Cubbon Park North Culvert", "Civic Green", "Kasturba Road North", "Box Culvert Grate", 12.9788, 77.5924, -4.0, -14.0, 918.0, 48.0, 35.0, "clear", 12.0, 4.0),
        ("DRN-103", "KR Market Low-Lying Basin Drain", "Heritage Bazaar", "Market Circle East", "Trench Drain", 12.9636, 77.5772, -16.0, 12.0, 896.0, 91.0, 94.0, "plastic", 68.0, 26.0),
        ("DRN-104", "Richmond Flyover Ramp Grate", "South Corridor", "Richmond Circle", "Storm Curb Inlet", 12.9662, 77.5998, 8.0, 8.0, 904.0, 74.0, 70.0, "sediment", 55.0, 22.0),
        ("DRN-105", "Indiranagar 100ft Trunk Junction", "East Tech Zone", "100 Feet Road & 12th Main", "Junction Chamber", 12.9718, 77.6412, 18.0, -4.0, 908.0, 66.0, 62.0, "water", 61.0, 20.0),
        ("DRN-106", "Shantinagar Bus Terminal Drain", "Transit Hub", "KH Road Terminal Gate", "Catch Basin", 12.9562, 77.5908, -2.0, 16.0, 899.0, 79.0, 81.0, "plastic", 48.0, 15.0),
        ("DRN-107", "Ulsoor Lake Spillway Outfall", "Lakeside Ward", "Tank Bund Road", "Outfall Weir", 12.9814, 77.6212, 14.0, -14.0, 901.0, 70.0, 76.0, "leaves", 35.0, 12.0),
        ("DRN-108", "Majestic Rail Subway Grate", "Transit Hub", "Gubbi Thotadappa Rd", "Trench Drain", 12.9765, 77.5715, -18.0, -4.0, 895.0, 88.0, 90.0, "water", 72.0, 29.0),
        ("DRN-109", "Residency Road Civic Plaza", "Central Core", "Residency Rd Block B", "Storm Curb Inlet", 12.9698, 77.6028, 4.0, 2.0, 915.0, 42.0, 30.0, "clear", 14.0, 5.0),
        ("DRN-110", "Koramangala 4th Block Canal", "South Corridor", "80ft Road Canal Crossing", "Box Culvert Grate", 12.9352, 77.6245, 16.0, 16.0, 892.0, 85.0, 89.0, "sediment", 64.0, 24.0),
        ("DRN-111", "Vasanth Nagar Underbridge", "North Ward", "Miller Road Underpass", "Storm Curb Inlet", 12.9895, 77.5902, -8.0, -18.0, 906.0, 68.0, 58.0, "leaves", 30.0, 10.0),
        # Intentionally partial data asset (missing historical_waterlogging & terrain_vulnerability)
        ("DRN-112", "Domlur Flyover Peripheral Inlet", "East Tech Zone", "Old Airport Rd Ramp", "Catch Basin", 12.9609, 77.6387, 12.0, 10.0, None, None, None, "sediment", 25.0, 8.0),
    ]

    locations = []
    inspections = []
    for idx, item in enumerate(loc_defs):
        (
            code, name, district, addr, asset_type,
            lat, lon, cx, cz, elev, terrain_v, hist_w,
            sample_key, rain_24, intensity
        ) = item
        loc = DrainageLocation(
            organisation_id=org.id,
            code=code,
            name=name,
            district=district,
            street_address=addr,
            asset_type=asset_type,
            latitude=lat,
            longitude=lon,
            city_x=cx,
            city_z=cz,
            elevation_m=elev,
            terrain_vulnerability=terrain_v,
            historical_waterlogging=hist_w,
            status="Active",
            is_synthetic=True,
        )
        db.add(loc)
        db.flush()
        locations.append(loc)

        # Environmental record (explicitly tagged 'simulated' for synthetic baseline)
        exposure = round(min(100.0, (rain_24 / 100.0) * 60.0 + (intensity / 40.0) * 40.0), 1)
        env = EnvironmentalData(
            location_id=loc.id,
            source="simulated",
            observed_rain_mm=round(rain_24 * 0.45, 1),
            forecast_rain_24h_mm=rain_24,
            intensity_mm_hr=intensity,
            rainfall_exposure_score=exposure,
            raw_payload_json=json.dumps({"note": "Synthetic baseline scenario for demo mode"}),
            fetched_at=now - timedelta(hours=idx % 5 + 1),
        )
        db.add(env)

        # Seeded inspection + real OpenCV demo analysis on generated PNG
        insp = Inspection(
            location_id=loc.id,
            inspector_id=users["inspector"].id,
            notes=f"Synthetic baseline field inspection at {code} ({name}).",
            status="Analysed",
            is_synthetic=True,
            inspected_at=now - timedelta(days=idx % 6, hours=(idx * 3) % 12),
        )
        db.add(insp)
        db.flush()
        inspections.append((insp, sample_key))

        src_disk = sample_paths[sample_key]
        rel_url = f"/uploads/samples/{Path(src_disk).name}"
        img_rec = InspectionImage(
            inspection_id=insp.id,
            file_path=rel_url,
            original_filename=Path(src_disk).name,
            mime_type="image/png",
            file_size_bytes=os.path.getsize(src_disk),
            width=480,
            height=360,
        )
        db.add(img_rec)

        cv_res = cv_service.analyse_image(src_disk)
        ai = AIAnalysis(
            inspection_id=insp.id,
            predicted_class=cv_res["predicted_class"],
            confidence=cv_res["confidence"],
            severity_score=cv_res["severity_score"],
            explanation=cv_res["explanation"],
            bounding_boxes_json=json.dumps(cv_res["bounding_boxes"]),
            suggested_action=cv_res["suggested_action"],
            inference_mode=cv_res["inference_mode"],
            model_version=cv_res["model_version"],
            is_uncertain=cv_res["is_uncertain"],
            analysed_at=insp.inspected_at + timedelta(minutes=2),
        )
        db.add(ai)
        db.flush()

        # Assess risk using real engine
        assess_location_risk(db, loc, org)

    # Seed Maintenance Tasks across all statuses
    task_specs = [
        (locations[2], inspections[2][0], "Clear plastic waste accumulation at KR Market Basin", "Open", "Critical", None, now + timedelta(hours=12), "Awaiting dispatch crew assignment."),
        (locations[7], inspections[7][0], "Pump standing water & inspect Majestic Subway Trench", "Assigned", "Critical", users["inspector"].id, now + timedelta(hours=18), "Assigned with portable dewatering pump."),
        (locations[9], inspections[9][0], "Jetting & desilting at Koramangala 4th Block Canal", "In Progress", "High", users["inspector"].id, now + timedelta(days=1), "Vacuum truck on site clearing silt deposit."),
        (locations[0], inspections[0][0], "Remove dense leaf mat at MG Road Metro Inlet", "Verification Pending", "High", users["inspector"].id, now - timedelta(hours=4), "Leaves cleared and bagged; uploaded after-photo for QA review."),
        (locations[3], inspections[3][0], "Desilt Richmond Flyover Ramp Grate", "Completed", "Moderate", users["inspector"].id, now + timedelta(days=2), "Manual clearing completed; ready for verification upload."),
        (locations[1], inspections[1][0], "Routine grate inspection at Cubbon Park Culvert", "Verified", "Low", users["inspector"].id, now - timedelta(days=2), "Verified clear surface condition."),
        (locations[4], inspections[4][0], "Re-inspect Indiranagar 100ft Trunk Junction", "Reopened", "High", users["inspector"].id, now + timedelta(days=1), "Surface water returned after evening shower; reopened for jetting."),
    ]

    created_tasks = []
    for idx, (loc, insp, title, status_val, prio, assignee, due, notes) in enumerate(task_specs):
        t = MaintenanceTask(
            location_id=loc.id,
            inspection_id=insp.id,
            created_by_id=users["supervisor"].id,
            assigned_to_id=assignee,
            title=title,
            description=f"Synthetic demo task linked to {loc.code}.",
            status=status_val,
            priority=prio,
            due_date=due,
            maintenance_notes=notes,
            is_synthetic=True,
            created_at=now - timedelta(days=3 - (idx % 3)),
            resolved_at=(now - timedelta(hours=6)) if status_val in ("Completed", "Verification Pending", "Verified") else None,
        )
        db.add(t)
        db.flush()
        created_tasks.append(t)

        db.add(TaskComment(
            task_id=t.id,
            author_id=users["supervisor"].id,
            comment=f"Task created with {prio} priority based on latest assessment.",
        ))

    # Seed Verification Records (one Pending for MG Road, one Approved for Cubbon Park)
    diff_score_1, diff_sum_1 = compute_visual_diff(sample_paths["leaves"], sample_paths["clear"])
    db.add(VerificationRecord(
        task_id=created_tasks[3].id,
        submitted_by_id=users["inspector"].id,
        before_image_path=f"/uploads/samples/{Path(sample_paths['leaves']).name}",
        after_image_path=f"/uploads/samples/{Path(sample_paths['clear']).name}",
        visual_diff_score=diff_score_1,
        visual_diff_summary=diff_sum_1,
        status="Pending",
        submitted_at=now - timedelta(hours=2),
    ))

    diff_score_2, diff_sum_2 = compute_visual_diff(sample_paths["clear"], sample_paths["clear"])
    db.add(VerificationRecord(
        task_id=created_tasks[5].id,
        submitted_by_id=users["inspector"].id,
        before_image_path=f"/uploads/samples/{Path(sample_paths['clear']).name}",
        after_image_path=f"/uploads/samples/{Path(sample_paths['clear']).name}",
        visual_diff_score=diff_score_2,
        visual_diff_summary=diff_sum_2,
        status="Approved",
        reviewer_id=users["reviewer"].id,
        reviewer_comments="Surface grate bars visibly unobstructed. Approved surface condition check.",
        submitted_at=now - timedelta(days=2),
        reviewed_at=now - timedelta(days=1, hours=20),
    ))

    # Seed Notifications
    db.add(Notification(
        title="Critical Priority Alert: DRN-103 & DRN-108",
        message="KR Market Basin Drain and Majestic Rail Subway Grate exceed 75/100 Maintenance Priority Score.",
        severity="critical",
    ))
    db.add(Notification(
        title="Verification Pending: DRN-101",
        message="After-maintenance image uploaded for MG Road Metro Underpass Inlet awaiting QA reviewer sign-off.",
        severity="warning",
    ))

    log_audit(db, users["admin"], "seed_demo_dataset", "organisation", org.id, {"locations": len(locations), "tasks": len(created_tasks)})
    db.commit()
