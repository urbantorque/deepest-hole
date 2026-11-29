/**
 * Lane A render: the ONE terrain material plus lamp-aware variants (SPEC §18, §4 lamp, §3.1).
 *
 * Every lit material here is a MeshLambertMaterial patched with onBeforeCompile so it shares one
 * set of uniforms (`LampUniforms`): lamp darkness around the player, lit regions (discovered rooms,
 * Gerald's cavern, Wendy's pass), daylight near the surface, heat shimmer, event tint and Void
 * phasing. Variants:
 *  - 'chunk'   terrain chunks: per-vertex aGlow (glowing veins/cracks resist darkness) and aPhase
 *              (core/phase.ts phaseOffset; -1 = not a phase block; uTime = ctx.clock.gameS).
 *  - 'content' instanced contents: per-instance aFx = (glow, glint); glint makes Rare+ ore and finds
 *              twinkle in the dark; glint > 1.5 = animated rainbow (Secret).
 *  - 'lit'     createLitMaterial() for characters/props: vertex colours + lamp darkness; emissive
 *              materials resist darkness.
 */
import { Color, MeshLambertMaterial, ShaderMaterial, Vector2, Vector4, type Material } from 'three';
import { BALANCE } from '../config/balance';

export const MAX_LIGHTS = 8;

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
}

export function createLampUniforms(): LampUniforms {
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
`;

const FRAG_OUT = /* glsl */ `
{
  float dhL = dhLight(vLampWorld);
  float dhGlow = 0.0;
  float dhGlint = 0.0;
  float dhPulse = 1.0;
  float dhAdd = 0.45;
  #ifdef LAMP_CHUNK
  dhGlow = vGlow;
  dhPulse = 0.78 + 0.22 * sin(uRealTime * 2.6 + vLampWorld.x * 0.9 + vLampWorld.y * 1.3);
  if (vPhase >= 0.0) {
    float p = fract(uTime / uPhaseCycle + vPhase);
    if (p < uPhaseOn / uPhaseCycle) {
      vec2 fc = floor(gl_FragCoord.xy);
      if (mod(fc.x + fc.y, 2.0) < 1.0) discard;
      outgoingLight = mix(outgoingLight, vec3(0.35, 0.75, 1.0), 0.45);
      dhGlow = max(dhGlow, 0.5);
    } else if (p > 0.82) {
      outgoingLight += vec3(0.08, 0.2, 0.3) * (0.5 + 0.5 * sin(uRealTime * 38.0));
    }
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
  outgoingLight *= uTint;
}
#include <opaque_fragment>
`;

export type LampVariant = 'chunk' | 'content' | 'lit';

function patch(mat: MeshLambertMaterial, uniforms: LampUniforms, variant: LampVariant, wiggle: boolean): void {
  const key = 'dh-lamp-' + variant + (wiggle ? '-w' : '');
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    const u = shader.uniforms as Record<string, { value: unknown }>;
    const src = uniforms as unknown as Record<string, { value: unknown }>;
    for (const k in src) u[k] = src[k];
    shader.defines = shader.defines ?? {};
    shader.defines[variant === 'chunk' ? 'LAMP_CHUNK' : variant === 'content' ? 'LAMP_CONTENT' : 'LAMP_LIT'] = '';
    if (wiggle) shader.defines.WIGGLE = '';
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
