/**
 * What the footballers are made of: skin that light sinks into, eyes that look around and blink,
 * hair with the shine of strands, and kits of woven cloth that flutters when its owner runs.
 * Browser-only (three.js, no React).
 */
import * as THREE from "three";

import type { Face } from "@/lib/match3d/footballer";
import { B } from "@/lib/match3d/motion";

import { PRINT, type Kit } from "./kits";
import type { Head, Squad } from "./squad";

/**
 * Light that sinks into skin comes out a little further on, and redder: where the light ends, the
 * edge is soft and warm, and the shade behind it is never green, however green the grass around.
 * `gSkin` (0–1) says how much of a place is skin.
 */
const SKIN_SHADE = "reflectedLight.indirectDiffuse *= mix(vec3(1.), vec3(1.17, .96, .9), gSkin);";
const SKIN_LIGHT = THREE.ShaderChunk.lights_physical_pars_fragment
  .replace("vec3 irradiance = dotNL * directLight.color;", `vec3 irradiance = dotNL * directLight.color;
    vec3 around = saturate((dot(geometryNormal, directLight.direction) + vec3(.18, .1, .075)) / vec3(1.18, 1.1, 1.075));
    vec3 soaked = mix(vec3(dotNL), around, gSkin) * directLight.color;`)
  .replace("reflectedLight.directDiffuse += irradiance * diffuseBRDF", "reflectedLight.directDiffuse += soaked * diffuseBRDF");

const colour = (hex: string) => new THREE.Color(hex);

export type BodyLook = { kit: Kit; kitMap: THREE.Texture; prints: THREE.Texture | null; cell: number; skin: THREE.Color; boots: string; /** Slim (negative) or strong: metres of muscle. */ build?: number };

/** What changes about a body during the match. */
export type BodyControls = {
  /** Arms and legs take the tone of the face; a substitute has another face. */
  skin: (c: THREE.Color) => void;
  /** Seconds of flutter so far, and how strong it is (metres). */
  flow: THREE.Vector2;
  /** How far loose cloth hangs behind the body (metres). */
  sway: THREE.Vector3;
  /** Sweat, and grass stains (0–1). */
  worn: THREE.Vector2;
};

/** Soft noise in space (0–1), for everything that must not look even. */
const NOISE = `
  float grain(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float curls(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    vec2 o = vec2(0., 1.);
    vec4 a = vec4(grain(i), grain(i + o.yxx), grain(i + o.xyx), grain(i + o.yyx)), b = vec4(grain(i + o.xxy), grain(i + o.yxy), grain(i + o.xyy), grain(i + 1.));
    a = mix(a, b, f.z);
    a.xy = mix(a.xz, a.yw, f.x);
    return mix(a.x, a.y, f.y);
  }`;

