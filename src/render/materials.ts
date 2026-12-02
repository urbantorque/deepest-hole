/**
 * Lane A render: the ONE terrain material plus lamp-aware variants (SPEC §18, §4 lamp, §3.1).
 *
 * Every lit material here is a MeshLambertMaterial patched with onBeforeCompile so it shares one
 * set of uniforms (`LampUniforms`): lamp darkness around the player, lit regions (discovered rooms,
 * Gerald's cavern, Wendy's pass), daylight near the surface, heat shimmer, event tint and Void
 * phasing. Variants:
 *  - 'chunk'   terrain chunks: per-vertex aGlow (glowing veins/cracks resist darkness) and aPhase
 *              (core/phase.ts phaseOffset; -1 = not a phase block; uTime = ctx.clock.gameS;
 *              SKY_MARK = a Void back wall that shows the parallax starfield, Roadmap Phase 3).
 *              Phase blocks (Roadmap Phase 3, lane V): solid = glass with a bright rim; phased = a
 *              faint outline with drifting shimmer lines over the starfield; a square iris opens or
 *              closes over voidArt.phase.fadeS on the solid side of each change (the ghost always
 *              covers the logical phased window), with a tell before each change (voidlook.ts).
 *  - 'content' instanced contents: per-instance aFx = (glow, glint); glint makes Rare+ ore and finds
 *              twinkle in the dark; glint > 1.5 = animated rainbow (Secret).
 *  - 'lit'     createLitMaterial() for characters/props: vertex colours + lamp darkness; emissive
 *              materials resist darkness.
 */
import { Color, MeshLambertMaterial, ShaderMaterial, Vector2, Vector3, Vector4, type Material } from 'three';
import { BALANCE } from '../config/balance';
import { PHASE_RIM, SKY_NEBULA } from './palette';

export const MAX_LIGHTS = 8;
/** aPhase value of a Void back wall that shows the starfield (phase blocks use 0..1, plain -1). */
export const SKY_MARK = -2;

export interface LampUniforms {
  uLampPos: { value: Vector2 };
  uLampRadius: { value: number };
  uMinLight: { value: number };
  /** World y where surface daylight has fully faded (daylight ramps up over 13 units above it). */
  uDayY: { value: number };
  uLightRect: { value: Vector4[] };
  uLightStr: { value: Float32Array };
  uLightCount: { value: number };
  /** Game seconds (pauses with the game): drives Void phasing so it matches mechanics.isPhased. */
  uTime: { value: number };
  /** Render seconds: cosmetic animation (glints, wiggle, shimmer) keeps running in menus. */
  uRealTime: { value: number };
  uHeat: { value: number };
  uTint: { value: Color };
  uPhaseOn: { value: number };
  uPhaseCycle: { value: number };
  // ---- Roadmap Phase 3 (lane V): Void art pass ----
  /** 1 = full motion, 0 = prefers-reduced-motion (no twinkle, no drifting shimmer, no tell flicker). */
  uMotion: { value: number };
  /** Phase blocks: change duration and tell (s), outline width (cells), rim colour. */
  uPhaseFade: { value: number };
  uPhaseTell: { value: number };
  uPhaseRim: { value: number };
  uPhaseRimCol: { value: Color };
  /** Starfield: z of the near/mid/far star planes, nebula plane z and colours, star brightness. */
  uSkyDepth: { value: Vector3 };
  uSkyNebZ: { value: number };
  uSkyNebA: { value: Color };
  uSkyNebB: { value: Color };
  uSkyNebC: { value: Color };
  uSkyStar: { value: number };
  /** 1 = full detail; 0 once the renderer dropped to DPR 1 for slow frames (no far stars, one nebula octave). */
  uSkyLod: { value: number };
}

