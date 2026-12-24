"use client";

import { Badge } from "@/components/ui/badge";
import { Card,CardContent,CardDescription,CardHeader,CardTitle } from "@/components/ui/card";
import { formatCurrency } from "@/lib/costing-engine";
import {
TrendingUp
} from "lucide-react";

interface ProfitabilityCardProps {
  profitability: {
    revenue: number;
    supplierCost: number;
    operationalExpenses: number;
    grossProfit: number;
    profitMarginPercent: number;
    netCashPosition: number;
  };
}

export function ProfitabilityCard({ profitability }: ProfitabilityCardProps) {
  const { revenue, supplierCost, operationalExpenses, grossProfit, profitMarginPercent, netCashPosition } =
    profitability;

  const totalCost = supplierCost + operationalExpenses;
  const costPercentage = revenue > 0 ? Math.min(100, Math.round((totalCost / revenue) * 100)) : 0;
  const profitPercentage = revenue > 0 ? Math.max(0, Math.round((grossProfit / revenue) * 100)) : 0;

  return (
    <Card className="border-border bg-card shadow-sm">
      <CardHeader className="px-4 py-3 sm:px-5 sm:py-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-0.5">
            <CardTitle className="text-sm sm:text-base font-bold flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary shrink-0" />
              <span>Agency Profitability & Financial Waterfall</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Server-authoritative gross profit, margin yield, and liquid cash conversion.
            </CardDescription>
          </div>
          <Badge
            variant={grossProfit >= 0 ? "outline" : "destructive"}
            className={`shrink-0 text-[10px] sm:text-[11px] font-bold ${
              grossProfit >= 0
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 font-medium"
                : ""
            }`}
          >
            {profitMarginPercent}% Margin
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="p-3.5 sm:p-6 pt-0 space-y-5">
        {/* Waterfall Progress Bar */}
        <div className="space-y-2">
          <div className="flex justify-between text-xs font-medium">
            <span className="text-muted-foreground">Cost Ratio: {costPercentage}%</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
              Profit Yield: {profitPercentage}%
            </span>
          </div>
          <div className="h-3 w-full bg-muted rounded-full overflow-hidden flex">
            <div
              className="bg-purple-500 transition-all duration-500"
              style={{
                width: `${revenue > 0 ? (supplierCost / revenue) * 100 : 0}%`,
              }}
              title={`Supplier Cost: ${formatCurrency(supplierCost)}`}
            />
            <div
              className="bg-indigo-500 transition-all duration-500"
              style={{
                width: `${revenue > 0 ? (operationalExpenses / revenue) * 100 : 0}%`,
              }}
              title={`Expenses: ${formatCurrency(operationalExpenses)}`}
            />
            <div
              className="bg-emerald-500 transition-all duration-500"
              style={{
                width: `${Math.max(0, profitPercentage)}%`,
              }}
              title={`Gross Profit: ${formatCurrency(grossProfit)}`}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] sm:text-[11px] text-muted-foreground pt-1">
            <span className="flex items-center gap-1 shrink-0">
              <span className="h-2 w-2 rounded-full bg-purple-500 inline-block shrink-0" /> Supplier Cost
            </span>
            <span className="flex items-center gap-1 shrink-0">
              <span className="h-2 w-2 rounded-full bg-indigo-500 inline-block shrink-0" /> Op Expenses
            </span>
            <span className="flex items-center gap-1 shrink-0">
              <span className="h-2 w-2 rounded-full bg-emerald-500 inline-block shrink-0" /> Gross Profit
            </span>
          </div>
        </div>

        {/* 4 Waterfall Breakdown Steps */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="p-3 rounded-lg border border-border bg-muted/20 min-w-0">
            <span className="text-xs text-muted-foreground font-medium block truncate">1. Gross Bookings</span>
            <span className="text-base sm:text-lg font-bold text-foreground mt-0.5 block truncate" title={formatCurrency(revenue)}>
              {formatCurrency(revenue)}
            </span>
            <span className="text-[11px] text-muted-foreground block truncate">100% of top-line</span>
          </div>

          <div className="p-3 rounded-lg border border-border bg-muted/20 min-w-0">
            <span className="text-xs text-muted-foreground font-medium block truncate">2. Supplier Obligations</span>
            <span className="text-base sm:text-lg font-bold text-purple-600 dark:text-purple-400 mt-0.5 block truncate" title={`− ${formatCurrency(supplierCost)}`}>
              − {formatCurrency(supplierCost)}
            </span>
            <span className="text-[11px] text-muted-foreground block truncate">Hotels, fleet & activities</span>
          </div>

          <div className="p-3 rounded-lg border border-border bg-muted/20 min-w-0">
            <span className="text-xs text-muted-foreground font-medium block truncate">3. Operational Expenses</span>
            <span className="text-base sm:text-lg font-bold text-indigo-600 dark:text-indigo-400 mt-0.5 block truncate" title={`− ${formatCurrency(operationalExpenses)}`}>
              − {formatCurrency(operationalExpenses)}
            </span>
            <span className="text-[11px] text-muted-foreground block truncate">Fuel, tolls, meals & allowance</span>
          </div>

          <div className="p-3 rounded-lg border border-border bg-emerald-500/5 dark:bg-emerald-500/10 min-w-0">
            <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold block truncate">
              4. Net Gross Profit
            </span>
            <span className="text-base sm:text-lg font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 block truncate" title={`= ${formatCurrency(grossProfit)}`}>
              = {formatCurrency(grossProfit)}
            </span>
            <span className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 font-medium block truncate">
              {profitMarginPercent}% Margin retained
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
