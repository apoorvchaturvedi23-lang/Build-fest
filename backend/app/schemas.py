from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator


BLOCKAGE_CLASSES = [
    "Clear drainage",
    "Leaf blockage",
    "Plastic waste",
    "Sediment accumulation",
    "Mixed blockage",
    "Damaged grate",
    "Standing water",
    "Unknown / uncertain",
]

TASK_STATUSES = [
    "Open",
    "Assigned",
    "In Progress",
    "Completed",
    "Verification Pending",
    "Verified",
    "Reopened",
]

PRIORITY_LEVELS = ["Low", "Moderate", "High", "Critical"]


class UserRegister(BaseModel):
    email: str = Field(..., min_length=5, max_length=180)
    full_name: str = Field(..., min_length=2, max_length=140)
    password: str = Field(..., min_length=6, max_length=128)
    role: str = Field(default="municipal_operator")


class UserLogin(BaseModel):
    email: str
    password: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    organisation_id: int
    email: str
    full_name: str
    role: str
    is_active: bool
    notification_email: bool
    notification_critical_alerts: bool
    created_at: datetime


class UserUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=140)
    role: Optional[str] = None
    is_active: Optional[bool] = None
    notification_email: Optional[bool] = None
    notification_critical_alerts: Optional[bool] = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class PriorityWeights(BaseModel):
    blockage_severity: float = Field(..., ge=0.0, le=1.0)
    rainfall_exposure: float = Field(..., ge=0.0, le=1.0)
    terrain_vulnerability: float = Field(..., ge=0.0, le=1.0)
    historical_waterlogging: float = Field(..., ge=0.0, le=1.0)

    @field_validator("historical_waterlogging")
    @classmethod
    def check_sum(cls, v, info):
        total = (
            info.data.get("blockage_severity", 0)
            + info.data.get("rainfall_exposure", 0)
            + info.data.get("terrain_vulnerability", 0)
            + v
        )
        if abs(total - 1.0) > 0.02:
            raise ValueError(f"Priority weights must sum to 1.0 (currently {total:.2f}).")
        return v


class OrganisationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    slug: str
    city: str
    default_lat: float
    default_lon: float
    priority_weights: Dict[str, float]
    weather_source_enabled: bool
    demo_mode: bool


class OrganisationUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    city: Optional[str] = Field(default=None, min_length=2, max_length=120)
    weather_source_enabled: Optional[bool] = None
    demo_mode: Optional[bool] = None
    priority_weights: Optional[PriorityWeights] = None


class LocationCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=40)
    name: str = Field(..., min_length=2, max_length=180)
    district: str = Field(..., min_length=2, max_length=120)
    street_address: str = Field(default="", max_length=240)
    asset_type: str = Field(default="Storm Curb Inlet", max_length=60)
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    city_x: float = Field(default=0.0, ge=-100.0, le=100.0)
    city_z: float = Field(default=0.0, ge=-100.0, le=100.0)
    elevation_m: Optional[float] = None
    terrain_vulnerability: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    historical_waterlogging: Optional[float] = Field(default=None, ge=0.0, le=100.0)


class LocationUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=180)
    district: Optional[str] = None
    street_address: Optional[str] = None
    asset_type: Optional[str] = None
    elevation_m: Optional[float] = None
    terrain_vulnerability: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    historical_waterlogging: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    status: Optional[str] = None


class BoundingBoxOut(BaseModel):
    label: str
    confidence: float
    x: float
    y: float
    w: float
    h: float


class AIAnalysisOut(BaseModel):
    id: int
    inspection_id: int
    predicted_class: str
    confidence: float
    severity_score: float
    explanation: str
    bounding_boxes: List[Dict[str, Any]]
    suggested_action: str
    inference_mode: str
    model_version: str
    is_uncertain: bool
    manual_override_class: Optional[str] = None
    manual_override_notes: Optional[str] = None
    reviewed_by_id: Optional[int] = None
    reviewed_at: Optional[datetime] = None
    analysed_at: datetime


class ManualOverrideRequest(BaseModel):
    manual_override_class: str
    manual_override_notes: str = Field(default="", max_length=1000)

    @field_validator("manual_override_class")
    @classmethod
    def check_class(cls, v):
        if v not in BLOCKAGE_CLASSES:
            raise ValueError(f"Invalid class. Must be one of: {', '.join(BLOCKAGE_CLASSES)}")
        return v


class InspectionImageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    file_path: str
    original_filename: str
    mime_type: str
    file_size_bytes: int
    width: int
    height: int
    uploaded_at: datetime


