import * as THREE from 'three';
import type { SkyPreset } from './types';

function seededRand(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// Fast tileable 2D hash for seamless procedural noise
function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  n = (n ^ (n >> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Tileable smooth 2D value noise (0..1) */
export function tileableNoise(
  u: number,
  v: number,
  period: number,
  seed: number
): number {
  const fx = u * period;
  const fy = v * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fade(fx - ix);
  const ty = fade(fy - iy);

  const a = hash2(ix, iy, period, seed);
  const b = hash2(ix + 1, iy, period, seed);
  const c = hash2(ix, iy + 1, period, seed);
  const d = hash2(ix + 1, iy + 1, period, seed);

  const ab = a + (b - a) * tx;
  const cd = c + (d - c) * tx;
  return ab + (cd - ab) * ty;
}

/** Multi-octave seamless fractal Brownian motion (0..1) */
export function fbmTileable(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number
): number {
  let value = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = basePeriod;
  for (let i = 0; i < octaves; i++) {
    value += tileableNoise(u, v, freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return value / norm;
}

/** Convert scalar heightfield [0..1] into a linear RGB tangent-space Normal Map */
function heightfieldToNormalTexture(
  height: Float32Array,
  width: number,
  heightPx: number,
  strength: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.DataTexture {
  const data = new Uint8Array(width * heightPx * 4);
  const idx = (x: number, y: number) =>
    (((y % heightPx) + heightPx) % heightPx) * width +
    (((x % width) + width) % width);

  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < width; x++) {
      // Sobel 3x3 gradient for smooth high-fidelity micro-normals
      const tl = height[idx(x - 1, y - 1)];
      const t = height[idx(x, y - 1)];
      const tr = height[idx(x + 1, y - 1)];
      const l = height[idx(x - 1, y)];
      const r = height[idx(x + 1, y)];
      const bl = height[idx(x - 1, y + 1)];
      const b = height[idx(x, y + 1)];
      const br = height[idx(x + 1, y + 1)];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;

      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const p = (y * width + x) * 4;
      data[p] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[p + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      data[p + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[p + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, width, heightPx, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export interface RoadPBRSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  aoMap: THREE.DataTexture;
  dispose: () => void;
}

export function createRoadPBRSet(maxAnisotropy: number): RoadPBRSet {
  const width = 512;
  const height = 512;
  const repeatY = 22;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const px = img.data;

  const heightField = new Float32Array(width * height);
  const roughData = new Uint8Array(width * height * 4);
  const aoData = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const i = y * width + x;

      // Multi-octave procedural asphalt noise
      const macro = fbmTileable(u, v, 8, 4, 17);
      const micro = tileableNoise(u, v, 64, 91);
      const grain = tileableNoise(u, v, 128, 211);
      const fine = macro * 0.45 + micro * 0.32 + grain * 0.23;

      // Distance to nearest lane tire wear tracks (4 lanes)
      const lanePhase = (u * 4) % 1;
      const tireLeft = Math.exp(-Math.pow((lanePhase - 0.28) / 0.11, 2));
      const tireRight = Math.exp(-Math.pow((lanePhase - 0.72) / 0.11, 2));
      const tireWear = Math.max(tireLeft, tireRight);

      // Shoulder AO darkening near outer curbs
      const edgeDist = Math.min(u, 1 - u);
      const edgeAO = Math.min(1, 0.56 + edgeDist * 6.5);
      const centerAO = 1 - Math.exp(-Math.pow((u - 0.5) / 0.032, 2)) * 0.14;

      // Subtle longitudinal tar crack noise
      const crackNoise = fbmTileable(u * 2, v, 6, 3, 73);
      const crackMask = crackNoise > 0.78 ? (crackNoise - 0.78) * 3.5 : 0;

      // Heightfield drives crisp tangent-space asphalt normals
      const h = fine - tireWear * 0.14 - crackMask * 0.45;
      heightField[i] = h;

      // Albedo RGB (warm weathered charcoal + subtle aggregate speckle)
      const base = 36 + fine * 34 - tireWear * 13 - crackMask * 16;
      const p = i * 4;
      px[p] = Math.max(14, Math.min(255, base));
      px[p + 1] = Math.max(15, Math.min(255, base + 1.5));
      px[p + 2] = Math.max(18, Math.min(255, base + 4));
      px[p + 3] = 255;

      // Roughness map (linear): worn tire tracks smoother (glossy sunset specular!)
      const roughVal = Math.max(
        0.34,
        Math.min(0.95, 0.76 + (micro - 0.5) * 0.24 - tireWear * 0.34 + crackMask * 0.15)
      );
      const rv = Math.round(roughVal * 255);
      roughData[p] = rv;
      roughData[p + 1] = rv;
      roughData[p + 2] = rv;
      roughData[p + 3] = 255;

      // AO map (linear): dark crevices along curbs, cracks & wheel grooves
      const aoVal = Math.max(
        0.32,
        Math.min(1.0, edgeAO * centerAO * (0.94 + macro * 0.12 - tireWear * 0.12 - crackMask * 0.38))
      );
      const av = Math.round(aoVal * 255);
      aoData[p] = av;
      aoData[p + 1] = av;
      aoData[p + 2] = av;
      aoData[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Paint crisp shoulders, yellow lines, double center divider & dashed white lane markers
  ctx.fillStyle = '#484b52';
  ctx.fillRect(0, 0, 14, height);
  ctx.fillRect(width - 14, 0, 14, height);

  ctx.fillStyle = '#f5b82e';
  ctx.fillRect(15, 0, 7, height);
  ctx.fillRect(width - 22, 0, 7, height);

  ctx.fillStyle = '#e5a926';
  ctx.fillRect(width / 2 - 6, 0, 3.5, height);
  ctx.fillRect(width / 2 + 2.5, 0, 3.5, height);

  ctx.fillStyle = '#f1f5f9';
  const lanePx = width / 4;
  const dashCount = 4;
  const step = height / dashCount;
  const dashLen = step * 0.44;
  for (const dividerX of [lanePx, lanePx * 3]) {
    for (let i = 0; i < dashCount; i++) {
      ctx.fillRect(dividerX - 3, i * step + 10, 6, dashLen);
    }
  }

  // Painted markings get slightly higher roughness than glossy asphalt
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, repeatY);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const normalMap = heightfieldToNormalTexture(
    heightField,
    width,
    height,
    2.6,
    1,
    repeatY,
    maxAnisotropy
  );
  normalMap.wrapS = THREE.ClampToEdgeWrapping;

  const roughnessMap = new THREE.DataTexture(roughData, width, height, THREE.RGBAFormat);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, repeatY);
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.generateMipmaps = true;
  roughnessMap.anisotropy = maxAnisotropy;
  roughnessMap.needsUpdate = true;

  const aoMap = new THREE.DataTexture(aoData, width, height, THREE.RGBAFormat);
  aoMap.wrapS = THREE.ClampToEdgeWrapping;
  aoMap.wrapT = THREE.RepeatWrapping;
  aoMap.repeat.set(1, repeatY);
  aoMap.channel = 0;
  aoMap.minFilter = THREE.LinearMipmapLinearFilter;
  aoMap.magFilter = THREE.LinearFilter;
  aoMap.generateMipmaps = true;
  aoMap.anisotropy = maxAnisotropy;
  aoMap.needsUpdate = true;

  return {
    map,
    normalMap,
    roughnessMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      aoMap.dispose();
    },
  };
}

export interface GroundPBRSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  aoMap: THREE.DataTexture;
  dispose: () => void;
}

export function createDesertGroundPBRSet(maxAnisotropy: number): GroundPBRSet {
  const size = 256;
  const repeatX = 16;
  const repeatY = 38;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;

  const heightField = new Float32Array(size * size);
  const roughData = new Uint8Array(size * size * 4);
  const aoData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;

      // Procedural fBm sandstone + wind-blown sand ripples
      const base = fbmTileable(u, v, 6, 4, 105);
      const ripple = Math.sin((u * 10 + base * 2.2) * Math.PI * 2) * 0.5 + 0.5;
      const pebble = tileableNoise(u, v, 48, 303);
      const h = base * 0.55 + ripple * 0.25 + pebble * 0.2;
      heightField[i] = h;

      const p = i * 4;
      const r = 172 + base * 48 + (ripple - 0.5) * 18 + (pebble - 0.5) * 20;
      const g = 118 + base * 38 + (ripple - 0.5) * 14 + (pebble - 0.5) * 14;
      const b = 74 + base * 26 + (ripple - 0.5) * 9 + (pebble - 0.5) * 10;
      px[p] = Math.max(0, Math.min(255, r));
      px[p + 1] = Math.max(0, Math.min(255, g));
      px[p + 2] = Math.max(0, Math.min(255, b));
      px[p + 3] = 255;

      // Matte sand vs slightly smoother exposed rock veins
      const rough = Math.max(0.68, Math.min(0.98, 0.94 - (base > 0.62 ? 0.22 : 0) + (pebble - 0.5) * 0.1));
      const rv = Math.round(rough * 255);
      roughData[p] = rv;
      roughData[p + 1] = rv;
      roughData[p + 2] = rv;
      roughData[p + 3] = 255;

      // Micro-crevice AO in dune troughs
      const ao = Math.max(0.55, Math.min(1.0, 0.72 + h * 0.34));
      const av = Math.round(ao * 255);
      aoData[p] = av;
      aoData[p + 1] = av;
      aoData[p + 2] = av;
      aoData[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const normalMap = heightfieldToNormalTexture(
    heightField,
    size,
    size,
    3.2,
    repeatX,
    repeatY,
    maxAnisotropy
  );

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeatX, repeatY);
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.generateMipmaps = true;
  roughnessMap.anisotropy = maxAnisotropy;
  roughnessMap.needsUpdate = true;

  const aoMap = new THREE.DataTexture(aoData, size, size, THREE.RGBAFormat);
  aoMap.wrapS = THREE.RepeatWrapping;
  aoMap.wrapT = THREE.RepeatWrapping;
  aoMap.repeat.set(repeatX, repeatY);
  aoMap.channel = 0;
  aoMap.minFilter = THREE.LinearMipmapLinearFilter;
  aoMap.magFilter = THREE.LinearFilter;
  aoMap.generateMipmaps = true;
  aoMap.anisotropy = maxAnisotropy;
  aoMap.needsUpdate = true;

  return {
    map,
    normalMap,
    roughnessMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      aoMap.dispose();
    },
  };
}

export interface RumblePBRSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  aoMap: THREE.DataTexture;
  dispose: () => void;
}

export function createRumblePBRSet(maxAnisotropy: number): RumblePBRSet {
  const width = 64;
  const height = 256;
  const repeatY = 46;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const heightField = new Float32Array(width * height);
  const aoData = new Uint8Array(width * height * 4);

  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#f1f5f9';
    ctx.fillRect(0, i * 64, width, 64);
    // Subtle dark groove between blocks
    ctx.fillStyle = 'rgba(20, 20, 24, 0.45)';
    ctx.fillRect(0, i * 64, width, 3);
  }

  for (let y = 0; y < height; y++) {
    const inBlockY = y % 64;
    const isSeam = inBlockY < 3 || inBlockY > 61;
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const noise = tileableNoise(x / width, y / height, 16, 55);
      const ridge = Math.sin((inBlockY / 64) * Math.PI) * 0.25;
      heightField[idx] = isSeam ? 0.05 : 0.65 + ridge + noise * 0.15;

      const edgeAO = Math.min(1, 0.55 + Math.min(x / width, 1 - x / width) * 5.5);
      const ao = (isSeam ? 0.35 : 0.92 + noise * 0.08) * edgeAO;
      const av = Math.round(Math.max(0, Math.min(1, ao)) * 255);
      const p = idx * 4;
      aoData[p] = av;
      aoData[p + 1] = av;
      aoData[p + 2] = av;
      aoData[p + 3] = 255;
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, repeatY);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const normalMap = heightfieldToNormalTexture(heightField, width, height, 3.0, 1, repeatY, maxAnisotropy);
  const aoMap = new THREE.DataTexture(aoData, width, height, THREE.RGBAFormat);
  aoMap.wrapS = THREE.ClampToEdgeWrapping;
  aoMap.wrapT = THREE.RepeatWrapping;
  aoMap.repeat.set(1, repeatY);
  aoMap.channel = 0;
  aoMap.minFilter = THREE.LinearMipmapLinearFilter;
  aoMap.magFilter = THREE.LinearFilter;
  aoMap.generateMipmaps = true;
  aoMap.needsUpdate = true;

  return {
    map,
    normalMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      aoMap.dispose();
    },
  };
}

/** Procedural woven carbon fiber normal + roughness map for car aero parts */
export function createCarbonFiberMaps(maxAnisotropy: number): {
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
} {
  const size = 64;
  const heightField = new Float32Array(size * size);
  const roughData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const cellX = Math.floor(x / 8);
      const cellY = Math.floor(y / 8);
      const lx = (x % 8) / 8;
      const ly = (y % 8) / 8;
      const diag = (cellX + cellY) % 2 === 0;
      const h = diag ? Math.sin(lx * Math.PI) : Math.sin(ly * Math.PI);
      heightField[idx] = h;
      const r = diag ? 0.34 + (1 - h) * 0.25 : 0.48 + (1 - h) * 0.25;
      const rv = Math.round(r * 255);
      const p = idx * 4;
      roughData[p] = rv;
      roughData[p + 1] = rv;
      roughData[p + 2] = rv;
      roughData[p + 3] = 255;
    }
  }

  const normalMap = heightfieldToNormalTexture(heightField, size, size, 1.8, 4, 4, maxAnisotropy);
  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(4, 4);
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.generateMipmaps = true;
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

/** Procedural canyon rock strata normal + roughness map */
export function createRockPBRMaps(maxAnisotropy: number): {
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
} {
  const size = 128;
  const heightField = new Float32Array(size * size);
  const roughData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const n = fbmTileable(u, v, 8, 4, 409);
      const strata = Math.sin((v * 14 + n * 1.4) * Math.PI * 2) * 0.5 + 0.5;
      const h = strata * 0.6 + n * 0.4;
      heightField[idx] = h;
      const rv = Math.round((0.78 + n * 0.2) * 255);
      const p = idx * 4;
      roughData[p] = rv;
      roughData[p + 1] = rv;
      roughData[p + 2] = rv;
      roughData[p + 3] = 255;
    }
  }

  const normalMap = heightfieldToNormalTexture(heightField, size, size, 3.8, 2, 2, maxAnisotropy);
  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.generateMipmaps = true;
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

