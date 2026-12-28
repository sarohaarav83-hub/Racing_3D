import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { ColorGradePreset } from './types';

interface GradeParams {
  contrast: number;
  saturation: number;
  exposure: number;
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
  lift: [number, number, number];
  grain: number;
  vignette: number;
}

export const COLOR_GRADE_PARAMS: Record<ColorGradePreset, GradeParams> = {
  cinema: {
    contrast: 1.12,
    saturation: 1.14,
    exposure: 1.03,
    shadowTint: [0.9, 0.99, 1.08], // cool teal shadows
    highlightTint: [1.08, 1.01, 0.9], // warm golden highlights
    lift: [0.0, 0.01, 0.02],
    grain: 0.022,
    vignette: 0.34,
  },
  sunset: {
    contrast: 1.09,
    saturation: 1.24,
    exposure: 1.05,
    shadowTint: [1.02, 0.91, 0.88],
    highlightTint: [1.14, 0.98, 0.8],
    lift: [0.02, 0.006, 0.0],
    grain: 0.018,
    vignette: 0.32,
  },
  vintage: {
    contrast: 0.98,
    saturation: 0.78,
    exposure: 1.02,
    shadowTint: [0.96, 0.95, 0.88],
    highlightTint: [1.08, 1.0, 0.84],
    lift: [0.045, 0.036, 0.025], // lifted faded matte film blacks
    grain: 0.055,
    vignette: 0.44,
  },
  cool: {
    contrast: 1.15,
    saturation: 1.08,
    exposure: 1.04,
    shadowTint: [0.85, 0.96, 1.12],
    highlightTint: [0.94, 1.02, 1.1],
    lift: [0.0, 0.008, 0.025],
    grain: 0.016,
    vignette: 0.3,
  },
  natural: {
    contrast: 1.02,
    saturation: 1.0,
    exposure: 1.0,
    shadowTint: [1.0, 1.0, 1.0],
    highlightTint: [1.0, 1.0, 1.0],
    lift: [0.0, 0.0, 0.0],
    grain: 0.0,
    vignette: 0.14,
  },
};

const CinemaFXShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uBlurStrength: { value: 0 },
    uChromatic: { value: 0 },
    uContrast: { value: 1.12 },
    uSaturation: { value: 1.14 },
    uExposure: { value: 1.03 },
    uShadowTint: { value: new THREE.Vector3(0.9, 0.99, 1.08) },
    uHighlightTint: { value: new THREE.Vector3(1.08, 1.01, 0.9) },
    uLift: { value: new THREE.Vector3(0.0, 0.01, 0.02) },
    uGrain: { value: 0.022 },
    uVignette: { value: 0.34 },
    uSlowMoDesat: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uBlurStrength;
    uniform float uChromatic;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uExposure;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform vec3 uLift;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uSlowMoDesat;
    varying vec2 vUv;

    float hashGrain(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 17.3) * 43758.5453) - 0.5;
    }

    void main() {
      vec2 center = vec2(0.5, 0.48);
      vec2 dir = vUv - center;
      float dist = length(dir);

      // 1. Radial Speed Motion Blur (weighted stronger near screen edges!)
      vec3 col = vec3(0.0);
      if (uBlurStrength > 0.001) {
        float blurEdge = smoothstep(0.14, 0.85, dist);
        vec2 stepVec = dir * uBlurStrength * blurEdge;
        float total = 0.0;
        const int SAMPLES = 5;
        for (int i = 0; i < SAMPLES; i++) {
          float t = float(i) / float(SAMPLES - 1);
          float w = 1.0 - t * 0.42;
          vec2 sampleUv = clamp(vUv - stepVec * t, 0.001, 0.999);
          if (uChromatic > 0.0002 && i == SAMPLES - 1) {
            float ca = uChromatic * blurEdge;
            col.r += texture2D(tDiffuse, clamp(sampleUv + dir * ca, 0.001, 0.999)).r * w;
            col.g += texture2D(tDiffuse, sampleUv).g * w;
            col.b += texture2D(tDiffuse, clamp(sampleUv - dir * ca, 0.001, 0.999)).b * w;
          } else {
            col += texture2D(tDiffuse, sampleUv).rgb * w;
          }
          total += w;
        }
        col /= total;
      } else if (uChromatic > 0.0002) {
        float ca = uChromatic * dist;
        col.r = texture2D(tDiffuse, clamp(vUv + dir * ca, 0.001, 0.999)).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, clamp(vUv - dir * ca, 0.001, 0.999)).b;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // 2. Exposure & Contrast
      col *= uExposure;
      col = (col - 0.5) * uContrast + 0.5;
      col = max(col, vec3(0.0));

      // 3. Split-Toning Color Grade (Shadow & Highlight Tints + Film Lift)
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 gradeTint = mix(uShadowTint, uHighlightTint, smoothstep(0.18, 0.85, luma));
      col = col * gradeTint + uLift * (1.0 - luma);

      // 4. Saturation (dips slightly into dramatic moody cinema look during slow-mo!)
      float finalLuma = dot(col, vec3(0.299, 0.587, 0.114));
      float sat = mix(uSaturation, 0.62, uSlowMoDesat);
      col = mix(vec3(finalLuma), col, sat);

      // 5. Smooth HDR Vignette
      float vig = smoothstep(0.96, 0.32, dist * (1.0 + uVignette * 0.48));
      col *= mix(1.0 - uVignette * 0.58, 1.0, vig);

      // 6. Subtle Procedural Film Grain
      if (uGrain > 0.001) {
        col += hashGrain(vUv * vec2(640.0, 360.0)) * uGrain;
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export class PostFXPipeline {
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private fxPass: ShaderPass;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ) {
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));

    // Quarter-resolution bloom for crisp glowing lights & sun with zero frame lag
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(width / 4)), Math.max(1, Math.floor(height / 4))),
      0.26,
      0.38,
      0.86
    );
    this.composer.addPass(this.bloomPass);

    this.fxPass = new ShaderPass(CinemaFXShader);
    this.composer.addPass(this.fxPass);
  }

  applyGrade(preset: ColorGradePreset) {
    const g = COLOR_GRADE_PARAMS[preset];
    const u = this.fxPass.uniforms;
    u.uContrast.value = g.contrast;
    u.uSaturation.value = g.saturation;
    u.uExposure.value = g.exposure;
    (u.uShadowTint.value as THREE.Vector3).set(...g.shadowTint);
    (u.uHighlightTint.value as THREE.Vector3).set(...g.highlightTint);
    (u.uLift.value as THREE.Vector3).set(...g.lift);
    u.uGrain.value = g.grain;
    u.uVignette.value = g.vignette;
  }

  update(
    time: number,
    blurStrength: number,
    chromatic: number,
    slowMoFactor: number,
    bloomBoost: number
  ) {
    const u = this.fxPass.uniforms;
    u.uTime.value = time;
    u.uBlurStrength.value = blurStrength;
    u.uChromatic.value = chromatic;
    u.uSlowMoDesat.value = slowMoFactor;
    this.bloomPass.strength = 0.22 + bloomBoost * 0.26 + slowMoFactor * 0.14;
  }

  resize(width: number, height: number) {
    this.composer.setSize(width, height);
    this.bloomPass.resolution.set(
      Math.max(1, Math.floor(width / 4)),
      Math.max(1, Math.floor(height / 4))
    );
  }

  render() {
    this.composer.render();
  }

  dispose() {
    this.composer.dispose();
  }
}
