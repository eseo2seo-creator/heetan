"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RESOURCE_LABEL, playerColor } from "@/lib/client/labels";
import { legalEdges, legalVertices, score } from "@/lib/game/engine";
import { COSTS, RESOURCES, emptyHand, type Action, type Resource, type ResourceCount } from "@/lib/game/types";
import { joinState, type PublicState } from "@/lib/game/view";
import { cn } from "@/lib/utils";
import { Board, type BoardTargets } from "./board";
import { ResourceList, ResourcePicker } from "./resource-picker";

type BuildMode = "road" | "service" | "platform" | null;

const total = (h: ResourceCount) => RESOURCES.reduce((n, r) => n + h[r], 0);
const covers = (h: ResourceCount, cost: ResourceCount) => RESOURCES.every((r) => h[r] >= cost[r]);

export function GameScreen({
  code,
  state,
  me,
  hand,
  clockOffset,
  act,
}: {
  code: string;
  state: PublicState;
  me: string;
  hand: ResourceCount;
  /** Server clock minus device clock (ms). Deadlines are server times. */
  clockOffset: number;
  act: (action: Action) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<BuildMode>(null);
  const [dialog, setDialog] = useState<"outsource" | "trade" | null>(null);

  const current = state.players[state.current];
  const myTurn = current.id === me;
  const phase = state.phase;
  const nick = (id: string) => state.players.find((p) => p.id === id)?.nickname ?? "?";

  // Leaving my turn or the main phase cancels any build mode and closes the trade/outsource dialogs.
  const modeKey = `${state.current}:${phase.kind}`;
  const [lastKey, setLastKey] = useState(modeKey);
  if (lastKey !== modeKey) {
    setLastKey(modeKey);
    setMode(null);
    setDialog(null);
  }

  // A view of the game with only my own hand known; enough for placement rules.
  const mine = useMemo(() => {
    const hands = Object.fromEntries(state.players.map((p) => [p.id, emptyHand()]));
    hands[me] = hand;
    return joinState(state, hands);
  }, [state, me, hand]);

  const targets: BoardTargets = useMemo(() => {
    if (!myTurn) return null;
    if (phase.kind === "setup") {
      return phase.sub === "service"
        ? { kind: "vertex", ids: legalVertices(mine, me, "service"), onPick: (vertex) => void act({ type: "place-setup-service", vertex }) }
        : { kind: "edge", ids: legalEdges(mine, me), onPick: (edge) => void act({ type: "place-setup-road", edge }) };
    }
    if (phase.kind === "move-bug") {
      return {
        kind: "tile",
        ids: state.board.tiles.filter((t) => t.id !== state.bugTile).map((t) => t.id),
        onPick: (tile) => void act({ type: "move-bug", tile }),
      };
    }
    if (phase.kind === "main" && mode) {
      const done = (ok: boolean) => ok && setMode(null);
      if (mode === "road") return { kind: "edge", ids: legalEdges(mine, me), onPick: (edge) => void act({ type: "build-road", edge }).then(done) };
      return {
        kind: "vertex",
        ids: legalVertices(mine, me, mode),
        onPick: (vertex) => void act({ type: mode === "service" ? "build-service" : "build-platform", vertex }).then(done),
      };
    }
    return null;
  }, [myTurn, phase, mode, mine, me, act, state.board.tiles, state.bugTile]);

  // Where could I build if I could afford it? Affordability is checked separately on each button.
  const canBuild = useMemo(() => {
    const rich = { ...mine, hands: { ...mine.hands, [me]: { code: 99, server: 99, spec: 99, coffee: 99, test: 99 } } };
    return {
      road: legalEdges(rich, me).length > 0,
      service: legalVertices(rich, me, "service").length > 0,
      platform: legalVertices(rich, me, "platform").length > 0,
    };
  }, [mine, me]);

  const myDiscard = phase.kind === "discard" ? phase.pending[me] : undefined;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-3 pt-3 pb-6">
      <header className="flex items-center justify-between">
        <h1 className="font-mono text-base font-bold">
          DUGONGDU <span className="text-muted-foreground">#{code}</span>
        </h1>
        {phase.kind !== "finished" && <TurnTimer deadline={state.turnDeadline} clockOffset={clockOffset} />}
      </header>

      <PlayersStrip state={state} me={me} />

      <Card className="py-2">
        <CardContent className="px-2">
          <Board state={state} targets={targets} />
        </CardContent>
      </Card>

      <StatusLine state={state} me={me} mode={mode} targets={targets} />

      <HandBar hand={hand} />

      {phase.kind === "finished" ? (
        <FinishedCard state={state} me={me} />
      ) : myDiscard !== undefined ? (
        <DiscardPanel need={myDiscard} hand={hand} act={act} />
      ) : myTurn ? (
        <MyTurnPanel
          state={state}
          me={me}
          hand={hand}
          mode={mode}
          setMode={setMode}
          openDialog={setDialog}
          act={act}
          canBuild={canBuild}
        />
      ) : (
        <OthersTurnPanel state={state} me={me} hand={hand} act={act} />
      )}

      <GameLog state={state} />

      <OutsourceDialog open={dialog === "outsource"} onClose={() => setDialog(null)} hand={hand} act={act} />
      <TradeDialog open={dialog === "trade"} onClose={() => setDialog(null)} hand={hand} act={act} />
      <span className="sr-only">{nick(current.id)} 차례</span>
    </main>
  );
}

