import React, { useEffect, useState } from "react";
import { AlertCircle, Camera, Check, FileCheck2, RefreshCw, Sparkles, Upload, Wrench } from "lucide-react";
import { api } from "../api/client";
import { AIBadge, InfoBanner, SyntheticBadge } from "../components/Badges";
import { Button, Card, EmptyState, inputClassName } from "../components/ui";
import { useToast } from "../context/ToastContext";
import type { Inspection, LocationSummary, PageKey } from "../types";

const CLASSES = [
  "Clear drainage",
  "Leaf blockage",
  "Plastic waste",
  "Sediment accumulation",
  "Mixed blockage",
  "Damaged grate",
  "Standing water",
  "Unknown / uncertain",
];

const SAMPLE_FILES = [
  { label: "Leaf Blockage", url: "/uploads/samples/sample_leaf_blockage.png", name: "sample_leaf_blockage.png" },
  { label: "Plastic Waste", url: "/uploads/samples/sample_plastic_waste.png", name: "sample_plastic_waste.png" },
  { label: "Sediment", url: "/uploads/samples/sample_sediment.png", name: "sample_sediment.png" },
  { label: "Standing Water", url: "/uploads/samples/sample_standing_water.png", name: "sample_standing_water.png" },
  { label: "Clear Grate", url: "/uploads/samples/sample_clear.png", name: "sample_clear.png" },
];

const PIPELINE_STEPS = [
  "Image Uploaded",
  "Processing",
  "Detection",
  "Severity Assessment",
  "Results",
  "Saved",
];

