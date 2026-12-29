"use client";

import { SalesFunnelAnalytics } from "@/lib/services/dashboard-service";
import {
  ArrowUpRight,
  CalendarCheck2,
  FileText,
  IndianRupee,
  Inbox,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";

interface SalesFunnelCardProps {
  funnel?: SalesFunnelAnalytics | null;
  loading?: boolean;
}

export function SalesFunnelCard({ funnel, loading = false }: SalesFunnelCardProps) {
  const formatRupees = (val?: number) => {
    if (!val || isNaN(val)) return "₹0";
    return `₹${Math.round(val).toLocaleString("en-IN")}`;
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs space-y-4 animate-pulse h-full">
        <div className="h-4 w-36 bg-slate-200 rounded" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-20 bg-slate-100 rounded-xl" />
          ))}
        </div>
        <div className="h-12 bg-slate-100 rounded-xl" />
      </div>
    );
  }

  const overview = funnel?.salesOverview;
  const totalEnquiries = overview?.totalEnquiries ?? funnel?.stages?.[0]?.count ?? 0;
  const quotationsShared = overview?.quotationsShared ?? 0;
  const confirmedBookings = overview?.confirmedBookings ?? funnel?.stages?.[5]?.count ?? 0;
  const bookingValue = overview?.bookingValue ?? funnel?.wonBookingsValue ?? 0;
  const activePipelineValue = overview?.activePipelineValue ?? 0;

  const kpis = [
    {
      label: "Total Enquiries",
      value: totalEnquiries.toLocaleString("en-IN"),
      subtitle: "Enquiries received",
      href: "/enquiries",
      icon: Inbox,
      iconClass: "bg-slate-100 text-slate-700 border-slate-200/80",
    },
    {
      label: "Quotations Shared",
      value: quotationsShared.toLocaleString("en-IN"),
      subtitle: "Sent to customers",
      href: "/quotations",
      icon: FileText,
      iconClass: "bg-indigo-50 text-indigo-700 border-indigo-100",
    },
    {
      label: "Confirmed Bookings",
      value: confirmedBookings.toLocaleString("en-IN"),
      subtitle: "Successfully confirmed",
      href: "/bookings",
      icon: CalendarCheck2,
      iconClass: "bg-emerald-50 text-emerald-700 border-emerald-100",
    },
    {
      label: "Booking Value",
      value: formatRupees(bookingValue),
      subtitle: "Confirmed booking amount",
      href: "/bookings",
      icon: IndianRupee,
      iconClass: "bg-teal-50 text-teal-700 border-teal-100",
    },
  ];

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3.5 min-w-0 overflow-hidden flex flex-col">
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5 border-b border-slate-100 pb-3 min-w-0">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="h-7 w-7 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
            <TrendingUp className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900 text-sm leading-snug">
              Sales Overview
            </h3>
            <p className="text-[11px] text-slate-500 leading-snug">
              Enquiries, shared quotations, and confirmed bookings
            </p>
          </div>
        </div>
      </div>

      {/* 4 Compact KPI Cards: crisp 2x2 grid (fits narrow right column cleanly without truncation) */}
      <div className="grid grid-cols-2 gap-2.5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Link
              key={kpi.label}
              href={kpi.href}
              className="group flex flex-col justify-between rounded-xl border border-slate-200/70 bg-slate-50/40 hover:bg-white hover:border-slate-300 hover:shadow-2xs p-3 transition-all duration-150 min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-md border shrink-0 ${kpi.iconClass}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 group-hover:text-slate-600 transition-colors shrink-0" />
              </div>

              <div className="mt-2.5 min-w-0">
                <span className="text-[11px] font-semibold text-slate-600 block truncate">
                  {kpi.label}
                </span>
                <strong className="text-base sm:text-lg font-mono font-bold text-slate-900 tabular-nums block mt-0.5 truncate">
                  {kpi.value}
                </strong>
                <span className="text-[10px] text-slate-500 block mt-0.5 truncate">
                  {kpi.subtitle}
                </span>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Business Snapshot — Pipeline Value */}
      <Link
        href="/enquiries"
        className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-slate-50/70 hover:bg-white hover:border-slate-300 px-3.5 py-2.5 transition-all duration-150"
      >
        <div className="min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
            Business Snapshot • Pipeline Value
          </span>
          <span className="text-[11px] text-slate-500 block truncate">
            Estimated value of active, non-converted enquiries
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <strong className="text-sm sm:text-base font-mono font-bold text-slate-900 tabular-nums">
            {formatRupees(activePipelineValue)}
          </strong>
          <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-slate-700 transition-colors" />
        </div>
      </Link>
    </div>
  );
}
