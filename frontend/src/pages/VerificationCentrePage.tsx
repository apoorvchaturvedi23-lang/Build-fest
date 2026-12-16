import React, { useEffect, useState } from "react";
import { CheckCircle2, Clock, Columns, RotateCcw, SlidersHorizontal, Upload, XCircle } from "lucide-react";
import { api } from "../api/client";
import { AIBadge, InfoBanner, StatusBadge } from "../components/Badges";
import { Button, Card, EmptyState, FilterChip, inputClassName } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import type { MaintenanceTask, VerificationRecord } from "../types";

export function VerificationCentrePage({ initialStatusFilter = "" }: { initialStatusFilter?: string }) {
  const { user } = useAuth();
  const { notify } = useToast();
  const [records, setRecords] = useState<VerificationRecord[]>([]);
  const [tasks, setTasks] = useState<MaintenanceTask[]>([]);
  const [active, setActive] = useState<VerificationRecord | null>(null);
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);

  const [compareMode, setCompareMode] = useState<"slider" | "side">("slider");
  const [sliderPct, setSliderPct] = useState(50);

  // Submit verification form
  const [taskId, setTaskId] = useState<number>(0);
  const [afterFile, setAfterFile] = useState<File | null>(null);
  const [submitNotes, setSubmitNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Reviewer decision
  const [reviewComments, setReviewComments] = useState("");
  const [deciding, setDeciding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  const loadAll = async () => {
    try {
      const [vList, tList] = await Promise.all([
        api.get<VerificationRecord[]>("/verification"),
        api.get<MaintenanceTask[]>("/tasks"),
      ]);
      setRecords(vList);
      setTasks(tList);
      if (vList.length > 0 && !active) {
        const firstMatch = initialStatusFilter ? vList.find((v) => v.status === initialStatusFilter) : vList[0];
        setActive(firstMatch || vList[0]);
      }
      const eligible = tList.filter((t) =>
        ["Completed", "In Progress", "Assigned", "Verification Pending", "Reopened"].includes(t.status)
      );
      if (eligible.length > 0 && !taskId) setTaskId(eligible[0].id);
      else if (tList.length > 0 && !taskId) setTaskId(tList[0].id);
    } catch (err: any) {
      setError(err.message || "Failed to load verification records.");
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const loadSampleClear = async () => {
    try {
      const resp = await fetch("/uploads/samples/sample_clear.png");
      const blob = await resp.blob();
      setAfterFile(new File([blob], "after_clear_sample.png", { type: "image/png" }));
      notify("Loaded sample cleared grate image.", "info");
    } catch {
      setError("Could not load sample after-photo.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskId || !afterFile) {
      setError("Select a maintenance task and upload an after-maintenance photograph.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("task_id", String(taskId));
      fd.append("notes", submitNotes);
      fd.append("after_image", afterFile);

      const created = await api.post<VerificationRecord>("/verification", fd);
      setRecords((prev) => [created, ...prev]);
      setActive(created);
      setAfterFile(null);
      setSubmitNotes("");
      notify(`Verification #${created.id} submitted with OpenCV visual diff.`, "success");
    } catch (err: any) {
      setError(err.message || "Failed to submit verification.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (statusVal: "Approved" | "Rejected", actionLabel: string) => {
    if (!active) return;
    setDeciding(true);
    setError(null);
    try {
      const updated = await api.patch<VerificationRecord>(`/verification/${active.id}`, {
        status: statusVal,
        reviewer_comments:
          reviewComments || (actionLabel === "Reopened" ? "Reopened during QA verification review." : ""),
      });
      setActive(updated);
      setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setReviewComments("");
      notify(
        `Verification #${updated.id} ${actionLabel}. Linked task updated.`,
        statusVal === "Approved" ? "success" : "warning"
      );
    } catch (err: any) {
      setError(err.message || "Decision failed.");
      notify(err.message || "Decision failed", "error");
    } finally {
      setDeciding(false);
    }
  };

  const canReview = user && ["administrator", "reviewer", "maintenance_supervisor"].includes(user.role);
  const filteredRecords = statusFilter ? records.filter((r) => r.status === statusFilter) : records;

  return (
    <div className="space-y-6">
      <InfoBanner
        tone="warning"
        title="Scope of Visual Verification"
        message="Before-and-after image comparison and automated OpenCV visual diff confirm visible surface clearing only—visual improvement is never treated as proof of underground hydraulic performance."
      />

      {error && <InfoBanner tone="error" message={error} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Submit After-Maintenance Photo */}
        <Card className="p-5 lg:col-span-4">
          <form onSubmit={handleSubmit} className="space-y-4">
            <h3 className="border-b border-[#24364B] pb-3 text-sm font-semibold text-[#F1F5F9]">
              Upload After-Maintenance Photo
            </h3>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#94A3B8]">Linked Maintenance Task</label>
              <select
                value={taskId}
                onChange={(e) => setTaskId(Number(e.target.value))}
                className={inputClassName}
              >
                {tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    #{t.id} [{t.location_code}] {t.title} ({t.status})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#24364B] bg-[#0B1424] px-4 py-5 text-center transition hover:border-[#22D3EE]">
                <Upload className="h-5 w-5 text-[#22D3EE]" />
                <span className="mt-2 text-xs text-[#F1F5F9]">
                  {afterFile ? afterFile.name : "Upload after-maintenance photograph"}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => setAfterFile(e.target.files?.[0] || null)}
                />
              </label>
              <Button type="button" variant="secondary" size="sm" onClick={loadSampleClear} className="mt-2">
                Load Sample Cleared Grate
              </Button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#94A3B8]">Crew Completion Notes</label>
              <textarea
                rows={2}
                value={submitNotes}
                onChange={(e) => setSubmitNotes(e.target.value)}
                placeholder="Surface debris cleared and bagged..."
                className={inputClassName}
              />
            </div>

            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? "Computing Visual Diff..." : "Submit for Verification"}
            </Button>
          </form>
        </Card>

        {/* Before/After Comparison, Reviewer Decision & Timeline */}
        <Card className="space-y-4 p-5 lg:col-span-8">
          {active ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24364B] pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#22D3EE]">
                      VERIFICATION #{active.id} · {active.location_code}
                    </span>
                    <StatusBadge status={active.status} />
                  </div>
                  <h3 className="mt-1 text-base font-semibold text-[#F1F5F9]">{active.task_title}</h3>
                </div>

                <div className="flex overflow-hidden rounded-lg border border-[#24364B]">
                  <button
                    type="button"
                    onClick={() => setCompareMode("slider")}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs ${
                      compareMode === "slider" ? "bg-[#22D3EE]/15 text-[#22D3EE]" : "bg-[#0B1424] text-[#94A3B8]"
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" /> Split Slider
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareMode("side")}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs ${
                      compareMode === "side" ? "bg-[#22D3EE]/15 text-[#22D3EE]" : "bg-[#0B1424] text-[#94A3B8]"
                    }`}
                  >
                    <Columns className="h-3.5 w-3.5" /> Side-by-Side
                  </button>
                </div>
              </div>

              {compareMode === "slider" && active.before_image_path ? (
                <div className="space-y-2">
                  <div className="relative h-72 w-full overflow-hidden rounded-xl border border-[#24364B] bg-[#080F1D]">
                    <img
                      src={active.after_image_path}
                      alt="After maintenance"
                      className="h-full w-full object-contain"
                    />
                    <div
                      className="absolute inset-0 overflow-hidden"
                      style={{ clipPath: `inset(0 ${100 - sliderPct}% 0 0)` }}
                    >
                      <img
                        src={active.before_image_path}
                        alt="Before maintenance"
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div
                      className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-[#22D3EE]"
                      style={{ left: `${sliderPct}%` }}
                    />
                    <span className="absolute left-2 top-2 rounded bg-[#080F1D]/85 px-2 py-0.5 text-[10px] font-semibold text-[#FBBF24]">
                      BEFORE
                    </span>
                    <span className="absolute right-2 top-2 rounded bg-[#080F1D]/85 px-2 py-0.5 text-[10px] font-semibold text-[#34D399]">
                      AFTER
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={sliderPct}
                    onChange={(e) => setSliderPct(Number(e.target.value))}
                    className="w-full accent-[#22D3EE]"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#24364B] bg-[#080F1D] p-2">
                    <div className="mb-1 text-[11px] font-semibold text-[#FBBF24]">BEFORE INTERVENTION</div>
                    {active.before_image_path ? (
                      <img src={active.before_image_path} alt="Before" className="h-56 w-full object-contain" />
                    ) : (
                      <div className="flex h-56 items-center justify-center text-xs text-[#64748B]">
                        No linked before-photo
                      </div>
                    )}
                  </div>
                  <div className="rounded-xl border border-[#24364B] bg-[#080F1D] p-2">
                    <div className="mb-1 text-[11px] font-semibold text-[#34D399]">AFTER INTERVENTION</div>
                    <img src={active.after_image_path} alt="After" className="h-56 w-full object-contain" />
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-[#A78BFA]/35 bg-[#0B1424] p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 font-semibold text-[#F1F5F9]">
                    <AIBadge label="OpenCV Surface Diff" />
                  </span>
                  <span className="font-mono font-bold text-[#A78BFA]">
                    {active.visual_diff_score !== null ? `${active.visual_diff_score.toFixed(1)}% visual change` : "N/A"}
                  </span>
                </div>
                <p className="mt-1 text-[#94A3B8]">{active.visual_diff_summary}</p>
              </div>

              {/* Verification Timeline */}
              <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#24364B] bg-[#0B1424] p-3 text-xs sm:grid-cols-2">
                <div className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-[#22D3EE]" />
                  <div>
                    <div className="text-[#94A3B8]">Submitted by {active.submitted_by_name}</div>
                    <div className="font-mono text-[10px] text-[#64748B]">
                      {new Date(active.submitted_at).toLocaleString()}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className={`h-3.5 w-3.5 ${active.reviewed_at ? "text-[#34D399]" : "text-[#64748B]"}`} />
                  <div>
                    <div className="text-[#94A3B8]">
                      {active.reviewer_name ? `Reviewed by ${active.reviewer_name}` : "Awaiting QA Reviewer"}
                    </div>
                    <div className="font-mono text-[10px] text-[#64748B]">
                      {active.reviewed_at ? new Date(active.reviewed_at).toLocaleString() : "Pending decision"}
                    </div>
                  </div>
                </div>
              </div>

              {/* Reviewer Actions: Approve, Reject, Reopen */}
              <div className="rounded-xl border border-[#24364B] bg-[#0B1424] p-4">
                <div className="mb-2 text-xs font-semibold text-[#F1F5F9]">QA Reviewer Actions</div>
                {canReview ? (
                  <div className="space-y-3">
                    <textarea
                      rows={2}
                      value={reviewComments}
                      onChange={(e) => setReviewComments(e.target.value)}
                      placeholder="Reviewer observations (visible surface clearance, follow-up action)..."
                      className={inputClassName}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="success"
                        size="sm"
                        disabled={deciding}
                        onClick={() => handleDecision("Approved", "Approved")}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve Verification
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={deciding}
                        onClick={() => handleDecision("Rejected", "Rejected")}
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={deciding}
                        onClick={() => handleDecision("Rejected", "Reopened")}
                      >
                        <RotateCcw className="h-3.5 w-3.5 text-[#FBBF24]" /> Reopen Task
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-[#FBBF24]">
                    Role &lsquo;{user?.role}&rsquo; can submit photos, but Approve / Reject / Reopen requires Reviewer, Maintenance Supervisor, or Administrator permissions.
                  </div>
                )}
              </div>
            </>
          ) : (
            <EmptyState
              icon={<CheckCircle2 className="h-5 w-5" />}
              title="No Verification Selected"
              description="Submit an after-maintenance photograph or pick a record from the audit table below."
            />
          )}
        </Card>
      </div>

      {/* Audit Trail */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#F1F5F9]">
            Verification Audit Trail ({filteredRecords.length})
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {["", "Pending", "Approved", "Rejected"].map((st) => (
              <FilterChip key={st || "all"} active={statusFilter === st} onClick={() => setStatusFilter(st)}>
                {st || "All"}
              </FilterChip>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#24364B] text-[#64748B]">
              <tr>
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Asset & Task</th>
                <th className="py-2 pr-3">Submitted By</th>
                <th className="py-2 pr-3">Visual Diff</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Reviewer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#24364B]/70">
              {filteredRecords.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => setActive(r)}
                  className={`cursor-pointer hover:bg-[#1C2B40] ${active?.id === r.id ? "bg-[#16243A]" : ""}`}
                >
                  <td className="py-2.5 pr-3 font-mono text-[#22D3EE]">#{r.id}</td>
                  <td className="py-2.5 pr-3">
                    <span className="font-mono text-[#94A3B8]">{r.location_code}</span> · {r.task_title}
                  </td>
                  <td className="py-2.5 pr-3 text-[#94A3B8]">{r.submitted_by_name}</td>
                  <td className="py-2.5 pr-3 font-mono text-[#A78BFA]">{r.visual_diff_score ?? "—"}%</td>
                  <td className="py-2.5 pr-3">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="py-2.5 text-[#64748B]">{r.reviewer_name || "Awaiting review"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
