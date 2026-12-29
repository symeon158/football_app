import { createClient } from "@/lib/supabase/client";

import type { OpenDesk } from "./link";

/**
 * The desk of the test room: an open Supabase channel, known only to those who have its name.
 * (For real matches it has to become a private one that only the two players may enter.)
 */
export const testDesk = (room: string): OpenDesk => (onMessage) =>
  new Promise((resolve, reject) => {
    const supabase = createClient(), channel = supabase.channel(`live-test:${room}`, { config: { broadcast: { self: false } } });
    channel
      .on("broadcast", { event: "*" }, ({ event, payload }) => onMessage(event, (payload as { data?: unknown } | undefined)?.data))
      .subscribe((status, error) => {
        if (status === "SUBSCRIBED") resolve({
          send: (event, data) => void channel.send({ type: "broadcast", event, payload: { data } }),
          close: () => void supabase.removeChannel(channel),
        });
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") reject(error ?? new Error(status));
      });
  });
