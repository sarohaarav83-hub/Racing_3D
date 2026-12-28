import * as THREE from 'three';
import type { ExploreLandmarkPin, MapPreset } from './types';

export const EXPLORE_BOUNDARY = 162;
export const RING_ROAD_RADIUS = 96;
export const LAKE_CENTER = { x: -50, z: -30, r: 22 };
export const DRIFT_PAD = { x: 118, z: 22, r: 20 };

export interface ExploreCollider {
  x: number;
  z: number;
  r: number;
  label: string;
  japanOnly?: boolean;
}

export interface ExploreLandmarkDef {
  id: string;
  label: string;
  x: number;
  z: number;
  radius: number;
}

export const EXPLORE_LANDMARKS: ExploreLandmarkDef[] = [
  { id: 'torii', label: 'बड़ा तोरी गेट', x: 0, z: -36, radius: 6.5 },
  { id: 'fuji_view', label: 'फ़ूजी व्यू पॉइंट', x: 0, z: -138, radius: 7.5 },
  { id: 'lake', label: 'झील किनारा', x: -50, z: -5, radius: 6.8 },
  { id: 'pagoda', label: 'क्योतो पगोडा', x: 52, z: -32, radius: 7.5 },
  { id: 'drift', label: 'ड्रिफ़्ट रिंग', x: 118, z: 22, radius: 7.5 },
  { id: 'bamboo', label: 'बांस जंगल', x: -116, z: 28, radius: 7.0 },
  { id: 'garden', label: 'सकुरा बगीचा', x: 56, z: 68, radius: 7.0 },
  { id: 'south_gate', label: 'दक्षिण प्रवेश द्वार', x: 0, z: 124, radius: 6.5 },
];

/** Returns true if (x, z) lies on a paved road, plaza, drift ring, or overlook terrace */
function isOnFlatZone(x: number, z: number): number {
  const r = Math.hypot(x, z);
  // Ring road
  const ringDist = Math.abs(r - RING_ROAD_RADIUS);
  let flat = ringDist < 10 ? 1 : Math.max(0, 1 - (ringDist - 10) / 10);

  // North–South avenue
  if (Math.abs(z) < 152) {
    const d = Math.abs(x);
    flat = Math.max(flat, d < 9 ? 1 : Math.max(0, 1 - (d - 9) / 10));
  }
  // East–West avenue
  if (Math.abs(x) < 142) {
    const d = Math.abs(z);
    flat = Math.max(flat, d < 9 ? 1 : Math.max(0, 1 - (d - 9) / 10));
  }
  // Central Plaza
  if (r < 28) flat = Math.max(flat, r < 22 ? 1 : (28 - r) / 6);

  // East Drift Pad
  const dp = Math.hypot(x - DRIFT_PAD.x, z - DRIFT_PAD.z);
  if (dp < DRIFT_PAD.r + 7) {
    flat = Math.max(flat, dp < DRIFT_PAD.r + 1 ? 1 : (DRIFT_PAD.r + 7 - dp) / 6);
  }

  // Pagoda Courtyard
  const pg = Math.hypot(x - 56, z + 42);
  if (pg < 22) flat = Math.max(flat, pg < 15 ? 1 : (22 - pg) / 7);

  // Bamboo Shrine clearing
  const bm = Math.hypot(x + 116, z - 28);
  if (bm < 20) flat = Math.max(flat, bm < 14 ? 1 : (20 - bm) / 6);

  // Fuji North Terrace
  const fv = Math.hypot(x, z + 140);
  if (fv < 24) flat = Math.max(flat, fv < 17 ? 1 : (24 - fv) / 7);

  return Math.min(1, Math.max(0, flat));
}

/** Shared deterministic terrain elevation function used by both mesh generation and vehicle physics */
export function getExploreHeight(x: number, z: number): number {
  // Shallow lake basin in the northwest quadrant
  const lakeD = Math.hypot(x - LAKE_CENTER.x, z - LAKE_CENTER.z);
  if (lakeD < LAKE_CENTER.r + 4) {
    const t = Math.max(0, 1 - lakeD / (LAKE_CENTER.r + 4));
    return -1.4 * Math.min(1, t * 2.2);
  }

  const flat = isOnFlatZone(x, z);
  const wave =
    Math.sin(x * 0.042) * Math.cos(z * 0.038) * 1.9 +
    Math.sin((x + z) * 0.025) * 1.4;
  const r = Math.hypot(x, z);
  const rim = r > 146 ? Math.pow((r - 146) / 38, 1.8) * 9.5 : 0;

  return Math.max(0, (wave + 1.2) * (1 - flat) * 0.85) + rim;
}

