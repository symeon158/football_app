/**
 * The line between two devices in a live match. They talk to each other directly (WebRTC, as in a
 * video call): that is the shortest way, and it costs nothing. The `Desk`, a channel both of them
 * can write to, is only needed to find each other; if no direct way can be found (some mobile and
 * company networks allow none) the match itself goes over it, more slowly.
 *
 * Whatever arrives comes from somebody else's computer: it is text, and whoever reads it checks it.
 */

/** A place where both can leave messages for the other: slow, but always there. */
export type Desk = { send: (kind: string, data: unknown) => void; close: () => void };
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

export class Link {
  way: Way | null = null;
  private desk: Desk | null = null;
  private peer: RTCPeerConnection | null = null;
  private line: RTCDataChannel | null = null;
  /** Ways that arrived before the description they belong to. */
  private early: RTCIceCandidateInit[] = [];
  private closed = false;
  private relayed = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** `caller`: the one of the two who makes the offer. `only`: for tests, this way and no other. */
  constructor(private readonly caller: boolean, private readonly events: LinkEvents, private readonly only?: Way) {}

  /** Both have to be at the desk already. */
  async open(desk: Desk) {
    this.desk = desk;
    if (this.only === "relay" || typeof RTCPeerConnection === "undefined") return this.use("relay");
    if (!this.only) this.timer = setTimeout(() => this.way ?? this.use("relay"), PATIENCE);
    const peer = (this.peer = new RTCPeerConnection({ iceServers: STUN }));
    peer.onicecandidate = (e) => e.candidate && desk.send("way", e.candidate.toJSON());
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "failed" && !this.only) this.use("relay");
    };
    // New input makes old packets worthless: better lost than late.
    const listen = (line: RTCDataChannel) => {
      this.line = line;
      line.onopen = () => this.use("direct");
      line.onclose = () => !this.closed && !this.only && this.use("relay");
      line.onmessage = (e) => typeof e.data === "string" && this.events.onText(e.data);
    };
    if (this.caller) {
      listen(peer.createDataChannel("match", { ordered: false, maxRetransmits: 0 }));
      await peer.setLocalDescription();
      desk.send("offer", peer.localDescription?.sdp);
    } else peer.ondatachannel = (e) => listen(e.channel);
  }

  /** What came over the desk and is about the line. */
  async hear(kind: string, data: unknown): Promise<void> {
    if (this.closed) return;
    if (kind === "text") return void (typeof data === "string" && this.events.onText(data));
    const peer = this.peer;
    if (!peer) return;
    try {
      if ((kind === "offer" && !this.caller) || (kind === "answer" && this.caller)) {
        if (typeof data !== "string" || peer.remoteDescription) return;
        await peer.setRemoteDescription({ type: kind, sdp: data });
        if (kind === "offer") {
          await peer.setLocalDescription();
          this.desk?.send("answer", peer.localDescription?.sdp);
        }
        for (const way of this.early.splice(0)) await peer.addIceCandidate(way);
      } else if (kind === "way" && typeof data === "object" && data !== null) {
        if (peer.remoteDescription) await peer.addIceCandidate(data as RTCIceCandidateInit);
        else if (this.early.length < 50) this.early.push(data as RTCIceCandidateInit);
      }
    } catch (e) {
      console.warn("The direct line could not be set up.", e); // the desk remains
    }
  }

  private use(way: Way) {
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
    } else if (this.way === "relay" && now - this.relayed >= RELAY_EVERY) {
      this.relayed = now;
      this.desk?.send("text", text);
    }
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.line?.close();
    this.peer?.close();
    this.desk?.close();
  }
}
