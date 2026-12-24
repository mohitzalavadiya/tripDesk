import { Input as InputPrimitive } from "@base-ui/react/input";
import * as React from "react";

import { cn } from "@/lib/utils";

export interface InputProps extends React.ComponentProps<"input"> {
  numericMode?: "integer" | "decimal";
  allowNegative?: boolean;
  maxDecimals?: number;
}

function Input({
  className,
  type,
  numericMode,
  allowNegative,
  maxDecimals,
  onKeyDown,
  onPaste,
  inputMode,
  step,
  min,
  ...props
}: InputProps) {
  const isNumericInput = type === "number" || Boolean(numericMode);
  const effectiveMode: "integer" | "decimal" | undefined = numericMode
    ? numericMode
    : type === "number"
      ? step === "1" || step === 1
        ? "integer"
        : "decimal"
      : undefined;
  const isInteger = effectiveMode === "integer";
  const canBeNegative =
    allowNegative !== undefined
      ? allowNegative
      : min === undefined
        ? true
        : Number(min) < 0;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isNumericInput) {
      const isControl =
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        [
          "Backspace",
          "Delete",
          "Tab",
          "Enter",
          "Escape",
          "ArrowLeft",
          "ArrowRight",
          "ArrowUp",
          "ArrowDown",
          "Home",
          "End",
        ].includes(e.key);

      if (!isControl) {
        if (e.key === "e" || e.key === "E" || e.key === "+") {
          e.preventDefault();
        } else if (e.key === "-") {
          if (!canBeNegative) e.preventDefault();
        } else if (e.key === ".") {
          if (isInteger || e.currentTarget.value.includes(".")) {
            e.preventDefault();
          }
        } else if (!/^\d$/.test(e.key)) {
          e.preventDefault();
        } else if (
          !isInteger &&
          maxDecimals !== undefined &&
          e.currentTarget.selectionStart === e.currentTarget.selectionEnd
        ) {
          const dotIdx = e.currentTarget.value.indexOf(".");
          const cursor = e.currentTarget.selectionStart ?? e.currentTarget.value.length;
          if (dotIdx !== -1 && cursor > dotIdx) {
            const decimals = e.currentTarget.value.slice(dotIdx + 1);
            if (decimals.length >= maxDecimals) {
              e.preventDefault();
            }
          }
        }
      }
    }
    onKeyDown?.(e);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (isNumericInput) {
      const raw = e.clipboardData?.getData("text");
      if (raw !== undefined) {
        const text = raw.trim();
        if (text) {
          const pattern = isInteger
            ? canBeNegative
              ? /^-?\d+$/
              : /^\d+$/
            : canBeNegative
              ? /^-?\d*(\.\d+)?$/
              : /^\d*(\.\d+)?$/;
          if (/[eE]/.test(text) || !pattern.test(text)) {
            e.preventDefault();
            return;
          }
          if (!isInteger && maxDecimals !== undefined && text.includes(".")) {
            const decimals = text.split(".")[1] || "";
            if (decimals.length > maxDecimals) {
              e.preventDefault();
              return;
            }
          }
        }
      }
    }
    onPaste?.(e);
  };

  return (
    <InputPrimitive
      type={isNumericInput ? "text" : type}
      inputMode={inputMode ?? (isNumericInput ? (isInteger ? "numeric" : "decimal") : undefined)}
      step={isNumericInput ? undefined : step}
      min={isNumericInput ? undefined : min}
      data-slot="input"
      className={cn(
        "h-9 w-full min-w-0 rounded-xl border border-slate-200 bg-white/70 px-3 py-1.5 text-xs text-slate-800 transition-colors outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-slate-100/70 disabled:opacity-50 aria-invalid:border-rose-500",
        className
      )}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      {...props}
    />
  );
}

export { Input };
