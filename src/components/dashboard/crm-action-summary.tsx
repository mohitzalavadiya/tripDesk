"use client";

import { Badge } from "@/components/ui/badge";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  Hourglass,
  Inbox,
  RefreshCw,
  Sparkles,
  Zap,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

export interface CrmActionSummaryProps {
  overdueCount?: number;
  dueTodayCount?: number;
  upcomingCount?: number;
  uncontactedLeadsCount?: number;
  staleLeadsCount?: number;
  urgentEnquiriesCount?: number;
  crmLoading?: boolean;
  crmError?: string | null;
  onRetryCrm?: () => void;
}

export function CrmActionSummary({
  overdueCount = 0,
  dueTodayCount = 0,
  upcomingCount = 0,
  uncontactedLeadsCount = 0,
  staleLeadsCount = 0,
  urgentEnquiriesCount = 0,
  crmLoading = false,
  crmError = null,
  onRetryCrm,
}: CrmActionSummaryProps) {
  const radarItems = [
    {
      label: "Overdue",
      sub: "Past due",
      count: overdueCount,
      href: "/follow-ups?scope=overdue",
      icon: AlertTriangle,
      activeStyle: "border-rose-200/90 bg-gradient-to-br from-rose-50/90 to-white hover:border-rose-300",
      iconStyle: "bg-rose-100 text-rose-700",
      countStyle: "text-rose-700",
      pill: overdueCount > 0 ? { text: "Urgent", cls: "bg-rose-100 text-rose-800 border-rose-200" } : null,
    },
    {
      label: "Due Today",
      sub: "Callbacks",
      count: dueTodayCount,
      href: "/follow-ups?scope=today",
      icon: Clock,
      activeStyle: "border-amber-200/90 bg-gradient-to-br from-amber-50/80 to-white hover:border-amber-300",
      iconStyle: "bg-amber-100 text-amber-800",
      countStyle: "text-amber-800",
      pill: dueTodayCount > 0 ? { text: "Today", cls: "bg-amber-100 text-amber-800 border-amber-200" } : null,
    },
    {
      label: "Upcoming",
      sub: "Scheduled",
      count: upcomingCount,
      href: "/follow-ups?scope=upcoming",
      icon: Calendar,
      activeStyle: "border-sky-200/90 bg-gradient-to-br from-sky-50/70 to-white hover:border-sky-300",
      iconStyle: "bg-sky-100 text-sky-700",
      countStyle: "text-sky-900",
      pill: null,
    },
    {
      label: "Uncontacted",
      sub: "Needs triage",
      count: uncontactedLeadsCount,
      href: "/enquiries?status=NEW",
      icon: Inbox,
      activeStyle: "border-violet-200/90 bg-gradient-to-br from-violet-50/70 to-white hover:border-violet-300",
      iconStyle: "bg-violet-100 text-violet-700",
      countStyle: "text-violet-900",
      pill: uncontactedLeadsCount > 0 ? { text: "New", cls: "bg-violet-100 text-violet-800 border-violet-200" } : null,
    },
    {
      label: "Stale 7d+",
      sub: "Inactive",
      count: staleLeadsCount,
      href: "/enquiries?urgency=stale",
      icon: Hourglass,
      activeStyle: "border-orange-200/90 bg-gradient-to-br from-orange-50/70 to-white hover:border-orange-300",
      iconStyle: "bg-orange-100 text-orange-700",
      countStyle: "text-orange-900",
      pill: null,
    },
    {
      label: "High Priority",
      sub: "VIP & urgent",
      count: urgentEnquiriesCount,
      href: "/enquiries?priority=URGENT",
      icon: Flame,
      activeStyle: "border-rose-200/90 bg-gradient-to-br from-rose-50/50 via-amber-50/30 to-white hover:border-amber-300",
      iconStyle: "bg-rose-100 text-rose-700",
      countStyle: "text-rose-900",
      pill: urgentEnquiriesCount > 0 ? { text: "VIP", cls: "bg-rose-100 text-rose-800 border-rose-200" } : null,
    },
  ];

  return (
    <div className="w-full min-w-0">
      {crmError && !crmLoading ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-2.5 text-rose-800 shadow-2xs flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>Unable to load live CRM attention metrics: {crmError}</span>
          </div>
          {onRetryCrm && (
            <button
              type="button"
              onClick={onRetryCrm}
              className="text-xs font-bold text-rose-900 hover:text-rose-950 flex items-center gap-1 cursor-pointer bg-white border border-rose-200 px-2.5 py-1 rounded-lg"
            >
              <RefreshCw className="h-3 w-3" /> Retry
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-2.5 sm:p-3 shadow-2xs">
          <div className="flex items-center justify-between px-1 pb-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-teal-600 animate-pulse" />
              <h2 className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                Live Sales Triage Radar
              </h2>
            </div>
            <Link
              href="/follow-ups"
              className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-0.5"
            >
              <span>Action Queue</span>
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="grid gap-2 grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-6">
            {crmLoading
              ? [1, 2, 3, 4, 5, 6].map((i) => <CardSkeleton key={i} />)
              : radarItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = item.count > 0;
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-all duration-150 min-w-0 ${
                        isActive
                          ? item.activeStyle
                          : "border-slate-100 bg-slate-50/60 hover:bg-white hover:border-slate-200"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${
                            isActive ? item.iconStyle : "bg-slate-200/60 text-slate-500"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-bold text-slate-700 truncate">
                              {item.label}
                            </span>
                            {item.pill && (
                              <Badge
                                variant="outline"
                                className={`text-[9px] font-bold px-1 py-0 rounded leading-tight ${item.pill.cls}`}
                              >
                                {item.pill.text}
                              </Badge>
                            )}
                          </div>
                          <span className="text-[10px] text-slate-500 block truncate">
                            {item.sub}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`text-lg font-black font-mono tabular-nums ${
                            isActive ? item.countStyle : "text-slate-400"
                          }`}
                        >
                          {item.count}
                        </span>
                        <ArrowUpRight className="h-3 w-3 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </div>
                    </Link>
                  );
                })}
          </div>
        </div>
      )}
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className="h-[54px] rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 animate-pulse flex items-center justify-between">
      <div className="flex items-center gap-2">
        <div className="h-8 w-8 rounded-lg bg-slate-200" />
        <div className="space-y-1">
          <div className="h-2.5 w-14 bg-slate-200 rounded" />
          <div className="h-2 w-10 bg-slate-100 rounded" />
        </div>
      </div>
      <div className="h-5 w-6 bg-slate-200 rounded" />
    </div>
  );
}
