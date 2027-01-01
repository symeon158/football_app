"use client";

import { Check, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Avatar } from "@/components/game/avatar";
import { Button } from "@/components/ui/button";
import { toUserMessage } from "@/lib/errors";
import { createClient } from "@/lib/supabase/client";

type Row = { user_id: string; username: string; display_name: string | null; avatar_key: string };

/** One tap per friend: they get a note on whatever page of the game they are. `already`: user ids of those who are in. */
export function InviteFriends({ to, already }: { to: { league: string } | { crew: string }; already: readonly string[] }) {
  const [friends, setFriends] = useState<Row[] | null>(null), [said, setSaid] = useState<Record<string, string | true>>({});
  useEffect(() => {
    let gone = false;
    void createClient().rpc("get_friends").then(({ data }) => void (!gone && data && setFriends(data)));
    return () => void (gone = true);
  }, []);
  if (!friends) return null;
  const free = friends.filter((f) => !already.includes(f.user_id));
  if (free.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <UserPlus className="size-4 shrink-0" />
        <span>{friends.length ? "All your friends are here already." : <>Add your <Link href="/friends" className="font-medium text-primary hover:underline">friends</Link> once, and you can invite them here with one tap.</>}</span>
      </p>
    );
  }
  const invite = async (f: Row) => {
    setSaid((s) => ({ ...s, [f.user_id]: "" }));
    const { error } = await createClient().rpc("invite_friend", { p_user: f.user_id, ...("league" in to ? { p_league: to.league } : { p_crew: to.crew }) });
    setSaid((s) => ({ ...s, [f.user_id]: error ? toUserMessage(error) : true }));
  };
  return (
    <ul aria-label="Invite a friend" className="max-h-60 divide-y overflow-y-auto rounded-xl border px-3">
      {free.map((f) => {
        const state = said[f.user_id];
        return (
          <li key={f.user_id} className="flex items-center gap-2.5 py-2 text-sm">
            <Avatar avatarKey={f.avatar_key} name={f.display_name ?? f.username} className="size-8" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{f.username}</span>
              {typeof state === "string" && state && <span role="alert" className="block text-xs text-destructive">{state}</span>}
            </span>
            <Button type="button" size="sm" variant={state === true ? "ghost" : "outline"} disabled={state === true || state === ""} aria-label={state === true ? `${f.username} is invited` : `Invite ${f.username}`} onClick={() => void invite(f)}>
              {state === true ? <><Check className="size-3.5" /> Invited</> : "Invite"}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
