/** What this device can draw in 3D. Browser-only, except `levelFor`. */

/** 3 = full TV picture, 2 = no picture effects, 1 = shadows on the grass only, 0 = no graphics card at all. */
export type Level = 0 | 1 | 2 | 3;

let card: string | null | undefined;

/**
 * The name of the graphics card, or null when this browser cannot draw 3D. Asked ONCE per page and
 * the test context released straight away: browsers allow only ~16 of them, and creating one per
 * render made them drop the match's own 3D view (black screen, then a fall back to 2D).
 */
export function graphicsCard(): string | null {
  if (card !== undefined) return card;
  try {
    const gl = document.createElement("canvas").getContext("webgl2", { powerPreference: "high-performance" });
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    card = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "") : null;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    card = null;
  }
  return card;
}

/** What a graphics card can probably take. */
export function levelFor(name: string, cores: number): Level {
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) return 0;
  const strong = /nvidia|geforce|quadro|rtx|gtx|radeon (rx|pro)|\barc\b|apple (m\d|gpu)|adreno \(tm\) [78]\d\d/i.test(name);
  if (strong && cores > 4) return 3;
  return cores <= 2 ? 1 : 2;
}
