"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SIGN_ROWS, type IslandItem } from "@/lib/island-items";
import { PALETTE } from "@/lib/pixel-island";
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
  /** 趣味の飾り。まだ取れていなければ null */
  items: readonly IslandItem[] | null;
  onItemVisibilityChange: (id: string, onIsland: boolean) => Promise<void>;
  onItemDelete: (id: string) => Promise<void>;
}

/**
 * 島の設定。趣味の飾りの一覧（#956）と、物干し・ノートPCに使うスマートプラグの選択（#955）。
 * 出し方は `life-settings-sheet.tsx` と揃える。操作した時点（W数は入力を確定した時点）で保存する。
 */
export function IslandSettingsSheet({
  open,
  sources,
  value,
  onChange,
  onClose,
  items,
  onItemVisibilityChange,
  onItemDelete,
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
        aria-label="島の設定"
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-xl bg-card shadow-lg"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b px-5 py-4">
          <h2 className="text-lg font-bold">島の設定</h2>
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
          <ItemList
            items={items}
            onVisibilityChange={onItemVisibilityChange}
            onDelete={onItemDelete}
          />
          <h3 className="mt-2 border-b-2 border-foreground pb-1 text-sm font-bold">島の家電</h3>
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

function ItemList({
  items,
  onVisibilityChange,
  onDelete,
}: {
  items: readonly IslandItem[] | null;
  onVisibilityChange: (id: string, onIsland: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      setError("飾りを変更できませんでした。もう一度お試しください。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="飾り">
      <h3 className="flex items-baseline gap-2 border-b-2 border-foreground pb-1 text-sm font-bold">
        飾り
        <span className="text-xs font-normal text-muted-foreground">島に出るのは3つまで</span>
      </h3>
      {error && (
        <p role="alert" className="pt-2 text-xs text-destructive">
          {error}
        </p>
      )}
      {items == null ? (
        <p className="py-3 text-xs text-muted-foreground">読み込み中...</p>
      ) : items.length === 0 ? (
        <p className="py-3 text-xs text-muted-foreground">まだ飾りはありません。</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li
              key={item.id}
              className="flex min-h-14 items-center gap-2 border-b-2 border-dotted border-border py-2"
            >
              <ItemThumbnail rows={item.art ?? SIGN_ROWS} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{item.name}</p>
                <p className="text-xs text-muted-foreground">
                  {item.date.slice(5).replace("-", "/")}
                  {item.on_island && "・島にいる"}
                  {!item.art && "・絵を待っています"}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => run(() => onVisibilityChange(item.id, !item.on_island))}
              >
                {item.on_island ? "しまう" : "島に戻す"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive"
                disabled={busy}
                aria-label={`${item.name}を消す`}
                onClick={() => {
                  if (window.confirm(`「${item.name}」を消しますか？元に戻せません。`)) {
                    void run(() => onDelete(item.id));
                  }
                }}
              >
                消す
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 一覧の小さな絵（昼の色）。`.` と知らない文字は描かない */
function ItemThumbnail({ rows }: { rows: readonly string[] }) {
  const width = Math.max(...rows.map((row) => row.length));
  return (
    <span className="flex h-10 w-11 shrink-0 items-center justify-center rounded-md bg-secondary">
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${width} ${rows.length}`}
        width={width * 2.5}
        height={rows.length * 2.5}
        shapeRendering="crispEdges"
      >
        {rows.flatMap((row, y) =>
          [...row].map((char, x) =>
            PALETTE[char] ? (
              <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={PALETTE[char][0]} />
            ) : null
          )
        )}
      </svg>
    </span>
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
