import React, { useEffect, useState } from "react";
import { Save, Shield, Sliders, Users } from "lucide-react";
import { api } from "../api/client";
import { InfoBanner } from "../components/Badges";
import { Button, Card, inputClassName } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import type { User, UserRole } from "../types";

const ROLES: UserRole[] = [
  "administrator",
  "municipal_operator",
  "field_inspector",
  "maintenance_supervisor",
  "reviewer",
];

export function SettingsPage() {
  const { user, organisation, refreshOrg } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.role === "administrator";

  const [fullName, setFullName] = useState(user?.full_name || "");
  const [notifEmail, setNotifEmail] = useState(user?.notification_email ?? true);
  const [notifCritical, setNotifCritical] = useState(user?.notification_critical_alerts ?? true);

  const [orgName, setOrgName] = useState(organisation?.name || "");
  const [orgCity, setOrgCity] = useState(organisation?.city || "");
  const [weatherEnabled, setWeatherEnabled] = useState(organisation?.weather_source_enabled ?? true);
  const [demoMode, setDemoMode] = useState(organisation?.demo_mode ?? true);
  const [weights, setWeights] = useState(
    organisation?.priority_weights || {
      blockage_severity: 0.35,
      rainfall_exposure: 0.3,
      terrain_vulnerability: 0.2,
      historical_waterlogging: 0.15,
    }
  );

  const [usersList, setUsersList] = useState<User[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.get<User[]>("/users").then(setUsersList).catch(() => {});
    if (user && ["administrator", "reviewer", "maintenance_supervisor"].includes(user.role)) {
      api.get<any[]>("/audit-logs?limit=25").then(setAuditLogs).catch(() => {});
    }
  }, [user]);

  const weightSum =
    weights.blockage_severity +
    weights.rainfall_exposure +
    weights.terrain_vulnerability +
    weights.historical_waterlogging;

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErr(null);
    try {
      await api.patch(`/users/${user.id}`, {
        full_name: fullName,
        notification_email: notifEmail,
        notification_critical_alerts: notifCritical,
      });
      notify("Profile and notification preferences saved.", "success");
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const saveOrganisationAndWeights = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (Math.abs(weightSum - 1.0) > 0.02) {
      setErr(`Priority weights must sum to 1.00 (currently ${weightSum.toFixed(2)}).`);
      return;
    }
    try {
      await api.patch("/organisation", {
        name: orgName,
        city: orgCity,
        weather_source_enabled: weatherEnabled,
        demo_mode: demoMode,
        priority_weights: weights,
      });
      await refreshOrg();
      notify("Organisation settings saved and asset priorities recalculated.", "success");
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const updateUserRole = async (targetId: number, role: UserRole) => {
    setErr(null);
    try {
      const updated = await api.patch<User>(`/users/${targetId}`, { role });
      setUsersList((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      notify(`Updated role for ${updated.email} to ${role}.`, "success");
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <div className="space-y-6">
      {err && <InfoBanner tone="error" message={err} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-5">
          <form onSubmit={saveProfile} className="space-y-4">
            <div className="flex items-center gap-2 border-b border-[#24364B] pb-3">
              <Shield className="h-4 w-4 text-[#22D3EE]" />
              <h3 className="text-sm font-semibold text-[#F1F5F9]">Profile & Alert Preferences</h3>
            </div>

            <div>
              <label className="mb-1 block text-xs text-[#64748B]">Email</label>
              <input
                type="text"
                disabled
                value={user?.email || ""}
                className={`${inputClassName} font-mono text-[#64748B]`}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Full Name</label>
              <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputClassName} />
            </div>

            <div className="space-y-2 pt-1 text-xs text-[#94A3B8]">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={notifEmail}
                  onChange={(e) => setNotifEmail(e.target.checked)}
                  className="accent-[#22D3EE]"
                />
                Enable operational email digests
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={notifCritical}
                  onChange={(e) => setNotifCritical(e.target.checked)}
                  className="accent-[#22D3EE]"
                />
                Instant alerts when assets cross Critical Priority (75+)
              </label>
            </div>

            <Button type="submit" size="sm">
              <Save className="h-3.5 w-3.5" /> Save Profile
            </Button>
          </form>
        </Card>

        <Card className="p-5 lg:col-span-7">
          <form onSubmit={saveOrganisationAndWeights} className="space-y-4">
            <div className="flex items-center justify-between border-b border-[#24364B] pb-3">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-[#22D3EE]" />
                <h3 className="text-sm font-semibold text-[#F1F5F9]">
                  Organisation, Data Sources & Formula Weights
                </h3>
              </div>
              {!isAdmin && <span className="text-[11px] text-[#FBBF24]">Admin role required</span>}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Organisation Name</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className={`${inputClassName} disabled:opacity-60`}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Operating City / District</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={orgCity}
                  onChange={(e) => setOrgCity(e.target.value)}
                  className={`${inputClassName} disabled:opacity-60`}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5 text-xs text-[#94A3B8]">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={weatherEnabled}
                  onChange={(e) => setWeatherEnabled(e.target.checked)}
                  className="accent-[#22D3EE]"
                />
                Enable Open-Meteo Weather API
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={demoMode}
                  onChange={(e) => setDemoMode(e.target.checked)}
                  className="accent-[#22D3EE]"
                />
                Show Demo Mode Labels
              </label>
            </div>

            <div className="rounded-xl border border-[#24364B] bg-[#0B1424] p-3.5">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-[#F1F5F9]">Maintenance Priority Weights</span>
                <span
                  className={`font-mono font-bold ${
                    Math.abs(weightSum - 1.0) <= 0.02 ? "text-[#34D399]" : "text-[#FB7185]"
                  }`}
                >
                  Sum: {weightSum.toFixed(2)} (target 1.00)
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(
                  [
                    ["blockage_severity", "Blockage"],
                    ["rainfall_exposure", "Rainfall"],
                    ["terrain_vulnerability", "Terrain"],
                    ["historical_waterlogging", "Historical"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <label className="mb-1 block text-[11px] text-[#64748B]">{label}</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      disabled={!isAdmin}
                      value={weights[key]}
                      onChange={(e) => setWeights({ ...weights, [key]: Number(e.target.value) })}
                      className={`${inputClassName} font-mono disabled:opacity-60`}
                    />
                  </div>
                ))}
              </div>
            </div>

            {isAdmin && (
              <Button type="submit" variant="success" size="sm">
                <Save className="h-3.5 w-3.5" /> Save Settings & Recalculate Priorities
              </Button>
            )}
          </form>
        </Card>
      </div>

      <Card className="p-5">
        <div className="mb-3 flex items-center gap-2">
          <Users className="h-4 w-4 text-[#22D3EE]" />
          <h3 className="text-sm font-semibold text-[#F1F5F9]">Team & Role-Based Access Control</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#24364B] text-[#64748B]">
              <tr>
                <th className="py-2 pr-4">Name</th>
                <th className="py-2 pr-4">Email</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#24364B]/70">
              {usersList.map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5 pr-4 font-medium text-[#F1F5F9]">{u.full_name}</td>
                  <td className="py-2.5 pr-4 font-mono text-[#94A3B8]">{u.email}</td>
                  <td className="py-2.5 pr-4">
                    {isAdmin ? (
                      <select
                        value={u.role}
                        onChange={(e) => updateUserRole(u.id, e.target.value as UserRole)}
                        className={`${inputClassName} w-auto text-[#22D3EE]`}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-mono text-[#22D3EE]">{u.role}</span>
                    )}
                  </td>
                  <td className="py-2.5 text-[#34D399]">{u.is_active ? "Active" : "Disabled"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {auditLogs.length > 0 && (
        <Card className="p-5">
          <h3 className="mb-3 text-sm font-semibold text-[#F1F5F9]">Recent Security & Audit Trail</h3>
          <div className="max-h-60 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#24364B] text-[#64748B]">
                <tr>
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2">Entity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#24364B]/70">
                {auditLogs.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 pr-3 font-mono text-[11px] text-[#64748B]">
                      {new Date(a.created_at).toLocaleString()}
                    </td>
                    <td className="py-2 pr-3 text-[#F1F5F9]">{a.actor_email}</td>
                    <td className="py-2 pr-3 font-mono text-[#22D3EE]">{a.action}</td>
                    <td className="py-2 font-mono text-[#94A3B8]">
                      {a.entity_type} #{a.entity_id}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
