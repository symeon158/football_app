/**
 * The camera that shows somebody his home ground. It drifts by itself until he takes hold of the
 * picture. Where it may go depends on what stands there: above the houses, and not into the cranes.
 */
import type { Guide } from "@/components/match/arena/cameras";
import type { Plan } from "@/lib/match3d/ground";

export const VIEWS = ["around", "stand", "pitch", "air"] as const;
export type View = (typeof VIEWS)[number];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export class Tour {
  /** The viewer prefers less motion: the camera waits to be moved. */
  calm = false;
  private view: View = "around";
  private t = 0;
  /** Where the camera is (radians from the main stand, and 0–1 from low to high), and where it wants to be. */
  private yaw = -0.5;
  private high = 0.12;
  private to = { yaw: -0.5, high: 0.12 };
  /** Seconds until it drifts again after somebody has moved it. */
  private held = 0;
  /** A new view starts there, without a flight through the houses. */
  private cut = true;

  constructor(private readonly plan: Plan) {}

  show(view: View) {
    if (view === this.view && !this.cut) return;
    this.view = view;
    this.t = 0;
    this.held = 0;
    this.cut = true;
    this.to = { yaw: view === "pitch" ? Math.PI - 0.5 : view === "stand" ? 0 : -0.5, high: view === "around" ? 0.12 : 0.4 };
  }

  /** Dragged by a part of the picture. */
  turn(x: number, y: number) {
    this.held = 6;
    this.to.yaw += (this.view === "pitch" ? 1.6 : this.view === "stand" ? 1.1 : -2.6) * x;
    this.to.high = clamp(this.to.high + y * (this.view === "pitch" ? 0.9 : 1.1), 0, 1);
  }

  readonly guide: Guide = (dt, pos, look) => {
    const { plan: { pitch, ground, front, stands, edge }, view, to } = this;
    // At the harbour cranes stand along the quay: the camera stays on the land side.
    const most = view === "pitch" ? Infinity : view === "stand" ? 0.75 : ground.design === "fortress" ? 1.75 : 2.5;
    this.held = Math.max(0, this.held - dt);
    if (!this.held && !this.calm) {
      this.t += dt;
      if (view === "pitch") to.yaw += dt * 0.06;
      else to.yaw += Math.cos(this.t * 0.09) * dt * (view === "stand" ? 0.03 : 0.085);
    }
    to.yaw = clamp(to.yaw, -most, most);
    const k = this.cut ? 1 : 1 - Math.exp(-dt * 7);
    this.cut = false;
    this.yaw += (to.yaw - this.yaw) * k;
    this.high += (to.high - this.high) * k;
    const { yaw, high } = this, sin = Math.sin(yaw), cos = Math.cos(yaw);

    if (view === "pitch") {
      // Standing on the pitch, turning round.
      pos.set(pitch.halfLength * 0.18, 1.75, pitch.halfWidth * 0.35);
      look.set(pos.x + sin * 20, 1.75 + (high - 0.1) * 13, pos.z + cos * 20);
      return 58;
    }
    if (view === "stand") {
      // From the main stand, where the television cameras are.
      pos.set(sin * pitch.halfLength * 0.8, 8 + high * 9, pitch.halfWidth + (pitch.cage ? 7 : 12));
      look.set(sin * -8, 2.5 + high * 4, -pitch.halfWidth * 0.8);
      return 56;
    }
    const roof = stands[0].side === "round" ? stands[0].roof : null;
    if (roof && view === "around") {
      // Over the edge of the roof, into the bowl.
      pos.set(sin * (front.x + roof.inner + 1), roof.y + 9 + high * 45, cos * (front.z + roof.inner + 1));
      look.set(0, 9 - high * 9, 0);
      return 58;
    }
    // Higher than the stands (a roof hides the pitch), and not yet over the houses; from the air over everything.
    const last = stands.map((s) => (s.roof ? s.roof.y + 3 : s.tiers[s.tiers.length - 1].base + s.tiers[s.tiers.length - 1].rows * 0.45));
    const top = Math.max(...last), above = stands[0].side === "round" || (pitch.cage && stands.some((s) => s.side === "left" && s.roof)) ? 17 : 9;
    const [out, far] = view === "air" ? [9, 1.75] : [0, 1], rx = (edge.x + out) * far, rz = ((cos > 0 ? edge.near : edge.far) + out) * far;
    const low = view === "air" ? Math.max(48, top + 34) : Math.max(pitch.cage ? 15 : 17, top + above);
    pos.set(sin * rx, low + high * front.x * (view === "air" ? 1.1 : 0.6), cos * rz);
    look.set(0, view === "air" ? 4 : 1.5, view === "air" ? -6 : -2);
    return view === "air" ? 42 : 46;
  };
}
