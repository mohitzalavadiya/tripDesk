"use client";

import { Badge } from "@/components/ui/badge";
import { DashboardCommunicationKPIs } from "@/lib/services/dashboard-service";
import { Mail,MessageSquare,Send } from "lucide-react";

interface CommunicationHealthCardProps {
  communication?: DashboardCommunicationKPIs | null;
  loading?: boolean;
}

export function CommunicationHealthCard({
  communication,
  loading = false,
}: CommunicationHealthCardProps) {
  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6 animate-pulse shadow-2xs h-full space-y-4 min-w-0">
        <div className="h-4 w-36 bg-slate-200 rounded" />
        <div className="grid grid-cols-2 gap-3">
          <div className="h-16 bg-slate-100 rounded-xl" />
          <div className="h-16 bg-slate-100 rounded-xl" />
        </div>
      </div>
    );
  }

  const total = communication?.totalMessages ?? 0;
  const delivered = communication?.delivered ?? 0;
  const failed = communication?.failed ?? 0;
  const pending = communication?.pending ?? 0;
  const deliveryRate = communication?.deliveryRatePercent ?? 0;
  const emailCount = communication?.emailCount ?? 0;
  const whatsappCount = communication?.whatsappCount ?? 0;
  const channelTotal = Math.max(emailCount + whatsappCount, 1);
  const emailPct = Math.round((emailCount / channelTotal) * 100);
  const whatsappPct = Math.max(0, 100 - emailPct);

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-2xs flex flex-col justify-between space-y-4 min-w-0 overflow-hidden h-full">
      <div className="space-y-3.5">
        {/* 1. Card Header */}
        <div className="flex items-start justify-between border-b border-slate-100 pb-3 gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Send className="h-4 w-4 text-teal-600 shrink-0" />
              <span className="truncate">Communications &amp; Delivery</span>
            </h3>
            <p className="text-xs text-slate-500 truncate">
              WhatsApp, email &amp; delivery health.
            </p>
          </div>
          <Badge
            className={`text-[11px] font-bold shrink-0 whitespace-nowrap ${
              deliveryRate >= 95
                ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                : deliveryRate >= 80
                ? "bg-amber-100 text-amber-800 border-amber-200"
                : "bg-rose-100 text-rose-800 border-rose-200"
            }`}
          >
            {deliveryRate}% Delivered
          </Badge>
        </div>

        {/* 2. 4 Delivery Metric Cards */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="p-2.5 sm:p-3 bg-slate-50 rounded-xl border border-slate-100 min-w-0">
            <span className="text-[10px] uppercase font-bold text-slate-500 block truncate">Total Sent</span>
            <strong className="text-base text-slate-900 font-mono font-black block mt-0.5 tabular-nums whitespace-nowrap truncate">
              {total}
            </strong>
          </div>

          <div className="p-2.5 sm:p-3 bg-emerald-50/60 rounded-xl border border-emerald-100 min-w-0">
            <span className="text-[10px] uppercase font-bold text-emerald-700 block truncate">Delivered</span>
            <strong className="text-base text-emerald-900 font-mono font-black block mt-0.5 tabular-nums whitespace-nowrap truncate">
              {delivered}
            </strong>
          </div>

          <div className="p-2.5 sm:p-3 bg-rose-50/60 rounded-xl border border-rose-100 min-w-0">
            <span className="text-[10px] uppercase font-bold text-rose-700 block truncate">Failed</span>
            <strong className="text-base text-rose-900 font-mono font-black block mt-0.5 tabular-nums whitespace-nowrap truncate">
              {failed}
            </strong>
          </div>

          <div className="p-2.5 sm:p-3 bg-indigo-50/60 rounded-xl border border-indigo-100 min-w-0">
            <span className="text-[10px] uppercase font-bold text-indigo-700 block truncate">Pending</span>
            <strong className="text-base text-indigo-900 font-mono font-black block mt-0.5 tabular-nums whitespace-nowrap truncate">
              {pending}
            </strong>
          </div>
        </div>

        {/* 3. Delivery Health Progress Bar */}
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
            <span>Channel Split</span>
            <span className="font-mono text-slate-500 tabular-nums">
              {emailCount + whatsappCount > 0 ? `${whatsappPct}% WA • ${emailPct}% Email` : "No messages"}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
            {emailCount + whatsappCount > 0 ? (
              <>
                <div
                  className="h-full bg-emerald-500 transition-all duration-500"
                  style={{ width: `${whatsappPct}%` }}
                  title={`WhatsApp: ${whatsappCount}`}
                />
                <div
                  className="h-full bg-indigo-500 transition-all duration-500"
                  style={{ width: `${emailPct}%` }}
                  title={`Email: ${emailCount}`}
                />
              </>
            ) : (
              <div className="h-full w-0" />
            )}
          </div>
        </div>
      </div>

      {/* 4. Channel Breakdown Footer */}
      <div className="flex items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50/80 px-3 py-2.5 rounded-xl border border-slate-100 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Mail className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
          <span className="truncate">
            Email: <strong className="text-slate-900 font-bold tabular-nums">{emailCount}</strong>
          </span>
        </div>
        <div className="flex items-center gap-1.5 min-w-0">
          <MessageSquare className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          <span className="truncate">
            WhatsApp: <strong className="text-slate-900 font-bold tabular-nums">{whatsappCount}</strong>
          </span>
        </div>
      </div>
    </div>
  );
}