export function createLampUniforms(): LampUniforms {
  const va = BALANCE.voidArt;
  const rects: Vector4[] = [];
  for (let i = 0; i < MAX_LIGHTS; i++) rects.push(new Vector4(0, 0, -1, -1));
  return {
    uLampPos: { value: new Vector2(25.5, 0.5) },
    uLampRadius: { value: 3 },
    uMinLight: { value: 0.3 },
    uDayY: { value: -16 },
    uLightRect: { value: rects },
    uLightStr: { value: new Float32Array(MAX_LIGHTS) },
    uLightCount: { value: 0 },
    uTime: { value: 0 },
    uRealTime: { value: 0 },
    uHeat: { value: 0 },
    uTint: { value: new Color(1, 1, 1) },
    uPhaseOn: { value: BALANCE.mechanics.void.phaseOnS },
    uPhaseCycle: { value: BALANCE.mechanics.void.phaseCycleS },
    uMotion: { value: 1 },
    uPhaseFade: { value: Math.max(0.01, va.phase.fadeS) },
    uPhaseTell: { value: Math.max(0.01, va.phase.tellS) },
    uPhaseRim: { value: va.phase.outline },
    uPhaseRimCol: { value: new Color(PHASE_RIM) },
    uSkyDepth: { value: new Vector3(va.sky.nearZ, va.sky.midZ, va.sky.farZ) },
    uSkyNebZ: { value: va.sky.nebulaZ },
    uSkyNebA: { value: new Color(SKY_NEBULA[0]) },
    uSkyNebB: { value: new Color(SKY_NEBULA[1]) },
    uSkyNebC: { value: new Color(SKY_NEBULA[2]) },
    uSkyStar: { value: va.sky.starBrightness },
    uSkyLod: { value: 1 },
  };
}

const VERT_PARS = /* glsl */ `
uniform float uHeat;
uniform float uRealTime;
varying vec3 vLampWorld;
#ifdef LAMP_CHUNK
attribute float aGlow;
attribute float aPhase;
varying float vGlow;
varying float vPhase;
#endif
#ifdef LAMP_CONTENT
attribute vec2 aFx;
varying vec2 vFx;
#endif
`;

const VERT_BEGIN = /* glsl */ `
#include <begin_vertex>
#ifdef WIGGLE
{
  #ifdef USE_INSTANCING
  float wSeed = instanceMatrix[3].x * 3.1 + instanceMatrix[3].y * 1.7;
  #else
  float wSeed = 0.0;
  #endif
  float wAmt = clamp(position.z * 4.0 + 0.3, 0.0, 1.0);
  transformed.x += sin(uRealTime * 7.0 + wSeed) * 0.045 * wAmt;
  transformed.y += cos(uRealTime * 5.3 + wSeed) * 0.03 * wAmt;
}
#endif
`;

const VERT_PROJECT = /* glsl */ `
#include <project_vertex>
{
  vec4 lw = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  lw = instanceMatrix * lw;
  #endif
  lw = modelMatrix * lw;
  vLampWorld = lw.xyz;
}
#ifdef LAMP_CHUNK
vGlow = aGlow;
vPhase = aPhase;
#endif
#ifdef LAMP_CONTENT
vFx = aFx;
#endif
if (uHeat > 0.001) {
  vec2 ndc = gl_Position.xy / gl_Position.w;
  float edge = smoothstep(0.35, 1.15, length(ndc));
  float amt = uHeat * edge * gl_Position.w;
  gl_Position.x += sin(ndc.y * 9.0 + uRealTime * 6.0) * 0.010 * amt;
  gl_Position.y += cos(ndc.x * 7.0 + uRealTime * 4.7) * 0.007 * amt;
}
`;

