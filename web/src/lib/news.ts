"use client";

import { useSyncExternalStore } from "react";

import { createClient } from "@/lib/supabase/client";

/**
 * What waits for the user on any page: friend requests, new messages in the leagues, invitations to
 * play. One look for the whole page; the menu, the top bar and the invitations all read it here.
 */
export type Invitation = { kind: "live" | "crew" | "league"; /** The room or the league. */ target: string; /** To say no; null for a live match, which goes by itself. */ id: string | null; host: string; minutes: number | null; format: string | null; league: string | null };
export type News = { requests: number; messages: number; invitations: Invitation[] };

const NOTHING: News = { requests: 0, messages: 0, invitations: [] };
let news = NOTHING, asked = 0;
const listeners = new Set<() => void>();
/** Live invitations the user doesn't want to see any more (until the page is loaded again). */
const unwanted = new Set<string>();

function set(next: News) {
  if (JSON.stringify(next) === JSON.stringify(news)) return;
  news = next;
  listeners.forEach((l) => l());
}

export async function lookForNews() {
  const mine = ++asked;
  const { data } = await createClient().rpc("my_news");
  if (mine !== asked || !data) return; // a later look has overtaken this one, or there was no connection
  const { requests, messages, invitations } = data as unknown as News;
  set({ requests, messages, invitations: invitations.filter((i) => !unwanted.has(i.target)).map(({ kind, target, id, host, minutes, format, league }) => ({ kind, target, id, host, minutes, format, league })) });
}

/** "Not now." */
export async function turnDown(i: Invitation) {
  asked++; // (what is on its way still has it)
  if (!i.id) unwanted.add(i.target);
  set({ ...news, invitations: news.invitations.filter((x) => x !== i) });
  if (i.id) await createClient().rpc("dismiss_invitation", { p_id: i.id });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useNews = () => useSyncExternalStore(subscribe, () => news, () => NOTHING);
