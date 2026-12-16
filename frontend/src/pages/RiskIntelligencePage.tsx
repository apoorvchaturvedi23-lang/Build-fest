import React, { useEffect, useState } from "react";
import { AlertTriangle, ArrowUpDown, Calculator, Camera, Plus, RefreshCw, Search, ShieldAlert } from "lucide-react";
import { api } from "../api/client";
import { InfoBanner, PriorityBadge } from "../components/Badges";
import { LeafletMap } from "../components/LeafletMap";
import { Button, Card, EmptyState, FilterChip, inputClassName, Modal } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import type { LocationSummary, PageKey, PriorityLevel, RiskAssessment } from "../types";

export function RiskIntelligencePage({
  selectedLocationId,
  initialPriorityFilter = "",
  onSelectLocation,
  onNavigate,
}: {
  selectedLocationId: number | null;
  initialPriorityFilter?: string;
  onSelectLocation: (id: number) => void;
  onNavigate: (page: PageKey) => void;
}) {
  const { user } = useAuth();
  const { notify } = useToast();
  const [risks, setRisks] = useState<RiskAssessment[]>([]);
  const [locations, setLocations] = useState<LocationSummary[]>([]);

  const [search, setSearch] = useState("");
  const [districtFilter, setDistrictFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState(initialPriorityFilter);
  const [sortBy, setSortBy] = useState<"score" | "completeness" | "code">("score");
  const [sortAsc, setSortAsc] = useState(false);

  const [loading, setLoading] = useState(true);
  const [recalculating, setRecalculating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create task modal
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDesc, setTaskDesc] = useState("");
  const [taskPriority, setTaskPriority] = useState<PriorityLevel>("High");
  const [creatingTask, setCreatingTask] = useState(false);

  useEffect(() => {
    setPriorityFilter(initialPriorityFilter);
  }, [initialPriorityFilter]);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [rList, lList] = await Promise.all([
        api.get<RiskAssessment[]>("/risk/locations"),
        api.get<LocationSummary[]>("/locations"),
      ]);
      setRisks(rList);
      setLocations(lList);
      if (!selectedLocationId && rList.length > 0) {
        onSelectLocation(rList[0].location_id);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load risk intelligence.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleRecalculate = async () => {
    setRecalculating(true);
    setError(null);
    try {
      const updated = await api.post<RiskAssessment[]>("/risk/recalculate", {});
      setRisks(updated);
      const lList = await api.get<LocationSummary[]>("/locations");
      setLocations(lList);
      notify("Recalculated Maintenance Priority Scores across all locations.", "success");
    } catch (err: any) {
      setError(err.message || "Recalculation failed.");
    } finally {
      setRecalculating(false);
    }
  };

  const districts = Array.from(new Set(risks.map((r) => r.district))).sort();

  const filtered = risks.filter((r) => {
    if (priorityFilter && r.priority_level !== priorityFilter) return false;
    if (districtFilter && r.district !== districtFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (
        !r.location_code.toLowerCase().includes(q) &&
        !r.location_name.toLowerCase().includes(q) &&
        !r.district.toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    let cmp = 0;
    if (sortBy === "score") cmp = a.priority_score - b.priority_score;
    else if (sortBy === "completeness") cmp = a.data_completeness_pct - b.data_completeness_pct;
    else cmp = a.location_code.localeCompare(b.location_code);
    return sortAsc ? cmp : -cmp;
  });

  const active =
    sorted.find((r) => r.location_id === selectedLocationId) ||
    risks.find((r) => r.location_id === selectedLocationId) ||
    sorted[0] ||
    null;

  const activeWeights = active?.weights || {
    blockage_severity: 0.35,
    rainfall_exposure: 0.3,
    terrain_vulnerability: 0.2,
    historical_waterlogging: 0.15,
  };

  const canRecalculate =
    user && ["administrator", "municipal_operator", "maintenance_supervisor"].includes(user.role);

  const openTaskModal = () => {
    if (!active) return;
    setTaskTitle(`Preventive clearing at ${active.location_code} (${active.location_name})`);
    setTaskDesc(active.recommended_action);
    setTaskPriority(active.priority_level);
    setTaskModalOpen(true);
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active) return;
    setCreatingTask(true);
    try {
      const created = await api.post<any>("/tasks", {
        location_id: active.location_id,
        title: taskTitle,
        description: taskDesc,
        priority: taskPriority,
      });
      setTaskModalOpen(false);
      notify(`Created Maintenance Task #${created.id} for ${active.location_code}.`, "success");
    } catch (err: any) {
      notify(err.message || "Failed to create task", "error");
    } finally {
      setCreatingTask(false);
    }
  };

  return (
    <div className="space-y-6">
      <InfoBanner
        tone="info"
        title="Explainable Maintenance Priority Index (Distinct from Flood Probability)"
        message="Scores combine normalised 0–100 indicators: Blockage Severity, Rainfall Exposure, Terrain Vulnerability, and Historical Waterlogging. Missing factors are never silently treated as zero."
      />

      {error && <InfoBanner tone="error" message={error} />}

      {/* Formula & Filter Controls */}
      <Card className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#24364B] pb-3.5">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
              <Calculator className="h-3.5 w-3.5" /> Transparent Priority Formula
            </div>
            <div className="font-mono text-xs text-[#F1F5F9]">
              Score = ({activeWeights.blockage_severity?.toFixed(2)} × Blockage) + (
              {activeWeights.rainfall_exposure?.toFixed(2)} × Rainfall) + (
              {activeWeights.terrain_vulnerability?.toFixed(2)} × Terrain) + (
              {activeWeights.historical_waterlogging?.toFixed(2)} × Historical)
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user?.role === "administrator" && (
              <Button variant="secondary" size="sm" onClick={() => onNavigate("settings")}>
                Configure Weights
              </Button>
            )}
            {canRecalculate && (
              <Button variant="primary" size="sm" disabled={recalculating} onClick={handleRecalculate}>
                <RefreshCw className={`h-3.5 w-3.5 ${recalculating ? "animate-spin" : ""}`} />
                Recalculate All
              </Button>
            )}
          </div>
        </div>

        {/* Search, District, Priority Chips, Sort */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#64748B]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search code or name..."
                className={`${inputClassName} w-48 pl-8`}
              />
            </div>

            <select
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              aria-label="Filter by district"
              className={`${inputClassName} w-auto`}
            >
              <option value="">All Districts</option>
              {districts.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {["", "Critical", "High", "Moderate", "Low"].map((cat) => (
              <FilterChip key={cat || "all"} active={priorityFilter === cat} onClick={() => setPriorityFilter(cat)}>
                {cat || "All Levels"}
              </FilterChip>
            ))}
          </div>
        </div>
      </Card>

      {/* Factor Breakdown + GIS Map */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-6">
          {active ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24364B] pb-3">
                <div>
                  <span className="font-mono text-xs font-bold text-[#22D3EE]">{active.location_code}</span>
                  <h3 className="text-base font-semibold text-[#F1F5F9]">{active.location_name}</h3>
                  <div className="text-xs text-[#94A3B8]">
                    {active.district} · Last assessed {new Date(active.assessed_at).toLocaleString()}
                  </div>
                </div>
                <PriorityBadge level={active.priority_level} score={active.priority_score} />
              </div>

              {active.is_partial_data && (
                <div className="flex items-start gap-2 rounded-xl border border-[#FBBF24]/40 bg-[#0B1424] p-3 text-xs">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FBBF24]" />
                  <div>
                    <div className="font-semibold text-[#FBBF24]">
                      Partial Data Disclosure ({active.data_completeness_pct.toFixed(0)}% weight coverage)
                    </div>
                    <div className="mt-0.5 text-[#94A3B8]">
                      Unavailable inputs: {active.missing_inputs.map((m) => m.replace("_", " ")).join(", ")}. Score is
                      normalised across available factors rather than treating missing data as 0.
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-3">
                {[
                  { label: "Blockage Severity", val: active.blockage_severity, weight: activeWeights.blockage_severity },
                  { label: "Rainfall Exposure", val: active.rainfall_exposure, weight: activeWeights.rainfall_exposure },
                  { label: "Terrain Vulnerability", val: active.terrain_vulnerability, weight: activeWeights.terrain_vulnerability },
                  { label: "Historical Waterlogging", val: active.historical_waterlogging, weight: activeWeights.historical_waterlogging },
                ].map((f) => (
                  <div key={f.label}>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-[#94A3B8]">
                        {f.label} <span className="font-mono text-[#64748B]">(w={f.weight?.toFixed(2)})</span>
                      </span>
                      <span className="font-mono font-semibold text-[#F1F5F9]">
                        {f.val !== null ? `${f.val.toFixed(1)} / 100` : "Unavailable"}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-[#0B1424]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          f.val === null
                            ? "bg-[#64748B]"
                            : f.val >= 75
                            ? "bg-[#FB7185]"
                            : f.val >= 50
                            ? "bg-[#FBBF24]"
                            : f.val >= 30
                            ? "bg-[#22D3EE]"
                            : "bg-[#34D399]"
                        }`}
                        style={{ width: `${f.val ?? 0}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="cmd-panel-subtle space-y-2 rounded-xl p-3.5 text-xs">
                <div>
                  <span className="font-semibold text-[#F1F5F9]">Priority Rationale: </span>
                  <span className="text-[#94A3B8]">{active.reason}</span>
                </div>
                <div>
                  <span className="font-semibold text-[#22D3EE]">Recommended Action: </span>
                  <span className="text-[#F1F5F9]">{active.recommended_action}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    onSelectLocation(active.location_id);
                    onNavigate("inspection");
                  }}
                >
                  <Camera className="h-3.5 w-3.5 text-[#A78BFA]" /> View Asset Inspections
                </Button>
                <Button variant="primary" size="sm" onClick={openTaskModal}>
                  <Plus className="h-3.5 w-3.5" /> Create Maintenance Task
                </Button>
              </div>
            </div>
          ) : (
            <EmptyState
              icon={<ShieldAlert className="h-5 w-5" />}
              title="No Matching Locations"
              description={loading ? "Loading risk assessments..." : "Clear filters to inspect drainage assets."}
            />
          )}
        </Card>

        <Card className="p-4 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">Geospatial Priority Distribution</h3>
            <ShieldAlert className="h-4 w-4 text-[#22D3EE]" />
          </div>
          <LeafletMap
            locations={locations}
            selectedId={active?.location_id}
            onSelectLocation={(loc) => onSelectLocation(loc.id)}
            heightClass="h-[390px]"
          />
        </Card>
      </div>

      {/* Sortable Priority Matrix */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#F1F5F9]">Ranked Maintenance Priority Matrix ({sorted.length})</h3>
          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className={`${inputClassName} w-auto`}
            >
              <option value="score">Sort by Score</option>
              <option value="completeness">Sort by Data Coverage</option>
              <option value="code">Sort by Asset Code</option>
            </select>
            <Button variant="secondary" size="sm" onClick={() => setSortAsc(!sortAsc)}>
              <ArrowUpDown className="h-3.5 w-3.5" /> {sortAsc ? "Asc" : "Desc"}
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#24364B] text-[#64748B]">
              <tr>
                <th className="py-2 pr-3">Asset</th>
                <th className="py-2 pr-3">Priority</th>
                <th className="py-2 pr-3">Blockage</th>
                <th className="py-2 pr-3">Rainfall</th>
                <th className="py-2 pr-3">Terrain</th>
                <th className="py-2 pr-3">Historical</th>
                <th className="py-2 pr-3">Data Coverage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#24364B]/70">
              {sorted.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => onSelectLocation(r.location_id)}
                  className={`cursor-pointer transition hover:bg-[#1C2B40] ${
                    active?.location_id === r.location_id ? "bg-[#16243A]" : ""
                  }`}
                >
                  <td className="py-2.5 pr-3">
                    <div className="font-mono font-bold text-[#22D3EE]">{r.location_code}</div>
                    <div className="text-[#F1F5F9]">{r.location_name}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <PriorityBadge level={r.priority_level} score={r.priority_score} />
                  </td>
                  <td className="py-2.5 pr-3 font-mono">{r.blockage_severity?.toFixed(0) ?? "—"}</td>
                  <td className="py-2.5 pr-3 font-mono">{r.rainfall_exposure?.toFixed(0) ?? "—"}</td>
                  <td className="py-2.5 pr-3 font-mono">{r.terrain_vulnerability?.toFixed(0) ?? "—"}</td>
                  <td className="py-2.5 pr-3 font-mono">{r.historical_waterlogging?.toFixed(0) ?? "—"}</td>
                  <td className="py-2.5 pr-3">
                    {r.is_partial_data ? (
                      <span className="rounded border border-[#FBBF24]/40 bg-[#FBBF24]/10 px-2 py-0.5 font-mono text-[10px] text-[#FBBF24]">
                        Partial ({r.data_completeness_pct.toFixed(0)}%)
                      </span>
                    ) : (
                      <span className="font-mono text-[#34D399]">100%</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Create Maintenance Task Modal */}
      <Modal
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        title="Dispatch Maintenance Task"
        subtitle={active ? `${active.location_code} — ${active.location_name}` : undefined}
      >
        <form onSubmit={handleCreateTask} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#94A3B8]">Task Title</label>
            <input
              type="text"
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              className={inputClassName}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#94A3B8]">Priority</label>
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value as PriorityLevel)}
              className={inputClassName}
            >
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Moderate">Moderate</option>
              <option value="Low">Low</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#94A3B8]">Action Notes</label>
            <textarea
              rows={3}
              value={taskDesc}
              onChange={(e) => setTaskDesc(e.target.value)}
              className={inputClassName}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setTaskModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creatingTask}>
              {creatingTask ? "Saving..." : "Create Task"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
