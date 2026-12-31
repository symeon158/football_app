/** The sky over the ground: its colours at that hour, clouds, stars and the glow around the sun. Browser-only (three.js, no React). */
import * as THREE from "three";

import { DRAWN } from "./build";
import type { Daylight } from "./mood";

export class Sky {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly time = { value: 0 };

  constructor({ mood: { sky: s }, sun }: Daylight) {
    const c = (hex: string, k = 1) => ({ value: new THREE.Color(hex).multiplyScalar(k) });
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: this.time, uTop: c(s.top), uMiddle: c(s.middle), uLow: c(s.low), uGlow: c(...s.glow), uCloud: c(s.clouds[0]), uClouds: { value: s.clouds[1] }, uStars: { value: s.stars }, uSun: { value: sun } },
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: "varying vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: `
        uniform vec3 uTop, uMiddle, uLow, uGlow, uCloud, uSun;
        uniform float uTime, uClouds, uStars;
        varying vec3 vWay;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3. - 2. * f);
          return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
        }
        float cloud(vec2 p) { return noise(p) * .5 + noise(p * 2.1 + 3.7) * .27 + noise(p * 4.3 + 9.1) * .15 + noise(p * 8.9) * .08; }
        void main() {
          vec3 d = normalize(vWay);
          float h = max(d.y, 0.);
          vec3 col = mix(mix(uLow, uMiddle, smoothstep(0., .22, h)), uTop, smoothstep(.16, .75, h));
          float near = max(dot(d, normalize(uSun)), 0.);
          col += uGlow * (pow(near, 5.) * .55 + pow(near, 40.) * .7) * (1. - h * .6);
          col += uGlow * smoothstep(.9994, .9998, near) * 6. * step(.01, uSun.y);
          if (d.y > .02) {
            // Clouds lie on a flat ceiling: small and close together towards the horizon.
            vec2 p = d.xz / (d.y + .14) * 1.5 + uTime * vec2(.004, .0016);
            float thick = smoothstep(.5, .78, cloud(p)) * uClouds * smoothstep(.02, .16, d.y);
            col = mix(col, mix(uCloud, col, .25) * (.78 + .4 * cloud(p * 1.9 + 5.)) + uGlow * pow(near, 7.) * .3, thick * .8);
            if (uStars > 0.) {
              vec2 q = vec2(atan(d.x, d.z) * 90., d.y * 130.), cell = floor(q);
              float one = hash(cell), far = length(fract(q) - .5 - (vec2(hash(cell + 7.), hash(cell + 13.)) - .5) * .6);
              col += vec3(.8, .88, 1.) * step(.965, one) * smoothstep(.13, .0, far) * uStars * (.5 + .5 * hash(cell + 3.)) * (1. - thick) * smoothstep(.06, .3, d.y);
            }
          }
          gl_FragColor = vec4(col, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(440, 32, 20), m);
    this.mesh.renderOrder = DRAWN.sky;
    this.mesh.frustumCulled = false;
  }

  /** The sky is as far away for every camera. */
  update(dt: number, eye: THREE.Vector3) {
    this.time.value += dt;
    this.mesh.position.set(eye.x, 0, eye.z);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
