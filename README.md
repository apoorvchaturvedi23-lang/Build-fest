# DRAINSENTINEL AI

**See the Risk. Predict the Need. Prevent the Crisis.**

DRAINSENTINEL AI is a full-stack urban drainage inspection, explainable maintenance-prioritisation, environmental scenario analysis, field task routing, and before-and-after verification platform.

> **Product Positioning & Engineering Transparency**
> - DRAINSENTINEL AI provides **drainage maintenance intelligence**, not flood prediction.
> - Surface inspection photographs indicate **visible surface/grate conditions** and do not reveal underground hydraulic pipe capacity.
> - Missing risk factors are **never silently treated as zero**—incomplete assessments are explicitly flagged with data completeness percentages.
> - Visual verification confirms **visible surface clearing**, not subsurface hydraulic performance.

---

## Architecture Overview

- **Frontend (`frontend/`)**: React 18, TypeScript, Vite, Tailwind CSS, Three.js / React Three Fiber (`Living City` 3D digital twin), Leaflet (`2D GIS Map` fallback & route visualization), Recharts (`Overview` & `Analytics`), Lucide icons.
- **Backend (`backend/`)**: Python 3.13, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic migrations, PyJWT + PBKDF2-SHA256 authentication, RBAC across 5 municipal roles, OpenCV + Pillow image analysis & visual diffing, `httpx` Open-Meteo weather integration, and Nearest-Neighbor + 2-Opt TSP route optimization.
- **Database**: SQLite (`drainsentinel.db`) by default for zero-config local development; PostgreSQL + PostGIS (`postgis/postgis:16-3.4-alpine`) supported via `DATABASE_URL` and `docker-compose.yml`.

---

## Core Modules (9 Operational Views)

1. **Overview Command Centre**: Live KPIs, 14-day inspection/resolution trends, priority distribution, critical priority queue, and unified activity feed computed directly from database records.
2. **Living City (Signature 3D Experience)**: Interactive Three.js urban drainage digital twin with OrbitControls, click-to-inspect markers, right-side telemetry drawer, 4 modes (`Normal`, `X-Ray` illustrative underground network, `Flow` animated drainage particles, `Priority` hazard beacons), and automatic/manual `2D GIS Map` fallback.
3. **AI Inspection Studio**: Secure image upload validation (extension, MIME, Pillow verification, size limit), generated sample grate images for instant testing, YOLO inference hook (`YOLO_MODEL_PATH`) with explicitly-labelled OpenCV pixel/edge `demo_fallback`, bounding box overlay, uncertainty flagging, and human review/manual override.
4. **Risk Intelligence**: Explainable Maintenance Priority Index (`0.35 × Blockage + 0.30 × Rainfall + 0.20 × Terrain + 0.15 × Historical`), configurable weights, missing-input disclosure, sortable matrix, and synchronized GIS map.
5. **Rainfall Lab**: Live Open-Meteo API integration with TTL caching and error fallback, explicit source tags (`open_meteo_observed`, `open_meteo_forecast`, `user_scenario`, `simulated`), and an interactive rainfall sensitivity simulator.
6. **Maintenance Hub**: Kanban board (all 7 statuses) & table view, search/priority/overdue filters, task creation, crew assignment, comments/timeline, and computed Nearest-Neighbor + 2-Opt TSP field route optimizer.
7. **Verification Centre**: Before-and-after comparison with draggable split-slider and side-by-side modes, automated OpenCV surface visual diff score, and RBAC-enforced human reviewer approval/rejection workflow.
8. **Analytics**: Date/district/category filters, live charts, geographic district clusters, CSV export (`/api/analytics/export.csv`), and printable PDF report view.
9. **Settings & User Management**: Profile & alert preferences, Administrator RBAC role management, organisation/weather/demo settings, live priority weight reconfiguration, and security audit log viewer.

---

## Quick Start (Local Development)

### 1. Backend Setup

```powershell
cd backend
# Copy env template if customizing settings
copy .env.example .env

# Create & activate virtual environment (already created if built in workspace)
python -m venv .venv
.\.venv\Scripts\Activate.ps1

pip install -r requirements.txt

# Run backend server (auto-initializes schema and seeds Demo Mode dataset on first boot)
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 2. Frontend Setup

```powershell
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** in your browser. Vite automatically proxies `/api` and `/uploads` to `http://127.0.0.1:8000`.

### 3. Docker Compose (PostgreSQL + PostGIS Production Stack)

```bash
docker compose up --build
```

Access the application at **http://localhost:3000** and API docs at **http://localhost:8000/docs**.

---

## Demo Mode Credentials

When `DEMO_MODE=true` (default), the backend seeds 12 synthetic drainage assets (including `DRN-112` with intentionally partial terrain/historical data), sample PNG grate images, inspections, maintenance tasks, and verification records.

All demo accounts share password **`SentinelDemo2026!`**:

| Role | Email | Capabilities |
| :--- | :--- | :--- |
| Administrator | `admin@drainsentinel.ai` | Full access, RBAC user management, priority weight config |
| Municipal Operator | `operator@drainsentinel.ai` | Operations, inspections, risk recalculation, task dispatch |
| Field Inspector | `inspector@drainsentinel.ai` | Inspections, manual review, task updates, after-photo uploads |
| Maintenance Supervisor | `supervisor@drainsentinel.ai` | Task dispatch, route optimization, verification approval |
| QA Reviewer | `reviewer@drainsentinel.ai` | Inspection override, before/after verification approval/rejection |

---

## Activating Optional External ML Model (YOLO)

By default (`YOLO_MODEL_PATH=` empty), the AI Inspection Studio operates in an explicitly-labelled **`demo_fallback`** mode using deterministic OpenCV surface feature analysis. To activate a trained Ultralytics YOLO model:

1. Install `ultralytics` and `torch` in the backend Python environment.
2. Place your trained `.pt` weights file on disk.
3. Set `YOLO_MODEL_PATH=/path/to/drain_yolov8.pt` in `backend/.env` and restart the backend.

---

## Database Migrations (Alembic)

```powershell
cd backend
.\.venv\Scripts\alembic.exe revision --autogenerate -m "describe_change"
.\.venv\Scripts\alembic.exe upgrade head
```

---

## Running Automated Tests

```powershell
backend\.venv\Scripts\pytest.exe backend\tests\test_api.py -v
```
