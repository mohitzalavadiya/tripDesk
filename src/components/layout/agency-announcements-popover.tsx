"use client";

import { useEffect, useRef, useState } from "react";
import { Megaphone, X } from "lucide-react";

interface AgencyAnnouncementItem {
  id: string;
  title: string;
  message: string;
  type: "INFO" | "WARNING" | "CRITICAL" | "MAINTENANCE" | "FEATURE";
  createdAt: string;
  updatedAt: string;
}

const DISMISS_STORAGE_KEY = "tripdesk_dismissed_announcements_v1";
const READ_STORAGE_KEY = "tripdesk_read_announcements_v1";

function getItemKey(item: AgencyAnnouncementItem): string {
  return `${item.id}:${item.updatedAt}`;
}

const SEVERITY_BADGE: Record<AgencyAnnouncementItem["type"], string> = {
  INFO: "bg-indigo-50 text-indigo-700 border-indigo-200",
  WARNING: "bg-amber-50 text-amber-800 border-amber-200",
  CRITICAL: "bg-rose-50 text-rose-700 border-rose-200",
  MAINTENANCE: "bg-rose-50 text-rose-700 border-rose-200",
  FEATURE: "bg-emerald-50 text-emerald-700 border-emerald-200",
};

export function AgencyAnnouncementsPopover() {
  const [items, setItems] = useState<AgencyAnnouncementItem[]>([]);
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(new Set());
  const [readKeys, setReadKeys] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const rawD = localStorage.getItem(DISMISS_STORAGE_KEY);
      if (rawD) {
        const parsed = JSON.parse(rawD);
        if (Array.isArray(parsed)) setDismissedKeys(new Set(parsed));
      }
      const rawR = localStorage.getItem(READ_STORAGE_KEY);
      if (rawR) {
        const parsed = JSON.parse(rawR);
        if (Array.isArray(parsed)) setReadKeys(new Set(parsed));
      }
    } catch {
      // Ignore storage errors
    }

    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/agency/announcements");
        const json = await res.json();
        if (active && res.ok && json.success && Array.isArray(json.data?.announcements)) {
          setItems(json.data.announcements);
        }
      } catch {
        // Fail silently
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const visibleItems = items.filter((item) => !dismissedKeys.has(getItemKey(item)));
  const unreadCount = visibleItems.filter((item) => !readKeys.has(getItemKey(item))).length;

  const markAsRead = (item: AgencyAnnouncementItem) => {
    const key = getItemKey(item);
    if (readKeys.has(key)) return;
    const next = new Set(readKeys);
    next.add(key);
    setReadKeys(next);
    try {
      localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(Array.from(next)));
    } catch {
      // Ignore storage errors
    }
  };

  const handleDismiss = (item: AgencyAnnouncementItem) => {
    if (item.type === "CRITICAL") return;
    const key = getItemKey(item);
    const next = new Set(dismissedKeys);
    next.add(key);
    setDismissedKeys(next);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, JSON.stringify(Array.from(next)));
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Platform Announcements"
        className="relative inline-flex items-center gap-1.5 h-9 px-2.5 rounded-xl border border-slate-200/80 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
      >
        <Megaphone className="h-4 w-4 text-indigo-600 shrink-0" />
        <span className="hidden md:inline">Announcements</span>
        {unreadCount > 0 && (
          <span className="inline-flex items-center justify-center h-4 min-w-[16px] px-1 rounded-full bg-indigo-600 text-white text-[10px] font-bold">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-[calc(100vw-1rem)] sm:w-96 max-h-[70vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
            <div className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-indigo-600" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Announcements
              </h3>
            </div>
            <span className="text-[11px] font-semibold text-slate-500">
              {unreadCount} unread
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
            {visibleItems.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No active platform announcements.
              </div>
            ) : (
              visibleItems.map((item) => {
                const key = getItemKey(item);
                const isRead = readKeys.has(key);
                const isExpanded = expandedId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-3 transition-colors ${
                      isRead
                        ? "border-slate-100 bg-white"
                        : "border-indigo-200/80 bg-indigo-50/30"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          markAsRead(item);
                          setExpandedId(isExpanded ? null : item.id);
                        }}
                        className="text-left flex-1 min-w-0 cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {!isRead && (
                            <span className="h-2 w-2 rounded-full bg-indigo-600 shrink-0" />
                          )}
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-wider ${
                              SEVERITY_BADGE[item.type] || SEVERITY_BADGE.INFO
                            }`}
                          >
                            {item.type}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {new Date(item.createdAt).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                            })}
                          </span>
                        </div>
                        <div
                          className={`text-xs mt-1 break-words ${
                            isRead ? "font-semibold text-slate-700" : "font-bold text-slate-900"
                          }`}
                        >
                          {item.title}
                        </div>
                        <p
                          className={`text-xs text-slate-600 mt-1 break-words ${
                            isExpanded ? "" : "line-clamp-2"
                          }`}
                        >
                          {item.message}
                        </p>
                      </button>

                      {item.type !== "CRITICAL" && (
                        <button
                          type="button"
                          onClick={() => handleDismiss(item)}
                          aria-label={`Dismiss ${item.title}`}
                          className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 shrink-0 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
