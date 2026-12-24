import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { LucideIcon } from "lucide-react"
import { BreadcrumbItem,Breadcrumbs } from "./breadcrumbs"

interface ActionConfig {
  label: string
  onClick?: () => void
  icon?: LucideIcon
  variant?: "default" | "outline" | "secondary" | "ghost" | "destructive"
}

interface PageHeaderProps {
  title: string
  description?: string
  breadcrumbs?: BreadcrumbItem[]
  primaryAction?: ActionConfig
  secondaryActions?: ActionConfig[]
  compact?: boolean
  className?: string
}

export function PageHeader({
  title,
  description,
  breadcrumbs,
  primaryAction,
  secondaryActions,
  compact = false,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        "bg-white border border-slate-200/80 rounded-xl shadow-xs relative overflow-hidden",
        compact ? "px-3 py-2 sm:px-4 sm:py-2.5" : "px-3.5 py-2.5 sm:px-5 sm:py-3",
        className
      )}
    >
      <div className="absolute top-0 right-0 w-72 h-full bg-gradient-to-l from-indigo-50/70 via-indigo-50/20 to-transparent pointer-events-none" />

      <div className={cn("flex flex-col z-10 relative min-w-0", compact ? "gap-1" : "gap-1.5")}>
        {breadcrumbs && breadcrumbs.length > 0 && (
          <div className="min-w-0">
            <Breadcrumbs items={breadcrumbs} />
          </div>
        )}

        <div
          className={cn(
            "min-w-0",
            compact
              ? "flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap"
              : "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
          )}
        >
          <div className={cn("min-w-0", compact ? "space-y-0.5 flex-1" : "space-y-0.5")}>
            <h1
              className={cn(
                "font-black tracking-tight text-slate-900 break-words leading-tight",
                compact
                  ? "text-base sm:text-lg"
                  : "text-lg sm:text-xl"
              )}
            >
              {title}
            </h1>
            {description && (
              <p
                className={cn(
                  "text-slate-500 max-w-2xl leading-snug",
                  compact
                    ? "text-[11px] line-clamp-1 sm:line-clamp-none"
                    : "text-[11px] sm:text-xs"
                )}
              >
                {description}
              </p>
            )}
          </div>

          <div
            className={cn(
              "flex items-center gap-1.5 sm:gap-2 shrink-0",
              compact ? "w-auto" : "flex-wrap self-stretch sm:self-auto w-full sm:w-auto"
            )}
          >
            {secondaryActions?.map((action, index) => {
              const ActionIcon = action.icon
              return (
                <Button
                  key={index}
                  variant={action.variant || "outline"}
                  size="sm"
                  onClick={action.onClick}
                  className={cn(
                    "bg-white hover:bg-slate-50 border-slate-200 font-semibold text-xs rounded-lg shadow-2xs cursor-pointer shrink-0",
                    compact ? "h-7.5 px-2 sm:px-2.5" : "h-8 px-2.5 sm:px-3"
                  )}
                >
                  {ActionIcon && <ActionIcon className="h-3.5 w-3.5 mr-1.5 stroke-[1.8] shrink-0" />}
                  <span>{action.label}</span>
                </Button>
              )
            })}

            {primaryAction && (
              <Button
                variant={primaryAction.variant || "default"}
                size="sm"
                onClick={primaryAction.onClick}
                className={cn(
                  "bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs rounded-lg shadow-xs cursor-pointer transition-all shrink-0 justify-center",
                  compact
                    ? "h-7.5 px-2.5 sm:px-3 w-auto text-[11px] sm:text-xs"
                    : "h-8 px-3 sm:px-3.5 w-full sm:w-auto"
                )}
              >
                {primaryAction.icon && (
                  <primaryAction.icon className="h-3.5 w-3.5 mr-1.5 stroke-[1.8] shrink-0" />
                )}
                <span>{primaryAction.label}</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