const FRAG_PARS = /* glsl */ `
uniform vec2 uLampPos;
uniform float uLampRadius;
uniform float uMinLight;
uniform float uDayY;
uniform vec4 uLightRect[${MAX_LIGHTS}];
uniform float uLightStr[${MAX_LIGHTS}];
uniform int uLightCount;
uniform float uTime;
uniform float uRealTime;
uniform vec3 uTint;
uniform float uPhaseOn;
uniform float uPhaseCycle;
varying vec3 vLampWorld;
#ifdef LAMP_CHUNK
varying float vGlow;
varying float vPhase;
#endif
#ifdef LAMP_CONTENT
varying vec2 vFx;
#endif
float dhLight(vec3 wp) {
  float d = length(wp.xy - uLampPos);
  float l = 1.0 - smoothstep(uLampRadius - 1.25, uLampRadius + 1.25, d);
  l = max(l, smoothstep(uDayY, uDayY + 13.0, wp.y));
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    vec4 r = uLightRect[i];
    vec2 o = max(r.xy - wp.xy, wp.xy - r.zw);
    float outside = max(o.x, o.y);
    l = max(l, (1.0 - smoothstep(-0.5, 1.75, outside)) * uLightStr[i]);
  }
  return max(l, uMinLight);
}
vec3 dhRainbow(float t) {
  return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
}
#ifdef LAMP_CHUNK
uniform float uMotion;
uniform float uPhaseFade;
uniform float uPhaseTell;
uniform float uPhaseRim;
uniform vec3 uPhaseRimCol;
uniform vec3 uSkyDepth;
uniform float uSkyNebZ;
uniform vec3 uSkyNebA;
uniform vec3 uSkyNebB;
uniform vec3 uSkyNebC;
uniform float uSkyStar;
uniform float uSkyLod;
float dhHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float dhNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = dhHash(i);
  float b = dhHash(i + vec2(1.0, 0.0));
  float c = dhHash(i + vec2(0.0, 1.0));
  float d = dhHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
// One star plane: at most one star per grid cell (kept off the cell border so its glow never
// crosses it), anti-aliased with the pixel footprint w on that plane so far stars never vanish.
// Cells are 25 to 80 px wide, so the empty-cell early return is coherent across neighbouring pixels.
vec3 dhStars(vec2 q, float cell, float density, float radius, float w, float seed) {
  vec2 g = q / cell;
  vec2 id = floor(g);
  vec2 f = fract(g);
  float h = dhHash(id + seed);
  if (h > density) return vec3(0.0);
  float h2 = dhHash(id + seed + 17.31);
  float h3 = dhHash(id + seed + 41.73);
  vec2 c = 0.2 + 0.6 * vec2(h2, h3);
  float d = length((f - c) * cell);
  float r = radius * (0.55 + 0.9 * fract(h * 7.13));
  float rr = max(r, w * 0.8);
  float b = (1.0 - smoothstep(rr * 0.4, rr + w, d)) * min(1.0, r / rr);
  b += exp(-d * d / (rr * rr * 9.0)) * 0.16;
  float tw = 1.0 - uMotion * 0.4 * (0.5 + 0.5 * sin(uRealTime * (0.8 + 2.2 * h2) + h3 * 6.2832));
  vec3 col = mix(vec3(0.72, 0.8, 1.0), vec3(0.94, 0.8, 1.0), h3);
  col = mix(col, vec3(1.0), step(0.6, h2) * 0.6);
  return col * (b * tw);
}
// Deep space behind a dug Void cell: each plane is sampled where the camera ray through this
// back-wall pixel meets it (voidlook.ts skyPlanePoint), so farther planes drift slower.
vec3 dhSky(vec3 wp, float px) {
  vec3 d = wp - cameraPosition;
  float iz = 1.0 / d.z;
  float tn = (uSkyNebZ - cameraPosition.z) * iz;
  vec2 qn = cameraPosition.xy + d.xy * tn;
  float n = dhNoise(qn * 0.045);
  if (uSkyLod > 0.5) n = n * 0.62 + dhNoise(qn * 0.13 + 7.3) * 0.38;
  float m = dhNoise(qn * 0.03 + 19.1);
  vec3 col = mix(uSkyNebA, uSkyNebB, smoothstep(0.25, 0.75, m)) * smoothstep(0.3, 0.8, n);
  col += uSkyNebC * smoothstep(0.62, 0.95, n);
  float t0 = (uSkyDepth.x - cameraPosition.z) * iz;
  float t1 = (uSkyDepth.y - cameraPosition.z) * iz;
  vec3 s = dhStars(cameraPosition.xy + d.xy * t0, 1.7, 0.3, 0.075, px * t0, 3.1);
  s += dhStars(cameraPosition.xy + d.xy * t1, 1.3, 0.38, 0.06, px * t1, 11.7) * 0.75;
  if (uSkyLod > 0.5) {
    float t2 = (uSkyDepth.z - cameraPosition.z) * iz;
    s += dhStars(cameraPosition.xy + d.xy * t2, 1.1, 0.45, 0.07, px * t2, 23.9) * 0.5;
  }
  return col + s * uSkyStar;
}
#endif
`;

