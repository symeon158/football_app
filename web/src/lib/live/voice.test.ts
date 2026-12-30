import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Voice, type VoiceMessage, type VoiceView } from "./voice";

/** A line that comes about as soon as both have the other one's description (if the networks allow it). */
class Peer {
  static allowed = true;
  connectionState = "new";
  localDescription: { sdp: string } | null = null;
  remoteDescription: { sdp: string } | null = null;
  tracks: unknown[] = [];
  closed = false;
  onicecandidate: unknown = null;
  ontrack: ((e: unknown) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  addTrack(t: unknown) { this.tracks.push(t); }
  async setLocalDescription() { this.localDescription = { sdp: "mine" }; this.look(); }
  async setRemoteDescription(d: { sdp: string }) { this.remoteDescription = d; this.look(); }
  async addIceCandidate() {}
  close() { this.closed = true; }
  become(s: string) { this.connectionState = s; this.onconnectionstatechange?.(); }
  private look() { if (Peer.allowed && this.localDescription && this.remoteDescription) setTimeout(() => this.closed || this.become("connected"), 5); }
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const sound = () => {
  const track = { enabled: true, stopped: false, onended: null, stop() { this.stopped = true; } };
  return { track, stream: { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream };
};

function pair() {
  const wire = { cut: false };
  const one = (caller: boolean) => {
    const p = { voice: null as unknown as Voice, views: [] as VoiceView[], mic: sound(), peers: [] as Peer[], refuse: false, asked: 0, sent: [] as VoiceMessage[] };
    p.voice = new Voice(caller, {
      onChange: (v) => p.views.push(v), play: () => {},
      send: (m) => { p.sent.push(m); if (!wire.cut) setTimeout(() => void (caller ? b : a).voice.hear(structuredClone(m)), 20); },
      peer: () => { const x = new Peer(); p.peers.push(x); return x as unknown as RTCPeerConnection; },
      microphone: async () => { p.asked++; if (p.refuse) throw Object.assign(new Error("no"), { name: "NotAllowedError" }); return p.mic.stream; },
    });
    return p;
  };
  const a = one(true), b = one(false);
  return { a, b, wire };
}

describe("voice", () => {
  beforeEach(() => { vi.useFakeTimers(); Peer.allowed = true; });
  afterEach(() => void vi.useRealTimers());

  it.each(["the caller", "the other one"])("starts only when both have switched it on (%s first)", async (first) => {
    const { a, b } = pair(), [x, y] = first === "the caller" ? [a, b] : [b, a];
    await x.voice.join();
    await pass(30_000);
    expect(x.voice.view.state).toBe("waiting");
    expect(y.voice.view).toMatchObject({ state: "off", theyWant: true });
    expect(y.asked).toBe(0); // nobody's microphone is opened by somebody else
    expect([...a.peers, ...b.peers]).toHaveLength(0);
    await y.voice.join();
    await pass(200);
    expect([a.voice.view.state, b.voice.view.state]).toEqual(["on", "on"]);
    expect(a.peers.at(-1)!.tracks).toEqual([a.mic.track]);
  });

  it("switched off, the microphone is off at once, and the other one is told", async () => {
    const { a, b } = pair();
    await a.voice.join();
    await b.voice.join();
    await pass(200);
    b.voice.leave();
    expect(b.mic.track.stopped).toBe(true);
    expect(b.peers.every((p) => p.closed)).toBe(true);
    await pass(100);
    expect(a.voice.view).toMatchObject({ state: "waiting", theyWant: false });
    b.mic = sound();
    await b.voice.join(); // and again
    await pass(200);
    expect([a.voice.view.state, b.voice.view.state]).toEqual(["on", "on"]);
  });

  it("mutes, and says so", async () => {
    const { a, b } = pair();
    await a.voice.join();
    await b.voice.join();
    await pass(200);
    a.voice.setMuted(true);
    await pass(100);
    expect(a.mic.track.enabled).toBe(false);
    expect(b.voice.view).toMatchObject({ state: "on", theyMuted: true });
    expect(a.peers).toHaveLength(1); // the line stays
  });

  it("says why there is no microphone, and stops one that is granted too late", async () => {
    const { a } = pair();
    a.refuse = true;
    await a.voice.join();
    expect(a.voice.view).toMatchObject({ state: "off", problem: "refused" });
    a.refuse = false;
    const late = a.voice.join();
    a.voice.leave();
    await late;
    expect(a.mic.track.stopped).toBe(true);
    expect(a.voice.view.state).toBe("off");
  });

  it("gives up where no direct line is possible, and dials again when one breaks", async () => {
    Peer.allowed = false;
    const none = pair();
    await none.a.voice.join();
    await none.b.voice.join();
    await pass(60_000);
    expect([none.a.voice.view.state, none.b.voice.view.state]).toEqual(["blocked", "blocked"]);
    Peer.allowed = true;
    const { a, b } = pair();
    await a.voice.join();
    await b.voice.join();
    await pass(200);
    a.peers.at(-1)!.become("failed");
    b.peers.at(-1)!.become("failed");
    await pass(500);
    expect([a.voice.view.state, b.voice.view.state]).toEqual(["on", "on"]);
  });

  it("waits again when the other one is simply gone", async () => {
    const { a, b, wire } = pair();
    await a.voice.join();
    await b.voice.join();
    await pass(200);
    wire.cut = true;
    Peer.allowed = false;
    a.peers.at(-1)!.become("failed");
    await pass(60_000);
    expect(a.voice.view).toMatchObject({ state: "waiting", theyWant: false });
  });

  it("ignores nonsense, and descriptions while it is switched off", async () => {
    const { a, b } = pair();
    for (const bad of [null, 5, "on", { do: "on" }, { do: "offer", dial: -1, sdp: "x" }, { do: "way", dial: 1, way: 3 }, { do: "offer", dial: 1, sdp: "x".repeat(40_000) }]) await b.voice.hear(bad);
    await b.voice.hear({ do: "offer", dial: 1, sdp: "x" });
    expect(b.peers).toHaveLength(0);
    expect(a.voice.view.state).toBe("off");
  });
});
