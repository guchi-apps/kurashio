import { ISLAND_BASE } from "@/lib/pixel-island-sprites";
import type { IslandBrush } from "@/lib/pixel-island-scenery";

/**
 * 島の飾り（#956）の置き場所と描き方。
 *
 * 場所は飾りごとの**区画・種・絵の大きさだけ**で決まり、ほかの飾りを見ない。区画どうしは重ならないので、
 * 足し引きしても残った飾りは動かない。区画はバックエンド（`island_items.py`）が保存する。
 */

export type IslandSlot = "0" | "1" | "2" | "raft";

export interface IslandItem {
  id: string;
  /** 趣味の種類。`onsen` は湯気を出す */
  kind: string;
  name: string;
  /** 話した日（YYYY-MM-DD） */
  date: string;
  /** 1文字＝1ドット。届くまでは null で、立て札を出す */
  art: string[] | null;
  afloat: boolean;
  seed: number;
  on_island: boolean;
  slot: IslandSlot | null;
}

export const SIGN_ROWS = [
  "KKKKKKKKKKK",
  "KoooooooooK",
  "KobbobobboK",
  "KoooooooooK",
  "KobobbbobbK",
  "KKKKKKKKKKK",
  "....KbK....",
  "....KbK....",
  "...sKbKs...",
];

/**
 * 飾りを置けない場所 [左, 上, 右, 下]。シオ・机・階段・物干し・木・家・桟橋など。
 * 物干しと机は、置いていないときもふさがっているものとして扱う
 */
const TAKEN: readonly (readonly [number, number, number, number])[] = [
  [45, 68, 64, 86],
  [62, 72, 75, 87],
  [78, 59, 92, 67],
  [75, 68, 88, 75],
  [73, 76, 87, 82],
  [71, 83, 85, 88],
  [17, 78, 39, 92],
  [28, 50, 46, 81],
  [37, 74, 46, 84],
  [72, 28, 104, 57],
  [82, 90, 98, 117],
  [103, 40, 126, 63],
  [52, 28, 78, 52],
  [40, 47, 53, 73],
];

/** 島の3区画（上の台地・右・手前）。互いに重ならない条件で分ける */
const REGIONS: Record<Exclude<IslandSlot, "raft">, (x: number, y: number, w: number, h: number) => boolean> = {
  "0": (_x, y, _w, h) => y + h - 1 <= 70,
  "1": (x, y) => y > 70 && x >= 80,
  "2": (x, y, w) => y > 70 && x + w - 1 < 80,
};

function onGrass(x: number, y: number): boolean {
  return "gmlsd".includes(ISLAND_BASE.rows[y - ISLAND_BASE.y]?.[x - ISLAND_BASE.x] ?? "K");
}

const spotCache = new Map<string, readonly (readonly [number, number])[]>();

/** 区画の中で、w×h の飾りが草の上に収まる左上の位置 */
function findSpots(slot: Exclude<IslandSlot, "raft">, w: number, h: number) {
  const key = `${slot}:${w}x${h}`;
  const cached = spotCache.get(key);
  if (cached) return cached;
  const spots: (readonly [number, number])[] = [];
  for (let y = 40; y + h <= 100; y += 1) {
    for (let x = 11; x + w <= 107; x += 1) {
      if (!REGIONS[slot](x, y, w, h)) continue;
      if (!TAKEN.every(([l, t, r, b]) => x > r || x + w - 1 < l || y > b || y + h - 1 < t)) continue;
      // 足元の3行が草の上にあること
      let grass = true;
      for (let dy = Math.max(0, h - 3); dy < h && grass; dy += 1) {
        for (let dx = 0; dx < w && grass; dx += 1) grass = onGrass(x + dx, y + dy);
      }
      if (grass) spots.push([x, y]);
    }
  }
  spotCache.set(key, spots);
  return spots;
}

/** 種を散らして、隣り合う種でも場所が偏らないようにする */
function scramble(seed: number): number {
  let t = Math.imul(seed ^ 0x6d2b79f5, 0x2c1b3c6d);
  t ^= t >>> 15;
  t = Math.imul(t, 0x297a2d39);
  return (t ^ (t >>> 16)) >>> 0;
}