const FRAG_OUT = /* glsl */ `
{
  float dhL = dhLight(vLampWorld);
  float dhGlow = 0.0;
  float dhGlint = 0.0;
  float dhPulse = 1.0;
  float dhAdd = 0.45;
  #ifdef LAMP_CHUNK
  #ifdef DH_SKY
  // Pixel footprint (world units) for the starfield's anti-aliasing, taken before any branch.
  float dhPx = max(fwidth(vLampWorld.x), fwidth(vLampWorld.y));
  #endif
  dhGlow = vGlow;
  dhPulse = 0.78 + 0.22 * sin(uRealTime * 2.6 + vLampWorld.x * 0.9 + vLampWorld.y * 1.3);
  if (vPhase >= 0.0) {
    // Mirrors voidlook.ts phaseGhost / phaseTells. g: 1 = ghost, 0 = solid glass.
    float pc = fract(uTime / uPhaseCycle + vPhase);
    float on = uPhaseOn / uPhaseCycle;
    float fd = max(uPhaseFade / uPhaseCycle, 0.0001);
    float tl = max(uPhaseTell / uPhaseCycle, 0.0001);
    float g = pc < on ? 1.0 : clamp(max(1.0 - (pc - on) / fd, (pc - (1.0 - fd)) / fd), 0.0, 1.0);
    float tOut = pc >= on ? smoothstep(1.0 - fd - tl, 1.0 - fd, pc) : 0.0;
    float tIn = pc <= on ? smoothstep(on - tl * 0.6, on, pc) : 0.0;
    vec2 cl = fract(vec2(vLampWorld.x, -vLampWorld.y));
    float e = min(min(cl.x, 1.0 - cl.x), min(cl.y, 1.0 - cl.y));
    float front = step(0.42, vLampWorld.z);
    float sh = fract((cl.x - cl.y) * 1.25 + uRealTime * 0.3 * uMotion + vPhase * 5.0);
    float line = step(abs(sh - 0.5), 0.045 + 0.045 * tIn);
    float isRim = front * step(e, uPhaseRim);
    // Square iris: the interior opens from the centre as g rises; only shimmer lines stay in it.
    float inHole = front * step((1.0 - g) * 0.52, e) * (1.0 - isRim);
    if (front > 0.5 ? (inHole > 0.5 && line < 0.5) : (g > 0.5)) discard;
    float sheen = (1.0 - smoothstep(0.0, 0.09, abs(cl.x + cl.y * 0.6 - 0.45))) * 0.5 + (1.0 - smoothstep(0.0, 0.04, abs(cl.x + cl.y * 0.6 - 0.66))) * 0.3;
    float bright = 0.85 + tOut * (0.9 + 0.45 * sin(uRealTime * 18.0) * uMotion) + tIn * 0.6;
    vec3 col = mix(outgoingLight, vec3(0.06, 0.05, 0.2), 0.4) + vec3(0.18, 0.32, 0.45) * sheen * front;
    col += uPhaseRimCol * 0.3 * tOut * line * front;
    col = mix(col, uPhaseRimCol * (0.4 + 0.25 * tIn), inHole);
    col = mix(col, uPhaseRimCol * mix(1.0, 0.35, g) * bright, isRim);
    outgoingLight = col;
    dhGlow = max(dhGlow, max(isRim * mix(1.0, 0.75, g), max(inHole * 0.7, front * (1.0 - g) * 0.18)));
  }
  #endif
  #ifdef LAMP_CONTENT
  dhGlow = vFx.x;
  dhGlint = vFx.y;
  if (dhGlint > 1.5) {
    diffuseColor.rgb = dhRainbow(uRealTime * 0.35 + vLampWorld.x * 0.1 + vLampWorld.y * 0.07);
    outgoingLight = diffuseColor.rgb * 0.95;
    dhGlint = 1.0;
  }
  #endif
  #ifdef LAMP_LIT
  dhGlow = clamp(dot(emissive, vec3(0.6)), 0.0, 1.0);
  dhAdd = 0.0;
  #endif
  outgoingLight *= mix(dhL, 1.0, clamp(dhGlow, 0.0, 1.0));
  outgoingLight += diffuseColor.rgb * dhGlow * dhAdd * dhPulse;
  if (dhGlint > 0.0) {
    float tw = pow(max(0.0, sin(uRealTime * 2.3 + vLampWorld.x * 4.1 + vLampWorld.y * 2.7)), 12.0);
    outgoingLight += diffuseColor.rgb * dhGlint * (0.16 + 0.9 * tw) * (1.0 - dhL);
  }
  #ifdef DH_SKY
  // Void back walls below Gerald's cavern: deep space, unlit by the lamp (stars glow on their own).
  if (vPhase < -1.5) outgoingLight += dhSky(vLampWorld, dhPx);
  #endif
  outgoingLight *= uTint;
}
#include <opaque_fragment>
`;

