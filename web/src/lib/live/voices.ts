/**
 * Talking in a group: a voice line (voice.ts) to every friend who is here. For the page it looks like
 * one: one switch, one microphone.
 */
import { Voice, type VoiceMessage, type VoiceView } from "./voice";

type Options = {
  /** Me: of two users the one with the smaller id calls. */
  me: string;
  onChange: (v: VoiceView) => void;
  send: (to: string, m: VoiceMessage) => void;
  /** For tests. */
  microphone?: () => Promise<MediaStream>;
  make?: (caller: boolean, o: ConstructorParameters<typeof Voice>[1]) => Voice;
};

const ASK = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };

export class Voices {
  view: VoiceView = { state: "off", muted: false, theyWant: false, theyMuted: false, problem: null };
  private readonly lines = new Map<string, Voice>();
  private wanted = false;
  /** The browser is asked once; every line gets a copy. */
  private sound: Promise<MediaStream> | null = null;

  constructor(private readonly o: Options) {}

  /** These users are here right now. */
  people(who: readonly string[]) {
    for (const [one, v] of [...this.lines]) if (!who.includes(one)) {
      this.lines.delete(one);
      v.leave();
    }
    for (const one of who) this.line(one);
    this.change();
  }
  private line(who: string): Voice {
    const old = this.lines.get(who);
    if (old) return old;
    const o = {
      onChange: () => this.change(),
      send: (m: VoiceMessage) => this.o.send(who, m),
      microphone: async () => (await (this.sound ??= (this.o.microphone ?? (() => navigator.mediaDevices.getUserMedia(ASK)))())).clone(),
    };
    const v = this.o.make?.(this.o.me < who, o) ?? new Voice(this.o.me < who, o);
    this.lines.set(who, v);
    if (this.view.muted) v.setMuted(true);
    if (this.wanted) void v.join();
    return v;
  }

  /** What came over the channel from one of them. */
  hear(from: string, data: unknown) {
    void this.lines.get(from)?.hear(data);
  }

  async join() {
    if (this.wanted) return;
    this.wanted = true;
    this.change();
    await Promise.all([...this.lines.values()].map((v) => v.join()));
    // (No microphone, or it was refused.)
    const problem = [...this.lines.values()].map((v) => v.view.problem).find((p) => p !== null);
    if (problem) this.stop();
    this.change(problem);
  }
  leave() {
    this.stop();
    for (const v of this.lines.values()) v.leave();
    this.change();
  }
  private stop() {
    this.wanted = false;
    void this.sound?.then((s) => s.getTracks().forEach((t) => t.stop()), () => {});
    this.sound = null;
  }
  setMuted(muted: boolean) {
    this.view = { ...this.view, muted };
    for (const v of this.lines.values()) v.setMuted(muted);
    this.change();
  }

  private change(problem: VoiceView["problem"] = null) {
    const all = [...this.lines.values()].map((v) => v.view), some = (s: VoiceView["state"]) => all.some((v) => v.state === s);
    const state = !this.wanted ? "off" : (["asking", "on", "connecting", "waiting", "blocked"] as const).find(some) ?? "waiting";
    const next: VoiceView = { state, muted: this.view.muted, theyWant: all.some((v) => v.theyWant), theyMuted: false, problem };
    if (JSON.stringify(next) === JSON.stringify(this.view)) return;
    this.view = next;
    this.o.onChange(next);
  }
}
