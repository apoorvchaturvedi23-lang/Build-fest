export type PageKey =
  | "overview"
  | "city"
  | "inspection"
  | "risk"
  | "rainfall"
  | "maintenance"
  | "verification"
  | "analytics"
  | "settings";

export type PriorityLevel = "Low" | "Moderate" | "High" | "Critical";

export type TaskStatus =
  | "Open"
  | "Assigned"
  | "In Progress"
  | "Completed"
  | "Verification Pending"
  | "Verified"
  | "Reopened";

export type UserRole =
  | "administrator"
  | "municipal_operator"
  | "field_inspector"
  | "maintenance_supervisor"
  | "reviewer";

export interface User {
  id: number;
  organisation_id: number;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  notification_email: boolean;
  notification_critical_alerts: boolean;
  created_at: string;
}

export interface Organisation {
  id: number;
  name: string;
  slug: string;
  city: string;
  default_lat: number;
  default_lon: number;
  priority_weights: {
    blockage_severity: number;
    rainfall_exposure: number;
    terrain_vulnerability: number;
    historical_waterlogging: number;
  };
  weather_source_enabled: boolean;
  demo_mode: boolean;
}

export interface LocationSummary {
  id: number;
  code: string;
  name: string;
  district: string;
  street_address: string;
  asset_type: string;
  latitude: number;
  longitude: number;
  city_x: number;
  city_z: number;
  elevation_m: number | null;
  terrain_vulnerability: number | null;
  historical_waterlogging: number | null;
  status: string;
  is_synthetic: boolean;
  latest_priority_score: number | null;
  latest_priority_level: PriorityLevel | null;
  latest_blockage_class: string | null;
  latest_rainfall_exposure: number | null;
  open_tasks_count: number;
  inspections_count: number;
  data_completeness_pct: number | null;
}

export interface BoundingBox {
  label: string;
  confidence: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AIAnalysis {
  id: number;
  inspection_id: number;
  predicted_class: string;
  confidence: number;
  severity_score: number;
  explanation: string;
  bounding_boxes: BoundingBox[];
  suggested_action: string;
  inference_mode: "yolo_model" | "demo_fallback";
  model_version: string;
  is_uncertain: boolean;
  manual_override_class: string | null;
  manual_override_notes: string | null;
  reviewed_by_id: number | null;
  reviewed_at: string | null;
  analysed_at: string;
}

export interface Inspection {
  id: number;
  location_id: number;
  location_name: string;
  location_code: string;
  inspector_id: number;
  inspector_name: string;
  notes: string;
  status: string;
  is_synthetic: boolean;
  inspected_at: string;
  images: {
    id: number;
    file_path: string;
    original_filename: string;
    mime_type: string;
    file_size_bytes: number;
    width: number;
    height: number;
    uploaded_at: string;
  }[];
  analysis: AIAnalysis | null;
}

export interface RiskAssessment {
  id: number;
  location_id: number;
  location_code: string;
  location_name: string;
  district: string;
  latitude: number;
  longitude: number;
  priority_score: number;
  priority_level: PriorityLevel;
  blockage_severity: number | null;
  rainfall_exposure: number | null;
  terrain_vulnerability: number | null;
  historical_waterlogging: number | null;
  weights: Record<string, number>;
  data_completeness_pct: number;
  missing_inputs: string[];
  is_partial_data: boolean;
  reason: string;
  recommended_action: string;
  assessed_at: string;
}

export interface TaskComment {
  id: number;
  task_id: number;
  author_id: number;
  author_name: string;
  comment: string;
  created_at: string;
}

export interface MaintenanceTask {
  id: number;
  location_id: number;
  location_code: string;
  location_name: string;
  district: string;
  latitude: number;
  longitude: number;
  inspection_id: number | null;
  created_by_id: number;
  assigned_to_id: number | null;
  assigned_to_name: string | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: PriorityLevel;
  due_date: string | null;
  is_overdue: boolean;
  maintenance_notes: string;
  route_order: number | null;
  is_synthetic: boolean;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  comments: TaskComment[];
}

export interface VerificationRecord {
  id: number;
  task_id: number;
  task_title: string;
  location_id: number;
  location_name: string;
  location_code: string;
  submitted_by_id: number;
  submitted_by_name: string;
  before_image_path: string | null;
  after_image_path: string;
  visual_diff_score: number | null;
  visual_diff_summary: string;
  status: "Pending" | "Approved" | "Rejected";
  reviewer_id: number | null;
  reviewer_name: string | null;
  reviewer_comments: string;
  submitted_at: string;
  reviewed_at: string | null;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  severity: string;
  is_read: boolean;
  created_at: string;
}

export interface RouteStop {
  order: number;
  task_id: number;
  title: string;
  priority: PriorityLevel;
  location_code: string;
  location_name: string;
  latitude: number;
  longitude: number;
  leg_distance_km: number;
}
