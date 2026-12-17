"use client";

import { edgeEndpoints, tileCenter, tileCorners, vertexPoint, ALL_VERTICES } from "@/lib/game/board";
import type { EdgeId, PlayerId, TileId, VertexId } from "@/lib/game/types";
import type { PublicState } from "@/lib/game/view";
import { TILE_LABEL, playerColor } from "@/lib/client/labels";

// Lattice → SVG units: X is sqrt(3)/2, Y is 1/2 of a hex radius.
const px = (x: number) => x * 0.8660254;
const py = (y: number) => y * 0.5;
const pt = (v: VertexId) => {
  const { x, y } = vertexPoint(v);
  return { x: px(x), y: py(y) };
};

export type BoardTargets =
  | { kind: "vertex"; ids: VertexId[]; onPick: (v: VertexId) => void }
  | { kind: "edge"; ids: EdgeId[]; onPick: (e: EdgeId) => void }
  | { kind: "tile"; ids: TileId[]; onPick: (t: TileId) => void }
  | null;

export function Board({ state, targets }: { state: PublicState; targets: BoardTargets }) {
  const seat = new Map<PlayerId, number>(state.players.map((p, i) => [p.id, i]));
  const color = (owner: PlayerId) => playerColor(seat.get(owner) ?? 0);
  const targetSet = new Set<string>(targets?.ids ?? []);

  return (
    <svg
      viewBox="-4.75 -4.35 9.5 8.7"
      className="w-full touch-manipulation select-none"
      role="img"
      aria-label="게임 보드"
    >
      {state.board.tiles.map((t) => {
        const c = tileCenter(t.q, t.r);
        const cx = px(c.x);
        const cy = py(c.y);
        const points = tileCorners(t.id)
          .map((v) => {
            const p = pt(v);
            return `${p.x},${p.y}`;
          })
          .join(" ");
        const pickable = targets?.kind === "tile" && targetSet.has(t.id);
        const hot = t.number === 6 || t.number === 8;
        return (
          <g
            key={t.id}
            role={pickable ? "button" : undefined}
            aria-label={pickable ? `버그 옮길 타일: ${TILE_LABEL[t.kind].name}${t.number ? ` ${t.number}` : ""}` : undefined}
            onClick={pickable ? () => (targets as Extract<BoardTargets, { kind: "tile" }>).onPick(t.id) : undefined}
            className={pickable ? "cursor-pointer" : undefined}
          >
            <polygon
              points={points}
              fill={`var(--tile-${t.kind})`}
              stroke="var(--background)"
              strokeWidth={0.06}
              opacity={targets && targets.kind === "tile" && !pickable ? 0.45 : 1}
            />
            {pickable && (
              <polygon points={points} fill="none" stroke="var(--primary)" strokeWidth={0.08} className="animate-pulse" />
            )}
            <text x={cx} y={cy - 0.28} textAnchor="middle" fontSize={0.42}>
              {TILE_LABEL[t.kind].emoji}
            </text>
            {t.number !== null && (
              <g>
                <circle cx={cx} cy={cy + 0.3} r={0.26} fill="var(--card)" opacity={0.92} />
                <text
                  x={cx}
                  y={cy + 0.4}
                  textAnchor="middle"
                  fontSize={0.3}
                  fontWeight={hot ? 800 : 600}
                  fill={hot ? "var(--destructive)" : "var(--foreground)"}
                  className="font-mono"
                >
                  {t.number}
                </text>
              </g>
            )}
            {state.bugTile === t.id && (
              <text x={cx + 0.45} y={cy - 0.1} textAnchor="middle" fontSize={0.42} aria-label="버그">
                🐛
              </text>
            )}
          </g>
        );
      })}

      {Object.entries(state.roads).map(([e, owner]) => {
        const [a, b] = edgeEndpoints(e as EdgeId).map(pt);
        return <line key={e} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color(owner)} strokeWidth={0.14} strokeLinecap="round" />;
      })}

      {targets?.kind === "edge" &&
        targets.ids.map((e) => {
          const [a, b] = edgeEndpoints(e).map(pt);
          return (
            <g key={e} role="button" aria-label="API 연결 놓을 자리" onClick={() => targets.onPick(e)} className="cursor-pointer">
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--primary)" strokeWidth={0.1} strokeDasharray="0.12 0.08" />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={0.45} />
            </g>
          );
        })}

      {ALL_VERTICES.map((v) => {
        const b = state.buildings[v];
        if (!b) return null;
        const { x, y } = pt(v);
        return b.kind === "service" ? (
          <rect key={v} x={x - 0.16} y={y - 0.16} width={0.32} height={0.32} rx={0.06} fill={color(b.owner)} stroke="var(--background)" strokeWidth={0.05} />
        ) : (
          <g key={v}>
            <rect x={x - 0.24} y={y - 0.24} width={0.48} height={0.48} rx={0.1} fill={color(b.owner)} stroke="var(--background)" strokeWidth={0.06} />
            <rect x={x - 0.09} y={y - 0.09} width={0.18} height={0.18} rx={0.03} fill="var(--background)" opacity={0.6} />
          </g>
        );
      })}

      {targets?.kind === "vertex" &&
        targets.ids.map((v) => {
          const { x, y } = pt(v);
          return (
            <g key={v} role="button" aria-label="놓을 자리" onClick={() => targets.onPick(v)} className="cursor-pointer">
              <circle cx={x} cy={y} r={0.13} fill="var(--primary)" opacity={0.9} className="animate-pulse" />
              <circle cx={x} cy={y} r={0.3} fill="transparent" />
            </g>
          );
        })}
    </svg>
  );
}
