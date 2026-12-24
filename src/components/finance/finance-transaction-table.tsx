"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card,CardContent,CardDescription,CardHeader,CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
Select,
SelectContent,
SelectItem,
SelectTrigger,
SelectValue,
} from "@/components/ui/select";
import {
Table,
TableBody,
TableCell,
TableHead,
TableHeader,
TableRow,
} from "@/components/ui/table";
import { formatCurrency } from "@/lib/costing-engine";
import { UnifiedTransactionItem } from "@/lib/services/finance-service";
import { formatEnumLabel } from "@/lib/utils/enum-formatters";
import { TransactionType } from "@/lib/validation/finance-schema";
import {
ArrowDownLeft,
ArrowUpRight,
ChevronLeft,
ChevronRight,
FileText,
Receipt,
RotateCcw,
Search,
X
} from "lucide-react";

interface FinanceTransactionTableProps {
  transactions: UnifiedTransactionItem[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
  loading?: boolean;
  onPageChange: (page: number) => void;
  onTypeChange: (type: TransactionType) => void;
  onSearchChange: (search: string) => void;
  selectedType: TransactionType;
  search: string;
}

const TRANSACTION_TYPE_LABELS: Record<string, string> = {
  ALL: "All",
  CUSTOMER_PAYMENT: "Customer Payments",
  CUSTOMER_REFUND: "Refunds",
  SUPPLIER_PAYMENT: "Supplier Disbursements",
  SUPPLIER_REFUND_RECEIVED: "Supplier Refunds Received",
  EXPENSE: "Operational Expenses",
};

export function FinanceTransactionTable({
  transactions,
  meta,
  loading = false,
  onPageChange,
  onTypeChange,
  onSearchChange,
  selectedType,
  search,
}: FinanceTransactionTableProps) {
  const getBadgeForType = (type: UnifiedTransactionItem["type"]) => {
    switch (type) {
      case "CUSTOMER_PAYMENT":
        return (
          <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] gap-1">
            <ArrowDownLeft className="h-3 w-3" /> Customer Payment
          </Badge>
        );
      case "CUSTOMER_REFUND":
        return (
          <Badge variant="destructive" className="text-[10px] gap-1">
            <RotateCcw className="h-3 w-3" /> Refund
          </Badge>
        );
      case "SUPPLIER_PAYMENT":
        return (
          <Badge className="bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20 text-[10px] gap-1">
            <ArrowUpRight className="h-3 w-3" /> Supplier Disbursement
          </Badge>
        );
      case "SUPPLIER_REFUND_RECEIVED":
        return (
          <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] gap-1">
            <ArrowDownLeft className="h-3 w-3" /> Supplier Refund Received
          </Badge>
        );
      case "EXPENSE":
        return (
          <Badge className="bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20 text-[10px] gap-1">
            <Receipt className="h-3 w-3" /> Expense
          </Badge>
        );
      default:
        return <Badge variant="outline">{type}</Badge>;
    }
  };

  return (
    <Card className="border-border bg-card shadow-sm">
      <CardHeader className="px-4 py-3 sm:px-5 sm:py-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
          <div className="space-y-0.5">
            <CardTitle className="text-sm sm:text-base font-semibold flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary shrink-0" />
              <span>Unified Transaction Ledger</span>
            </CardTitle>
            <CardDescription className="text-xs leading-relaxed">
              Complete chronological audit trail of all customer collections, refunds, disbursements, and expenses.
            </CardDescription>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            {/* Search */}
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Search number, party, ref..."
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                className="pl-9 pr-8 h-9 text-xs rounded-xl bg-slate-50/70 border-slate-200 hover:border-slate-300 focus-visible:ring-2 focus-visible:ring-indigo-500/20 focus-visible:border-indigo-500 focus-visible:bg-white transition-all w-full"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => onSearchChange("")}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* Type Filter */}
            <Select
              value={selectedType}
              onValueChange={(val) => onTypeChange(val as TransactionType)}
            >
              <SelectTrigger className="h-9 text-xs w-full sm:w-44 rounded-xl bg-slate-50/70 border-slate-200 hover:border-slate-300 text-slate-800 font-medium focus-visible:ring-2 focus-visible:ring-indigo-500/20 focus-visible:border-indigo-500 transition-all select-none">
                <SelectValue placeholder="All">
                  {(val) => TRANSACTION_TYPE_LABELS[val] ?? "All"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="rounded-2xl bg-white/95 backdrop-blur-md p-1.5 text-slate-800 shadow-xl border border-slate-200/90 z-50">
                <SelectItem value="ALL">All</SelectItem>
                <SelectItem value="CUSTOMER_PAYMENT">Customer Payments</SelectItem>
                <SelectItem value="CUSTOMER_REFUND">Refunds</SelectItem>
                <SelectItem value="SUPPLIER_PAYMENT">Supplier Disbursements</SelectItem>
                <SelectItem value="SUPPLIER_REFUND_RECEIVED">Supplier Refunds Received</SelectItem>
                <SelectItem value="EXPENSE">Operational Expenses</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-3.5 sm:p-6 pt-0">
        <div className="border border-border rounded-lg overflow-x-auto max-h-[calc(100vh-420px)] min-h-[300px] overflow-y-auto custom-scrollbar overscroll-contain">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-sm shadow-2xs">
              <TableRow className="bg-muted/40">
                <TableHead className="text-xs font-semibold">Txn #</TableHead>
                <TableHead className="text-xs font-semibold">Type</TableHead>
                <TableHead className="text-xs font-semibold">Party / Description</TableHead>
                <TableHead className="text-xs font-semibold">Booking / Trip</TableHead>
                <TableHead className="text-xs font-semibold">Method / Ref</TableHead>
                <TableHead className="text-xs font-semibold">Date</TableHead>
                <TableHead className="text-xs font-semibold text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={7} className="h-10 text-center text-xs text-muted-foreground">
                      Loading transactions...
                    </TableCell>
                  </TableRow>
                ))
              ) : transactions.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center text-xs text-muted-foreground">
                    No transactions match your current filters.
                  </TableCell>
                </TableRow>
              ) : (
                transactions.map((txn) => {
                  const isIncoming =
                    txn.type === "CUSTOMER_PAYMENT" || txn.type === "SUPPLIER_REFUND_RECEIVED";
                  return (
                    <TableRow key={txn.id} className="hover:bg-muted/30">
                      <TableCell className="font-mono text-xs font-medium">
                        {txn.transactionNumber}
                      </TableCell>
                      <TableCell>{getBadgeForType(txn.type)}</TableCell>
                      <TableCell>
                        <div className="text-xs font-medium text-foreground">
                          {txn.partyName}
                        </div>
                        {txn.description && (
                          <div className="text-[11px] text-muted-foreground truncate max-w-xs">
                            {txn.description}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        {txn.bookingNumber ? (
                          <div>
                            <span className="text-xs font-semibold text-primary">
                              {txn.bookingNumber}
                            </span>
                            {txn.tripTitle && (
                              <div className="text-[11px] text-muted-foreground truncate max-w-[140px]">
                                {txn.tripTitle}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="text-xs font-medium">
                          {txn.paymentMethod ? formatEnumLabel(txn.paymentMethod) : "Direct"}
                        </div>
                        {txn.referenceNumber && (
                          <div className="text-[10px] font-mono text-muted-foreground truncate max-w-[120px]">
                            Ref: {txn.referenceNumber}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {new Date(txn.date).toLocaleDateString("en-IN")}
                      </TableCell>
                      <TableCell
                        className={`text-xs font-bold text-right ${
                          isIncoming
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-foreground"
                        }`}
                      >
                        {isIncoming ? "+" : "−"} {formatCurrency(txn.amount)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 pt-4 text-xs text-muted-foreground text-center sm:text-left">
          <div>
            Showing {transactions.length} of {meta.total} transactions
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              variant="outline"
              size="sm"
              className="h-7 w-7 p-0"
              disabled={meta.page <= 1}
              onClick={() => onPageChange(meta.page - 1)}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <span>
              Page {meta.page} of {meta.totalPages || 1}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-7 w-7 p-0"
              disabled={meta.page >= meta.totalPages}
              onClick={() => onPageChange(meta.page + 1)}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
