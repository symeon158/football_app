"use client";

import { useEffect, useSyncExternalStore } from "react";

import { secondsLeft, warning, type PlayTime } from "@/lib/game/play-time";
import { createClient } from "@/lib/supabase/client";

/**
 * How long the user plays today, for the whole page: one clock, which counts while the game is in
 * sight and tells the database every half minute. The screens that stop the game read it here, and
 * so do the matches, which ask before a new one begins (`mayBegin`).
 */
export type Standing = {
  time: PlayTime | null;
  /** Minutes, rounded up; null is no limit. */
  left: number | null;
  /** What covers the page: today's question, or the end of the day. */
  cover: "ask" | "enough" | null;
  notice: { id: number; text: string } | null;
};

const TELL = 30, NOTICE = 8000;
/** The settings are always open: there a parent can change things. */
const OPEN = /^\/settings(\/|$)/;
const NOTHING: Standing = { time: null, left: null, cover: null, notice: null };

let time: PlayTime | null = null, standing = NOTHING, before: number | null = null;
/** Seconds counted here that the database doesn't know yet; when they were told last. */
let here = 0, told = 0, telling = false;
/** The page of a match that has begun. It is played to its end, and its result stays in view until the user goes on. */
let match: string | null = null;
let notices = 0;
const listeners = new Set<() => void>();

function look() {
  const path = location.pathname, left = secondsLeft(time, here);
  if (match !== path) match = null;
  const cover = !time || match || OPEN.test(path) ? null : !time.chosen ? "ask" : left !== null && left <= 0 ? "enough" : null;
  const text = warning(before, left, match !== null);
  before = left;
  const next: Standing = { time, cover, left: left === null ? null : Math.max(0, Math.ceil(left / 60)), notice: text ? { id: ++notices, text } : cover ? null : standing.notice };
  if (next.time === standing.time && next.cover === standing.cover && next.left === standing.left && next.notice === standing.notice) return;
  standing = next;
  listeners.forEach((l) => l());
}

/** The database has answered: how things stand now. */
function set(next: PlayTime) {
  if (!next.chosen) here = 0; // (a new day)
  if (JSON.stringify(next) !== JSON.stringify(time)) time = next;
  look();
}

/** Tells what has been counted, and hears how things stand (on other devices, too). Without a connection it is told later. */
async function tell() {
  if (telling) return;
  telling = true;
  told = performance.now();
  const seconds = Math.floor(here);
  try {
    const { data } = await createClient().rpc("play_time", { p_seconds: seconds });
    if (!data || !running) return;
    here = Math.max(0, here - seconds);
    set(data as unknown as PlayTime);
  } catch {
    /* no connection */
  } finally {
    telling = false;
  }
}

let running = false;
/** Counts as long as the pages of the game are open. Returns how to stop it. */
function run() {
  running = true;
  let last = performance.now();
  void tell();
  const tick = () => {
    const now = performance.now(), passed = (now - last) / 1000;
    last = now;
    if (document.hidden) return;
    // (A computer that has slept has not played.)
    if (time?.chosen && standing.cover === null) here += Math.min(passed, 5);
    look();
    if (now - told > TELL * 1000) void tell();
  };
  const turn = () => {
    last = performance.now();
    void tell();
  };
  const timer = setInterval(tick, 1000);
  document.addEventListener("visibilitychange", turn);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", turn);
    // (Signed out: the next one to sign in has a time of their own.)
    running = false;
    time = before = match = null;
    here = 0;
    look();
  };
}

/** In the layout of the game, once. */
export function useClock(path: string) {
  useEffect(run, []);
  useEffect(look, [path]);
  const { notice } = useStanding();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => {
      standing = { ...standing, notice: null };
      listeners.forEach((l) => l());
    }, NOTICE);
    return () => clearTimeout(timer);
  }, [notice]);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useStanding = () => useSyncExternalStore(subscribe, () => standing, () => NOTHING);

/** Called by every match: `on` while it is being played. */
export function useMatch(on: boolean) {
  useEffect(() => {
    if (!on) return;
    match = location.pathname;
    look();
  }, [on]);
}

/** Asked before a match begins (the server asks the database itself). If not, the page is covered and says why. */
export function mayBegin() {
  const left = secondsLeft(time, here);
  if (!time || (time.chosen && (left === null || left > 0))) return true;
  match = null;
  look();
  return false;
}

// ------------------------------------------------------------- what the user does
/** `error`: a code from the database, for `toUserMessage`. */
export type Done = { error: string | null; rescue?: string };
type Call = PromiseLike<{ data: unknown; error: { message: string } | null }>;
async function done(call: Call): Promise<Done> {
  const { data, error } = await call;
  if (error) {
    void tell(); // (perhaps another window was faster)
    return { error: error.message };
  }
  const { error: refused = null, rescue, ...next } = data as PlayTime & { error?: string; rescue?: string };
  set(next);
  return { error: refused, rescue };
}
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const ask = () => createClient();

export const chooseTime = (minutes: number | null) => done(ask().rpc("choose_play_time", { ...(minutes !== null && { p_minutes: minutes }), p_zone: zone() }));
export const extendTime = () => done(ask().rpc("extend_play_time"));
export const allowTime = (code: string, minutes: number) => done(ask().rpc("allow_play_time", { p_code: code, p_minutes: minutes }));
export const saveCode = (minutes: number, { code, old }: { code?: string; old?: string }) => done(ask().rpc("save_parent_code", { p_minutes: minutes, p_new: code, p_old: old, p_zone: zone() }));
export const removeCode = (code: string) => done(ask().rpc("remove_parent_code", { p_code: code }));