/** The body: skin in the player's own tone, the kit, name and number, boots, gloves. */
export function bodyMaterial(squad: Squad, look: BodyLook): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: squad.body.map, normalMap: squad.body.normal, normalScale: new THREE.Vector2(1.25, -1.25), roughness: 0.8, side: THREE.DoubleSide }); // both sides: the inside of the collar and shorts
  const s = squad.body.skin, { kit } = look;
  const cx = look.cell % PRINT.cols, cy = Math.floor(look.cell / PRINT.cols);
  const uniforms = {
    uKit: { value: look.kitMap },
    uPrint: { value: look.prints },
    uPrintCell: { value: new THREE.Vector4(cx / PRINT.cols, cy / PRINT.rows, 1 / PRINT.cols, 1 / PRINT.rows) },
    uPrintOn: { value: look.prints ? 1 : 0 },
    uInk: { value: colour(kit.ink) },
    uOutline: { value: colour(kit.outline) },
    uShortsInk: { value: colour(kit.shorts === kit.shirt ? kit.second : kit.shirt) },
    uSkin: { value: new THREE.Color() },
    uBoots: { value: colour(look.boots) },
    uSleeves: { value: colour(kit.sleeves ?? "#000000") },
    uGloves: { value: colour(kit.gloves ?? "#000000") },
    uLong: { value: new THREE.Vector2(kit.sleeves ? 1 : 0, kit.gloves ? 1 : 0) },
    uFlow: { value: new THREE.Vector2() },
    uSway: { value: new THREE.Vector3() },
    uWorn: { value: new THREE.Vector2() },
    uBuild: { value: look.build ?? 0 },
  };
  const controls: BodyControls = { skin: (c) => void uniforms.uSkin.value.setRGB(c.r / s.r, c.g / s.g, c.b / s.b), flow: uniforms.uFlow.value, sway: uniforms.uSway.value, worn: uniforms.uWorn.value };
  controls.skin(look.skin);
  m.userData = controls;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        attribute float zone;
        uniform vec2 uFlow;
        uniform vec3 uSway;
        uniform float uBuild;
        varying vec3 vAt;
        varying float vZone, vRipple;
        varying vec2 vArm;
        float isBone(float a, float b) { vec4 d = step(abs(skinIndex - a), vec4(.5)) + step(abs(skinIndex - b), vec4(.5)); return dot(d, skinWeight); }`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vZone = zone;
        vArm.y = isBone(${B.handL}., ${B.handR}.);
        vArm.x = vArm.y + isBone(${B.foreL}., ${B.foreR}.) + isBone(${B.armL}., ${B.armR}.);
        vAt = position;
        // Nobody is built like the next man: shoulders, chest, arms and legs (not neck, hands and feet).
        float trunk = isBone(${B.pelvis}., ${B.spine}.) + isBone(${B.spine1}., ${B.chest}.) + isBone(${B.clavL}., ${B.clavR}.);
        float muscle = trunk * smoothstep(1.47, 1.36, position.y) + isBone(${B.armL}., ${B.armR}.) + .55 * isBone(${B.foreL}., ${B.foreR}.) + isBone(${B.thighL}., ${B.thighR}.) + .6 * isBone(${B.calfL}., ${B.calfR}.);
        transformed += normal * uBuild * muscle;
        // Loose cloth flutters: the lower half of the shirt, the sleeves and the legs of the shorts.
        vRipple = 0.;
        if (zone > .5 && zone < 2.5) {
          float loose = zone < 1.5 ? max(smoothstep(1.34, 1.02, position.y), .7 * smoothstep(.2, .3, abs(position.x))) : smoothstep(.86, .56, position.y);
          float a = position.y * 27. + position.x * 13. - uFlow.x * 12., b = position.y * 15. - position.z * 24. + uFlow.x * 17.;
          transformed += normal * (sin(a) * .6 + sin(b) * .4) * loose * uFlow.y;
          // It lags behind the body, but never through it.
          vec3 lag = uSway * loose * (zone < 1.5 ? .5 : .6);
          transformed += lag - normal * min(0., dot(lag, normal));
          vRipple = (cos(a) * 16. + cos(b) * 6.) * loose * uFlow.y;
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vAt;
        varying float vZone, vRipple;
        varying vec2 vArm;
        uniform vec2 uWorn;
        ${NOISE}
        uniform sampler2D uKit, uPrint;
        uniform vec4 uPrintCell;
        uniform float uPrintOn;
        uniform vec3 uInk, uOutline, uShortsInk, uSkin, uBoots, uSleeves, uGloves;
        uniform vec2 uLong;
        float gRough, gSkin = 0., gCloth = 0., gKnit = 0.;`)
      .replace("#include <lights_physical_pars_fragment>", SKIN_LIGHT)
      .replace("#include <map_fragment>", `#include <map_fragment>
        gRough = .62;
        if (vZone < .5) {
          float shade = dot(diffuseColor.rgb, vec3(.35, .5, .15)) * 2.6;
          float sleeve = smoothstep(.45, .55, vArm.x) * uLong.x;
          float glove = smoothstep(.42, .5, vArm.y) * uLong.y;
          diffuseColor.rgb *= uSkin;
          diffuseColor.rgb = mix(diffuseColor.rgb, uSleeves * mix(1., shade, .35), sleeve);
          diffuseColor.rgb = mix(diffuseColor.rgb, uGloves * mix(1., shade, .55), glove);
          gCloth = max(sleeve, glove);
          gSkin = 1. - gCloth;
          gRough = mix(.54 - .17 * uWorn.x, .85, gCloth);
        } else if (vZone < 3.5) {
          vec3 cloth = texture2D(uKit, vMapUv).rgb;
          if (uPrintOn > .5) {
            if (vZone < 1.5) {
              vec2 p = vec2((${PRINT.x1} - vMapUv.x) / ${(PRINT.x1 - PRINT.x0).toFixed(4)}, (${PRINT.top} - vMapUv.y) / ${(PRINT.top - PRINT.bottom).toFixed(4)});
              if (p.x > 0. && p.x < 1. && p.y > 0. && p.y < 1.) {
                vec2 ink = texture2D(uPrint, uPrintCell.xy + p * uPrintCell.zw).rg;
                cloth = mix(cloth, uOutline, smoothstep(.35, .65, ink.g));
                cloth = mix(cloth, uInk, smoothstep(.35, .65, ink.r));
              }
            } else if (vZone < 2.5) {
              // The number again, small, on one leg of the shorts.
              vec2 p = (vMapUv - vec2(.167, .134)) / vec2(.046, .04);
              if (p.x > 0. && p.x < 1. && p.y > 0. && p.y < 1.) cloth = mix(cloth, uShortsInk, smoothstep(.35, .65, texture2D(uPrint, uPrintCell.xy + vec2(p.x, mix(.28, .92, p.y)) * uPrintCell.zw).r));
            }
          }
          // Knitted: rows of tiny loops, ribs on the socks. From further away they blend into one.
          vec2 k = vZone > 2.5 ? vec2(vMapUv.x * 210., vMapUv.y * 130.) : vMapUv * 330.;
          float fine = clamp(1.25 - length(fwidth(k)) * 1.3, 0., 1.);
          k.x += .5 * step(.5, fract(k.y * .5));
          vec2 c = abs(fract(k) - .5);
          gKnit = (vZone > 2.5 ? smoothstep(.5, .1, c.x) - .55 : smoothstep(.5, .16, length(c)) - .5) * fine;
          diffuseColor.rgb *= cloth * 1.5 * (1. + gKnit * .16);
          gCloth = 1.;
          gRough = vZone > 1.5 && vZone < 2.5 ? .7 : .78;
        } else {
          diffuseColor.rgb *= uBoots;
          gRough = .36;
        }
        // Sweat darkens the shirt on the chest, along the spine and under the arms.
        if (vZone > .5 && vZone < 1.5 && uWorn.x > .05) {
          float wet = smoothstep(.15, .02, abs(vAt.x)) * smoothstep(1.0, 1.32, vAt.y) + smoothstep(.1, .0, distance(vec2(abs(vAt.x), vAt.y), vec2(.19, 1.3)));
          diffuseColor.rgb *= 1. - .3 * uWorn.x * smoothstep(.35, .75, wet * (.55 + .6 * curls(vAt * 26.)));
        }
        // Grass and earth from sliding: hip, knees and shins, one side more than the other.
        if (uWorn.y > .02 && vAt.y < 1.2 && vAt.y > .1) {
          float low = smoothstep(1.15, .85, vAt.y) * (vAt.x > 0. ? 1. : .55);
          float smear = curls(vec3(vAt.x * 11., vAt.y * 6., vAt.z * 11.)) * .7 + curls(vAt * 90.) * .3;
          float stain = low * smoothstep(.8 - .3 * uWorn.y, .9 - .25 * uWorn.y, smear);
          diffuseColor.rgb = diffuseColor.rgb * mix(vec3(1.), vec3(.42, .5, .16), stain) + vec3(.012, .013, .003) * stain;
        }`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = gRough;")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        normal = normalize(normal + vec3(0., vRipple, 0.) + gKnit * gCloth * vec3(.05, .08, 0.));`)
      .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>
        // Cloth is matt, with a soft bloom where it turns away from the eye.
        material.specularColor *= mix(1., .45, gCloth) * mix(1., .75, gSkin);
        material.specularColorBlended *= mix(1., .45, gCloth) * mix(1., .75, gSkin);`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        ${SKIN_SHADE}
        reflectedLight.indirectDiffuse += diffuseColor.rgb * gCloth * .22 * pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 3.);`);
  };
  m.customProgramCacheKey = () => "footballer-body-5";
  return m;
}

