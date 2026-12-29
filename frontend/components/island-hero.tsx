"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { LightStatusBadge } from "@/components/light-status-badge";
import { formatMetricNumber, getCo2Level } from "@/lib/device-metrics";
import { formatUpdatedAt } from "@/lib/format-updated-at";
import {
  buildIslandMessage,
  fitIslandCanvas,
  getTimeOfDay,
  resolveShioMood,
  type IslandReadings,
} from "@/lib/island-status";
import type { LightStatusResult } from "@/lib/light-status";
import { parseDataTimestamp } from "@/lib/offline-cache";
import {
  drawIslandScene,
  ISLAND_HEIGHT,
  paintIslandCells,
  type ShioMood,
  type TimeOfDay,
} from "@/lib/pixel-island";

const FRAME_MS = 180;
const GREET_FRAMES = 14;
const GREET_MESSAGE = "あいさつしてくれてありがとう！";

/** 島の絵。動くのは画面に見えているあいだだけで、「動きを減らす」設定では1枚の絵にする */
function IslandCanvas({
  days,
  time,
  mood,
  greeting,
  onGreet,
}: {
  days: number;
  time: TimeOfDay;
  mood: ShioMood;
  greeting: boolean;
  onGreet: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef(0);
  const [size, setSize] = useState<ReturnType<typeof fitIslandCanvas> | null>(null);
  const [visible, setVisible] = useState(true);

  const measureRef = useCallback((node: HTMLButtonElement | null) => {
    if (!node) return undefined;
    const update = () => {
      const width = node.getBoundingClientRect().width;
      if (width > 0) setSize(fitIslandCanvas(width, window.devicePixelRatio || 1));
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(node);
    const intersection = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    intersection.observe(node);
    return () => {
      resize.disconnect();
      intersection.disconnect();
    };
  }, []);

  const columns = size?.columns ?? null;
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || columns == null) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const greetStart = frameRef.current;

    canvas.width = columns;
    canvas.height = ISLAND_HEIGHT;
    const draw = () => {
      const elapsed = frameRef.current - greetStart;
      const cells = drawIslandScene({
        columns,
        days,
        time,
        mood,
        frame: frameRef.current,
        // 止め絵では、跳ねずに笑顔とハートだけを出す
        greetFrame: !greeting ? null : reduced.matches ? 5 : elapsed < GREET_FRAMES ? elapsed : null,
      });
      context.putImageData(new ImageData(paintIslandCells(cells, time), columns, ISLAND_HEIGHT), 0, 0);
    };
    draw();
    if (!visible) return;
    const timer = setInterval(() => {
      if (reduced.matches || document.hidden) return;
      frameRef.current += 1;
      draw();
    }, FRAME_MS);
    return () => clearInterval(timer);
  }, [columns, days, time, mood, greeting, visible]);

  return (
    <button
      ref={measureRef}
      type="button"
      onClick={onGreet}
      aria-label={`${days}日目の島。押すとシオにあいさつします`}
      className="block w-full overflow-hidden bg-muted focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-foreground"
      // 測れるまで（1コマ目）の高さ。絵が入ったときに下の内容が大きく動かないようにする
      style={size ? { height: size.cssHeight } : { aspectRatio: "144 / 126", maxHeight: 380 }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="block max-w-none"
        style={{
          imageRendering: "pixelated",
          ...(size ? { width: size.cssWidth, height: size.cssHeight } : {}),
        }}
      />
    </button>
  );
}

function Reading({
  label,
  value,
  unit,
  note,
  onOpen,
}: {
  label: string;
  value: string | null;
  unit: string;
  note?: ReactNode;
  onOpen?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!onOpen}
      className="island-reading"
      aria-label={value ? `${label} ${value}${unit}。詳細を開く` : `${label} データなし`}
    >
      <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
        {label}
        {note}
      </span>
      <span className="pixel-num text-[27px] leading-tight lg:text-[30px]">
        {value ?? "--"}
        {value && <span className="pixel-num-unit">{unit}</span>}
      </span>
    </button>
  );
}