export interface PlacedItem {
  x: number;
  y: number;
  width: number;
  /** 当たり判定の高さ。最後の行が影だけなら数えない */
  height: number;
  rows: readonly string[];
  raft: boolean;
  steam: boolean;
}

/** 飾り1つの場所。島に出していない・置けない場合は null */
export function placeIslandItem(item: IslandItem): PlacedItem | null {
  if (!item.on_island || item.slot == null) return null;
  const rows = item.art ?? SIGN_ROWS;
  const width = Math.max(...rows.map((row) => row.length));
  const height = rows.length - (rows.length > 1 && /^[.s]+$/.test(rows[rows.length - 1]) ? 1 : 0);
  const base = { width, height, rows, steam: item.kind === "onsen" && item.art != null };
  if (item.slot === "raft") {
    return { ...base, x: 18 - (width >> 1), y: 112 - height, raft: true };
  }
  const spots = findSpots(item.slot, width, height);
  if (spots.length === 0) return null;
  const [x, y] = spots[scramble(item.seed) % spots.length];
  return { ...base, x, y, raft: false };
}

/** いかだ。縦に並べた丸太6本を斜め上から見た形で、手前に丸い切り口、奥と手前に横木とロープ */
function drawRaft({ put, hline }: IslandBrush, y: number) {
  const logs = 6;
  const cx = 18.5;
  for (let r = 0; r < 8; r += 1) {
    const half = 11.5 + r * 0.45;
    const from = Math.round(cx - half);
    const to = Math.round(cx + half);
    hline(from, y + r, to - from + 1, r === 0 ? "K" : "o");
    for (let i = 0; i <= logs; i += 1) {
      put(Math.round(cx - half + (i * half * 2) / logs), y + r, i === 0 || i === logs ? "K" : "b");
    }
    if (r === 2 || r === 6) {
      hline(from - 1, y + r, to - from + 3, "n");
      for (let i = 0; i < logs; i += 1) put(Math.round(cx - half + ((i + 0.5) * half * 2) / logs), y + r, "W");
      put(from - 2, y + r, "K");
      put(to + 2, y + r, "K");
    }
  }
  for (let i = 0; i < logs; i += 1) {
    const x = 3 + i * 5;
    hline(x + 1, y + 8, 4, "K");
    hline(x + 1, y + 12, 4, "K");
    for (let r = 9; r < 12; r += 1) {
      put(x, y + r, "K");
      hline(x + 1, y + r, 4, "y");
      put(x + 5, y + r, "K");
    }
    hline(x + 2, y + 10, 2, "n");
  }
}

/** 島に出している飾りを、奥のものから順に描く */
export function drawIslandItems(brush: IslandBrush, items: readonly IslandItem[], frame: number) {
  const placed = items
    .map(placeIslandItem)
    .filter((item): item is PlacedItem => item != null)
    .sort((a, b) => a.y + a.height - (b.y + b.height));
  for (const item of placed) {
    if (item.raft) {
      const bob = Math.floor(frame / 8) % 2;
      drawRaft(brush, 106 + bob);
      brush.hline(2, 119 + bob, 32, "f");
      brush.hline(6, 120 + bob, 22, "w");
      // いかだの上では地面の影を描かない
      brush.rows(item.rows.map((row) => row.replace(/s/g, ".")), item.x, item.y + bob);
    } else {
      brush.rows(item.rows, item.x, item.y);
    }
    if (item.steam) drawSteam(brush, item, item.raft ? Math.floor(frame / 8) % 2 : 0, frame);
  }
}

function drawSteam({ hline }: IslandBrush, item: PlacedItem, bob: number, frame: number) {
  for (let i = 0; i < 3; i += 1) {
    for (let n = 0; n < 2; n += 1) {
      const t = (frame + i * 5 + n * 7) % 14;
      const x = item.x + 1 + Math.floor(((i + 0.5) * (item.width - 2)) / 3) + [0, 1, 2, 1][(t >> 1) % 4] - 1;
      hline(x, item.y + bob - t, t > 10 ? 1 : 2, "W");
      if (t < 10) hline(x + 1, item.y + bob - 1 - t, 2, "W");
    }
  }
}
