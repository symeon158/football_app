"use client";

import { useEffect, useRef, useState } from "react";

import type { Level } from "@/lib/match3d/device";
import type { Stage } from "@/lib/match3d/stage";

import { Show, type ShowOptions } from "./show";
import { loadSquad } from "./squad";

let query: MediaQueryList | null = null;
/** The viewer prefers less motion: no travelling cameras. */
export const prefersCalm = () => (query ??= window.matchMedia("(prefers-reduced-motion: reduce)")).matches;

export type ShowStatus = { at: "loading" | "live" | "lost" | "offline" | "stopped"; part: number };

/**
 * Puts a match on a canvas and keeps it there: loads the players, builds the stadium, asks for a
 * picture on every frame, and rebuilds a lighter view when the graphics were lost or something went
 * wrong. If that keeps happening the viewer is asked (never a silent switch to 2D). The match
 * itself lives outside, so a rebuilt view carries on where it was.
 *
 * `onFrame`: `delta` real seconds after the last one; `view` is null while there is no picture yet.
 */
export function useShow(stage: Stage, look: Omit<ShowOptions, "atMost">, onFrame: (delta: number, view: Show | null) => void, onStopped?: () => void) {
  const latest = useRef({ look, onFrame, onStopped });
  useEffect(() => {
    latest.current = { look, onFrame, onStopped };
  });
  const box = useRef<HTMLDivElement>(null);
  const show = useRef<Show | null>(null);
  const [status, setStatus] = useState<ShowStatus>({ at: "loading", part: 0 });
  /** Every rebuild (lost graphics, an error, "try again") counts up; after trouble the new view is lighter. */
  const [build, setBuild] = useState<{ n: number; atMost: Level }>({ n: 0, atMost: 3 });
  const troubles = useRef(0);

  useEffect(() => {
    const host = box.current;
    if (!host) return;
    let wanted = true, raf = 0, last = performance.now();
    let again: ReturnType<typeof setTimeout> | undefined;
    // A new canvas every time: one whose graphics were lost cannot be used again.
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 block h-full w-full";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "3D match view");
    host.prepend(canvas);

    /** Something went wrong: rebuild a lighter view; if it keeps happening, the viewer chooses. */
    const trouble = (after: number) => {
      if (!wanted) return;
      wanted = false;
      cancelAnimationFrame(raf);
      canvas.remove(); // without its graphics it would turn white and hide the message
      if (++troubles.current >= 3) {
        troubles.current = 0;
        latest.current.onStopped?.();
        setStatus({ at: "stopped", part: 0 });
        return;
      }
      setStatus({ at: "lost", part: 0 });
      again = setTimeout(() => setBuild((b) => ({ n: b.n + 1, atMost: Math.max(1, b.atMost - 1) as Level })), after);
    };
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      trouble(1200); // memory pressure or a sleeping computer: give it a moment
    });

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // Up to half a second a picture: even at two pictures a second the match keeps its pace.
      const delta = Math.min(0.5, Math.max(0, now - last) / 1000);
      last = now;
      try {
        latest.current.onFrame(delta, show.current);
      } catch (e) {
        console.error("The 3D match view stopped; rebuilding it.", e);
        trouble(0);
      }
    };
    raf = requestAnimationFrame(frame);

    const size = new ResizeObserver(() => show.current?.resize(host.clientWidth, host.clientHeight));
    size.observe(host);

    loadSquad((part) => wanted && setStatus({ at: "loading", part: part * 0.8 }))
      .then(
        (squad) => Show.create(canvas, squad, stage, { ...latest.current.look, atMost: build.atMost }, () => wanted, (part) => wanted && setStatus({ at: "loading", part: 0.8 + part * 0.2 })),
        (e) => {
          console.error("The player files could not be loaded.", e);
          if (wanted) setStatus({ at: "offline", part: 0 });
          return null;
        },
      )
      .then((s) => {
        if (!s) return;
        if (!wanted) return s.dispose();
        show.current = s;
        s.resize(host.clientWidth, host.clientHeight);
        setStatus({ at: "live", part: 1 });
      })
      .catch((e) => {
        console.error("The 3D match view could not start.", e);
        trouble(300);
      });

    return () => {
      wanted = false;
      cancelAnimationFrame(raf);
      clearTimeout(again);
      size.disconnect();
      show.current?.dispose();
      show.current = null;
      canvas.remove();
    };
  }, [build, stage]);

  const retry = () => {
    setStatus({ at: "loading", part: 0 });
    setBuild((b) => ({ ...b, n: b.n + 1 }));
  };
  return { box, show, status, retry };
}
