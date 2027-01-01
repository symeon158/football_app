"use client";

import { ArrowDown, Loader2, Send, Trash2 } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { toUserMessage } from "@/lib/errors";
import { CHAT_LENGTH, CHAT_PAGE, layOut, withEarlier, withLatest, type ChatMessage } from "@/lib/game/league-chat";
import { listenToLeague } from "@/lib/live/desk";
import { lookForNews } from "@/lib/news";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const COLUMNS = "id, user_id, body, created_at, profiles(username)";
const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const date = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" });
/** How often the page looks by itself (milliseconds): without the line to the server, and with it. */
const ALONE = 10_000, LISTENING = 60_000;
/** So near to the end (pixels) counts as reading along. */
const NEAR = 80;

async function fetchMessages(league: string, before?: number): Promise<ChatMessage[] | null> {
  let query = createClient().from("league_messages").select(COLUMNS).eq("league_id", league);
  if (before !== undefined) query = query.lt("id", before);
  const { data } = await query.order("id", { ascending: false }).limit(CHAT_PAGE);
  return data && data.map((m) => ({ id: m.id, userId: m.user_id, name: m.profiles?.username ?? "A manager", text: m.body, at: m.created_at })).reverse();
}

/** The members talk to each other, match or no match. Messages are kept: whoever comes later can read them. */
export function LeagueChat({ league, me, owner }: { league: string; me: string; /** May delete everything. */ owner: boolean }) {
  const [list, setList] = useState<ChatMessage[] | null>(null);
  const [first, setFirst] = useState(false); // the page has the very first message
  /** What the user had read when the page was opened: the line "New" is below it. */
  const [readBefore, setReadBefore] = useState<number | null>(null);
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
  const [below, setBelow] = useState(false); // there is something new further down
  const all = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), look = useRef<() => void>(() => {});
  /** Where the reader was before the list changed. */
  const place = useRef({ end: true, fromEnd: 0, keep: false }), read = useRef(0), inSight = useRef(false);

  useEffect(() => {
    let gone = false, up = false, last = 0, turn = 0;
    const load = async () => {
      if (document.hidden) return;
      last = Date.now();
      const mine = ++turn, latest = await fetchMessages(league);
      if (gone || mine !== turn || !latest) return;
      setList((had) => withLatest(had ?? [], latest));
      if (latest.length < CHAT_PAGE) setFirst(true);
    };
    look.current = () => void load();
    void createClient().from("league_reads").select("read_id").eq("league_id", league).maybeSingle().then(({ data }) => {
      if (gone) return;
      read.current = Math.max(read.current, data?.read_id ?? 0);
      setReadBefore((had) => had ?? data?.read_id ?? 0);
      void load();
    });
    const stop = listenToLeague(league, () => void load(), (is) => void (up = is));
    const timer = setInterval(() => Date.now() - last > (up ? LISTENING : ALONE) - 500 && void load(), 5_000), back = () => void load();
    document.addEventListener("visibilitychange", back);
    return () => {
      gone = true;
      stop();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [league]);

  const newest = list?.at(-1)?.id ?? 0;
  // Read is what was in sight: the chat on the screen, the page in front, the reader at the end.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const mark = () => {
      if (!inSight.current || document.hidden || newest <= read.current || !place.current.end) return;
      read.current = newest;
      void createClient().rpc("read_league_chat", { p_league: league, p_id: newest }).then(() => lookForNews());
    };
    const watch = new IntersectionObserver((entries) => {
      inSight.current = entries.at(-1)!.isIntersecting; // (several at once: the last one is how it is now)
      mark();
    }, { threshold: 0.4 });
    watch.observe(el);
    el.addEventListener("scroll", mark, { passive: true });
    document.addEventListener("visibilitychange", mark);
    return () => {
      watch.disconnect();
      el.removeEventListener("scroll", mark);
      document.removeEventListener("visibilitychange", mark);
    };
  }, [league, newest]);

  // At the end one stays at the end; anywhere else nothing moves under the reader's eyes.
  useLayoutEffect(() => {
    const el = box.current, p = place.current;
    if (!el) return;
    if (p.keep) el.scrollTop = el.scrollHeight - p.fromEnd;
    else if (p.end) el.scrollTop = el.scrollHeight;
    p.keep = false;
  }, [list]);
  // From a link to the new messages. (The browser looked for "#chat" before the page had it.)
  const loaded = list !== null;
  useEffect(() => {
    if (loaded && window.location.hash === "#chat") all.current?.scrollIntoView({ block: "center" });
  }, [loaded]);
  const scrolled = () => {
    const el = box.current!, p = place.current;
    p.fromEnd = el.scrollHeight - el.scrollTop;
    p.end = p.fromEnd - el.clientHeight < NEAR;
    setBelow(!p.end);
  };

  const earlier = async () => {
    if (!list?.length) return;
    const more = await fetchMessages(league, list[0].id);
    if (!more) return;
    place.current = { ...place.current, keep: true, fromEnd: box.current!.scrollHeight - box.current!.scrollTop };
    setList((had) => withEarlier(had ?? [], more));
    if (more.length < CHAT_PAGE) setFirst(true);
  };
  const send = async () => {
    const what = text.trim();
    if (!what || busy) return;
    setBusy(true);
    const { data: id, error } = await createClient().rpc("send_league_message", { p_league: league, p_text: what });
    setBusy(false);
    setProblem(error ? toUserMessage(error) : null);
    if (error) return;
    setText("");
    read.current = Math.max(read.current, id);
    place.current.end = true;
    look.current();
  };
  const remove = async (m: ChatMessage) => {
    if (!window.confirm(m.userId === me ? "Delete your message?" : `Delete this message of ${m.name}?`)) return;
    const { error } = await createClient().rpc("delete_league_message", { p_id: m.id });
    setProblem(error ? toUserMessage(error) : null);
    setList((had) => had?.filter((x) => x.id !== m.id) ?? null);
    look.current();
  };

  const lay = layOut(list ?? []), fresh = readBefore === null ? -1 : (list ?? []).findIndex((m) => m.id > readBefore && m.userId !== me);
  return (
    <div ref={all} id="chat" className="scroll-mt-32 space-y-3">
      <div className="relative">
        <div ref={box} onScroll={scrolled} role="log" aria-label="Messages" tabIndex={0} className="h-80 overflow-y-auto overscroll-contain rounded-xl border bg-background/40 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {!list ? (
            <p className="flex h-full items-center justify-center gap-2 text-muted-foreground"><Loader2 className="size-4 motion-safe:animate-spin" /> Loading messages…</p>
          ) : list.length === 0 ? (
            <p className="flex h-full items-center justify-center px-6 text-center text-muted-foreground">Nobody has written yet. Say hello, or ask who is up for a match!</p>
          ) : (
            <>
              {!first && <div className="pb-1 text-center"><Button type="button" size="sm" variant="ghost" onClick={() => void earlier()}>Earlier messages</Button></div>}
              <ol>
                {list.map((m, i) => {
                  const mine = m.userId === me;
                  return (
                    <Fragment key={m.id}>
                      {lay[i].day && <li className="py-2 text-center text-[11px] font-medium text-muted-foreground">{date.format(new Date(m.at))}</li>}
                      {i === fresh && i > 0 && <li className="my-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-gold before:h-px before:flex-1 before:bg-gold/40 after:h-px after:flex-1 after:bg-gold/40">New</li>}
                      <li className={cn("group flex flex-col", mine ? "items-end" : "items-start", lay[i].name ? "mt-2" : "mt-0.5")}>
                        {lay[i].name && !mine && <span className="px-1 text-xs font-semibold text-primary">{m.name}</span>}
                        <span className={cn("flex max-w-[85%] items-center gap-1", mine && "flex-row-reverse")}>
                          <span className={cn("min-w-0 whitespace-pre-wrap break-words rounded-2xl px-3 py-1.5", mine ? "rounded-br-md bg-primary/20" : "rounded-bl-md bg-muted/70")}>
                            {mine && <span className="sr-only">You: </span>}
                            {m.text} <time dateTime={m.at} className="ml-1 whitespace-nowrap text-[10px] text-muted-foreground">{time.format(new Date(m.at))}</time>
                          </span>
                          {(mine || owner) && (
                            <button type="button" onClick={() => void remove(m)} aria-label={`Delete the message "${m.text.slice(0, 40)}"`} className="shrink-0 rounded-full p-1.5 text-muted-foreground opacity-50 hover:bg-muted hover:text-destructive focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100">
                              <Trash2 className="size-3.5" />
                            </button>
                          )}
                        </span>
                      </li>
                    </Fragment>
                  );
                })}
              </ol>
            </>
          )}
        </div>
        {below && (
          <Button type="button" size="sm" variant="secondary" className="absolute bottom-3 left-1/2 -translate-x-1/2 gap-1.5 rounded-full shadow-lg" onClick={() => box.current?.scrollTo({ top: box.current.scrollHeight, behavior: "smooth" })}>
            <ArrowDown className="size-3.5" /> Latest
          </Button>
        )}
      </div>
      {problem && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{problem}</p>}
      <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="flex gap-2">
        <input type="text" aria-label="Message to the league" value={text} onChange={(e) => setText(e.target.value)} maxLength={CHAT_LENGTH} placeholder="Write to everybody…" autoComplete="off" enterKeyHint="send"
          className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-base outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring sm:text-sm" />
        <Button type="submit" className="h-10 gap-1.5" disabled={busy || !list || !text.trim()}><Send className="size-4" /> Send</Button>
      </form>
    </div>
  );
}
