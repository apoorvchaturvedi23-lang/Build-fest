import React, { createContext, useCallback, useContext, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Sparkles, X, XCircle } from "lucide-react";

type ToastTone = "success" | "error" | "info" | "warning" | "ai";

interface ToastItem {
  id: string;
  tone: ToastTone;
  title?: string;
  message: string;
}

interface ToastContextValue {
  notify: (message: string, tone?: ToastTone, title?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, tone: ToastTone = "info", title?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, tone, title, message }]);
      setTimeout(() => dismiss(id), 4500);
    },
    [dismiss]
  );

  const styles: Record<ToastTone, { border: string; icon: React.ReactNode }> = {
    success: {
      border: "border-[#34D399]/50 bg-[#111C2E] text-[#F1F5F9]",
      icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34D399]" />,
    },
    error: {
      border: "border-[#FB7185]/50 bg-[#111C2E] text-[#F1F5F9]",
      icon: <XCircle className="h-4 w-4 shrink-0 text-[#FB7185]" />,
    },
    warning: {
      border: "border-[#FBBF24]/50 bg-[#111C2E] text-[#F1F5F9]",
      icon: <AlertTriangle className="h-4 w-4 shrink-0 text-[#FBBF24]" />,
    },
    ai: {
      border: "border-[#A78BFA]/50 bg-[#111C2E] text-[#F1F5F9]",
      icon: <Sparkles className="h-4 w-4 shrink-0 text-[#A78BFA]" />,
    },
    info: {
      border: "border-[#22D3EE]/50 bg-[#111C2E] text-[#F1F5F9]",
      icon: <Info className="h-4 w-4 shrink-0 text-[#22D3EE]" />,
    },
  };

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 right-4 z-[90] flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
      >
        {toasts.map((t) => {
          const s = styles[t.tone];
          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-xl transition ${s.border}`}
            >
              <div className="mt-0.5">{s.icon}</div>
              <div className="min-w-0 flex-1 text-xs">
                {t.title && <div className="font-semibold text-[#F1F5F9]">{t.title}</div>}
                <div className="text-[#94A3B8]">{t.message}</div>
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="text-[#64748B] hover:text-[#F1F5F9]"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
