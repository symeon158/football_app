/**
 * Talking to each other in a live match. Sound goes straight from one device to the other (WebRTC),
 * on a line of its own, so that a match never suffers from it. It only starts when both have switched
 * it on, nothing is recorded, and our server never hears any of it: the room's channel only carries
 * the messages that set the line up.
 *
 * There is no way round over the server: where a network allows no direct line there is no voice.
 */
import { z } from "zod";

export type VoiceState =
  | "off"
  /** The browser is asking for the microphone. */
  | "asking"
  /** Switched on here; the other one has not (yet). */
  | "waiting"
  | "connecting"
  | "on"
  /** Both want to, but these two networks allow no direct line. */
  | "blocked";
export type VoiceProblem = "refused" | "missing" | "failed";
export type VoiceView = { state: VoiceState; muted: boolean; theyWant: boolean; theyMuted: boolean; problem: VoiceProblem | null };

const messageSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("on"), muted: z.boolean(), answer: z.boolean() }),
  z.object({ do: z.literal("off") }),
  z.object({ do: z.enum(["offer", "answer"]), dial: z.number().int().min(1), sdp: z.string().max(30_000) }),
  z.object({ do: z.literal("way"), dial: z.number().int().min(1), way: z.object({ candidate: z.string().max(1000), sdpMid: z.string().max(40).nullish(), sdpMLineIndex: z.number().int().nullish(), usernameFragment: z.string().max(300).nullish() }) }),
]);
export type VoiceMessage = z.infer<typeof messageSchema>;

const STUN: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
/** A line that does not come about, or breaks, is dialled again after this long (milliseconds), and so many times. */
const PATIENCE = 9000, DIALS = 3;

type Options = {
  onChange: (v: VoiceView) => void;
  /** Over the room's channel to the other player. */
  send: (m: VoiceMessage) => void;
  /** For tests. */
  peer?: () => RTCPeerConnection;
  microphone?: () => Promise<MediaStream>;
  play?: (sound: MediaStream | null) => void;
};