export interface SkyConfig {
  zenith: [number, number, number];
  midSky: [number, number, number];
  horizon: [number, number, number];
  ground: [number, number, number];
  sunColor: [number, number, number];
  cloudTint: [number, number, number];
  fogHex: number;
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunLightHex: number;
  sunIntensity: number;
  rimHex: number;
  rimIntensity: number;
  exposure: number;
}

export const SKY_CONFIGS: Record<SkyPreset, SkyConfig> = {
  sunset: {
    zenith: [0.06, 0.14, 0.34],
    midSky: [0.22, 0.34, 0.56],
    horizon: [0.98, 0.58, 0.32],
    ground: [0.36, 0.22, 0.12],
    sunColor: [6.0, 3.6, 1.8],
    cloudTint: [1.05, 0.72, 0.48],
    fogHex: 0xe6a16d,
    fogDensity: 0.0044,
    hemiSky: 0x86b0e8,
    hemiGround: 0x8f5932,
    hemiIntensity: 0.9,
    sunLightHex: 0xffd7a3,
    sunIntensity: 2.5,
    rimHex: 0x7cb8ff,
    rimIntensity: 0.7,
    exposure: 1.06,
  },
  dawn: {
    zenith: [0.08, 0.16, 0.38],
    midSky: [0.38, 0.42, 0.68],
    horizon: [0.98, 0.68, 0.64],
    ground: [0.3, 0.22, 0.22],
    sunColor: [5.5, 4.1, 3.2],
    cloudTint: [1.0, 0.78, 0.76],
    fogHex: 0xdfb2a8,
    fogDensity: 0.0042,
    hemiSky: 0xaec6f5,
    hemiGround: 0x78564c,
    hemiIntensity: 0.95,
    sunLightHex: 0xffe4d1,
    sunIntensity: 2.3,
    rimHex: 0xa5b4fc,
    rimIntensity: 0.75,
    exposure: 1.05,
  },
  day: {
    zenith: [0.09, 0.28, 0.66],
    midSky: [0.28, 0.56, 0.92],
    horizon: [0.76, 0.88, 0.98],
    ground: [0.46, 0.38, 0.28],
    sunColor: [6.8, 6.4, 5.6],
    cloudTint: [1.05, 1.05, 1.08],
    fogHex: 0xc8dcee,
    fogDensity: 0.0032,
    hemiSky: 0xcbe4ff,
    hemiGround: 0xa38562,
    hemiIntensity: 1.05,
    sunLightHex: 0xfff7e6,
    sunIntensity: 2.75,
    rimHex: 0xc4e0ff,
    rimIntensity: 0.55,
    exposure: 1.0,
  },
  night: {
    zenith: [0.01, 0.02, 0.06],
    midSky: [0.03, 0.06, 0.14],
    horizon: [0.1, 0.16, 0.28],
    ground: [0.02, 0.03, 0.06],
    sunColor: [2.4, 2.9, 4.2], // cool glowing moon
    cloudTint: [0.26, 0.34, 0.52],
    fogHex: 0x162238,
    fogDensity: 0.0056,
    hemiSky: 0x3b598a,
    hemiGround: 0x161b26,
    hemiIntensity: 0.85,
    sunLightHex: 0xa7c5ff,
    sunIntensity: 1.75,
    rimHex: 0x38bdf8,
    rimIntensity: 0.9,
    exposure: 1.18,
  },
};

