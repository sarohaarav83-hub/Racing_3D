import * as THREE from 'three';
import type { CarTextures } from './textures';

export type TrafficKind = 'sedan' | 'suv' | 'coupe' | 'truck';

export interface PlayerCarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  paintMaterial: THREE.MeshPhysicalMaterial;
  brakeLightMaterial: THREE.MeshStandardMaterial;
  headlightMaterial: THREE.MeshStandardMaterial;
  nitroFlames: THREE.Mesh[];
  contactShadow: THREE.Mesh;
}

export interface TrafficCarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  halfWidth: number;
  halfLength: number;
  height: number;
  kind: TrafficKind;
}

/** Rotate an XY side profile extrusion so shape.x maps to world +Z (-X = front, +X = rear) */
function extrudeSideProfile(
  shape: THREE.Shape,
  depth: number,
  options: {
    bevelThickness?: number;
    bevelSize?: number;
    bevelSegments?: number;
    curveSegments?: number;
  } = {}
): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: options.bevelThickness ?? 0.08,
    bevelSize: options.bevelSize ?? 0.04,
    bevelSegments: options.bevelSegments ?? 3,
    curveSegments: options.curveSegments ?? 10,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createContactShadow(width: number, length: number, shadowTex: THREE.Texture): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, length);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.022;
  return mesh;
}

interface WheelBuildResult {
  spinGroup: THREE.Group;
  caliperGroup: THREE.Group;
}

/**
 * Multi-layer forged alloy wheel with rounded tire shoulders, directional tread,
 * deep-dish barrel, split-Y spokes, center lock cap, spinning cross-drilled rotor,
 * and a stationary Brembo caliper returned separately so it doesn't spin.
 */
function buildRealisticWheel(opts: {
  radius: number;
  width: number;
  side: -1 | 1;
  tireTreadMat: THREE.Material;
  tireSideMat: THREE.Material;
  rimMat: THREE.Material;
  barrelDarkMat: THREE.Material;
  rotorMat: THREE.Material;
  caliperMat?: THREE.Material;
  accentCapMat?: THREE.Material;
  detailed: boolean;
}): WheelBuildResult {
  const {
    radius,
    width,
    side,
    tireTreadMat,
    tireSideMat,
    rimMat,
    barrelDarkMat,
    rotorMat,
    caliperMat,
    accentCapMat,
    detailed,
  } = opts;

  const spinGroup = new THREE.Group();
  const caliperGroup = new THREE.Group();

  const rimR = radius * 0.69;
  const shoulder = Math.min(width * 0.19, radius * 0.13);
  const treadW = width - shoulder * 1.4;

  // 1. Directional tread band (open-ended cylinder for crisp UVs)
  const treadGeo = new THREE.CylinderGeometry(radius, radius, treadW, detailed ? 28 : 20, 1, true);
  treadGeo.rotateZ(Math.PI / 2);
  const treadMesh = new THREE.Mesh(treadGeo, tireTreadMat);
  treadMesh.castShadow = true;
  treadMesh.receiveShadow = true;
  spinGroup.add(treadMesh);

  // 2. Rounded sidewall shoulders (two torus rings + inner annular walls)
  const torusR = radius - shoulder;
  const shoulderGeo = new THREE.TorusGeometry(torusR, shoulder, detailed ? 10 : 7, detailed ? 26 : 18);
  shoulderGeo.rotateY(Math.PI / 2);
  for (const s of [-1, 1]) {
    const sh = new THREE.Mesh(shoulderGeo, tireSideMat);
    sh.position.x = s * (treadW * 0.5 - shoulder * 0.12);
    spinGroup.add(sh);
  }

  // Flat inner sidewall core so no light leaks between tire and rim
  const sidewallGeo = new THREE.RingGeometry(rimR * 0.96, radius - shoulder * 0.35, detailed ? 26 : 18);
  sidewallGeo.rotateY(side > 0 ? Math.PI / 2 : -Math.PI / 2);
  const outerWall = new THREE.Mesh(sidewallGeo, tireSideMat);
  outerWall.position.x = side * (width * 0.44);
  spinGroup.add(outerWall);

  const innerWallGeo = new THREE.CircleGeometry(radius - shoulder * 0.35, detailed ? 20 : 14);
  innerWallGeo.rotateY(side > 0 ? -Math.PI / 2 : Math.PI / 2);
  const innerWall = new THREE.Mesh(innerWallGeo, tireSideMat);
  innerWall.position.x = -side * (width * 0.42);
  spinGroup.add(innerWall);

  // 3. Recessed dark inner rim barrel
  const barrelGeo = new THREE.CylinderGeometry(rimR * 0.96, rimR * 0.96, width * 0.84, detailed ? 24 : 16, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, barrelDarkMat);
  barrel.material = barrelDarkMat;
  spinGroup.add(barrel);

  // Outer machined alloy lip ring
  const lipGeo = new THREE.TorusGeometry(rimR * 0.97, radius * 0.036, 8, detailed ? 28 : 18);
  lipGeo.rotateY(Math.PI / 2);
  const lip = new THREE.Mesh(lipGeo, rimMat);
  lip.position.x = side * (width * 0.43);
  spinGroup.add(lip);

  // 4. Forged Alloy Spokes
  const outerX = side * (width * 0.36);
  if (detailed) {
    // 5 twin-Y split forged spokes (10 sleek angled arms)
    const spokeLen = rimR * 0.82;
    const armGeo = new THREE.BoxGeometry(0.032, spokeLen, 0.024);
    for (let i = 0; i < 5; i++) {
      const baseAngle = (i / 5) * Math.PI * 2;
      for (const splay of [-0.14, 0.14]) {
        const arm = new THREE.Mesh(armGeo, rimMat);
        const midAngle = baseAngle + splay * 0.55;
        const rMid = rimR * 0.54;
        arm.position.set(outerX - splay * 0.01 + side * 0.02, Math.cos(midAngle) * rMid, Math.sin(midAngle) * rMid);
        arm.rotation.x = baseAngle + splay * 1.15;
        spinGroup.add(arm);
      }
    }

    // Center hub + anodized center-lock nut + 5 lug studs
    const hubGeo = new THREE.CylinderGeometry(rimR * 0.25, rimR * 0.28, 0.06, 16);
    hubGeo.rotateZ(Math.PI / 2);
    const hub = new THREE.Mesh(hubGeo, rimMat);
    hub.position.x = side * (width * 0.34);
    spinGroup.add(hub);

    const lockGeo = new THREE.CylinderGeometry(rimR * 0.12, rimR * 0.14, 0.055, 8);
    lockGeo.rotateZ(Math.PI / 2);
    const lockNut = new THREE.Mesh(lockGeo, accentCapMat ?? rimMat);
    lockNut.position.x = side * (width * 0.39);
    spinGroup.add(lockNut);

    const lugGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.04, 6);
    lugGeo.rotateZ(Math.PI / 2);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.31;
      const lug = new THREE.Mesh(lugGeo, barrelDarkMat);
      lug.position.set(
        side * (width * 0.385),
        Math.cos(a) * rimR * 0.19,
        Math.sin(a) * rimR * 0.19
      );
      spinGroup.add(lug);
    }

    // 5. Cross-drilled spinning steel brake disc rotor tucked behind the spokes
    const rotorR = rimR * 0.78;
    const rotorGeo = new THREE.CircleGeometry(rotorR, 24);
    rotorGeo.rotateY(side > 0 ? Math.PI / 2 : -Math.PI / 2);
    const rotor = new THREE.Mesh(rotorGeo, rotorMat);
    rotor.position.x = side * (width * 0.19);
    spinGroup.add(rotor);

    // 6. Stationary Brembo 6-piston caliper (does NOT spin with wheel)
    if (caliperMat) {
      const calGeo = new THREE.BoxGeometry(0.11, rotorR * 0.56, rotorR * 0.34);
      const cal = new THREE.Mesh(calGeo, caliperMat);
      cal.position.set(side * (width * 0.22), rotorR * 0.16, rotorR * 0.68);
      cal.rotation.x = -0.22;
      caliperGroup.add(cal);
    }
  } else {
    // Crisp 5-spoke alloy wheel for traffic vehicles
    const spokeGeo = new THREE.BoxGeometry(0.036, rimR * 0.78, rimR * 0.14);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.position.set(outerX, Math.cos(a) * rimR * 0.44, Math.sin(a) * rimR * 0.44);
      spoke.rotation.x = a;
      spinGroup.add(spoke);
    }
    const hubGeo = new THREE.CylinderGeometry(rimR * 0.22, rimR * 0.25, 0.055, 10);
    hubGeo.rotateZ(Math.PI / 2);
    const hub = new THREE.Mesh(hubGeo, barrelDarkMat);
    hub.position.x = outerX;
    spinGroup.add(hub);

    const rotorGeo = new THREE.CircleGeometry(rimR * 0.68, 14);
    rotorGeo.rotateY(side > 0 ? Math.PI / 2 : -Math.PI / 2);
    const rotor = new THREE.Mesh(rotorGeo, rotorMat);
    rotor.position.x = side * (width * 0.18);
    spinGroup.add(rotor);
  }

  return { spinGroup, caliperGroup };
}