export class Voice {
  view: VoiceView = { state: "off", muted: false, theyWant: false, theyMuted: false, problem: null };
  private mine: MediaStream | null = null;
  private peer: RTCPeerConnection | null = null;
  private dial = 0;
  private tries = 0;
  /** They have heard each other already: a network that allows it. */
  private had = false;
  /** Counts how often it was switched: an answer of the browser that comes too late is for nobody. */
  private turn = 0;
  private early: RTCIceCandidateInit[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private speaker: HTMLAudioElement | null = null;

  /** `caller`: the one of the two who makes the offers. */
  constructor(private readonly caller: boolean, private readonly o: Options) {}

  private change(v: Partial<VoiceView>) {
    this.view = { ...this.view, ...v };
    this.o.onChange(this.view);
  }

  /** My user wants to talk. */
  async join() {
    if (this.mine || this.view.state === "asking") return;
    const turn = ++this.turn;
    this.change({ state: "asking", problem: null });
    try {
      const get = this.o.microphone ?? (() => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }));
      const mine = await get();
      if (turn !== this.turn) return mine.getTracks().forEach((t) => t.stop());
      this.mine = mine;
    } catch (e) {
      if (turn !== this.turn) return;
      const name = e instanceof Error ? e.name : "";
      return this.change({ state: "off", problem: name === "NotAllowedError" ? "refused" : name === "NotFoundError" ? "missing" : "failed" });
    }
    for (const t of this.mine.getAudioTracks()) {
      t.enabled = !this.view.muted;
      t.onended = () => this.leave(); // (unplugged, or taken back)
    }
    this.tries = 0;
    this.change({ state: "waiting" });
    this.o.send({ do: "on", muted: this.view.muted, answer: false });
    if (this.view.theyWant) this.connect();
  }

  /** No more talking: the microphone is off at once. */
  leave() {
    this.turn++;
    if (this.mine) this.o.send({ do: "off" });
    this.mine?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    this.mine = null;
    this.hangUp();
    this.change({ state: "off", problem: null });
  }

  setMuted(muted: boolean) {
    this.mine?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    this.change({ muted });
    if (this.mine) this.o.send({ do: "on", muted, answer: true });
  }

  /** The other player no longer talks. */
  private gone() {
    if (!this.view.theyWant && !this.peer) return;
    this.hangUp();
    this.change({ theyWant: false, theyMuted: false, state: this.mine ? "waiting" : this.view.state });
  }

  /** What came over the channel. It is somebody else's word: checked, and only used when my user wants to talk. */
  async hear(data: unknown) {
    const read = messageSchema.safeParse(data);
    if (!read.success) return;
    const m = read.data;
    if (m.do === "off") return this.gone();
    if (m.do === "on") {
      const news = !this.view.theyWant;
      this.change({ theyWant: true, theyMuted: m.muted });
      if (!this.mine) return;
      if (!m.answer) {
        // They have only just switched it on (perhaps after loading the page again).
        this.o.send({ do: "on", muted: this.view.muted, answer: true });
        this.tries = 0;
        this.connect();
      } else if (news) this.connect();
      return;
    }
    if (!this.mine) return;
    try {
      if (m.do === "offer" && !this.caller) {
        const peer = this.line(m.dial);
        await peer.setRemoteDescription({ type: "offer", sdp: m.sdp });
        await peer.setLocalDescription();
        if (this.peer !== peer) return;
        this.o.send({ do: "answer", dial: m.dial, sdp: peer.localDescription?.sdp ?? "" });
        await this.known(peer);
      } else if (m.do === "answer" && this.caller && m.dial === this.dial && this.peer && !this.peer.remoteDescription) {
        const peer = this.peer;
        await peer.setRemoteDescription({ type: "answer", sdp: m.sdp });
        await this.known(peer);
      } else if (m.do === "way" && m.dial === this.dial && this.peer) {
        if (this.peer.remoteDescription) await this.peer.addIceCandidate(m.way);
        else if (this.early.length < 50) this.early.push(m.way);
      }
    } catch (e) {
      console.warn("The voice line could not be set up.", e); // (it is dialled again)
    }
  }
  private async known(peer: RTCPeerConnection) {
    if (this.peer === peer) for (const way of this.early.splice(0)) await peer.addIceCandidate(way);
  }

  /** Both want to talk. The caller dials; the other one waits for that, and says so when nothing comes. */
  private connect() {
    this.change({ state: "connecting" });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.again(), PATIENCE);
    if (this.caller) void this.call().catch((e) => console.warn("The voice line could not be set up.", e));
  }
  private again() {
    if (!this.mine || !this.view.theyWant || this.view.state === "on") return;
    if (++this.tries < DIALS) return this.connect();
    if (!this.had) {
      this.hangUp();
      return this.change({ state: "blocked" });
    }
    // It worked before: they are probably gone. If not, they hear this and it begins anew.
    this.had = false;
    this.gone();
    this.o.send({ do: "on", muted: this.view.muted, answer: false });
  }
  private async call() {
    const peer = this.line(this.dial + 1), dial = this.dial;
    await peer.setLocalDescription();
    if (this.peer === peer) this.o.send({ do: "offer", dial, sdp: peer.localDescription?.sdp ?? "" });
  }

  private line(dial: number) {
    this.peer?.close();
    this.early = [];
    this.dial = dial;
    const peer = (this.peer = this.o.peer?.() ?? new RTCPeerConnection({ iceServers: STUN }));
    for (const t of this.mine!.getAudioTracks()) peer.addTrack(t, this.mine!);
    peer.onicecandidate = (e) => {
      if (!e.candidate || this.peer !== peer) return;
      const { candidate, sdpMid, sdpMLineIndex, usernameFragment } = e.candidate;
      this.o.send({ do: "way", dial, way: { candidate, sdpMid, sdpMLineIndex, usernameFragment } });
    };
    peer.ontrack = (e) => this.peer === peer && this.play(e.streams[0] ?? new MediaStream([e.track]));
    peer.onconnectionstatechange = () => {
      if (this.peer !== peer) return;
      if (peer.connectionState === "connected") {
        clearTimeout(this.timer);
        this.tries = 0;
        this.had = true;
        this.change({ state: "on" });
      } else if (peer.connectionState === "failed" && this.view.state === "on") this.connect();
    };
    return peer;
  }

  private play(sound: MediaStream | null) {
    if (this.o.play) return this.o.play(sound);
    if (!sound) {
      if (this.speaker) this.speaker.srcObject = null;
      return;
    }
    this.speaker ??= new Audio();
    this.speaker.srcObject = sound;
    // (Allowed: my user has pressed a button to talk.)
    void this.speaker.play().catch((e) => console.warn("The voice could not be played.", e));
  }

  private hangUp() {
    clearTimeout(this.timer);
    this.peer?.close();
    this.peer = null;
    this.early = [];
    this.play(null);
  }
}
