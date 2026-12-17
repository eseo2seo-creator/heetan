"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, savedNickname, saveNickname } from "@/lib/client/session";

export default function Home() {
  const router = useRouter();
  const [nickname, setNickname] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // localStorage is only available after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNickname(savedNickname());
  }, []);

  async function createRoom() {
    const name = nickname.trim();
    if (!name) return toast.error("닉네임을 입력해 주세요.");
    setBusy(true);
    try {
      saveNickname(name);
      const { code } = await api<{ code: string }>("/api/rooms", { nickname: name });
      router.push(`/r/${code}`);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  }

  function enterRoom() {
    const c = code.trim().toLowerCase().replace(/^#/, "");
    if (!/^[0-9a-f]{6}$/.test(c)) return toast.error("방 코드는 6자리입니다. 예: a3f9c1");
    if (nickname.trim()) saveNickname(nickname.trim());
    router.push(`/r/${c}`);
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-10">
      <header className="flex flex-col gap-2">
        <p className="font-mono text-sm text-primary">$ git init dugongdu</p>
        <h1 className="font-mono text-4xl font-bold tracking-tight">DUGONGDU</h1>
        <p className="text-muted-foreground">팀 동료 3–4명이 모여 자원을 모으고 교역하며 v1.0을 먼저 릴리즈하는 게임</p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>닉네임</CardTitle>
          <CardDescription>로그인 없이 닉네임만으로 참여합니다.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Label htmlFor="nickname" className="sr-only">
            닉네임
          </Label>
          <Input
            id="nickname"
            value={nickname}
            maxLength={12}
            placeholder="예: 김개발"
            onChange={(e) => setNickname(e.target.value)}
          />
        </CardContent>
      </Card>

      <Button size="lg" onClick={createRoom} disabled={busy}>
        {busy ? "방 만드는 중…" : "새 방 만들기"}
      </Button>

      <Card>
        <CardHeader>
          <CardTitle>방 코드로 들어가기</CardTitle>
          <CardDescription>동료에게 받은 6자리 코드를 입력하세요.</CardDescription>
        </CardHeader>
        <CardContent className="flex gap-2">
          <Label htmlFor="code" className="sr-only">
            방 코드
          </Label>
          <Input
            id="code"
            value={code}
            maxLength={7}
            placeholder="#a3f9c1"
            className="font-mono"
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && enterRoom()}
          />
          <Button variant="secondary" onClick={enterRoom}>
            입장
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