export interface IslandHeroProps {
  /** 記録のある日の通算。取れていなければ null（1日目に巻き戻って見えないよう、絵を出さない） */
  days: number | null;
  readings: IslandReadings | null;
  /** 画面に出す内容があるか（前回データの先出しを含む） */
  loaded: boolean;
  /**
   * サーバーからの取得が1回は終わったか。前回データに島が入っていないだけのときに
   * 「読み込めませんでした」と出さないために、`loaded` と分けて持つ（#949）
   */
  fetched: boolean;
  lightStatus: LightStatusResult | null;
  /** 「約120分間データなし」など */
  statusNote?: string;
  onOpenSensor: (deviceId: number) => void;
}

/** ホームの先頭に出す島と、いまの部屋の数値（#944） */
export function IslandHero({
  days,
  readings,
  loaded,
  fetched,
  lightStatus,
  statusNote,
  onOpenSensor,
}: IslandHeroProps) {
  const [now, setNow] = useState(() => new Date());
  const [greeting, setGreeting] = useState(false);
  const greetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => {
      clearInterval(timer);
      if (greetTimer.current) clearTimeout(greetTimer.current);
    };
  }, []);

  const greet = () => {
    if (greeting) return;
    setGreeting(true);
    greetTimer.current = setTimeout(() => setGreeting(false), FRAME_MS * GREET_FRAMES);
  };

  const time = getTimeOfDay(now);
  const mood = resolveShioMood(readings, time);
  const main = readings?.main ?? null;
  const co2Sensor = readings?.co2 ?? null;
  const co2 = co2Sensor?.latest?.co2 ?? null;
  const co2Level = co2 == null ? null : getCo2Level(co2);
  const openMain = main ? () => onOpenSensor(main.id) : undefined;

  return (
    <section aria-label="島とお部屋のようす" className="island-hero">
      {days == null ? (
        <div className="aspect-[144/126] max-h-[380px] w-full bg-muted" aria-hidden="true" />
      ) : (
        <IslandCanvas days={days} time={time} mood={mood} greeting={greeting} onGreet={greet} />
      )}
      <div className="flex min-w-0 flex-col">
        <div className="flex min-h-10 items-center justify-between gap-3 bg-secondary px-5 py-2 text-[13px] sm:px-8 lg:px-5">
          <b className="pixel-num shrink-0 text-[15px] tracking-wide">
            DAY {days == null ? "--" : String(days).padStart(2, "0")}
          </b>
          <span className="text-right" aria-live="polite">
            {greeting
              ? GREET_MESSAGE
              : days == null
                ? fetched
                  ? "島を読み込めませんでした"
                  : ""
                : loaded || main
                  ? buildIslandMessage(mood, readings, days)
                  : ""}
          </span>
        </div>
        <div className="flex flex-1 flex-col px-5 pt-3 sm:px-8 lg:px-5 lg:pb-3">
          <div className="flex items-center justify-between gap-2">
            <p className="flex min-w-0 flex-wrap items-center gap-2 text-[15px] font-bold">
              <span className="min-w-0 truncate">
                {main?.name ?? (loaded ? "センサーのデータがありません" : "読み込み中...")}
              </span>
              {lightStatus && <LightStatusBadge result={lightStatus} />}
            </p>
            {main && (
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {formatUpdatedAt(parseDataTimestamp(main.latest?.datetime), now)} 更新
              </span>
            )}
          </div>
          {statusNote && (
            <p className="text-xs font-medium text-amber-800 dark:text-amber-300">{statusNote}</p>
          )}
          <div className="mt-1.5 grid flex-1 grid-cols-[auto_auto_auto] lg:grid-cols-1">
            <Reading
              label="室温"
              value={formatValue("temperature", main?.latest?.temperature)}
              unit="℃"
              onOpen={openMain}
            />
            <Reading
              label="湿度"
              value={formatValue("humidity", main?.latest?.humidity)}
              unit="%"
              onOpen={openMain}
            />
            <Reading
              label="CO₂"
              value={formatValue("co2", co2)}
              unit="ppm"
              note={
                <>
                  {co2Sensor && co2Sensor !== main && <span>{co2Sensor.name}</span>}
                  {co2Level && co2Level.level !== "good" && (
                    <span className={`co2-pill is-${co2Level.level}`}>{co2Level.label}</span>
                  )}
                </>
              }
              onOpen={co2Sensor ? () => onOpenSensor(co2Sensor.id) : undefined}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function formatValue(
  metric: "temperature" | "humidity" | "co2",
  value: number | null | undefined
): string | null {
  return value == null || !Number.isFinite(value) ? null : formatMetricNumber(metric, value);
}