/** Some light comes through hair: shadows on it are softer. `share` (code) is how much of them stays. */
const THROUGH = (share: string) => THREE.ShaderChunk.lights_fragment_begin.replaceAll("directionalLightShadow.shadowIntensity", `directionalLightShadow.shadowIntensity * ${share}`);

/** Shine along the strands of hair (a band that runs round the head, as on real hair). `amount` is code. */
const STRANDS = (amount: string) => `#include <lights_fragment_end>
  {
    vec3 along = normalize(vHeadUp - geometryNormal * dot(geometryNormal, vHeadUp));
    // Every strand a little different: the picture's light and dark strands shift the shine and break it up.
    float strand = dot(diffuseColor.rgb, vec3(.33)), fine = clamp(strand * 9., .12, 1.);
    along = normalize(along + geometryNormal * (strand * 2.4 - .1));
    float strands = ${amount} * fine;
    #if NUM_DIR_LIGHTS > 0
      for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
        vec3 to = directionalLights[i].direction;
        float t = dot(along, normalize(to + geometryViewDir)), shine = sqrt(max(0., 1. - t * t));
        reflectedLight.directSpecular += strands * directionalLights[i].color * saturate(dot(geometryNormal, to) + .25) * (pow(shine, 120.) * .009 + pow(shine, 24.) * diffuseColor.rgb * .16);
      }
    #endif
  }`;
