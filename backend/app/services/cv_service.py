import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

from ..config import get_settings

settings = get_settings()

CLASS_RECOMMENDATIONS: Dict[str, str] = {
    "Clear drainage": "No immediate clearing required. Continue routine scheduled inspection.",
    "Leaf blockage": "Dispatch light clearing crew with rake/blower to remove organic surface debris.",
    "Plastic waste": "Dispatch sanitation crew to extract non-biodegradable litter and check downstream trap.",
    "Sediment accumulation": "Schedule vacuum/jetting truck to clear silt and compacted sediment buildup.",
    "Mixed blockage": "High-priority crew dispatch: clear mixed solid waste, organic matter, and inspect grate.",
    "Damaged grate": "Dispatch structural maintenance team with safety cones to repair or replace storm grate.",
    "Standing water": "Inspect surface inlet for sub-grate occlusion; deploy pump/jetting if water persists.",
    "Unknown / uncertain": "Flagged for human engineering review before dispatching field maintenance.",
}

SEVERITY_BASE: Dict[str, float] = {
    "Clear drainage": 8.0,
    "Leaf blockage": 54.0,
    "Plastic waste": 68.0,
    "Sediment accumulation": 62.0,
    "Mixed blockage": 84.0,
    "Damaged grate": 78.0,
    "Standing water": 74.0,
    "Unknown / uncertain": 50.0,
}


