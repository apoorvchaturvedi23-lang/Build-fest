from datetime import datetime, timezone
from typing import List, Optional
from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Organisation(Base):
    __tablename__ = "organisations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    city: Mapped[str] = mapped_column(String(120), default="Metro Urban District")
    default_lat: Mapped[float] = mapped_column(Float, default=12.9716)
    default_lon: Mapped[float] = mapped_column(Float, default=77.5946)
    priority_weights_json: Mapped[str] = mapped_column(
        Text,
        default='{"blockage_severity": 0.35, "rainfall_exposure": 0.30, "terrain_vulnerability": 0.20, "historical_waterlogging": 0.15}',
    )
    weather_source_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    demo_mode: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    users: Mapped[List["User"]] = relationship(back_populates="organisation")
    locations: Mapped[List["DrainageLocation"]] = relationship(back_populates="organisation")


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    organisation_id: Mapped[int] = mapped_column(ForeignKey("organisations.id"), nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(180), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(140), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(256), nullable=False)
    role: Mapped[str] = mapped_column(String(40), nullable=False, default="municipal_operator")
    # Allowed roles: administrator, municipal_operator, field_inspector, maintenance_supervisor, reviewer
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    notification_email: Mapped[bool] = mapped_column(Boolean, default=True)
    notification_critical_alerts: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    organisation: Mapped["Organisation"] = relationship(back_populates="users")
    inspections: Mapped[List["Inspection"]] = relationship(back_populates="inspector")
    assigned_tasks: Mapped[List["MaintenanceTask"]] = relationship(
        foreign_keys="MaintenanceTask.assigned_to_id", back_populates="assigned_to"
    )
    notifications: Mapped[List["Notification"]] = relationship(back_populates="user")


class DrainageLocation(Base):
    __tablename__ = "drainage_locations"
    __table_args__ = (
        Index("ix_drainage_locations_coords", "latitude", "longitude"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    organisation_id: Mapped[int] = mapped_column(ForeignKey("organisations.id"), nullable=False, index=True)
    code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    district: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    street_address: Mapped[str] = mapped_column(String(240), default="")
    asset_type: Mapped[str] = mapped_column(String(60), default="Storm Curb Inlet")
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    city_x: Mapped[float] = mapped_column(Float, default=0.0)
    city_z: Mapped[float] = mapped_column(Float, default=0.0)
    elevation_m: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    terrain_vulnerability: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    historical_waterlogging: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    status: Mapped[str] = mapped_column(String(40), default="Active")
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    organisation: Mapped["Organisation"] = relationship(back_populates="locations")
    inspections: Mapped[List["Inspection"]] = relationship(back_populates="location", cascade="all, delete-orphan")
    environmental_records: Mapped[List["EnvironmentalData"]] = relationship(back_populates="location", cascade="all, delete-orphan")
    risk_assessments: Mapped[List["RiskAssessment"]] = relationship(back_populates="location", cascade="all, delete-orphan")
    maintenance_tasks: Mapped[List["MaintenanceTask"]] = relationship(back_populates="location", cascade="all, delete-orphan")


class Inspection(Base):
    __tablename__ = "inspections"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    location_id: Mapped[int] = mapped_column(ForeignKey("drainage_locations.id"), nullable=False, index=True)
    inspector_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(40), default="Pending Analysis")
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=False)
    inspected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    location: Mapped["DrainageLocation"] = relationship(back_populates="inspections")
    inspector: Mapped["User"] = relationship(back_populates="inspections")
    images: Mapped[List["InspectionImage"]] = relationship(back_populates="inspection", cascade="all, delete-orphan")
    analysis: Mapped[Optional["AIAnalysis"]] = relationship(back_populates="inspection", uselist=False, cascade="all, delete-orphan")