export interface ExploreWorldHandle {
  root: THREE.Group;
  colliders: ExploreCollider[];
  beacons: Array<{
    def: ExploreLandmarkDef;
    group: THREE.Group;
    ring: THREE.Mesh;
    beam: THREE.Mesh;
    discovered: boolean;
  }>;
  applyTheme: (preset: MapPreset, snowy: boolean) => void;
  update: (elapsed: number) => void;
  resetDiscovery: () => void;
  getPins: () => ExploreLandmarkPin[];
  dispose: () => void;
}

interface BuildExploreParams {
  roadMap: THREE.Texture;
  japanGroundMap: THREE.Texture;
  snowGroundMap: THREE.Texture;
  rockNormalMap: THREE.Texture;
  rockRoughnessMap: THREE.Texture;
}

function buildToriiGate(
  width: number,
  height: number,
  redMat: THREE.Material,
  darkMat: THREE.Material,
  stoneMat: THREE.Material,
  goldMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const half = width / 2;
  for (const side of [-1, 1]) {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.1, 1.15), stoneMat);
    plinth.position.set(side * half, 0.55, 0);
    g.add(plinth);

    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, height, 10), redMat);
    pillar.position.set(side * half, height / 2 + 0.5, 0);
    pillar.castShadow = true;
    g.add(pillar);
  }
  const nuki = new THREE.Mesh(new THREE.BoxGeometry(width + 3.2, 0.52, 0.48), redMat);
  nuki.position.set(0, height - 1.35, 0);
  g.add(nuki);

  const kasagi = new THREE.Mesh(new THREE.BoxGeometry(width + 5.0, 0.65, 0.85), redMat);
  kasagi.position.set(0, height + 0.55, 0);
  g.add(kasagi);

  const cap = new THREE.Mesh(new THREE.BoxGeometry(width + 5.8, 0.3, 1.08), darkMat);
  cap.position.set(0, height + 0.96, 0);
  g.add(cap);

  for (const side of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.38, 1.05), darkMat);
    tip.position.set(side * (half + 3.0), height + 1.18, 0);
    tip.rotation.z = side * 0.24;
    g.add(tip);
  }

  const tablet = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.6, 0.28), darkMat);
  tablet.position.set(0, height - 0.35, 0.14);
  g.add(tablet);
  const gold = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.25, 0.32), goldMat);
  gold.position.set(0, height - 0.35, 0.14);
  g.add(gold);

  return g;
}

