/**
 * 島のまわりで動くもの（風車・灯台・エアコン・天気）。どれも部屋と屋外の実データで変わる。
 * 何がどう変わるかの判定は `island-status.ts` の `resolveIslandLive()` が行い、ここは描くだけ。
 */

export type IslandWeather = "clear" | "cloudy" | "rain" | "snow";
/** 灯台が知らせるもの。`trash`＝黄（ゴミの日）、`air`＝赤（換気） */
export type IslandNotice = "trash" | "air";
export type IslandAircon = "heat" | "cool";

/** 描くための道具。座標は島の基準グリッド（144×126）で、横は負や144以上も使える */
export interface IslandBrush {
  put: (x: number, y: number, color: string) => void;
  hline: (x: number, y: number, length: number, color: string) => void;
  rows: (rows: readonly string[], x: number, y: number) => void;
}

/** 同じ番号なら必ず同じ値になる 0〜1 の数。星や波の位置に使い、描くたびに散らばらせない */
export function noise(n: number): number {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

export const CLOUD_ROWS: readonly (readonly [number, number])[] = [
  [6, 10],
  [5, 12],
  [5, 18],
  [4, 20],
  [4, 20],
  [0, 26],
  [0, 26],
];

const TOWER_ROWS = [
  "...KKK...",
  "..KWWWK..",
  "..KWWWK..",
  "..KWWqK..",
  "..KWWqK..",
  ".KWWWqqK.",
  ".KWKWqqK.",
  ".KWKWqqK.",
  ".KWWWqqK.",
  ".KWWWqqK.",
  "KWWWWqqqK",
  "KWWWWqqqK",
  "KWWKKqqqK",
  "KWWKKqqqK",
  "KKKKKKKKK",
];

/** `#` は灯りの部分。お知らせの色に置き換える */
const LIGHTHOUSE_ROWS = [
  "...K...",
  "..KrK..",
  ".KrrrK.",
  ".K###K.",
  ".K###K.",
  ".KKKKK.",
  ".KWWqK.",
  ".KrrRK.",
  ".KWWqK.",
  ".KWWqK.",
  "KrrrRRK",
  "KWWWqqK",
  "KWWWqqK",
  "KrrrRRK",
  "KKKKKKK",
];

const FIRE_ROWS = [
  ["...O.", "..OO.", ".OGO.", "OOGGO", "OGWGO"],
  ["..O..", ".OO..", ".OGO.", "OGGOO", "OGWGO"],
];
const FIREWOOD_ROWS = ["KbbbbbK", ".KnKnK."];
const FLAKE_ROWS = [".i.i.", "..i..", "iiiii", "..i..", ".i.i."];

const HEAVY_CLOUDS: readonly (readonly [number, number])[] = [
  [-72, 5],
  [-40, 2],
  [-8, 5],
  [22, 1],
  [60, 4],
  [92, 0],
  [124, 6],
  [152, 2],
  [184, 4],
];

/** 空を覆う厚い雲（くもり・雨・雪） */
export function drawHeavyClouds({ hline }: IslandBrush, left: number, frame: number, windy: boolean) {
  const dx = Math.floor(frame / (windy ? 3 : 14)) % 8;
  // 広い画面でも端まで覆うよう、同じ並びを左右へ繰り返す
  const repeat = Math.ceil(left / 288);
  for (let n = -repeat; n <= repeat; n += 1) {
    for (const [cx, cy] of HEAVY_CLOUDS) {
      CLOUD_ROWS.forEach(([offset, length], i) => {
        for (const y of [cy + i * 2, cy + i * 2 + 1]) hline(cx + n * 288 + dx + offset - 3, y, length + 6, "c");
      });
    }
  }
}

/** 遠くの小島。`cx` は中心、`y` は草の上端 */
function drawIslet({ hline }: IslandBrush, cx: number, y: number, half: number) {
  hline(cx - half + 2, y, half * 2 - 3, "m");
  hline(cx - half + 1, y + 1, half * 2 - 1, "g");
  hline(cx - half, y + 2, half * 2 + 1, "g");
  hline(cx - half, y + 3, half * 2 + 1, "d");
  hline(cx - half + 1, y + 4, half * 2 - 1, "n");
  hline(cx - half + 1, y + 5, half * 2 - 1, "b");
  hline(cx - half - 1, y + 6, half * 2 + 3, "f");
}

/** 左奥の風車。`turn` は羽根の角度（度） */
export function drawWindmill(brush: IslandBrush, turn: number) {
  const { put, rows } = brush;
  const cx = 15;
  const cy = 35;
  drawIslet(brush, cx, 48, 11);
  rows(TOWER_ROWS, cx - 4, cy - 1);
  for (let arm = 0; arm < 4; arm += 1) {
    const angle = ((turn + 20 + arm * 90) * Math.PI) / 180;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    for (let r = 3; r <= 12; r += 0.5) {
      for (let w = 0.5; w <= 3; w += 0.5) {
        const edge = w > 2.4 || r > 11.4;
        put(Math.round(cx + ux * r - uy * w), Math.round(cy + uy * r + ux * w), edge ? "K" : "W");
      }
    }
    for (let r = 0; r <= 12; r += 0.5) put(Math.round(cx + ux * r), Math.round(cy + uy * r), "b");
  }
  rows([".K.", "KrK", ".K."], cx - 1, cy - 1);
}

/** 右奥の灯台。知らせることがあるときだけ点滅し、無ければ消えている */
export function drawLighthouse(brush: IslandBrush, notice: IslandNotice | null, frame: number) {
  drawIslet(brush, 136, 45, 6);
  const lamp = notice === "trash" ? "G" : "V";
  const lit = notice != null && frame % 12 > 3;
  brush.rows(
    LIGHTHOUSE_ROWS.map((row) => row.replace(/#/g, lit ? lamp : "P")),
    133,
    32
  );
  if (!lit) return;
  for (let i = 2; i < 17; i += 1) {
    const spread = Math.floor(i / 5);
    for (let w = -spread; w <= spread + 1; w += 1) {
      brush.put(133 - i, 35 + w, lamp);
      brush.put(139 + i, 35 + w, lamp);
    }
  }
}

/** 暖房中のたき火 */
export function drawCampfire({ rows }: IslandBrush, frame: number) {
  rows(FIRE_ROWS[Math.floor(frame / 2) % 2], 39, 76);
  rows(FIREWOOD_ROWS, 38, 81);
}

/** 冷房中の冷たい風と結晶 */
export function drawCoolBreeze({ hline, rows }: IslandBrush, frame: number) {
  for (let i = 0; i < 3; i += 1) {
    const t = (frame + i * 9) % 27;
    rows(FLAKE_ROWS, 70 - t, 64 + i * 7 + (t % 8 > 3 ? 1 : 0));
  }
  for (let i = 0; i < 3; i += 1) hline(66 + i * 2 - (frame % 6), 69 + i * 6, 6, "i");
}

export function drawRain({ put }: IslandBrush, columns: number, left: number, frame: number, windy: boolean) {
  for (let i = 0; i < columns * 0.75; i += 1) {
    const y = (Math.floor(noise(i * 3) * 126) + frame * 9) % 130;
    const x = Math.floor(noise(i * 7) * (columns + 65)) - left - Math.floor(y / (windy ? 2 : 5));
    for (let k = 0; k < 4; k += 1) put(x - (windy ? k >> 1 : k >> 2), y + k, "i");
  }
}

/** 草地と屋根を白くして、雪を降らせる。描き終わった `cells` を書き換える */
export function drawSnow(
  { put }: IslandBrush,
  cells: string[],
  columns: number,
  left: number,
  frame: number,
  /** 白くしないマス（飾り） */
  keep: ReadonlySet<number> = new Set()
) {
  cells.forEach((cell, i) => {
    if (keep.has(i)) return;
    const y = Math.floor(i / columns);
    const x = (i % columns) - left;
    const roof = "rR".includes(cell) && y > 28 && y < 38 && x > 70 && x < 105;
    if ("gl".includes(cell) || roof || (cell === "m" && noise(i) > 0.35)) cells[i] = "i";
  });
  for (let i = 0; i < columns * 0.8; i += 1) {
    const y = (Math.floor(noise(i * 3) * 126) + frame * (1 + (i % 2))) % 126;
    const x = Math.floor(noise(i * 7) * columns) - left + Math.round(Math.sin((frame + i) / 5) * 2);
    put(x, y, "W");
    if (i % 3 === 0) put(x + 1, y, "W");
  }
}

/** 物干し＝乾燥機。運転中だけ洗濯物がはためいて泡が出る */
export function drawLaundry({ put, hline }: IslandBrush, running: boolean, frame: number) {
  for (const x of [19, 37]) for (let y = 79; y < 92; y += 1) put(x, y, y > 90 ? "s" : "b");
  hline(19, 80, 19, "K");
  const clothes: readonly (readonly [string, number])[] = [
    ["W", 21],
    ["r", 26],
    ["B", 31],
  ];
  clothes.forEach(([color, x], n) => {
    for (let y = 0; y < 8; y += 1) {
      const sway = running ? Math.round(Math.sin(frame * 0.9 + n + y * 0.5) * (y / 3)) : 0;
      hline(x + sway, 81 + y, 4, color);
      put(x + sway + 4, 81 + y, "K");
    }
  });
  if (!running) return;
  for (let i = 0; i < 4; i += 1) {
    const t = (frame + i * 5) % 18;
    put(21 + i * 4 + (t % 5 > 2 ? 1 : 0), 78 - Math.floor(t / 2), "W");
  }
}

const LAPTOP_OPEN_ROWS = [
  "KKKKKKKKK",
  "KPPPPPPPK",
  "KPPPPPPPK",
  "KPPPPPPPK",
  "KPPPPPPPK",
  "KKKKKKKKK",
  "KqqqqqqqK",
];
const LAPTOP_CLOSED_ROWS = [
  ".........",
  ".........",
  ".........",
  ".........",
  ".........",
  "KKKKKKKKK",
  "KqqqqqqqK",
];
const DESK_ROWS = ["KKKKKKKKKKK", "KoooooooooK", "KKKKKKKKKKK", ".KbK...KbK.", ".KbKsssKbK."];

/** シオの隣の机とノートPC＝PC。使用中は画面が光って文字が流れ、使っていないときは閉じる */
export function drawDesk({ hline, rows }: IslandBrush, running: boolean, frame: number) {
  rows(running ? LAPTOP_OPEN_ROWS : LAPTOP_CLOSED_ROWS, 64, 74);
  rows(DESK_ROWS, 63, 81);
  if (!running) return;
  for (let y = 0; y < 4; y += 1) {
    const line = y + Math.floor(frame / 4);
    const typing = y === 3 ? (frame % 4) + 1 : 6;
    const x = 65 + (line % 3 === 1 ? 1 : 0);
    hline(x, 75 + y, Math.min(typing, 3 + ((line * 5) % 4)), ["G", "f", "W"][line % 3]);
  }
}
