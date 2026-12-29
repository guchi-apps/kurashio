"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { LightStatusBadge } from "@/components/light-status-badge";
import { SettingsIconButton } from "@/components/ui/settings-icon-button";
import { formatMetricNumber, getCo2Level } from "@/lib/device-metrics";
import { formatUpdatedAt } from "@/lib/format-updated-at";
import {
  buildIslandMessage,
  fitIslandCanvas,
  getTimeOfDay,
  resolveIslandLive,
  resolveIslandNotice,
  resolveShioMood,
  windmillStep,
  type IslandReadings,
  type IslandSource,
} from "@/lib/island-status";
import type { IslandItem } from "@/lib/island-items";
import type { LightStatusResult } from "@/lib/light-status";
import { parseDataTimestamp } from "@/lib/offline-cache";
import {
  drawIslandScene,
  ISLAND_HEIGHT,
  paintIslandCells,
  type ShioMood,
  type TimeOfDay,
} from "@/lib/pixel-island";
import type { IslandAircon, IslandNotice, IslandWeather } from "@/lib/pixel-island-scenery";

const FRAME_MS = 180;
const GREET_FRAMES = 14;
const GREET_MESSAGE = "あいさつしてくれてありがとう！";
const NO_ITEMS: readonly IslandItem[] = [];

/** 島の絵。動くのは画面に見えているあいだだけで、「動きを減らす」設定では1枚の絵にする */
function IslandCanvas({
  time,
  mood,
  weather,
  windy,
  windmillSpeed,
  notice,
  aircon,
  lightOn,
  dryer,
  pc,
  items,
  greeting,
  onGreet,
}: {
  time: TimeOfDay;
  mood: ShioMood;
  weather: IslandWeather;
  windy: boolean;
  /** 1コマで回る角度（度） */
  windmillSpeed: number;
  notice: IslandNotice | null;
  aircon: IslandAircon | null;
  lightOn: boolean;
  dryer: boolean | null;
  pc: boolean | null;
  items: readonly IslandItem[];
  greeting: boolean;
  onGreet: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // 灯台は4コマ目から光る。止め絵でも合図が見えるコマから始める
  const frameRef = useRef(6);
  // 速さが変わっても羽根が飛ばないよう、角度は積み上げて持つ
  const turnRef = useRef(0);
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
        time,
        mood,
        weather,
        windy,
        notice,
        aircon,
        dryer,
        pc,
        items,
        windmillTurn: turnRef.current,
        frame: frameRef.current,
        // 止め絵では、跳ねずに笑顔とハートだけを出す
        greetFrame: !greeting ? null : reduced.matches ? 5 : elapsed < GREET_FRAMES ? elapsed : null,
      });
      context.putImageData(new ImageData(paintIslandCells(cells, time, weather, lightOn), columns, ISLAND_HEIGHT), 0, 0);
    };
    draw();
    if (!visible) return;
    const timer = setInterval(() => {
      if (reduced.matches || document.hidden) return;
      frameRef.current += 1;
      turnRef.current = (turnRef.current + windmillSpeed) % 360;
      draw();
    }, FRAME_MS);
    return () => clearInterval(timer);
  }, [columns, time, mood, weather, windy, windmillSpeed, notice, aircon, lightOn, dryer, pc, items, greeting, visible]);

  const itemNames = items.filter((item) => item.on_island).map((item) => item.name);

  return (
    <button
      ref={measureRef}
      type="button"
      onClick={onGreet}
      aria-label={`シオの島。${itemNames.length ? `飾り: ${itemNames.join("、")}。` : ""}押すとシオにあいさつします`}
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
  readings: IslandReadings | null;
  /** 画面に出す内容があるか（前回データの先出しを含む） */
  loaded: boolean;
  /** 風車・天気などの元。前回のデータを出しているあいだは、いまの値が無いものを null で渡す */
  source: IslandSource;
  /** 趣味の飾り（#956） */
  items?: readonly IslandItem[];
  lightStatus: LightStatusResult | null;
  /** 「約120分間データなし」など */
  statusNote?: string;
  onOpenSensor: (deviceId: number) => void;
  /** 飾りと家電の設定を開く。前回のデータを出しているあいだは渡さない */
  onOpenSettings?: () => void;
}

/** ホームの先頭に出す島と、いまの部屋の数値（#944） */
export function IslandHero({
  readings,
  loaded,
  source,
  items = NO_ITEMS,
  lightStatus,
  statusNote,
  onOpenSensor,
  onOpenSettings,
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
  const live = resolveIslandLive(source, now);
  const main = readings?.main ?? null;
  const co2Sensor = readings?.co2 ?? null;
  const co2 = co2Sensor?.latest?.co2 ?? null;
  const co2Level = co2 == null ? null : getCo2Level(co2);
  const openMain = main ? () => onOpenSensor(main.id) : undefined;

  return (
    <section aria-label="島とお部屋のようす" className="island-hero">
      <IslandCanvas
        time={time}
        mood={mood}
        weather={live.weather}
        windy={live.windy}
        windmillSpeed={windmillStep(live.watts)}
        notice={resolveIslandNotice(mood, live)}
        aircon={live.aircon}
        dryer={live.dryer}
        pc={live.pc}
        items={items}
        // 分からないときは灯しておく（消灯とは言い切らない）
        lightOn={lightStatus?.status !== "off"}
        greeting={greeting}
        onGreet={greet}
      />
      <div className="flex min-w-0 flex-col">
        <p
          className="flex min-h-10 items-center justify-center bg-secondary px-5 py-2 text-center text-[13px] sm:px-8 lg:px-5"
          aria-live="polite"
        >
          {greeting
            ? GREET_MESSAGE
            : loaded || main
              ? buildIslandMessage(mood, readings, live, now)
              : ""}
        </p>
        <div className="flex flex-1 flex-col px-5 pt-3 sm:px-8 lg:px-5 lg:pb-3">
          <div className="flex items-center justify-between gap-2">
            <p className="flex min-w-0 flex-wrap items-center gap-2 text-[15px] font-bold">
              <span className="min-w-0 truncate">
                {main?.name ?? (loaded ? "センサーのデータがありません" : "読み込み中...")}
              </span>
              {lightStatus && <LightStatusBadge result={lightStatus} />}
            </p>
            <div className="flex shrink-0 items-center gap-1">
              {main && (
                <span className="text-xs tabular-nums text-muted-foreground">
                  {formatUpdatedAt(parseDataTimestamp(main.latest?.datetime), now)} 更新
                </span>
              )}
              {onOpenSettings && (
                <SettingsIconButton label="島の設定" onClick={onOpenSettings} />
              )}
            </div>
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