function lerp3(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/**
 * Generates a procedural Equirectangular HDRI Sky texture with Rayleigh/Mie
 * horizon scattering, high-dynamic-range solar disc & corona, and fBm clouds.
 * Works cleanly across desktop GPUs, mobile, and software WebGL!
 */
export function createHDRISkyTexture(
  preset: SkyPreset,
  sunElevation01: number
): THREE.DataTexture {
  const cfg = SKY_CONFIGS[preset];
  const width = 256;
  const height = 128;
  const data = new Uint8Array(width * height * 4);

  // Equirectangular sun direction aligned straight ahead (-Z) at controllable angle
  const sunU = 0.5 + (sunElevation01 - 0.5) * 0.26;
  const sunV = preset === 'day' ? 0.68 : 0.54 + Math.sin(sunElevation01 * Math.PI) * 0.1;

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1); // 0 = bottom nadir, 0.5 = horizon, 1 = zenith
    const lat = (v - 0.5) * Math.PI;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);

    for (let x = 0; x < width; x++) {
      const u = x / width;
      const lon = (u - 0.5) * Math.PI * 2;
      const dx = Math.sin(lon) * cosLat;
      const dy = sinLat;
      const dz = Math.cos(lon) * cosLat;

      let rgb: [number, number, number];
      if (v >= 0.5) {
        const t = (v - 0.5) * 2; // 0..1 horizon -> zenith
        if (t < 0.35) {
          rgb = lerp3(cfg.horizon, cfg.midSky, Math.pow(t / 0.35, 0.85));
        } else {
          rgb = lerp3(cfg.midSky, cfg.zenith, Math.pow((t - 0.35) / 0.65, 0.9));
        }

        // Procedural fBm drifting cirrus & cumulus clouds near horizon-to-mid sky
        const cloudNoise = fbmTileable(u, v * 1.6, 6, 4, preset === 'night' ? 88 : 27);
        const cloudBand = Math.sin(Math.min(1, t * 1.35) * Math.PI);
        const cloudMask = Math.max(0, (cloudNoise - 0.48) * 2.2) * cloudBand;
        rgb = lerp3(rgb, cfg.cloudTint, Math.min(0.75, cloudMask * 0.72));

        // Night stars
        if (preset === 'night' && t > 0.12) {
          const starHash = hash2(x, y, width, 991);
          if (starHash > 0.9965) {
            const bright = (starHash - 0.9965) * 320;
            rgb = [rgb[0] + bright, rgb[1] + bright, rgb[2] + bright * 1.15];
          }
        }
      } else {
        const t = Math.pow((0.5 - v) * 2, 0.7);
        rgb = lerp3(cfg.horizon, cfg.ground, t);
      }

      // Solar / lunar Mie scattering glow & bright disc
      const sunLon = (sunU - 0.5) * Math.PI * 2;
      const sunLat = (sunV - 0.5) * Math.PI;
      const sdx = Math.sin(sunLon) * Math.cos(sunLat);
      const sdy = Math.sin(sunLat);
      const sdz = Math.cos(sunLon) * Math.cos(sunLat);
      const dot = Math.max(0, dx * sdx + dy * sdy + dz * sdz);

      const halo = Math.pow(dot, 12) * 0.58 + Math.pow(dot, 180) * 1.35;
      const disc = dot > 0.9982 ? 1.0 : 0.0;
      const r = rgb[0] + cfg.sunColor[0] * (halo * 0.22 + disc);
      const g = rgb[1] + cfg.sunColor[1] * (halo * 0.22 + disc);
      const b = rgb[2] + cfg.sunColor[2] * (halo * 0.22 + disc);

      // Gentle Reinhard compression into sRGB RGBA8 for universal WebGL support
      const p = (y * width + x) * 4;
      data[p] = Math.round(Math.min(1, r / (1 + r * 0.16)) * 255);
      data[p + 1] = Math.round(Math.min(1, g / (1 + g * 0.16)) * 255);
      data[p + 2] = Math.round(Math.min(1, b / (1 + b * 0.16)) * 255);
      data[p + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.14,
    size / 2,
    size / 2,
    size * 0.49
  );
  grad.addColorStop(0, 'rgba(6, 8, 12, 0.78)');
  grad.addColorStop(0.56, 'rgba(6, 8, 12, 0.44)');
  grad.addColorStop(1, 'rgba(6, 8, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSmokeTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(77);

  ctx.clearRect(0, 0, size, size);
  // Multi-puff organic noise smoke sprite
  for (let i = 0; i < 6; i++) {
    const cx = size / 2 + (rand() - 0.5) * 28;
    const cy = size / 2 + (rand() - 0.5) * 28;
    const r = 28 + rand() * 24;
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    grad.addColorStop(0, 'rgba(244, 240, 232, 0.55)');
    grad.addColorStop(0.6, 'rgba(205, 198, 190, 0.25)');
    grad.addColorStop(1, 'rgba(160, 155, 148, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGantryBannerTexture(
  label: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, 512, 128);

  const sq = 16;
  for (let side = 0; side < 2; side++) {
    const startX = side === 0 ? 0 : 512 - sq * 3;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 3; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#dc2626';
        ctx.fillRect(startX + c * sq, r * sq, sq, sq);
      }
    }
  }

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(48, 6, 416, 8);
  ctx.fillRect(48, 114, 416, 8);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 44px "Chakra Petch", "Noto Sans Devanagari", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createSnowflakeTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);
  const glow = ctx.createRadialGradient(c, c, 2, c, c, c - 2);
  glow.addColorStop(0, 'rgba(255, 255, 255, 1)');
  glow.addColorStop(0.35, 'rgba(235, 246, 255, 0.88)');
  glow.addColorStop(0.7, 'rgba(200, 228, 255, 0.34)');
  glow.addColorStop(1, 'rgba(200, 228, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(c, c);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.86)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(-13, 0);
    ctx.lineTo(13, 0);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp procedural snow-blanketed surface texture with wind-swept snowdrifts & ice sparkles */
export function createSnowGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = (y * size + x) * 4;
      const drift = fbmTileable(u, v, 6, 3, 511);
      const ripple = Math.sin((u * 8 + drift * 2.0) * Math.PI * 2) * 0.5 + 0.5;
      const sparkle = hash2(x, y, size, 777) > 0.992 ? 22 : 0;

      // Cool icy blue shadows blending into bright fresh white snow
      const base = 204 + drift * 34 + (ripple - 0.5) * 14 + sparkle;
      px[i] = Math.min(255, Math.round(base * 0.95));
      px[i + 1] = Math.min(255, Math.round(base * 0.98));
      px[i + 2] = Math.min(255, Math.round(base * 1.04 + 6));
      px[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 34);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Subtle frosted snow buildup along the outer highway lanes & center divider */
export function createRoadSnowOverlayTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 256;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const px = img.data;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const i = (y * width + x) * 4;
      const edge = Math.min(u, 1 - u);
      const n = fbmTileable(u, v, 8, 3, 619);

      // Thick snow near shoulders tapering inward across lanes + light dusting patches
      const shoulderMask = Math.max(0, 1 - edge / 0.24) * (0.65 + n * 0.7);
      const centerDust = Math.exp(-Math.pow((u - 0.5) / 0.04, 2)) * (0.35 + n * 0.55);
      const patchDust = Math.max(0, (n - 0.6) * 0.85);
      const alpha = Math.min(0.88, Math.max(shoulderMask * 0.92, centerDust * 0.55, patchDust * 0.38));

      px[i] = 236;
      px[i + 1] = 244;
      px[i + 2] = 255;
      px[i + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 22);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export interface CarTextures {
  tireTread: THREE.CanvasTexture;
  brakeRotor: THREE.CanvasTexture;
  grilleMesh: THREE.CanvasTexture;
  playerPlate: THREE.CanvasTexture;
  trafficPlate: THREE.CanvasTexture;
  dispose: () => void;
}

function makePlateCanvas(text: string, bandColor: string, maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 80;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Embossed aluminum plate base
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#f4f6f9');
  grad.addColorStop(0.5, '#e6ebf0');
  grad.addColorStop(1, '#cfd7e0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Dark slim border frame
  ctx.strokeStyle = '#18202c';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, w - 6, h - 6);

  // Left region strip
  ctx.fillStyle = bandColor;
  ctx.fillRect(6, 6, 30, h - 12);
  ctx.fillStyle = '#fef08a';
  ctx.font = '700 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('IN', 21, h / 2 + 12);
  ctx.beginPath();
  ctx.arc(21, h / 2 - 11, 6, 0, Math.PI * 2);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Registration characters
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 34px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2 + 14, h / 2 + 2);

  // Corner mounting bolts
  ctx.fillStyle = '#64748b';
  for (const [bx, by] of [
    [48, 16],
    [w - 16, 16],
    [48, h - 16],
    [w - 16, h - 16],
  ]) {
    ctx.beginPath();
    ctx.arc(bx, by, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Lightweight procedural textures shared by the hero supercar and traffic cars */
export function createCarTextures(maxAnisotropy: number): CarTextures {
  // 1. Directional sport tire tread (128x128 repeating)
  const treadSize = 128;
  const treadCanvas = document.createElement('canvas');
  treadCanvas.width = treadSize;
  treadCanvas.height = treadSize;
  const tctx = treadCanvas.getContext('2d')!;
  tctx.fillStyle = '#202328';
  tctx.fillRect(0, 0, treadSize, treadSize);

  // Subtle rubber grain
  for (let i = 0; i < 650; i++) {
    const gx = Math.floor(hash2(i, 3, treadSize, 17) * treadSize);
    const gy = Math.floor(hash2(i, 11, treadSize, 29) * treadSize);
    tctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.16)';
    tctx.fillRect(gx, gy, 2, 2);
  }

  // Deep circumferential water channels
  tctx.fillStyle = '#090a0c';
  for (const cx of [30, 56, 72, 98]) {
    tctx.fillRect(cx - 3, 0, 6, treadSize);
  }

  // Angled directional V-siping grooves
  tctx.strokeStyle = '#0b0c0f';
  tctx.lineWidth = 4;
  for (let row = -16; row < treadSize + 16; row += 16) {
    tctx.beginPath();
    tctx.moveTo(0, row + 10);
    tctx.lineTo(28, row);
    tctx.moveTo(treadSize, row + 10);
    tctx.lineTo(treadSize - 28, row);
    tctx.moveTo(34, row + 6);
    tctx.lineTo(54, row);
    tctx.moveTo(94, row + 6);
    tctx.lineTo(74, row);
    tctx.stroke();
  }

  const tireTread = new THREE.CanvasTexture(treadCanvas);
  tireTread.wrapS = THREE.RepeatWrapping;
  tireTread.wrapT = THREE.RepeatWrapping;
  tireTread.repeat.set(1, 5);
  tireTread.colorSpace = THREE.SRGBColorSpace;
  tireTread.anisotropy = maxAnisotropy;

  // 2. Cross-drilled brushed steel brake rotor (128x128)
  const rSize = 128;
  const rCanvas = document.createElement('canvas');
  rCanvas.width = rSize;
  rCanvas.height = rSize;
  const rctx = rCanvas.getContext('2d')!;
  const half = rSize / 2;
  rctx.fillStyle = '#181c22';
  rctx.fillRect(0, 0, rSize, rSize);

  // Outer friction ring with concentric brushed lines
  const rg = rctx.createRadialGradient(half, half, 20, half, half, 60);
  rg.addColorStop(0, '#3a414c');
  rg.addColorStop(0.28, '#232830');
  rg.addColorStop(0.32, '#9aa5b4');
  rg.addColorStop(0.68, '#b8c3d0');
  rg.addColorStop(0.98, '#7c8796');
  rg.addColorStop(1, '#2d333d');
  rctx.fillStyle = rg;
  rctx.beginPath();
  rctx.arc(half, half, 62, 0, Math.PI * 2);
  rctx.fill();

  rctx.strokeStyle = 'rgba(255,255,255,0.16)';
  rctx.lineWidth = 1;
  for (let rr = 26; rr < 58; rr += 3) {
    rctx.beginPath();
    rctx.arc(half, half, rr, 0, Math.PI * 2);
    rctx.stroke();
  }

  // Cross-drilled cooling holes + diagonal vents
  rctx.fillStyle = '#14181f';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    for (const [dr, da] of [
      [34, 0],
      [42, 0.08],
      [50, 0.16],
    ]) {
      rctx.beginPath();
      rctx.arc(half + Math.cos(a + da) * dr, half + Math.sin(a + da) * dr, 2.2, 0, Math.PI * 2);
      rctx.fill();
    }
  }

  const brakeRotor = new THREE.CanvasTexture(rCanvas);
  brakeRotor.colorSpace = THREE.SRGBColorSpace;
  brakeRotor.anisotropy = maxAnisotropy;

  // 3. Dark hexagonal honeycomb sport grille (64x64 repeating)
  const gSize = 64;
  const gCanvas = document.createElement('canvas');
  gCanvas.width = gSize;
  gCanvas.height = gSize;
  const gctx = gCanvas.getContext('2d')!;
  gctx.fillStyle = '#07090d';
  gctx.fillRect(0, 0, gSize, gSize);
  gctx.strokeStyle = '#333c4a';
  gctx.lineWidth = 2.4;
  const r = 8;
  const hStep = r * Math.sqrt(3);
  for (let row = -1; row < 6; row++) {
    for (let col = -1; col < 6; col++) {
      const cx = col * r * 1.5;
      const cy = row * hStep + (col % 2 === 0 ? 0 : hStep / 2);
      gctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2;
        const px = cx + Math.cos(ang) * r;
        const py = cy + Math.sin(ang) * r;
        if (k === 0) gctx.moveTo(px, py);
        else gctx.lineTo(px, py);
      }
      gctx.closePath();
      gctx.stroke();
    }
  }
  const grilleMesh = new THREE.CanvasTexture(gCanvas);
  grilleMesh.wrapS = THREE.RepeatWrapping;
  grilleMesh.wrapT = THREE.RepeatWrapping;
  grilleMesh.repeat.set(6, 2);
  grilleMesh.colorSpace = THREE.SRGBColorSpace;
  grilleMesh.anisotropy = maxAnisotropy;

  const playerPlate = makePlateCanvas('RFT · 01', '#1d4ed8', maxAnisotropy);
  const trafficPlate = makePlateCanvas('DL 3C 77', '#2563eb', maxAnisotropy);

  return {
    tireTread,
    brakeRotor,
    grilleMesh,
    playerPlate,
    trafficPlate,
    dispose() {
      tireTread.dispose();
      brakeRotor.dispose();
      grilleMesh.dispose();
      playerPlate.dispose();
      trafficPlate.dispose();
    },
  };
}

