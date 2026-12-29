"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FileText, Loader2, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  formatInvoiceNumber,
  getIndianFinancialYear,
  validateInvoicePrefix,
} from "@/lib/validation/invoice-prefix";

interface InvoiceSettingsCardProps {
  isOwner: boolean;
  isReadOnly?: boolean;
}

export function InvoiceSettingsCard({ isOwner, isReadOnly = false }: InvoiceSettingsCardProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [prefixInput, setPrefixInput] = useState("");
  const [savedPrefix, setSavedPrefix] = useState<string | null>(null);
  const [financialYear, setFinancialYear] = useState(() => getIndianFinancialYear());
  const [nextNumber, setNextNumber] = useState(1);

  const [bankName, setBankName] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifscCode, setIfscCode] = useState("");
  const [bankBranch, setBankBranch] = useState("");
  const [defaultInvoiceTerms, setDefaultInvoiceTerms] = useState("");
  const [savingBilling, setSavingBilling] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/agency/invoice-settings");
        const json = await res.json();
        if (active && res.ok && json.success) {
          setSavedPrefix(json.data.prefix ?? null);
          setPrefixInput(json.data.prefix ?? "");
          setFinancialYear(json.data.financialYear || getIndianFinancialYear());
          setNextNumber(json.data.nextNumber ?? 1);
          setBankName(json.data.bankName ?? "");
          setAccountHolderName(json.data.accountHolderName ?? "");
          setAccountNumber(json.data.accountNumber ?? "");
          setIfscCode(json.data.ifscCode ?? "");
          setBankBranch(json.data.bankBranch ?? "");
          setDefaultInvoiceTerms(json.data.defaultInvoiceTerms ?? "");
        }
      } catch {
        // Ignore silent load error
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const trimmed = prefixInput.trim();
  const validation = trimmed.length === 0
    ? { valid: true, normalized: null as string | null }
    : validateInvoicePrefix(prefixInput);

  const previewPrefix = validation.valid ? validation.normalized : savedPrefix;
  const preview1 = formatInvoiceNumber(previewPrefix, financialYear, nextNumber);
  const preview2 = formatInvoiceNumber(previewPrefix, financialYear, nextNumber + 1);

  const handleSave = async (overridePrefix?: string | null) => {
    const targetPrefix =
      overridePrefix !== undefined
        ? overridePrefix
        : trimmed.length === 0
        ? null
        : prefixInput;

    if (targetPrefix !== null) {
      const check = validateInvoicePrefix(targetPrefix);
      if (!check.valid) {
        toast.error(check.error || "Invalid invoice prefix.");
        return;
      }
    }

    setSaving(true);
    try {
      const res = await fetch("/api/agency/invoice-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prefix: targetPrefix }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || json.error || "Failed to update invoice settings.");
      }
      setSavedPrefix(json.data.prefix ?? null);
      setPrefixInput(json.data.prefix ?? "");
      setFinancialYear(json.data.financialYear || financialYear);
      setNextNumber(json.data.nextNumber ?? nextNumber);
      toast.success(
        json.data.prefix
          ? `Invoice base prefix updated to ${json.data.prefix}.`
          : "Invoice prefix reset to default (INV)."
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to update invoice settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 shadow-2xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
            <FileText className="h-4 w-4 text-indigo-600" />
            Invoice Settings
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Enter only your base prefix (e.g. <span className="font-mono font-semibold text-slate-700">TRIPMAIN</span>). The Indian Financial Year and sequence are added automatically.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg">
            FY {financialYear}
          </span>
          <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg">
            Next: <span className="font-mono text-slate-900">#{nextNumber}</span>
          </span>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-slate-500 py-3">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading invoice numbering settings...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700">
              Base Invoice Prefix (Optional)
            </label>
            <Input
              value={prefixInput}
              onChange={(e) => setPrefixInput(e.target.value)}
              placeholder="e.g. TRIPMAIN (default: INV)"
              disabled={!isOwner || isReadOnly || saving}
              maxLength={20}
              className="font-mono text-xs"
            />
            {!validation.valid && (
              <p className="text-[11px] text-rose-600 font-medium">{validation.error}</p>
            )}
            {!isOwner && (
              <p className="text-[11px] text-amber-600">
                Only the Agency Owner can modify invoice numbering settings.
              </p>
            )}
            {isOwner && (
              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                <Button
                  type="button"
                  size="sm"
                  disabled={saving || isReadOnly || !validation.valid}
                  onClick={() => handleSave()}
                  className="text-xs h-8"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
                  Save Prefix
                </Button>
                {savedPrefix && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={saving || isReadOnly}
                    onClick={() => handleSave(null)}
                    className="text-xs h-8"
                  >
                    <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                    Use Default (INV)
                  </Button>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Next Invoice Number Preview (FY {financialYear})
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <span className="font-mono text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-md">
                {preview1}
              </span>
              <span className="font-mono text-xs font-semibold text-slate-600 bg-white border border-slate-200 px-2.5 py-1 rounded-md">
                {preview2}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Numbering automatically restarts at 0001 every 1 April (Indian Financial Year). Existing invoices are never renumbered.
            </p>
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-3">
            <div>
              <h4 className="text-xs font-bold text-slate-800">Agency Bank Details (Shown on Tax Invoices)</h4>
              <p className="text-[11px] text-slate-500">
                Displayed in the Bank Details section of generated invoice PDFs.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-700">Bank Name</label>
                <Input
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. HDFC Bank"
                  disabled={!isOwner || isReadOnly || savingBilling}
                  className="text-xs h-8"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-700">Account Holder Name</label>
                <Input
                  value={accountHolderName}
                  onChange={(e) => setAccountHolderName(e.target.value)}
                  placeholder="e.g. TripDesk Travels Pvt Ltd"
                  disabled={!isOwner || isReadOnly || savingBilling}
                  className="text-xs h-8"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-700">Account Number</label>
                <Input
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  placeholder="e.g. 50200012345678"
                  disabled={!isOwner || isReadOnly || savingBilling}
                  className="text-xs h-8 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-700">IFSC Code</label>
                <Input
                  value={ifscCode}
                  onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                  placeholder="e.g. HDFC0000123"
                  disabled={!isOwner || isReadOnly || savingBilling}
                  className="text-xs h-8 font-mono uppercase"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-[11px] font-semibold text-slate-700">Branch</label>
                <Input
                  value={bankBranch}
                  onChange={(e) => setBankBranch(e.target.value)}
                  placeholder="e.g. SG Highway, Ahmedabad"
                  disabled={!isOwner || isReadOnly || savingBilling}
                  className="text-xs h-8"
                />
              </div>
            </div>

            <div className="space-y-1 pt-1">
              <label className="text-[11px] font-semibold text-slate-700">
                Default Invoice Terms & Conditions
              </label>
              <textarea
                value={defaultInvoiceTerms}
                onChange={(e) => setDefaultInvoiceTerms(e.target.value)}
                placeholder="1. Payment due within 7 days.&#10;2. Subject to local jurisdiction."
                disabled={!isOwner || isReadOnly || savingBilling}
                rows={3}
                className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-50"
              />
              <p className="text-[11px] text-slate-500">
                Used on invoice PDFs when no quotation-specific terms are present.
              </p>
            </div>

            {isOwner && !isReadOnly && (
              <Button
                type="button"
                size="sm"
                disabled={savingBilling}
                onClick={async () => {
                  setSavingBilling(true);
                  try {
                    const res = await fetch("/api/agency/invoice-settings", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        bankName,
                        accountHolderName,
                        accountNumber,
                        ifscCode,
                        bankBranch,
                        defaultInvoiceTerms,
                      }),
                    });
                    const json = await res.json();
                    if (!res.ok || !json.success) {
                      toast.error(json?.error?.message || "Failed to save bank & terms settings.");
                      return;
                    }
                    toast.success("Bank details and default invoice terms saved.");
                  } catch {
                    toast.error("Failed to save bank & terms settings.");
                  } finally {
                    setSavingBilling(false);
                  }
                }}
                className="text-xs h-8"
              >
                {savingBilling ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                ) : (
                  <Save className="h-3.5 w-3.5 mr-1.5" />
                )}
                Save Bank & Terms
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
