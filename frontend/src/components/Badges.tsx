import { AlertTriangle, Database, Info, Sparkles } from "lucide-react";
import type { PriorityLevel, TaskStatus } from "../types";

export function PriorityBadge({ level, score }: { level: PriorityLevel | string | null; score?: number | null }) {
  // Strict Midnight Intelligence colour rules:
  // Emerald = Low/Healthy, Cyan = Moderate, Amber = High/Warning, Coral = Critical
  const styles: Record<string, string> = {
    Critical: "bg-[#FB7185]/15 text-[#FB7185] border-[#FB7185]/40",
    High: "bg-[#FBBF24]/15 text-[#FBBF24] border-[#FBBF24]/40",
    Moderate: "bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE]/40",
    Low: "bg-[#34D399]/15 text-[#34D399] border-[#34D399]/40",
  };
  const dotColors: Record<string, string> = {
    Critical: "bg-[#FB7185]",
    High: "bg-[#FBBF24]",
    Moderate: "bg-[#22D3EE]",
    Low: "bg-[#34D399]",
  };
  const cls = styles[level || "Low"] || "bg-[#16243A] text-[#94A3B8] border-[#24364B]";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium ${cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dotColors[level || "Low"] || "bg-[#64748B]"}`} />
      {level || "Unrated"}
      {score !== undefined && score !== null && <span className="font-mono opacity-90">({score.toFixed(0)})</span>}
    </span>
  );
}

export function StatusBadge({ status }: { status: TaskStatus | string }) {
  // Emerald exclusively for Completed / Verified / Approved
  const styles: Record<string, string> = {
    Open: "bg-[#16243A] text-[#94A3B8] border-[#24364B]",
    Assigned: "bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE]/40",
    "In Progress": "bg-[#FBBF24]/15 text-[#FBBF24] border-[#FBBF24]/40",
    Completed: "bg-[#34D399]/15 text-[#34D399] border-[#34D399]/40",
    "Verification Pending": "bg-[#A78BFA]/15 text-[#A78BFA] border-[#A78BFA]/40",
    Verified: "bg-[#34D399]/20 text-[#34D399] border-[#34D399]/50",
    Reopened: "bg-[#FB7185]/15 text-[#FB7185] border-[#FB7185]/40",
    Approved: "bg-[#34D399]/20 text-[#34D399] border-[#34D399]/50",
    Rejected: "bg-[#FB7185]/15 text-[#FB7185] border-[#FB7185]/40",
    Pending: "bg-[#FBBF24]/15 text-[#FBBF24] border-[#FBBF24]/40",
  };
  const cls = styles[status] || "bg-[#16243A] text-[#94A3B8] border-[#24364B]";
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${cls}`}>
      {status}
    </span>
  );
}

export function AIBadge({ label = "AI Insight" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-[#A78BFA]/40 bg-[#A78BFA]/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#A78BFA]">
      <Sparkles className="h-2.5 w-2.5" />
      {label}
    </span>
  );
}

export function SyntheticBadge({ label = "Synthetic Sample Data" }: { label?: string }) {
  return (
    <span
      title="Generated demonstration data — clearly separated from field records"
      className="inline-flex items-center gap-1 rounded-md border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[#22D3EE]"
    >
      <Database className="h-2.5 w-2.5" />
      {label}
    </span>
  );
}

export function InfoBanner({
  tone = "info",
  title,
  message,
}: {
  tone?: "info" | "warning" | "error" | "ai";
  title?: string;
  message: string;
}) {
  const map = {
    info: "border-[#22D3EE]/35 bg-[#111C2E] text-[#F1F5F9]",
    warning: "border-[#FBBF24]/40 bg-[#111C2E] text-[#F1F5F9]",
    error: "border-[#FB7185]/45 bg-[#111C2E] text-[#F1F5F9]",
    ai: "border-[#A78BFA]/45 bg-[#111C2E] text-[#F1F5F9]",
  };
  const iconMap = {
    info: <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#22D3EE]" />,
    warning: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FBBF24]" />,
    error: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FB7185]" />,
    ai: <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#A78BFA]" />,
  };
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${map[tone]}`}>
      {iconMap[tone]}
      <div>
        {title && <div className="font-semibold text-[#F1F5F9]">{title}</div>}
        <div className="leading-relaxed text-[#94A3B8]">{message}</div>
      </div>
    </div>
  );
}

export function LoadingCards({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="cmd-panel h-28 animate-pulse rounded-xl p-4">
          <div className="h-3 w-24 rounded bg-[#24364B]" />
          <div className="mt-4 h-7 w-16 rounded bg-[#16243A]" />
        </div>
      ))}
    </div>
  );
}
