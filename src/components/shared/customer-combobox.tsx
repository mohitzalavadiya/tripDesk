"use client";

import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { Customer } from "@prisma/client";
import {
  Check,
  ChevronsUpDown,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Search,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import * as React from "react";

interface CustomerComboboxProps {
  customers: Customer[];
  value: string;
  onSelect: (customer: Customer) => void;
  onClear?: () => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  loading?: boolean;
  searching?: boolean;
  disabled?: boolean;
  error?: string | null;
  onQuickAdd?: (prefillQuery: string) => void;
  placeholder?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function CustomerCombobox({
  customers,
  value,
  onSelect,
  onClear,
  searchQuery,
  onSearchChange,
  loading = false,
  searching = false,
  disabled = false,
  error = null,
  onQuickAdd,
  placeholder = "Search and select a customer...",
}: CustomerComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const selectedCustomerCacheRef = React.useRef<Customer | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  const matchedCustomer = React.useMemo(() => {
    if (!value) return null;
    const found = customers.find((c) => c.id === value);
    if (found) {
      selectedCustomerCacheRef.current = found;
      return found;
    }
    if (selectedCustomerCacheRef.current?.id === value) {
      return selectedCustomerCacheRef.current;
    }
    return null;
  }, [customers, value]);

  React.useEffect(() => {
    if (!value) {
      selectedCustomerCacheRef.current = null;
    }
  }, [value]);

  React.useEffect(() => {
    if (open) {
      setActiveIndex(0);
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => clearTimeout(timer);
    }
  }, [open]);

  React.useEffect(() => {
    setActiveIndex(0);
  }, [customers.length, searchQuery]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (customers.length === 0 ? 0 : (prev + 1) % customers.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        customers.length === 0 ? 0 : (prev - 1 + customers.length) % customers.length
      );
    } else if (e.key === "Enter" && customers[activeIndex]) {
      e.preventDefault();
      const chosen = customers[activeIndex];
      selectedCustomerCacheRef.current = chosen;
      onSelect(chosen);
      setOpen(false);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  if (loading) {
    return (
      <div className="h-10 flex items-center gap-2 text-slate-400 text-xs px-3 bg-slate-50 border border-slate-200 rounded-xl">
        <Loader2 className="h-4 w-4 animate-spin text-indigo-600 shrink-0" />
        <span>Loading customer directory...</span>
      </div>
    );
  }

  return (
    <div className="relative w-full">
      <Popover open={open} onOpenChange={setOpen}>
        <div className="relative flex items-center">
          <PopoverTrigger
            render={
              <button
                type="button"
                disabled={disabled}
                className={cn(
                  "flex h-10 w-full items-center justify-between gap-2 rounded-xl border bg-slate-50/50 hover:bg-white px-3 text-left text-xs transition-all outline-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-50",
                  open && "border-indigo-500 bg-white ring-2 ring-indigo-500/15",
                  error
                    ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20"
                    : "border-slate-200 hover:border-slate-300",
                  matchedCustomer && onClear ? "pr-16" : "pr-9"
                )}
              >
                {matchedCustomer ? (
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700 font-bold text-[10px] shrink-0">
                      {getInitials(matchedCustomer.name)}
                    </span>
                    <div className="flex items-center gap-1.5 min-w-0 truncate">
                      <span className="font-bold text-slate-900 truncate">
                        {matchedCustomer.name}
                      </span>
                      {matchedCustomer.phone && (
                        <span className="text-slate-500 font-medium shrink-0">
                          • {matchedCustomer.phone}
                        </span>
                      )}
                      {matchedCustomer.email && (
                        <span className="text-slate-400 hidden sm:inline truncate">
                          • {matchedCustomer.email}
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-slate-400 min-w-0">
                    <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{placeholder}</span>
                  </div>
                )}
              </button>
            }
          />

          {/* Right Action Icons (outside button to avoid nested interactive elements) */}
          <div className="absolute right-2.5 flex items-center gap-1 pointer-events-none">
            {matchedCustomer && onClear && !disabled && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  selectedCustomerCacheRef.current = null;
                  onClear();
                }}
                className="pointer-events-auto inline-flex h-5 w-5 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition-colors cursor-pointer"
                title="Clear selected customer"
                aria-label="Clear selected customer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <ChevronsUpDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          </div>
        </div>

        <PopoverContent
          align="start"
          sideOffset={6}
          className="w-(--anchor-width) min-w-[280px] p-0 rounded-2xl border border-slate-200/90 bg-white shadow-xl overflow-hidden gap-0"
        >
          {/* Integrated Search Input */}
          <div className="p-2 border-b border-slate-100 bg-slate-50/70">
            <div className="relative flex items-center">
              <Search className="h-3.5 w-3.5 absolute left-2.5 text-slate-400 pointer-events-none" />
              <Input
                ref={inputRef}
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Type customer name, phone, or email..."
                className="h-8.5 pl-8 pr-8 text-xs bg-white border-slate-200 rounded-lg focus-visible:ring-indigo-500/20 focus-visible:border-indigo-500"
              />
              {searching ? (
                <Loader2 className="h-3.5 w-3.5 absolute right-2.5 animate-spin text-indigo-600" />
              ) : searchQuery ? (
                <button
                  type="button"
                  onClick={() => onSearchChange("")}
                  className="absolute right-2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Customer Options List */}
          <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
            {customers.length === 0 ? (
              <div className="py-6 px-3 text-center space-y-2">
                <div className="mx-auto h-8 w-8 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center">
                  <Users className="h-4 w-4" />
                </div>
                <p className="text-xs font-medium text-slate-600">
                  {searchQuery.trim()
                    ? `No customers matching "${searchQuery.trim()}"`
                    : "No customers found in directory."}
                </p>
                {onQuickAdd && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onQuickAdd(searchQuery.trim());
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold text-xs border border-indigo-200 transition-colors cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>
                      {searchQuery.trim()
                        ? `Add "${searchQuery.trim()}" as New Customer`
                        : "Quick Add New Customer"}
                    </span>
                  </button>
                )}
              </div>
            ) : (
              customers.map((customer, idx) => {
                const isSelected = value === customer.id;
                const isHighlighted = idx === activeIndex;
                return (
                  <button
                    key={customer.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      selectedCustomerCacheRef.current = customer;
                      onSelect(customer);
                      setOpen(false);
                    }}
                    className={cn(
                      "w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer",
                      isSelected
                        ? "bg-indigo-50/90 text-indigo-950"
                        : isHighlighted
                        ? "bg-slate-100/90 text-slate-900"
                        : "hover:bg-slate-50 text-slate-800"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={cn(
                          "inline-flex h-7 w-7 items-center justify-center rounded-lg font-bold text-[10px] shrink-0",
                          isSelected
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-100 text-slate-700"
                        )}
                      >
                        {getInitials(customer.name)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-xs truncate">
                            {customer.name}
                          </span>
                          {customer.customerNumber && (
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">
                              {customer.customerNumber}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 mt-0.5">
                          {customer.phone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="h-2.5 w-2.5 text-slate-400" />
                              {customer.phone}
                            </span>
                          )}
                          {customer.email && (
                            <span className="inline-flex items-center gap-1 truncate max-w-[180px]">
                              <Mail className="h-2.5 w-2.5 text-slate-400 shrink-0" />
                              <span className="truncate">{customer.email}</span>
                            </span>
                          )}
                          {customer.city && (
                            <span className="inline-flex items-center gap-0.5 text-slate-400 hidden sm:inline-flex">
                              <MapPin className="h-2.5 w-2.5" />
                              {customer.city}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {isSelected && (
                      <Check className="h-4 w-4 text-indigo-600 shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* Sticky Footer for Quick Add */}
          {onQuickAdd && customers.length > 0 && (
            <div className="border-t border-slate-100 bg-slate-50/70 p-1.5">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onQuickAdd(searchQuery.trim());
                }}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 hover:bg-indigo-50 transition-colors cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Can&apos;t find customer? Quick Add New</span>
              </button>
            </div>
          )}
        </PopoverContent>
      </Popover>

      {error && (
        <p className="text-[11px] text-red-500 font-semibold mt-1">{error}</p>
      )}
    </div>
  );
}
