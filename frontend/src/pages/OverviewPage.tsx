import { useCallback, useEffect, useState } from "react";
import {
  AlertOctagon,
  ArrowUpRight,
  Building2,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  CloudRain,
  MapPin,
  RefreshCw,
  Wrench,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import { InfoBanner, LoadingCards, PriorityBadge, SyntheticBadge } from "../components/Badges";
import { AnimatedCounter, Button, Card, EmptyState, inputClassName } from "../components/ui";
import type { LocationSummary, PageKey } from "../types";

export interface DrilldownFilters {
  riskPriority?: string;
  taskPreset?: "active" | "resolved" | "all";
  taskLocationId?: number | null;
  verificationStatus?: string;
}

interface OverviewData {
  total_locations: number;
  inspections_completed: number;
  open_maintenance_issues: number;
  critical_priority_locations: number;
  resolved_tasks: number;
  verification_pending: number;
  avg_resolution_hours: number;
  completion_rate_pct: number;
  synthetic_data_present: boolean;
  avg_rainfall_exposure: number;
  recent_activity: { type: string; title: string; detail: string; timestamp: string }[];
  critical_locations: {
    id: number;
    code: string;
    name: string;
    district: string;
    priority_score: number;
    reason: string;
    is_partial_data: boolean;
  }[];
}

const PRIO_COLORS: Record<string, string> = {
  Low: "#34D399",
  Moderate: "#22D3EE",
  High: "#FBBF24",
  Critical: "#FB7185",
};

export function OverviewPage({
  onNavigate,
  onSelectLocation,
  onDrilldown,
}: {
  onNavigate: (page: PageKey) => void;
  onSelectLocation: (locId: number) => void;
  onDrilldown: (page: PageKey, filters?: DrilldownFilters) => void;
}) {
  const [days, setDays] = useState(30);
  const [locationFilter, setLocationFilter] = useState<string>("");
  const [locations, setLocations] = useState<LocationSummary[]>([]);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [trends, setTrends] = useState<{ date: string; inspections: number; tasks_created: number; tasks_resolved: number }[]>([]);
  const [prioDist, setPrioDist] = useState<{ name: string; value: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const qOv = new URLSearchParams({ days: String(days) });
        const qTr = new URLSearchParams({ days: String(Math.min(days, 30)) });
        const qDist = new URLSearchParams();
        if (locationFilter) {
          qOv.set("location_id", locationFilter);
          qTr.set("location_id", locationFilter);
          qDist.set("location_id", locationFilter);
        }

        const [locs, ov, tr, dist] = await Promise.all([
          api.get<LocationSummary[]>("/locations"),
          api.get<OverviewData>(`/analytics/overview?${qOv.toString()}`),
          api.get<{ series: any[] }>(`/analytics/trends?${qTr.toString()}`),
          api.get<{ priority_distribution: { name: string; value: number }[] }>(
            `/analytics/distribution?${qDist.toString()}`
          ),
        ]);
        setLocations(locs);
        setOverview(ov);
        setTrends(tr.series);
        setPrioDist(dist.priority_distribution);
      } catch (err: any) {
        setError(err.message || "Failed to load overview metrics.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [days, locationFilter]
  );

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  if (loading && !overview) return <LoadingCards count={6} />;
  if (error) return <InfoBanner tone="error" title="Overview Unavailable" message={error} />;
  if (!overview) return null;

  const kpis = [
    {
      label: "Monitored Assets",
      value: overview.total_locations,
      icon: MapPin,
      accent: "text-[#22D3EE]",
      hint: "Open 3D Living City",
      onClick: () => onNavigate("city"),
    },
    {
      label: `Inspections (${days}d)`,
      value: overview.inspections_completed,
      icon: Camera,
      accent: "text-[#A78BFA]",
      hint: "Open Inspection History",
      onClick: () => onNavigate("inspection"),
    },
    {
      label: "Open Issues",
      value: overview.open_maintenance_issues,
      icon: Wrench,
      accent: "text-[#FBBF24]",
      hint: "Filter Open Tasks",
      onClick: () => onDrilldown("maintenance", { taskPreset: "active" }),
    },
    {
      label: "Critical Locations",
      value: overview.critical_priority_locations,
      icon: AlertOctagon,
      accent: "text-[#FB7185]",
      hint: "Filter Critical Risk",
      onClick: () => onDrilldown("risk", { riskPriority: "Critical" }),
    },
    {
      label: "Resolved Tasks",
      value: overview.resolved_tasks,
      icon: CheckCircle2,
      accent: "text-[#34D399]",
      hint: "View Resolved Tasks",
      onClick: () => onDrilldown("maintenance", { taskPreset: "resolved" }),
    },
    {
      label: "Verification Pending",
      value: overview.verification_pending,
      icon: ClipboardCheck,
      accent: "text-[#22D3EE]",
      hint: "Review Pending Queue",
      onClick: () => onDrilldown("verification", { verificationStatus: "Pending" }),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Command Filter & Quick Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {overview.synthetic_data_present && <SyntheticBadge label="Synthetic Baseline Mode" />}
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            aria-label="Overview date range filter"
            className={`${inputClassName} w-auto`}
          >
            <option value={7}>Last 7 Days</option>
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
          </select>

          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            aria-label="Overview location filter"
            className={`${inputClassName} w-auto max-w-[240px]`}
          >
            <option value="">All Drainage Locations</option>
            {locations.map((l) => (
              <option key={l.id} value={String(l.id)}>
                {l.code} — {l.name}
              </option>
            ))}
          </select>

          <Button variant="secondary" size="sm" onClick={() => loadAll(true)} disabled={refreshing}>
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="primary" size="sm" onClick={() => onNavigate("city")}>
            <Building2 className="h-3.5 w-3.5" /> Living City
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onNavigate("inspection")}>
            <Camera className="h-3.5 w-3.5 text-[#A78BFA]" /> AI Inspection
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onNavigate("rainfall")}>
            <CloudRain className="h-3.5 w-3.5 text-[#22D3EE]" /> Rainfall Lab
          </Button>
        </div>
      </div>

      {/* Clickable Animated KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <Card
              key={k.label}
              variant="interactive"
              onClick={k.onClick}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  k.onClick();
                }
              }}
              className="group p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#94A3B8]">{k.label}</span>
                <Icon className={`h-4 w-4 ${k.accent}`} />
              </div>
              <div className="mt-3 text-2xl font-bold tracking-tight text-[#F1F5F9]">
                <AnimatedCounter value={k.value} />
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-[#64748B] group-hover:text-[#22D3EE]">
                <span>{k.hint}</span>
                <ArrowUpRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </div>
            </Card>
          );
        })}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#F1F5F9]">Inspection & Resolution Trends</h3>
              <p className="text-xs text-[#94A3B8]">
                Completion Rate: <span className="font-mono text-[#34D399]">{overview.completion_rate_pct}%</span> · Avg Exposure:{" "}
                <span className="font-mono text-[#22D3EE]">{overview.avg_rainfall_exposure}/100</span>
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trends}>
                <defs>
                  <linearGradient id="miCyanGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22D3EE" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#22D3EE" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="miEmeraldGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#34D399" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#34D399" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#24364B" />
                <XAxis dataKey="date" tick={{ fill: "#94A3B8", fontSize: 10 }} tickFormatter={(v) => v.slice(5)} />
                <YAxis allowDecimals={false} tick={{ fill: "#94A3B8", fontSize: 11 }} />
                <RechartsTooltip
                  contentStyle={{
                    backgroundColor: "#16243A",
                    borderColor: "#24364B",
                    borderRadius: 10,
                    fontSize: 12,
                    color: "#F1F5F9",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="inspections"
                  name="Inspections"
                  stroke="#22D3EE"
                  fill="url(#miCyanGrad)"
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="tasks_resolved"
                  name="Resolved Tasks"
                  stroke="#34D399"
                  fill="url(#miEmeraldGrad)"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#F1F5F9]">Priority Distribution</h3>
              <p className="text-xs text-[#94A3B8]">Click a bar to drill down into Risk Intelligence</p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={prioDist}>
                <CartesianGrid strokeDasharray="3 3" stroke="#24364B" />
                <XAxis dataKey="name" tick={{ fill: "#94A3B8", fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fill: "#94A3B8", fontSize: 11 }} />
                <RechartsTooltip
                  contentStyle={{
                    backgroundColor: "#16243A",
                    borderColor: "#24364B",
                    borderRadius: 10,
                    fontSize: 12,
                  }}
                />
                <Bar
                  dataKey="value"
                  name="Locations"
                  radius={[6, 6, 0, 0]}
                  className="cursor-pointer"
                  onClick={(entry: any) => {
                    if (entry?.name) onDrilldown("risk", { riskPriority: entry.name });
                  }}
                >
                  {prioDist.map((entry) => (
                    <Cell key={entry.name} fill={PRIO_COLORS[entry.name] || "#22D3EE"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Critical Locations & Activity Feed */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#F1F5F9]">Critical Alert Panel</h3>
              <p className="text-xs text-[#94A3B8]">Locations scoring 75–100 on the Maintenance Priority Index</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onDrilldown("risk", { riskPriority: "Critical" })}>
              Filter Critical →
            </Button>
          </div>

          {overview.critical_locations.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-5 w-5 text-[#34D399]" />}
              title="No Critical Priority Locations"
              description="No drainage assets currently fall in the 75–100 Critical priority band for this filter."
            />
          ) : (
            <div className="space-y-3">
              {overview.critical_locations.map((loc) => (
                <div
                  key={loc.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-[#FB7185]/35 bg-[#0B1424] p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#22D3EE]">{loc.code}</span>
                      <span className="truncate text-xs font-semibold text-[#F1F5F9]">{loc.name}</span>
                      <PriorityBadge level="Critical" score={loc.priority_score} />
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-[#94A3B8]">{loc.reason}</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        onSelectLocation(loc.id);
                        onNavigate("city");
                      }}
                    >
                      3D View <ArrowUpRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 lg:col-span-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">Recent Activity Feed</h3>
            <p className="text-xs text-[#94A3B8]">Live inspections, task transitions, and verifications</p>
          </div>
          {overview.recent_activity.length === 0 ? (
            <EmptyState
              icon={<Camera className="h-5 w-5" />}
              title="No Activity in Range"
              description="Adjust the date or location filter to view historical events."
            />
          ) : (
            <div className="space-y-2.5">
              {overview.recent_activity.map((act, idx) => (
                <div key={idx} className="rounded-xl border border-[#24364B] bg-[#0B1424] px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-[#F1F5F9]">{act.title}</span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                        act.type === "inspection"
                          ? "bg-[#A78BFA]/15 text-[#A78BFA]"
                          : act.type === "verification"
                          ? "bg-[#34D399]/15 text-[#34D399]"
                          : "bg-[#22D3EE]/15 text-[#22D3EE]"
                      }`}
                    >
                      {act.type}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-[#94A3B8]">{act.detail}</div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <InfoBanner
        tone="info"
        message="Operational Scope: DRAINSENTINEL AI monitors visible surface drainage conditions and environmental indicators to prioritise maintenance. Scores do not constitute flood probability forecasts or underground capacity measurements."
      />
    </div>
  );
}
