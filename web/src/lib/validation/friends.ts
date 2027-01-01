/** As private.friend_code() makes them (supabase/migrations/…_friends.sql): eight signs, without those that look alike. */
const CODE = /^[A-HJ-NP-Z2-9]{8}$/;

/** The friend code in what somebody has typed or pasted: the code itself, however it is written, or the link with it. */
export function friendCodeOf(text: string): string | null {
  const linked = text.match(/\/friends\/([A-Za-z0-9-]{8,12})(?![A-Za-z0-9-])/)?.[1];
  const code = (linked ?? text).toUpperCase().replace(/[\s-]/g, "");
  return CODE.test(code) ? code : null;
}

/** "ABCDEFGH" → "ABCD EFGH": easier to read out. */
export const spacedCode = (code: string) => `${code.slice(0, 4)} ${code.slice(4)}`;
