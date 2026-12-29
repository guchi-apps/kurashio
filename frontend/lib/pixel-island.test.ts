import { describe, expect, it } from "vitest";
import {
  drawIslandScene,
  ISLAND_HEIGHT,
  PALETTE,
  paintIslandCells,
  type ShioMood,
  type TimeOfDay,
} from "@/lib/pixel-island";

const scene = (over: Partial<Parameters<typeof drawIslandScene>[0]> = {}) =>
  drawIslandScene({
    columns: 144,
    time: "day",
    mood: "calm",
    frame: 0,
    greetFrame: null,
    weather: "clear",
    windy: false,
    windmillTurn: 0,
    notice: null,
    aircon: null,
    dryer: null,
    pc: null,
    ...over,
  });

describe("描画", () => {
  const times: TimeOfDay[] = ["day", "evening", "night"];
  const moods: ShioMood[] = ["calm", "hot", "cold", "stuffy", "sleepy", "waiting"];

  it("どの組み合わせでも全マスが埋まり、色が決まっている", () => {
    for (const time of times) {
      for (const mood of moods) {
        for (const columns of [144, 306]) {
          const cells = scene({ columns, time, mood, frame: 7, greetFrame: 3 });
          expect(cells).toHaveLength(columns * ISLAND_HEIGHT);
          expect(Array.from(cells).every((cell) => cell in PALETTE)).toBe(true);
          expect(paintIslandCells(cells, time)).toHaveLength(columns * ISLAND_HEIGHT * 4);
        }
      }
    }
  });

  it("時間帯で空の色が変わり、同じ条件なら同じ絵になる", () => {
    const sky = times.map((time) => paintIslandCells(scene({ time }), time).slice(0, 3).join());
    expect(new Set(sky).size).toBe(3);
    expect(scene()).toEqual(scene());
  });

  it("天気・風車・灯台・エアコンのどれが変わっても絵が変わり、色が決まっている", () => {
    const plain = scene({ frame: 6 }).join("");
    const cases: Parameters<typeof scene>[0][] = [
      { weather: "cloudy" },
      { weather: "rain" },
      { weather: "rain", windy: true },
      { weather: "snow" },
      { windmillTurn: 30 },
      { notice: "trash" },
      { notice: "air" },
      { aircon: "heat" },
      { aircon: "cool" },
      { dryer: false },
      { dryer: true },
      { pc: false },
      { pc: true },
    ];
    const pictures = cases.map((over) => {
      const cells = scene({ frame: 6, ...over });
      expect(Array.from(cells).every((cell) => cell in PALETTE), JSON.stringify(over)).toBe(true);
      return cells.join("");
    });
    expect(new Set([plain, ...pictures]).size).toBe(cases.length + 1);
  });

  it("横に広い画面でも、雨と厚い雲が左右の端まで届く", () => {
    const columns = 900;
    const cells = scene({ columns, weather: "rain", frame: 6 });
    const count = (from: number, to: number, color: string) =>
      cells.filter((cell, i) => cell === color && i % columns >= from && i % columns < to).length;
    for (const [from, to] of [[0, 100], [800, 900]]) {
      expect(count(from, to, "i")).toBeGreaterThan(20);
      expect(count(from, to, "c")).toBeGreaterThan(200);
    }
  });

  it("消灯で窓の色が変わるのは夕方と夜だけ", () => {
    const window = (time: TimeOfDay, lightOn: boolean) =>
      paintIslandCells(["L"], time, "clear", lightOn).join();
    expect(window("day", false)).toBe(window("day", true));
    expect(window("night", false)).not.toBe(window("night", true));
  });
});