function TurnTimer({ deadline, clockOffset }: { deadline: number; clockOffset: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.ceil((deadline - (now + clockOffset)) / 1000));
  return (
    <Badge variant={left <= 15 ? "destructive" : "secondary"} className="font-mono tabular-nums" aria-label={`남은 시간 ${left}초`}>
      ⏱ {left}s
    </Badge>
  );
}

function PlayersStrip({ state, me }: { state: PublicState; me: string }) {
  return (
    <ul className="grid grid-cols-2 gap-1.5">
      {state.players.map((p, i) => {
        const isTurn = i === state.current && state.phase.kind !== "finished";
        return (
          <li
            key={p.id}
            className={cn(
              "flex flex-col gap-0.5 rounded-lg border px-2 py-1.5 text-sm",
              isTurn ? "border-primary bg-primary/10" : "border-border",
            )}
          >
            <span className={cn("flex min-w-0 items-center gap-2", p.disconnected && "opacity-60")}>
              <span className="size-3 shrink-0 rounded-sm" style={{ background: playerColor(i) }} aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                {p.nickname}
                {p.id === me && <span className="text-muted-foreground"> (나)</span>}
              </span>
            </span>
            <span className="flex items-center justify-end gap-2">
              {p.disconnected && <Badge variant="destructive">끊김</Badge>}
              <span className="font-mono text-xs text-muted-foreground tabular-nums" aria-label={`손패 ${state.handCounts[p.id] ?? 0}장`}>
                🃏{state.handCounts[p.id] ?? 0}
              </span>
              <span className="font-mono font-semibold tabular-nums" aria-label={`${score(joinState(state, {}), p.id)}점`}>
                {score(joinState(state, {}), p.id)}점
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function StatusLine({ state, me, mode, targets }: { state: PublicState; me: string; mode: BuildMode; targets: BoardTargets }) {
  const current = state.players[state.current];
  const myTurn = current.id === me;
  const phase = state.phase;
  let text: string;
  if (phase.kind === "finished") text = "게임이 끝났습니다.";
  else if (!myTurn) text = `${current.nickname} 님의 차례입니다.`;
  else if (phase.kind === "setup") text = phase.sub === "service" ? "초기 배치: 서비스를 놓을 꼭짓점을 고르세요." : "초기 배치: 방금 놓은 서비스에 이어 API 연결을 놓으세요.";
  else if (phase.kind === "roll") text = "주사위를 굴리세요.";
  else if (phase.kind === "discard") text = "다른 사람들이 카드를 버리는 중입니다.";
  else if (phase.kind === "move-bug") text = "🐛 버그를 옮길 타일을 고르세요.";
  else if (phase.kind === "steal") text = "자원을 가져올 사람을 고르세요.";
  else if (mode) text = targets && targets.ids.length ? "강조된 자리 중 하나를 고르세요." : "지을 수 있는 자리가 없습니다.";
  else text = "교역하거나 건설한 뒤 턴을 끝내세요.";
  const roll = state.lastRoll;
  return (
    <p className="flex items-center justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm" role="status">
      <span>{text}</span>
      {roll && <span className="shrink-0 font-mono text-muted-foreground">🎲 {roll[0] + roll[1]}</span>}
    </p>
  );
}

function HandBar({ hand }: { hand: ResourceCount }) {
  return (
    <ul className="grid grid-cols-5 gap-1 text-center" aria-label="내 손패">
      {RESOURCES.map((r) => (
        <li key={r} className="rounded-md border border-border py-1">
          <div className="text-lg leading-none">{RESOURCE_LABEL[r].emoji}</div>
          <div className="text-[11px] text-muted-foreground">{RESOURCE_LABEL[r].name}</div>
          <div className="font-mono font-semibold tabular-nums">{hand[r]}</div>
        </li>
      ))}
    </ul>
  );
}

const BUILDS: { mode: Exclude<BuildMode, null>; label: string; cost: ResourceCount }[] = [
  { mode: "road", label: "🔗 API 연결", cost: COSTS.road },
  { mode: "service", label: "📦 서비스", cost: COSTS.service },
  { mode: "platform", label: "🏢 플랫폼", cost: COSTS.platform },
];

function MyTurnPanel({
  state,
  me,
  hand,
  mode,
  setMode,
  openDialog,
  act,
  canBuild,
}: {
  state: PublicState;
  me: string;
  hand: ResourceCount;
  mode: BuildMode;
  setMode: (m: BuildMode) => void;
  openDialog: (d: "outsource" | "trade") => void;
  act: (a: Action) => Promise<boolean>;
  canBuild: Record<Exclude<BuildMode, null>, boolean>;
}) {
  const phase = state.phase;
  const nick = (id: string) => state.players.find((p) => p.id === id)?.nickname ?? "?";

  if (phase.kind === "setup" || phase.kind === "move-bug") return null;
  if (phase.kind === "roll") {
    return (
      <Button size="lg" className="h-14 text-lg" onClick={() => void act({ type: "roll" })}>
        🎲 주사위 굴리기
      </Button>
    );
  }
  if (phase.kind === "discard") return <p className="text-center text-sm text-muted-foreground">카드를 버리는 사람을 기다리는 중…</p>;
  if (phase.kind === "steal") {
    return (
      <div className="grid grid-cols-2 gap-2">
        {phase.candidates.map((id) => (
          <Button key={id} variant="secondary" onClick={() => void act({ type: "steal", target: id })}>
            {nick(id)}에게서 가져오기
          </Button>
        ))}
      </div>
    );
  }
  if (phase.kind !== "main") return null;

  if (state.trade) {
    const t = state.trade;
    const others = state.players.filter((p) => p.id !== me);
    return (
      <Card>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>
            🤝 내 제안: <ResourceList value={t.give} /> → <ResourceList value={t.want} />
          </p>
          <ul className="flex flex-col gap-1">
            {others.map((p) => {
              const r = t.responses[p.id];
              return (
                <li key={p.id} className="flex items-center justify-between gap-2">
                  <span>{p.nickname}</span>
                  {r === "accept" ? (
                    <Button size="sm" onClick={() => void act({ type: "confirm-trade", with: p.id })}>
                      교환하기
                    </Button>
                  ) : (
                    <span className="text-muted-foreground">{r === "reject" ? "거절" : "응답 대기"}</span>
                  )}
                </li>
              );
            })}
          </ul>
          <Button variant="outline" size="sm" onClick={() => void act({ type: "cancel-trade" })}>
            제안 취소
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (mode) {
    return (
      <Button variant="outline" onClick={() => setMode(null)}>
        건설 취소
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-3 gap-1.5">
        {BUILDS.map((b) => (
          <Button
            key={b.mode}
            variant="secondary"
            className="h-auto flex-col gap-0.5 py-2"
            disabled={!covers(hand, b.cost) || !canBuild[b.mode]}
            onClick={() => setMode(b.mode)}
          >
            <span>{b.label}</span>
            <span className="text-[11px] font-normal text-muted-foreground">
              <ResourceList value={b.cost} />
            </span>
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <Button variant="outline" onClick={() => openDialog("outsource")} disabled={!RESOURCES.some((r) => hand[r] >= 4)}>
          외주 (4:1)
        </Button>
        <Button variant="outline" onClick={() => openDialog("trade")} disabled={total(hand) === 0}>
          교역 제안
        </Button>
      </div>
      <Button size="lg" onClick={() => void act({ type: "end-turn" })}>
        턴 끝내기 → git commit
      </Button>
    </div>
  );
}

function OthersTurnPanel({ state, me, hand, act }: { state: PublicState; me: string; hand: ResourceCount; act: (a: Action) => Promise<boolean> }) {
  const t = state.trade;
  const current = state.players[state.current];
  if (t && state.phase.kind === "main") {
    const mine = t.responses[me];
    const canAccept = covers(hand, t.want);
    return (
      <Card>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>
            🤝 {current.nickname} 님의 제안: <ResourceList value={t.want} /> 를 주면 <ResourceList value={t.give} /> 를 받습니다.
          </p>
          {mine ? (
            <p className="text-muted-foreground">{mine === "accept" ? "수락했습니다. 상대의 확정을 기다리는 중…" : "거절했습니다."}</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Button disabled={!canAccept} onClick={() => void act({ type: "respond-trade", accept: true })}>
                수락
              </Button>
              <Button variant="outline" onClick={() => void act({ type: "respond-trade", accept: false })}>
                거절
              </Button>
            </div>
          )}
          {!mine && !canAccept && <p className="text-xs text-muted-foreground">요청한 자원이 모자라 수락할 수 없습니다.</p>}
        </CardContent>
      </Card>
    );
  }
  return null;
}

function DiscardPanel({ need, hand, act }: { need: number; hand: ResourceCount; act: (a: Action) => Promise<boolean> }) {
  const [pick, setPick] = useState<ResourceCount>(emptyHand);
  const chosen = total(pick);
  return (
    <Card className="border-destructive">
      <CardContent className="flex flex-col gap-3">
        <p className="font-semibold">🚨 장애 발생! 카드 {need}장을 버려야 합니다.</p>
        <ResourcePicker value={pick} onChange={setPick} max={hand} />
        <Button
          variant="destructive"
          disabled={chosen !== need}
          onClick={() => void act({ type: "discard", resources: pick }).then((ok) => ok && setPick(emptyHand()))}
        >
          {chosen}/{need}장 버리기
        </Button>
      </CardContent>
    </Card>
  );
}

function OutsourceDialog({ open, onClose, hand, act }: { open: boolean; onClose: () => void; hand: ResourceCount; act: (a: Action) => Promise<boolean> }) {
  const [give, setGive] = useState<Resource | null>(null);
  const [get, setGet] = useState<Resource | null>(null);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>외주 맡기기</DialogTitle>
          <DialogDescription>같은 자원 4장을 내고 원하는 자원 1장을 받습니다.</DialogDescription>
        </DialogHeader>
        <p className="text-sm font-medium">낼 자원 (4장)</p>
        <div className="grid grid-cols-5 gap-1">
          {RESOURCES.map((r) => (
            <Button key={r} variant={give === r ? "default" : "outline"} disabled={hand[r] < 4} onClick={() => setGive(r)} aria-label={`${RESOURCE_LABEL[r].name} 내기`}>
              {RESOURCE_LABEL[r].emoji}
            </Button>
          ))}
        </div>
        <p className="text-sm font-medium">받을 자원 (1장)</p>
        <div className="grid grid-cols-5 gap-1">
          {RESOURCES.map((r) => (
            <Button key={r} variant={get === r ? "default" : "outline"} disabled={r === give} onClick={() => setGet(r)} aria-label={`${RESOURCE_LABEL[r].name} 받기`}>
              {RESOURCE_LABEL[r].emoji}
            </Button>
          ))}
        </div>
        <DialogFooter>
          <Button
            disabled={!give || !get || give === get}
            onClick={() =>
              void act({ type: "outsource", give: give!, get: get! }).then((ok) => {
                if (ok) {
                  setGive(null);
                  setGet(null);
                  onClose();
                }
              })
            }
          >
            외주 맡기기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TradeDialog({ open, onClose, hand, act }: { open: boolean; onClose: () => void; hand: ResourceCount; act: (a: Action) => Promise<boolean> }) {
  const [give, setGive] = useState<ResourceCount>(emptyHand);
  const [want, setWant] = useState<ResourceCount>(emptyHand);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>교역 제안</DialogTitle>
          <DialogDescription>모든 동료에게 제안하고, 수락한 사람 중 한 명과 교환합니다.</DialogDescription>
        </DialogHeader>
        <p className="text-sm font-medium">줄 자원</p>
        <ResourcePicker value={give} onChange={setGive} max={hand} />
        <p className="text-sm font-medium">받을 자원</p>
        <ResourcePicker value={want} onChange={setWant} max={9} />
        <DialogFooter>
          <Button
            disabled={total(give) === 0 || total(want) === 0}
            onClick={() =>
              void act({ type: "offer-trade", give, want }).then((ok) => {
                if (ok) {
                  setGive(emptyHand());
                  setWant(emptyHand());
                  onClose();
                }
              })
            }
          >
            제안하기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FinishedCard({ state, me }: { state: PublicState; me: string }) {
  if (state.phase.kind !== "finished") return null;
  const winner = state.phase.winner;
  const full = joinState(state, {});
  const ranked = [...state.players].sort((a, b) => score(full, b.id) - score(full, a.id));
  return (
    <Card className="border-primary">
      <CardContent className="flex flex-col gap-3">
        <p className="font-mono text-sm text-primary">$ deploy --prod ✅ succeeded</p>
        <p className="text-xl font-bold">
          🚀 {state.players.find((p) => p.id === winner)?.nickname} v1.0 릴리즈!
          {winner === me && " 축하합니다!"}
        </p>
        <ol className="flex flex-col gap-1 text-sm">
          {ranked.map((p, i) => (
            <li key={p.id} className="flex justify-between">
              <span>
                {i + 1}. {p.nickname}
              </span>
              <span className="font-mono">{score(full, p.id)}점</span>
            </li>
          ))}
        </ol>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          홈으로
        </Link>
      </CardContent>
    </Card>
  );
}

function GameLog({ state }: { state: PublicState }) {
  const lines = state.log.slice(-8).reverse();
  return (
    <section aria-label="진행 로그" className="rounded-md bg-black/40 p-2 font-mono text-[12px] leading-relaxed text-muted-foreground">
      {lines.map((l, i) => (
        <p key={`${l.at}-${i}`} className={i === 0 ? "text-foreground" : undefined}>
          <span className="text-primary">$</span> {l.text}
        </p>
      ))}
    </section>
  );
}
