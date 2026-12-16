import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Compass,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings as SettingsIcon,
  ShieldAlert,
  Wrench,
  X,
} from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type { Inspection, LocationSummary, MaintenanceTask, NotificationItem, PageKey } from "../types";

interface NavItem {
  key: PageKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "city", label: "Living City", icon: Building2 },
  { key: "inspection", label: "AI Inspection", icon: Camera },
  { key: "risk", label: "Risk Intelligence", icon: ShieldAlert },
  { key: "rainfall", label: "Rainfall Lab", icon: CloudRain },
  { key: "maintenance", label: "Maintenance Hub", icon: Wrench },
  { key: "verification", label: "Verification Centre", icon: CheckCircle2 },
  { key: "analytics", label: "Analytics", icon: BarChart3 },
  { key: "settings", label: "Settings", icon: SettingsIcon },
];

const DEMO_JOURNEY: { step: number; title: string; page: PageKey; detail: string; highlight: string }[] = [
  { step: 1, title: "Select asset in Living City", page: "city", detail: "Rotate/zoom the 3D city and click a drainage marker to inspect live telemetry.", highlight: "Use Normal, X-Ray, Flow, and Priority mode toggles." },
  { step: 2, title: "Upload photo in AI Inspection", page: "inspection", detail: "Drag & drop a drainage photograph or load a sample grate photo.", highlight: "Progress pipeline runs from upload to surface assessment." },
  { step: 3, title: "Review CV surface detection", page: "inspection", detail: "Inspect confidence, bounding boxes, and apply human correction if needed.", highlight: "DEMO ANALYSIS mode is clearly labelled when no YOLO weights are loaded." },
  { step: 4, title: "Explainable Priority Score", page: "risk", detail: "Examine weighted factor contributions and partial-data disclosures.", highlight: "Maintenance Priority Index is clearly separated from flood probability." },
  { step: 5, title: "Verify affected asset on map", page: "city", detail: "Return to Living City Priority mode or 2D GIS map to view updated hazard status.", highlight: "Layer toggles control buildings, roads, pipes, and flow paths." },
  { step: 6, title: "Create Maintenance Task", page: "maintenance", detail: "Log an intervention task linked to the drainage asset.", highlight: "Supports Kanban drag-and-drop and Table views." },
  { step: 7, title: "Assign, move & route optimize", page: "maintenance", detail: "Drag tasks across workflow columns or compute the 2-Opt TSP crew route.", highlight: "Every status change persists to the backend." },
  { step: 8, title: "Upload after-maintenance photo", page: "verification", detail: "Submit post-clearing photo and compute automated OpenCV surface diff.", highlight: "Compare via interactive Split Slider or Side-by-Side." },
  { step: 9, title: "Human QA approval workflow", page: "verification", detail: "Approve, reject, or reopen the verification with auditable reviewer notes.", highlight: "Visual clearing does not confirm underground hydraulic capacity." },
  { step: 10, title: "Inspect live Analytics", page: "analytics", detail: "Confirm updated KPIs, district clusters, and CSV export reflect saved records.", highlight: "Filter by date range, district, and blockage category." },
];

interface SearchHit {
  id: string;
  type: "Location" | "Inspection" | "Task";
  title: string;
  subtitle: string;
  page: PageKey;
  locationId?: number;
}

interface LayoutProps {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  onSelectLocation: (locId: number) => void;
  children: React.ReactNode;
}

