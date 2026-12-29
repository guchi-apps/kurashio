import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { formatReading, type buildCo2CardRow, type MetricReading } from "@/lib/device-metrics";

export type MetricsDisplayState = "loading" | "error" | "empty" | "ready";

const STATE_MESSAGES: Record<Exclude<MetricsDisplayState, "ready">, string> = {
  loading: "読み込み中...",
  error: "読み込めませんでした",
  empty: "データがありません",
};

interface RoomRowProps {
  title: string;
  /** 先頭の1つを大きく、残りを右へ添える */
  readings: readonly MetricReading[];
  metricsState: MetricsDisplayState;
  accentColor?: string;
  onClick: () => void;
  statusNote?: string;
  /** 部屋名の下に出す状態（照明・天気・エアコンの運転） */
  badge?: ReactNode;
  /** 色の印の代わりに出すアイコン（屋外の天気） */
  titleIcon?: ReactNode;
  /** 測れないセンサーでは渡さない */
  co2?: ReturnType<typeof buildCo2CardRow>;
}

/** 「いまの環境」の1行（#944）。押すと、その部屋・機器の詳細が開く */
export function RoomRow({
  title,
  readings,
  metricsState,
  accentColor,
  onClick,
  statusNote,
  badge,
  titleIcon,
  co2,
}: RoomRowProps) {
  const [primary, ...secondary] = readings;
  return (
    <button type="button" onClick={onClick} className="room-row">
      <span className="flex w-4 shrink-0 justify-center" aria-hidden="true">
        {titleIcon ?? (
          <span
            className="size-2"
            style={{ backgroundColor: accentColor ?? "var(--muted-foreground)" }}
          />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <span className="max-w-full truncate text-sm font-bold">{title}</span>
        {statusNote && (
          <span className="text-xs font-medium text-amber-800 dark:text-amber-300">
            {statusNote}
          </span>
        )}
        {metricsState === "ready" && (co2 || badge) && (
          <span className="flex flex-wrap items-center gap-1.5">
            {badge}
            {co2 && (
              <span className="flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
                CO₂ {co2.text}
                {co2.unit}
                {co2.level !== "good" && (
                  <span className={`co2-pill is-${co2.level}`}>{co2.label}</span>
                )}
              </span>
            )}
          </span>
        )}
      </span>
      {metricsState === "ready" ? (
        <span className="flex shrink-0 items-baseline gap-2.5">
          {primary && (
            <span className="pixel-num text-[22px] leading-none">
              {primary.text}
              <span className="pixel-num-unit">
                {primary.unit === "°C" ? "℃" : primary.unit}
              </span>
            </span>
          )}
          {secondary.map((reading) => (
            <span
              key={reading.metric}
              className="min-w-9 text-right text-sm font-bold tabular-nums text-muted-foreground"
            >
              {formatReading(reading)}
            </span>
          ))}
        </span>
      ) : (
        <span
          className={`shrink-0 text-xs ${
            metricsState === "error" ? "text-destructive" : "text-muted-foreground"
          }`}
        >
          {STATE_MESSAGES[metricsState]}
        </span>
      )}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" strokeWidth={2} aria-hidden="true" />
    </button>
  );
}
