"use client";

import { useEffect, useSyncExternalStore, type RefObject } from "react";

/** Full screen (not offered by every phone browser). */
const noSubscribe = () => () => {};
const possible = () => document.fullscreenEnabled === true;
const isFull = () => document.fullscreenElement !== null;
const subscribe = (cb: () => void) => {
  document.addEventListener("fullscreenchange", cb);
  return () => document.removeEventListener("fullscreenchange", cb);
};

export function useFullScreen(box: RefObject<HTMLElement | null>) {
  const can = useSyncExternalStore(noSubscribe, possible, () => false);
  const full = useSyncExternalStore(subscribe, isFull, () => false);
  // Left by a link, the page is only hidden and would stay "full screen": what other pages put over everything would be hidden with it.
  useEffect(() => {
    const el = box.current;
    return () => {
      if (el && document.fullscreenElement === el) void document.exitFullscreen().catch(() => {});
    };
  }, [box]);
  const toggle = async () => {
    try {
      if (isFull()) return await document.exitFullscreen();
      await box.current?.requestFullscreen();
      // On a phone the pitch fits best sideways (only some browsers can turn the picture).
      await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape");
    } catch {
      /* refused by the browser: the match simply stays as it is */
    }
  };
  return { can, full, toggle };
}
