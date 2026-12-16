import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  Calendar,
  Columns,
  GripVertical,
  MessageSquare,
  Plus,
  Route,
  Search,
  Table as TableIcon,
} from "lucide-react";
import { api } from "../api/client";
import { InfoBanner, PriorityBadge, StatusBadge } from "../components/Badges";
import { LeafletMap } from "../components/LeafletMap";
import { Button, Card, EmptyState, FilterChip, inputClassName, Modal } from "../components/ui";
import { useToast } from "../context/ToastContext";
import type { LocationSummary, MaintenanceTask, PriorityLevel, RouteStop, TaskStatus, User } from "../types";

const STATUSES: TaskStatus[] = [
  "Open",
  "Assigned",
  "In Progress",
  "Completed",
  "Verification Pending",
  "Verified",
  "Reopened",
];

export function MaintenanceHubPage({
  selectedLocationId,
  initialPreset = "all",
  filterLocationId = null,
}: {
  selectedLocationId: number | null;
  initialPreset?: "active" | "resolved" | "all";
  filterLocationId?: number | null;
}) {
  const { notify } = useToast();
  const [tasks, setTasks] = useState<MaintenanceTask[]>([]);
  const [locations, setLocations] = useState<LocationSummary[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [view, setView] = useState<"kanban" | "table">("kanban");

  const [search, setSearch] = useState("");
  const [prioFilter, setPrioFilter] = useState("");
  const [preset, setPreset] = useState<"active" | "resolved" | "all">(initialPreset);
  const [locFilter, setLocFilter] = useState<string>(filterLocationId ? String(filterLocationId) : "");
  const [overdueOnly, setOverdueOnly] = useState(false);

  const [dragTaskId, setDragTaskId] = useState<number | null>(null);
  const [dragOverCol, setDragOverCol] = useState<TaskStatus | null>(null);

  const [selectedTask, setSelectedTask] = useState<MaintenanceTask | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  // Create form
  const [newLocId, setNewLocId] = useState<number>(selectedLocationId || 1);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newPrio, setNewPrio] = useState<PriorityLevel>("High");
  const [newAssignee, setNewAssignee] = useState<string>("");
  const [newDue, setNewDue] = useState("");

  // Detail edit & comments
  const [commentText, setCommentText] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [routeResult, setRouteResult] = useState<{
    ordered_stops: RouteStop[];
    total_distance_km: number;
    algorithm: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPreset(initialPreset);
  }, [initialPreset]);

  useEffect(() => {
    setLocFilter(filterLocationId ? String(filterLocationId) : "");
  }, [filterLocationId]);

  const loadData = async () => {
    try {
      const params = new URLSearchParams();
      if (prioFilter) params.set("priority", prioFilter);
      if (overdueOnly) params.set("overdue_only", "true");
      if (search.trim()) params.set("search", search.trim());

      const [tList, lList, uList] = await Promise.all([
        api.get<MaintenanceTask[]>(`/tasks?${params.toString()}`),
        api.get<LocationSummary[]>("/locations"),
        api.get<User[]>("/users"),
      ]);
      setTasks(tList);
      setLocations(lList);
      setUsers(uList);
      if (selectedLocationId) setNewLocId(selectedLocationId);
      else if (lList.length > 0 && !newLocId) setNewLocId(lList[0].id);

      if (selectedTask) {
        const refreshed = tList.find((x) => x.id === selectedTask.id);
        if (refreshed) {
          setSelectedTask(refreshed);
          setNotesDraft(refreshed.maintenance_notes);
        }
      }
    } catch (err: any) {
      setError(err.message || "Failed to load maintenance tasks.");
    }
  };

  useEffect(() => {
    loadData();
  }, [prioFilter, overdueOnly]);

  const filteredTasks = tasks.filter((t) => {
    if (locFilter && String(t.location_id) !== locFilter) return false;
    if (preset === "active" && !["Open", "Assigned", "In Progress", "Reopened"].includes(t.status)) return false;
    if (preset === "resolved" && !["Completed", "Verification Pending", "Verified"].includes(t.status)) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (
        !t.title.toLowerCase().includes(q) &&
        !t.location_code.toLowerCase().includes(q) &&
        !t.location_name.toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const created = await api.post<MaintenanceTask>("/tasks", {
        location_id: newLocId,
        title: newTitle,
        description: newDesc,
        priority: newPrio,
        assigned_to_id: newAssignee ? Number(newAssignee) : null,
        due_date: newDue ? new Date(newDue).toISOString() : null,
      });
      setTasks((prev) => [created, ...prev]);
      setShowCreate(false);
      setNewTitle("");
      setNewDesc("");
      setSelectedTask(created);
      setNotesDraft(created.maintenance_notes);
      notify(`Created Task #${created.id} for ${created.location_code}.`, "success");
    } catch (err: any) {
      setError(err.message || "Failed to create task.");
    }
  };

  const updateTask = async (taskId: number, patch: Record<string, any>) => {
    setError(null);
    try {
      const updated = await api.patch<MaintenanceTask>(`/tasks/${taskId}`, patch);
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      if (selectedTask?.id === updated.id) {
        setSelectedTask(updated);
        setNotesDraft(updated.maintenance_notes);
      }
      notify(`Task #${taskId} updated.`, "success");
    } catch (err: any) {
      setError(err.message || "Failed to update task.");
      notify(err.message || "Update failed", "error");
    }
  };

  const handleDropOnColumn = async (targetStatus: TaskStatus) => {
    setDragOverCol(null);
    if (dragTaskId === null) return;
    const task = tasks.find((t) => t.id === dragTaskId);
    setDragTaskId(null);
    if (!task || task.status === targetStatus) return;

    // Optimistic move + persisted API call
    const prevTasks = tasks;
    setTasks((curr) => curr.map((t) => (t.id === task.id ? { ...t, status: targetStatus } : t)));
    try {
      const updated = await api.patch<MaintenanceTask>(`/tasks/${task.id}`, { status: targetStatus });
      setTasks((curr) => curr.map((t) => (t.id === updated.id ? updated : t)));
      if (selectedTask?.id === updated.id) setSelectedTask(updated);
      notify(`Moved Task #${task.id} to ${targetStatus}.`, "success");
    } catch (err: any) {
      setTasks(prevTasks);
      notify(err.message || "Could not move task", "error");
    }
  };

  const addComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !commentText.trim()) return;
    try {
      const c = await api.post<any>(`/tasks/${selectedTask.id}/comments`, { comment: commentText });
      const updated = { ...selectedTask, comments: [...selectedTask.comments, c] };
      setSelectedTask(updated);
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setCommentText("");
      notify("Comment added to activity timeline.", "info");
    } catch (err: any) {
      setError(err.message || "Failed to post comment.");
    }
  };

  const handleOptimizeRoute = async () => {
    setError(null);
    try {
      const res = await api.post<{ ordered_stops: RouteStop[]; total_distance_km: number; algorithm: string }>(
        "/tasks/optimize-route",
        {}
      );
      setRouteResult(res);
      loadData();
      notify(`Route optimized across ${res.ordered_stops.length} stops (${res.total_distance_km} km).`, "info");
    } catch (err: any) {
      setError(err.message || "Route optimization failed.");
    }
  };

  return (
    <div className="space-y-5">
      {error && <InfoBanner tone="error" message={error} />}

      {/* Toolbar */}
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#64748B]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tasks or code..."
                className={`${inputClassName} w-48 pl-8`}
              />
            </div>

            <select
              value={locFilter}
              onChange={(e) => setLocFilter(e.target.value)}
              className={`${inputClassName} w-auto max-w-[190px]`}
            >
              <option value="">All Assets</option>
              {locations.map((l) => (
                <option key={l.id} value={String(l.id)}>
                  {l.code} — {l.name}
                </option>
              ))}
            </select>

            <select
              value={prioFilter}
              onChange={(e) => setPrioFilter(e.target.value)}
              className={`${inputClassName} w-auto`}
            >
              <option value="">All Priorities</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Moderate">Moderate</option>
              <option value="Low">Low</option>
            </select>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#24364B] bg-[#0B1424] px-2.5 py-2 text-xs text-[#94A3B8]">
              <input
                type="checkbox"
                checked={overdueOnly}
                onChange={(e) => setOverdueOnly(e.target.checked)}
                className="accent-[#FB7185]"
              />
              Overdue Only
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex overflow-hidden rounded-lg border border-[#24364B]">
              <button
                type="button"
                onClick={() => setView("kanban")}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs ${
                  view === "kanban" ? "bg-[#22D3EE]/15 text-[#22D3EE]" : "bg-[#0B1424] text-[#94A3B8]"
                }`}
              >
                <Columns className="h-3.5 w-3.5" /> Kanban
              </button>
              <button
                type="button"
                onClick={() => setView("table")}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs ${
                  view === "table" ? "bg-[#22D3EE]/15 text-[#22D3EE]" : "bg-[#0B1424] text-[#94A3B8]"
                }`}
              >
                <TableIcon className="h-3.5 w-3.5" /> Table
              </button>
            </div>

            <Button variant="secondary" size="sm" onClick={handleOptimizeRoute}>
              <Route className="h-3.5 w-3.5 text-[#22D3EE]" /> Optimize Route
            </Button>

            <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>
              <Plus className="h-3.5 w-3.5" /> New Task
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#24364B] pt-2.5">
          <FilterChip active={preset === "all"} onClick={() => setPreset("all")}>
            All Workflow ({tasks.length})
          </FilterChip>
          <FilterChip active={preset === "active"} onClick={() => setPreset("active")}>
            Open / Active Issues
          </FilterChip>
          <FilterChip active={preset === "resolved"} onClick={() => setPreset("resolved")}>
            Completed / Verified
          </FilterChip>
          <span className="ml-auto hidden text-[11px] text-[#64748B] sm:inline">
            Tip: Drag task cards between Kanban columns to update status
          </span>
        </div>
      </Card>

      {/* Computed Route Optimization */}
      {routeResult && (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#22D3EE]">
                Computed Field Route ({routeResult.algorithm})
              </h3>
              <p className="text-xs text-[#94A3B8]">
                {routeResult.ordered_stops.length} active stops · Total straight-line tour:{" "}
                <strong className="font-mono text-[#F1F5F9]">{routeResult.total_distance_km} km</strong>
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setRouteResult(null)}>
              Dismiss Route
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="space-y-2 lg:col-span-5">
              {routeResult.ordered_stops.map((s) => (
                <div
                  key={s.task_id}
                  className="flex items-center justify-between rounded-lg border border-[#24364B] bg-[#0B1424] px-3 py-2 text-xs"
                >
                  <div>
                    <span className="mr-2 font-mono font-bold text-[#22D3EE]">#{s.order}</span>
                    <span className="font-mono text-[#94A3B8]">{s.location_code}</span> ·{" "}
                    <span className="text-[#F1F5F9]">{s.title}</span>
                  </div>
                  <span className="font-mono text-[11px] text-[#64748B]">+{s.leg_distance_km} km</span>
                </div>
              ))}
            </div>
            <div className="lg:col-span-7">
              <LeafletMap locations={locations} routeStops={routeResult.ordered_stops} heightClass="h-64" />
            </div>
          </div>
        </Card>
      )}

      {/* Kanban Drag-and-Drop Board or Table */}
      {filteredTasks.length === 0 ? (
        <EmptyState
          icon={<Plus className="h-5 w-5" />}
          title="No Matching Maintenance Tasks"
          description="Adjust your search or status filters, or create a new maintenance task."
          action={
            <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>
              Create Maintenance Task
            </Button>
          }
        />
      ) : view === "kanban" ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {STATUSES.map((st) => {
            const colTasks = filteredTasks.filter((t) => t.status === st);
            const isOver = dragOverCol === st;
            return (
              <Card
                key={st}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverCol(st);
                }}
                onDragLeave={() => setDragOverCol(null)}
                onDrop={() => handleDropOnColumn(st)}
                className={`flex flex-col p-3 transition ${
                  isOver ? "border-[#22D3EE] bg-[#16243A]" : ""
                }`}
              >
                <div className="mb-3 flex items-center justify-between border-b border-[#24364B] pb-2">
                  <StatusBadge status={st} />
                  <span className="font-mono text-xs text-[#64748B]">{colTasks.length}</span>
                </div>
                <div className="min-h-[72px] space-y-2.5">
                  {colTasks.length === 0 && (
                    <div className="py-4 text-center text-[11px] text-[#64748B]">Drop card here</div>
                  )}
                  {colTasks.map((t) => (
                    <div
                      key={t.id}
                      draggable
                      onDragStart={() => setDragTaskId(t.id)}
                      onDragEnd={() => {
                        setDragTaskId(null);
                        setDragOverCol(null);
                      }}
                      onClick={() => {
                        setSelectedTask(t);
                        setNotesDraft(t.maintenance_notes);
                      }}
                      className={`cursor-grab rounded-xl border p-3 transition active:cursor-grabbing ${
                        selectedTask?.id === t.id
                          ? "border-[#22D3EE] bg-[#16243A]"
                          : "border-[#24364B] bg-[#0B1424] hover:border-[#22D3EE]/50 hover:bg-[#1C2B40]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-[#22D3EE]">
                          <GripVertical className="h-3 w-3 text-[#64748B]" />
                          {t.location_code}
                        </span>
                        <PriorityBadge level={t.priority} />
                      </div>
                      <div className="mt-1.5 text-xs font-semibold text-[#F1F5F9]">{t.title}</div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#94A3B8]">
                        <span>{t.assigned_to_name || "Unassigned"}</span>
                        {t.is_overdue && (
                          <span className="inline-flex items-center gap-0.5 text-[#FB7185]">
                            <AlertCircle className="h-3 w-3" /> Overdue
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-x-auto p-4">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#24364B] text-[#64748B]">
              <tr>
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Asset</th>
                <th className="py-2 pr-3">Title</th>
                <th className="py-2 pr-3">Priority</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Assignee</th>
                <th className="py-2">Route</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#24364B]/70">
              {filteredTasks.map((t) => (
                <tr
                  key={t.id}
                  onClick={() => {
                    setSelectedTask(t);
                    setNotesDraft(t.maintenance_notes);
                  }}
                  className="cursor-pointer hover:bg-[#1C2B40]"
                >
                  <td className="py-2.5 pr-3 font-mono text-[#22D3EE]">#{t.id}</td>
                  <td className="py-2.5 pr-3 font-mono">{t.location_code}</td>
                  <td className="py-2.5 pr-3 font-medium text-[#F1F5F9]">{t.title}</td>
                  <td className="py-2.5 pr-3">
                    <PriorityBadge level={t.priority} />
                  </td>
                  <td className="py-2.5 pr-3">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="py-2.5 pr-3 text-[#94A3B8]">{t.assigned_to_name || "Unassigned"}</td>
                  <td className="py-2.5 font-mono text-[#22D3EE]">{t.route_order ? `Stop #${t.route_order}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {/* Task Details & Activity Timeline */}
      {selectedTask && (
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#24364B] pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold text-[#22D3EE]">
                  TASK #{selectedTask.id} · {selectedTask.location_code}
                </span>
                <PriorityBadge level={selectedTask.priority} />
                <StatusBadge status={selectedTask.status} />
                {selectedTask.is_overdue && (
                  <span className="rounded bg-[#FB7185]/20 px-2 py-0.5 text-[10px] font-semibold text-[#FB7185]">
                    OVERDUE
                  </span>
                )}
              </div>
              <h3 className="mt-1 text-base font-semibold text-[#F1F5F9]">{selectedTask.title}</h3>
              <p className="text-xs text-[#94A3B8]">
                {selectedTask.location_name} ({selectedTask.district})
                {selectedTask.due_date && (
                  <span className="ml-2 inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3" /> Due: {new Date(selectedTask.due_date).toLocaleString()}
                  </span>
                )}
              </p>
            </div>

            <Button variant="ghost" size="sm" onClick={() => setSelectedTask(null)}>
              Close
            </Button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-6">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] text-[#94A3B8]">Status</label>
                  <select
                    value={selectedTask.status}
                    onChange={(e) => updateTask(selectedTask.id, { status: e.target.value })}
                    className={inputClassName}
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#94A3B8]">Priority</label>
                  <select
                    value={selectedTask.priority}
                    onChange={(e) => updateTask(selectedTask.id, { priority: e.target.value })}
                    className={inputClassName}
                  >
                    <option value="Critical">Critical</option>
                    <option value="High">High</option>
                    <option value="Moderate">Moderate</option>
                    <option value="Low">Low</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#94A3B8]">Assignee</label>
                  <select
                    value={selectedTask.assigned_to_id ?? ""}
                    onChange={(e) =>
                      updateTask(selectedTask.id, {
                        assigned_to_id: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className={inputClassName}
                  >
                    <option value="">Unassigned</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[#94A3B8]">Maintenance Notes</label>
                <textarea
                  rows={2}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  className={inputClassName}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => updateTask(selectedTask.id, { maintenance_notes: notesDraft })}
                  className="mt-2"
                >
                  Save Notes
                </Button>
              </div>
            </div>

            <div className="space-y-3 lg:col-span-6">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F9]">
                <MessageSquare className="h-3.5 w-3.5 text-[#22D3EE]" />
                Activity History & Field Comments ({selectedTask.comments.length})
              </div>
              <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border border-[#24364B] bg-[#0B1424] p-3">
                {selectedTask.comments.map((c) => (
                  <div key={c.id} className="border-b border-[#24364B]/70 pb-2 text-xs last:border-0">
                    <div className="flex justify-between text-[11px]">
                      <span className="font-semibold text-[#22D3EE]">{c.author_name}</span>
                      <span className="text-[#64748B]">{new Date(c.created_at).toLocaleString()}</span>
                    </div>
                    <div className="mt-0.5 text-[#F1F5F9]">{c.comment}</div>
                  </div>
                ))}
              </div>
              <form onSubmit={addComment} className="flex gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Add maintenance comment..."
                  className={inputClassName}
                />
                <Button type="submit" size="sm">
                  Post
                </Button>
              </form>
            </div>
          </div>
        </Card>
      )}

      {/* Create Task Modal */}
      <Modal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title="Create Maintenance Task"
        subtitle="Persist a new municipal maintenance work order"
      >
        <form onSubmit={handleCreateTask} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] text-[#94A3B8]">Drainage Asset</label>
              <select
                value={newLocId}
                onChange={(e) => setNewLocId(Number(e.target.value))}
                className={inputClassName}
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} — {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[#94A3B8]">Priority</label>
              <select
                value={newPrio}
                onChange={(e) => setNewPrio(e.target.value as PriorityLevel)}
                className={inputClassName}
              >
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Moderate">Moderate</option>
                <option value="Low">Low</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[#94A3B8]">Assign Crew Member</label>
              <select
                value={newAssignee}
                onChange={(e) => setNewAssignee(e.target.value)}
                className={inputClassName}
              >
                <option value="">Unassigned (Open)</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[#94A3B8]">Deadline</label>
              <input
                type="datetime-local"
                value={newDue}
                onChange={(e) => setNewDue(e.target.value)}
                className={inputClassName}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[#94A3B8]">Task Title</label>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Clear plastic debris and vacuum curb inlet"
              className={inputClassName}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[#94A3B8]">Instructions</label>
            <textarea
              rows={2}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Field instructions..."
              className={inputClassName}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Task</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
