import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "success" | "ai";
type ButtonSize = "sm" | "md";

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  const variants: Record<ButtonVariant, string> = {
    primary: "bg-[#22D3EE] text-[#080F1D] hover:bg-[#06B6D4] font-semibold border border-transparent",
    secondary: "bg-[#16243A] text-[#F1F5F9] border border-[#24364B] hover:bg-[#1C2B40] hover:border-[#22D3EE]/50",
    ghost: "bg-transparent text-[#94A3B8] border border-transparent hover:bg-[#1C2B40] hover:text-[#F1F5F9]",
    danger: "bg-[#FB7185]/15 text-[#FB7185] border border-[#FB7185]/40 hover:bg-[#FB7185]/25 font-medium",
    success: "bg-[#34D399] text-[#080F1D] hover:bg-[#34D399]/90 font-semibold border border-transparent",
    ai: "bg-[#A78BFA]/15 text-[#A78BFA] border border-[#A78BFA]/40 hover:bg-[#A78BFA]/25 font-medium",
  };
  const sizes: Record<ButtonSize, string> = {
    sm: "px-2.5 py-1.5 text-xs rounded-lg",
    md: "px-3.5 py-2 text-xs rounded-lg",
  };

  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {children}
    </button>
  );
}

export function Card({
  variant = "default",
  className = "",
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  variant?: "default" | "elevated" | "interactive";
}) {
  const styles = {
    default: "bg-[#111C2E] border border-[#24364B] shadow-[0_4px_20px_rgba(4,9,20,0.45)]",
    elevated: "bg-[#16243A] border border-[#24364B] shadow-[0_12px_32px_rgba(4,9,20,0.65)]",
    interactive:
      "bg-[#111C2E] border border-[#24364B] shadow-[0_4px_20px_rgba(4,9,20,0.45)] transition hover:bg-[#16243A] hover:border-[#22D3EE]/50 cursor-pointer",
  };
  return (
    <div {...props} className={`rounded-xl ${styles[variant]} ${className}`}>
      {children}
    </div>
  );
}

export const inputClassName =
  "w-full rounded-lg border border-[#24364B] bg-[#0B1424] px-3 py-2 text-xs text-[#F1F5F9] placeholder-[#64748B] transition focus:border-[#22D3EE] focus:outline-none";

export function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
        active
          ? "border-[#22D3EE]/60 bg-[#22D3EE]/15 text-[#22D3EE]"
          : "border-[#24364B] bg-[#0B1424] text-[#94A3B8] hover:border-[#334E6C] hover:text-[#F1F5F9]"
      }`}
    >
      {children}
    </button>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = "max-w-2xl",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.15 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#080F1D]/80 backdrop-blur-sm"
          />
          <motion.div
            initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: reduced ? 0 : 0.18 }}
            className={`relative z-10 w-full ${maxWidth} rounded-2xl border border-[#24364B] bg-[#111C2E] p-5 shadow-2xl`}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#24364B] pb-3">
              <div>
                <h3 className="text-sm font-semibold text-[#F1F5F9]">{title}</h3>
                {subtitle && <p className="mt-0.5 text-xs text-[#94A3B8]">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#1C2B40] hover:text-[#F1F5F9]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function Tooltip({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <span className="group relative inline-flex items-center">
      {children}
      <span className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-[#24364B] bg-[#16243A] px-2.5 py-1 text-[11px] text-[#F1F5F9] shadow-lg group-hover:block">
        {text}
      </span>
    </span>
  );
}

export function AnimatedCounter({
  value,
  decimals = 0,
  suffix = "",
}: {
  value: number;
  decimals?: number;
  suffix?: string;
}) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(reduced ? value : 0);

  useEffect(() => {
    if (reduced) {
      setDisplay(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = 450;
    const from = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(from + (value - from) * eased);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, reduced]);

  return (
    <span>
      {display.toFixed(decimals)}
      {suffix}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#24364B] bg-[#0B1424]/70 px-6 py-10 text-center">
      <div className="mb-3 rounded-xl border border-[#24364B] bg-[#111C2E] p-3 text-[#22D3EE]">{icon}</div>
      <div className="text-sm font-semibold text-[#F1F5F9]">{title}</div>
      <p className="mt-1 max-w-md text-xs text-[#94A3B8]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
