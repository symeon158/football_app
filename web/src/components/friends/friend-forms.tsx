"use client";

import { Check, Copy, RefreshCw, Share2, UserCheck, UserPlus, X } from "lucide-react";
import { useState, useSyncExternalStore, useTransition } from "react";

import { acceptLink, addFriend, answerFriend, askFriend, removeFriend, renewCode, type FriendResult } from "@/app/(game)/friends/actions";
import { Button } from "@/components/ui/button";
import { lookForNews } from "@/lib/news";
import { useHydrated } from "@/lib/use-hydrated";
import { spacedCode } from "@/lib/validation/friends";

const never = () => () => {};

const Answer = ({ r }: { r: FriendResult | null }) =>
  r?.message ? <p role={r.ok ? "status" : "alert"} className={r.ok ? "rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm" : "rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"}>{r.message}</p> : null;

/** One field for everything a friend may have told: the code, the link, the manager name. */
export function AddFriendForm() {
  const [text, setText] = useState(""), [r, setR] = useState<FriendResult | null>(null), [pending, start] = useTransition(), hydrated = useHydrated();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const answer = await addFriend(text);
          setR(answer);
          if (answer.ok) setText("");
        });
      }}
      className="space-y-3"
    >
      <div className="flex gap-2">
        <input type="text" aria-label="Friend's code or manager name" value={text} onChange={(e) => setText(e.target.value)} placeholder="Code or manager name" maxLength={300} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go"
          className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-base outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring" />
        <Button type="submit" size="lg" className="h-11 gap-1.5 px-5" disabled={pending || !hydrated || !text.trim()}><UserPlus className="size-4" /> {pending ? "One moment…" : "Add"}</Button>
      </div>
      <Answer r={r} />
    </form>
  );
}

/** My code, and the ways to send it. The phone's own share menu knows all the messengers. */
export function MyCode({ code }: { code: string }) {
  const link = useSyncExternalStore(never, () => `${window.location.origin}/friends/${code}`, () => "");
  const canShare = useSyncExternalStore(never, () => typeof navigator.share === "function", () => false);
  const [copied, setCopied] = useState<string | null>(null), [pending, start] = useTransition(), [r, setR] = useState<FriendResult | null>(null);
  return (
    <div className="space-y-3">
      <p aria-label="Your code" className="select-all rounded-lg border border-gold/40 bg-gold/10 py-2 text-center font-mono text-2xl font-black tracking-[0.15em] text-gold sm:text-3xl">{spacedCode(code)}</p>
      <div className="flex flex-wrap gap-2">
        {canShare && <Button className="gap-1.5" onClick={() => void navigator.share({ title: "Football Legends", text: "Add me as a friend in Football Legends!", url: link }).catch(() => {})}><Share2 className="size-4" /> Send link</Button>}
        <Button variant={canShare ? "outline" : "default"} className="gap-1.5" disabled={!link} onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(link), () => {})}>
          {copied === link ? <Check className="size-4" /> : <Copy className="size-4" />} {copied === link ? "Copied" : "Copy link"}
        </Button>
        <Button variant="ghost" className="gap-1.5 text-muted-foreground" disabled={pending || !link} onClick={() => window.confirm("Make a new code? The old one, and links with it, stop working. Your friends stay.") && start(async () => setR(await renewCode()))}>
          <RefreshCw className="size-4" /> New code
        </Button>
      </div>
      <Answer r={r} />
    </div>
  );
}

/** Somebody has asked me. */
export function AnswerRequest({ userId, username }: { userId: string; username: string }) {
  const [pending, start] = useTransition(), [r, setR] = useState<FriendResult | null>(null), hydrated = useHydrated();
  const answer = (yes: boolean) => start(async () => {
    setR(await answerFriend(userId, yes));
    void lookForNews();
  });
  return (
    <span className="flex shrink-0 items-center gap-1">
      {r && !r.ok && <span role="alert" className="text-xs text-destructive">{r.message}</span>}
      <Button size="sm" className="gap-1" disabled={pending || !hydrated} aria-label={`Accept ${username}`} onClick={() => answer(true)}><Check className="size-3.5" /> Accept</Button>
      <Button size="sm" variant="ghost" disabled={pending || !hydrated} aria-label={`Refuse ${username}`} onClick={() => answer(false)}><X className="size-3.5" /></Button>
    </span>
  );
}

/** Ends the friendship, or takes my request back. */
export function RemoveFriend({ userId, username, request }: { userId: string; username: string; request?: boolean }) {
  const [pending, start] = useTransition(), hydrated = useHydrated();
  return (
    <Button size="sm" variant="ghost" className="text-muted-foreground" disabled={pending || !hydrated} aria-label={request ? `Take back your request to ${username}` : `Remove ${username} from your friends`}
      onClick={() => (request || window.confirm(`Remove ${username} from your friends? They are not told, but they can't add you again with your code.`)) && start(async () => void (await removeFriend(userId)))}>
      {request ? "Take back" : <X className="size-3.5" />}
    </Button>
  );
}

/** Wherever a manager is shown: what the two are to each other, and the way to become friends. */
export function FriendButton({ username, state, small }: { username: string; state: "friends" | "asked" | "asks" | "none"; small?: boolean }) {
  const [pending, start] = useTransition(), [r, setR] = useState<FriendResult | null>(null), hydrated = useHydrated(), size = small ? "sm" : "default";
  if (state === "friends") return small ? null : <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-sm font-medium text-primary"><UserCheck className="size-4" /> Friends</span>;
  if (state === "asked") return <span className={small ? "text-xs text-muted-foreground" : "text-sm text-muted-foreground"}>Friend request sent</span>;
  return (
    <>
      <Button size={size} variant={small ? "ghost" : "outline"} className="gap-1.5" disabled={pending || !hydrated} aria-label={state === "asks" ? `Accept ${username} as a friend` : `Add ${username} as a friend`} onClick={() => start(async () => { setR(await askFriend(username)); void lookForNews(); })}>
        <UserPlus className={small ? "size-3.5" : "size-4"} /> {state === "asks" ? "Accept" : small ? "Add" : "Add friend"}
      </Button>
      {r && !r.ok && <span role="alert" className="text-xs text-destructive">{r.message}</span>}
    </>
  );
}

/** On the page behind a friend's link. */
export function AcceptLink({ code }: { code: string }) {
  const [pending, start] = useTransition(), [r, setR] = useState<FriendResult | null>(null), hydrated = useHydrated();
  return (
    <div className="space-y-3">
      <Answer r={r} />
      <Button size="lg" className="w-full gap-2" disabled={pending || !hydrated} onClick={() => start(async () => setR(await acceptLink(code)))}><UserPlus className="size-5" /> {pending ? "One moment…" : "Add as a friend"}</Button>
    </div>
  );
}