/** Build a sculpted side fender / quarter-panel shape with genuine rounded wheel-arch cutouts */
function createHaunchGeo(
  depth: number,
  frontAxleZ: number,
  rearAxleZ: number,
  frontArchR: number,
  rearArchR: number,
  archY: number,
  frontNose: number,
  rearTail: number,
  beltFrontY: number,
  beltMidY: number,
  beltRearY: number
): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  // Bottom edge running left-to-right (-X front -> +X rear) with circular cutouts over both wheels
  s.moveTo(frontNose, 0.19);
  s.lineTo(frontAxleZ - frontArchR, 0.17);
  s.absarc(frontAxleZ, archY, frontArchR, Math.PI, 0, true);
  s.lineTo(rearAxleZ - rearArchR, 0.17);
  s.absarc(rearAxleZ, archY, rearArchR, Math.PI, 0, true);
  s.lineTo(rearTail, 0.24);
  s.lineTo(rearTail + 0.05, 0.66);
  // Sculpted upper fender haunch curve (muscular rear shoulder, sleek waist, low front brow)
  s.quadraticCurveTo(rearAxleZ + 0.25, beltRearY + 0.07, rearAxleZ - 0.15, beltRearY + 0.04);
  s.quadraticCurveTo(0.2, beltMidY, frontAxleZ + 0.45, beltMidY - 0.04);
  s.quadraticCurveTo(frontAxleZ, beltFrontY + 0.06, frontNose + 0.34, beltFrontY - 0.06);
  s.quadraticCurveTo(frontNose - 0.03, 0.56, frontNose, 0.34);
  s.closePath();

  return extrudeSideProfile(s, depth, {
    bevelThickness: 0.075,
    bevelSize: 0.045,
    bevelSegments: 4,
    curveSegments: 12,
  });
}

