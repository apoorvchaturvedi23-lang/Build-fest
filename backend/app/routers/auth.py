import json
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import DrainageLocation, Organisation, User
from ..schemas import (
    OrganisationOut,
    OrganisationUpdate,
    TokenResponse,
    UserLogin,
    UserOut,
    UserRegister,
    UserUpdate,
)
from ..security import (
    VALID_ROLES,
    create_access_token,
    get_current_user,
    hash_password,
    require_roles,
    sanitize_text,
    verify_password,
)
from ..services.audit_service import log_audit
from ..services.risk_engine import assess_location_risk, parse_weights

router = APIRouter(tags=["Authentication & Organisation"])
settings = get_settings()


@router.post("/auth/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="An account with this email already exists.")

    # Self-registration restricts elevated roles unless no admin exists yet
    requested_role = payload.role if payload.role in VALID_ROLES else "municipal_operator"
    if requested_role == "administrator":
        requested_role = "municipal_operator"

    org = db.query(Organisation).first()
    if not org:
        org = Organisation(name="Metro Urban Drainage Authority", slug="metro-uda")
        db.add(org)
        db.flush()

    user = User(
        organisation_id=org.id,
        email=email,
        full_name=sanitize_text(payload.full_name, 140),
        password_hash=hash_password(payload.password),
        role=requested_role,
    )
    db.add(user)
    db.flush()
    log_audit(db, user, "user_registered", "user", user.id, {"role": requested_role})
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, user.role, user.email)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/auth/login", response_model=TokenResponse)
def login(payload: UserLogin, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User account is disabled.")

    log_audit(db, user, "user_login", "user", user.id)
    db.commit()
    token = create_access_token(user.id, user.role, user.email)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/auth/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.get("/auth/demo-accounts")
def list_demo_accounts():
    """Returns non-secret demo role labels only when DEMO_MODE is enabled."""
    if not settings.DEMO_MODE:
        return {"demo_mode": False, "accounts": []}
    return {
        "demo_mode": True,
        "accounts": [
            {"email": "admin@drainsentinel.ai", "role": "administrator", "label": "Administrator"},
            {"email": "operator@drainsentinel.ai", "role": "municipal_operator", "label": "Municipal Operator"},
            {"email": "inspector@drainsentinel.ai", "role": "field_inspector", "label": "Field Inspector"},
            {"email": "supervisor@drainsentinel.ai", "role": "maintenance_supervisor", "label": "Maintenance Supervisor"},
            {"email": "reviewer@drainsentinel.ai", "role": "reviewer", "label": "QA Reviewer"},
        ],
    }


@router.get("/users", response_model=List[UserOut])
def list_users(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return [UserOut.model_validate(u) for u in db.query(User).order_by(User.id.asc()).all()]


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: int,
    payload: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")

    # Users can update their own profile/notifications; only administrator can change roles or other users
    is_admin = current_user.role == "administrator"
    if current_user.id != target.id and not is_admin:
        raise HTTPException(status_code=403, detail="Only administrators can modify other users.")

    if payload.role is not None:
        if not is_admin:
            raise HTTPException(status_code=403, detail="Only administrators can change user roles.")
        if payload.role not in VALID_ROLES:
            raise HTTPException(status_code=400, detail=f"Invalid role. Allowed: {', '.join(VALID_ROLES)}")
        target.role = payload.role

    if payload.is_active is not None:
        if not is_admin:
            raise HTTPException(status_code=403, detail="Only administrators can activate/deactivate accounts.")
        target.is_active = payload.is_active

    if payload.full_name is not None:
        target.full_name = sanitize_text(payload.full_name, 140)
    if payload.notification_email is not None:
        target.notification_email = payload.notification_email
    if payload.notification_critical_alerts is not None:
        target.notification_critical_alerts = payload.notification_critical_alerts

    log_audit(db, current_user, "user_updated", "user", target.id, {"role": target.role, "is_active": target.is_active})
    db.commit()
    db.refresh(target)
    return UserOut.model_validate(target)


@router.get("/organisation", response_model=OrganisationOut)
def get_organisation(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    org = db.get(Organisation, current_user.organisation_id)
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found.")
    return OrganisationOut(
        id=org.id,
        name=org.name,
        slug=org.slug,
        city=org.city,
        default_lat=org.default_lat,
        default_lon=org.default_lon,
        priority_weights=parse_weights(org),
        weather_source_enabled=org.weather_source_enabled,
        demo_mode=org.demo_mode,
    )


@router.patch("/organisation", response_model=OrganisationOut)
def update_organisation(
    payload: OrganisationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("administrator")),
):
    org = db.get(Organisation, current_user.organisation_id)
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found.")

    if payload.name is not None:
        org.name = sanitize_text(payload.name, 160)
    if payload.city is not None:
        org.city = sanitize_text(payload.city, 120)
    if payload.weather_source_enabled is not None:
        org.weather_source_enabled = payload.weather_source_enabled
    if payload.demo_mode is not None:
        org.demo_mode = payload.demo_mode

    weights_changed = False
    if payload.priority_weights is not None:
        org.priority_weights_json = json.dumps(payload.priority_weights.model_dump())
        weights_changed = True

    log_audit(db, current_user, "organisation_updated", "organisation", org.id, {"weights_changed": weights_changed})
    db.flush()

    if weights_changed:
        for loc in db.query(DrainageLocation).filter(DrainageLocation.organisation_id == org.id).all():
            assess_location_risk(db, loc, org)

    db.commit()
    db.refresh(org)
    return OrganisationOut(
        id=org.id,
        name=org.name,
        slug=org.slug,
        city=org.city,
        default_lat=org.default_lat,
        default_lon=org.default_lon,
        priority_weights=parse_weights(org),
        weather_source_enabled=org.weather_source_enabled,
        demo_mode=org.demo_mode,
    )
