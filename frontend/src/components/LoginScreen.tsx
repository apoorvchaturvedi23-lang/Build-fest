import React, { useEffect, useState } from "react";
import { ArrowRight, Droplets, KeyRound, ShieldCheck, UserPlus } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { InfoBanner } from "./Badges";
import { Button, Card, inputClassName } from "./ui";

interface DemoAccount {
  email: string;
  role: string;
  label: string;
}

export function LoginScreen() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("operator@drainsentinel.ai");
  const [password, setPassword] = useState("SentinelDemo2026!");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState("municipal_operator");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => {
    api
      .get<{ demo_mode: boolean; accounts: DemoAccount[] }>("/auth/demo-accounts")
      .then((res) => {
        if (res.demo_mode) setDemoAccounts(res.accounts);
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await register(email, fullName, password, role);
      }
    } catch (err: any) {
      setError(err?.message || "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const quickDemoLogin = async (demoEmail: string) => {
    setError(null);
    setEmail(demoEmail);
    setPassword("SentinelDemo2026!");
    setSubmitting(true);
    try {
      await login(demoEmail, "SentinelDemo2026!");
    } catch (err: any) {
      setError(err?.message || "Demo sign-in failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[#080F1D] px-4 py-10">
      <div className="mx-auto grid w-full max-w-5xl gap-6 lg:grid-cols-12">
        <Card variant="default" className="flex flex-col justify-between p-8 lg:col-span-6">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-3 py-1 text-[11px] font-semibold tracking-wider text-[#22D3EE]">
              <Droplets className="h-3.5 w-3.5" />
              MIDNIGHT INTELLIGENCE · URBAN INFRASTRUCTURE
            </div>
            <h1 className="mt-5 text-3xl font-bold tracking-tight text-[#F1F5F9] sm:text-4xl">
              DRAINSENTINEL <span className="text-[#22D3EE]">AI</span>
            </h1>
            <p className="mt-2 text-sm font-medium text-[#06B6D4]">
              See the Risk. Predict the Need. Prevent the Crisis.
            </p>
            <p className="mt-4 text-sm leading-relaxed text-[#94A3B8]">
              Unified municipal command platform connecting surface computer vision, geospatial asset monitoring,
              Open-Meteo rainfall scenarios, explainable maintenance priority scoring, crew routing, and before-and-after verification.
            </p>
          </div>

          <div className="mt-8">
            <InfoBanner
              tone="info"
              title="Engineering Transparency"
              message="DRAINSENTINEL AI provides drainage maintenance intelligence. Surface photographs reveal visible grate conditions, not underground hydraulic capacity, and priority scores are maintenance indexes rather than flood predictions."
            />
          </div>
        </Card>

        <Card variant="elevated" className="p-6 sm:p-8 lg:col-span-6">
          <div className="flex items-center justify-between border-b border-[#24364B] pb-4">
            <h2 className="text-lg font-semibold text-[#F1F5F9]">
              {mode === "login" ? "Command Centre Sign In" : "Register Operator Account"}
            </h2>
            <button
              type="button"
              onClick={() => {
                setMode(mode === "login" ? "register" : "login");
                setError(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22D3EE] hover:text-[#06B6D4]"
            >
              {mode === "login" ? (
                <>
                  <UserPlus className="h-3.5 w-3.5" /> Create Account
                </>
              ) : (
                <>
                  <KeyRound className="h-3.5 w-3.5" /> Existing User Sign In
                </>
              )}
            </button>
          </div>

          {error && (
            <div className="mt-4">
              <InfoBanner tone="error" message={error} />
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {mode === "register" && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#94A3B8]">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jordan Rivera"
                  className={inputClassName}
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#94A3B8]">Municipal Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClassName}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#94A3B8]">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClassName}
              />
            </div>

            {mode === "register" && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#94A3B8]">Operational Role</label>
                <select value={role} onChange={(e) => setRole(e.target.value)} className={inputClassName}>
                  <option value="municipal_operator">Municipal Operator</option>
                  <option value="field_inspector">Field Inspector</option>
                  <option value="maintenance_supervisor">Maintenance Supervisor</option>
                  <option value="reviewer">QA Reviewer</option>
                </select>
              </div>
            )}

            <Button type="submit" disabled={submitting} className="w-full py-2.5 text-sm">
              {submitting ? "Authenticating..." : mode === "login" ? "Enter Command Centre" : "Create Account"}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          {demoAccounts.length > 0 && (
            <div className="mt-6 border-t border-[#24364B] pt-5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#34D399]" />
                  Demo Mode Quick Sign-In
                </span>
                <span className="font-mono text-[11px] text-[#64748B]">pw: SentinelDemo2026!</span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {demoAccounts.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    disabled={submitting}
                    onClick={() => quickDemoLogin(acc.email)}
                    className="flex items-center justify-between rounded-lg border border-[#24364B] bg-[#0B1424] px-3 py-2 text-left text-xs transition hover:border-[#22D3EE]/50 hover:bg-[#1C2B40]"
                  >
                    <div>
                      <div className="font-semibold text-[#F1F5F9]">{acc.label}</div>
                      <div className="font-mono text-[10px] text-[#64748B]">{acc.email}</div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-[#22D3EE]" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
