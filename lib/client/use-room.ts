"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ResourceCount } from "@/lib/game/types";
import type { PublicState } from "@/lib/game/view";
import { clockOffset, OFFSET_TOLERANCE_MS } from "./clock";
import { api, ensureSession, supabase } from "./session";

export type RoomInfo = {
  id: string;
  code: string;
  host_id: string;
  status: "lobby" | "playing" | "finished";
  version: number;
  state: PublicState | null;
};
export type RoomPlayer = { user_id: string; nickname: string; joined_at: string; is_bot: boolean };

export type RoomView = {
  loading: boolean;
  me: string | null;
  /** null when the room does not exist or this browser is not a member (RLS hides it). */
  room: RoomInfo | null;
  players: RoomPlayer[];
  hand: ResourceCount | null;
  /** Server clock minus device clock (ms), measured on each heartbeat. */
  clockOffset: number;
  reload: () => Promise<void>;
};

const TICK_MS = 5000;
/** During a computer player's turn, tick faster: its moves happen on the server when a tick arrives. */
const BOT_TURN_TICK_MS = 2000;

export function useRoom(code: string): RoomView {
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<Omit<RoomView, "reload" | "clockOffset">>({
    loading: true,
    me: null,
    room: null,
    players: [],
    hand: null,
  });
  const live = useRef(false);

  const reload = useCallback(async () => {
    const me = await ensureSession();
    const sb = supabase();
    const { data: room } = await sb
      .from("rooms")
      .select("id, code, host_id, status, version, state")
      .eq("code", code)
      .maybeSingle<RoomInfo>();
    if (!room) {
      setView({ loading: false, me, room: null, players: [], hand: null });
      return;
    }
    const [{ data: players }, { data: hands }] = await Promise.all([
      sb.from("room_players").select("user_id, nickname, joined_at, is_bot").eq("room_id", room.id).order("joined_at"),
      sb.from("room_hands").select("resources").eq("room_id", room.id).eq("user_id", me),
    ]);
    setView((prev) => {
      // Ignore stale reads that arrive after a newer version.
      if (prev.room && prev.room.id === room.id && prev.room.version > room.version) return prev;
      return {
        loading: false,
        me,
        room,
        players: (players ?? []) as RoomPlayer[],
        hand: (hands?.[0]?.resources as ResourceCount) ?? null,
      };
    });
  }, [code]);

  useEffect(() => {
    // Initial load; setState happens after the awaited fetch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  const roomId = view.room?.id;
  const isMember = !!roomId;
  const state = view.room?.state;
  const tickMs = state && state.players[state.current]?.bot ? BOT_TURN_TICK_MS : TICK_MS;

  // Realtime: any change to this room, its players or my hand triggers a reload.
  useEffect(() => {
    if (!roomId) return;
    const sb = supabase();
    const onChange = () => void reload();
    const channel = sb
      .channel(`room:${roomId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `id=eq.${roomId}` }, onChange)
      .on("postgres_changes", { event: "*", schema: "public", table: "room_players", filter: `room_id=eq.${roomId}` }, onChange)
      .on("postgres_changes", { event: "*", schema: "public", table: "room_hands", filter: `room_id=eq.${roomId}` }, onChange)
      .subscribe((status) => {
        live.current = status === "SUBSCRIBED";
      });
    return () => {
      live.current = false;
      void sb.removeChannel(channel);
    };
  }, [roomId, reload]);

  // Heartbeat: keeps my seat "connected" and lets the server apply timeouts.
  useEffect(() => {
    if (!isMember) return;
    const tick = async () => {
      try {
        const sentAt = Date.now();
        const { serverNow } = await api<{ serverNow: number }>(`/api/rooms/${code}/tick`);
        const measured = clockOffset(sentAt, Date.now(), serverNow);
        setOffset((prev) => (Math.abs(measured - prev) > OFFSET_TOLERANCE_MS ? measured : prev));
      } catch {
        // transient; next tick retries
      }
      if (!live.current) await reload();
    };
    void tick();
    const id = setInterval(tick, tickMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void tick();
        void reload();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isMember, code, reload, tickMs]);

  return { ...view, clockOffset: offset, reload };
}