class DrainageCVService:
    """
    Modular Computer Vision inference service.
    - If YOLO_MODEL_PATH points to valid Ultralytics weights and `ultralytics` is installed,
      runs genuine YOLO inference (`inference_mode='yolo_model'`).
    - Otherwise runs a transparent OpenCV surface-feature demo fallback (`inference_mode='demo_fallback'`)
      that never uses filename heuristics and always flags its demo nature for human review.
    """

    def __init__(self) -> None:
        self._yolo_model = None
        self._yolo_loaded = False
        self._load_error: Optional[str] = None
        self._try_load_yolo()

    def _try_load_yolo(self) -> None:
        model_path = (settings.YOLO_MODEL_PATH or "").strip()
        if not model_path:
            return
        if not os.path.exists(model_path):
            self._load_error = f"YOLO_MODEL_PATH '{model_path}' not found on disk."
            return
        try:
            from ultralytics import YOLO  # type: ignore

            self._yolo_model = YOLO(model_path)
            self._yolo_loaded = True
        except Exception as exc:
            self._load_error = f"Failed to load YOLO model: {exc}"

    @property
    def status_info(self) -> Dict[str, Any]:
        return {
            "yolo_loaded": self._yolo_loaded,
            "inference_mode": "yolo_model" if self._yolo_loaded else "demo_fallback",
            "model_version": Path(settings.YOLO_MODEL_PATH).name if self._yolo_loaded else "opencv-surface-analyzer-demo-v1",
            "load_error": self._load_error,
        }

    def analyse_image(self, disk_path: str) -> Dict[str, Any]:
        if self._yolo_loaded and self._yolo_model is not None:
            return self._run_yolo(disk_path)
        return self._run_opencv_demo_fallback(disk_path)

    def _run_yolo(self, disk_path: str) -> Dict[str, Any]:
        results = self._yolo_model.predict(source=disk_path, conf=0.25, verbose=False)
        boxes: List[Dict[str, Any]] = []
        top_class = "Clear drainage"
        top_conf = 0.72
        if results and len(results[0].boxes) > 0:
            img_h, img_w = results[0].orig_shape
            names = results[0].names
            best_conf = -1.0
            for b in results[0].boxes:
                conf = float(b.conf[0])
                cls_id = int(b.cls[0])
                label = str(names.get(cls_id, "Unknown / uncertain"))
                x1, y1, x2, y2 = [float(v) for v in b.xyxy[0]]
                boxes.append({
                    "label": label,
                    "confidence": round(conf, 3),
                    "x": round(x1 / max(img_w, 1), 3),
                    "y": round(y1 / max(img_h, 1), 3),
                    "w": round((x2 - x1) / max(img_w, 1), 3),
                    "h": round((y2 - y1) / max(img_h, 1), 3),
                })
                if conf > best_conf:
                    best_conf = conf
                    top_class = label
                    top_conf = conf
        is_uncertain = top_conf < settings.CONFIDENCE_UNCERTAIN_THRESHOLD
        severity = SEVERITY_BASE.get(top_class, 55.0)
        return {
            "predicted_class": top_class if not is_uncertain else "Unknown / uncertain",
            "confidence": round(top_conf, 3),
            "severity_score": round(severity, 1),
            "explanation": f"YOLO inference detected '{top_class}' with {top_conf:.0%} confidence across {len(boxes)} region(s).",
            "bounding_boxes": boxes,
            "suggested_action": CLASS_RECOMMENDATIONS.get(top_class, CLASS_RECOMMENDATIONS["Unknown / uncertain"]),
            "inference_mode": "yolo_model",
            "model_version": Path(settings.YOLO_MODEL_PATH).name,
            "is_uncertain": is_uncertain,
        }

    def _run_opencv_demo_fallback(self, disk_path: str) -> Dict[str, Any]:
        img = cv2.imread(disk_path)
        if img is None:
            return {
                "predicted_class": "Unknown / uncertain",
                "confidence": 0.2,
                "severity_score": 50.0,
                "explanation": "DEMO FALLBACK: Image could not be decoded for pixel inspection; manual review required.",
                "bounding_boxes": [],
                "suggested_action": CLASS_RECOMMENDATIONS["Unknown / uncertain"],
                "inference_mode": "demo_fallback",
                "model_version": "opencv-surface-analyzer-demo-v1",
                "is_uncertain": True,
            }

        resized = cv2.resize(img, (320, 240))
        hsv = cv2.cvtColor(resized, cv2.COLOR_BGR2HSV)
        gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)

        h, s, v = cv2.split(hsv)
        total_px = float(resized.shape[0] * resized.shape[1])

        # Pixel-based surface indicators (no filename heuristics)
        # 1. Organic / leaf hues (warm yellow-green/brownish-green & autumn dry brown)
        leaf_mask = ((h >= 12) & (h <= 45) & (s >= 45) & (v >= 35) & (v <= 200))
        leaf_ratio = float(np.count_nonzero(leaf_mask)) / total_px

        # 2. High-saturation artificial colors (plastic wrappers, bottles, bags)
        plastic_mask = ((s >= 130) & (v >= 80) & ((h < 12) | (h > 45)))
        plastic_ratio = float(np.count_nonzero(plastic_mask)) / total_px

        # 3. Earthy silt / sediment tones (low-to-medium sat tan/ochre/mud)
        sediment_mask = ((h >= 10) & (h <= 28) & (s >= 25) & (s <= 115) & (v >= 60) & (v <= 190))
        sediment_ratio = float(np.count_nonzero(sediment_mask)) / total_px

        # 4. Dark/low-texture glossy pooling (standing water / deep shadow pooling)
        lap_var = cv2.Laplacian(gray, cv2.CV_64F)
        smooth_dark_mask = (v < 95) & (np.abs(lap_var) < 12)
        water_ratio = float(np.count_nonzero(smooth_dark_mask)) / total_px

        # 5. Structural edge density (clear metal grate bars show strong linear edges)
        edges = cv2.Canny(gray, 60, 160)
        edge_density = float(np.count_nonzero(edges)) / total_px

        # Score candidate classes transparently from observed visual surface indicators
        scores: Dict[str, float] = {
            "Leaf blockage": leaf_ratio * 2.2 + (0.08 if edge_density < 0.09 else 0.0),
            "Plastic waste": plastic_ratio * 2.8,
            "Sediment accumulation": sediment_ratio * 1.9 + (0.06 if edge_density < 0.08 else 0.0),
            "Standing water": water_ratio * 1.65,
            "Clear drainage": (0.38 if edge_density > 0.11 else 0.12) - (leaf_ratio + plastic_ratio + sediment_ratio) * 0.7,
        }

        active_issues = [
            k for k in ("Leaf blockage", "Plastic waste", "Sediment accumulation")
            if scores[k] > 0.24
        ]
        if len(active_issues) >= 2:
            scores["Mixed blockage"] = sum(scores[k] for k in active_issues) * 0.65

        # Broken/irregular structural check: very high local edge variance + asymmetric dark void
        if edge_density > 0.20 and water_ratio > 0.22:
            scores["Damaged grate"] = 0.45

        ranked = sorted(scores.items(), key=lambda x: x[1], reverse=True)
        best_cls, best_raw = ranked[0]
        second_raw = ranked[1][1] if len(ranked) > 1 else 0.0

        margin = max(0.0, best_raw - second_raw)
        confidence = float(np.clip(0.38 + best_raw * 0.42 + margin * 0.35, 0.28, 0.84))

        is_uncertain = confidence < settings.CONFIDENCE_UNCERTAIN_THRESHOLD or margin < 0.06
        final_class = best_cls if confidence >= 0.45 else "Unknown / uncertain"

        # Generate bounding boxes around strongest signal region using contour detection
        boxes: List[Dict[str, Any]] = []
        target_mask = {
            "Leaf blockage": leaf_mask,
            "Plastic waste": plastic_mask,
            "Sediment accumulation": sediment_mask,
            "Standing water": smooth_dark_mask,
        }.get(best_cls)

        if target_mask is not None:
            mask_u8 = (target_mask.astype(np.uint8)) * 255
            contours, _ = cv2.findContours(mask_u8, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            contours = sorted(contours, key=cv2.contourArea, reverse=True)[:3]
            for cnt in contours:
                area = cv2.contourArea(cnt)
                if area < 280:
                    continue
                x, y, w, h_box = cv2.boundingRect(cnt)
                boxes.append({
                    "label": f"{final_class} (surface region)",
                    "confidence": round(confidence, 2),
                    "x": round(x / 320.0, 3),
                    "y": round(y / 240.0, 3),
                    "w": round(w / 320.0, 3),
                    "h": round(h_box / 240.0, 3),
                })

        severity = SEVERITY_BASE.get(final_class, 50.0)
        if final_class != "Clear drainage":
            occlusion_est = min(1.0, (leaf_ratio + plastic_ratio + sediment_ratio + water_ratio * 0.5) * 1.4)
            severity = float(np.clip(severity * 0.75 + occlusion_est * 25.0, 15.0, 96.0))

        explanation = (
            f"DEMO MODE (OpenCV surface heuristic — no YOLO weights configured): "
            f"Measured organic/leaf pixels={leaf_ratio:.1%}, high-saturation debris={plastic_ratio:.1%}, "
            f"sediment-tone={sediment_ratio:.1%}, low-texture dark pooling={water_ratio:.1%}, edge density={edge_density:.1%}. "
            f"Surface indicators alone cannot verify underground pipe capacity; human review recommended."
        )

        return {
            "predicted_class": final_class,
            "confidence": round(confidence, 3),
            "severity_score": round(severity, 1),
            "explanation": explanation,
            "bounding_boxes": boxes,
            "suggested_action": CLASS_RECOMMENDATIONS.get(final_class, CLASS_RECOMMENDATIONS["Unknown / uncertain"]),
            "inference_mode": "demo_fallback",
            "model_version": "opencv-surface-analyzer-demo-v1",
            "is_uncertain": is_uncertain,
        }


def compute_visual_diff(before_disk_path: Optional[str], after_disk_path: str) -> Tuple[Optional[float], str]:
    """
    Compute real pixel/structural surface difference between before and after images.
    Explicitly states that visual diff only measures surface appearance changes.
    """
    if not before_disk_path or not os.path.exists(before_disk_path) or not os.path.exists(after_disk_path):
        return None, "Before-image unavailable on disk for automated pixel comparison; manual side-by-side review required."

    img_a = cv2.imread(before_disk_path)
    img_b = cv2.imread(after_disk_path)
    if img_a is None or img_b is None:
        return None, "One or both images could not be decoded for comparison."

    a = cv2.resize(img_a, (320, 240))
    b = cv2.resize(img_b, (320, 240))

    diff = cv2.absdiff(a, b)
    gray_diff = cv2.cvtColor(diff, cv2.COLOR_BGR2GRAY)
    changed_ratio = float(np.count_nonzero(gray_diff > 28)) / float(gray_diff.size)
    mean_delta = float(np.mean(gray_diff)) / 255.0

    # Compare edge structure recovery (more clear grate edges in 'after' vs 'before')
    edges_a = float(np.count_nonzero(cv2.Canny(cv2.cvtColor(a, cv2.COLOR_BGR2GRAY), 60, 160))) / float(gray_diff.size)
    edges_b = float(np.count_nonzero(cv2.Canny(cv2.cvtColor(b, cv2.COLOR_BGR2GRAY), 60, 160))) / float(gray_diff.size)
    edge_delta = edges_b - edges_a

    score = round(float(np.clip((changed_ratio * 0.7 + mean_delta * 0.3) * 100.0, 0.0, 100.0)), 1)
    summary = (
        f"Automated OpenCV surface diff measured {score:.1f}% visual change "
        f"({changed_ratio:.1%} pixels shifted >28 intensity; grate/edge clarity delta {edge_delta:+.1%}). "
        f"Note: Visual verification confirms visible surface changes only, not underground hydraulic performance."
    )
    return score, summary


cv_service = DrainageCVService()
