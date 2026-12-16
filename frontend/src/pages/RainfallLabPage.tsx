import { useEffect, useState } from "react";
import { CloudRain, RefreshCw, Save, Sliders } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import { InfoBanner, PriorityBadge } from "../components/Badges";
import { Button, Card, inputClassName } from "../components/ui";
import { useToast } from "../context/ToastContext";
import type { LocationSummary } from "../types";

interface WeatherRecord {
  id: number;
  location_id: number;
  source: string;
  observed_rain_mm: number | null;
  forecast_rain_24h_mm: number | null;
  intensity_mm_hr: number | null;
  rainfall_exposure_score: number;
  fetched_at: string;
}

interface SimLocationResult {
  location_id: number;
  location_code: string;
  location_name: string;
  district: string;
  baseline_priority_score: number;
  simulated_priority_score: number;
  delta: number;
  simulated_priority_level: string;
  simulated_rainfall_exposure: number;
}

const PRESETS = [
  { label: "Light Drizzle", rain24h: 15, intensity: 5 },
  { label: "Moderate Monsoon", rain24h: 55, intensity: 18 },
  { label: "Heavy Cloudburst", rain24h: 105, intensity: 35 },
  { label: "Extreme Scenario", rain24h: 165, intensity: 55 },
];

const SOURCE_LABELS: Record<string, { label: string; cls: string }> = {
  open_meteo_observed: { label: "Actual Observation (Open-Meteo)", cls: "border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]" },
  open_meteo_forecast: { label: "Forecast (Open-Meteo)", cls: "border-[#22D3EE]/40 bg-[#22D3EE]/10 text-[#22D3EE]" },
  user_scenario: { label: "User-Entered Scenario", cls: "border-[#A78BFA]/40 bg-[#A78BFA]/10 text-[#A78BFA]" },
  simulated: { label: "Simulated Baseline", cls: "border-[#FBBF24]/40 bg-[#FBBF24]/10 text-[#FBBF24]" },
};