const headUp = (vertex: string) => vertex.replace("#include <common>", "#include <common>\nvarying vec3 vHeadUp;").replace("#include <begin_vertex>", `#include <begin_vertex>
  vHeadUp = vec3(0., 1., 0.);
  #ifdef USE_SKINNING
    vHeadUp = mat3(skinMatrix) * vHeadUp;
  #endif
  vHeadUp = normalize(normalMatrix * vHeadUp);`);

/** Even black hair is not black: light gets in between the curls and out again. `curly` gives dark hair (`dark` 0–1) its grain, from `at` (metres on the head); `blur`: how coarse the picture is there. */
const CURLS = `
  float gCurl = .5;
  ${NOISE}
  vec3 curly(vec3 colour, float dark, vec3 at, float blur) {
    if (dark < .01) return colour;
    gCurl = mix(.5, curls(at * 230.) * .6 + curls(at * 100.) * .4, dark * clamp(1.6 - blur * .35, 0., 1.));
    return colour + vec3(.0125, .0095, .008) * dark * (.2 + 1.6 * gCurl);
  }`;

/** Hair cards: cut out, seen from both sides, lit as one soft volume, darker towards the inside. At the roots, where a card is cut off straight, it gets dark and ragged. */
export function hairMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, color: "#d8d4d0", alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.3 });
  const sway = { value: new THREE.Vector3() };
  m.userData = { sway: sway.value };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSway = sway;
    sh.vertexShader = headUp(sh.vertexShader).replace("#include <common>", "#include <common>\nattribute float brow; // here: 1 where a card is cut off\nuniform vec3 uSway;\nvarying float vCut;\nvarying vec3 vAt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = position;\nvCut = brow;\n// Long hair swings: the further from the scalp, the more.\ntransformed += uSway * 1.1 * smoothstep(.11, .24, distance(position, vec3(0., 1.68, .02)));");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying float vCut;
        varying vec3 vHeadUp, vAt;
        ${CURLS}`)
      .replace("#include <normal_fragment_begin>", `vec3 normal = normalize(vNormal * .8 + normalize(vViewPosition) * .6 + (gCurl - .5) * vec3(.5, .7, 0.));
        vec3 nonPerturbedNormal = normal;`)
      // From further away the picture's strands blur together: keep the hair as full as up close.
      .replace("#include <map_fragment>", `#include <map_fragment>
        vec2 px = fwidth(vMapUv) * 512.;
        diffuseColor.a *= 1. + clamp(log2(max(max(px.x, px.y), 1.)), 0., 5.) * .16;
        // Loose strands lie on top of others: the thin edges catch the light, the middle is dark.
        float dark = 1. - smoothstep(.02, .08, dot(diffuseColor.rgb, vec3(.333)));
        diffuseColor.rgb *= mix(mix(1.25, 1., dark), mix(.82, 1., dark), smoothstep(.5, 1., diffuseColor.a));
        diffuseColor.rgb = curly(diffuseColor.rgb, dark, vAt, max(px.x, px.y));
        diffuseColor.rgb *= 1. - vCut * vCut * mix(.6, .3, dark);
        if (vCut > .6) diffuseColor.a *= smoothstep(1.02, .9, vCut + (curls(vAt * 240.) - .5) * .5);`)
      .replace("#include <opaque_fragment>", `outgoingLight += vec3(.018, .015, .013) * pow(1. - saturate(dot(normalize(vNormal), normalize(vViewPosition))), 2.5) * (.3 + gCurl) * (1. - .7 * vCut);
        #include <opaque_fragment>`)
      .replace("#include <lights_fragment_begin>", THROUGH(".6"))
      .replace("#include <lights_fragment_end>", STRANDS("(1. - .7 * vCut)"));
  };
  m.customProgramCacheKey = () => "footballer-hair-11";
  return m;
}

