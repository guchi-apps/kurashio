import { getCo2Level } from "@/lib/device-metrics";
import { ISLAND_MILESTONES, type ShioMood, type TimeOfDay } from "@/lib/pixel-island";
import type { LatestData } from "@/lib/types";

/** 島の下に出す数値の候補（ホームの表示順・引き継ぎ元は除いたもの） */
export interface IslandSensor {
  id: number;
  name: string;
  latest: LatestData | null | undefined;
  /** 受信が止まっている。値は最後に届いたもの */
  stale: boolean;
}

export interface IslandReadings {
  /** 室温・湿度を出すセンサー */
  main: IslandSensor;
  /** CO₂を出すセンサー。`main` が測れないときは別のセンサーになる */
  co2: IslandSensor | null;
}

/**
 * どのセンサーの値を島に出すか。
 *
 * **ID 1 に固定しない。** 止めて隠したセンサーは値を取っていないため、島が「データなし」のままになる。
 * 受信中で室温を持つ最初のセンサーを使い、1台も無ければ止まっているものの最後の値へ倒す。
 */
export function pickIslandReadings(sensors: readonly IslandSensor[]): IslandReadings | null {
  const withTemperature = sensors.filter((sensor) => sensor.latest?.temperature != null);
  const main = withTemperature.find((sensor) => !sensor.stale) ?? withTemperature[0];
  if (!main) return null;
  if (main.latest?.co2 != null) return { main, co2: main };
  const co2 = sensors.find((sensor) => !sensor.stale && sensor.latest?.co2 != null) ?? null;
  return { main, co2 };
}

/** 朝・昼は5〜16時、夕方は16〜19時、それ以外は夜。季節の日の出・日の入りには合わせない */
export function getTimeOfDay(now: Date): TimeOfDay {
  const hour = now.getHours();
  if (hour >= 5 && hour < 16) return "day";
  if (hour >= 16 && hour < 19) return "evening";
  return "night";
}

export const SHIO_HOT_CELSIUS = 28;
export const SHIO_COLD_CELSIUS = 18;

/** 換気 → 暑さ・寒さの順で優先する。止まったセンサーの古い値では暑がらせない */
export function resolveShioMood(readings: IslandReadings | null, time: TimeOfDay): ShioMood {
  if (!readings || readings.main.stale) return "waiting";
  const temperature = readings.main.latest?.temperature;
  const co2 = readings.co2?.latest?.co2;
  if (co2 != null && getCo2Level(co2).level === "high") return "stuffy";
  if (temperature != null && temperature >= SHIO_HOT_CELSIUS) return "hot";
  if (temperature != null && temperature < SHIO_COLD_CELSIUS) return "cold";
  return time === "night" ? "sleepy" : "calm";
}

const CALM_MESSAGES = [
  "滝のそばでひと休み。",
  "きょうもいい風。",
  "草の上でのんびり。",
  "海をながめているよ。",
  "ちょっとおさんぽ。",
];

/** 島の帯に出すひとこと。部屋の注意を先に、次にその日に増えたもの */
export function buildIslandMessage(
  mood: ShioMood,
  readings: IslandReadings | null,
  days: number
): string {
  if (mood === "waiting") return "お部屋のデータを待っているよ。";
  if (mood === "stuffy") return "空気がこもっているよ。換気しよう。";
  if (mood === "hot") return "お部屋が暑いね。";
  if (mood === "cold") return "お部屋が寒いね。";
  const co2 = readings?.co2?.latest?.co2;
  if (co2 != null && getCo2Level(co2).level === "elevated") return "空気が少しこもってきたかも。";
  const grown = ISLAND_MILESTONES.find((milestone) => milestone.day === days);
  if (grown) return grown.message;
  if (mood === "sleepy") return "うとうと……。";
  return CALM_MESSAGES[days % CALM_MESSAGES.length];
}

/**
 * 島を描く大きさ。1マスを端末の画素の整数倍にして、にじみや粒の不揃いを防ぐ。
 * 割り切れない幅はマスを足して埋めるので、右端は最大1マス未満はみ出す（親が隠す）。
 */
export function fitIslandCanvas(
  width: number,
  pixelRatio: number,
  maxHeight = 380
): { columns: number; cssWidth: number; cssHeight: number } {
  const devicePixels = width * pixelRatio;
  const cell = Math.max(
    1,
    Math.min(Math.floor(devicePixels / 144), Math.floor((maxHeight * pixelRatio) / 126))
  );
  const columns = Math.max(144, Math.ceil(devicePixels / cell));
  return {
    columns,
    cssWidth: (columns * cell) / pixelRatio,
    cssHeight: (126 * cell) / pixelRatio,
  };
}