class InspectionOut(BaseModel):
    id: int
    location_id: int
    location_name: str
    location_code: str
    inspector_id: int
    inspector_name: str
    notes: str
    status: str
    is_synthetic: bool
    inspected_at: datetime
    images: List[InspectionImageOut]
    analysis: Optional[AIAnalysisOut] = None


class RiskAssessmentOut(BaseModel):
    id: int
    location_id: int
    location_code: str
    location_name: str
    district: str
    latitude: float
    longitude: float
    priority_score: float
    priority_level: str
    blockage_severity: Optional[float]
    rainfall_exposure: Optional[float]
    terrain_vulnerability: Optional[float]
    historical_waterlogging: Optional[float]
    weights: Dict[str, float]
    data_completeness_pct: float
    missing_inputs: List[str]
    is_partial_data: bool
    reason: str
    recommended_action: str
    assessed_at: datetime


class LocationSummaryOut(BaseModel):
    id: int
    code: str
    name: str
    district: str
    street_address: str
    asset_type: str
    latitude: float
    longitude: float
    city_x: float
    city_z: float
    elevation_m: Optional[float]
    terrain_vulnerability: Optional[float]
    historical_waterlogging: Optional[float]
    status: str
    is_synthetic: bool
    latest_priority_score: Optional[float] = None
    latest_priority_level: Optional[str] = None
    latest_blockage_class: Optional[str] = None
    latest_rainfall_exposure: Optional[float] = None
    open_tasks_count: int = 0
    inspections_count: int = 0
    data_completeness_pct: Optional[float] = None


class WeatherSimulationRequest(BaseModel):
    location_id: Optional[int] = None
    rainfall_mm_24h: float = Field(..., ge=0.0, le=400.0)
    intensity_mm_hr: float = Field(..., ge=0.0, le=150.0)
    save_as_scenario: bool = False


class TaskCreate(BaseModel):
    location_id: int
    inspection_id: Optional[int] = None
    assigned_to_id: Optional[int] = None
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(default="", max_length=2000)
    priority: str = Field(default="Moderate")
    due_date: Optional[datetime] = None

    @field_validator("priority")
    @classmethod
    def check_priority(cls, v):
        if v not in PRIORITY_LEVELS:
            raise ValueError(f"Priority must be one of {', '.join(PRIORITY_LEVELS)}")
        return v


class TaskUpdate(BaseModel):
    status: Optional[str] = None
    priority: Optional[str] = None
    assigned_to_id: Optional[int] = None
    due_date: Optional[datetime] = None
    maintenance_notes: Optional[str] = Field(default=None, max_length=2000)

    @field_validator("status")
    @classmethod
    def check_status(cls, v):
        if v is not None and v not in TASK_STATUSES:
            raise ValueError(f"Invalid status. Must be one of: {', '.join(TASK_STATUSES)}")
        return v

    @field_validator("priority")
    @classmethod
    def check_priority(cls, v):
        if v is not None and v not in PRIORITY_LEVELS:
            raise ValueError(f"Invalid priority. Must be one of: {', '.join(PRIORITY_LEVELS)}")
        return v


class TaskCommentCreate(BaseModel):
    comment: str = Field(..., min_length=1, max_length=1500)


class TaskCommentOut(BaseModel):
    id: int
    task_id: int
    author_id: int
    author_name: str
    comment: str
    created_at: datetime


class TaskOut(BaseModel):
    id: int
    location_id: int
    location_code: str
    location_name: str
    district: str
    latitude: float
    longitude: float
    inspection_id: Optional[int]
    created_by_id: int
    assigned_to_id: Optional[int]
    assigned_to_name: Optional[str]
    title: str
    description: str
    status: str
    priority: str
    due_date: Optional[datetime]
    is_overdue: bool
    maintenance_notes: str
    route_order: Optional[int]
    is_synthetic: bool
    created_at: datetime
    updated_at: datetime
    resolved_at: Optional[datetime]
    comments: List[TaskCommentOut] = []


class VerificationDecisionRequest(BaseModel):
    status: str
    reviewer_comments: str = Field(default="", max_length=1500)

    @field_validator("status")
    @classmethod
    def check_status(cls, v):
        if v not in ("Approved", "Rejected"):
            raise ValueError("Verification status must be 'Approved' or 'Rejected'.")
        return v


class VerificationOut(BaseModel):
    id: int
    task_id: int
    task_title: str
    location_id: int
    location_name: str
    location_code: str
    submitted_by_id: int
    submitted_by_name: str
    before_image_path: Optional[str]
    after_image_path: str
    visual_diff_score: Optional[float]
    visual_diff_summary: str
    status: str
    reviewer_id: Optional[int]
    reviewer_name: Optional[str]
    reviewer_comments: str
    submitted_at: datetime
    reviewed_at: Optional[datetime]