export function AIInspectionPage({
  selectedLocationId,
  onSelectLocation,
  onNavigate,
}: {
  selectedLocationId: number | null;
  onSelectLocation: (id: number) => void;
  onNavigate: (page: PageKey) => void;
}) {
  const { notify } = useToast();
  const [locations, setLocations] = useState<LocationSummary[]>([]);
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [activeInspection, setActiveInspection] = useState<Inspection | null>(null);
  const [cvStatus, setCvStatus] = useState<{ inference_mode: string; model_version: string } | null>(null);

  const [locationId, setLocationId] = useState<number>(selectedLocationId || 1);
  const [historyFilterLoc, setHistoryFilterLoc] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [pipelineStep, setPipelineStep] = useState<number>(-1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [overrideClass, setOverrideClass] = useState("Plastic waste");
  const [overrideNotes, setOverrideNotes] = useState("");
  const [savingOverride, setSavingOverride] = useState(false);

  const loadData = async () => {
    try {
      const [locs, insps, status] = await Promise.all([
        api.get<LocationSummary[]>("/locations"),
        api.get<Inspection[]>("/inspections"),
        api.get<{ inference_mode: string; model_version: string }>("/inspections/cv-status"),
      ]);
      setLocations(locs);
      setInspections(insps);
      setCvStatus(status);
      if (selectedLocationId) {
        setLocationId(selectedLocationId);
      } else if (locs.length > 0) {
        setLocationId(locs[0].id);
      }
      if (!activeInspection && insps.length > 0) {
        setActiveInspection(insps[0]);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load inspections.");
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (selectedLocationId) setLocationId(selectedLocationId);
  }, [selectedLocationId]);

  const handleFileChange = (chosen: File | null) => {
    setFile(chosen);
    setError(null);
    if (chosen) {
      setPreviewUrl(URL.createObjectURL(chosen));
      setPipelineStep(0);
    } else {
      setPreviewUrl(null);
      setPipelineStep(-1);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) handleFileChange(dropped);
  };

  const loadSampleIntoUpload = async (url: string, filename: string) => {
    try {
      const resp = await fetch(url);
      const blob = await resp.blob();
      const sampleFile = new File([blob], filename, { type: blob.type || "image/png" });
      handleFileChange(sampleFile);
      notify(`Loaded sample image '${filename}'`, "info");
    } catch {
      setError("Could not load sample image into uploader.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError("Please select, drop, or load a drainage photograph before running inspection.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setPipelineStep(1);

    const t1 = setTimeout(() => setPipelineStep(2), 180);
    const t2 = setTimeout(() => setPipelineStep(3), 360);

    try {
      const fd = new FormData();
      fd.append("location_id", String(locationId));
      fd.append("notes", notes);
      fd.append("run_analysis", "true");
      fd.append("image", file);

      const created = await api.post<Inspection>("/inspections", fd);
      clearTimeout(t1);
      clearTimeout(t2);
      setPipelineStep(4);
      setTimeout(() => setPipelineStep(5), 180);

      setActiveInspection(created);
      setInspections((prev) => [created, ...prev]);
      setNotes("");
      setFile(null);
      setPreviewUrl(null);
      onSelectLocation(locationId);
      notify(`Inspection #${created.id} analysed and persisted for ${created.location_code}.`, "ai", "CV Analysis Complete");
    } catch (err: any) {
      clearTimeout(t1);
      clearTimeout(t2);
      setPipelineStep(-1);
      setError(err.message || "Inspection submission failed.");
      notify(err.message || "Inspection failed", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeInspection) return;
    setSavingOverride(true);
    setError(null);
    try {
      const updated = await api.post<Inspection>(`/inspections/${activeInspection.id}/override`, {
        manual_override_class: overrideClass,
        manual_override_notes: overrideNotes,
      });
      setActiveInspection(updated);
      setInspections((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      setOverrideNotes("");
      notify(`Human override saved (${overrideClass}). Priority score updated.`, "success", "Human Correction Saved");
    } catch (err: any) {
      setError(err.message || "Failed to save manual correction.");
    } finally {
      setSavingOverride(false);
    }
  };

  const reRunAnalysis = async (id: number) => {
    setError(null);
    try {
      const updated = await api.post<Inspection>(`/inspections/${id}/analyse`, {});
      setActiveInspection(updated);
      setInspections((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      notify(`Re-ran CV surface analysis for Inspection #${id}.`, "ai");
    } catch (err: any) {
      setError(err.message || "Re-analysis failed.");
    }
  };

  const analysis = activeInspection?.analysis;
  const visibleInspections = historyFilterLoc
    ? inspections.filter((i) => String(i.location_id) === historyFilterLoc)
    : inspections;

  return (
    <div className="space-y-6">
      {cvStatus && (
        <InfoBanner
          tone={cvStatus.inference_mode === "yolo_model" ? "ai" : "warning"}
          title={
            cvStatus.inference_mode === "yolo_model"
              ? `Active YOLO Model: ${cvStatus.model_version}`
              : `DEMO ANALYSIS Mode (${cvStatus.model_version})`
          }
          message={
            cvStatus.inference_mode === "yolo_model"
              ? "Pretrained YOLO weights loaded for surface drainage classification."
              : "No pretrained YOLO checkpoint configured in YOLO_MODEL_PATH. Running real OpenCV surface pixel/edge feature inspection as an explicitly-labelled DEMO ANALYSIS fallback. Human review and manual correction are persisted."
          }
        />
      )}

      {error && <InfoBanner tone="error" message={error} />}

      {/* Analysis Pipeline Progress Bar */}
      {pipelineStep >= 0 && (
        <Card className="p-4">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#A78BFA]">
              <Sparkles className="h-3.5 w-3.5" /> Inspection Analysis Pipeline
            </span>
            <span className="font-mono text-[11px] text-[#94A3B8]">
              {PIPELINE_STEPS[pipelineStep]}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {PIPELINE_STEPS.map((step, idx) => {
              const done = idx <= pipelineStep;
              return (
                <div
                  key={step}
                  className={`rounded-lg border px-2 py-1.5 text-center text-[11px] font-medium transition ${
                    done
                      ? idx === 5
                        ? "border-[#34D399]/50 bg-[#34D399]/15 text-[#34D399]"
                        : "border-[#A78BFA]/50 bg-[#A78BFA]/15 text-[#A78BFA]"
                      : "border-[#24364B] bg-[#0B1424] text-[#64748B]"
                  }`}
                >
                  {step}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Drag & Drop Upload */}
        <Card className="p-5 lg:col-span-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex items-center justify-between border-b border-[#24364B] pb-3">
              <h3 className="text-sm font-semibold text-[#F1F5F9]">New Surface Inspection</h3>
              <Camera className="h-4 w-4 text-[#22D3EE]" />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#94A3B8]">Select Drainage Asset</label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(Number(e.target.value))}
                className={inputClassName}
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} — {l.name} ({l.district})
                  </option>
                ))}
              </select>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
            >
              <label className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
                Surface Photograph (Drag & Drop or Browse · JPEG, PNG, WebP)
              </label>
              <label
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition ${
                  dragOver
                    ? "border-[#22D3EE] bg-[#22D3EE]/10"
                    : "border-[#24364B] bg-[#0B1424] hover:border-[#22D3EE]/60"
                }`}
              >
                <Upload className="h-6 w-6 text-[#22D3EE]" />
                <span className="mt-2 text-xs font-medium text-[#F1F5F9]">
                  {file ? file.name : "Drop drainage photo here or click to browse"}
                </span>
                <span className="mt-1 text-[11px] text-[#64748B]">Max 10 MB · Verified by Pillow image decoder</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                />
              </label>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[#64748B]">Load Sample Grate Photo:</div>
              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_FILES.map((s) => (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => loadSampleIntoUpload(s.url, s.name)}
                    className="rounded-md border border-[#24364B] bg-[#0B1424] px-2.5 py-1 text-[11px] text-[#94A3B8] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE]"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {previewUrl && (
              <div className="overflow-hidden rounded-xl border border-[#24364B] bg-[#080F1D]">
                <img src={previewUrl} alt="Upload preview" className="max-h-48 w-full object-contain" />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#94A3B8]">Inspector Notes</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Surface debris observations, traffic access, safety notes..."
                className={inputClassName}
              />
            </div>

            <Button type="submit" disabled={submitting} className="w-full py-2.5">
              {submitting ? "Running Analysis Pipeline..." : "Upload, Analyse & Save Inspection"}
            </Button>
          </form>
        </Card>

        {/* Right: AI Analysis Result & Human Correction */}
        <Card className="space-y-4 p-5 lg:col-span-7">
          {activeInspection ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24364B] pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#22D3EE]">
                      INSPECTION #{activeInspection.id}
                    </span>
                    <span className="text-xs text-[#94A3B8]">· {activeInspection.location_code}</span>
                    {analysis && (
                      <AIBadge label={analysis.inference_mode === "yolo_model" ? "YOLO Detection" : "DEMO ANALYSIS"} />
                    )}
                    {activeInspection.is_synthetic && <SyntheticBadge />}
                  </div>
                  <h3 className="mt-1 text-base font-semibold text-[#F1F5F9]">
                    {activeInspection.location_name}
                  </h3>
                </div>

                <div className="flex items-center gap-2">
                  <Button variant="ai" size="sm" onClick={() => reRunAnalysis(activeInspection.id)}>
                    <RefreshCw className="h-3.5 w-3.5" /> Re-run CV
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      onSelectLocation(activeInspection.location_id);
                      onNavigate("maintenance");
                    }}
                  >
                    <Wrench className="h-3.5 w-3.5 text-[#22D3EE]" /> Create Task
                  </Button>
                </div>
              </div>

              {activeInspection.images[0] && (
                <div className="relative overflow-hidden rounded-xl border border-[#24364B] bg-[#080F1D]">
                  <img
                    src={activeInspection.images[0].file_path}
                    alt="Inspected drain"
                    className="max-h-72 w-full object-contain"
                  />
                  {analysis?.bounding_boxes?.map((b, idx) => (
                    <div
                      key={idx}
                      style={{
                        left: `${b.x * 100}%`,
                        top: `${b.y * 100}%`,
                        width: `${b.w * 100}%`,
                        height: `${b.h * 100}%`,
                      }}
                      className="pointer-events-none absolute border-2 border-[#A78BFA] bg-[#A78BFA]/15"
                    >
                      <span className="absolute -top-5 left-0 whitespace-nowrap rounded bg-[#A78BFA] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#080F1D]">
                        {b.label} {(b.confidence * 100).toFixed(0)}%
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {analysis && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="cmd-panel-subtle rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B]">
                        {analysis.manual_override_class ? "Human-Verified Class" : "Detected Class"}
                      </div>
                      <div className="mt-1 text-sm font-bold text-[#F1F5F9]">
                        {analysis.manual_override_class || analysis.predicted_class}
                      </div>
                      {analysis.manual_override_class && (
                        <div className="mt-0.5 text-[10px] text-[#34D399]">
                          Human corrected (was {analysis.predicted_class})
                        </div>
                      )}
                    </div>
                    <div className="cmd-panel-subtle rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B]">Model Confidence</div>
                      <div className="mt-1 font-mono text-sm font-bold text-[#A78BFA]">
                        {(analysis.confidence * 100).toFixed(1)}%
                      </div>
                      {analysis.is_uncertain && (
                        <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-[#FBBF24]">
                          <AlertCircle className="h-3 w-3" /> Uncertain — Review
                        </div>
                      )}
                    </div>
                    <div className="cmd-panel-subtle rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B]">Severity Estimate</div>
                      <div className="mt-1 font-mono text-sm font-bold text-[#FBBF24]">
                        {analysis.severity_score.toFixed(1)} / 100
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[#64748B]">{analysis.inference_mode}</div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#A78BFA]/30 bg-[#0B1424] p-3.5 text-xs">
                    <div className="font-semibold text-[#A78BFA]">Detection Explanation</div>
                    <p className="mt-1 leading-relaxed text-[#94A3B8]">{analysis.explanation}</p>
                    <div className="mt-2 font-semibold text-[#22D3EE]">Suggested Inspection Action</div>
                    <p className="mt-0.5 text-[#F1F5F9]">{analysis.suggested_action}</p>
                  </div>

                  {/* Human Correction */}
                  <form onSubmit={handleOverride} className="rounded-xl border border-[#24364B] bg-[#0B1424] p-3.5">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F9]">
                      <FileCheck2 className="h-3.5 w-3.5 text-[#34D399]" />
                      Human Review & Classification Correction
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <select
                        value={overrideClass}
                        onChange={(e) => setOverrideClass(e.target.value)}
                        className={inputClassName}
                      >
                        {CLASSES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={overrideNotes}
                        onChange={(e) => setOverrideNotes(e.target.value)}
                        placeholder="Reviewer correction rationale..."
                        className={`${inputClassName} sm:col-span-2`}
                      />
                    </div>
                    <Button type="submit" variant="success" size="sm" disabled={savingOverride} className="mt-2.5">
                      <Check className="h-3.5 w-3.5" />
                      {savingOverride ? "Saving Correction..." : "Apply Human Correction"}
                    </Button>
                  </form>
                </div>
              )}
            </>
          ) : (
            <EmptyState
              icon={<Camera className="h-5 w-5" />}
              title="No Inspection Selected"
              description="Upload a drainage photograph or choose a record from the history table below."
            />
          )}
        </Card>
      </div>

      {/* Inspection History Table */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#F1F5F9]">
            Inspection History ({visibleInspections.length})
          </h3>
          <select
            value={historyFilterLoc}
            onChange={(e) => setHistoryFilterLoc(e.target.value)}
            className={`${inputClassName} w-auto`}
          >
            <option value="">All Assets</option>
            {locations.map((l) => (
              <option key={l.id} value={String(l.id)}>
                {l.code} — {l.name}
              </option>
            ))}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#24364B] text-[#64748B]">
              <tr>
                <th className="py-2 pr-4">ID</th>
                <th className="py-2 pr-4">Asset</th>
                <th className="py-2 pr-4">Condition</th>
                <th className="py-2 pr-4">Confidence</th>
                <th className="py-2 pr-4">Mode</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#24364B]/70">
              {visibleInspections.map((insp) => {
                const effClass = insp.analysis?.manual_override_class || insp.analysis?.predicted_class || "Pending";
                return (
                  <tr
                    key={insp.id}
                    onClick={() => setActiveInspection(insp)}
                    className={`cursor-pointer transition hover:bg-[#1C2B40] ${
                      activeInspection?.id === insp.id ? "bg-[#16243A]" : ""
                    }`}
                  >
                    <td className="py-2.5 pr-4 font-mono text-[#22D3EE]">#{insp.id}</td>
                    <td className="py-2.5 pr-4">
                      <div className="font-medium text-[#F1F5F9]">{insp.location_code}</div>
                      <div className="text-[11px] text-[#94A3B8]">{insp.location_name}</div>
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-[#F1F5F9]">{effClass}</td>
                    <td className="py-2.5 pr-4 font-mono text-[#A78BFA]">
                      {insp.analysis ? `${(insp.analysis.confidence * 100).toFixed(0)}%` : "-"}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[11px] text-[#94A3B8]">
                      {insp.analysis?.inference_mode || "-"}
                    </td>
                    <td className="py-2.5 pr-4 text-[#94A3B8]">{insp.status}</td>
                    <td className="py-2.5 text-[#64748B]">{new Date(insp.inspected_at).toLocaleString()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
