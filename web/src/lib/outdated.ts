import { unstable_isUnrecognizedActionError as unrecognized } from "next/navigation";

const KEY = "fl-reloaded";
/** One reload must do; if the same happens again within this time (milliseconds), it is something else. */
const ONCE = 60_000;

/**
 * A page that was opened before a new version of the site went live still sends the requests of the
 * old one, and the server does not know them any more. Then the page is loaded afresh. True when
 * that is happening: there is nothing left to do but to wait for it.
 */
export function reloadIfOutdated(error: unknown): boolean {
  if (typeof window === "undefined" || !unrecognized(error)) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY)) < ONCE) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false; // can't remember that it was tried: better not go round in circles
  }
  window.location.reload();
  return true;
}
