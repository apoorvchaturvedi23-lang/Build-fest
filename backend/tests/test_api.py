import io
import os
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

# Ensure backend directory is importable
BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

# Use isolated test DB
os.environ["DATABASE_URL"] = "sqlite:///./test_drainsentinel.db"
os.environ["UPLOAD_DIR"] = str(BACKEND_ROOT / "test_uploads")

from app.main import app  # noqa: E402


def _make_png_bytes(color=(40, 120, 40)) -> bytes:
    img = Image.new("RGB", (200, 150), color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_full_end_to_end_backend_workflow():
    test_db = Path("test_drainsentinel.db")
    if test_db.exists():
        test_db.unlink()

    with TestClient(app) as client:
        # 1. Health & demo accounts
        h = client.get("/api/health")
        assert h.status_code == 200
        assert h.json()["status"] == "ok"

        # 2. Login as inspector
        login_res = client.post("/api/auth/login", json={
            "email": "inspector@drainsentinel.ai",
            "password": "SentinelDemo2026!",
        })
        assert login_res.status_code == 200
        inspector_token = login_res.json()["access_token"]
        insp_headers = {"Authorization": f"Bearer {inspector_token}"}

        # 3. Verify RBAC: inspector cannot update organisation priority weights (admin only)
        rbac_fail = client.patch("/api/organisation", headers=insp_headers, json={"city": "Blocked"})
        assert rbac_fail.status_code == 403

        # 4. List locations & verify partial data asset DRN-112
        locs = client.get("/api/locations", headers=insp_headers).json()
        assert len(locs) >= 12
        partial_loc = next(l for l in locs if l["code"] == "DRN-112")
        assert partial_loc["data_completeness_pct"] is not None
        assert partial_loc["data_completeness_pct"] < 100.0

        # Check risk explanation discloses missing inputs
        risk_112 = client.get(f"/api/risk/locations/{partial_loc['id']}", headers=insp_headers).json()
        assert risk_112["is_partial_data"] is True
        assert "terrain_vulnerability" in risk_112["missing_inputs"]

        # 5. Reject non-image upload
        bad_upload = client.post(
            "/api/inspections",
            headers=insp_headers,
            data={"location_id": str(locs[0]["id"]), "notes": "Bad file"},
            files={"image": ("malicious.txt", b"not an image", "text/plain")},
        )
        assert bad_upload.status_code == 400

        # 6. Upload valid drainage inspection image & run CV demo fallback
        good_upload = client.post(
            "/api/inspections",
            headers=insp_headers,
            data={"location_id": str(locs[0]["id"]), "notes": "Field check", "run_analysis": "true"},
            files={"image": ("drain_check.png", _make_png_bytes((35, 110, 45)), "image/png")},
        )
        assert good_upload.status_code == 201
        insp_data = good_upload.json()
        assert insp_data["analysis"] is not None
        assert insp_data["analysis"]["inference_mode"] == "demo_fallback"

        # 7. Manual human override
        ov = client.post(
            f"/api/inspections/{insp_data['id']}/override",
            headers=insp_headers,
            json={"manual_override_class": "Plastic waste", "manual_override_notes": "Confirmed plastic wrapper jam"},
        )
        assert ov.status_code == 200
        assert ov.json()["analysis"]["manual_override_class"] == "Plastic waste"

        # 8. Rainfall simulation preview
        sim = client.post(
            "/api/weather/simulate",
            headers=insp_headers,
            json={"rainfall_mm_24h": 95.0, "intensity_mm_hr": 38.0, "save_as_scenario": False},
        )
        assert sim.status_code == 200
        assert sim.json()["rainfall_exposure_score"] > 80.0

        # 9. Create & update Maintenance Task + Optimize Route
        task_res = client.post(
            "/api/tasks",
            headers=insp_headers,
            json={
                "location_id": locs[0]["id"],
                "inspection_id": insp_data["id"],
                "title": "Clear plastic jam at test location",
                "priority": "High",
            },
        )
        assert task_res.status_code == 201
        task_id = task_res.json()["id"]

        route_res = client.post("/api/tasks/optimize-route", headers=insp_headers)
        assert route_res.status_code == 200
        assert len(route_res.json()["ordered_stops"]) >= 1

        # 10. Submit after-maintenance verification & approve as Reviewer
        ver_res = client.post(
            "/api/verification",
            headers=insp_headers,
            data={"task_id": str(task_id), "notes": "Debris removed"},
            files={"after_image": ("after.png", _make_png_bytes((90, 95, 100)), "image/png")},
        )
        assert ver_res.status_code == 201
        ver_id = ver_res.json()["id"]
        assert ver_res.json()["visual_diff_score"] is not None

        # Inspector cannot approve verification (needs reviewer/supervisor/admin)
        forbidden_approve = client.patch(
            f"/api/verification/{ver_id}",
            headers=insp_headers,
            json={"status": "Approved", "reviewer_comments": "Trying self-approve"},
        )
        assert forbidden_approve.status_code == 403

        # Login as reviewer and approve
        rev_login = client.post("/api/auth/login", json={
            "email": "reviewer@drainsentinel.ai",
            "password": "SentinelDemo2026!",
        })
        rev_headers = {"Authorization": f"Bearer {rev_login.json()['access_token']}"}
        approve_res = client.patch(
            f"/api/verification/{ver_id}",
            headers=rev_headers,
            json={"status": "Approved", "reviewer_comments": "Grate surface clear."},
        )
        assert approve_res.status_code == 200
        assert approve_res.json()["status"] == "Approved"

        # 11. Analytics reflects real DB state & CSV export works
        ov_analytics = client.get("/api/analytics/overview", headers=rev_headers)
        assert ov_analytics.status_code == 200
        assert ov_analytics.json()["total_locations"] >= 12
        csv_res = client.get("/api/analytics/export.csv", headers=rev_headers)
        assert csv_res.status_code == 200
        assert "DRN-101" in csv_res.text

    # Cleanup
    from app.database import engine
    engine.dispose()
    if test_db.exists():
        test_db.unlink()