export function Layout({ activePage, onNavigate, onSelectLocation, children }: LayoutProps) {
  const { user, organisation, logout } = useAuth();
  const reduced = useReducedMotion();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [journeyOpen, setJourneyOpen] = useState(false);
  const [journeyStep, setJourneyStep] = useState(1);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // Global search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchCatalog, setSearchCatalog] = useState<{
    locations: LocationSummary[];
    inspections: Inspection[];
    tasks: MaintenanceTask[];
  }>({ locations: [], inspections: [], tasks: [] });
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.get<NotificationItem[]>("/notifications").then(setNotifications).catch(() => {});
  }, [activePage]);

  useEffect(() => {
    if (!searchFocused && searchCatalog.locations.length > 0) return;
    Promise.all([
      api.get<LocationSummary[]>("/locations"),
      api.get<Inspection[]>("/inspections?limit=30"),
      api.get<MaintenanceTask[]>("/tasks?limit=50"),
    ])
      .then(([locations, inspections, tasks]) => setSearchCatalog({ locations, inspections, tasks }))
      .catch(() => {});
  }, [searchFocused]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const input = searchRef.current?.querySelector("input");
        input?.focus();
      }
      if (e.key === "Escape") {
        setSearchFocused(false);
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const searchHits = useMemo<SearchHit[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const hits: SearchHit[] = [];

    searchCatalog.locations.forEach((l) => {
      if (l.code.toLowerCase().includes(q) || l.name.toLowerCase().includes(q) || l.district.toLowerCase().includes(q)) {
        hits.push({
          id: `loc-${l.id}`,
          type: "Location",
          title: `${l.code} — ${l.name}`,
          subtitle: `${l.district} · Priority: ${l.latest_priority_level ?? "Unrated"}`,
          page: "city",
          locationId: l.id,
        });
      }
    });

    searchCatalog.inspections.forEach((i) => {
      const cls = i.analysis?.manual_override_class || i.analysis?.predicted_class || i.status;
      if (
        String(i.id).includes(q) ||
        i.location_code.toLowerCase().includes(q) ||
        i.location_name.toLowerCase().includes(q) ||
        cls.toLowerCase().includes(q)
      ) {
        hits.push({
          id: `insp-${i.id}`,
          type: "Inspection",
          title: `Inspection #${i.id} (${i.location_code})`,
          subtitle: `${cls} · ${i.inspector_name}`,
          page: "inspection",
          locationId: i.location_id,
        });
      }
    });

    searchCatalog.tasks.forEach((t) => {
      if (t.title.toLowerCase().includes(q) || t.location_code.toLowerCase().includes(q) || t.status.toLowerCase().includes(q)) {
        hits.push({
          id: `task-${t.id}`,
          type: "Task",
          title: t.title,
          subtitle: `${t.location_code} · ${t.status} · ${t.priority}`,
          page: "maintenance",
          locationId: t.location_id,
        });
      }
    });

    return hits.slice(0, 8);
  }, [searchQuery, searchCatalog]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const markRead = async (id: number) => {
    try {
      await api.patch(`/notifications/${id}/read`, {});
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    } catch {
      // ignore
    }
  };

  const handleSearchSelect = (hit: SearchHit) => {
    if (hit.locationId) onSelectLocation(hit.locationId);
    onNavigate(hit.page);
    setSearchFocused(false);
    setSearchQuery("");
  };

  const activeJourney = DEMO_JOURNEY.find((j) => j.step === journeyStep) || DEMO_JOURNEY[0];

  const renderNav = (isCompact: boolean, closeAfter?: () => void) => (
    <nav className="flex-1 space-y-1 px-2.5 py-4" aria-label="Main navigation">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activePage === item.key;
        return (
          <button
            key={item.key}
            type="button"
            title={isCompact ? item.label : undefined}
            onClick={() => {
              onNavigate(item.key);
              closeAfter?.();
            }}
            className={`group relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs font-medium transition ${
              active
                ? "border border-[#22D3EE]/35 bg-[#16243A] text-[#22D3EE]"
                : "border border-transparent text-[#94A3B8] hover:bg-[#1C2B40] hover:text-[#F1F5F9]"
            }`}
          >
            {active && (
              <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r bg-[#22D3EE]" />
            )}
            <Icon className={`h-4 w-4 shrink-0 ${active ? "text-[#22D3EE]" : "text-[#64748B] group-hover:text-[#F1F5F9]"}`} />
            {!isCompact && <span className="truncate">{item.label}</span>}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-[#080F1D] text-[#F1F5F9]">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-[#24364B] bg-[#0B1424] transition-all duration-200 lg:flex ${
          collapsed ? "w-[72px]" : "w-60"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#24364B] px-3.5">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#22D3EE]/40 bg-[#22D3EE]/15 text-[#22D3EE]">
              <Activity className="h-4 w-4" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate text-sm font-bold tracking-tight text-[#F1F5F9]">
                  DRAINSENTINEL <span className="text-[#22D3EE]">AI</span>
                </div>
                <div className="text-[10px] font-medium uppercase tracking-widest text-[#64748B]">
                  Midnight Intel
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="rounded-md p-1 text-[#64748B] hover:bg-[#1C2B40] hover:text-[#F1F5F9]"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {renderNav(collapsed)}

        <div className="border-t border-[#24364B] p-3">
          {!collapsed ? (
            <div className="rounded-xl border border-[#24364B] bg-[#111C2E] p-3">
              <div className="truncate text-xs font-semibold text-[#F1F5F9]">{user?.full_name}</div>
              <div className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-wider text-[#22D3EE]">
                {user?.role.replace("_", " ")}
              </div>
              <button
                type="button"
                onClick={logout}
                className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#24364B] bg-[#16243A] px-2.5 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:border-[#FB7185]/40 hover:text-[#FB7185]"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={logout}
              title="Sign Out"
              className="flex w-full items-center justify-center rounded-lg border border-[#24364B] bg-[#111C2E] p-2 text-[#94A3B8] hover:text-[#FB7185]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-[#080F1D]/80 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-64 flex-col border-r border-[#24364B] bg-[#0B1424]">
            <div className="flex h-16 items-center justify-between border-b border-[#24364B] px-4">
              <span className="text-sm font-bold text-[#F1F5F9]">DRAINSENTINEL AI</span>
              <button type="button" onClick={() => setMobileOpen(false)} className="text-[#94A3B8] hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNav(false, () => setMobileOpen(false))}
            <div className="border-t border-[#24364B] p-4">
              <button
                type="button"
                onClick={logout}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#24364B] bg-[#111C2E] px-3 py-2 text-xs text-[#94A3B8]"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Global Command Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[#24364B] bg-[#080F1D]/95 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[#24364B] bg-[#111C2E] p-2 text-[#94A3B8] hover:text-[#F1F5F9] lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="hidden sm:block">
              <div className="text-sm font-semibold text-[#F1F5F9]">
                {NAV_ITEMS.find((n) => n.key === activePage)?.label}
              </div>
              <div className="truncate text-[11px] text-[#64748B]">
                {organisation?.name || "Metro Urban Drainage Authority"}
              </div>
            </div>
          </div>

          {/* Global Search across Locations, Inspections & Tasks */}
          <div ref={searchRef} className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#64748B]" />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchFocused(true);
              }}
              placeholder="Search assets, inspections, tasks... (Ctrl+K)"
              aria-label="Global command search"
              className="w-full rounded-lg border border-[#24364B] bg-[#0B1424] py-2 pl-8 pr-3 text-xs text-[#F1F5F9] placeholder-[#64748B] transition focus:border-[#22D3EE] focus:outline-none"
            />
            {searchFocused && searchQuery.trim() && (
              <div className="cmd-panel-elevated absolute left-0 right-0 mt-1.5 overflow-hidden rounded-xl">
                {searchHits.length === 0 ? (
                  <div className="px-4 py-3 text-xs text-[#64748B]">No matching locations, inspections, or tasks.</div>
                ) : (
                  <div className="max-h-72 divide-y divide-[#24364B] overflow-y-auto">
                    {searchHits.map((hit) => (
                      <button
                        key={hit.id}
                        type="button"
                        onClick={() => handleSearchSelect(hit)}
                        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition hover:bg-[#1C2B40]"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[#F1F5F9]">{hit.title}</div>
                          <div className="truncate text-[11px] text-[#94A3B8]">{hit.subtitle}</div>
                        </div>
                        <span className="shrink-0 rounded border border-[#24364B] bg-[#0B1424] px-2 py-0.5 font-mono text-[10px] text-[#22D3EE]">
                          {hit.type}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Global Actions */}
          <div className="flex items-center gap-2">
            {organisation?.demo_mode && (
              <span className="hidden rounded-md border border-[#FBBF24]/40 bg-[#FBBF24]/10 px-2.5 py-1 text-[11px] font-medium text-[#FBBF24] xl:inline-flex">
                Demo Mode
              </span>
            )}

            <button
              type="button"
              onClick={() => setJourneyOpen(!journeyOpen)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-2.5 py-1.5 text-xs font-medium text-[#22D3EE] transition hover:bg-[#22D3EE]/20"
            >
              <Compass className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Walkthrough</span>
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen(!notifOpen);
                  setProfileOpen(false);
                }}
                className="relative rounded-lg border border-[#24364B] bg-[#111C2E] p-2 text-[#94A3B8] hover:border-[#22D3EE]/40 hover:text-[#F1F5F9]"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#FB7185] text-[10px] font-bold text-[#080F1D]">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="cmd-panel-elevated absolute right-0 mt-2 w-80 rounded-xl p-3">
                  <div className="mb-2 flex items-center justify-between border-b border-[#24364B] pb-2">
                    <span className="text-xs font-semibold text-[#F1F5F9]">Operational Alerts</span>
                    <button type="button" onClick={() => setNotifOpen(false)} className="text-[#64748B] hover:text-white">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {notifications.length === 0 && (
                      <div className="py-4 text-center text-xs text-[#64748B]">No active alerts.</div>
                    )}
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => markRead(n.id)}
                        className={`cursor-pointer rounded-lg border p-2.5 text-xs transition ${
                          n.is_read
                            ? "border-[#24364B] bg-[#0B1424] text-[#64748B]"
                            : "border-[#22D3EE]/35 bg-[#16243A] text-[#F1F5F9]"
                        }`}
                      >
                        <div className="font-semibold">{n.title}</div>
                        <div className="mt-1 text-[11px] text-[#94A3B8]">{n.message}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Settings Shortcut */}
            <button
              type="button"
              onClick={() => onNavigate("settings")}
              title="Settings & Role Management"
              className={`rounded-lg border p-2 transition ${
                activePage === "settings"
                  ? "border-[#22D3EE]/50 bg-[#16243A] text-[#22D3EE]"
                  : "border-[#24364B] bg-[#111C2E] text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
              aria-label="Settings"
            >
              <SettingsIcon className="h-4 w-4" />
            </button>

            {/* User Profile Pill */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(!profileOpen);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 rounded-lg border border-[#24364B] bg-[#111C2E] px-2.5 py-1.5 text-xs hover:border-[#22D3EE]/40"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#22D3EE]/20 font-mono text-[10px] font-bold text-[#22D3EE]">
                  {user?.full_name?.[0] || "U"}
                </span>
                <span className="hidden max-w-[110px] truncate font-medium text-[#F1F5F9] md:inline">
                  {user?.full_name.split(" ")[0]}
                </span>
              </button>

              {profileOpen && (
                <div className="cmd-panel-elevated absolute right-0 mt-2 w-60 rounded-xl p-3 text-xs">
                  <div className="border-b border-[#24364B] pb-2">
                    <div className="font-semibold text-[#F1F5F9]">{user?.full_name}</div>
                    <div className="font-mono text-[10px] text-[#22D3EE]">{user?.role}</div>
                    <div className="mt-0.5 truncate text-[11px] text-[#64748B]">{user?.email}</div>
                  </div>
                  <div className="mt-2 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        onNavigate("settings");
                        setProfileOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[#94A3B8] hover:bg-[#1C2B40] hover:text-[#F1F5F9]"
                    >
                      <SettingsIcon className="h-3.5 w-3.5" /> Preferences & RBAC
                    </button>
                    <button
                      type="button"
                      onClick={logout}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[#FB7185] hover:bg-[#FB7185]/10"
                    >
                      <LogOut className="h-3.5 w-3.5" /> Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Interactive Contextual Demo Walkthrough Strip */}
        {journeyOpen && (
          <div className="border-b border-[#22D3EE]/30 bg-[#0B1424] px-4 py-3.5 sm:px-6">
            <div className="mx-auto max-w-7xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-[#22D3EE]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#22D3EE]">
                    STEP {activeJourney.step} / 10
                  </span>
                  <span className="text-xs font-semibold text-[#F1F5F9]">{activeJourney.title}</span>
                  <span className="hidden text-xs text-[#94A3B8] md:inline">— {activeJourney.highlight}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={journeyStep <= 1}
                    onClick={() => {
                      const prev = Math.max(1, journeyStep - 1);
                      setJourneyStep(prev);
                      onNavigate(DEMO_JOURNEY[prev - 1].page);
                    }}
                    className="rounded border border-[#24364B] bg-[#111C2E] px-2 py-1 text-[11px] text-[#94A3B8] hover:text-white disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={journeyStep >= 10}
                    onClick={() => {
                      const nxt = Math.min(10, journeyStep + 1);
                      setJourneyStep(nxt);
                      onNavigate(DEMO_JOURNEY[nxt - 1].page);
                    }}
                    className="rounded border border-[#22D3EE]/40 bg-[#22D3EE]/15 px-2.5 py-1 text-[11px] font-medium text-[#22D3EE] hover:bg-[#22D3EE]/25 disabled:opacity-40"
                  >
                    Next Step →
                  </button>
                  <button
                    type="button"
                    onClick={() => setJourneyOpen(false)}
                    className="ml-1 text-[#64748B] hover:text-white"
                    aria-label="Close walkthrough"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5 lg:grid-cols-10">
                {DEMO_JOURNEY.map((j) => (
                  <button
                    key={j.step}
                    type="button"
                    onClick={() => {
                      setJourneyStep(j.step);
                      onNavigate(j.page);
                    }}
                    className={`rounded-lg border px-2 py-1.5 text-left transition ${
                      journeyStep === j.step
                        ? "border-[#22D3EE] bg-[#16243A]"
                        : "border-[#24364B] bg-[#111C2E] hover:bg-[#1C2B40]"
                    }`}
                  >
                    <div className="font-mono text-[9px] font-bold text-[#22D3EE]">STEP {j.step}</div>
                    <div className="truncate text-[11px] font-medium text-[#F1F5F9]">{j.title}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Animated Page Container */}
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={activePage}
              initial={reduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 1 } : { opacity: 0, y: -4 }}
              transition={{ duration: reduced ? 0 : 0.18 }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
