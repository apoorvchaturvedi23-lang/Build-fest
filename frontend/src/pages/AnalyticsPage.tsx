import { useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, getStoredToken } from "../api/client";
import { InfoBanner, LoadingCards } from "../components/Badges";
import { AnimatedCounter, Button, Card, inputClassName } from "../components/ui";
import { useToast } from "../context/ToastContext";
import type { LocationSummary } from "../types";

const COLORS = ["#22D3EE", "#34D399", "#FBBF24", "#FB7185", "#A78BFA", "#06B6D4"];

export function AnalyticsPage() {
  const { notify } = useToast();
  const [days, setDays] = useState(30);
  const [district, setDistrict] = useState("");
  const [category, setCategory] = useState("");
  const [locations, setLocations] = useState<LocationSummary[]>([]);
  const [overview, setOverview] = useState<any>(null);
  const [trends, setTrends] = useState<any[]>([]);
  const [dist, setDist] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = async () => {
    setLoading(true);
    setError(null);
    try {
      const qOv = new URLSearchParams({ days: String(days) });
      const qTr = new URLSearchParams({ days: String(Math.min(days, 90)) });
      const qDist = new URLSearchParams();
      if (district) {
        qOv.set("district", district);
        qTr.set("district", district);
        qDist.set("district", district);
      }
      if (category) qDist.set("category", category);

      const [locs, ov, tr, d] = await Promise.all([
        api.get<LocationSummary[]>("/locations"),
        api.get<any>(`/analytics/overview?${qOv.toString()}`),
        api.get<{ series: any[] }>(`/analytics/trends?${qTr.toString()}`),
        api.get<any>(`/analytics/distribution?${qDist.toString()}`),
      ]);
      setLocations(locs);
      setOverview(ov);
      setTrends(tr.series);
      setDist(d);
    } catch (err: any) {
      setError(err.message || "Failed to load analytics.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, [days, district, category]);

  const districts = Array.from(new Set(locations.map((l) => l.district))).sort();

  const downloadCsv = async () => {
    try {
      const token = getStoredToken();
      const params = district ? `?district=${encodeURIComponent(district)}` : "";
      const res = await fetch(`/api/analytics/export.csv${params}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error("CSV export failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "drainsentinel_analytics_report.csv";
      a.click();
      URL.revokeObjectURL(url);
      notify("Exported CSV analytics report.", "success");
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className={`${inputClassName} w-auto`}>
            <option value={7}>Last 7 Days</option>
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
          </select>

          <select value={district} onChange={(e) => setDistrict(e.target.value)} className={`${inputClassName} w-auto`}>
            <option value="">All Districts</option>
            {districts.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputClassName} w-auto`}>
            <option value="">All Blockage Categories</option>
            {[
              "Clear drainage",
              "Leaf blockage",
              "Plastic waste",
              "Sediment accumulation",
              "Mixed blockage",
              "Damaged grate",
              "Standing water",
              "Unknown / uncertain",
            ].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <Button variant="primary" size="sm" onClick={downloadCsv}>
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print / Save PDF
          </Button>
        </div>
      </Card>

      {error && <InfoBanner tone="error" message={error} />}
      {loading && <LoadingCards count={4} />}

      {!loading && overview && dist && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Card className="p-4">
              <div className="text-xs text-[#94A3B8]">Completion Rate</div>
              <div className="mt-2 text-2xl font-bold text-[#34D399]">
                <AnimatedCounter value={overview.completion_rate_pct} decimals={1} suffix="%" />
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-[#94A3B8]">Avg Resolution Time</div>
              <div className="mt-2 text-2xl font-bold text-[#22D3EE]">
                <AnimatedCounter value={overview.avg_resolution_hours} decimals={1} suffix=" hrs" />
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-[#94A3B8]">Inspections ({days}d)</div>
              <div className="mt-2 text-2xl font-bold text-[#F1F5F9]">
                <AnimatedCounter value={overview.inspections_completed} />
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-[#94A3B8]">Verification Pending</div>
              <div className="mt-2 text-2xl font-bold text-[#FBBF24]">
                <AnimatedCounter value={overview.verification_pending} />
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="p-5 lg:col-span-6">
              <h3 className="mb-3 text-sm font-semibold text-[#F1F5F9]">Inspection & Task Trends</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trends}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#24364B" />
                    <XAxis dataKey="date" tick={{ fill: "#94A3B8", fontSize: 10 }} tickFormatter={(v) => v.slice(5)} />
                    <YAxis allowDecimals={false} tick={{ fill: "#94A3B8", fontSize: 11 }} />
                    <RechartsTooltip contentStyle={{ backgroundColor: "#16243A", borderColor: "#24364B", fontSize: 12 }} />
                    <Area type="monotone" dataKey="inspections" name="Inspections" stroke="#22D3EE" fill="#22D3EE" fillOpacity={0.2} />
                    <Area type="monotone" dataKey="tasks_created" name="Tasks Created" stroke="#FBBF24" fill="#FBBF24" fillOpacity={0.15} />
                    <Area type="monotone" dataKey="tasks_resolved" name="Resolved" stroke="#34D399" fill="#34D399" fillOpacity={0.2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-5 lg:col-span-6">
              <h3 className="mb-3 text-sm font-semibold text-[#F1F5F9]">Blockage Category Distribution</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dist.blockage_distribution} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="#24364B" />
                    <XAxis type="number" allowDecimals={false} tick={{ fill: "#94A3B8", fontSize: 11 }} />
                    <YAxis dataKey="name" type="category" width={135} tick={{ fill: "#F1F5F9", fontSize: 11 }} />
                    <RechartsTooltip contentStyle={{ backgroundColor: "#16243A", borderColor: "#24364B", fontSize: 12 }} />
                    <Bar dataKey="value" name="Inspections" radius={[0, 6, 6, 0]}>
                      {dist.blockage_distribution.map((_: any, idx: number) => (
                        <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="p-5 lg:col-span-4">
              <h3 className="mb-3 text-sm font-semibold text-[#F1F5F9]">Verification Outcomes</h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={dist.verification_outcomes}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={75}
                      paddingAngle={4}
                    >
                      {dist.verification_outcomes.map((entry: any) => (
                        <Cell
                          key={entry.name}
                          fill={entry.name === "Approved" ? "#34D399" : entry.name === "Rejected" ? "#FB7185" : "#FBBF24"}
                        />
                      ))}
                    </Pie>
                    <RechartsTooltip contentStyle={{ backgroundColor: "#16243A", borderColor: "#24364B", fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex justify-center gap-4 text-xs text-[#94A3B8]">
                {dist.verification_outcomes.map((v: any) => (
                  <span key={v.name}>
                    {v.name}: <strong className="font-mono text-[#F1F5F9]">{v.value}</strong>
                  </span>
                ))}
              </div>
            </Card>

            <Card className="p-5 lg:col-span-8">
              <h3 className="mb-3 text-sm font-semibold text-[#F1F5F9]">Geographic District Clusters</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#24364B] text-[#64748B]">
                    <tr>
                      <th className="py-2 pr-4">District</th>
                      <th className="py-2 pr-4">Assets</th>
                      <th className="py-2 pr-4">Avg Priority Score</th>
                      <th className="py-2">Open Tasks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#24364B]/70">
                    {dist.district_clusters.map((c: any) => (
                      <tr key={c.district}>
                        <td className="py-2.5 pr-4 font-semibold text-[#F1F5F9]">{c.district}</td>
                        <td className="py-2.5 pr-4 font-mono text-[#94A3B8]">{c.locations}</td>
                        <td className="py-2.5 pr-4 font-mono text-[#22D3EE]">{c.avg_priority_score} / 100</td>
                        <td className="py-2.5 font-mono text-[#FBBF24]">{c.open_tasks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
