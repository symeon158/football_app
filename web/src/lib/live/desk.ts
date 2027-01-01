import { createClient } from "@/lib/supabase/client";

import type { OpenDesk } from "./link";

/** A channel that is being left still has its name: whoever comes back into the same room waits for that. */
let leaving: Promise<unknown> = Promise.resolve();
/** A slow server or a bad moment: the channel keeps trying by itself. After so long (milliseconds) the user should know. */
const PATIENCE = 45_000;

/** The desk of a live room: a private channel that only its two players may enter (policies on realtime.messages); or of a crew, for its members. */
export const roomDesk = (room: string): OpenDesk => desk(`live:${room}`);
export const crewDesk = (crew: string): OpenDesk => desk(`crew:${crew}`);

const desk = (topic: string): OpenDesk => async (onMessage) => {
  const supabase = createClient();
  await leaving;
  await supabase.realtime.setAuth(); // a private channel asks who is there
  return new Promise((resolve, reject) => {
    const channel = supabase.channel(topic, { config: { private: true, broadcast: { self: false } } });
    const close = () => void (leaving = supabase.removeChannel(channel).catch(() => {}));
    const enough = setTimeout(() => {
      close();
      reject(new Error("The live channel did not open."));
    }, PATIENCE);
    channel
      .on("broadcast", { event: "*" }, ({ event, payload }) => onMessage(event, (payload as { data?: unknown } | undefined)?.data))
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        clearTimeout(enough);
        resolve({
          // (Not while the connection is gone or being left: everything that matters is said again.)
          send: (event, data) => {
            if (channel.state !== "joined" || !supabase.realtime.isConnected()) return false;
            void channel.send({ type: "broadcast", event, payload: { data } });
            return true;
          },
          close,
        });
      });
  });
};

/**
 * Listens to what the database says about a league's chat. `onNews` is also called whenever the line
 * is up (again): something may have been missed. Returns how to stop.
 */
export function listenToLeague(league: string, onNews: () => void, onLine: (up: boolean) => void): () => void {
  const supabase = createClient();
  let stopped = false, channel: ReturnType<typeof supabase.channel> | null = null;
  void (async () => {
    await leaving;
    await supabase.realtime.setAuth();
    if (stopped) return;
    channel = supabase.channel(`league:${league}`, { config: { private: true } });
    channel.on("broadcast", { event: "*" }, onNews).subscribe((status) => {
      if (stopped) return;
      onLine(status === "SUBSCRIBED");
      if (status === "SUBSCRIBED") onNews();
    });
  })().catch(() => {}); // (no line: the page looks from time to time)
  return () => {
    stopped = true;
    if (channel) leaving = supabase.removeChannel(channel).catch(() => {});
  };
}
