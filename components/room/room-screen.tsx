"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { GameScreen } from "@/components/game/game-screen";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { playerColor } from "@/lib/client/labels";
import { api, savedNickname, saveNickname } from "@/lib/client/session";
import { useRoom, type RoomView } from "@/lib/client/use-room";
import { emptyHand, type Action } from "@/lib/game/types";

export function RoomScreen({ code }: { code: string }) {
  const view = useRoom(code);
  const { reload } = view;

  // One action at a time: a double tap would otherwise send a second, now-invalid action and toast its error.
  const inFlight = useRef(false);
  const act = useCallback(
    async (action: Action) => {
      if (inFlight.current) return false;
      inFlight.current = true;
      try {
        await api(`/api/rooms/${code}/action`, action);
        await reload();
        return true;
      } catch (e) {
        toast.error((e as Error).message);
        return false;
      } finally {
        inFlight.current = false;
      }
    },
    [code, reload],
  );

  if (view.loading) {
    return <p className="m-auto font-mono text-sm text-muted-foreground">$ connecting…</p>;
  }
  if (!view.room) return <JoinForm code={code} onJoined={reload} />;
  if (view.room.status === "lobby" || !view.room.state) return <Lobby view={view} />;
  return <GameScreen code={code} state={view.room.state} me={view.me!} hand={view.hand ?? emptyHand()} clockOffset={view.clockOffset} act={act} />;
}

function JoinForm({ code, onJoined }: { code: string; onJoined: () => Promise<void> }) {
  const [nickname, setNickname] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // localStorage is only available after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNickname(savedNickname());
  }, []);

  async function join() {
    const name = nickname.trim();
    if (!name) return setError("닉네임을 입력해 주세요.");
    setBusy(true);
    setError(null);
    try {
      saveNickname(name);
      await api(`/api/rooms/${code}/join`, { nickname: name });
      await onJoined();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-10">
      <Card>
        <CardHeader>
          <CardTitle className="font-mono">#{code}</CardTitle>
          <CardDescription>닉네임을 입력하고 방에 들어가세요.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Label htmlFor="join-nickname">닉네임</Label>
          <Input
            id="join-nickname"
            value={nickname}
            maxLength={12}
            placeholder="예: 김개발"
            onChange={(e) => setNickname(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && join()}
            aria-invalid={!!error}
          />
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <Button onClick={join} disabled={busy}>
            {busy ? "들어가는 중…" : "들어가기"}
          </Button>
          <Link href="/" className={buttonVariants({ variant: "ghost" })}>
            홈으로
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}

function Lobby({ view }: { view: RoomView }) {
  const router = useRouter();
  const room = view.room!;
  const isHost = room.host_id === view.me;
  const count = view.players.length;
  const [busy, setBusy] = useState(false);

  async function share() {
    const url = `${location.origin}/r/${room.code}`;
    try {
      if (navigator.share) await navigator.share({ title: "DUGONGDU", text: `DUGONGDU 방 #${room.code}`, url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success("링크를 복사했습니다.");
      }
    } catch {
      // share sheet dismissed
    }
  }

  async function run(path: string, after?: () => void, body: unknown = {}) {
    setBusy(true);
    try {
      await api(`/api/rooms/${room.code}/${path}`, body);
      after?.();
      await view.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 py-8">
      <header className="flex flex-col gap-1">
        <p className="font-mono text-sm text-primary">$ git checkout -b room/{room.code}</p>
        <h1 className="font-mono text-3xl font-bold">#{room.code}</h1>
        <p className="text-sm text-muted-foreground">방 코드나 링크를 동료에게 보내세요. 3–4명이 모이면 시작할 수 있고, 빈자리는 컴퓨터로 채울 수 있습니다.</p>
      </header>

      <Button variant="secondary" onClick={share}>
        링크 공유하기
      </Button>

      <Card>
        <CardHeader>
          <CardTitle>참여자 {count}/4</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-2">
            {view.players.map((p, i) => (
              <li key={p.user_id} className="flex items-center gap-2">
                <span className="size-3 rounded-sm" style={{ background: playerColor(i) }} aria-hidden />
                <span className="flex-1">
                  {p.nickname}
                  {p.user_id === view.me && <span className="text-muted-foreground"> (나)</span>}
                </span>
                {p.user_id === room.host_id && <Badge variant="outline">방장</Badge>}
                {p.is_bot && <Badge variant="secondary">컴퓨터</Badge>}
                {p.is_bot && isHost && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    aria-label={`${p.nickname} 빼기`}
                    onClick={() => run("bots", undefined, { remove: p.user_id })}
                  >
                    빼기
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {isHost && count < 4 && (
        <Button variant="outline" disabled={busy} onClick={() => run("bots")}>
          🤖 컴퓨터로 빈자리 채우기
        </Button>
      )}
      {isHost ? (
        <Button size="lg" disabled={busy || count < 3} onClick={() => run("start")}>
          {count < 3 ? `${3 - count}명 더 모이면 시작할 수 있어요` : "게임 시작"}
        </Button>
      ) : (
        <p className="text-center text-sm text-muted-foreground">방장이 게임을 시작하기를 기다리는 중…</p>
      )}
      <Button variant="ghost" disabled={busy} onClick={() => run("leave", () => router.push("/"))}>
        방 나가기
      </Button>
    </main>
  );
}