export function RainfallLabPage({ selectedLocationId }: { selectedLocationId: number | null }) {
  const { notify } = useToast();
  const [locations, setLocations] = useState<LocationSummary[]>([]);
  const [locId, setLocId] = useState<number>(selectedLocationId || 1);
  const [weatherInfo, setWeatherInfo] = useState<{
    fetch_status: string;
    fetch_message: string;
    current: WeatherRecord | null;
    history: WeatherRecord[];
  } | null>(null);
  const [fetchingWeather, setFetchingWeather] = useState(false);

  const [rain24h, setRain24h] = useState(65);
  const [intensityHr, setIntensityHr] = useState(24);
  const [simResult, setSimResult] = useState<{
    rainfall_exposure_score: number;
    locations: SimLocationResult[];
    disclaimer: string;
  } | null>(null);
  const [savingScenario, setSavingScenario] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<LocationSummary[]>("/locations")
      .then((locs) => {
        setLocations(locs);
        const initial = selectedLocationId || locs[0]?.id;
        if (initial) {
          setLocId(initial);
          loadWeather(initial, false);
        }
      })
      .catch((err) => setError(err.message));
  }, []);

  const loadWeather = async (targetId: number, refresh: boolean) => {
    setFetchingWeather(true);
    setError(null);
    try {
      const res = await api.get<any>(`/weather/location/${targetId}?refresh=${refresh}`);
      setWeatherInfo(res);
      if (refresh) {
        notify(`Weather telemetry updated (${res.fetch_status}).`, res.fetch_status === "fallback_error" ? "warning" : "info");
      }
    } catch (err: any) {
      setError(err.message || "Weather request failed.");
    } finally {
      setFetchingWeather(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      api
        .post<any>("/weather/simulate", {
          rainfall_mm_24h: rain24h,
          intensity_mm_hr: intensityHr,
          save_as_scenario: false,
        })
        .then(setSimResult)
        .catch(() => {});
    }, 150);
    return () => clearTimeout(t);
  }, [rain24h, intensityHr]);

  const saveScenario = async () => {
    setSavingScenario(true);
    setError(null);
    try {
      await api.post("/weather/simulate", {
        location_id: locId,
        rainfall_mm_24h: rain24h,
        intensity_mm_hr: intensityHr,
        save_as_scenario: true,
      });
      notify(`Saved rainfall scenario for asset #${locId} and recalculated Priority Score.`, "success");
      loadWeather(locId, false);
    } catch (err: any) {
      setError(err.message || "Failed to save scenario.");
    } finally {
      setSavingScenario(false);
    }
  };

  const cur = weatherInfo?.current;
  const srcBadge = cur ? SOURCE_LABELS[cur.source] || SOURCE_LABELS.simulated : null;
  const selectedSim = simResult?.locations.find((l) => l.location_id === locId);
  const chartData = simResult?.locations.slice(0, 6).map((l) => ({
    code: l.location_code,
    Baseline: l.baseline_priority_score,
    Simulated: l.simulated_priority_score,
  })) || [];

  return (
    <div className="space-y-6">
      <InfoBanner
        tone="info"
        title="Rainfall Scenario Simulator (Maintenance Sensitivity Only — Not a Flood Prediction)"
        message="Compares actual Open-Meteo observations/forecasts against user-entered rainfall scenarios to model Maintenance Priority Score sensitivity. Simulated rainfall scenarios do not predict urban flooding."
      />

      {error && <InfoBanner tone="error" message={error} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Live Weather & History */}
        <Card className="space-y-4 p-5 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24364B] pb-3">
            <div className="flex items-center gap-2">
              <CloudRain className="h-4 w-4 text-[#22D3EE]" />
              <h3 className="text-sm font-semibold text-[#F1F5F9]">Location Weather Observations</h3>
            </div>
            <Button variant="primary" size="sm" disabled={fetchingWeather} onClick={() => loadWeather(locId, true)}>
              <RefreshCw className={`h-3.5 w-3.5 ${fetchingWeather ? "animate-spin" : ""}`} />
              Fetch Live Open-Meteo
            </Button>
          </div>

          <select
            value={locId}
            onChange={(e) => {
              const id = Number(e.target.value);
              setLocId(id);
              loadWeather(id, false);
            }}
            className={inputClassName}
          >
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.code} — {l.name} ({l.latitude.toFixed(3)}, {l.longitude.toFixed(3)})
              </option>
            ))}
          </select>

          {weatherInfo && (
            <div className="rounded-xl border border-[#24364B] bg-[#0B1424] px-3 py-2 text-xs text-[#94A3B8]">
              <span className="font-mono text-[#22D3EE]">[{weatherInfo.fetch_status}]</span> {weatherInfo.fetch_message}
            </div>
          )}

          {cur && (
            <div className="space-y-3">
              {srcBadge && (
                <span className={`inline-block rounded-md border px-2.5 py-1 text-xs font-medium ${srcBadge.cls}`}>
                  {srcBadge.label}
                </span>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div className="cmd-panel-subtle rounded-xl p-3">
                  <div className="text-[11px] text-[#64748B]">Observed Rain</div>
                  <div className="mt-1 font-mono text-sm font-bold text-[#F1F5F9]">
                    {cur.observed_rain_mm !== null ? `${cur.observed_rain_mm} mm` : "N/A"}
                  </div>
                </div>
                <div className="cmd-panel-subtle rounded-xl p-3">
                  <div className="text-[11px] text-[#64748B]">24h Forecast</div>
                  <div className="mt-1 font-mono text-sm font-bold text-[#22D3EE]">
                    {cur.forecast_rain_24h_mm !== null ? `${cur.forecast_rain_24h_mm} mm` : "N/A"}
                  </div>
                </div>
                <div className="cmd-panel-subtle rounded-xl p-3">
                  <div className="text-[11px] text-[#64748B]">Peak Intensity</div>
                  <div className="mt-1 font-mono text-sm font-bold text-[#FBBF24]">
                    {cur.intensity_mm_hr !== null ? `${cur.intensity_mm_hr} mm/h` : "N/A"}
                  </div>
                </div>
                <div className="cmd-panel-subtle rounded-xl p-3">
                  <div className="text-[11px] text-[#64748B]">Exposure Score</div>
                  <div className="mt-1 font-mono text-sm font-bold text-[#34D399]">
                    {cur.rainfall_exposure_score} / 100
                  </div>
                </div>
              </div>
            </div>
          )}

          {weatherInfo && weatherInfo.history.length > 0 && (
            <div>
              <div className="mb-2 text-xs font-semibold text-[#94A3B8]">Telemetry & Scenario History</div>
              <div className="max-h-48 space-y-1.5 overflow-y-auto">
                {weatherInfo.history.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between rounded-lg border border-[#24364B] bg-[#0B1424] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono text-[11px] text-[#22D3EE]">{h.source}</span>
                      <span className="ml-2 text-[#64748B]">{new Date(h.fetched_at).toLocaleString()}</span>
                    </div>
                    <div className="font-mono text-[#F1F5F9]">{h.rainfall_exposure_score}/100</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>

        {/* Right: Interactive Scenario Presets, Sliders & Explanation */}
        <Card className="space-y-4 p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24364B] pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-[#22D3EE]" />
              <h3 className="text-sm font-semibold text-[#F1F5F9]">Interactive Rainfall Scenario Simulator</h3>
            </div>
            <span className="rounded border border-[#A78BFA]/40 bg-[#A78BFA]/10 px-2 py-0.5 font-mono text-xs text-[#A78BFA]">
              Simulated Exposure: {simResult?.rainfall_exposure_score ?? "-"}/100
            </span>
          </div>

          {/* Scenario Presets */}
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <Button
                key={p.label}
                variant={rain24h === p.rain24h && intensityHr === p.intensity ? "primary" : "secondary"}
                size="sm"
                onClick={() => {
                  setRain24h(p.rain24h);
                  setIntensityHr(p.intensity);
                }}
              >
                {p.label} ({p.rain24h}mm)
              </Button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-[#94A3B8]">Simulated 24h Rainfall</span>
                <span className="font-mono font-bold text-[#22D3EE]">{rain24h} mm</span>
              </div>
              <input
                type="range"
                min={0}
                max={200}
                value={rain24h}
                onChange={(e) => setRain24h(Number(e.target.value))}
                className="w-full accent-[#22D3EE]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-[#94A3B8]">Simulated Peak Intensity</span>
                <span className="font-mono font-bold text-[#FBBF24]">{intensityHr} mm/hr</span>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                value={intensityHr}
                onChange={(e) => setIntensityHr(Number(e.target.value))}
                className="w-full accent-[#FBBF24]"
              />
            </div>
          </div>

          {/* Score Delta Explanation for Selected Location */}
          {selectedSim && (
            <div className="rounded-xl border border-[#24364B] bg-[#0B1424] p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#F1F5F9]">
                  Impact Explanation for {selectedSim.location_code}
                </span>
                <span
                  className={`font-mono font-bold ${
                    selectedSim.delta > 0
                      ? "text-[#FB7185]"
                      : selectedSim.delta < 0
                      ? "text-[#34D399]"
                      : "text-[#94A3B8]"
                  }`}
                >
                  {selectedSim.baseline_priority_score} → {selectedSim.simulated_priority_score} (
                  {selectedSim.delta > 0 ? `+${selectedSim.delta}` : selectedSim.delta})
                </span>
              </div>
              <p className="mt-1 text-[#94A3B8]">
                Adjusting simulated rainfall to {rain24h}mm/24h at {intensityHr}mm/hr sets Rainfall Exposure to{" "}
                <strong className="text-[#22D3EE]">{selectedSim.simulated_rainfall_exposure}/100</strong> (30% default
                weight), shifting {selectedSim.location_name}&apos;s Maintenance Priority to{" "}
                <strong className="text-[#F1F5F9]">{selectedSim.simulated_priority_level}</strong>.
              </p>
              <Button
                variant="secondary"
                size="sm"
                disabled={savingScenario}
                onClick={saveScenario}
                className="mt-2.5"
              >
                <Save className="h-3.5 w-3.5 text-[#34D399]" />
                {savingScenario ? "Saving..." : `Persist Scenario for ${selectedSim.location_code}`}
              </Button>
            </div>
          )}

          {/* Scenario Comparison Chart */}
          {chartData.length > 0 && (
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#24364B" />
                  <XAxis dataKey="code" tick={{ fill: "#94A3B8", fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fill: "#94A3B8", fontSize: 11 }} />
                  <RechartsTooltip contentStyle={{ backgroundColor: "#16243A", borderColor: "#24364B", fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="Baseline" fill="#64748B" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Simulated" fill="#22D3EE" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Comparison Table */}
          {simResult && (
            <div className="max-h-56 overflow-y-auto rounded-xl border border-[#24364B]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[#24364B] bg-[#16243A] text-[#94A3B8]">
                  <tr>
                    <th className="px-3 py-2">Asset</th>
                    <th className="px-3 py-2">Baseline</th>
                    <th className="px-3 py-2">Simulated</th>
                    <th className="px-3 py-2">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#24364B]/70">
                  {simResult.locations.map((row) => (
                    <tr key={row.location_id} className="hover:bg-[#1C2B40]">
                      <td className="px-3 py-2">
                        <span className="font-mono text-[#22D3EE]">{row.location_code}</span>{" "}
                        <span className="text-[#F1F5F9]">{row.location_name}</span>
                      </td>
                      <td className="px-3 py-2 font-mono text-[#94A3B8]">{row.baseline_priority_score}</td>
                      <td className="px-3 py-2">
                        <PriorityBadge level={row.simulated_priority_level} score={row.simulated_priority_score} />
                      </td>
                      <td
                        className={`px-3 py-2 font-mono font-semibold ${
                          row.delta > 0 ? "text-[#FB7185]" : row.delta < 0 ? "text-[#34D399]" : "text-[#94A3B8]"
                        }`}
                      >
                        {row.delta > 0 ? `+${row.delta}` : row.delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
