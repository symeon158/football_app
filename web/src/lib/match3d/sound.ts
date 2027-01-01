/**
 * The sound of a match: real recordings (public/sounds, cut by scripts/sounds/make.mjs), played
 * quietly under the picture. Browser-only; start() must be called from a user gesture (browsers
 * block audio until then). A file that doesn't arrive is simply not heard.
 */
import type { SoundCue } from "./director";

/** Everything, everything but the crowd, or nothing. */
export const SOUND_MODES = ["all", "calm", "off"] as const;
export type SoundMode = (typeof SOUND_MODES)[number];

const KEY = "football:sound";
/** The choice is kept on this device. */
export function keptSoundMode(): SoundMode {
  try {
    return SOUND_MODES.find((m) => m === localStorage.getItem(KEY)) ?? "all";
  } catch {
    return "all"; // no storage here, or not allowed
  }
}
export function keepSoundMode(mode: SoundMode) {
  try {
    localStorage.setItem(KEY, mode);
  } catch {}
}

/** Counted up when the files change: browsers keep them for good (next.config.ts). */
const VERSION = 1;
export const SOUND_FILES = {
  crowd: "crowd.mp3", goal1: "goal-1.mp3", goal2: "goal-2.mp3", ooh: "ooh.mp3", applause: "applause.mp3", whistle: "whistle.mp3", long: "whistle-long.mp3",
  kick1: "kick-1.wav", kick2: "kick-2.wav", kick3: "kick-3.wav", kick4: "kick-4.wav", wall: "wall.wav", post: "post.wav", glove: "glove.wav", net: "net.wav",
} as const;
type Clip = keyof typeof SOUND_FILES;

/** One round of the crowd (seconds). The file is a second longer, so that the ring is whole wherever the decoder begins. */
export const CROWD_ROUND = 31.5;
const CROWD_FROM = 0.4;

/** How loud, and how long (seconds) before the same may be heard again. `crowd`: people, not the game. */
const CUES: Record<SoundCue, { clips: Clip[]; level: number; gap: number; crowd?: boolean; /** How much it may differ from time to time. */ vary?: number }> = {
  kick: { clips: ["kick1", "kick2", "kick3", "kick4"], level: 0.3, gap: 0.12, vary: 0.25 },
  wall: { clips: ["wall"], level: 0.22, gap: 0.2, vary: 0.2 },
  post: { clips: ["post"], level: 0.3, gap: 0.3 },
  net: { clips: ["net"], level: 0.3, gap: 1 },
  save: { clips: ["glove"], level: 0.45, gap: 0.3 },
  whistle: { clips: ["whistle"], level: 0.1, gap: 1.2 },
  "whistle-long": { clips: ["long"], level: 0.1, gap: 3 },
  roar: { clips: ["goal1", "goal2"], level: 0.42, gap: 4, crowd: true },
  groan: { clips: ["ooh"], level: 0.32, gap: 2.5, crowd: true },
};
const APPLAUSE = { clips: ["applause"] as Clip[], level: 0.25, gap: 4, crowd: true };
const MASTER = 0.8, MURMUR = 0.15;
/** While friends talk to each other, the match steps back. */
const TALKING = 0.35;

export class MatchSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private murmur: GainNode | null = null;
  private clips = new Map<Clip, AudioBuffer>();
  private heard = new Map<object, number>();
  private last: Clip | null = null;
  private talking = false;
  constructor(private mode: SoundMode = "all", private random: () => number = Math.random) {}

  /** From every click, tap or key: it starts once, and goes on if the browser has stopped it. Nothing is loaded while the sound is off. */
  start() {
    if (typeof window === "undefined" || this.mode === "off") return;
    if (this.ctx) return void (this.ctx.state === "running" || this.ctx.resume().catch(() => {}));
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = (this.ctx = new Ctor());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume();
    this.master.connect(ctx.destination);
    this.murmur = ctx.createGain();
    this.murmur.gain.value = 0;
    this.murmur.connect(this.master);
    for (const clip of Object.keys(SOUND_FILES) as Clip[]) void this.load(ctx, clip);
    document.addEventListener("visibilitychange", this.look);
  }

  private async load(ctx: AudioContext, clip: Clip) {
    try {
      const answer = await fetch(`/sounds/${SOUND_FILES[clip]}?v=${VERSION}`);
      if (!answer.ok) return;
      const buffer = await ctx.decodeAudioData(await answer.arrayBuffer());
      if (this.ctx !== ctx) return;
      this.clips.set(clip, buffer);
      if (clip === "crowd") this.gather(ctx, buffer);
    } catch {} // no connection, or a browser that can't read it: the match goes on without
  }

  /** The stand fills: the crowd comes in over two seconds and goes round and round. */
  private gather(ctx: AudioContext, buffer: AudioBuffer) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = CROWD_FROM;
    src.loopEnd = CROWD_FROM + CROWD_ROUND;
    src.connect(this.murmur!);
    src.start(0, CROWD_FROM + this.random() * (CROWD_ROUND - 1));
    this.murmur!.gain.setTargetAtTime(this.mode === "all" ? MURMUR : 0, ctx.currentTime, 0.7);
  }

  /** Another tab or app in front: no crowd out of nowhere. */
  private look = () => {
    if (!this.ctx) return;
    void (document.hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
  };

  private volume = () => (this.mode === "off" ? 0 : MASTER * (this.talking ? TALKING : 1));
  private settle() {
    if (!this.ctx) return;
    this.master!.gain.setTargetAtTime(this.volume(), this.ctx.currentTime, 0.08);
    if (this.clips.has("crowd")) this.murmur!.gain.setTargetAtTime(this.mode === "all" ? MURMUR : 0, this.ctx.currentTime, 0.3);
  }

  setMode(mode: SoundMode) {
    this.mode = mode;
    this.start();
    this.settle();
  }

  setTalking(talking: boolean) {
    if (this.talking === talking) return;
    this.talking = talking;
    this.settle();
  }

  stop() {
    if (!this.ctx) return;
    document.removeEventListener("visibilitychange", this.look);
    void this.ctx.close().catch(() => {});
    this.ctx = this.master = this.murmur = null;
    this.clips.clear();
    this.heard.clear();
  }

  play(cue: SoundCue) {
    this.one(CUES[cue]);
    if (cue === "save") this.one(APPLAUSE, 0.12); // the hands, then the stand
  }

  private one(what: { clips: Clip[]; level: number; gap: number; crowd?: boolean; vary?: number }, after = 0) {
    const ctx = this.ctx;
    if (!ctx || this.mode === "off" || (what.crowd && this.mode !== "all") || ctx.state !== "running") return;
    const now = ctx.currentTime;
    if (now - (this.heard.get(what) ?? -99) < what.gap) return;
    // Never the same kick twice in a row: that is what makes a game sound like a machine.
    const choice = what.clips.filter((c) => this.clips.has(c) && (what.clips.length === 1 || c !== this.last));
    if (!choice.length) return;
    const clip = choice[Math.floor(this.random() * choice.length)], vary = what.vary ?? 0;
    this.heard.set(what, now);
    if (what.clips.length > 1) this.last = clip;
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = this.clips.get(clip)!;
    src.playbackRate.value = 1 + (this.random() - 0.5) * 0.5 * vary;
    gain.gain.value = what.level * (1 - this.random() * vary);
    src.connect(gain).connect(this.master!);
    src.start(now + after);
  }
}