class InspectionImage(Base):
    __tablename__ = "inspection_images"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    inspection_id: Mapped[int] = mapped_column(ForeignKey("inspections.id"), nullable=False, index=True)
    file_path: Mapped[str] = mapped_column(String(400), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(240), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(80), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    width: Mapped[int] = mapped_column(Integer, default=0)
    height: Mapped[int] = mapped_column(Integer, default=0)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    inspection: Mapped["Inspection"] = relationship(back_populates="images")


class AIAnalysis(Base):
    __tablename__ = "ai_analysis"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    inspection_id: Mapped[int] = mapped_column(ForeignKey("inspections.id"), unique=True, nullable=False, index=True)
    predicted_class: Mapped[str] = mapped_column(String(80), nullable=False)
    confidence: Mapped[float] = mapped_column(Float, nullable=False)
    severity_score: Mapped[float] = mapped_column(Float, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    bounding_boxes_json: Mapped[str] = mapped_column(Text, default="[]")
    suggested_action: Mapped[str] = mapped_column(Text, nullable=False)
    inference_mode: Mapped[str] = mapped_column(String(40), nullable=False, default="demo_fallback")
    model_version: Mapped[str] = mapped_column(String(100), default="cv-heuristic-demo-v1")
    is_uncertain: Mapped[bool] = mapped_column(Boolean, default=False)
    manual_override_class: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    manual_override_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    reviewed_by_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    analysed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    inspection: Mapped["Inspection"] = relationship(back_populates="analysis")


class EnvironmentalData(Base):
    __tablename__ = "environmental_data"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    location_id: Mapped[int] = mapped_column(ForeignKey("drainage_locations.id"), nullable=False, index=True)
    source: Mapped[str] = mapped_column(String(40), nullable=False, default="simulated")
    # Sources: open_meteo_observed, open_meteo_forecast, user_scenario, simulated
    observed_rain_mm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    forecast_rain_24h_mm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    intensity_mm_hr: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    rainfall_exposure_score: Mapped[float] = mapped_column(Float, nullable=False)
    raw_payload_json: Mapped[str] = mapped_column(Text, default="{}")
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    location: Mapped["DrainageLocation"] = relationship(back_populates="environmental_records")


class RiskAssessment(Base):
    __tablename__ = "risk_assessments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    location_id: Mapped[int] = mapped_column(ForeignKey("drainage_locations.id"), nullable=False, index=True)
    priority_score: Mapped[float] = mapped_column(Float, nullable=False, index=True)
    priority_level: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    blockage_severity: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    rainfall_exposure: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    terrain_vulnerability: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    historical_waterlogging: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    weights_json: Mapped[str] = mapped_column(Text, nullable=False)
    data_completeness_pct: Mapped[float] = mapped_column(Float, nullable=False, default=100.0)
    missing_inputs_json: Mapped[str] = mapped_column(Text, default="[]")
    is_partial_data: Mapped[bool] = mapped_column(Boolean, default=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    recommended_action: Mapped[str] = mapped_column(Text, nullable=False)
    assessed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    location: Mapped["DrainageLocation"] = relationship(back_populates="risk_assessments")


class MaintenanceTask(Base):
    __tablename__ = "maintenance_tasks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    location_id: Mapped[int] = mapped_column(ForeignKey("drainage_locations.id"), nullable=False, index=True)
    inspection_id: Mapped[Optional[int]] = mapped_column(ForeignKey("inspections.id"), nullable=True)
    created_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    assigned_to_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(40), nullable=False, default="Open", index=True)
    # Statuses: Open, Assigned, In Progress, Completed, Verification Pending, Verified, Reopened
    priority: Mapped[str] = mapped_column(String(20), nullable=False, default="Moderate", index=True)
    due_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    maintenance_notes: Mapped[str] = mapped_column(Text, default="")
    route_order: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    location: Mapped["DrainageLocation"] = relationship(back_populates="maintenance_tasks")
    assigned_to: Mapped[Optional["User"]] = relationship(foreign_keys=[assigned_to_id], back_populates="assigned_tasks")
    comments: Mapped[List["TaskComment"]] = relationship(back_populates="task", cascade="all, delete-orphan")
    verifications: Mapped[List["VerificationRecord"]] = relationship(back_populates="task", cascade="all, delete-orphan")


class TaskComment(Base):
    __tablename__ = "task_comments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("maintenance_tasks.id"), nullable=False, index=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    comment: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    task: Mapped["MaintenanceTask"] = relationship(back_populates="comments")
    author: Mapped["User"] = relationship()


class VerificationRecord(Base):
    __tablename__ = "verification_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("maintenance_tasks.id"), nullable=False, index=True)
    submitted_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    before_image_path: Mapped[Optional[str]] = mapped_column(String(400), nullable=True)
    after_image_path: Mapped[str] = mapped_column(String(400), nullable=False)
    visual_diff_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    visual_diff_summary: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="Pending", index=True)
    # Statuses: Pending, Approved, Rejected
    reviewer_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    reviewer_comments: Mapped[str] = mapped_column(Text, default="")
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    task: Mapped["MaintenanceTask"] = relationship(back_populates="verifications")
    submitted_by: Mapped["User"] = relationship(foreign_keys=[submitted_by_id])
    reviewer: Mapped[Optional["User"]] = relationship(foreign_keys=[reviewer_id])


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[str] = mapped_column(String(20), default="info")
    is_read: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    user: Mapped[Optional["User"]] = relationship(back_populates="notifications")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    actor_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    actor_email: Mapped[str] = mapped_column(String(180), default="system")
    action: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    entity_id: Mapped[str] = mapped_column(String(60), default="")
    details_json: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
