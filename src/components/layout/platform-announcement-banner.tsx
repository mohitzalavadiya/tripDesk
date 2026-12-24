"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Megaphone, Sparkles, AlertTriangle, Wrench, Info, X } from "lucide-react";

interface AgencyAnnouncementItem {
  id: string;
  title: string;
  message: string;
  type: "INFO" | "WARNING" | "CRITICAL" | "MAINTENANCE" | "FEATURE";
  createdAt: string;
  updatedAt: string;
}

const DISMISS_STORAGE_KEY = "tripdesk_dismissed_announcements_v1";

function getDismissKey(item: AgencyAnnouncementItem): string {
  return `${item.id}:${item.updatedAt}`;
}

const TYPE_THEMES: Record<
  AgencyAnnouncementItem["type"],
  {
    gradient: string;
    iconBg: string;
    badge: string;
    navBg: string;
    icon: typeof Megaphone;
  }
> = {
  FEATURE: {
    gradient: "from-indigo-600 via-violet-600 to-purple-600 text-white",
    iconBg: "bg-white/20 text-white border-white/25",
    badge: "bg-white/20 text-white border-white/30",
    navBg: "bg-white/15 border-white/25 text-white",
    icon: Sparkles,
  },
  INFO: {
    gradient: "from-sky-600 via-blue-600 to-teal-600 text-white",
    iconBg: "bg-white/20 text-white border-white/25",
    badge: "bg-white/20 text-white border-white/30",
    navBg: "bg-white/15 border-white/25 text-white",
    icon: Info,
  },
  WARNING: {
    gradient: "from-amber-500 via-orange-500 to-amber-600 text-white",
    iconBg: "bg-white/20 text-white border-white/25",
    badge: "bg-white/20 text-white border-white/30",
    navBg: "bg-white/15 border-white/25 text-white",
    icon: AlertTriangle,
  },
  CRITICAL: {
    gradient: "from-rose-600 via-red-600 to-rose-700 text-white",
    iconBg: "bg-white/20 text-white border-white/25",
    badge: "bg-white/20 text-white border-white/30",
    navBg: "bg-white/15 border-white/25 text-white",
    icon: AlertTriangle,
  },
  MAINTENANCE: {
    gradient: "from-slate-800 via-slate-900 to-orange-700 text-white",
    iconBg: "bg-orange-500/25 text-orange-200 border-orange-400/30",
    badge: "bg-orange-500/25 text-orange-100 border-orange-400/30",
    navBg: "bg-white/10 border-white/20 text-white",
    icon: Wrench,
  },
};

export function PlatformAnnouncementBanner() {
  const [items, setItems] = useState<AgencyAnnouncementItem[]>([]);
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(new Set());
  const [currentIndex, setCurrentIndex] = useState(0);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      let initialDismissed = new Set<string>();
      try {
        const raw = localStorage.getItem(DISMISS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) initialDismissed = new Set(parsed);
        }
      } catch {
        // Ignore storage errors
      }

      try {
        const res = await fetch("/api/agency/announcements");
        const json = await res.json();
        if (active) {
          setDismissedKeys(initialDismissed);
          if (res.ok && json.success && Array.isArray(json.data?.announcements)) {
            setItems(json.data.announcements);
          }
        }
      } catch {
        // Fail silently
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const visibleItems = items.filter((item) => !dismissedKeys.has(getDismissKey(item)));
  if (visibleItems.length === 0) return null;

  const safeIndex = currentIndex >= visibleItems.length ? 0 : currentIndex;
  const current = visibleItems[safeIndex];
  const theme = TYPE_THEMES[current.type] || TYPE_THEMES.INFO;
  const Icon = theme.icon;

  const handleDismiss = (item: AgencyAnnouncementItem) => {
    if (item.type === "CRITICAL") return;
    const key = getDismissKey(item);
    const next = new Set(dismissedKeys);
    next.add(key);
    setDismissedKeys(next);
    setExpanded(false);
    setCurrentIndex((prev) => (prev > 0 ? prev - 1 : 0));
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, JSON.stringify(Array.from(next)));
    } catch {
      // Ignore storage errors
    }
  };

  const handlePrev = () => {
    setExpanded(false);
    setCurrentIndex((prev) => (prev - 1 + visibleItems.length) % visibleItems.length);
  };

  const handleNext = () => {
    setExpanded(false);
    setCurrentIndex((prev) => (prev + 1) % visibleItems.length);
  };

  return (
    <div role="region" aria-label="Platform Announcements" className="px-2 sm:px-6 pt-2">
      <div
        className={`w-full rounded-xl bg-gradient-to-r ${theme.gradient} shadow-sm overflow-hidden transition-all`}
      >
        <div className="px-3 sm:px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
          >
            <span
              className={`h-7 w-7 rounded-lg border flex items-center justify-center shrink-0 ${theme.iconBg}`}
            >
              <Icon className="h-4 w-4" />
            </span>

            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-wider shrink-0 ${theme.badge}`}
                >
                  {current.type}
                </span>
                <span className="font-bold text-xs sm:text-[13px] text-white break-words">
                  {current.title}
                </span>
                <span className="text-[10px] text-white/75 hidden md:inline shrink-0">
                  •{" "}
                  {new Date(current.createdAt).toLocaleDateString("en-IN", {
                    day: "2-digit",
                    month: "short",
                  })}
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-white/90 line-clamp-1 break-words">
                {current.message}
              </p>
            </div>
          </button>

          <div className="flex items-center justify-end gap-1.5 shrink-0">
            {visibleItems.length > 1 && (
              <div
                className={`flex items-center gap-0.5 border rounded-lg px-1.5 py-0.5 text-[11px] font-semibold ${theme.navBg}`}
              >
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Previous announcement"
                  className="p-0.5 rounded hover:bg-white/20 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="tabular-nums px-1">
                  {safeIndex + 1} of {visibleItems.length}
                </span>
                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Next announcement"
                  className="p-0.5 rounded hover:bg-white/20 cursor-pointer"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {current.type !== "CRITICAL" && (
              <button
                type="button"
                onClick={() => handleDismiss(current)}
                aria-label="Dismiss announcement"
                className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/20 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {expanded && (
          <div className="px-3 sm:px-4 pb-3 pt-2 border-t border-white/20 bg-black/15 text-xs text-white/95 space-y-1">
            <div className="font-bold text-white">{current.title}</div>
            <p className="break-words leading-relaxed">{current.message}</p>
          </div>
        )}
      </div>
    </div>
  );
}