export type HeadMaterials = THREE.Material[];

/** Where things are in every face's texture. */
const EYE = "vec2(.262, .932)", LIPS = "vec2(.5, .402)", NOSE = "vec2(.5, .3)", CHEEK = "vec2(.405, .325)";
/** Both eyeballs lie flat on the texture: so far does the iris move on it when an eye turns by one radian. */
const EYE_TURN = 0.034;

/** What changes about a face during the match: where the eyes look (on the texture) and how far the lids are closed; the mouth, a smile, the eyebrows. */
export type FaceControls = { eyes: THREE.Vector3; mood: THREE.Vector3; /** x: sweat (0–1). */ worn: THREE.Vector2 };
export function setFace(to: FaceControls, f: Face) {
  to.eyes.set(Math.sin(f.yaw) * EYE_TURN, Math.sin(f.pitch) * EYE_TURN, f.lid);
  to.mood.set(f.mouth, f.smile, f.brow);
}

/** The muscles of the face: the jaw turns about its joints in front of the ears, the corners of the mouth and the eyebrows go up or down. */
const MUSCLES = `#include <begin_vertex>
  float jaw = mod(zone, 256.) / 255., corner = floor(zone / 256.) / 127., open = uMood.x * .3 * jaw;
  vec2 hinge = vec2(1.618, .025), from = transformed.yz - hinge;
  transformed.yz = hinge + vec2(from.x * cos(open) - from.y * sin(open), from.x * sin(open) + from.y * cos(open));
  transformed += corner * uMood.y * vec3(sign(position.x) * .0055, .0045, -.003);
  transformed.y += brow * uMood.z * .0055;
  vDeep = position.z;
  vAt = position;
  vRound = position - vec3(0., 1.68, .02);
  #ifdef USE_SKINNING
    vRound = mat3(skinMatrix) * vRound;
  #endif
  vRound = normalMatrix * vRound;`;