export function createPlayerCar(
  initialHex: number,
  shadowTex: THREE.Texture,
  carbonMaps?: { normalMap: THREE.Texture; roughnessMap: THREE.Texture },
  carTextures?: CarTextures
): PlayerCarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // ---- High-Fidelity Automotive PBR Materials ----
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: initialHex,
    metalness: 0.78,
    roughness: 0.19,
    clearcoat: 1.0,
    clearcoatRoughness: 0.045,
    reflectivity: 1.0,
    envMapIntensity: 1.65,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x10141a,
    metalness: 0.22,
    roughness: 0.62,
  });

  const seamMat = new THREE.MeshBasicMaterial({
    color: 0x05070a,
    transparent: true,
    opacity: 0.75,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x171b22,
    metalness: 0.35,
    roughness: carbonMaps ? 1.0 : 0.42,
    normalMap: carbonMaps?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: carbonMaps?.roughnessMap ?? null,
    envMapIntensity: 1.1,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x091322,
    metalness: 0.18,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.025,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    envMapIntensity: 1.95,
  });

  const glossBlackMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a0d12,
    metalness: 0.4,
    roughness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.4,
  });

  const grilleMat = new THREE.MeshStandardMaterial({
    color: carTextures ? 0xffffff : 0x0d1015,
    map: carTextures?.grilleMesh ?? null,
    metalness: 0.4,
    roughness: 0.65,
  });

  const tireTreadMat = new THREE.MeshStandardMaterial({
    color: carTextures ? 0xffffff : 0x17191d,
    map: carTextures?.tireTread ?? null,
    metalness: 0.04,
    roughness: 0.92,
  });

  const tireSideMat = new THREE.MeshStandardMaterial({
    color: 0x16181c,
    metalness: 0.05,
    roughness: 0.86,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe3e9f2,
    metalness: 0.95,
    roughness: 0.14,
    envMapIntensity: 1.55,
  });

  const barrelDarkMat = new THREE.MeshStandardMaterial({
    color: 0x1a1e26,
    metalness: 0.75,
    roughness: 0.34,
  });

  const rotorMat = new THREE.MeshStandardMaterial({
    color: carTextures ? 0xffffff : 0x94a3b8,
    map: carTextures?.brakeRotor ?? null,
    metalness: 0.88,
    roughness: 0.28,
  });

  const caliperMat = new THREE.MeshPhysicalMaterial({
    color: 0xe11d48, // Racing Brembo red (pops beautifully behind forged rims)
    metalness: 0.35,
    roughness: 0.26,
    clearcoat: 0.8,
    clearcoatRoughness: 0.12,
  });

  const lockNutMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    metalness: 0.9,
    roughness: 0.2,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe8edf4,
    metalness: 0.97,
    roughness: 0.1,
    envMapIntensity: 1.5,
  });

  const titaniumBlueMat = new THREE.MeshStandardMaterial({
    color: 0x60a5fa,
    metalness: 0.92,
    roughness: 0.18,
    emissive: 0x1e3a8a,
    emissiveIntensity: 0.25,
  });

  const mirrorGlassMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 1.0,
    roughness: 0.04,
    envMapIntensity: 1.9,
  });

  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x181c24,
    metalness: 0.08,
    roughness: 0.85,
  });

  const alcantaraAccentMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    metalness: 0.05,
    roughness: 0.9,
  });

  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfefce8,
    emissive: 0xfff8dc,
    emissiveIntensity: 2.35,
    roughness: 0.08,
  });

  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.8,
    roughness: 0.08,
  });

  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.3,
    roughness: 0.2,
  });

  const brakeLightMaterial = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xff2222,
    emissiveIntensity: 1.45,
    roughness: 0.15,
  });

  const engineMetalMat = new THREE.MeshStandardMaterial({
    color: 0x9aa6b5,
    metalness: 0.85,
    roughness: 0.28,
  });

  // 1. Solid Matte Underbody Floorpan (blocks any light leaking underneath)
  const floorpan = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.09, 4.18), darkTrimMat);
  floorpan.position.set(0, 0.18, -0.02);
  bodyGroup.add(floorpan);

  // 2. Sculpted Central Monocoque Hood, Spine & Fastback Deck
  const centerShape = new THREE.Shape();
  centerShape.moveTo(-2.34, 0.2);
  centerShape.lineTo(-2.36, 0.36);
  centerShape.quadraticCurveTo(-2.16, 0.62, -1.62, 0.72); // Low sculpted wedge nose
  centerShape.lineTo(-0.98, 0.82); // Hood cowl
  centerShape.lineTo(-0.84, 0.82); // Open windshield recess floor (cockpit behind!)
  centerShape.lineTo(-0.82, 0.56);
  centerShape.lineTo(0.84, 0.56); // Recessed cockpit tub!
  centerShape.lineTo(0.92, 0.86); // Engine bay firewall
  centerShape.quadraticCurveTo(1.45, 0.9, 2.08, 0.84); // Fastback decklid
  centerShape.lineTo(2.28, 0.79); // Integrated ducktail kick
  centerShape.lineTo(2.26, 0.24);
  centerShape.lineTo(1.88, 0.19);
  centerShape.lineTo(-1.95, 0.19);
  centerShape.closePath();

  const centerTubGeo = extrudeSideProfile(centerShape, 1.38, {
    bevelThickness: 0.09,
    bevelSize: 0.04,
    bevelSegments: 3,
    curveSegments: 10,
  });
  const centerTub = new THREE.Mesh(centerTubGeo, paintMaterial);
  centerTub.castShadow = true;
  centerTub.receiveShadow = true;
  bodyGroup.add(centerTub);

  // 3. Sculpted Left & Right Haunches with TRUE Semicircular Wheel-Arch Cutouts!
  const haunchGeo = createHaunchGeo(
    0.34,
    -1.36, // front axle Z
    1.34,  // rear axle Z
    0.425, // front arch radius
    0.45,  // rear arch radius
    0.365, // arch center Y
    -2.28, // front bumper
    2.22,  // rear quarter
    0.72,  // front fender crest
    0.85,  // waist beltline
    0.92   // muscular rear haunch peak
  );

  for (const side of [-1, 1]) {
    const haunch = new THREE.Mesh(haunchGeo, paintMaterial);
    haunch.position.x = side * 0.84;
    haunch.castShadow = true;
    haunch.receiveShadow = true;
    bodyGroup.add(haunch);

    // Subtle body-widening rear hip swell over rear axle (gives exotic hourglass plan view)
    const hipSwellGeo = new THREE.BoxGeometry(0.11, 0.36, 1.38);
    const hipSwell = new THREE.Mesh(hipSwellGeo, paintMaterial);
    hipSwell.position.set(side * 1.01, 0.67, 1.18);
    hipSwell.rotation.y = side * 0.07;
    bodyGroup.add(hipSwell);

    // Dark recessed wheel-well liners behind all 4 arches
    const frontLinerGeo = new THREE.CylinderGeometry(0.415, 0.415, 0.38, 18, 1, false, 0, Math.PI);
    frontLinerGeo.rotateZ(Math.PI / 2);
    const frontLiner = new THREE.Mesh(frontLinerGeo, darkTrimMat);
    frontLiner.position.set(side * 0.84, 0.365, -1.36);
    frontLiner.rotation.x = Math.PI;
    bodyGroup.add(frontLiner);

    const rearLinerGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.42, 18, 1, false, 0, Math.PI);
    rearLinerGeo.rotateZ(Math.PI / 2);
    const rearLiner = new THREE.Mesh(rearLinerGeo, darkTrimMat);
    rearLiner.position.set(side * 0.86, 0.385, 1.34);
    rearLiner.rotation.x = Math.PI;
    bodyGroup.add(rearLiner);

    // Black arch lip shadow trim framing top of wheel opening
    const archTrimF = new THREE.TorusGeometry(0.425, 0.018, 6, 18, Math.PI);
    archTrimF.rotateY(Math.PI / 2);
    const archF = new THREE.Mesh(archTrimF, darkTrimMat);
    archF.position.set(side * 1.055, 0.365, -1.36);
    bodyGroup.add(archF);

    const archTrimR = new THREE.TorusGeometry(0.45, 0.02, 6, 18, Math.PI);
    archTrimR.rotateY(Math.PI / 2);
    const archR = new THREE.Mesh(archTrimR, darkTrimMat);
    archR.position.set(side * 1.07, 0.38, 1.34);
    bodyGroup.add(archR);

    // Recessed side aero intake scoop ahead of rear wheels (iconic mid-engine detail)
    const scoopFrame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.62), darkTrimMat);
    scoopFrame.position.set(side * 0.99, 0.56, 0.52);
    scoopFrame.rotation.y = side * -0.09;
    bodyGroup.add(scoopFrame);

    const scoopBlade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.06), carbonMat);
    scoopBlade.position.set(side * 1.03, 0.56, 0.34);
    scoopBlade.rotation.x = 0.28;
    bodyGroup.add(scoopBlade);

    // Crisp panel seams (door vertical cuts) + flush aero door handle
    const frontSeam = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.52, 0.016), seamMat);
    frontSeam.position.set(side * 1.058, 0.55, -0.78);
    bodyGroup.add(frontSeam);

    const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.036, 0.2), glossBlackMat);
    doorHandle.position.set(side * 1.052, 0.72, 0.16);
    bodyGroup.add(doorHandle);

    // Sculpted side skirt with front/rear aero winglets
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.065, 1.82), carbonMat);
    skirt.position.set(side * 0.99, 0.16, -0.01);
    skirt.castShadow = true;
    bodyGroup.add(skirt);

    const winglet = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.18, 0.24), carbonMat);
    winglet.position.set(side * 1.06, 0.24, 0.74);
    bodyGroup.add(winglet);

    // Front fender extractor gill louver
    const gill = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.18), darkTrimMat);
    gill.position.set(side * 1.01, 0.56, -0.87);
    gill.rotation.x = -0.25;
    bodyGroup.add(gill);
  }

  // Round fuel filler cap on right rear haunch
  const fuelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.018, 14), seamMat);
  fuelCap.rotation.z = Math.PI / 2;
  fuelCap.position.set(1.04, 0.8, 0.94);
  bodyGroup.add(fuelCap);

  // 4. Sculpted Front Aero Hood, Center Vent, Splitter & Honeycomb Grille
  const hoodCreaseMat = paintMaterial;
  const hoodBulge = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.055, 1.14), hoodCreaseMat);
  hoodBulge.position.set(0, 0.76, -1.48);
  hoodBulge.rotation.x = -0.145;
  bodyGroup.add(hoodBulge);

  // Recessed dark carbon hood heat-extractor duct with 3 louver slats
  const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.032, 0.44), darkTrimMat);
  hoodVent.position.set(0, 0.785, -1.45);
  hoodVent.rotation.x = -0.145;
  bodyGroup.add(hoodVent);

  for (const lz of [-1.58, -1.45, -1.32]) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.02, 0.05), carbonMat);
    slat.position.set(0, 0.798 + (lz + 1.45) * 0.145, lz);
    slat.rotation.x = -0.35;
    bodyGroup.add(slat);
  }

  // Subtle dual offset racing pinstripes (looks refined & motorsport authentic)
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    metalness: 0.3,
    roughness: 0.24,
  });
  for (const sx of [-0.095, 0.095]) {
    const hStripe = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.015, 0.5), stripeMat);
    hStripe.position.set(sx, 0.715, -2.02);
    hStripe.rotation.x = -0.21;
    bodyGroup.add(hStripe);

    const rStripe = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.015, 0.88), stripeMat);
    rStripe.position.set(sx, 1.245, -0.02);
    bodyGroup.add(rStripe);
  }

  // Front aggressive carbon splitter + side dive-plane canards
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.048, 0.48), carbonMat);
  splitter.position.set(0, 0.14, -2.26);
  splitter.castShadow = true;
  bodyGroup.add(splitter);

  for (const side of [-1, 1]) {
    const canard = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.032, 0.32), carbonMat);
    canard.position.set(side * 1.05, 0.26, -2.14);
    canard.rotation.z = side * 0.28;
    canard.rotation.y = side * -0.18;
    bodyGroup.add(canard);

    // Side brake cooling duct intakes
    const sideIntake = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.22, 0.1), grilleMat);
    sideIntake.position.set(side * 0.66, 0.32, -2.35);
    sideIntake.rotation.y = side * -0.16;
    bodyGroup.add(sideIntake);

    const intakeBar = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.028, 0.12), carbonMat);
    intakeBar.position.set(side * 0.66, 0.32, -2.36);
    intakeBar.rotation.y = side * -0.16;
    bodyGroup.add(intakeBar);
  }

  // Center front honeycomb radiator grille + sleek crest badge
  const centerGrille = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.22, 0.1), grilleMat);
  centerGrille.position.set(0, 0.31, -2.38);
  bodyGroup.add(centerGrille);

  const emblem = new THREE.Mesh(
    new THREE.CircleGeometry(0.055, 6),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.9, roughness: 0.2 })
  );
  emblem.rotation.x = -Math.PI / 2 + 0.25;
  emblem.position.set(0, 0.642, -2.24);
  bodyGroup.add(emblem);

  // Front license plate
  if (carTextures) {
    const fPlateMat = new THREE.MeshStandardMaterial({
      map: carTextures.playerPlate,
      metalness: 0.3,
      roughness: 0.35,
    });
    const fPlate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.12, 0.02), fPlateMat);
    fPlate.position.set(0, 0.26, -2.44);
    bodyGroup.add(fPlate);
  }

  // 5. Realistic Interior Cockpit (visible right through tinted physical glass!)
  const seatGeo = new THREE.BoxGeometry(0.42, 0.44, 0.44);
  const backrestGeo = new THREE.BoxGeometry(0.4, 0.56, 0.11);
  for (const sx of [-0.36, 0.36]) {
    const cushion = new THREE.Mesh(seatGeo, interiorMat);
    cushion.position.set(sx, 0.64, -0.02);
    bodyGroup.add(cushion);

    const backrest = new THREE.Mesh(backrestGeo, interiorMat);
    backrest.position.set(sx, 0.88, 0.24);
    backrest.rotation.x = 0.24;
    bodyGroup.add(backrest);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.12), alcantaraAccentMat);
    stripe.position.set(sx, 0.9, 0.235);
    stripe.rotation.x = 0.24;
    bodyGroup.add(stripe);
  }

  // Center console + dashboard cowl + digital instrument cluster + steering wheel
  const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 1.05), interiorMat);
  consoleBox.position.set(0, 0.67, -0.18);
  bodyGroup.add(consoleBox);

  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.26, 0.48), interiorMat);
  dash.position.set(0, 0.83, -0.68);
  bodyGroup.add(dash);

  const steeringWheel = new THREE.Mesh(
    new THREE.TorusGeometry(0.14, 0.02, 8, 18),
    alcantaraAccentMat
  );
  steeringWheel.position.set(0.36, 0.88, -0.44); // Right-hand drive (Indian highway feel!)
  steeringWheel.rotation.x = -0.35;
  bodyGroup.add(steeringWheel);

  const clusterScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.28, 0.09),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  clusterScreen.position.set(0.36, 0.92, -0.61);
  bodyGroup.add(clusterScreen);

  // Mid-engine V10 plenum cover visible under rear glass louvers
  const engineCover = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.12, 0.88), carbonMat);
  engineCover.position.set(0, 0.84, 1.15);
  bodyGroup.add(engineCover);
  for (const ix of [-0.24, 0.24]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.72), engineMetalMat);
    rail.position.set(ix, 0.91, 1.15);
    bodyGroup.add(rail);
  }
  const engineStrip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.76), alcantaraAccentMat);
  engineStrip.position.set(0, 0.91, 1.15);
  bodyGroup.add(engineStrip);

  // 6. Sleek Carbon Roof, A/B/C Pillars & Transparent Reflective Wraparound Glass
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.075, 0.94), paintMaterial);
  roof.position.set(0, 1.2, -0.02);
  roof.castShadow = true;
  bodyGroup.add(roof);

  // Shark-fin roof antenna
  const finShape = new THREE.Shape();
  finShape.moveTo(-0.1, 0);
  finShape.lineTo(0.09, 0);
  finShape.lineTo(0.08, 0.085);
  finShape.quadraticCurveTo(-0.02, 0.07, -0.1, 0);
  const sharkFin = new THREE.Mesh(
    extrudeSideProfile(finShape, 0.028, { bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 1 }),
    glossBlackMat
  );
  sharkFin.position.set(0, 1.24, 0.34);
  bodyGroup.add(sharkFin);

  // Front windshield (semi-transparent so interior seats & steering wheel show!)
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.84), glassMat);
  windshield.position.set(0, 1.01, -0.77);
  windshield.rotation.x = -Math.PI / 2 - 0.54;
  windshield.renderOrder = 2;
  bodyGroup.add(windshield);

  // Dual windshield wipers
  for (const wx of [-0.28, 0.24]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.016, 0.022), darkTrimMat);
    wiper.position.set(wx, 0.85, -1.03);
    wiper.rotation.y = 0.08;
    bodyGroup.add(wiper);
  }

  // Rear fastback louvered engine glass
  const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.96), glassMat);
  rearGlass.position.set(0, 1.04, 0.82);
  rearGlass.rotation.x = -Math.PI / 2 + 0.36;
  rearGlass.renderOrder = 2;
  bodyGroup.add(rearGlass);

  // Gloss black rear hatch louver slats over engine bay
  for (let i = 0; i < 4; i++) {
    const z = 0.62 + i * 0.18;
    const y = 1.13 - i * 0.064;
    const louver = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.02, 0.08), glossBlackMat);
    louver.position.set(0, y, z);
    louver.rotation.x = 0.2;
    bodyGroup.add(louver);
  }

  // Sculpted A-pillars, C-pillars & side windows
  for (const side of [-1, 1]) {
    // A-pillar framing windshield
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.065, 0.84), glossBlackMat);
    aPillar.position.set(side * 0.72, 1.01, -0.76);
    aPillar.rotation.x = -0.54;
    aPillar.rotation.y = side * -0.14;
    bodyGroup.add(aPillar);

    // Sweeping C-pillar buttresses (classic exotic supercar flying buttress!)
    const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.085, 0.96), paintMaterial);
    cPillar.position.set(side * 0.69, 1.04, 0.82);
    cPillar.rotation.x = 0.36;
    cPillar.rotation.y = side * 0.08;
    cPillar.castShadow = true;
    bodyGroup.add(cPillar);

    // Side window glass
    const sideWin = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.31), glassMat);
    sideWin.position.set(side * 0.74, 1.01, -0.02);
    sideWin.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    sideWin.rotation.order = 'YXZ';
    sideWin.rotation.x = -0.12;
    sideWin.renderOrder = 2;
    bodyGroup.add(sideWin);

    // Sculpted teardrop aero wing mirrors on angled stalks
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.036, 0.065), carbonMat);
    stalk.position.set(side * 0.9, 0.87, -0.68);
    stalk.rotation.z = side * 0.25;
    bodyGroup.add(stalk);

    const mirrorHousing = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.095, 0.14), paintMaterial);
    mirrorHousing.position.set(side * 1.02, 0.91, -0.69);
    mirrorHousing.rotation.y = side * -0.2;
    mirrorHousing.castShadow = true;
    bodyGroup.add(mirrorHousing);

    const mirrorFace = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.068), mirrorGlassMat);
    mirrorFace.position.set(side * 1.02, 0.91, -0.618);
    mirrorFace.rotation.y = side * -0.2;
    bodyGroup.add(mirrorFace);
  }

  // 7. Sculpted Airfoil Swan-Neck GT Rear Wing
  const airfoil = new THREE.Shape();
  airfoil.moveTo(-0.2, 0.015);
  airfoil.quadraticCurveTo(0, 0.055, 0.2, 0.042);
  airfoil.lineTo(0.2, 0.006);
  airfoil.quadraticCurveTo(0, -0.012, -0.2, -0.015);
  airfoil.closePath();

  const wingGeo = extrudeSideProfile(airfoil, 2.08, {
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 8,
  });
  const wingBlade = new THREE.Mesh(wingGeo, carbonMat);
  wingBlade.position.set(0, 1.24, 2.1);
  wingBlade.rotation.x = -0.1;
  wingBlade.castShadow = true;
  bodyGroup.add(wingBlade);

  const endPlateShape = new THREE.Shape();
  endPlateShape.moveTo(-0.28, -0.14);
  endPlateShape.lineTo(0.28, -0.1);
  endPlateShape.lineTo(0.32, 0.14);
  endPlateShape.lineTo(-0.22, 0.11);
  endPlateShape.closePath();
  const endPlateGeo = extrudeSideProfile(endPlateShape, 0.032, {
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 1,
  });

  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(endPlateGeo, paintMaterial);
    plate.position.set(side * 1.07, 1.25, 2.1);
    plate.castShadow = true;
    bodyGroup.add(plate);

    // Swan-neck CNC carbon pylon
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.42, 0.14), carbonMat);
    pylon.position.set(side * 0.48, 1.04, 1.98);
    pylon.rotation.x = 0.24;
    bodyGroup.add(pylon);
  }

  // 8. Multi-Layer Front Headlight Optics (Dark Housing + Dual LED Projectors + L-DRL Blades)
  for (const side of [-1, 1]) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.11, 0.18), glossBlackMat);
    housing.position.set(side * 0.69, 0.57, -2.23);
    housing.rotation.y = side * -0.22;
    housing.rotation.x = -0.24;
    bodyGroup.add(housing);

    // Twin projector rings
    for (const dx of [-0.1, 0.1]) {
      const proj = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), headlightMaterial);
      proj.position.set(side * 0.69 + dx, 0.575, -2.31);
      bodyGroup.add(proj);
    }

    // Crisp horizontal DRL LED blade
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.022, 0.04), drlMat);
    drl.position.set(side * 0.69, 0.53, -2.32);
    drl.rotation.y = side * -0.22;
    bodyGroup.add(drl);

    // Subtle amber corner marker
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.025, 0.06), amberMat);
    marker.position.set(side * 0.93, 0.54, -2.18);
    bodyGroup.add(marker);
  }

  // 9. Dramatic Rear Fascia — Smoked Bar, Quad LED Tail Signatures, Diffuser & F1 Rain Light
  const rearFascia = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.26, 0.12), glossBlackMat);
  rearFascia.position.set(0, 0.68, 2.26);
  bodyGroup.add(rearFascia);

  // Full-width glowing LED horizon strip
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.032, 0.05), brakeLightMaterial);
  tailBar.position.set(0, 0.69, 2.32);
  bodyGroup.add(tailBar);

  // Quad glowing tail light rings (iconic rear supercar signature!)
  const ringGeo = new THREE.TorusGeometry(0.072, 0.018, 8, 20);
  for (const tx of [-0.74, -0.52, 0.52, 0.74]) {
    const tRing = new THREE.Mesh(ringGeo, brakeLightMaterial);
    tRing.position.set(tx, 0.69, 2.325);
    bodyGroup.add(tRing);
  }

  // Rear heat-extraction vent grilles flanking the plate
  for (const side of [-1, 1]) {
    const rVent = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.06), grilleMat);
    rVent.position.set(side * 0.72, 0.44, 2.28);
    bodyGroup.add(rVent);
  }

  // Rear license plate with subtle frame
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.165, 0.03), darkTrimMat);
  plateFrame.position.set(0, 0.46, 2.3);
  bodyGroup.add(plateFrame);

  const rPlateMat = carTextures
    ? new THREE.MeshStandardMaterial({ map: carTextures.playerPlate, metalness: 0.3, roughness: 0.34 })
    : new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4 });
  const rPlate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.138, 0.034), rPlateMat);
  rPlate.position.set(0, 0.46, 2.305);
  bodyGroup.add(rPlate);

  // Aggressive carbon venturi diffuser + 6 vertical strakes + central F1 rain light
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.22, 0.44), carbonMat);
  diffuser.position.set(0, 0.22, 2.13);
  bodyGroup.add(diffuser);

  const finGeo = new THREE.BoxGeometry(0.028, 0.2, 0.28);
  for (const fx of [-0.72, -0.45, -0.18, 0.18, 0.45, 0.72]) {
    const fin = new THREE.Mesh(finGeo, carbonMat);
    fin.position.set(fx, 0.22, 2.24);
    bodyGroup.add(fin);
  }

  const rainLight = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.075, 0.04), brakeLightMaterial);
  rainLight.position.set(0, 0.22, 2.36);
  bodyGroup.add(rainLight);

  // 10. Quad Burnt-Titanium Hollow Exhausts & Twin Dual-Layer Nitro Flames
  const nitroFlames: THREE.Mesh[] = [];
  const pipeOuterGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.22, 16, 1, true);
  pipeOuterGeo.rotateX(Math.PI / 2);
  const pipeBoreGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.225, 14);
  pipeBoreGeo.rotateX(Math.PI / 2);
  const tipRingGeo = new THREE.TorusGeometry(0.064, 0.009, 6, 16);

  const flameOuterGeo = new THREE.ConeGeometry(0.11, 1.25, 10);
  flameOuterGeo.rotateX(Math.PI / 2);
  const flameInnerGeo = new THREE.ConeGeometry(0.055, 0.78, 8);
  flameInnerGeo.rotateX(Math.PI / 2);
  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const flameInnerMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  for (const ex of [-0.52, -0.35, 0.35, 0.52]) {
    const pipe = new THREE.Mesh(pipeOuterGeo, chromeMat);
    pipe.position.set(ex, 0.27, 2.27);
    bodyGroup.add(pipe);

    const bore = new THREE.Mesh(pipeBoreGeo, seamMat);
    bore.position.set(ex, 0.27, 2.265);
    bodyGroup.add(bore);

    const tip = new THREE.Mesh(tipRingGeo, titaniumBlueMat);
    tip.position.set(ex, 0.27, 2.38);
    bodyGroup.add(tip);
  }

  for (const fx of [-0.435, 0.435]) {
    const outer = new THREE.Mesh(flameOuterGeo, flameOuterMat);
    outer.position.set(fx, 0.27, 3.0);
    outer.visible = false;
    bodyGroup.add(outer);
    nitroFlames.push(outer);

    const inner = new THREE.Mesh(flameInnerGeo, flameInnerMat);
    inner.position.set(fx, 0.27, 2.75);
    inner.visible = false;
    bodyGroup.add(inner);
    nitroFlames.push(inner);
  }

  // 11. Four Staggered Forged Alloy Wheels + Stationary Brembo Calipers
  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];
  const positions: Array<[number, number, -1 | 1, boolean]> = [
    [-0.95, -1.36, -1, true],
    [0.95, -1.36, 1, true],
    [-0.98, 1.34, -1, false],
    [0.98, 1.34, 1, false],
  ];

  for (const [wx, wz, side, isFront] of positions) {
    const radius = isFront ? 0.36 : 0.385;
    const width = isFront ? 0.3 : 0.37;
    const { spinGroup, caliperGroup } = buildRealisticWheel({
      radius,
      width,
      side,
      tireTreadMat,
      tireSideMat,
      rimMat,
      barrelDarkMat,
      rotorMat,
      caliperMat,
      accentCapMat: lockNutMat,
      detailed: true,
    });
    wheels.push(spinGroup);

    if (isFront) {
      const pivot = new THREE.Group();
      pivot.position.set(wx, radius, wz);
      pivot.add(spinGroup);
      pivot.add(caliperGroup);
      root.add(pivot);
      frontWheelPivots.push(pivot);
    } else {
      spinGroup.position.set(wx, radius, wz);
      caliperGroup.position.set(wx, radius, wz);
      root.add(spinGroup);
      root.add(caliperGroup);
    }
  }

  // Grounded soft contact shadow
  const contactShadow = createContactShadow(2.85, 5.5, shadowTex);
  root.add(contactShadow);

  return {
    root,
    bodyGroup,
    wheels,
    frontWheelPivots,
    paintMaterial,
    brakeLightMaterial,
    headlightMaterial,
    nitroFlames,
    contactShadow,
  };
}