export function buildExploreWorld(params: BuildExploreParams): ExploreWorldHandle {
  const root = new THREE.Group();
  const japanGroup = new THREE.Group();
  const alpineGroup = new THREE.Group();
  root.add(japanGroup);
  root.add(alpineGroup);

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  // ---- Shared Materials ----
  const terrainMat = new THREE.MeshStandardMaterial({
    map: params.japanGroundMap.clone(),
    roughness: 0.92,
    metalness: 0.02,
  });
  const tMap = terrainMat.map!;
  tMap.needsUpdate = true;
  tMap.wrapS = THREE.RepeatWrapping;
  tMap.wrapT = THREE.RepeatWrapping;
  tMap.repeat.set(16, 16);

  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0x262b35,
    roughness: 0.72,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const roadLineMat = new THREE.MeshBasicMaterial({
    color: 0xf1f5f9,
    transparent: true,
    opacity: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const plazaMat = new THREE.MeshStandardMaterial({
    color: 0x9ca3af,
    roughness: 0.8,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.88, metalness: 0.05 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xd9261c, roughness: 0.42, metalness: 0.1 });
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.58, metalness: 0.18 });
  const timberMat = new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.82, metalness: 0.04 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.88, roughness: 0.22 });
  const sakuraMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, flatShading: true });
  const sakuraTrunkMat = new THREE.MeshStandardMaterial({ color: 0x4b2e26, roughness: 0.92 });
  const bambooMat = new THREE.MeshStandardMaterial({ color: 0x3b7a3d, roughness: 0.65, metalness: 0.05 });
  const lanternGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff7ed,
    emissive: 0xff6b35,
    emissiveIntensity: 2.1,
    roughness: 0.3,
  });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xf4f9ff, roughness: 0.74, flatShading: true });
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    normalMap: params.rockNormalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: params.rockRoughnessMap,
    roughness: 1.0,
    flatShading: true,
  });
  const pineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, flatShading: true });
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e6091,
    metalness: 0.22,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.86,
  });
  const iceMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    metalness: 0.18,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.6,
  });

  // 1. Sculpted Open-World Terrain Mesh (420m × 420m)
  const terrainGeo = new THREE.PlaneGeometry(420, 420, 68, 68);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, getExploreHeight(x, z));
  }
  terrainGeo.computeVertexNormals();
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  root.add(terrain);

  // 2. Paved Open-World Road Network (Ring Road + Cross Boulevards + Plazas + Drift Pad)
  const ringRoad = new THREE.Mesh(new THREE.RingGeometry(RING_ROAD_RADIUS - 7, RING_ROAD_RADIUS + 7, 72), asphaltMat);
  ringRoad.rotation.x = -Math.PI / 2;
  ringRoad.position.y = 0.08;
  ringRoad.receiveShadow = true;
  root.add(ringRoad);

  // Dashed white lane line around ring road
  const dashGeo = new THREE.PlaneGeometry(0.45, 4.2);
  dashGeo.rotateX(-Math.PI / 2);
  const dashCount = 48;
  const ringDashes = new THREE.InstancedMesh(dashGeo, roadLineMat, dashCount);
  for (let i = 0; i < dashCount; i++) {
    const a = (i / dashCount) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * RING_ROAD_RADIUS, 0.11, Math.sin(a) * RING_ROAD_RADIUS);
    dummy.rotation.set(0, -a, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    ringDashes.setMatrixAt(i, dummy.matrix);
  }
  ringDashes.computeBoundingSphere();
  root.add(ringDashes);

  // North–South Avenue (passes right under the Torii Gates to Mt. Fuji Overlook)
  const nsRoad = new THREE.Mesh(new THREE.PlaneGeometry(14, 290), asphaltMat);
  nsRoad.rotation.x = -Math.PI / 2;
  nsRoad.position.set(0, 0.085, -4);
  nsRoad.receiveShadow = true;
  root.add(nsRoad);

  const nsCenter = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 270), roadLineMat);
  nsCenter.rotation.x = -Math.PI / 2;
  nsCenter.position.set(0, 0.115, -4);
  root.add(nsCenter);

  // East–West Avenue
  const ewRoad = new THREE.Mesh(new THREE.PlaneGeometry(274, 14), asphaltMat);
  ewRoad.rotation.x = -Math.PI / 2;
  ewRoad.position.set(0, 0.082, 0);
  ewRoad.receiveShadow = true;
  root.add(ewRoad);

  const ewCenter = new THREE.Mesh(new THREE.PlaneGeometry(254, 0.35), roadLineMat);
  ewCenter.rotation.x = -Math.PI / 2;
  ewCenter.position.set(0, 0.114, 0);
  root.add(ewCenter);

  // Central Stone Plaza Circle
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(21, 32), plazaMat);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.095;
  plaza.receiveShadow = true;
  root.add(plaza);

  const plazaRing = new THREE.Mesh(new THREE.RingGeometry(10.5, 11.4, 32), roadLineMat);
  plazaRing.rotation.x = -Math.PI / 2;
  plazaRing.position.y = 0.118;
  root.add(plazaRing);

  // East Drift Pad Circle
  const driftPad = new THREE.Mesh(new THREE.CircleGeometry(DRIFT_PAD.r, 36), asphaltMat);
  driftPad.rotation.x = -Math.PI / 2;
  driftPad.position.set(DRIFT_PAD.x, 0.09, DRIFT_PAD.z);
  driftPad.receiveShadow = true;
  root.add(driftPad);

  const driftRing = new THREE.Mesh(new THREE.RingGeometry(11.8, 12.6, 36), roadLineMat);
  driftRing.rotation.x = -Math.PI / 2;
  driftRing.position.set(DRIFT_PAD.x, 0.12, DRIFT_PAD.z);
  root.add(driftRing);

  // North Fuji Viewing Terrace
  const terrace = new THREE.Mesh(new THREE.BoxGeometry(36, 0.32, 24), plazaMat);
  terrace.position.set(0, 0.05, -142);
  terrace.receiveShadow = true;
  root.add(terrace);

  // Lake Surface (water in Japan, solid frozen glacier ice in Alpine!)
  const lakeGeo = new THREE.CircleGeometry(LAKE_CENTER.r + 2.5, 32);
  lakeGeo.rotateX(-Math.PI / 2);
  const lakeMesh = new THREE.Mesh(lakeGeo, waterMat);
  lakeMesh.position.set(LAKE_CENTER.x, -0.32, LAKE_CENTER.z);
  root.add(lakeMesh);

  // 3. Shared Solid Colliders List
  const colliders: ExploreCollider[] = [
    { x: LAKE_CENTER.x, z: LAKE_CENTER.z, r: LAKE_CENTER.r - 1.5, label: 'झील', japanOnly: true },
    { x: 56, z: -48, r: 6.2, label: 'पगोडा' },
    { x: -120, z: 42, r: 5.2, label: 'मंदिर' },
    { x: 118, z: -10, r: 4.5, label: 'टी हाउस' },
  ];

  // =========================================================================
  // 4. JAPAN OPEN-WORLD THEME (Torii, Pagoda, Sakura, Bamboo, Bridge, Mt. Fuji)
  // =========================================================================
  // Grand Torii Avenue along North–South Road (drive right through them!)
  for (const gz of [118, 52, -36, -80, -124]) {
    const gate = buildToriiGate(16.5, 9.6, redMat, darkWoodMat, stoneMat, goldMat);
    gate.position.set(0, 0, gz);
    japanGroup.add(gate);
  }
  // Small shrine Torii overlooking the Lake island
  const lakeTorii = buildToriiGate(8.5, 5.4, redMat, darkWoodMat, stoneMat, goldMat);
  lakeTorii.position.set(LAKE_CENTER.x, -0.25, LAKE_CENTER.z);
  lakeTorii.rotation.y = 0.55;
  japanGroup.add(lakeTorii);

  // 5-Tiered Kyoto Pagoda Courtyard at (56, -48)
  const pagodaCourtyard = new THREE.Mesh(new THREE.BoxGeometry(28, 0.22, 28), plazaMat);
  pagodaCourtyard.position.set(56, 0.04, -44);
  japanGroup.add(pagodaCourtyard);

  const pagoda = new THREE.Group();
  pagoda.position.set(56, 0.15, -48);
  const pagodaBase = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.2, 9.6), stoneMat);
  pagodaBase.position.y = 0.6;
  pagoda.add(pagodaBase);
  for (let t = 0; t < 5; t++) {
    const w = 7.4 - t * 1.05;
    const y = 2.4 + t * 3.1;
    const core = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, w), redMat);
    core.position.y = y;
    core.castShadow = true;
    pagoda.add(core);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.96, 1.5, 4), darkWoodMat);
    roof.position.y = y + 1.55;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    pagoda.add(roof);
  }
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.28, 4.4, 8), goldMat);
  spire.position.y = 19.6;
  pagoda.add(spire);
  japanGroup.add(pagoda);

  // Tea-House Pavilion flanking the East Drift Pad at (118, -10)
  const teaHouse = new THREE.Group();
  teaHouse.position.set(118, 0.1, -10);
  const thDeck = new THREE.Mesh(new THREE.BoxGeometry(10, 0.5, 8), timberMat);
  thDeck.position.y = 0.25;
  teaHouse.add(thDeck);
  const thWalls = new THREE.Mesh(new THREE.BoxGeometry(7.6, 3.2, 5.6), new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.78 }));
  thWalls.position.y = 2.1;
  teaHouse.add(thWalls);
  const thRoof = new THREE.Mesh(new THREE.ConeGeometry(7.8, 2.4, 4), darkWoodMat);
  thRoof.position.y = 4.9;
  thRoof.rotation.y = Math.PI / 4;
  teaHouse.add(thRoof);
  japanGroup.add(teaHouse);

  // West Bamboo Forest Shrine at (-120, 42)
  const shrine = new THREE.Group();
  shrine.position.set(-120, 0.1, 42);
  const shCore = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.4, 6.2), redMat);
  shCore.position.y = 1.7;
  shrine.add(shCore);
  const shRoof = new THREE.Mesh(new THREE.ConeGeometry(6.2, 2.2, 4), darkWoodMat);
  shRoof.position.y = 4.5;
  shRoof.rotation.y = Math.PI / 4;
  shrine.add(shRoof);
  japanGroup.add(shrine);

  // Dense Instanced Bamboo Grove around West Shrine
  const bambooCount = 72;
  const bambooGeo = new THREE.CylinderGeometry(0.18, 0.24, 11, 6);
  const bambooInst = new THREE.InstancedMesh(bambooGeo, bambooMat, bambooCount);
  let placed = 0;
  for (let attempt = 0; attempt < 260 && placed < bambooCount; attempt++) {
    const bx = -148 + Math.random() * 52;
    const bz = 14 + Math.random() * 58;
    if (Math.hypot(bx + 116, bz - 28) < 13 || Math.hypot(bx + 120, bz - 42) < 9 || isOnFlatZone(bx, bz) > 0.3) continue;
    const h = 0.8 + Math.random() * 0.55;
    dummy.position.set(bx, getExploreHeight(bx, bz) + 5.2 * h, bz);
    dummy.rotation.set((Math.random() - 0.5) * 0.08, Math.random() * Math.PI, (Math.random() - 0.5) * 0.08);
    dummy.scale.set(1, h, 1);
    dummy.updateMatrix();
    bambooInst.setMatrixAt(placed, dummy.matrix);
    placed++;
  }
  bambooInst.count = placed;
  bambooInst.computeBoundingSphere();
  japanGroup.add(bambooInst);

  // Vermilion Arched Footbridge on edge of Mirror Lake
  const bridge = new THREE.Mesh(new THREE.TorusGeometry(9, 0.55, 8, 20, Math.PI), redMat);
  bridge.position.set(LAKE_CENTER.x + 12, -1.6, LAKE_CENTER.z + 10);
  bridge.rotation.y = -0.65;
  bridge.scale.set(1.0, 0.45, 2.2);
  japanGroup.add(bridge);

  // Lush Sakura Cherry Blossom Forest across the valley (avoiding roads & lake!)
  const sakuraCount = 68;
  const sTrunkGeo = new THREE.CylinderGeometry(0.22, 0.38, 4.0, 6);
  const sCanopyGeo = new THREE.DodecahedronGeometry(2.4, 0);
  const sTrunks = new THREE.InstancedMesh(sTrunkGeo, sakuraTrunkMat, sakuraCount);
  const sCanopies = new THREE.InstancedMesh(sCanopyGeo, sakuraMat, sakuraCount * 2);
  let sPlaced = 0;
  for (let attempt = 0; attempt < 400 && sPlaced < sakuraCount; attempt++) {
    const angle = Math.random() * Math.PI * 2;
    const rad = 26 + Math.random() * 124;
    const sx = Math.cos(angle) * rad;
    const sz = Math.sin(angle) * rad;
    if (isOnFlatZone(sx, sz) > 0.25) continue;
    if (Math.hypot(sx - LAKE_CENTER.x, sz - LAKE_CENTER.z) < LAKE_CENTER.r + 5) continue;
    if (Math.hypot(sx - 56, sz + 48) < 16) continue;
    if (Math.hypot(sx + 120, sz - 42) < 14) continue;
    if (Math.hypot(sx - 118, sz + 10) < 12) continue;

    const gy = getExploreHeight(sx, sz);
    const sc = 0.85 + Math.random() * 0.55;
    dummy.position.set(sx, gy + 1.9 * sc, sz);
    dummy.rotation.set((Math.random() - 0.5) * 0.14, Math.random() * Math.PI, (Math.random() - 0.5) * 0.14);
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    sTrunks.setMatrixAt(sPlaced, dummy.matrix);

    for (let b = 0; b < 2; b++) {
      const ci = sPlaced * 2 + b;
      dummy.position.set(sx + (b === 0 ? 0 : 1.15 * sc), gy + (b === 0 ? 4.4 : 3.9) * sc, sz);
      dummy.rotation.set(Math.random(), Math.random() * Math.PI, Math.random());
      const bs = b === 0 ? sc * 1.18 : sc * 0.86;
      dummy.scale.set(bs * 1.25, bs * 0.72, bs * 1.18);
      dummy.updateMatrix();
      sCanopies.setMatrixAt(ci, dummy.matrix);
      tmpColor.setHex(ci % 3 === 0 ? 0xffb7d0 : ci % 3 === 1 ? 0xffd1e3 : 0xf472b6);
      sCanopies.setColorAt(ci, tmpColor);
    }
    sPlaced++;
  }
  sTrunks.count = sPlaced;
  sCanopies.count = sPlaced * 2;
  sTrunks.computeBoundingSphere();
  sCanopies.computeBoundingSphere();
  japanGroup.add(sTrunks);
  japanGroup.add(sCanopies);

  // Glowing Stone Lanterns (Tōrō) ringing the ring road & plaza
  const lCount = 24;
  const lBaseGeo = new THREE.BoxGeometry(0.55, 1.5, 0.55);
  const lHeadGeo = new THREE.BoxGeometry(0.68, 0.56, 0.68);
  const lRoofGeo = new THREE.ConeGeometry(0.84, 0.45, 4);
  const lBases = new THREE.InstancedMesh(lBaseGeo, stoneMat, lCount);
  const lHeads = new THREE.InstancedMesh(lHeadGeo, lanternGlowMat, lCount);
  const lRoofs = new THREE.InstancedMesh(lRoofGeo, stoneMat, lCount);
  for (let i = 0; i < lCount; i++) {
    const a = (i / lCount) * Math.PI * 2;
    const rad = i % 2 === 0 ? RING_ROAD_RADIUS + 9.5 : RING_ROAD_RADIUS - 9.5;
    const lx = Math.cos(a) * rad;
    const lz = Math.sin(a) * rad;
    const ly = getExploreHeight(lx, lz);
    dummy.position.set(lx, ly + 0.75, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lBases.setMatrixAt(i, dummy.matrix);
    dummy.position.set(lx, ly + 1.78, lz);
    dummy.updateMatrix();
    lHeads.setMatrixAt(i, dummy.matrix);
    dummy.position.set(lx, ly + 2.25, lz);
    dummy.rotation.set(0, Math.PI / 4, 0);
    dummy.updateMatrix();
    lRoofs.setMatrixAt(i, dummy.matrix);
  }
  lBases.computeBoundingSphere();
  lHeads.computeBoundingSphere();
  lRoofs.computeBoundingSphere();
  japanGroup.add(lBases);
  japanGroup.add(lHeads);
  japanGroup.add(lRoofs);

  // Towering Symmetrical MOUNT FUJI overlooking the North Horizon!
  const fujiPoints: THREE.Vector2[] = [
    new THREE.Vector2(170, -8),
    new THREE.Vector2(134, 12),
    new THREE.Vector2(98, 36),
    new THREE.Vector2(70, 62),
    new THREE.Vector2(46, 92),
    new THREE.Vector2(28, 118),
    new THREE.Vector2(16, 132),
    new THREE.Vector2(0, 130),
  ];
  const fujiBase = new THREE.Mesh(
    new THREE.LatheGeometry(fujiPoints, 32),
    new THREE.MeshStandardMaterial({ color: 0x3b4d71, roughness: 0.92, flatShading: true })
  );
  fujiBase.position.set(0, -4, -310);
  japanGroup.add(fujiBase);

  const fujiCapPoints: THREE.Vector2[] = [
    new THREE.Vector2(62, 72),
    new THREE.Vector2(48, 92),
    new THREE.Vector2(29, 118),
    new THREE.Vector2(16.5, 133),
    new THREE.Vector2(0, 131.5),
  ];
  const fujiCapGeo = new THREE.LatheGeometry(fujiCapPoints, 28);
  const fPos = fujiCapGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < fPos.count; i++) {
    const y = fPos.getY(i);
    if (y < 78) {
      const a = Math.atan2(fPos.getZ(i), fPos.getX(i));
      fPos.setY(i, y + Math.sin(a * 7) * 5.6 + Math.cos(a * 4) * 3.4);
    }
  }
  fujiCapGeo.computeVertexNormals();
  const fujiCap = new THREE.Mesh(fujiCapGeo, snowMat);
  fujiCap.position.set(0, -3.5, -310);
  japanGroup.add(fujiCap);

  // 360° Horizon Mountain Ring framing the entire explorable valley
  const mtnBaseGeo = new THREE.ConeGeometry(42, 68, 7);
  const mtnCapGeo = new THREE.ConeGeometry(20, 32, 7);
  const mRingCount = 24;
  const jRing = new THREE.InstancedMesh(mtnBaseGeo, rockMat, mRingCount);
  const aRingBase = new THREE.InstancedMesh(mtnBaseGeo, rockMat, mRingCount);
  const aRingCaps = new THREE.InstancedMesh(mtnCapGeo, snowMat, mRingCount);
  for (let i = 0; i < mRingCount; i++) {
    const a = (i / mRingCount) * Math.PI * 2;
    // Leave opening directly North in Japan so Mt. Fuji stands proud & unobstructed
    const dist = 205 + (i % 3) * 24;
    const mx = Math.cos(a) * dist;
    const mz = Math.sin(a) * dist;
    const sy = 0.8 + ((i * 5) % 4) * 0.35;
    const sx = 1.0 + (i % 3) * 0.3;

    const skipNorth = Math.abs(Math.atan2(mx, -mz)) < 0.45;
    dummy.position.set(mx, 28 * sy, mz);
    dummy.rotation.set(0, i * 1.1, 0);
    dummy.scale.set(sx, skipNorth ? sy * 0.45 : sy, sx);
    dummy.updateMatrix();
    jRing.setMatrixAt(i, dummy.matrix);
    tmpColor.setHex(i % 2 === 0 ? 0x2c4a3e : 0x3b584b);
    jRing.setColorAt(i, tmpColor);

    dummy.scale.set(sx, sy * 1.15, sx);
    dummy.position.set(mx, 32 * sy, mz);
    dummy.updateMatrix();
    aRingBase.setMatrixAt(i, dummy.matrix);
    tmpColor.setHex(i % 2 === 0 ? 0x475569 : 0x64748b);
    aRingBase.setColorAt(i, tmpColor);

    dummy.position.set(mx, 50 * sy, mz);
    dummy.scale.set(sx * 1.02, sy * 1.15, sx * 1.02);
    dummy.updateMatrix();
    aRingCaps.setMatrixAt(i, dummy.matrix);
  }
  jRing.computeBoundingSphere();
  aRingBase.computeBoundingSphere();
  aRingCaps.computeBoundingSphere();
  japanGroup.add(jRing);
  alpineGroup.add(aRingBase);
  alpineGroup.add(aRingCaps);

  // =========================================================================
  // 5. ALPINE SNOW OPEN-WORLD THEME (Chalet Lodge, Watchtower, Pine Forest)
  // =========================================================================
  // Timber Alpine Chalet Lodge at (56, -48)
  const chalet = new THREE.Group();
  chalet.position.set(56, 0.1, -48);
  const cBase = new THREE.Mesh(new THREE.BoxGeometry(11, 1.4, 9), stoneMat);
  cBase.position.y = 0.7;
  chalet.add(cBase);
  const cBody = new THREE.Mesh(new THREE.BoxGeometry(9.6, 5.2, 7.6), timberMat);
  cBody.position.y = 4.0;
  cBody.castShadow = true;
  chalet.add(cBody);
  const cRoof = new THREE.Mesh(new THREE.ConeGeometry(8.8, 3.6, 4), snowMat);
  cRoof.position.y = 8.4;
  cRoof.rotation.y = Math.PI / 4;
  chalet.add(cRoof);
  alpineGroup.add(chalet);

  // Frosted Pine Forest across the Alpine valley
  const pineCount = 72;
  const pTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.34, 4.6, 6), sakuraTrunkMat, pineCount);
  const pLeaves = new THREE.InstancedMesh(new THREE.ConeGeometry(2.2, 5.2, 6), pineMat, pineCount);
  let pPlaced = 0;
  for (let attempt = 0; attempt < 400 && pPlaced < pineCount; attempt++) {
    const angle = Math.random() * Math.PI * 2;
    const rad = 28 + Math.random() * 124;
    const px = Math.cos(angle) * rad;
    const pz = Math.sin(angle) * rad;
    if (isOnFlatZone(px, pz) > 0.25) continue;
    if (Math.hypot(px - LAKE_CENTER.x, pz - LAKE_CENTER.z) < LAKE_CENTER.r + 4) continue;
    const gy = getExploreHeight(px, pz);
    const sc = 0.85 + Math.random() * 0.65;
    dummy.position.set(px, gy + 2.2 * sc, pz);
    dummy.rotation.set(0, Math.random() * Math.PI, 0);
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    pTrunks.setMatrixAt(pPlaced, dummy.matrix);
    dummy.position.set(px, gy + 5.6 * sc, pz);
    dummy.updateMatrix();
    pLeaves.setMatrixAt(pPlaced, dummy.matrix);
    tmpColor.setHex(pPlaced % 3 === 0 ? 0x2f5f4f : pPlaced % 3 === 1 ? 0xdbeafe : 0x25493b);
    pLeaves.setColorAt(pPlaced, tmpColor);
    pPlaced++;
  }
  pTrunks.count = pPlaced;
  pLeaves.count = pPlaced;
  pTrunks.computeBoundingSphere();
  pLeaves.computeBoundingSphere();
  alpineGroup.add(pTrunks);
  alpineGroup.add(pLeaves);

  // =========================================================================
  // 6. Floating Glowing Discovery Checkpoint Beacons (8 Landmarks!)
  // =========================================================================
  const ringGeo = new THREE.TorusGeometry(3.4, 0.24, 10, 28);
  const beamGeo = new THREE.CylinderGeometry(0.45, 1.8, 19, 12, 1, true);
  const beacons = EXPLORE_LANDMARKS.map((def) => {
    const group = new THREE.Group();
    group.position.set(def.x, getExploreHeight(def.x, def.z), def.z);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf472b6,
      transparent: true,
      opacity: 0.92,
    });
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 2.6;
    group.add(ring);

    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = 9.5;
    group.add(beam);

    root.add(group);
    return { def, group, ring, beam, discovered: false };
  });

  const applyTheme = (preset: MapPreset, snowy: boolean) => {
    const isJapan = preset === 'japan';
    japanGroup.visible = isJapan;
    alpineGroup.visible = !isJapan;

    terrainMat.map = snowy ? params.snowGroundMap : isJapan ? params.japanGroundMap : params.japanGroundMap;
    if (terrainMat.map) {
      terrainMat.map.wrapS = THREE.RepeatWrapping;
      terrainMat.map.wrapT = THREE.RepeatWrapping;
      terrainMat.map.repeat.set(16, 16);
    }
    terrainMat.color.setHex(snowy ? 0xf6faff : 0xffffff);
    terrainMat.needsUpdate = true;

    asphaltMat.color.setHex(snowy ? 0x3b4452 : 0x262b35);
    lakeMesh.material = isJapan && !snowy ? waterMat : iceMat;

    for (const b of beacons) {
      const rMat = b.ring.material as THREE.MeshBasicMaterial;
      const bMat = b.beam.material as THREE.MeshBasicMaterial;
      if (isJapan && !snowy) {
        rMat.color.setHex(0xf472b6);
        bMat.color.setHex(0xfbbf24);
      } else {
        rMat.color.setHex(0x38bdf8);
        bMat.color.setHex(0xe0f2fe);
      }
    }
  };

  const update = (elapsed: number) => {
    for (let i = 0; i < beacons.length; i++) {
      const b = beacons[i];
      if (b.discovered) {
        b.group.visible = false;
        continue;
      }
      b.group.visible = true;
      b.ring.rotation.y = elapsed * 1.4 + i * 0.6;
      b.ring.position.y = 2.6 + Math.sin(elapsed * 2.5 + i) * 0.45;
      const pulse = 0.16 + Math.sin(elapsed * 3.0 + i) * 0.08;
      (b.beam.material as THREE.MeshBasicMaterial).opacity = pulse;
    }
  };

  const resetDiscovery = () => {
    for (const b of beacons) {
      b.discovered = false;
      b.group.visible = true;
    }
  };

  const getPins = (): ExploreLandmarkPin[] =>
    beacons.map((b) => ({
      id: b.def.id,
      label: b.def.label,
      x: b.def.x,
      z: b.def.z,
      discovered: b.discovered,
    }));

  const dispose = () => {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });
  };

  return {
    root,
    colliders,
    beacons,
    applyTheme,
    update,
    resetDiscovery,
    getPins,
    dispose,
  };
}