/** Skin has a soft shine, most of it on the nose, forehead and lips; eyes are wet; the dark hair painted on the same picture shines along its strands. */
function faceMaterial(h: Head) {
  const m = new THREE.MeshStandardMaterial({ map: h.map, normalMap: h.normal, normalScale: new THREE.Vector2(1.3, -1.3), roughness: 0.6 });
  const uniforms = { uEyes: { value: new THREE.Vector3() }, uMood: { value: new THREE.Vector3() }, uWorn: { value: new THREE.Vector2() } }, controls: FaceControls = { eyes: uniforms.uEyes.value, mood: uniforms.uMood.value, worn: uniforms.uWorn.value };
  m.userData = controls;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = headUp(sh.vertexShader).replace("#include <common>", "#include <common>\nattribute float zone, brow;\nuniform vec3 uMood;\nvarying float vDeep;\nvarying vec3 vAt, vRound;").replace("#include <begin_vertex>", MUSCLES);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vHeadUp;\nvarying float vDeep;\nvarying vec3 vAt, vRound;\nuniform vec3 uEyes;\nuniform vec2 uWorn;\nfloat gSkin = 0., gFace = 1., gEye = 0., gMouth = 0.;" + CURLS)
      .replace("#include <lights_physical_pars_fragment>", SKIN_LIGHT)
      .replace("#include <map_fragment>", `
        vec2 eye = vMapUv - ${EYE}; // on the eyeball: to his left, and downwards
        float middle = length(eye), ball = step(middle, .058);
        diffuseColor *= texture2D(map, vMapUv - uEyes.xy * ball);
        gEye = 1. - smoothstep(.047, .056, middle);
        gMouth = step(.622, vMapUv.y) * step(vMapUv.x, .135 + (vMapUv.y - .6) * .36) * (1. - ball); // teeth and tongue
        gFace = max(smoothstep(.012, .05, dot(diffuseColor.rgb, vec3(.333))), max(gMouth, ball)); // the rest is painted hair
        vec2 px = fwidth(vMapUv) * 1024.;
        diffuseColor.rgb = curly(diffuseColor.rgb, 1. - gFace, vAt, max(px.x, px.y) * .5);
        float lid = 0.;
        if (gEye > 0.) {
          // The white of the eye, a little pink towards the corners, in the shade of the lid above.
          vec3 white = vec3(.53, .505, .485) * (1. - .5 * smoothstep(.014, .04, middle)) * (1. - .45 * smoothstep(.004, -.026, eye.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(white, diffuseColor.rgb, .22), gEye * smoothstep(.0168, .0205, length(eye - uEyes.xy)));
          // The upper lid: it comes down for a blink, and along with the eye when that looks down.
          float edge = mix(-.0235, .0125, uEyes.z) + max(0., uEyes.y) * .7 * (1. - uEyes.z) + eye.x * eye.x * 9., lash = 1. - .85 * exp(-pow((eye.y - edge) / .0028, 2.));
          lid = gEye * max(smoothstep(edge + .0012, edge - .0012, eye.y), smoothstep(.9, 1., uEyes.z));
          diffuseColor.rgb = mix(diffuseColor.rgb, texture2DLodEXT(map, ${CHEEK}, 3.).rgb * .8 * lash, lid);
          gEye -= lid;
        } else if (gMouth > 0.) {
          float light = smoothstep(.085, .132, vDeep); // darker the deeper inside
          diffuseColor.rgb = mix(vec3(.02, .004, .004), diffuseColor.rgb, light) * light;
        }
        gSkin = gFace * (1. - gMouth) * (1. - ball) + lid;`)
      .replace("#include <roughnessmap_fragment>", `vec2 lips = (vMapUv - ${LIPS}) / vec2(.05, .014), nose = (vMapUv - ${NOSE}) / vec2(.05, .15);
        float skin = roughness - .15 * uWorn.x - .1 * exp(-dot(nose, nose)) - .2 * exp(-dot(lips, lips));
        float roughnessFactor = mix(mix(1., skin, gFace), .09, gEye);`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, gEye));
        normal = normalize(mix(normal, normalize(vRound), .7 * (1. - gFace) * smoothstep(1.64, 1.7, vAt.y))); // hair: lit like the round head it covers`)
      .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>
        float wet = mix(mix(mix(.2, .8, gFace), 1.3, gEye), .15, gMouth);
        material.specularColor *= wet;
        material.specularColorBlended *= wet;`)
      .replace("#include <lights_fragment_begin>", THROUGH("mix(.6, 1., gFace)"))
      .replace("#include <lights_fragment_end>", STRANDS("1. - gFace") + SKIN_SHADE)
      // An eye lies deep between the lids: less light reaches it than the skin around it.
      .replace("#include <opaque_fragment>", `outgoingLight *= mix(1., .82, gEye) * mix(1., .6, gMouth);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "footballer-face-13";
  return m;
}

/** The first one is the face (its `userData` are {@link FaceControls}), a second one loose hair. */
export const headMaterials = (h: Head): HeadMaterials => [
  faceMaterial(h),
  ...(h.hair && h.hairMap ? [hairMaterial(h.hairMap)] : []),
];
