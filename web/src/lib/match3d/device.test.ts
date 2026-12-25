import { describe, expect, it } from "vitest";

import { levelFor } from "./device";

describe("picture quality for a device", () => {
  it.each([
    ["ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)", 8, 0],
    ["ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)", 8, 0],
    ["ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)", 12, 3],
    ["ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)", 12, 3],
    ["ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)", 8, 3],
    ["Adreno (TM) 740", 8, 3],
    ["ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)", 8, 2],
    ["Adreno (TM) 619", 8, 2],
    ["Mali-G57", 8, 2],
    ["Mali-G52", 2, 1],
  ])("%s with %i cores → level %i", (card, cores, level) => {
    expect(levelFor(card, cores)).toBe(level);
  });
});
