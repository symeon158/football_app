/** What a match action answers. `retry`: it did not work this time (a busy database), but asking again may help. */
type Answer = { ok: true } | { ok: false; message: string; retry?: boolean };

/** Pauses between the attempts (milliseconds). */
export const PAUSES = [1500, 3000, 6000, 10_000];

/**
 * Asks the server, and asks again with longer and longer pauses when it could not answer or the
 * connection was lost. A clear "no" is returned at once; after the last attempt the caller gets the
 * failure and lets the user decide. Only for requests that may safely arrive twice.
 */
export async function patiently<T extends Answer>(ask: () => Promise<T>, onWait?: () => void): Promise<T | Extract<Answer, { ok: false }>> {
  for (let i = 0; ; i++) {
    const answer = await ask().catch(() => ({ ok: false as const, retry: true, message: "The connection was lost." }));
    if (answer.ok || !answer.retry || i >= PAUSES.length) return answer;
    onWait?.();
    await new Promise((go) => setTimeout(go, PAUSES[i]));
  }
}