/** Lush Kyoto/Hakone mossy grass ground sprinkled with fallen pink sakura petals */
export function createJapanGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = (y * size + x) * 4;
      const patch = fbmTileable(u, v, 6, 3, 811);
      const blade = hash2(x, y, size, 919);

      // Rich emerald moss & bamboo-forest greens with subtle warm sunlit variation
      px[i] = Math.round(52 + patch * 36 + blade * 12);
      px[i + 1] = Math.round(88 + patch * 46 + blade * 18);
      px[i + 2] = Math.round(48 + patch * 22 + blade * 10);
      px[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Scatter soft fallen cherry blossom petals across the ground
  for (let p = 0; p < 160; p++) {
    const pxPos = hash2(p, 7, 256, 307) * size;
    const pyPos = hash2(p, 19, 256, 409) * size;
    const pr = 1.4 + hash2(p, 3, 256, 523) * 1.8;
    ctx.fillStyle = p % 3 === 0 ? 'rgba(255,214,228,0.82)' : 'rgba(249,168,212,0.72)';
    ctx.beginPath();
    ctx.ellipse(pxPos, pyPos, pr * 1.35, pr * 0.85, p * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 34);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Soft pink cherry blossom petal sprite for Japan ambient falling particles */
export function createSakuraPetalTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(-0.4);
  const grad = ctx.createRadialGradient(-4, -4, 3, 0, 0, 24);
  grad.addColorStop(0, 'rgba(255, 241, 246, 1)');
  grad.addColorStop(0.55, 'rgba(251, 182, 206, 0.95)');
  grad.addColorStop(1, 'rgba(244, 114, 182, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.bezierCurveTo(18, -14, 18, 12, 0, 20);
  ctx.bezierCurveTo(-18, 12, -18, -14, 0, -18);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}


