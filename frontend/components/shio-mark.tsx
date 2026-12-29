import { PALETTE } from "@/lib/pixel-island";
import { SHIO_BODY } from "@/lib/pixel-island-sprites";

/** ヘッダーに出すシオの顔（#944）。島と同じドットをSVGにするので、画像ファイルは持たない */
export function ShioMark({ className }: { className?: string }) {
  const width = Math.max(...SHIO_BODY.rows.map((row) => row.length));
  return (
    <svg
      viewBox={`0 0 ${width} ${SHIO_BODY.rows.length}`}
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
    >
      {SHIO_BODY.rows.flatMap((row, y) =>
        // 横に続く同じ色を1つの矩形にまとめる。影（s）は地面が無いので描かない
        [...row.matchAll(/([^.s])\1*/g)].map((run) => (
          <rect
            key={`${run.index}-${y}`}
            x={run.index}
            y={y}
            width={run[0].length}
            height={1}
            fill={PALETTE[run[1]][0]}
          />
        ))
      )}
    </svg>
  );
}
