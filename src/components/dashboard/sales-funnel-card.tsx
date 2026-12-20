"use client";

import { Badge } from "@/components/ui/badge";
import { SalesFunnelAnalytics } from "@/lib/services/dashboard-service";
import {
  ArrowUpRight,
  Filter,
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
    if (val >= 10000000) {
      return `₹${(val / 10000000).toFixed(2)}Cr`;
    }
    if (val >= 100000) {
      return `₹${(val / 100000).toFixed(2)}L`;
    }
    return `₹${val.toLocaleString("en-IN")}`;
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs space-y-4 animate-pulse h-full">
        <div className="h-4 w-40 bg-slate-200 rounded" />
        <div className="space-y-3 pt-2">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-12 bg-slate-100 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const stages = funnel?.stages || [];
  const overallConversion = funnel?.overallConversionRate ?? 0;
  const totalPipelineValue = funnel?.totalPipelineValue ?? 0;
  const wonValue = funnel?.wonBookingsValue ?? 0;
  const maxStageCount = Math.max(...stages.map((s) => s.count), 1);

  const stageStyles = [
    {
      bar: "from-slate-600 to-slate-800",
      step: "bg-slate-100 text-slate-700 border-slate-200",
    },
    {
      bar: "from-teal-500 to-teal-600",
      step: "bg-teal-50 text-teal-700 border-teal-200",
    },
    {
      bar: "from-indigo-500 to-indigo-600",
      step: "bg-indigo-50 text-indigo-700 border-indigo-200",
    },
    {
      bar: "from-sky-500 to-sky-600",
      step: "bg-sky-50 text-sky-700 border-sky-200",
    },
    {
      bar: "from-amber-500 to-amber-600",
      step: "bg-amber-50 text-amber-700 border-amber-200",
    },
    {
      bar: "from-emerald-500 to-emerald-600",
      step: "bg-emerald-50 text-emerald-700 border-emerald-200",
    },
  ];

  const getStageHref = (key: string) => {
    switch (key) {
      case "ENQUIRIES":
        return "/enquiries";
      case "QUALIFIED":
        return "/enquiries?status=QUALIFIED";
      case "QUOTED":
        return "/quotations";
      case "VIEWED":
        return "/quotations";
      case "ACCEPTED":
        return "/quotations?status=ACCEPTED";
      case "BOOKED":
        return "/bookings";
      default:
        return "/enquiries";
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3.5 min-w-0 overflow-hidden h-full flex flex-col">
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5 border-b border-slate-100 pb-3 min-w-0">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="h-7 w-7 rounded-lg bg-teal-50 border border-teal-100 text-teal-700 flex items-center justify-center shrink-0 mt-0.5">
            <Filter className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900 text-sm leading-snug">
              Quotation Conversion Funnel
            </h3>
            <p className="text-[11px] text-slate-500 leading-snug">
              Enquiry to confirmed booking pipeline
            </p>
          </div>
        </div>

        <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold gap-1 shrink-0 whitespace-nowrap px-2 py-0.5">
          <TrendingUp className="h-3 w-3" />
          {overallConversion}% Win
        </Badge>
      </div>

      {/* Pipeline & Won Value Summary Strip */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-slate-50/80 border border-slate-200/70 px-3 py-2 min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
            Pipeline Value
          </span>
          <strong className="text-sm font-mono font-extrabold text-slate-900 tabular-nums block mt-0.5 truncate">
            {formatRupees(totalPipelineValue)}
          </strong>
        </div>
        <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/70 px-3 py-2 min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">
            Won Bookings
          </span>
          <strong className="text-sm font-mono font-extrabold text-emerald-800 tabular-nums block mt-0.5 truncate">
            {formatRupees(wonValue)}
          </strong>
        </div>
      </div>

      {/* Stepped Funnel Stages */}
      <div className="space-y-2 flex-1 flex flex-col justify-between">
        {stages.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            No funnel activity recorded in this period.
          </div>
        ) : (
          stages.map((stage, idx) => {
            const isFirst = idx === 0;
            const style = stageStyles[idx] || stageStyles[0];
            const cleanLabel = stage.label.replace(/^\d+\.\s*/, "");
            const barWidthPercent =
              stage.count > 0
                ? Math.min(100, Math.max(8, Math.round((stage.count / maxStageCount) * 100)))
                : 0;
            const href = getStageHref(stage.stage);

            return (
              <Link
                key={stage.stage}
                href={href}
                className="group block rounded-xl border border-slate-100 bg-slate-50/50 hover:bg-white hover:border-slate-300 hover:shadow-2xs px-3 py-2 transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
              >
                {/* Row 1: Step # + Full Stage Label + Count & Value */}
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-md border text-[10px] font-bold shrink-0 ${style.step}`}
                    >
                      {idx + 1}
                    </span>
                    <span className="text-xs font-semibold text-slate-800 group-hover:text-teal-700 transition-colors truncate">
                      {cleanLabel}
                    </span>
                    <ArrowUpRight className="h-3 w-3 text-slate-400 opacity-0 group-hover:opacity-100 group-hover:text-teal-600 transition-opacity shrink-0" />
                  </div>

                  <div className="flex items-center gap-2 shrink-0 whitespace-nowrap tabular-nums">
                    {stage.value > 0 && (
                      <span className="text-[11px] font-medium text-slate-500">
                        {formatRupees(stage.value)}
                      </span>
                    )}
                    <span className="font-mono text-xs font-bold text-slate-900 bg-white px-1.5 py-0.5 rounded-md border border-slate-200/90 shadow-2xs">
                      {stage.count}
                    </span>
                  </div>
                </div>

                {/* Row 2: Progress Bar + Step Conversion */}
                <div className="mt-1.5 flex items-center gap-2.5">
                  <div className="flex-1 h-1.5 bg-slate-200/70 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${style.bar} transition-all duration-500`}
                      style={{ width: `${barWidthPercent}%` }}
                    />
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] tabular-nums shrink-0 whitespace-nowrap">
                    {isFirst ? (
                      <span className="text-slate-400 font-medium">100% base</span>
                    ) : (
                      <>
                        <span className="font-semibold text-emerald-700">
                          {stage.conversionFromPreviousPercent}% step
                        </span>
                        {stage.dropOffPercent > 0 && (
                          <span className="text-rose-500 font-medium">
                            (-{stage.dropOffPercent}%)
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </Link>
            );
          })
        )}
      </div>
    </div>
  );
}