export type LampVariant = 'chunk' | 'content' | 'lit';

function patch(mat: MeshLambertMaterial, uniforms: LampUniforms, variant: LampVariant, wiggle: boolean, sky = false): void {
  const key = 'dh-lamp-' + variant + (wiggle ? '-w' : '') + (sky ? '-sky' : '');
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    const u = shader.uniforms as Record<string, { value: unknown }>;
    const src = uniforms as unknown as Record<string, { value: unknown }>;
    for (const k in src) u[k] = src[k];
    shader.defines = shader.defines ?? {};
    shader.defines[variant === 'chunk' ? 'LAMP_CHUNK' : variant === 'content' ? 'LAMP_CONTENT' : 'LAMP_LIT'] = '';
    if (wiggle) shader.defines.WIGGLE = '';
    if (sky) shader.defines.DH_SKY = '';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <begin_vertex>', VERT_BEGIN)
      .replace('#include <project_vertex>', VERT_PROJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <opaque_fragment>', FRAG_OUT);
  };
}

/** The single terrain material (all chunks + cavern shell share it). */
export function createTerrainMaterial(uniforms: LampUniforms): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ vertexColors: true });
  patch(m, uniforms, 'chunk', false);
  return m;
}

/**
 * Lead (Roadmap Phase 3 perf): the terrain material with the Void starfield compiled in (DH_SKY),
 * for chunks that reach the sky rows only. In the one shared material the starfield's branch and
 * pixel footprint cost every terrain pixel in every layer on software WebGL (SwiftShader, which
 * Chrome falls back to on blocklisted GPUs): Stone digging fell from ~9.5 to ~5.8 fps headless.
 */
export function createTerrainSkyMaterial(uniforms: LampUniforms): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ vertexColors: true });
  patch(m, uniforms, 'chunk', false, true);
  return m;
}

/** Material for instanced contents (gems, worms, pots, crystals...). */
export function createContentMaterial(uniforms: LampUniforms, wiggle = false): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ vertexColors: true });
  patch(m, uniforms, 'content', wiggle);
  return m;
}

/** RenderApi.createLitMaterial: vertex-colour Lambert that darkens outside the lamp radius. */
export function createLitMaterial(uniforms: LampUniforms, opts?: { emissive?: number; transparent?: boolean }): Material {
  const m = new MeshLambertMaterial({ vertexColors: true, emissive: opts?.emissive ?? 0x000000, transparent: !!opts?.transparent });
  patch(m, uniforms, 'lit', false);
  return m;
}

/**
 * Gas vapour puffs (SPEC §3.1 "hissing gas blocks leaking green vapour"): instanced quads animated
 * entirely in the vertex shader (rise, swirl, fade), dimmer outside the lamp. Zero CPU per frame.
 */
export function createVapourMaterial(uniforms: LampUniforms, color: Color): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uRealTime: uniforms.uRealTime,
      uLampPos: uniforms.uLampPos,
      uLampRadius: uniforms.uLampRadius,
      uColor: { value: color },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uRealTime;
      uniform vec2 uLampPos;
      uniform float uLampRadius;
      varying float vAlpha;
      void main() {
        float t = fract(uRealTime * 0.42 + aSeed);
        vec3 p = position * (0.55 + t * 1.1);
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        wp.y += t * 0.85;
        wp.x += sin(t * 5.0 + aSeed * 31.0) * 0.12;
        float d = length(wp.xy - uLampPos);
        float lamp = 1.0 - smoothstep(uLampRadius - 1.0, uLampRadius + 2.5, d);
        vAlpha = sin(t * 3.14159) * mix(0.16, 0.6, lamp);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(uColor, vAlpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}