const TRAFFIC_PALETTES = [
  0xdbe4ee, // pearl silver
  0x1d4ed8, // deep metallic blue
  0x166534, // British racing green
  0xb45309, // burnt bronze
  0x334155, // gunmetal graphite
  0xf1f5f9, // glacier white
  0x0f766e, // alpine teal
  0x7f1d1d, // burgundy wine
];

export function createTrafficCar(
  kind: TrafficKind,
  shadowTex: THREE.Texture,
  colorIndex?: number,
  carTextures?: CarTextures
): TrafficCarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  const wheels: THREE.Object3D[] = [];

  const color =
    TRAFFIC_PALETTES[
      colorIndex !== undefined
        ? colorIndex % TRAFFIC_PALETTES.length
        : Math.floor(Math.random() * TRAFFIC_PALETTES.length)
    ];

  const paintMat = new THREE.MeshPhysicalMaterial({
    color,
    metalness: kind === 'truck' ? 0.3 : 0.62,
    roughness: kind === 'truck' ? 0.42 : 0.24,
    clearcoat: kind === 'truck' ? 0.35 : 0.9,
    clearcoatRoughness: kind === 'truck' ? 0.16 : 0.08,
    envMapIntensity: 1.35,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x161b22,
    roughness: 0.72,
    metalness: 0.2,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdce4ee,
    metalness: 0.94,
    roughness: 0.16,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1524,
    roughness: 0.06,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.6,
  });

  const grilleMat = new THREE.MeshStandardMaterial({
    color: carTextures ? 0xffffff : 0x0e1217,
    map: carTextures?.grilleMesh ?? null,
    roughness: 0.65,
    metalness: 0.35,
  });

  const tireTreadMat = new THREE.MeshStandardMaterial({
    color: carTextures ? 0xffffff : 0x17191d,
    map: carTextures?.tireTread ?? null,
    roughness: 0.9,
    metalness: 0.04,
  });

  const tireSideMat = new THREE.MeshStandardMaterial({
    color: 0x17191d,
    roughness: 0.86,
    metalness: 0.04,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xd5dee8,
    metalness: 0.88,
    roughness: 0.2,
  });

  const barrelDarkMat = new THREE.MeshStandardMaterial({
    color: 0x1a1f28,
    metalness: 0.65,
    roughness: 0.4,
  });

  const rotorMat = new THREE.MeshStandardMaterial({
    color: carTextures ? 0xffffff : 0x8a95a5,
    map: carTextures?.brakeRotor ?? null,
    metalness: 0.82,
    roughness: 0.34,
  });

  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xef4444,
    emissiveIntensity: 1.35,
    roughness: 0.2,
  });

  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfefce8,
    emissive: 0xfef08a,
    emissiveIntensity: 1.7,
    roughness: 0.12,
  });

  const plateMat = carTextures
    ? new THREE.MeshStandardMaterial({ map: carTextures.trafficPlate, metalness: 0.25, roughness: 0.38 })
    : new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45 });

  let halfWidth = 0.98;
  let halfLength = 2.25;
  let height = 1.45;

  if (kind === 'truck') {
    halfWidth = 1.24;
    halfLength = 4.25;
    height = 3.3;

    // Ribbed metallic cargo container
    const cargoMat = new THREE.MeshStandardMaterial({
      color: 0xe6ecf2,
      roughness: 0.52,
      metalness: 0.24,
    });
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.38, 2.38, 5.66), cargoMat);
    cargo.position.set(0, 2.02, 1.15);
    cargo.castShadow = true;
    cargo.receiveShadow = true;
    bodyGroup.add(cargo);

    // Side structural ribs & safety stripe
    const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(2.41, 0.24, 5.6), paintMat);
    sideStripe.position.set(0, 1.62, 1.15);
    bodyGroup.add(sideStripe);

    for (let z = -1.3; z <= 3.7; z += 1.0) {
      for (const side of [-1, 1]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.035, 2.28, 0.08), chromeMat);
        rib.position.set(side * 1.2, 2.02, z);
        bodyGroup.add(rib);
      }
    }

    // Rear door vertical locking rods + top clearance marker lights + safety bumper
    for (const rx of [-0.55, -0.18, 0.18, 0.55]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.2, 8), chromeMat);
      rod.position.set(rx, 2.02, 4.01);
      bodyGroup.add(rod);
    }

    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.26, 0.2), trimMat);
    rearBumper.position.set(0, 0.62, 4.02);
    bodyGroup.add(rearBumper);

    const hazardStrip = new THREE.Mesh(
      new THREE.BoxGeometry(2.14, 0.09, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45 })
    );
    hazardStrip.position.set(0, 0.62, 4.13);
    bodyGroup.add(hazardStrip);

    for (const sx of [-0.92, 0.92]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.08), tailMat);
      tl.position.set(sx, 0.86, 4.01);
      bodyGroup.add(tl);

      const mudflap = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.04), trimMat);
      mudflap.position.set(sx * 1.12, 0.32, 3.25);
      bodyGroup.add(mudflap);

      const marker = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.06), tailMat);
      marker.position.set(sx * 1.12, 3.12, 4.0);
      bodyGroup.add(marker);
    }

    // Chassis rails & side fuel tanks
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.34, 7.6), trimMat);
    frame.position.set(0, 0.66, 0.05);
    bodyGroup.add(frame);

    for (const side of [-1, 1]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.35, 12), chromeMat);
      tank.rotation.x = Math.PI / 2;
      tank.position.set(side * 0.98, 0.56, -0.78);
      bodyGroup.add(tank);

      // Chrome vertical exhaust stack
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 2.35, 10), chromeMat);
      stack.position.set(side * 1.12, 1.98, -1.78);
      bodyGroup.add(stack);
    }

    // Aerodynamic beveled cab + roof wind fairing + sun visor
    const cabShape = new THREE.Shape();
    cabShape.moveTo(-4.04, 0.56);
    cabShape.lineTo(-4.04, 1.48);
    cabShape.lineTo(-3.68, 2.28);
    cabShape.lineTo(-2.02, 2.32);
    cabShape.lineTo(-2.02, 0.56);
    cabShape.closePath();

    const cab = new THREE.Mesh(
      extrudeSideProfile(cabShape, 2.08, { bevelThickness: 0.08, bevelSize: 0.05, bevelSegments: 3 }),
      paintMat
    );
    cab.castShadow = true;
    cab.receiveShadow = true;
    bodyGroup.add(cab);

    // Roof aero fairing bridging cab to cargo box
    const fairingShape = new THREE.Shape();
    fairingShape.moveTo(-3.42, 2.3);
    fairingShape.quadraticCurveTo(-2.8, 2.95, -2.02, 3.12);
    fairingShape.lineTo(-2.02, 2.3);
    fairingShape.closePath();
    const fairing = new THREE.Mesh(
      extrudeSideProfile(fairingShape, 2.04, { bevelThickness: 0.05, bevelSize: 0.03, bevelSegments: 2 }),
      paintMat
    );
    bodyGroup.add(fairing);

    const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.94, 0.68), glassMat);
    windshield.position.set(0, 1.86, -3.9);
    windshield.rotation.order = 'YXZ';
    windshield.rotation.y = Math.PI;
    windshield.rotation.x = 0.36;
    bodyGroup.add(windshield);

    const frontGrille = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.62, 0.08), grilleMat);
    frontGrille.position.set(0, 1.02, -4.1);
    bodyGroup.add(frontGrille);

    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.34, 0.24), chromeMat);
    frontBumper.position.set(0, 0.58, -4.06);
    bodyGroup.add(frontBumper);

    for (const sx of [-0.94, 0.94]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), headMat);
      hl.position.set(sx, 0.88, -4.1);
      bodyGroup.add(hl);
    }

    // Rear license plate
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.15, 0.03), plateMat);
    plate.position.set(0, 0.62, 4.14);
    bodyGroup.add(plate);

    // 3 axles with realistic wheels
    for (const wz of [-2.95, 1.4, 2.65]) {
      for (const side of [-1, 1] as const) {
        const { spinGroup } = buildRealisticWheel({
          radius: 0.48,
          width: 0.34,
          side,
          tireTreadMat,
          tireSideMat,
          rimMat,
          barrelDarkMat,
          rotorMat,
          detailed: false,
        });
        spinGroup.position.set(side * 1.08, 0.48, wz);
        root.add(spinGroup);
        wheels.push(spinGroup);
      }
    }

    root.add(createContactShadow(3.1, 9.2, shadowTex));
  } else if (kind === 'suv') {
    halfWidth = 1.04;
    halfLength = 2.4;
    height = 1.88;

    const s = new THREE.Shape();
    s.moveTo(-2.34, 0.3);
    s.lineTo(-1.82, 0.26);
    s.absarc(-1.46, 0.42, 0.45, Math.PI, 0, true);
    s.lineTo(0.98, 0.26);
    s.absarc(1.42, 0.42, 0.45, Math.PI, 0, true);
    s.lineTo(2.3, 0.32);
    s.lineTo(2.34, 0.96);
    s.lineTo(2.14, 1.66); // Steep SUV hatch
    s.quadraticCurveTo(1.9, 1.8, 1.45, 1.82);
    s.lineTo(-0.4, 1.82);
    s.lineTo(-1.08, 1.18); // Windshield slope
    s.quadraticCurveTo(-1.75, 1.16, -2.26, 0.98);
    s.lineTo(-2.38, 0.62);
    s.closePath();

    const body = new THREE.Mesh(
      extrudeSideProfile(s, 1.84, { bevelThickness: 0.1, bevelSize: 0.05, bevelSegments: 3 }),
      paintMat
    );
    body.castShadow = true;
    body.receiveShadow = true;
    bodyGroup.add(body);

    // Lower matte black cladding bumpers & side sill
    const sill = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.18, 2.02), trimMat);
    sill.position.set(0, 0.36, -0.02);
    bodyGroup.add(sill);

    const rearClad = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.28, 0.22), trimMat);
    rearClad.position.set(0, 0.42, 2.28);
    bodyGroup.add(rearClad);

    // Wraparound greenhouse glass + pillars
    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.48, 2.74), glassMat);
    sideGlass.position.set(0, 1.45, 0.42);
    bodyGroup.add(sideGlass);

    const fWindshield = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 0.72), glassMat);
    fWindshield.position.set(0, 1.44, -0.76);
    fWindshield.rotation.x = -Math.PI / 2 - 0.68;
    bodyGroup.add(fWindshield);

    const rWindshield = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.56), glassMat);
    rWindshield.position.set(0, 1.42, 2.28);
    rWindshield.rotation.x = 0.24;
    bodyGroup.add(rWindshield);

    // Roof rails & wing mirrors
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.08, 2.42), chromeMat);
      rail.position.set(side * 0.76, 1.88, 0.54);
      bodyGroup.add(rail);

      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.15), paintMat);
      mirror.position.set(side * 1.07, 1.18, -0.75);
      bodyGroup.add(mirror);
    }

    // Rear spare wheel housing & front grille
    const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.22, 16), paintMat);
    spare.rotation.x = Math.PI / 2;
    spare.position.set(0, 1.02, 2.42);
    bodyGroup.add(spare);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.32, 0.08), grilleMat);
    grille.position.set(0, 0.72, -2.41);
    bodyGroup.add(grille);

    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.13, 0.03), plateMat);
    plate.position.set(0, 0.48, 2.4);
    bodyGroup.add(plate);

    for (const sx of [-0.74, 0.74]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.08), tailMat);
      tl.position.set(sx, 1.06, 2.34);
      bodyGroup.add(tl);

      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.08), headMat);
      hl.position.set(sx, 0.84, -2.38);
      bodyGroup.add(hl);
    }

    // Wheels
    for (const [wx, wz, side] of [
      [-0.95, -1.46, -1],
      [0.95, -1.46, 1],
      [-0.95, 1.42, -1],
      [0.95, 1.42, 1],
    ] as const) {
      const { spinGroup } = buildRealisticWheel({
        radius: 0.41,
        width: 0.29,
        side,
        tireTreadMat,
        tireSideMat,
        rimMat,
        barrelDarkMat,
        rotorMat,
        detailed: false,
      });
      spinGroup.position.set(wx, 0.41, wz);
      root.add(spinGroup);
      wheels.push(spinGroup);
    }

    root.add(createContactShadow(2.7, 5.5, shadowTex));
  } else {
    // Sleek beveled Sedan or Coupe with genuine wheel-arch cutouts
    const isCoupe = kind === 'coupe';
    halfWidth = isCoupe ? 0.99 : 0.96;
    halfLength = isCoupe ? 2.24 : 2.34;
    height = isCoupe ? 1.32 : 1.48;

    const wheelR = isCoupe ? 0.35 : 0.36;
    const archR = wheelR + 0.055;
    const s = new THREE.Shape();
    s.moveTo(-halfLength + 0.06, 0.22);
    s.lineTo(-1.36 - archR, 0.2);
    s.absarc(-1.36, wheelR, archR, Math.PI, 0, true);
    s.lineTo(1.32 - archR, 0.2);
    s.absarc(1.32, wheelR, archR, Math.PI, 0, true);
    s.lineTo(halfLength - 0.08, 0.24);
    s.lineTo(halfLength - 0.04, isCoupe ? 0.78 : 0.86);
    s.lineTo(halfLength - 0.48, isCoupe ? 0.92 : 0.96); // Decklid
    s.quadraticCurveTo(0.8, isCoupe ? 1.28 : 1.44, 0.2, isCoupe ? 1.31 : 1.46); // Roofline
    s.lineTo(-0.36, isCoupe ? 1.3 : 1.44);
    s.lineTo(-0.98, isCoupe ? 0.86 : 0.94); // Windshield base
    s.quadraticCurveTo(-1.66, isCoupe ? 0.82 : 0.88, -halfLength + 0.14, isCoupe ? 0.66 : 0.74);
    s.lineTo(-halfLength + 0.02, 0.42);
    s.closePath();

    const body = new THREE.Mesh(
      extrudeSideProfile(s, halfWidth * 1.82, {
        bevelThickness: 0.085,
        bevelSize: 0.045,
        bevelSegments: 3,
      }),
      paintMat
    );
    body.castShadow = true;
    body.receiveShadow = true;
    bodyGroup.add(body);

    // Side window band + front & rear glass
    const sideGlass = new THREE.Mesh(
      new THREE.BoxGeometry(halfWidth * 1.86, isCoupe ? 0.28 : 0.34, isCoupe ? 1.56 : 1.86),
      glassMat
    );
    sideGlass.position.set(0, isCoupe ? 1.07 : 1.19, isCoupe ? 0.1 : 0.04);
    bodyGroup.add(sideGlass);

    // Slim rear diffuser / bumper & chrome exhaust tips
    const bumperRear = new THREE.Mesh(new THREE.BoxGeometry(halfWidth * 1.9, 0.18, 0.16), trimMat);
    bumperRear.position.set(0, 0.32, halfLength - 0.08);
    bodyGroup.add(bumperRear);

    for (const ex of [-0.52, 0.52]) {
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 10), chromeMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(ex, 0.26, halfLength - 0.01);
      bodyGroup.add(tip);
    }

    // Coupe lip spoiler
    if (isCoupe) {
      const lip = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.06, 0.18), trimMat);
      lip.position.set(0, 0.94, halfLength - 0.22);
      bodyGroup.add(lip);
    }

    // Wing mirrors
    for (const side of [-1, 1]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.095, 0.13), paintMat);
      mirror.position.set(side * (halfWidth + 0.04), isCoupe ? 0.9 : 0.99, -0.78);
      bodyGroup.add(mirror);
    }

    // Honeycomb front grille
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.22, 0.08), grilleMat);
    grille.position.set(0, 0.44, -halfLength + 0.04);
    bodyGroup.add(grille);

    // Full-width LED taillight strip + corner lamps + headlights
    const tailStrip = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.055, 0.06), tailMat);
    tailStrip.position.set(0, isCoupe ? 0.72 : 0.78, halfLength - 0.03);
    bodyGroup.add(tailStrip);

    for (const sx of [-0.66, 0.66]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.07), tailMat);
      tl.position.set(sx, isCoupe ? 0.72 : 0.78, halfLength - 0.025);
      bodyGroup.add(tl);

      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.11, 0.07), headMat);
      hl.position.set(sx, isCoupe ? 0.58 : 0.66, -halfLength + 0.03);
      bodyGroup.add(hl);
    }

    // Rear license plate
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.125, 0.03), plateMat);
    plate.position.set(0, 0.5, halfLength - 0.01);
    bodyGroup.add(plate);

    // 4 realistic alloy wheels
    for (const [wx, wz, side] of [
      [-halfWidth + 0.05, -1.36, -1],
      [halfWidth - 0.05, -1.36, 1],
      [-halfWidth + 0.05, 1.32, -1],
      [halfWidth - 0.05, 1.32, 1],
    ] as const) {
      const { spinGroup } = buildRealisticWheel({
        radius: wheelR,
        width: 0.27,
        side,
        tireTreadMat,
        tireSideMat,
        rimMat,
        barrelDarkMat,
        rotorMat,
        detailed: false,
      });
      spinGroup.position.set(wx, wheelR, wz);
      root.add(spinGroup);
      wheels.push(spinGroup);
    }

    root.add(createContactShadow(2.55, 5.2, shadowTex));
  }

  return { root, bodyGroup, wheels, halfWidth, halfLength, height, kind };
}
