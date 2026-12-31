/**
 * The line between two devices in a live match. They talk to each other directly (WebRTC, as in a
 * video call): that is the shortest way, and it costs nothing. The `Desk`, a channel both of them
 * can write to, is only needed to find each other; if no direct way can be found (some mobile and
 * company networks allow none) the match itself goes over it, more slowly. When a direct line
 * breaks (another network, a tunnel) the desk takes over at once, and a new line is tried.
 *
 * Whatever arrives comes from somebody else's computer: it is text, and whoever reads it checks it.
 */

/** A place where both can leave messages for the other: slow, but always there. `send`: whether it could be sent at all. */
export type Desk = { send: (kind: string, data: unknown) => boolean; close: () => void };
export type OpenDesk = (onMessage: (kind: string, data: unknown) => void) => Promise<Desk>;

export type Way = "direct" | "relay";
export type LinkEvents = {
  /** There is a line (or it has changed its way). */
  onOpen: (way: Way) => void;
  onText: (text: string) => void;
};

/** Tells a device how it is seen from outside. Free, and it never sees anything of the match. */
const STUN: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
/** Without a direct way after this time the match goes over the desk (milliseconds). */
const PATIENCE = 8000;
/** The desk has a limit on messages for all matches together: not more often than this (milliseconds). */
const RELAY_EVERY = 90;
/** A broken line is dialled again this often (milliseconds), and so many times. */
const REDIAL = 5000, DIALS = 10;

export class Link {
  way: Way | null = null;
  private desk: Desk | null = null;
  private peer: RTCPeerConnection | null = null;
  private line: RTCDataChannel | null = null;
  /** Every attempt has a number, so that nothing from an old one gets into a new one. */
  private dial = 0;
  /** Ways that arrived before the description they belong to. */
  private early: RTCIceCandidateInit[] = [];
  private closed = false;
  private relayed = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private redial: ReturnType<typeof setInterval> | undefined;

  /** `caller`: the one of the two who makes the offer. `only`: for tests, this way and no other. `every`: how often something may go over the desk. */
  constructor(private readonly caller: boolean, private readonly events: LinkEvents, private readonly only?: Way, private readonly every = RELAY_EVERY) {}

  /** Both have to be at the desk already. */
  async open(desk: Desk) {
    this.desk = desk;
    if (this.only === "relay" || typeof RTCPeerConnection === "undefined") return this.use("relay");
    if (!this.only) this.timer = setTimeout(() => this.way ?? this.use("relay"), PATIENCE);
    if (this.caller) await this.call();
  }

  private async call() {
    const peer = this.connect(this.dial + 1);
    this.listen(peer, peer.createDataChannel("match", { ordered: false, maxRetransmits: 0 }));
    await peer.setLocalDescription();
    if (this.peer === peer) this.desk?.send("offer", { dial: this.dial, sdp: peer.localDescription?.sdp });
  }

  private connect(dial: number) {
    this.peer?.close();
    this.line = null;
    this.early = [];
    this.dial = dial;
    const peer = (this.peer = new RTCPeerConnection({ iceServers: STUN }));
    peer.onicecandidate = (e) => e.candidate && this.peer === peer && this.desk?.send("way", { dial, way: e.candidate.toJSON() });
    peer.ondatachannel = (e) => this.listen(peer, e.channel);
    peer.onconnectionstatechange = () => {
      if (this.peer !== peer) return;
      if (peer.connectionState === "connected" && this.line?.readyState === "open") this.use("direct");
      else if (peer.connectionState === "failed" || peer.connectionState === "disconnected") this.broken();
    };
    return peer;
  }

  // New input makes old packets worthless: better lost than late.
  private listen(peer: RTCPeerConnection, line: RTCDataChannel) {
    if (this.peer !== peer) return;
    this.line = line;
    line.onopen = () => this.line === line && this.use("direct");
    line.onclose = () => this.line === line && this.broken();
    line.onmessage = (e) => this.line === line && typeof e.data === "string" && this.events.onText(e.data);
  }

  /** The direct line is gone. (If there never was one, this network does not allow it.) */
  private broken() {
    if (this.closed) return;
    const had = this.way === "direct";
    if (!this.only) this.use("relay");
    if (!had || !this.caller || this.redial) return;
    let left = DIALS;
    this.redial = setInterval(() => {
      if (left-- > 0) this.call().catch((e) => console.warn("The direct line could not be set up again.", e));
      else clearInterval(this.redial);
    }, REDIAL);
  }

  /** What came over the desk and is about the line. */
  async hear(kind: string, data: unknown): Promise<void> {
    if (this.closed) return;
    if (kind === "text") return void (typeof data === "string" && this.events.onText(data));
    if (!this.desk || this.only === "relay" || typeof data !== "object" || data === null) return;
    const { dial, sdp, way } = data as { dial?: unknown; sdp?: unknown; way?: unknown };
    if (typeof dial !== "number") return;
    try {
      if (kind === "offer" && !this.caller && typeof sdp === "string" && dial > this.dial) {
        const peer = this.connect(dial);
        await peer.setRemoteDescription({ type: "offer", sdp });
        await peer.setLocalDescription();
        if (this.peer !== peer) return;
        this.desk.send("answer", { dial, sdp: peer.localDescription?.sdp });
        await this.known(peer);
      } else if (kind === "answer" && this.caller && typeof sdp === "string" && dial === this.dial && this.peer && !this.peer.remoteDescription) {
        const peer = this.peer;
        await peer.setRemoteDescription({ type: "answer", sdp });
        await this.known(peer);
      } else if (kind === "way" && dial === this.dial && this.peer && typeof way === "object" && way !== null) {
        if (this.peer.remoteDescription) await this.peer.addIceCandidate(way as RTCIceCandidateInit);
        else if (this.early.length < 50) this.early.push(way as RTCIceCandidateInit);
      }
    } catch (e) {
      console.warn("The direct line could not be set up.", e); // the desk remains
    }
  }
  private async known(peer: RTCPeerConnection) {
    if (this.peer === peer) for (const way of this.early.splice(0)) await peer.addIceCandidate(way);
  }

  private use(way: Way) {
    if (way === "direct") {
      clearInterval(this.redial);
      this.redial = undefined;
    }
    if (this.closed || this.way === way) return;
    clearTimeout(this.timer);
    this.way = way;
    this.events.onOpen(way);
  }

  /** Sends if there is a line. Nothing is promised: it may get lost, and over the desk only some of it goes out. */
  send(text: string, now: number) {
    if (this.way === "direct") {
      // (A full line would only make everything later.)
      if (this.line?.readyState === "open" && this.line.bufferedAmount < 4000) this.line.send(text);
    } else if (this.way === "relay" && now - this.relayed >= this.every) {
      this.relayed = now;
      this.desk?.send("text", text);
    }
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    clearInterval(this.redial);
    this.line?.close();
    this.peer?.close();
    this.desk = null; // (it belongs to the room)
  }
}
