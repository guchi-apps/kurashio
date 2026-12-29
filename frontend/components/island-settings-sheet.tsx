"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DEFAULT_ISLAND_THRESHOLDS_W } from "@/lib/island-status";
import { ROOM_APPLIANCE_FRESHNESS_MS } from "@/lib/room-layout";
import { parseDataTimestamp } from "@/lib/offline-cache";
import type {
  EnergySourceRow,
  IslandApplianceKind,
  IslandAppliances,
  IslandApplianceSetting,
} from "@/lib/types";

const APPLIANCES: readonly { kind: IslandApplianceKind; label: string }[] = [
  { kind: "dryer", label: "物干し（乾燥機）" },
  { kind: "pc", label: "机とノートPC（パソコン）" },
];

interface IslandSettingsSheetProps {
  open: boolean;
  /** 選べるスマートプラグ */
  sources: readonly EnergySourceRow[];
  value: IslandAppliances;
  onChange: (value: IslandAppliances) => void;
  onClose: () => void;
}

/**
 * 島の物干し・ノートPCに、どのスマートプラグを使うかを選ぶシート（#955）。
 * 出し方は `life-settings-sheet.tsx` と揃える。選んだ時点（W数は入力を確定した時点）で保存する。
 */
export function IslandSettingsSheet({
  open,
  sources,
  value,
  onChange,
  onClose,
}: IslandSettingsSheetProps) {
  if (!open) return null;

  const update = (kind: IslandApplianceKind, setting: IslandApplianceSetting | null) => {
    const next = { ...value };
    if (setting) next[kind] = setting;
    else delete next[kind];
    onChange(next);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="島の家電の設定"
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-xl bg-card shadow-lg"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b px-5 py-4">
          <h2 className="text-lg font-bold">島の家電の設定</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-accent"
            aria-label="閉じる"
          >
            <X className="size-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-3.5">
          <p className="text-xs leading-relaxed text-muted-foreground">
            選んだプラグが動いているあいだ、島の物干し・ノートPCが動きます。「使わない」にすると島に置きません。
          </p>
          {APPLIANCES.map(({ kind, label }) => (
            <ApplianceFields
              key={kind}
              label={label}
              sources={sources}
              setting={value[kind]}
              defaultThreshold={DEFAULT_ISLAND_THRESHOLDS_W[kind]}
              onChange={(setting) => update(kind, setting)}
            />
          ))}
        </div>

        <div className="border-t px-5 py-4">
          <Button
            className="h-11 w-full rounded-xl bg-foreground text-background hover:bg-foreground/90"
            onClick={onClose}
          >
            完了
          </Button>
        </div>
      </div>
    </div>
  );
}

function ApplianceFields({
  label,
  sources,
  setting,
  defaultThreshold,
  onChange,
}: {
  label: string;
  sources: readonly EnergySourceRow[];
  setting: IslandApplianceSetting | undefined;
  defaultThreshold: number;
  onChange: (setting: IslandApplianceSetting | null) => void;
}) {
  // 打っている途中で保存しないよう、下書きは文字列で持つ（#348）
  const [draft, setDraft] = useState<string | null>(null);
  const row = sources.find((source) => source.source === setting?.source);

  const commit = () => {
    if (draft == null || !setting) return;
    setDraft(null);
    const threshold = Number(draft);
    // 読めない値・範囲外は保存せず、保存済みの値へ戻す
    if (draft.trim() === "" || !(threshold >= 1 && threshold <= 5000)) return;
    if (threshold !== setting.threshold_w) onChange({ ...setting, threshold_w: threshold });
  };

  return (
    <fieldset className="rounded-xl border px-3 pb-3 pt-1">
      <legend className="px-1 text-sm font-bold">{label}</legend>
      <label className="block text-xs text-muted-foreground">
        使うスマートプラグ
        <select
          className="mt-1 h-10 w-full rounded-lg border bg-background px-2 text-sm text-foreground"
          value={setting?.source ?? ""}
          onChange={(event) =>
            onChange(
              event.target.value
                ? {
                    source: event.target.value,
                    threshold_w: setting?.threshold_w ?? defaultThreshold,
                  }
                : null
            )
          }
        >
          <option value="">使わない</option>
          {sources.map((source) => (
            <option key={source.source} value={source.source}>
              {source.label}
            </option>
          ))}
          {/* 一覧に無い取得元を選んだまま「使わない」に見せない */}
          {setting && !row && <option value={setting.source}>{setting.source}（記録なし）</option>}
        </select>
      </label>
      {setting && (
        <>
          <label className="mt-2 block text-xs text-muted-foreground">
            動いているとみなす消費電力
            <span className="mt-1 flex items-center gap-2">
              <input
                type="number"
                inputMode="decimal"
                min={1}
                max={5000}
                className="h-10 w-28 rounded-lg border bg-background px-2 text-sm text-foreground"
                value={draft ?? String(setting.threshold_w)}
                onChange={(event) => setDraft(event.target.value)}
                onBlur={commit}
                onKeyDown={(event) => {
                  if (event.key === "Enter") commit();
                }}
              />
              W 以上
            </span>
          </label>
          <p className="mt-2 text-xs">{describeNow(row, setting.threshold_w)}</p>
        </>
      )}
    </fieldset>
  );
}

/** いまの値。W数を決める手がかりにする */
function describeNow(row: EnergySourceRow | undefined, threshold: number): string {
  const updatedAt = parseDataTimestamp(row?.power_updated_at ?? undefined);
  if (row?.power_w == null || updatedAt == null) return "いまの値は届いていません";
  if (Date.now() - updatedAt > ROOM_APPLIANCE_FRESHNESS_MS) return "いまの値は届いていません";
  const watts = Math.round(row.power_w);
  return `いま ${watts} W・${row.power_w >= threshold ? "動いています" : "止まっています"}`;
}
