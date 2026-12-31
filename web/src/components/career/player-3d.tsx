"use client";

import { useEffect, useRef, useState } from "react";

import { loadSquad } from "@/components/match/arena/squad";
import { prefersCalm } from "@/components/match/arena/use-show";
import { graphicsCard, levelFor } from "@/lib/match3d/device";

import { PlayerModel, type Aim, type Wear } from "./model";

/** The player in 3D: drag to turn. `onFaces` hears small pictures of all the faces, once they are there. */
export default function Player3D({ club, wear, aim, onFaces, onFail }: { club: string; wear: Wear; aim: Aim; onFaces?: (faces: string[]) => void; onFail: () => void }) {
  const box = useRef<HTMLDivElement>(null), model = useRef<PlayerModel | null>(null), drag = useRef<{ id: number; x: number } | null>(null);
  const latest = useRef({ wear, aim, onFaces, onFail });
  const [part, setPart] = useState(0);
  useEffect(() => {
    latest.current = { wear, aim, onFaces, onFail };
  });

  useEffect(() => {
    const host = box.current;
    if (!host) return;
    let wanted = true, raf = 0, last = performance.now(), seen = true;
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 block h-full w-full";
    canvas.setAttribute("aria-hidden", "true");
    host.prepend(canvas);
    const fail = (e?: unknown) => {
      if (!wanted) return;
      if (e) console.error("The player could not be shown in 3D.", e);
      latest.current.onFail();
    };
    canvas.addEventListener("webglcontextlost", () => fail());
    const size = new ResizeObserver(() => model.current?.resize(host.clientWidth, host.clientHeight));
    // (Several changes can come at once: the last one is how it is now.)
    const sight = new IntersectionObserver((all) => void (seen = all[all.length - 1].isIntersecting));
    loadSquad((p) => wanted && setPart(p * 0.8)).then(async (squad) => {
      if (!wanted) return;
      const m = new PlayerModel(canvas, squad, club, levelFor(graphicsCard() ?? "", navigator.hardwareConcurrency ?? 8) > 0);
      m.dress(latest.current.wear);
      await m.ready();
      if (!wanted) return m.dispose();
      model.current = m;
      m.resize(host.clientWidth, host.clientHeight);
      m.dress(latest.current.wear); // (something may have been chosen in the meantime)
      m.show(latest.current.aim);
      size.observe(host);
      sight.observe(host);
      setPart(1);
      // The faces one at a time, between two pictures.
      const list: string[] = [], faces = latest.current.onFaces ? m.portraits() : null;
      let more = faces !== null;
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const dt = Math.max(0, now - last) / 1000;
        last = now;
        if (!seen) return;
        try {
          if (more) {
            const next = faces!.next();
            if (!next.done) list.push(next.value);
            else {
              more = false;
              latest.current.onFaces?.(list);
            }
          }
          m.draw(dt, prefersCalm()); // (last, because the faces are drawn on the same canvas)
        } catch (e) {
          cancelAnimationFrame(raf);
          fail(e);
        }
      };
      raf = requestAnimationFrame(frame);
    }).catch(fail);
    return () => {
      wanted = false;
      cancelAnimationFrame(raf);
      size.disconnect();
      sight.disconnect();
      model.current?.dispose();
      model.current = null;
      canvas.remove();
    };
  }, [club]);

  const { name, number, look } = wear, { head, height, build, boots } = look;
  useEffect(() => model.current?.dress({ name, number, look: { head, height, build, boots } }), [name, number, head, height, build, boots]);
  useEffect(() => model.current?.show(aim), [aim]);

  return (
    <div
      ref={box}
      data-player={part < 1 ? "loading" : "live"}
      className="absolute inset-0 cursor-grab touch-pan-y select-none active:cursor-grabbing"
      onPointerDown={(e) => {
        if (e.button) return;
        drag.current = { id: e.pointerId, x: e.clientX };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (drag.current?.id !== e.pointerId) return;
        model.current?.turn(((e.clientX - drag.current.x) / e.currentTarget.clientWidth) * 5);
        drag.current.x = e.clientX;
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      {part < 1 && (
        <span role="status" className="absolute inset-x-0 bottom-[45%] flex flex-col items-center gap-2 text-xs font-semibold text-white/80">
          Your player is on the way…
          <span className="h-1 w-32 overflow-hidden rounded-full bg-white/15" aria-hidden><span className="block h-full rounded-full bg-gold transition-[width]" style={{ width: `${Math.round(part * 100)}%` }} /></span>
        </span>
      )}
    </div>
  );
}
