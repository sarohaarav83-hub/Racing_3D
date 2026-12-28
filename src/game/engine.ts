import * as THREE from 'three';
import { GameAudio } from './audio';
import {
  createPlayerCar,
  createTrafficCar,
  PlayerCarRig,
  TrafficCarRig,
  TrafficKind,
} from './carModels';
import { PostFXPipeline } from './postprocessing';
import {
  CarTextures,
  createCarbonFiberMaps,
  createCarTextures,
  createContactShadowTexture,
  createDesertGroundPBRSet,
  createGantryBannerTexture,
  createHDRISkyTexture,
  createJapanGroundTexture,
  createRoadPBRSet,
  createRoadSnowOverlayTexture,
  createRockPBRMaps,
  createRumblePBRSet,
  createSakuraPetalTexture,
  createSmokeTexture,
  createSnowflakeTexture,
  createSnowGroundTexture,
  GroundPBRSet,
  RoadPBRSet,
  RumblePBRSet,
  SKY_CONFIGS,
} from './textures';
import {
  buildExploreWorld,
  EXPLORE_BOUNDARY,
  EXPLORE_LANDMARKS,
  ExploreWorldHandle,
  getExploreHeight,
  RING_ROAD_RADIUS,
} from './exploreWorld';
import {
  CameraMode,
  CAR_COLORS,
  DEFAULT_GRAPHICS_SETTINGS,
  GameMode,
  GamePhase,
  GraphicsSettings,
  GUARDRAIL_HALF_X,
  HudSnapshot,
  InputState,
  LANE_CENTERS,
  ROAD_WIDTH,
  SkyPreset,
} from './types';

interface TrafficEntity {
  rig: TrafficCarRig;
  lane: number;
  baseSpeed: number;
  z: number;
  x: number;
  nearMissed: boolean;
  crashed: boolean;
  vx: number;
  vy: number;
  vz: number;
  rotVx: number;
  rotVy: number;
  rotVz: number;
}

interface DebrisParticle {
  mesh: THREE.Mesh;
  active: boolean;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  isSpark: boolean;
}

interface SmokeParticle {
  sprite: THREE.Sprite;
  active: boolean;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  baseScale: number;
  maxOpacity: number;
}

interface SpeedStreak {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  speedMul: number;
}

const BEST_SCORE_KEY = 'raftaar3d_best_score';
const MAX_LIVES = 3;

// Reusable zero-GC math helpers
const _camPos = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _desiredPos = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RacingEngine {
  private container: HTMLElement;
  private onHud: (snapshot: HudSnapshot) => void;
  private audio = new GameAudio();

  private renderer: THREE.WebGLRenderer | null = null;
  private postFX: PostFXPipeline | null = null;
  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private skyTex: THREE.DataTexture | null = null;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private fog!: THREE.FogExp2;
  private isSoftwareGl = false;

  // PBR texture sets & tunable materials
  private roadPBR!: RoadPBRSet;
  private groundPBR!: GroundPBRSet;
  private rumblePBR!: RumblePBRSet;
  private carbonMaps!: { normalMap: THREE.DataTexture; roughnessMap: THREE.DataTexture };
  private rockMaps!: { normalMap: THREE.DataTexture; roughnessMap: THREE.DataTexture };
  private roadMat!: THREE.MeshStandardMaterial;
  private groundMat!: THREE.MeshStandardMaterial;
  private rumbleMat!: THREE.MeshStandardMaterial;
  private rockMat!: THREE.MeshStandardMaterial;
  private leafMat!: THREE.MeshStandardMaterial;
  private snowCapMat!: THREE.MeshStandardMaterial;
  private roadSnowMesh!: THREE.Mesh;
  private snowBanksGroup!: THREE.Group;
  private shadowTex!: THREE.CanvasTexture;
  private smokeTex!: THREE.CanvasTexture;
  private snowTex!: THREE.CanvasTexture;
  private sakuraPetalTex!: THREE.CanvasTexture;
  private snowGroundTex!: THREE.CanvasTexture;
  private japanGroundTex!: THREE.CanvasTexture;
  private roadSnowTex!: THREE.CanvasTexture;
  private carTextures!: CarTextures;

  // Graphics settings
  private graphics: GraphicsSettings = { ...DEFAULT_GRAPHICS_SETTINGS };
  private currentSkyPreset: SkyPreset = DEFAULT_GRAPHICS_SETTINGS.skyPreset;
  private sunShiftPhase = DEFAULT_GRAPHICS_SETTINGS.sunAngle;
  private elapsedClock = 0;

  // Player
  private player!: PlayerCarRig;
  private playerX = LANE_CENTERS[1];
  private playerVx = 0;
  private playerY = 0;
  private playerVy = 0;
  private speed = 22;
  private nitro = 100;
  private steerAngle = 0;
  private bodyRoll = 0;
  private bodyPitch = 0;
  private crashSpin = 0;
  private crashSpinVel = 0;
  private crashTilt = 0;
  private selectedColorHex = CAR_COLORS[0].hex;

  // World scenery groups
  private raceWorldGroup = new THREE.Group();
  private exploreWorld!: ExploreWorldHandle;
  private exploreAiCars: Array<{ rig: TrafficCarRig; angle: number; speed: number; radius: number }> = [];
  private polePairs: THREE.Group[] = [];
  private gantries: THREE.Group[] = [];
  private toriiGates: THREE.Group[] = [];
  private sceneryChunks: THREE.Group[] = [];
  private japanChunks: THREE.Group[] = [];
  private alpineHorizonGroup!: THREE.Group;
  private japanHorizonGroup!: THREE.Group;
  private chunkLength = 90;

  // Game Mode & Open-World Explore State
  private gameMode: GameMode = 'explore';
  private playerZ = 88;
  private playerHeading = 0; // 0 = North (-Z)
  private exploreSpeed = 0; // signed m/s (negative = reverse)
  private exploreOrbitYaw = 0;
  private exploreOrbitPitch = 0;
  private draggingCamera = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private exploreImpactCooldown = 0;

  // Traffic
  private traffic: TrafficEntity[] = [];
  private spawnTimer = 0;

  // Particle systems
  private debrisPool: DebrisParticle[] = [];
  private smokePool: SmokeParticle[] = [];
  private windMotes!: THREE.Points;
  private motePositions!: Float32Array;
  private snowPoints!: THREE.Points;
  private snowPositions!: Float32Array;
  private snowDrifts!: Float32Array;
  private speedStreaksGroup!: THREE.Group;
  private speedStreaks: SpeedStreak[] = [];
  private tireDustTimer = 0;
  private nitroSparkTimer = 0;

  // Game state
  private phase: GamePhase = 'title';
  private paused = false;
  private cameraMode: CameraMode = 'chase';
  private distance = 0;
  private score = 0;
  private bestScore = 0;
  private lives = MAX_LIVES;
  private crashCount = 0;
  private nearMissCount = 0;
  private invulnTimer = 0;

  // Slow-motion crash state
  private timeScale = 1.0;
  private hitstopTimer = 0;
  private slowMoTimer = 0;
  private slowMoDuration = 0;
  private crashFlash = 0;
  private shakeAmp = 0;
  private crashCamAngle = 0;
  private crashLabel: string | null = null;
  private pendingGameOver = false;
  private crashSide = 1;

  // Bonus feedback
  private lastBonusText: string | null = null;
  private lastBonusId = 0;
  private bonusTimer = 0;

  // Input
  private input: InputState = {
    left: false,
    right: false,
    gas: false,
    brake: false,
    nitro: false,
  };
  private keyInput: InputState = {
    left: false,
    right: false,
    gas: false,
    brake: false,
    nitro: false,
  };
  private touchInput: InputState = {
    left: false,
    right: false,
    gas: false,
    brake: false,
    nitro: false,
  };

  // Loop
  private frameId = 0;
  private lastTime = 0;
  private hudAccum = 0;
  private titleTime = 0;
  private disposed = false;
  private webglUnavailable = false;
  private contextLost = false;
  private reducedMotion = false;

  constructor(container: HTMLElement, onHud: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHud = onHud;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    try {
      const saved = localStorage.getItem(BEST_SCORE_KEY);
      if (saved) this.bestScore = Number(saved) || 0;
    } catch {
      this.bestScore = 0;
    }

    this.initScene();
    this.bindEvents();
    this.emitHud();

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private initScene() {
    this.isSoftwareGl = detectSoftwareGl();
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    try {
      const renderer = new THREE.WebGLRenderer({
        antialias: !this.isSoftwareGl,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = SKY_CONFIGS[this.graphics.skyPreset].exposure;
      renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.shadowMap.enabled = !this.isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setSize(width, height);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      this.container.innerHTML = '';
      this.container.appendChild(renderer.domElement);
      this.renderer = renderer;

      renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
      renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);
    } catch {
      this.webglUnavailable = true;
      return;
    }

    const renderer = this.renderer!;
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(
      SKY_CONFIGS[this.graphics.skyPreset].fogHex,
      SKY_CONFIGS[this.graphics.skyPreset].fogDensity
    );
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.15, 650);
    _camPos.set(0, 4.6, 9.5);
    _camTarget.set(0, 1.3, -12);
    this.camera.position.copy(_camPos);
    this.camera.lookAt(_camTarget);

    // Warm/Cool 3-point outdoor lighting rig with high-res shifting shadows
    this.hemiLight = new THREE.HemisphereLight(0x86b0e8, 0x8f5932, 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffd7a3, 2.5);
    this.sunLight.position.set(28, 30, -26);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 115;
    const d = 26;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.sunLight.shadow.radius = 2.6;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x7cb8ff, 0.7);
    this.rimLight.position.set(-22, 16, 26);
    this.scene.add(this.rimLight);

    // Procedural PBR texture sets (noise, normal, roughness, AO)
    this.roadPBR = createRoadPBRSet(maxAniso);
    this.groundPBR = createDesertGroundPBRSet(maxAniso);
    this.rumblePBR = createRumblePBRSet(maxAniso);
    this.carbonMaps = createCarbonFiberMaps(maxAniso);
    this.rockMaps = createRockPBRMaps(maxAniso);
    this.shadowTex = createContactShadowTexture();
    this.smokeTex = createSmokeTexture();
    this.snowTex = createSnowflakeTexture();
    this.sakuraPetalTex = createSakuraPetalTexture();
    this.snowGroundTex = createSnowGroundTexture(maxAniso);
    this.japanGroundTex = createJapanGroundTexture(maxAniso);
    this.roadSnowTex = createRoadSnowOverlayTexture(maxAniso);
    this.carTextures = createCarTextures(maxAniso);

    // Procedural HDRI Sky + PMREM Environment map
    this.applyHDRISky(this.graphics.skyPreset, this.graphics.sunAngle);

    // Build PBR highway (Race) + Open-World Valley (Explore)
    this.scene.add(this.raceWorldGroup);
    this.buildWorld(maxAniso);

    this.exploreWorld = buildExploreWorld({
      roadMap: this.roadPBR.map,
      japanGroundMap: this.japanGroundTex,
      snowGroundMap: this.snowGroundTex,
      rockNormalMap: this.rockMaps.normalMap,
      rockRoughnessMap: this.rockMaps.roughnessMap,
    });
    this.scene.add(this.exploreWorld.root);
    this.seedExploreAiCars();
    this.applyModeVisibility();

    // Pointer drag orbit support on WebGL canvas in Explore mode
    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', this.handleCanvasPointerDown);
    window.addEventListener('pointermove', this.handleCanvasPointerMove);
    window.addEventListener('pointerup', this.handleCanvasPointerUp);
    window.addEventListener('pointercancel', this.handleCanvasPointerUp);

    // Hero player car with woven carbon fiber + realistic tire/rotor/grille/plate textures
    this.player = createPlayerCar(
      this.selectedColorHex,
      this.shadowTex,
      this.carbonMaps,
      this.carTextures
    );
    this.player.root.position.set(this.playerX, 0, this.playerZ);
    this.scene.add(this.player.root);

    // Particle systems (crash debris/smoke + golden wind motes + speed streaks)
    this.initParticlePools();
    this.initAtmosphericParticles();

    // Seed initial traffic
    this.seedInitialTraffic();
    this.applyModeVisibility();

    // Apply normal & AO intensities
    this.applyMaterialTuning();

    // Post-processing pipeline (GPU only; software WebGL renders directly for speed)
    if (!this.isSoftwareGl) {
      this.postFX = new PostFXPipeline(renderer, this.scene, this.camera, width, height);
      this.postFX.applyGrade(this.graphics.colorGrade);
      renderer.compile(this.scene, this.camera);
    }
  }

  private applyHDRISky(preset: SkyPreset, sunAngle: number) {
    if (!this.pmremGenerator || !this.renderer) return;
    const cfg = SKY_CONFIGS[preset];

    const newSky = createHDRISkyTexture(preset, sunAngle);
    const newEnv = this.pmremGenerator.fromEquirectangular(newSky);

    this.scene.background = newSky;
    this.scene.environment = newEnv.texture;
    this.fog.color.setHex(cfg.fogHex);
    this.fog.density = cfg.fogDensity;

    this.hemiLight.color.setHex(cfg.hemiSky);
    this.hemiLight.groundColor.setHex(cfg.hemiGround);
    this.hemiLight.intensity = cfg.hemiIntensity;

    this.sunLight.color.setHex(cfg.sunLightHex);
    this.sunLight.intensity = cfg.sunIntensity;

    this.rimLight.color.setHex(cfg.rimHex);
    this.rimLight.intensity = cfg.rimIntensity;

    this.renderer.toneMappingExposure = cfg.exposure;

    // Dispose old sky & PMREM resources safely
    if (this.skyTex) this.skyTex.dispose();
    if (this.envRT) this.envRT.dispose();
    this.skyTex = newSky;
    this.envRT = newEnv;
    this.currentSkyPreset = preset;
  }

  private applyMaterialTuning() {
    const n = this.graphics.normalDetail;
    const ao = this.graphics.aoIntensity;
    if (this.roadMat) {
      this.roadMat.normalScale.set(1.25 * n, 1.25 * n);
      this.roadMat.aoMapIntensity = ao;
    }
    if (this.groundMat) {
      this.groundMat.normalScale.set(1.35 * n, 1.35 * n);
      this.groundMat.aoMapIntensity = ao * 0.9;
    }
    if (this.rumbleMat) {
      this.rumbleMat.normalScale.set(1.2 * n, 1.2 * n);
      this.rumbleMat.aoMapIntensity = ao;
    }
    if (this.rockMat) {
      this.rockMat.normalScale.set(1.15 * n, 1.15 * n);
    }
    this.applySnowAtmosphere();
  }

  private applySnowAtmosphere() {
    const snowy = this.graphics.snow;
    const isJapan = this.graphics.mapPreset === 'japan';

    if (this.groundMat) {
      this.groundMat.map = snowy
        ? this.snowGroundTex
        : isJapan
          ? this.japanGroundTex
          : this.groundPBR.map;
      this.groundMat.color.setHex(snowy ? 0xf6faff : 0xffffff);
      this.groundMat.roughness = snowy ? 0.78 : isJapan ? 0.92 : 1.0;
      this.groundMat.needsUpdate = true;
    }
    if (this.roadMat) {
      this.roadMat.color.setHex(snowy ? 0xdbe4ef : isJapan ? 0xe5e8ee : 0xffffff);
    }
    if (this.roadSnowMesh) {
      this.roadSnowMesh.visible = snowy;
    }
    if (this.snowBanksGroup) {
      this.snowBanksGroup.visible = snowy;
    }
    if (this.rockMat) {
      this.rockMat.color.setHex(snowy ? 0xe6edf6 : 0xffffff);
    }
    if (this.leafMat) {
      this.leafMat.color.setHex(snowy ? 0xe8f3ff : 0xffffff);
    }
    if (this.snowCapMat) {
      this.snowCapMat.visible = snowy || isJapan;
    }
    // Toggle Alpine vs Japan map scenery groups
    for (const chunk of this.sceneryChunks) {
      chunk.visible = !isJapan;
    }
    for (const chunk of this.japanChunks) {
      chunk.visible = isJapan;
    }
    for (const g of this.gantries) {
      g.visible = !isJapan;
    }
    for (const t of this.toriiGates) {
      t.visible = isJapan;
    }
    if (this.alpineHorizonGroup) {
      this.alpineHorizonGroup.visible = !isJapan;
    }
    if (this.japanHorizonGroup) {
      this.japanHorizonGroup.visible = isJapan;
    }
    // Swap ambient particle sprite: crisp white snow vs drifting pink sakura petals in Japan
    if (this.snowPoints) {
      const mat = this.snowPoints.material as THREE.PointsMaterial;
      if (snowy) {
        mat.map = this.snowTex;
        mat.color.setHex(0xffffff);
        mat.size = 0.48;
        mat.opacity = 0.88;
        mat.needsUpdate = true;
        this.snowPoints.visible = true;
      } else if (isJapan && this.graphics.particles) {
        mat.map = this.sakuraPetalTex;
        mat.color.setHex(0xffd6e6);
        mat.size = 0.56;
        mat.opacity = 0.94;
        mat.needsUpdate = true;
        this.snowPoints.visible = true;
      } else {
        this.snowPoints.visible = false;
      }
    }
    if (this.windMotes) {
      this.windMotes.visible = this.graphics.particles && !snowy && !isJapan;
    }
    if (this.exploreWorld) {
      this.exploreWorld.applyTheme(this.graphics.mapPreset, snowy);
    }
  }

  private buildWorld(maxAniso: number) {
    // Wide canyon ground with PBR normal, roughness & AO maps
    const groundGeo = new THREE.PlaneGeometry(520, 620);
    groundGeo.rotateX(-Math.PI / 2);
    this.groundMat = new THREE.MeshStandardMaterial({
      map: this.groundPBR.map,
      normalMap: this.groundPBR.normalMap,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughnessMap: this.groundPBR.roughnessMap,
      aoMap: this.groundPBR.aoMap,
      aoMapIntensity: 0.85,
      roughness: 1.0, // roughnessMap supplies exact per-pixel roughness
      metalness: 0.02,
    });
    const ground = new THREE.Mesh(groundGeo, this.groundMat);
    ground.position.set(0, -0.05, -210);
    ground.receiveShadow = true;
    this.raceWorldGroup.add(ground);

    // Asphalt highway with PBR normal, roughness & AO maps
    const roadGeo = new THREE.PlaneGeometry(ROAD_WIDTH, 520);
    roadGeo.rotateX(-Math.PI / 2);
    this.roadMat = new THREE.MeshStandardMaterial({
      map: this.roadPBR.map,
      normalMap: this.roadPBR.normalMap,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: this.roadPBR.roughnessMap,
      aoMap: this.roadPBR.aoMap,
      aoMapIntensity: 0.9,
      roughness: 1.0, // glossy tire tracks reflect HDRI sky!
      metalness: 0.08,
      envMapIntensity: 1.15,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const road = new THREE.Mesh(roadGeo, this.roadMat);
    road.position.set(0, 0, -190);
    road.receiveShadow = true;
    this.raceWorldGroup.add(road);

    // Snow & frost overlay right on the highway asphalt surface!
    const roadSnowGeo = new THREE.PlaneGeometry(ROAD_WIDTH, 520);
    roadSnowGeo.rotateX(-Math.PI / 2);
    const roadSnowMat = new THREE.MeshStandardMaterial({
      map: this.roadSnowTex,
      transparent: true,
      depthWrite: false,
      roughness: 0.72,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.roadSnowMesh = new THREE.Mesh(roadSnowGeo, roadSnowMat);
    this.roadSnowMesh.position.set(0, 0.014, -190);
    this.roadSnowMesh.receiveShadow = true;
    this.roadSnowMesh.visible = this.graphics.snow;
    this.raceWorldGroup.add(this.roadSnowMesh);

    // Piled-up snowbanks hugging both outer shoulders of the road
    this.snowBanksGroup = new THREE.Group();
    const bankGeo = new THREE.CylinderGeometry(1.15, 2.3, 520, 6);
    bankGeo.rotateX(Math.PI / 2);
    const bankMat = new THREE.MeshStandardMaterial({
      color: 0xf4f9ff,
      roughness: 0.82,
      metalness: 0.02,
    });
    for (const side of [-1, 1]) {
      const bank = new THREE.Mesh(bankGeo, bankMat);
      bank.position.set(side * (GUARDRAIL_HALF_X + 2.35), 0.12, -190);
      bank.scale.set(1.5, 0.45, 1);
      bank.receiveShadow = true;
      this.snowBanksGroup.add(bank);
    }
    this.snowBanksGroup.visible = this.graphics.snow;
    this.raceWorldGroup.add(this.snowBanksGroup);

    // Red-white rumble curbs with normal & AO maps
    const rumbleGeo = new THREE.PlaneGeometry(0.68, 520);
    rumbleGeo.rotateX(-Math.PI / 2);
    this.rumbleMat = new THREE.MeshStandardMaterial({
      map: this.rumblePBR.map,
      normalMap: this.rumblePBR.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      aoMap: this.rumblePBR.aoMap,
      aoMapIntensity: 0.9,
      roughness: 0.7,
      metalness: 0.05,
    });
    for (const side of [-1, 1]) {
      const curb = new THREE.Mesh(rumbleGeo, this.rumbleMat);
      curb.position.set(side * (ROAD_WIDTH / 2 + 0.34), 0.015, -190);
      curb.receiveShadow = true;
      this.raceWorldGroup.add(curb);
    }

    // Continuous metallic highway guardrails
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xd0d7e2,
      metalness: 0.85,
      roughness: 0.28,
      envMapIntensity: 1.25,
    });
    const railPostMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.55,
      roughness: 0.52,
    });

    for (const side of [-1, 1]) {
      const railBeam = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 520), railMat);
      railBeam.position.set(side * (GUARDRAIL_HALF_X + 0.42), 0.66, -190);
      railBeam.receiveShadow = true;
      this.raceWorldGroup.add(railBeam);
    }

    // Guardrail posts & tall arched highway light poles (no shadow casting for silky 60 FPS!)
    const postGeo = new THREE.BoxGeometry(0.18, 0.85, 0.18);
    const poleGeo = new THREE.CylinderGeometry(0.1, 0.15, 7.6, 7);
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xffc970,
      emissiveIntensity: 1.75,
      roughness: 0.2,
    });
    const armGeo = new THREE.BoxGeometry(2.1, 0.12, 0.16);
    const lampGeo = new THREE.BoxGeometry(0.55, 0.1, 0.28);

    const spacing = 22;
    const count = 20;
    for (let i = 0; i < count; i++) {
      const pair = new THREE.Group();
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, railPostMat);
        post.position.set(side * (GUARDRAIL_HALF_X + 0.52), 0.42, 0);
        pair.add(post);

        const pole = new THREE.Mesh(poleGeo, railPostMat);
        pole.position.set(side * (GUARDRAIL_HALF_X + 1.1), 3.8, 0);
        pair.add(pole);

        const arm = new THREE.Mesh(armGeo, railPostMat);
        arm.position.set(side * (GUARDRAIL_HALF_X + 0.1), 7.55, 0);
        pair.add(arm);

        const lamp = new THREE.Mesh(lampGeo, lampMat);
        lamp.position.set(side * (GUARDRAIL_HALF_X - 0.72), 7.45, 0);
        pair.add(lamp);
      }
      pair.position.z = 36 - i * spacing;
      this.raceWorldGroup.add(pair);
      this.polePairs.push(pair);
    }

    // Overhead racing arch gantries casting dramatic sweeping shadows
    const gantryLabels = ['रफ़्तार 3D', 'स्पीड ज़ोन', 'टर्बो गेट'];
    const trussMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.78,
      roughness: 0.34,
    });
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const pillarGeo = new THREE.BoxGeometry(0.55, 8.6, 0.55);
      for (const side of [-1, 1]) {
        const p = new THREE.Mesh(pillarGeo, trussMat);
        p.position.set(side * (GUARDRAIL_HALF_X + 1.25), 4.3, 0);
        p.castShadow = true;
        g.add(p);
      }
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(GUARDRAIL_HALF_X * 2 + 3.1, 0.45, 0.6),
        trussMat
      );
      beam.position.set(0, 8.4, 0);
      beam.castShadow = true;
      g.add(beam);

      const bannerTex = createGantryBannerTexture(gantryLabels[i % gantryLabels.length], maxAniso);
      const bannerMat = new THREE.MeshStandardMaterial({
        map: bannerTex,
        roughness: 0.45,
        metalness: 0.1,
      });
      const banner = new THREE.Mesh(new THREE.BoxGeometry(11.6, 1.9, 0.25), bannerMat);
      banner.position.set(0, 7.6, 0.32);
      banner.castShadow = true;
      g.add(banner);

      g.position.z = -90 - i * 165;
      this.raceWorldGroup.add(g);
      this.gantries.push(g);
    }

    // Towering Alpine Snow-Capped Mountains + Pine Trees (instanced for zero lag!)
    this.rockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalMap: this.rockMaps.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: this.rockMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      flatShading: true,
    });
    this.snowCapMat = new THREE.MeshStandardMaterial({
      color: 0xf4f9ff,
      roughness: 0.74,
      metalness: 0.04,
      flatShading: true,
    });
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x6b4423,
      roughness: 0.92,
      metalness: 0.02,
    });
    this.leafMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.8,
      metalness: 0.02,
      flatShading: true,
    });
    const leafMat = this.leafMat;

    // Jagged alpine mountain base cone + matching snow-cap summit cone
    const mountainBaseGeo = new THREE.ConeGeometry(16, 36, 7);
    const snowCapGeo = new THREE.ConeGeometry(7.9, 17.6, 7);
    const boulderGeo = new THREE.DodecahedronGeometry(1.4, 0);
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 4.4, 6);
    const foliageGeo = new THREE.ConeGeometry(1.9, 3.8, 6);

    const chunkCount = 5;
    for (let c = 0; c < chunkCount; c++) {
      const chunk = new THREE.Group();

      // Side snow-capped mountain peaks flanking the highway
      const mtnCount = 6;
      const mountains = new THREE.InstancedMesh(mountainBaseGeo, this.rockMat, mtnCount);
      const snowCaps = new THREE.InstancedMesh(snowCapGeo, this.snowCapMat, mtnCount);
      for (let i = 0; i < mtnCount; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const dist = 36 + Math.random() * 58;
        const sx = 0.95 + Math.random() * 1.45;
        const sy = 0.85 + Math.random() * 1.85;
        const sz = 0.95 + Math.random() * 1.45;
        const z = (Math.random() - 0.5) * this.chunkLength;
        const rotY = Math.random() * Math.PI;

        _dummy.position.set(side * dist, 17.5 * sy, z);
        _dummy.rotation.set(0, rotY, 0);
        _dummy.scale.set(sx, sy, sz);
        _dummy.updateMatrix();
        mountains.setMatrixAt(i, _dummy.matrix);
        _color.setHex(i % 3 === 0 ? 0x64748b : i % 3 === 1 ? 0x475569 : 0x7c8aa0);
        mountains.setColorAt(i, _color);

        // Crisp snow cap sitting flush on the upper half of each mountain peak!
        _dummy.position.set(side * dist, 27.1 * sy, z);
        _dummy.scale.set(sx * 1.02, sy * 1.02, sz * 1.02);
        _dummy.updateMatrix();
        snowCaps.setMatrixAt(i, _dummy.matrix);
      }
      mountains.computeBoundingSphere();
      snowCaps.computeBoundingSphere();
      chunk.add(mountains);
      chunk.add(snowCaps);

      // Roadside snow-dusted boulders
      const boulderCount = 8;
      const boulders = new THREE.InstancedMesh(boulderGeo, this.rockMat, boulderCount);
      for (let i = 0; i < boulderCount; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const x = side * (13.4 + Math.random() * 14);
        const s = 0.6 + Math.random() * 1.1;
        _dummy.position.set(x, s * 0.55, (Math.random() - 0.5) * this.chunkLength);
        _dummy.rotation.set(Math.random() * 2, Math.random() * 3, Math.random() * 2);
        _dummy.scale.set(s * 1.25, s * 0.85, s);
        _dummy.updateMatrix();
        boulders.setMatrixAt(i, _dummy.matrix);
        _color.setHex(i % 2 === 0 ? 0x94a3b8 : 0x64748b);
        boulders.setColorAt(i, _color);
      }
      boulders.computeBoundingSphere();
      chunk.add(boulders);

      // Frosted Alpine Pine Trees
      const treeCount = 8;
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
      const leaves = new THREE.InstancedMesh(foliageGeo, leafMat, treeCount);
      for (let i = 0; i < treeCount; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const x = side * (12.8 + Math.random() * 15);
        const z = (Math.random() - 0.5) * this.chunkLength;
        const s = 0.85 + Math.random() * 0.45;
        _dummy.position.set(x, 2.1 * s, z);
        _dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
        _dummy.scale.set(s, s, s);
        _dummy.updateMatrix();
        trunks.setMatrixAt(i, _dummy.matrix);

        _dummy.position.set(x, 4.9 * s, z);
        _dummy.scale.set(s * 1.05, s * 1.15, s * 1.05);
        _dummy.updateMatrix();
        leaves.setMatrixAt(i, _dummy.matrix);
        _color.setHex(i % 3 === 0 ? 0x2e5b44 : i % 3 === 1 ? 0x3b6e52 : 0x234737);
        leaves.setColorAt(i, _color);
      }
      trunks.computeBoundingSphere();
      leaves.computeBoundingSphere();
      chunk.add(trunks);
      chunk.add(leaves);

      chunk.position.z = 40 - c * this.chunkLength;
      this.raceWorldGroup.add(chunk);
      this.sceneryChunks.push(chunk);
    }

    // Majestic Distant Horizon Alpine Mountain Range directly ahead & around the valley!
    const horizonCount = 14;
    const hBase = new THREE.InstancedMesh(mountainBaseGeo, this.rockMat, horizonCount);
    const hCaps = new THREE.InstancedMesh(snowCapGeo, this.snowCapMat, horizonCount);
    for (let i = 0; i < horizonCount; i++) {
      const spread = (i / (horizonCount - 1) - 0.5) * 340;
      const distZ = -265 - Math.abs(spread) * 0.16 - (i % 2) * 32;
      const sx = 2.6 + (i % 3) * 0.9;
      const sy = 2.4 + ((i * 7) % 5) * 0.55;
      const rotY = i * 1.1;

      _dummy.position.set(spread, 17.5 * sy - 4, distZ);
      _dummy.rotation.set(0, rotY, 0);
      _dummy.scale.set(sx, sy, sx * 0.95);
      _dummy.updateMatrix();
      hBase.setMatrixAt(i, _dummy.matrix);
      _color.setHex(i % 2 === 0 ? 0x52657c : 0x64748b);
      hBase.setColorAt(i, _color);

      _dummy.position.set(spread, 27.1 * sy - 4, distZ);
      _dummy.scale.set(sx * 1.02, sy * 1.02, sx * 0.97);
      _dummy.updateMatrix();
      hCaps.setMatrixAt(i, _dummy.matrix);
    }
    hBase.computeBoundingSphere();
    hCaps.computeBoundingSphere();
    this.alpineHorizonGroup = new THREE.Group();
    this.alpineHorizonGroup.add(hBase);
    this.alpineHorizonGroup.add(hCaps);
    this.raceWorldGroup.add(this.alpineHorizonGroup);

    // Build iconic JAPAN MAP (Mt. Fuji, Torii gates, Sakura cherry blossom trees, stone lanterns & pagodas)
    this.buildJapanScenery(trunkMat);
  }

  private buildJapanScenery(trunkMat: THREE.Material) {
    // 1. Vermilion Red Shinto Torii Gates spanning the expressway
    const toriiRedMat = new THREE.MeshStandardMaterial({
      color: 0xd9261c,
      roughness: 0.42,
      metalness: 0.12,
    });
    const toriiDarkMat = new THREE.MeshStandardMaterial({
      color: 0x161920,
      roughness: 0.55,
      metalness: 0.25,
    });
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x6b7280,
      roughness: 0.88,
      metalness: 0.05,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      metalness: 0.85,
      roughness: 0.24,
    });
    const lanternGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfff7ed,
      emissive: 0xff6b35,
      emissiveIntensity: 2.1,
      roughness: 0.3,
    });
    const pagodaRoofMat = new THREE.MeshStandardMaterial({
      color: 0x1f2937,
      roughness: 0.65,
      metalness: 0.15,
    });
    const pagodaWallMat = new THREE.MeshStandardMaterial({
      color: 0xc22a21,
      roughness: 0.58,
      metalness: 0.06,
    });
    const sakuraMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.02,
      flatShading: true,
    });
    const sakuraDarkMat = new THREE.MeshStandardMaterial({
      color: 0x4b2e26,
      roughness: 0.92,
      metalness: 0.02,
    });

    const spanW = GUARDRAIL_HALF_X * 2 + 2.5;
    for (let i = 0; i < 3; i++) {
      const gate = new THREE.Group();
      for (const side of [-1, 1]) {
        // Dark granite base plinth
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.35, 1.35), stoneMat);
        plinth.position.set(side * (GUARDRAIL_HALF_X + 1.25), 0.68, 0);
        gate.add(plinth);

        // Tall vermilion pillar
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 9.8, 12), toriiRedMat);
        pillar.position.set(side * (GUARDRAIL_HALF_X + 1.25), 5.5, 0);
        pillar.castShadow = true;
        gate.add(pillar);
      }

      // Lower nuki crossbar
      const nuki = new THREE.Mesh(new THREE.BoxGeometry(spanW + 3.4, 0.58, 0.52), toriiRedMat);
      nuki.position.set(0, 8.2, 0);
      nuki.castShadow = true;
      gate.add(nuki);

      // Upper kasagi lintel + upturned wing tips
      const kasagi = new THREE.Mesh(new THREE.BoxGeometry(spanW + 5.6, 0.72, 0.96), toriiRedMat);
      kasagi.position.set(0, 10.35, 0);
      kasagi.castShadow = true;
      gate.add(kasagi);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(spanW + 6.4, 0.34, 1.25), toriiDarkMat);
      cap.position.set(0, 10.82, 0);
      gate.add(cap);

      for (const side of [-1, 1]) {
        const tip = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.44, 1.22), toriiDarkMat);
        tip.position.set(side * (spanW * 0.5 + 3.4), 11.08, 0);
        tip.rotation.z = side * 0.24;
        gate.add(tip);
      }

      // Centergakuzuka plaque frame with gold border
      const tablet = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.85, 0.32), toriiDarkMat);
      tablet.position.set(0, 9.25, 0.16);
      gate.add(tablet);
      const tabletTrim = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.48, 0.36), goldMat);
      tabletTrim.position.set(0, 9.25, 0.16);
      gate.add(tabletTrim);

      gate.position.z = -90 - i * 165;
      this.raceWorldGroup.add(gate);
      this.toriiGates.push(gate);
    }

    // 2. Iconic Scrolling Japan Scenery Chunks: Sakura Trees, Stone Lanterns & Tiered Pagodas
    const blossomGeo = new THREE.DodecahedronGeometry(2.15, 0);
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 3.8, 6);
    const hillGeo = new THREE.ConeGeometry(18, 22, 8);
    const lanternBaseGeo = new THREE.BoxGeometry(0.55, 1.65, 0.55);
    const lanternHeadGeo = new THREE.BoxGeometry(0.68, 0.58, 0.68);
    const lanternRoofGeo = new THREE.ConeGeometry(0.85, 0.48, 4);

    const chunkCount = 5;
    for (let c = 0; c < chunkCount; c++) {
      const chunk = new THREE.Group();

      // Soft rounded lush Hakone cedar hills lining both flanks
      const hillCount = 5;
      const hills = new THREE.InstancedMesh(hillGeo, this.leafMat, hillCount);
      for (let i = 0; i < hillCount; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const dist = 42 + Math.random() * 50;
        const sx = 1.2 + Math.random() * 1.4;
        const sy = 0.9 + Math.random() * 1.3;
        _dummy.position.set(side * dist, 9.5 * sy, (Math.random() - 0.5) * this.chunkLength);
        _dummy.rotation.set(0, Math.random() * Math.PI, 0);
        _dummy.scale.set(sx, sy, sx * 1.15);
        _dummy.updateMatrix();
        hills.setMatrixAt(i, _dummy.matrix);
        _color.setHex(i % 2 === 0 ? 0x264b3c : 0x315c45);
        hills.setColorAt(i, _color);
      }
      hills.computeBoundingSphere();
      chunk.add(hills);

      // Dense blossoming Sakura cherry trees flanking the expressway
      const sakuraCount = 12;
      const trunks = new THREE.InstancedMesh(trunkGeo, sakuraDarkMat, sakuraCount);
      const canopies = new THREE.InstancedMesh(blossomGeo, sakuraMat, sakuraCount * 2);
      for (let i = 0; i < sakuraCount; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const x = side * (12.2 + Math.random() * 16);
        const z = (i / sakuraCount - 0.5) * this.chunkLength + (Math.random() - 0.5) * 6;
        const s = 0.85 + Math.random() * 0.55;

        _dummy.position.set(x, 1.85 * s, z);
        _dummy.rotation.set((Math.random() - 0.5) * 0.14, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.18);
        _dummy.scale.set(s, s, s);
        _dummy.updateMatrix();
        trunks.setMatrixAt(i, _dummy.matrix);

        // Two overlapping soft-pink blossom puffs per tree for natural full canopy silhouette
        for (let b = 0; b < 2; b++) {
          const ci = i * 2 + b;
          _dummy.position.set(
            x + (b === 0 ? 0 : side * 1.1 * s),
            (b === 0 ? 4.35 : 3.9) * s,
            z + (b === 0 ? 0 : (Math.random() - 0.5) * 1.2)
          );
          _dummy.rotation.set(Math.random(), Math.random() * Math.PI, Math.random());
          const bs = b === 0 ? s * 1.15 : s * 0.85;
          _dummy.scale.set(bs * 1.28, bs * 0.72, bs * 1.18);
          _dummy.updateMatrix();
          canopies.setMatrixAt(ci, _dummy.matrix);
          _color.setHex(
            ci % 3 === 0 ? 0xffb7d0 : ci % 3 === 1 ? 0xffd1e3 : 0xf472b6
          );
          canopies.setColorAt(ci, _color);
        }
      }
      trunks.computeBoundingSphere();
      canopies.computeBoundingSphere();
      chunk.add(trunks);
      chunk.add(canopies);

      // Warm glowing roadside Japanese stone lanterns (Tōrō)
      const lanternCount = 6;
      const lBases = new THREE.InstancedMesh(lanternBaseGeo, stoneMat, lanternCount);
      const lHeads = new THREE.InstancedMesh(lanternHeadGeo, lanternGlowMat, lanternCount);
      const lRoofs = new THREE.InstancedMesh(lanternRoofGeo, stoneMat, lanternCount);
      for (let i = 0; i < lanternCount; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const x = side * (GUARDRAIL_HALF_X + 2.35);
        const z = (i / lanternCount - 0.5) * this.chunkLength;
        _dummy.position.set(x, 0.82, z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        lBases.setMatrixAt(i, _dummy.matrix);

        _dummy.position.set(x, 1.9, z);
        _dummy.updateMatrix();
        lHeads.setMatrixAt(i, _dummy.matrix);

        _dummy.position.set(x, 2.38, z);
        _dummy.rotation.set(0, Math.PI / 4, 0);
        _dummy.updateMatrix();
        lRoofs.setMatrixAt(i, _dummy.matrix);
      }
      lBases.computeBoundingSphere();
      lHeads.computeBoundingSphere();
      lRoofs.computeBoundingSphere();
      chunk.add(lBases);
      chunk.add(lHeads);
      chunk.add(lRoofs);

      // Traditional 3-Tiered Wooden Pagoda silhouette alternating sides every chunk!
      const pSide = c % 2 === 0 ? 1 : -1;
      const pagoda = new THREE.Group();
      pagoda.position.set(pSide * (28 + (c % 2) * 5), 0, -14);
      for (let t = 0; t < 4; t++) {
        const w = 5.4 - t * 0.9;
        const y = 1.6 + t * 2.9;
        const core = new THREE.Mesh(new THREE.BoxGeometry(w, 2.1, w), pagodaWallMat);
        core.position.y = y;
        pagoda.add(core);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.98, 1.45, 4), pagodaRoofMat);
        roof.position.y = y + 1.48;
        roof.rotation.y = Math.PI / 4;
        pagoda.add(roof);
      }
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.22, 3.6, 8), goldMat);
      spire.position.y = 13.6;
      pagoda.add(spire);
      chunk.add(pagoda);

      // Keep a couple dark cedar trunks grounded inside chunks so unused trunkMat warning stays clean
      const bamboo = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 6.2, 6), trunkMat);
      bamboo.position.set(-pSide * 19, 3.1, 18);
      chunk.add(bamboo);

      chunk.position.z = 40 - c * this.chunkLength;
      this.raceWorldGroup.add(chunk);
      this.japanChunks.push(chunk);
    }

    // 3. Majestic Distant Horizon MOUNT FUJI (graceful volcanic LatheGeometry + crisp snow crown!)
    this.japanHorizonGroup = new THREE.Group();
    const fujiPoints: THREE.Vector2[] = [
      new THREE.Vector2(148, -6),
      new THREE.Vector2(118, 8),
      new THREE.Vector2(88, 28),
      new THREE.Vector2(62, 52),
      new THREE.Vector2(42, 78),
      new THREE.Vector2(26, 102),
      new THREE.Vector2(14, 114),
      new THREE.Vector2(0, 112),
    ];
    const fujiBaseGeo = new THREE.LatheGeometry(fujiPoints, 32);
    const fujiBaseMat = new THREE.MeshStandardMaterial({
      color: 0x3b4d71,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    });
    const fujiMesh = new THREE.Mesh(fujiBaseGeo, fujiBaseMat);
    fujiMesh.position.set(0, -4, -315);
    this.japanHorizonGroup.add(fujiMesh);

    const fujiCapPoints: THREE.Vector2[] = [
      new THREE.Vector2(54, 62),
      new THREE.Vector2(43, 79),
      new THREE.Vector2(27, 103),
      new THREE.Vector2(14.5, 115),
      new THREE.Vector2(0, 113.5),
    ];
    const fujiCapGeo = new THREE.LatheGeometry(fujiCapPoints, 28);
    // Subtle scalloped volcanic glacier edge on the snow crown
    const fPos = fujiCapGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < fPos.count; i++) {
      const y = fPos.getY(i);
      if (y < 68) {
        const x = fPos.getX(i);
        const z = fPos.getZ(i);
        const angle = Math.atan2(z, x);
        const dip = Math.sin(angle * 7) * 5.2 + Math.cos(angle * 4) * 3.1;
        fPos.setY(i, y + dip);
      }
    }
    fujiCapGeo.computeVertexNormals();
    const fujiCapMat = new THREE.MeshStandardMaterial({
      color: 0xf8fbff,
      roughness: 0.72,
      metalness: 0.04,
      flatShading: true,
    });
    const fujiCap = new THREE.Mesh(fujiCapGeo, fujiCapMat);
    fujiCap.position.set(0, -3.5, -315);
    this.japanHorizonGroup.add(fujiCap);

    // Misty flanking Hakone foothills framing Mount Fuji
    const flankGeo = new THREE.ConeGeometry(78, 56, 10);
    const flankMat = new THREE.MeshStandardMaterial({
      color: 0x2c4257,
      roughness: 0.94,
      metalness: 0.02,
      flatShading: true,
    });
    for (const [fx, fy, fz, sx, sy] of [
      [-155, 14, -278, 1.35, 0.9],
      [155, 16, -282, 1.4, 0.95],
      [-235, 12, -255, 1.2, 0.75],
      [235, 12, -258, 1.2, 0.78],
    ]) {
      const hill = new THREE.Mesh(flankGeo, flankMat);
      hill.position.set(fx, fy, fz);
      hill.scale.set(sx, sy, 1);
      this.japanHorizonGroup.add(hill);
    }

    this.raceWorldGroup.add(this.japanHorizonGroup);
  }

  private seedExploreAiCars() {
    if (!this.exploreWorld) return;
    const kinds: TrafficKind[] = ['sedan', 'coupe', 'suv', 'sedan'];
    for (let i = 0; i < kinds.length; i++) {
      const rig = createTrafficCar(kinds[i], this.shadowTex, i + 1, this.carTextures);
      const radius = i % 2 === 0 ? RING_ROAD_RADIUS - 3.4 : RING_ROAD_RADIUS + 3.4;
      const angle = (i / kinds.length) * Math.PI * 2 + 0.35;
      const speed = (i % 2 === 0 ? 1 : -1) * (13 + (i % 3) * 2.5);
      this.exploreWorld.root.add(rig.root);
      this.exploreAiCars.push({ rig, angle, speed, radius });
    }
  }

  private applyModeVisibility() {
    const isExplore = this.gameMode === 'explore';
    if (this.raceWorldGroup) {
      this.raceWorldGroup.visible = !isExplore;
    }
    if (this.exploreWorld) {
      this.exploreWorld.root.visible = isExplore;
    }
    for (const t of this.traffic) {
      t.rig.root.visible = !isExplore;
    }
  }

  private handleCanvasPointerDown = (e: PointerEvent) => {
    if (this.gameMode !== 'explore') return;
    this.draggingCamera = true;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
  };

  private handleCanvasPointerMove = (e: PointerEvent) => {
    if (!this.draggingCamera || this.gameMode !== 'explore') return;
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    this.exploreOrbitYaw -= dx * 0.0065;
    this.exploreOrbitPitch = THREE.MathUtils.clamp(this.exploreOrbitPitch + dy * 0.0045, -0.18, 0.45);
  };

  private handleCanvasPointerUp = () => {
    this.draggingCamera = false;
  };

  private initParticlePools() {
    const shardGeo = new THREE.BoxGeometry(0.32, 0.14, 0.46);
    const sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.56);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffc057 });
    const darkShardMat = new THREE.MeshStandardMaterial({
      color: 0x22262e,
      metalness: 0.72,
      roughness: 0.32,
    });
    const redShardMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      metalness: 0.65,
      roughness: 0.24,
    });

    for (let i = 0; i < 28; i++) {
      const mat = i % 2 === 0 ? redShardMat.clone() : darkShardMat.clone();
      const mesh = new THREE.Mesh(shardGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.debrisPool.push({
        mesh,
        active: false,
        life: 0,
        maxLife: 1.8,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        isSpark: false,
      });
    }

    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(sparkGeo, sparkMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.debrisPool.push({
        mesh,
        active: false,
        life: 0,
        maxLife: 1.0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        isSpark: true,
      });
    }

    // Expanded pool for both crash billowing smoke & live tire drift dust!
    for (let i = 0; i < 40; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        color: 0xf1ece4,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.smokePool.push({
        sprite,
        active: false,
        life: 0,
        maxLife: 2.2,
        vx: 0,
        vy: 0,
        vz: 0,
        baseScale: 1.5,
        maxOpacity: 0.65,
      });
    }
  }

  private initAtmosphericParticles() {
    // 1. Drifting golden canyon dust motes (THREE.Points)
    const count = 220;
    this.motePositions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.motePositions[i * 3] = (Math.random() - 0.5) * 44;
      this.motePositions[i * 3 + 1] = 0.4 + Math.random() * 11;
      this.motePositions[i * 3 + 2] = -Math.random() * 140 + 18;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(this.motePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xffe4b8,
      size: 0.24,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.windMotes = new THREE.Points(moteGeo, moteMat);
    this.windMotes.frustumCulled = false;
    this.scene.add(this.windMotes);

    // 2. High-speed wind streak lines shooting past camera sides
    this.speedStreaksGroup = new THREE.Group();
    const streakGeo = new THREE.BoxGeometry(0.05, 0.05, 5.2);
    const streakMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    for (let i = 0; i < 36; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (6.2 + Math.random() * 13);
      const y = 0.8 + Math.random() * 6.5;
      const z = -Math.random() * 110 + 14;
      const mesh = new THREE.Mesh(streakGeo, streakMat);
      mesh.position.set(x, y, z);
      this.speedStreaksGroup.add(mesh);
      this.speedStreaks.push({
        mesh,
        x,
        y,
        z,
        speedMul: 0.8 + Math.random() * 0.7,
      });
    }
    this.scene.add(this.speedStreaksGroup);

    // 3. Live 3D Falling Snowflakes (optimized count to eliminate lag, slow-motion safe!)
    const snowCount = 420;
    this.snowPositions = new Float32Array(snowCount * 3);
    this.snowDrifts = new Float32Array(snowCount * 2); // [driftPhase, fallSpeed]
    for (let i = 0; i < snowCount; i++) {
      this.snowPositions[i * 3] = (Math.random() - 0.5) * 58;
      this.snowPositions[i * 3 + 1] = Math.random() * 22;
      this.snowPositions[i * 3 + 2] = -Math.random() * 130 + 16;
      this.snowDrifts[i * 2] = Math.random() * Math.PI * 2;
      this.snowDrifts[i * 2 + 1] = 2.8 + Math.random() * 3.6;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    const snowMat = new THREE.PointsMaterial({
      map: this.snowTex,
      color: 0xffffff,
      size: 0.48,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.visible = this.graphics.snow;
    this.scene.add(this.snowPoints);
  }

  private spawnTireDust(x: number, z: number, colorHex: number, scale: number, opacity: number) {
    if (!this.graphics.particles) return;
    for (const s of this.smokePool) {
      if (s.active) continue;
      s.active = true;
      s.life = 0;
      s.maxLife = 0.55 + Math.random() * 0.35;
      s.baseScale = scale;
      s.maxOpacity = opacity;
      s.sprite.visible = true;
      s.sprite.position.set(x + (Math.random() - 0.5) * 0.25, 0.25, z);
      s.vx = (Math.random() - 0.5) * 1.4;
      s.vy = 0.9 + Math.random() * 1.1;
      s.vz = 6.5 + this.speed * 0.14;
      const mat = s.sprite.material as THREE.SpriteMaterial;
      mat.color.setHex(colorHex);
      mat.opacity = opacity;
      s.sprite.scale.setScalar(scale * 0.55);
      return;
    }
  }

  private spawnNitroEmber(x: number, z: number) {
    if (!this.graphics.particles) return;
    for (const p of this.debrisPool) {
      if (!p.isSpark || p.active) continue;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.24 + Math.random() * 0.18;
      p.mesh.visible = true;
      p.mesh.position.set(x + (Math.random() - 0.5) * 0.15, 0.24 + (Math.random() - 0.5) * 0.12, z);
      p.vx = (Math.random() - 0.5) * 2.2;
      p.vy = (Math.random() - 0.2) * 1.8;
      p.vz = 14 + Math.random() * 10;
      p.rx = 0;
      p.ry = 0;
      p.rz = 0;
      p.mesh.scale.set(0.65, 0.65, 1.3);
      return;
    }
  }

  private spawnCrashBurst(x: number, y: number, z: number, playerHex: number) {
    let shardsSpawned = 0;
    let sparksSpawned = 0;
    for (const p of this.debrisPool) {
      if (p.isSpark && sparksSpawned < 36) {
        p.active = true;
        p.life = 0;
        p.maxLife = 0.78 + Math.random() * 0.58;
        p.mesh.visible = true;
        p.mesh.scale.set(1, 1, 1);
        p.mesh.position.set(
          x + (Math.random() - 0.5) * 1.1,
          y + 0.5 + Math.random() * 0.6,
          z + (Math.random() - 0.5) * 1.4
        );
        const angle = Math.random() * Math.PI * 2;
        const spd = 8.5 + Math.random() * 14.5;
        p.vx = Math.cos(angle) * spd;
        p.vy = 4.2 + Math.random() * 9.5;
        p.vz = Math.sin(angle) * spd - 4;
        p.rx = (Math.random() - 0.5) * 18;
        p.ry = (Math.random() - 0.5) * 18;
        p.rz = (Math.random() - 0.5) * 18;
        sparksSpawned++;
      } else if (!p.isSpark && shardsSpawned < 22) {
        p.active = true;
        p.life = 0;
        p.maxLife = 1.65 + Math.random() * 0.9;
        p.mesh.visible = true;
        const m = p.mesh.material as THREE.MeshStandardMaterial;
        if (shardsSpawned % 3 === 0) m.color.setHex(playerHex);
        else if (shardsSpawned % 3 === 1) m.color.setHex(0xe2e8f0);
        else m.color.setHex(0x1f2937);
        p.mesh.position.set(
          x + (Math.random() - 0.5) * 1.6,
          y + 0.7 + Math.random() * 0.8,
          z + (Math.random() - 0.5) * 1.8
        );
        const angle = Math.random() * Math.PI * 2;
        const spd = 4.5 + Math.random() * 10;
        p.vx = Math.cos(angle) * spd;
        p.vy = 5.5 + Math.random() * 8.5;
        p.vz = Math.sin(angle) * spd - 3;
        p.rx = (Math.random() - 0.5) * 12;
        p.ry = (Math.random() - 0.5) * 14;
        p.rz = (Math.random() - 0.5) * 12;
        p.mesh.scale.set(0.6 + Math.random() * 1.2, 0.5 + Math.random(), 0.6 + Math.random() * 1.4);
        shardsSpawned++;
      }
    }

    let smokeSpawned = 0;
    for (const s of this.smokePool) {
      if (smokeSpawned >= 16) break;
      s.active = true;
      s.life = 0;
      s.maxLife = 1.55 + Math.random() * 0.95;
      s.baseScale = 1.5 + Math.random() * 1.8;
      s.maxOpacity = 0.72;
      s.sprite.visible = true;
      const mat = s.sprite.material as THREE.SpriteMaterial;
      mat.color.setHex(0xf1ece4);
      s.sprite.position.set(
        x + (Math.random() - 0.5) * 2.1,
        y + 0.7 + Math.random() * 0.7,
        z + (Math.random() - 0.5) * 2.2
      );
      s.vx = (Math.random() - 0.5) * 4.5;
      s.vy = 2.0 + Math.random() * 3.8;
      s.vz = (Math.random() - 0.5) * 4.5 - 2;
      s.sprite.scale.setScalar(s.baseScale * 0.6);
      smokeSpawned++;
    }
  }

  private clearTraffic() {
    for (const t of this.traffic) {
      this.scene.remove(t.rig.root);
    }
    this.traffic = [];
  }

  private seedInitialTraffic() {
    this.clearTraffic();
    const layout: Array<[number, number, TrafficKind]> = [
      [0, -48, 'sedan'],
      [2, -84, 'suv'],
      [3, -126, 'truck'],
      [1, -158, 'coupe'],
      [0, -195, 'suv'],
    ];
    for (let i = 0; i < layout.length; i++) {
      const [lane, z, kind] = layout[i];
      const rig = createTrafficCar(kind, this.shadowTex, i, this.carTextures);
      const x = LANE_CENTERS[lane];
      rig.root.position.set(x, 0, z);
      this.scene.add(rig.root);
      this.traffic.push({
        rig,
        lane,
        baseSpeed: kind === 'truck' ? 14 : 18 + (i % 3) * 3,
        z,
        x,
        nearMissed: false,
        crashed: false,
        vx: 0,
        vy: 0,
        vz: 0,
        rotVx: 0,
        rotVy: 0,
        rotVz: 0,
      });
    }
  }

  private spawnTrafficWave() {
    if (this.traffic.length >= 10) return;

    const spawnZ = -215 - Math.random() * 35;
    const candidates = [0, 1, 2, 3].filter((lane) => {
      return !this.traffic.some((t) => !t.crashed && t.lane === lane && Math.abs(t.z - spawnZ) < 34);
    });
    if (candidates.length === 0) return;

    const occupiedSoon = this.traffic.filter((t) => !t.crashed && t.z < -160 && t.z > -255);
    const blockedLanes = new Set(occupiedSoon.map((t) => t.lane));
    if (blockedLanes.size >= 3) return;

    const lane = candidates[Math.floor(Math.random() * candidates.length)];
    const roll = Math.random();
    const kind: TrafficKind = roll < 0.22 ? 'truck' : roll < 0.5 ? 'suv' : roll < 0.78 ? 'sedan' : 'coupe';
    const rig = createTrafficCar(kind, this.shadowTex, undefined, this.carTextures);
    const x = LANE_CENTERS[lane];
    rig.root.position.set(x, 0, spawnZ);
    this.scene.add(rig.root);

    const baseSpeed =
      kind === 'truck'
        ? 13 + Math.random() * 4
        : 16 + Math.random() * 10 + (lane === 1 || lane === 2 ? 3 : 0);

    this.traffic.push({
      rig,
      lane,
      baseSpeed,
      z: spawnZ,
      x,
      nearMissed: false,
      crashed: false,
      vx: 0,
      vy: 0,
      vz: 0,
      rotVx: 0,
      rotVy: 0,
      rotVz: 0,
    });
  }

  private triggerCrash(hitTraffic: TrafficEntity | null, crashX: number, crashZ: number, sideDir: number) {
    if (this.invulnTimer > 0 && !hitTraffic) return;

    this.lives = Math.max(0, this.lives - 1);
    this.crashCount += 1;
    this.crashSide = sideDir || 1;
    this.crashCamAngle = this.crashSide * (0.62 + Math.random() * 0.22);

    const isFatal = this.lives <= 0;
    this.hitstopTimer = this.reducedMotion ? 0 : 0.058;
    this.slowMoDuration = isFatal ? 2.65 : 1.75;
    this.slowMoTimer = this.slowMoDuration;
    this.timeScale = this.reducedMotion ? 0.45 : 0.14;
    this.crashFlash = 1.0;
    this.shakeAmp = isFatal ? 1.15 : 0.85;
    this.invulnTimer = isFatal ? 99 : 3.2;
    this.crashLabel = isFatal ? 'ज़बरदस्त टक्कर!' : 'स्लो मोशन टक्कर';

    this.playerVy = isFatal ? 4.8 : 2.9;
    this.playerVx = -this.crashSide * (isFatal ? 11 : 7.5);
    this.crashSpinVel = this.crashSide * (isFatal ? 4.2 : 2.3);
    this.speed = Math.max(this.speed * (isFatal ? 0.45 : 0.55), 14);
    this.crashTilt = this.crashSide * 0.35;

    if (hitTraffic) {
      hitTraffic.crashed = true;
      hitTraffic.vx = this.crashSide * (12 + Math.random() * 6);
      hitTraffic.vy = 4.2 + Math.random() * 2.5;
      hitTraffic.vz = -this.speed * 0.42;
      hitTraffic.rotVx = (Math.random() - 0.5) * 4.5;
      hitTraffic.rotVy = this.crashSide * (3.8 + Math.random() * 2.5);
      hitTraffic.rotVz = -this.crashSide * (3.2 + Math.random() * 2.0);
    }

    this.spawnCrashBurst(crashX, 0.4, crashZ, this.selectedColorHex);
    this.audio.playCrashSlowMo(isFatal ? 1.2 : 0.95);

    if (isFatal) {
      this.pendingGameOver = true;
      if (this.score > this.bestScore) {
        this.bestScore = Math.floor(this.score);
        try {
          localStorage.setItem(BEST_SCORE_KEY, String(this.bestScore));
        } catch {
          // ignore
        }
      }
    }

    this.emitHud();
  }

  // Public API for React UI
  startGame(mode?: GameMode) {
    this.audio.unlock();
    this.audio.playStartBeep();

    if (mode) this.gameMode = mode;
    this.phase = 'playing';
    this.paused = false;
    this.pendingGameOver = false;
    this.distance = 0;
    this.score = 0;
    this.lives = MAX_LIVES;
    this.crashCount = 0;
    this.nearMissCount = 0;
    this.nitro = 100;
    this.playerVx = 0;
    this.playerY = 0;
    this.playerVy = 0;
    this.steerAngle = 0;
    this.bodyRoll = 0;
    this.bodyPitch = 0;
    this.crashSpin = 0;
    this.crashSpinVel = 0;
    this.crashTilt = 0;
    this.timeScale = 1.0;
    this.slowMoTimer = 0;
    this.hitstopTimer = 0;
    this.crashFlash = 0;
    this.shakeAmp = 0;
    this.invulnTimer = 0;
    this.crashLabel = null;
    this.lastBonusText = null;
    this.exploreOrbitYaw = 0;
    this.exploreOrbitPitch = 0;
    this.exploreImpactCooldown = 0;

    if (this.gameMode === 'explore') {
      this.playerX = 0;
      this.playerZ = 88;
      this.playerHeading = 0;
      this.exploreSpeed = 0;
      this.speed = 0;
      this.exploreWorld?.resetDiscovery();
      this.player.root.position.set(this.playerX, getExploreHeight(this.playerX, this.playerZ), this.playerZ);
      this.player.root.rotation.set(0, 0, 0);
      this.player.bodyGroup.rotation.set(0, 0, 0);
      _camPos.set(this.playerX, 4.1, this.playerZ + 9.2);
      _camTarget.set(this.playerX, 1.2, this.playerZ - 12);
    } else {
      this.playerX = LANE_CENTERS[1];
      this.playerZ = 0;
      this.playerHeading = 0;
      this.speed = 26;
      this.player.root.rotation.set(0, 0, 0);
      this.player.bodyGroup.rotation.set(0, 0, 0);
      this.seedInitialTraffic();
    }

    this.player.root.visible = true;
    this.applyModeVisibility();

    for (const p of this.debrisPool) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const s of this.smokePool) {
      s.active = false;
      s.sprite.visible = false;
    }

    this.emitHud();
  }

  switchMode(mode: GameMode) {
    this.gameMode = mode;
    if (this.phase === 'playing') {
      this.startGame(mode);
    } else {
      this.applyModeVisibility();
      this.emitHud();
    }
  }

  teleportHome() {
    if (this.gameMode !== 'explore') return;
    this.playerX = 0;
    this.playerZ = 88;
    this.playerHeading = 0;
    this.exploreSpeed = 0;
    this.speed = 0;
    this.exploreOrbitYaw = 0;
    this.exploreOrbitPitch = 0;
    this.audio.playStartBeep();
  }

  updateGraphics(patch: Partial<GraphicsSettings>) {
    const mapChanged = patch.mapPreset !== undefined && patch.mapPreset !== this.graphics.mapPreset;
    this.graphics = { ...this.graphics, ...patch };
    if (mapChanged && patch.snow === undefined) {
      this.graphics.snow = patch.mapPreset === 'alpine';
    }
    if (patch.sunAngle !== undefined) {
      this.sunShiftPhase = patch.sunAngle;
    }
    if (patch.skyPreset && patch.skyPreset !== this.currentSkyPreset) {
      this.applyHDRISky(patch.skyPreset, this.sunShiftPhase);
    }
    if (patch.colorGrade && this.postFX) {
      this.postFX.applyGrade(patch.colorGrade);
    }
    if (patch.normalDetail !== undefined || patch.aoIntensity !== undefined) {
      this.applyMaterialTuning();
    }
    if (this.speedStreaksGroup) {
      this.speedStreaksGroup.visible = this.graphics.particles;
    }
    if (patch.snow !== undefined || mapChanged || patch.particles !== undefined) {
      this.applySnowAtmosphere();
    }
    this.emitHud();
  }

  setCarColor(hex: number) {
    this.selectedColorHex = hex;
    if (this.player) {
      this.player.paintMaterial.color.setHex(hex);
    }
  }

  setTouchControl(control: keyof InputState, pressed: boolean) {
    if (pressed) this.audio.unlock();
    this.touchInput[control] = pressed;
    this.syncInput();
  }

  cycleCamera() {
    const order: CameraMode[] = ['chase', 'close', 'hood'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    this.emitHud();
  }

  toggleMute() {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
  }

  togglePause() {
    if (this.phase !== 'playing') return;
    this.paused = !this.paused;
    this.emitHud();
  }

  private syncInput() {
    this.input.left = this.keyInput.left || this.touchInput.left;
    this.input.right = this.keyInput.right || this.touchInput.right;
    this.input.gas = this.keyInput.gas || this.touchInput.gas;
    this.input.brake = this.keyInput.brake || this.touchInput.brake;
    this.input.nitro = this.keyInput.nitro || this.touchInput.nitro;
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.repeat && ['KeyC', 'KeyM', 'KeyP', 'KeyR', 'Enter'].includes(e.code)) return;

    this.audio.unlock();
    switch (e.code) {
      case 'ArrowLeft':
      case 'KeyA':
        this.keyInput.left = true;
        break;
      case 'ArrowRight':
      case 'KeyD':
        this.keyInput.right = true;
        break;
      case 'ArrowUp':
      case 'KeyW':
        this.keyInput.gas = true;
        break;
      case 'ArrowDown':
      case 'KeyS':
        this.keyInput.brake = true;
        break;
      case 'Space':
      case 'ShiftLeft':
      case 'ShiftRight':
        this.keyInput.nitro = true;
        break;
      case 'KeyC':
        this.cycleCamera();
        break;
      case 'KeyM':
        this.toggleMute();
        break;
      case 'KeyP':
        this.togglePause();
        break;
      case 'KeyR':
        if (this.phase !== 'title') this.startGame();
        break;
      case 'Enter':
        if (this.phase === 'title' || this.phase === 'gameover') this.startGame();
        break;
    }
    this.syncInput();
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    switch (e.code) {
      case 'ArrowLeft':
      case 'KeyA':
        this.keyInput.left = false;
        break;
      case 'ArrowRight':
      case 'KeyD':
        this.keyInput.right = false;
        break;
      case 'ArrowUp':
      case 'KeyW':
        this.keyInput.gas = false;
        break;
      case 'ArrowDown':
      case 'KeyS':
        this.keyInput.brake = false;
        break;
      case 'Space':
      case 'ShiftLeft':
      case 'ShiftRight':
        this.keyInput.nitro = false;
        break;
    }
    this.syncInput();
  };

  private handleResize = () => {
    if (!this.renderer || !this.camera) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    this.postFX?.resize(width, height);
  };

  private handleBlur = () => {
    this.keyInput.left = false;
    this.keyInput.right = false;
    this.keyInput.gas = false;
    this.keyInput.brake = false;
    this.keyInput.nitro = false;
    this.touchInput.left = false;
    this.touchInput.right = false;
    this.touchInput.gas = false;
    this.touchInput.brake = false;
    this.touchInput.nitro = false;
    this.syncInput();
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = () => {
    this.contextLost = false;
  };

  private bindEvents() {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('blur', this.handleBlur);
  }

  private scheduleNextFrame() {
    if (this.disposed) return;
    if (this.isSoftwareGl && this.renderer) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(() => this.loop(performance.now()), 80);
        }
      };
      this.frameId = window.setTimeout(poll, 6);
    } else {
      this.frameId = requestAnimationFrame((now) => this.loop(now));
    }
  }

  private loop(now: number) {
    if (this.disposed) return;
    const rawDt = Math.min((now - this.lastTime) / 1000, 0.055);
    this.lastTime = now;

    if (!this.webglUnavailable && !this.contextLost && this.renderer) {
      const dt = Math.max(rawDt, 0.001);
      this.update(dt);

      if (this.postFX && !this.isSoftwareGl) {
        const speedNorm = THREE.MathUtils.clamp((this.speed - 24) / 64, 0, 1);
        const nitroSurge = this.input.nitro && this.nitro > 4 && this.slowMoTimer <= 0 ? 1 : 0;
        const slowMoFactor = THREE.MathUtils.clamp((1 - this.timeScale) / 0.85, 0, 1);
        const motionBlurAmt = this.graphics.motionBlur && !this.reducedMotion
          ? (speedNorm * 0.022 + nitroSurge * 0.028 + this.crashFlash * 0.032) * (1 - slowMoFactor * 0.65)
          : 0;
        const chromatic = this.graphics.motionBlur
          ? nitroSurge * 0.0085 + this.crashFlash * 0.018
          : this.crashFlash * 0.014;
        this.postFX.update(this.elapsedClock, motionBlurAmt, chromatic, slowMoFactor, nitroSurge);
        this.postFX.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    }

    this.scheduleNextFrame();
  }

  private updateShiftingSun(realDt: number) {
    if (this.graphics.shiftShadows) {
      // Smooth continuous oscillation across the sky so shadows sweep across the world
      this.sunShiftPhase = (this.sunShiftPhase + realDt * 0.028) % 1;
      this.graphics.sunAngle = this.sunShiftPhase;
    }
    const arc = (this.graphics.sunAngle - 0.5) * Math.PI * 0.86; // -77° to +77°
    const radius = 52;
    const anchorZ = this.gameMode === 'explore' ? this.playerZ : -14;
    const sunX = this.playerX + Math.sin(arc) * radius;
    const sunY = this.graphics.skyPreset === 'day'
      ? 28 + Math.cos(arc) * 26
      : 10 + Math.cos(arc) * 20;
    const sunZ = anchorZ - 8 - Math.cos(arc) * 14;
    this.sunLight.position.set(sunX, sunY, sunZ);
    this.sunLight.target.position.set(this.playerX, 0, anchorZ);
    this.sunLight.target.updateMatrixWorld();
  }

  private updateAtmosphericParticles(simDt: number, currentSpeed: number, nitroPressed: boolean) {
    if (this.graphics.particles) {

    // 1. Floating sunlit dust motes streaming past the car
    const posAttr = this.windMotes.geometry.attributes.position as THREE.BufferAttribute;
    const arr = this.motePositions;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i + 2] += (currentSpeed * 0.85 + 6) * simDt;
      arr[i + 1] += Math.sin(this.elapsedClock * 1.4 + i) * 0.4 * simDt;
      if (arr[i + 2] > 18) {
        arr[i + 2] = -125 - Math.random() * 20;
        arr[i] = (Math.random() - 0.5) * 44;
        arr[i + 1] = 0.4 + Math.random() * 10;
      }
    }
    posAttr.needsUpdate = true;
    }

    // 2. High-speed side wind streak lines (visibility ramps cleanly with speed & Nitro!)
    if (this.graphics.particles) {
      const streakIntensity = THREE.MathUtils.clamp((currentSpeed - 34) / 48, 0, 1) + (nitroPressed ? 0.5 : 0);
      this.speedStreaksGroup.visible = streakIntensity > 0.05;
      if (this.speedStreaksGroup.visible) {
        const mat = this.speedStreaks[0].mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.min(0.68, streakIntensity * 0.55);
        mat.color.setHex(nitroPressed ? 0x67e8f9 : 0xfff4d6);
        for (const s of this.speedStreaks) {
          s.z += currentSpeed * 2.2 * s.speedMul * simDt;
          if (s.z > 16) {
            s.z = -95 - Math.random() * 25;
          }
          s.mesh.position.set(s.x, s.y, s.z);
          s.mesh.scale.z = 0.75 + streakIntensity * 1.85;
        }
      }
    }

    // 3. Falling 3D snowflakes or drifting pink sakura petals in Japan!
    const fallActive =
      this.snowPoints &&
      (this.graphics.snow || (this.graphics.mapPreset === 'japan' && this.graphics.particles));
    if (fallActive) {
      this.snowPoints.visible = true;
      const sPosAttr = this.snowPoints.geometry.attributes.position as THREE.BufferAttribute;
      const sa = this.snowPositions;
      const sd = this.snowDrifts;
      const count = sd.length / 2;
      const isSakura = !this.graphics.snow && this.graphics.mapPreset === 'japan';
      for (let i = 0; i < count; i++) {
        const phase = sd[i * 2];
        const fallSpeed = sd[i * 2 + 1] * (isSakura ? 0.58 : 1);
        const i3 = i * 3;
        sa[i3] += Math.sin(this.elapsedClock * (isSakura ? 2.1 : 1.5) + phase) * (isSakura ? 3.1 : 1.8) * simDt;
        sa[i3 + 1] -= fallSpeed * simDt;
        sa[i3 + 2] += (currentSpeed * 0.92 + 3.5) * simDt;

        if (sa[i3 + 1] < 0.05 || sa[i3 + 2] > (this.gameMode === 'explore' ? 50 : 18)) {
          sa[i3] = (this.gameMode === 'explore' ? 0 : this.playerX) + (Math.random() - 0.5) * 62;
          sa[i3 + 1] = sa[i3 + 1] < 0.05 ? 18 + Math.random() * 8 : 1 + Math.random() * 22;
          sa[i3 + 2] = this.gameMode === 'explore' ? -50 + Math.random() * 20 : -10 - Math.random() * 135;
        }
      }
      sPosAttr.needsUpdate = true;
    }
  }

  private update(realDt: number) {
    this.elapsedClock += realDt;
    if (this.paused && this.phase === 'playing') {
      this.audio.updateEngine(0, 1, false, false);
      return;
    }

    if (this.crashFlash > 0) {
      this.crashFlash = Math.max(0, this.crashFlash - realDt * 2.4);
    }
    if (this.bonusTimer > 0) {
      this.bonusTimer -= realDt;
      if (this.bonusTimer <= 0) this.lastBonusText = null;
    }
    if (this.shakeAmp > 0) {
      this.shakeAmp = Math.max(0, this.shakeAmp - realDt * 1.15);
    }

    let simDt = realDt;
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - realDt);
      simDt = 0;
    } else if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - realDt);
      const ratio = this.slowMoTimer / Math.max(this.slowMoDuration, 0.1);
      const targetScale = ratio > 0.32 ? (this.reducedMotion ? 0.45 : 0.14) : 1.0;
      const dampRate = ratio > 0.32 ? 12 : 4.2;
      this.timeScale = THREE.MathUtils.damp(this.timeScale, targetScale, dampRate, realDt);
      simDt = realDt * this.timeScale;

      if (this.slowMoTimer <= 0) {
        this.crashLabel = null;
        if (this.pendingGameOver) {
          this.pendingGameOver = false;
          this.phase = 'gameover';
          this.emitHud();
        }
      }
    } else {
      this.timeScale = THREE.MathUtils.damp(this.timeScale, 1.0, 6.0, realDt);
      simDt = realDt * this.timeScale;
    }

    if (this.phase === 'title') {
      this.updateTitleDemo(realDt);
      this.audio.updateEngine(0, 1, false, false);
    } else if (this.phase === 'playing') {
      if (this.gameMode === 'explore') {
        this.updateExploreGameplay(realDt, simDt);
      } else {
        this.updateGameplay(realDt, simDt);
      }
    } else {
      this.updateParticles(simDt * 0.45);
      this.updateTraffic(simDt * 0.35, this.speed * 0.15, false);
      this.updateShiftingSun(realDt);
      this.updateCamera(realDt, false);
      this.audio.updateEngine(0, 1, false, false);
    }

    this.hudAccum += realDt;
    if (this.hudAccum >= 0.1) {
      this.hudAccum = 0;
      this.emitHud();
    }
  }

  private updateExploreGameplay(realDt: number, simDt: number) {
    this.updateParticles(simDt);
    this.exploreWorld?.update(this.elapsedClock);
    if (this.exploreImpactCooldown > 0) {
      this.exploreImpactCooldown = Math.max(0, this.exploreImpactCooldown - realDt);
    }

    const inSlowMo = this.slowMoTimer > 0.05;
    const nitroPressed = this.input.nitro && this.nitro > 2 && !inSlowMo;
    if (nitroPressed) {
      this.nitro = Math.max(0, this.nitro - 22 * realDt);
    } else {
      this.nitro = Math.min(100, this.nitro + 12 * realDt);
    }

    // 1. Accelerate / Brake / Reverse kinematics
    const maxFwd = nitroPressed ? 70 : 52;
    const maxRev = -13;
    let accel = 0;
    if (!inSlowMo) {
      if (this.input.gas || nitroPressed) {
        accel = nitroPressed ? 42 : 25;
      } else if (this.input.brake) {
        accel = this.exploreSpeed > 1.2 ? -40 : -14;
      } else {
        // Gentle engine coasting drag
        accel = -this.exploreSpeed * 0.72;
      }
    } else {
      accel = -this.exploreSpeed * 1.4;
    }

    this.exploreSpeed = THREE.MathUtils.clamp(this.exploreSpeed + accel * simDt, maxRev, maxFwd);
    if (Math.abs(this.exploreSpeed) < 0.08 && !this.input.gas && !this.input.brake) {
      this.exploreSpeed = 0;
    }
    this.speed = Math.abs(this.exploreSpeed);

    // 2. Smooth speed-sensitive steering (left turns CCW, inverted in reverse)
    const steerInput = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    const speedFactor = THREE.MathUtils.clamp(Math.abs(this.exploreSpeed) / 7, 0, 1);
    const highSpeedTight = 1 - THREE.MathUtils.clamp((Math.abs(this.exploreSpeed) - 34) / 60, 0, 0.34);
    const reverseSign = this.exploreSpeed >= -0.05 ? 1 : -1;
    const turnRate = 1.95 * speedFactor * highSpeedTight;
    if (!inSlowMo) {
      this.playerHeading -= steerInput * turnRate * reverseSign * simDt;
    }

    const fx = -Math.sin(this.playerHeading);
    const fz = -Math.cos(this.playerHeading);
    const nextX = this.playerX + fx * this.exploreSpeed * simDt;
    const nextZ = this.playerZ + fz * this.exploreSpeed * simDt;

    this.playerX = nextX;
    this.playerZ = nextZ;

    // 3. Natural Mountain Perimeter & Landmark Solid Collisions (slow-mo bounce on hard hit!)
    const triggerExploreBump = (label: string, nx: number, nz: number) => {
      const impactSpeed = Math.abs(this.exploreSpeed);
      if (impactSpeed > 18 && this.exploreImpactCooldown <= 0) {
        this.exploreImpactCooldown = 1.6;
        this.slowMoDuration = 1.5;
        this.slowMoTimer = 1.5;
        this.hitstopTimer = 0.05;
        this.crashFlash = 0.8;
        this.shakeAmp = 0.45;
        this.crashLabel = `${label} टक्कर!`;
        this.crashSide = steerInput >= 0 ? 1 : -1;
        this.crashCamAngle = this.playerHeading + (Math.random() > 0.5 ? 0.85 : -0.85);
        this.audio.playCrashSlowMo(0.85);
        this.spawnCrashBurst(
          this.playerX - nx * 1.4,
          getExploreHeight(this.playerX, this.playerZ) + 0.85,
          this.playerZ - nz * 1.4,
          this.selectedColorHex
        );
      }
      this.exploreSpeed = -this.exploreSpeed * 0.32;
    };

    const distFromOrigin = Math.hypot(this.playerX, this.playerZ);
    if (distFromOrigin > EXPLORE_BOUNDARY) {
      const nx = -this.playerX / distFromOrigin;
      const nz = -this.playerZ / distFromOrigin;
      this.playerX = -nx * EXPLORE_BOUNDARY;
      this.playerZ = -nz * EXPLORE_BOUNDARY;
      triggerExploreBump('पहाड़', nx, nz);
    }

    const isJapan = this.graphics.mapPreset === 'japan' && !this.graphics.snow;
    if (this.exploreWorld) {
      for (const col of this.exploreWorld.colliders) {
        if (col.japanOnly && !isJapan) continue;
        const dx = this.playerX - col.x;
        const dz = this.playerZ - col.z;
        const d = Math.hypot(dx, dz);
        const minD = col.r + 2.0;
        if (d < minD && d > 0.001) {
          const nx = dx / d;
          const nz = dz / d;
          this.playerX = col.x + nx * minD;
          this.playerZ = col.z + nz * minD;
          triggerExploreBump(col.label, nx, nz);
        }
      }

      // 4. Landmark Discovery Beacons!
      for (const b of this.exploreWorld.beacons) {
        if (b.discovered) continue;
        const d = Math.hypot(this.playerX - b.def.x, this.playerZ - b.def.z);
        if (d < b.def.radius + 1.8) {
          b.discovered = true;
          b.group.visible = false;
          this.score += 500;
          this.lastBonusId++;
          const done = this.exploreWorld.beacons.filter((x) => x.discovered).length;
          this.lastBonusText =
            done === this.exploreWorld.beacons.length
              ? `सभी ${done} स्थान खोजे! +500`
              : `${b.def.label} खोजा · +500`;
          this.bonusTimer = 2.6;
          this.audio.playDiscoverChime();
          this.spawnCrashBurst(
            b.def.x,
            getExploreHeight(b.def.x, b.def.z) + 1.8,
            b.def.z,
            0xfacc15
          );
          this.emitHud();
        }
      }
    }

    // 5. Patrolling Ring-Road AI Cruisers (smooth traffic around the loop!)
    for (const ai of this.exploreAiCars) {
      ai.angle += (ai.speed / ai.radius) * simDt;
      const ax = Math.cos(ai.angle) * ai.radius;
      const az = Math.sin(ai.angle) * ai.radius;
      ai.rig.root.position.set(ax, getExploreHeight(ax, az), az);
      // Tangent heading facing -Z locally
      const dir = ai.speed >= 0 ? 1 : -1;
      const tx = -Math.sin(ai.angle) * dir;
      const tz = Math.cos(ai.angle) * dir;
      ai.rig.root.rotation.y = Math.atan2(-tx, -tz);
      for (const w of ai.rig.wheels) {
        w.rotation.x -= Math.abs(ai.speed) * simDt * 2.4;
      }

      const dx = this.playerX - ax;
      const dz = this.playerZ - az;
      const d = Math.hypot(dx, dz);
      if (d < 3.4 && d > 0.001) {
        const nx = dx / d;
        const nz = dz / d;
        this.playerX = ax + nx * 3.4;
        this.playerZ = az + nz * 3.4;
        triggerExploreBump('कार', nx, nz);
      }
    }

    // 6. Terrain Height & Natural Surface Slope Alignment
    const gy = getExploreHeight(this.playerX, this.playerZ);
    const frontY = getExploreHeight(this.playerX + fx * 1.9, this.playerZ + fz * 1.9);
    const rearY = getExploreHeight(this.playerX - fx * 1.9, this.playerZ - fz * 1.9);
    const rx = Math.cos(this.playerHeading);
    const rz = -Math.sin(this.playerHeading);
    const leftY = getExploreHeight(this.playerX - rx * 1.1, this.playerZ - rz * 1.1);
    const rightY = getExploreHeight(this.playerX + rx * 1.1, this.playerZ + rz * 1.1);
    const terrainPitch = Math.atan2(frontY - rearY, 3.8);
    const terrainRoll = Math.atan2(leftY - rightY, 2.2);

    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, -steerInput * 0.34, 10, realDt);
    const targetRoll = -steerInput * speedFactor * 0.055 + terrainRoll;
    const targetPitch = (nitroPressed ? -0.04 : this.input.brake && this.exploreSpeed > 2 ? 0.045 : accel > 5 ? -0.02 : 0) + terrainPitch;
    this.bodyRoll = THREE.MathUtils.damp(this.bodyRoll, targetRoll, 8, realDt);
    this.bodyPitch = THREE.MathUtils.damp(this.bodyPitch, targetPitch, 8, realDt);

    this.player.root.position.set(this.playerX, gy, this.playerZ);
    this.player.root.rotation.y = this.playerHeading;
    this.player.bodyGroup.rotation.z = this.bodyRoll;
    this.player.bodyGroup.rotation.x = this.bodyPitch;

    for (const w of this.player.wheels) {
      w.rotation.x -= this.exploreSpeed * simDt * 2.55;
    }
    for (const p of this.player.frontWheelPivots) {
      p.rotation.y = this.steerAngle;
    }
    this.player.brakeLightMaterial.emissiveIntensity = this.input.brake || inSlowMo ? 4.2 : 1.4;
    for (const flame of this.player.nitroFlames) {
      flame.visible = nitroPressed;
      if (nitroPressed) {
        const flicker = 0.85 + Math.random() * 0.45;
        flame.scale.set(0.95 + Math.random() * 0.15, 0.95, flicker);
      }
    }

    // Rear tire smoke / snow spray when drifting or braking hard!
    this.tireDustTimer -= simDt;
    if (this.tireDustTimer <= 0 && ((Math.abs(steerInput) > 0 && this.speed > 18) || (this.input.brake && this.speed > 12))) {
      this.tireDustTimer = 0.065;
      const rearX = this.playerX - fx * 1.6;
      const rearZ = this.playerZ - fz * 1.6;
      const tint = this.graphics.snow ? 0xf1f5f9 : 0xdfe6ef;
      this.spawnTireDust(rearX - rx * 0.92, rearZ - rz * 0.92, tint, 0.9, 0.34);
      this.spawnTireDust(rearX + rx * 0.92, rearZ + rz * 0.92, tint, 0.9, 0.34);
    }

    // Gently re-center camera behind heading when driving if user isn't actively dragging
    if (!this.draggingCamera && Math.abs(this.exploreSpeed) > 3) {
      this.exploreOrbitYaw = THREE.MathUtils.damp(this.exploreOrbitYaw, 0, 2.2, realDt);
      this.exploreOrbitPitch = THREE.MathUtils.damp(this.exploreOrbitPitch, 0, 2.2, realDt);
    }

    // 7. Follow Camera with 360° Orbit Support
    const camYaw = this.playerHeading + this.exploreOrbitYaw;
    const cFx = -Math.sin(camYaw);
    const cFz = -Math.cos(camYaw);
    if (inSlowMo) {
      const dist = 7.8;
      _desiredPos.set(
        this.playerX + Math.sin(this.crashCamAngle) * dist,
        gy + 2.4,
        this.playerZ + Math.cos(this.crashCamAngle) * dist
      );
      _desiredTarget.set(this.playerX, gy + 1.0, this.playerZ);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 52, 5.5, realDt);
    } else if (this.cameraMode === 'hood') {
      _desiredPos.set(this.playerX + fx * 0.7, gy + 1.38, this.playerZ + fz * 0.7);
      _desiredTarget.set(this.playerX + fx * 22, gy + 1.15, this.playerZ + fz * 22);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, nitroPressed ? 82 : 68, 4.5, realDt);
    } else {
      const dist = this.cameraMode === 'close' ? 6.6 : 9.4;
      const height = (this.cameraMode === 'close' ? 2.65 : 3.9) + this.exploreOrbitPitch * 5.2;
      _desiredPos.set(
        this.playerX - cFx * dist,
        Math.max(getExploreHeight(this.playerX - cFx * dist, this.playerZ - cFz * dist) + 1.2, gy + height),
        this.playerZ - cFz * dist
      );
      _desiredTarget.set(this.playerX + fx * 4.2, gy + 1.15, this.playerZ + fz * 4.2);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, nitroPressed ? 76 : 62 + this.speed * 0.09, 4.5, realDt);
    }

    const followLambda = this.cameraMode === 'hood' ? 24 : 8.5;
    _camPos.lerp(_desiredPos, 1 - Math.exp(-followLambda * realDt));
    _camTarget.lerp(_desiredTarget, 1 - Math.exp(-followLambda * realDt));
    this.camera.position.copy(_camPos);
    if (this.shakeAmp > 0.005 && !this.reducedMotion) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeAmp;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeAmp * 0.75;
    }
    this.camera.lookAt(_camTarget);
    this.camera.updateProjectionMatrix();

    // Keep falling sakura/snow centered around the player anywhere in the open world!
    if (this.snowPoints) {
      this.snowPoints.position.set(this.playerX, 0, this.playerZ);
    }

    this.distance += this.speed * simDt;
    this.score += this.speed * simDt * 0.25;
    this.updateShiftingSun(realDt);
    this.updateAtmosphericParticles(simDt, this.speed * 0.45, nitroPressed);
    this.audio.updateEngine(Math.min(this.speed / 68, 1), this.timeScale, nitroPressed, true);
  }

  private updateTitleDemo(dt: number) {
    this.titleTime += dt;
    if (this.gameMode === 'explore') {
      // Majestic slow orbit showcasing the hyper-realistic supercar right down the Grand Torii Avenue facing Mt. Fuji!
      const gy = getExploreHeight(0, 88);
      this.playerX = 0;
      this.playerZ = 88;
      this.player.root.position.set(0, gy, 88);
      this.player.root.rotation.set(0, 0, 0);
      this.player.bodyGroup.rotation.set(0, 0, 0);
      this.exploreWorld?.update(this.elapsedClock);
      this.updateAtmosphericParticles(dt, 8, false);
      this.updateShiftingSun(dt);
      if (this.snowPoints) this.snowPoints.position.set(0, 0, 88);
      for (const ai of this.exploreAiCars) {
        ai.angle += (ai.speed / ai.radius) * dt;
        const ax = Math.cos(ai.angle) * ai.radius;
        const az = Math.sin(ai.angle) * ai.radius;
        ai.rig.root.position.set(ax, getExploreHeight(ax, az), az);
        const dir = ai.speed >= 0 ? 1 : -1;
        ai.rig.root.rotation.y = Math.atan2(Math.sin(ai.angle) * dir, -Math.cos(ai.angle) * dir);
      }

      const orbit = Math.sin(this.titleTime * 0.26) * 0.95;
      _desiredPos.set(
        Math.sin(orbit) * 7.8,
        gy + 2.45 + Math.sin(this.titleTime * 0.4) * 0.25,
        88 + Math.cos(orbit) * 7.6
      );
      _desiredTarget.set(0, gy + 1.05, 82);
      _camPos.lerp(_desiredPos, 1 - Math.exp(-3.5 * dt));
      _camTarget.lerp(_desiredTarget, 1 - Math.exp(-3.5 * dt));
      this.camera.position.copy(_camPos);
      this.camera.lookAt(_camTarget);
      return;
    }

    if (this.snowPoints) this.snowPoints.position.set(0, 0, 0);
    const cruiseSpeed = 30;
    this.scrollWorld(cruiseSpeed * dt);
    this.updateAtmosphericParticles(dt, cruiseSpeed, false);
    this.updateShiftingSun(dt);

    const targetX = Math.sin(this.titleTime * 0.48) * 3.1;
    const dx = targetX - this.playerX;
    this.playerX = THREE.MathUtils.damp(this.playerX, targetX, 3.0, dt);
    this.player.root.position.set(this.playerX, 0, 0);
    this.player.bodyGroup.rotation.z = THREE.MathUtils.damp(this.player.bodyGroup.rotation.z, -dx * 0.03, 5, dt);
    this.player.bodyGroup.rotation.x = 0;
    this.player.root.rotation.y = THREE.MathUtils.damp(this.player.root.rotation.y, -dx * 0.025, 4, dt);
    for (const w of this.player.wheels) {
      w.rotation.x -= cruiseSpeed * dt * 2.5;
    }
    this.updateTraffic(dt, cruiseSpeed, false);

    _desiredPos.set(
      this.playerX + Math.sin(this.titleTime * 0.35) * 3.8 + 2.4,
      2.6 + Math.sin(this.titleTime * 0.5) * 0.25,
      7.2 + Math.cos(this.titleTime * 0.35) * 0.9
    );
    _desiredTarget.set(this.playerX * 0.65, 1.0, -5.5);
    _camPos.lerp(_desiredPos, 1 - Math.exp(-3.0 * dt));
    _camTarget.lerp(_desiredTarget, 1 - Math.exp(-3.5 * dt));
    this.camera.position.copy(_camPos);
    this.camera.lookAt(_camTarget);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 58, 3, dt);
    this.camera.updateProjectionMatrix();
  }

  private updateGameplay(realDt: number, simDt: number) {
    if (this.invulnTimer > 0 && !this.pendingGameOver) {
      this.invulnTimer = Math.max(0, this.invulnTimer - realDt);
    }

    const inSlowMo = this.slowMoTimer > 0.2;
    const nitroPressed = this.input.nitro && this.nitro > 4 && !inSlowMo;

    const maxNormalSpeed = 66;
    const maxNitroSpeed = 88;
    const minCruiseSpeed = 16;

    if (!inSlowMo) {
      if (nitroPressed) {
        this.speed = Math.min(maxNitroSpeed, this.speed + 52 * simDt);
        this.nitro = Math.max(0, this.nitro - 28 * realDt);
      } else {
        this.nitro = Math.min(100, this.nitro + 8.5 * realDt);
        if (this.input.gas) {
          this.speed = Math.min(maxNormalSpeed, this.speed + 32 * simDt);
        } else if (this.input.brake) {
          this.speed = Math.max(6, this.speed - 56 * simDt);
        } else if (this.speed > minCruiseSpeed) {
          this.speed = Math.max(minCruiseSpeed, this.speed - 8.5 * simDt);
        } else {
          this.speed = Math.min(minCruiseSpeed, this.speed + 10 * simDt);
        }
      }
    }

    const steerInput = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    const steerPower = 11.8 + Math.min(this.speed * 0.12, 6.2);
    const targetVx = inSlowMo ? this.playerVx : steerInput * steerPower;
    this.playerVx = THREE.MathUtils.damp(this.playerVx, targetVx, inSlowMo ? 1.8 : 9.5, simDt || realDt * 0.15);
    this.playerX += this.playerVx * simDt;

    if (this.playerY > 0 || this.playerVy > 0) {
      this.playerVy -= 17.5 * simDt;
      this.playerY += this.playerVy * simDt;
      if (this.playerY <= 0) {
        this.playerY = 0;
        if (Math.abs(this.playerVy) > 1.8) {
          this.playerVy = -this.playerVy * 0.34;
          this.shakeAmp = Math.max(this.shakeAmp, 0.25);
        } else {
          this.playerVy = 0;
        }
      }
    }

    if (Math.abs(this.crashSpin) > 0.002 || Math.abs(this.crashSpinVel) > 0.01) {
      this.crashSpin += this.crashSpinVel * simDt;
      this.crashSpinVel = THREE.MathUtils.damp(this.crashSpinVel, 0, inSlowMo ? 1.1 : 5.5, simDt);
      if (!inSlowMo) {
        this.crashSpin = THREE.MathUtils.damp(this.crashSpin, 0, 5.5, realDt);
      }
    }

    const maxPlayerX = GUARDRAIL_HALF_X - 1.25;
    if (this.playerX < -maxPlayerX) {
      this.playerX = -maxPlayerX;
      if (Math.abs(this.playerVx) > 5.5 && this.slowMoTimer <= 0 && this.invulnTimer <= 0 && this.speed > 28) {
        this.triggerCrash(null, -GUARDRAIL_HALF_X + 0.1, 0, -1);
      } else {
        this.playerVx = Math.max(0, -this.playerVx * 0.3);
      }
    } else if (this.playerX > maxPlayerX) {
      this.playerX = maxPlayerX;
      if (Math.abs(this.playerVx) > 5.5 && this.slowMoTimer <= 0 && this.invulnTimer <= 0 && this.speed > 28) {
        this.triggerCrash(null, GUARDRAIL_HALF_X - 0.1, 0, 1);
      } else {
        this.playerVx = Math.min(0, -this.playerVx * 0.3);
      }
    }

    // Tire drift smoke & powdery white snow spray particles!
    this.tireDustTimer -= realDt;
    if (this.tireDustTimer <= 0 && !inSlowMo) {
      const nearShoulder = Math.abs(this.playerX) > ROAD_WIDTH / 2 - 1.9;
      if (Math.abs(this.playerVx) > 5.5 || nearShoulder || this.input.brake || (this.graphics.snow && this.speed > 32)) {
        const tint = this.graphics.snow ? 0xf1f7ff : nearShoulder ? 0xd9a06a : 0xdbe2ea;
        const size = nearShoulder ? 1.5 : this.graphics.snow ? 1.15 : 0.85;
        const opacity = this.graphics.snow ? 0.56 : nearShoulder ? 0.55 : 0.34;
        this.spawnTireDust(this.playerX - 0.96, 1.55, tint, size, opacity);
        this.spawnTireDust(this.playerX + 0.96, 1.55, tint, size, opacity);
        this.tireDustTimer = this.graphics.snow ? 0.055 : 0.065;
      }
    }

    // Nitro exhaust ember sparks!
    this.nitroSparkTimer -= realDt;
    if (nitroPressed && this.nitroSparkTimer <= 0) {
      this.spawnNitroEmber(this.playerX - 0.46, 2.75);
      this.spawnNitroEmber(this.playerX + 0.46, 2.75);
      this.nitroSparkTimer = 0.04;
    }

    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, -steerInput * 0.32, 10, realDt);
    const targetRoll = -this.playerVx * 0.0075 + this.crashTilt * (inSlowMo ? 1 : 0);
    this.bodyRoll = THREE.MathUtils.damp(this.bodyRoll, targetRoll, 7, realDt);
    const targetPitch = nitroPressed ? -0.048 : this.input.brake ? 0.055 : this.input.gas ? -0.018 : 0;
    this.bodyPitch = THREE.MathUtils.damp(this.bodyPitch, targetPitch, 8, realDt);

    this.player.root.position.set(this.playerX, this.playerY, 0);
    this.player.root.rotation.y = this.crashSpin - this.playerVx * 0.016;
    this.player.bodyGroup.rotation.z = this.bodyRoll;
    this.player.bodyGroup.rotation.x = this.bodyPitch;
    const shMat = this.player.contactShadow.material as THREE.MeshBasicMaterial;
    shMat.opacity = Math.max(0.18, 0.78 - this.playerY * 0.25);

    if (this.invulnTimer > 0 && !inSlowMo && !this.pendingGameOver) {
      this.player.bodyGroup.visible = Math.floor(this.invulnTimer * 12) % 2 === 0;
    } else {
      this.player.bodyGroup.visible = true;
    }

    for (const w of this.player.wheels) {
      w.rotation.x -= this.speed * simDt * 2.55;
    }
    for (const p of this.player.frontWheelPivots) {
      p.rotation.y = this.steerAngle;
    }

    this.player.brakeLightMaterial.emissiveIntensity = this.input.brake || inSlowMo ? 4.2 : 1.4;

    for (const flame of this.player.nitroFlames) {
      flame.visible = nitroPressed;
      if (nitroPressed) {
        const flicker = 0.85 + Math.random() * 0.45;
        flame.scale.set(0.95 + Math.random() * 0.15, 0.95, flicker);
      }
    }

    const forwardStep = this.speed * simDt;
    this.scrollWorld(forwardStep);
    this.updateAtmosphericParticles(simDt, this.speed, nitroPressed);
    this.updateShiftingSun(realDt);

    if (!this.pendingGameOver) {
      this.distance += forwardStep;
      this.score += forwardStep * (nitroPressed ? 1.5 : 0.85);
    }

    this.spawnTimer -= simDt;
    if (this.spawnTimer <= 0) {
      this.spawnTrafficWave();
      const difficulty = Math.min(this.distance / 2800, 1);
      this.spawnTimer = 0.95 - difficulty * 0.42 + Math.random() * 0.55;
    }
    this.updateTraffic(simDt, this.speed, true);
    this.updateParticles(simDt);

    if (nitroPressed && !this.reducedMotion) {
      this.shakeAmp = Math.max(this.shakeAmp, 0.08);
    }

    this.updateCamera(realDt, nitroPressed);
    this.audio.updateEngine(Math.min(this.speed / maxNitroSpeed, 1), this.timeScale, nitroPressed, !this.pendingGameOver);
  }

  private scrollWorld(dist: number) {
    const roadTexCycle = 520 / 22;
    const roadDelta = dist / roadTexCycle;
    this.roadPBR.map.offset.y += roadDelta;
    this.roadPBR.normalMap.offset.y = this.roadPBR.map.offset.y;
    this.roadPBR.roughnessMap.offset.y = this.roadPBR.map.offset.y;
    this.roadPBR.aoMap.offset.y = this.roadPBR.map.offset.y;
    this.roadSnowTex.offset.y = this.roadPBR.map.offset.y;

    const rumbleDelta = dist / (520 / 46);
    this.rumblePBR.map.offset.y += rumbleDelta;
    this.rumblePBR.normalMap.offset.y = this.rumblePBR.map.offset.y;
    this.rumblePBR.aoMap.offset.y = this.rumblePBR.map.offset.y;

    const groundDelta = dist / (620 / 38);
    this.groundPBR.map.offset.y += groundDelta;
    this.groundPBR.normalMap.offset.y = this.groundPBR.map.offset.y;
    this.groundPBR.roughnessMap.offset.y = this.groundPBR.map.offset.y;
    this.groundPBR.aoMap.offset.y = this.groundPBR.map.offset.y;
    this.snowGroundTex.offset.y = this.groundPBR.map.offset.y;
    this.japanGroundTex.offset.y = this.groundPBR.map.offset.y;

    const totalPoleSpan = this.polePairs.length * 22;
    for (const pair of this.polePairs) {
      pair.position.z += dist;
      if (pair.position.z > 38) {
        pair.position.z -= totalPoleSpan;
      }
    }

    for (const g of this.gantries) {
      g.position.z += dist;
      if (g.position.z > 42) {
        g.position.z -= 165 * this.gantries.length;
      }
    }

    for (const t of this.toriiGates) {
      t.position.z += dist;
      if (t.position.z > 42) {
        t.position.z -= 165 * this.toriiGates.length;
      }
    }

    const totalChunkSpan = this.sceneryChunks.length * this.chunkLength;
    for (const chunk of this.sceneryChunks) {
      chunk.position.z += dist;
      if (chunk.position.z > 95) {
        chunk.position.z -= totalChunkSpan;
      }
    }

    const totalJapanSpan = this.japanChunks.length * this.chunkLength;
    for (const chunk of this.japanChunks) {
      chunk.position.z += dist;
      if (chunk.position.z > 95) {
        chunk.position.z -= totalJapanSpan;
      }
    }
  }

  private updateTraffic(simDt: number, playerSpeed: number, checkCollision: boolean) {
    const playerHalfW = 1.02;
    const playerHalfL = 2.28;

    for (let i = this.traffic.length - 1; i >= 0; i--) {
      const t = this.traffic[i];
      if (t.crashed) {
        t.x += t.vx * simDt;
        t.vy -= 14.5 * simDt;
        t.rig.root.position.y += t.vy * simDt;
        if (t.rig.root.position.y < 0) {
          t.rig.root.position.y = 0;
          t.vy = -t.vy * 0.32;
          t.vx *= 0.8;
        }
        t.z += (playerSpeed + t.vz) * simDt;
        t.rig.root.position.x = t.x;
        t.rig.root.position.z = t.z;
        t.rig.bodyGroup.rotation.x += t.rotVx * simDt;
        t.rig.bodyGroup.rotation.y += t.rotVy * simDt;
        t.rig.bodyGroup.rotation.z += t.rotVz * simDt;
      } else {
        const relSpeed = playerSpeed - t.baseSpeed;
        t.z += relSpeed * simDt;
        t.rig.root.position.z = t.z;
        t.rig.root.position.x = t.x;
        for (const w of t.rig.wheels) {
          w.rotation.x -= t.baseSpeed * simDt * 2.2;
        }

        if (checkCollision && !this.pendingGameOver) {
          const dx = Math.abs(this.playerX - t.x);
          const dz = Math.abs(0 - t.z);
          const hitW = playerHalfW + t.rig.halfWidth - 0.16;
          const hitL = playerHalfL + t.rig.halfLength - 0.25;

          if (dx < hitW && dz < hitL && this.invulnTimer <= 0) {
            const sideDir = t.x >= this.playerX ? 1 : -1;
            const midX = (this.playerX + t.x) * 0.5;
            const midZ = t.z * 0.5;
            this.triggerCrash(t, midX, midZ, sideDir);
          } else if (
            !t.nearMissed &&
            t.z > t.rig.halfLength + 1.0 &&
            t.z < t.rig.halfLength + 5.5 &&
            dx < hitW + 1.05 &&
            this.speed > 26
          ) {
            t.nearMissed = true;
            this.nearMissCount += 1;
            this.score += 120;
            this.nitro = Math.min(100, this.nitro + 18);
            this.lastBonusText = 'करीब से! +120';
            this.lastBonusId += 1;
            this.bonusTimer = 1.15;
            this.audio.playNearMiss();
          }
        }
      }

      if (t.z > 38) {
        this.scene.remove(t.rig.root);
        this.traffic.splice(i, 1);
      }
    }
  }

  private updateParticles(simDt: number) {
    for (const p of this.debrisPool) {
      if (!p.active) continue;
      p.life += simDt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vy -= (p.isSpark ? 14 : 18) * simDt;
      p.mesh.position.x += p.vx * simDt;
      p.mesh.position.y += p.vy * simDt;
      p.mesh.position.z += p.vz * simDt;
      if (p.mesh.position.y < 0.08) {
        p.mesh.position.y = 0.08;
        p.vy = -p.vy * 0.42;
        p.vx *= 0.78;
        p.vz *= 0.78;
      }
      p.mesh.rotation.x += p.rx * simDt;
      p.mesh.rotation.y += p.ry * simDt;
      p.mesh.rotation.z += p.rz * simDt;
    }

    for (const s of this.smokePool) {
      if (!s.active) continue;
      s.life += simDt;
      if (s.life >= s.maxLife) {
        s.active = false;
        s.sprite.visible = false;
        continue;
      }
      const prog = s.life / s.maxLife;
      s.sprite.position.x += s.vx * simDt;
      s.sprite.position.y += s.vy * simDt;
      s.sprite.position.z += s.vz * simDt;
      s.sprite.scale.setScalar(s.baseScale * (0.65 + prog * 2.2));
      const mat = s.sprite.material as THREE.SpriteMaterial;
      mat.opacity = Math.max(0, (1 - prog) * s.maxOpacity);
    }
  }

  private updateCamera(realDt: number, nitroActive: boolean) {
    const inSlowMo = this.slowMoTimer > 0.15;

    if (inSlowMo) {
      const orbitDrift = (1 - this.slowMoTimer / Math.max(this.slowMoDuration, 0.1)) * 0.75;
      const angle = this.crashCamAngle + orbitDrift * this.crashSide * 0.35;
      const dist = 7.6;
      _desiredPos.set(
        this.playerX + Math.sin(angle) * dist,
        2.15 + Math.sin(orbitDrift * Math.PI) * 0.9,
        Math.cos(angle) * dist
      );
      _desiredTarget.set(this.playerX * 0.9, 0.95 + this.playerY * 0.6, -1.2);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 50, 5.5, realDt);
    } else if (this.cameraMode === 'hood') {
      _desiredPos.set(this.playerX, 1.38 + this.playerY, -0.75);
      _desiredTarget.set(this.playerX + this.playerVx * 0.12, 1.05, -24);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, nitroActive ? 82 : 68 + this.speed * 0.12, 4.5, realDt);
    } else if (this.cameraMode === 'close') {
      _desiredPos.set(this.playerX * 0.94, 2.55 + this.playerY * 0.35, 6.2);
      _desiredTarget.set(this.playerX * 0.9, 1.1, -12);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, nitroActive ? 78 : 64 + this.speed * 0.1, 4.5, realDt);
    } else {
      _desiredPos.set(this.playerX * 0.88, 3.85 + this.playerY * 0.3, 8.9);
      _desiredTarget.set(this.playerX * 0.85, 1.15, -14);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, nitroActive ? 76 : 62 + this.speed * 0.11, 4.5, realDt);
    }

    const followLambda = inSlowMo ? 6.5 : this.cameraMode === 'hood' ? 24 : 9.0;
    _camPos.lerp(_desiredPos, 1 - Math.exp(-followLambda * realDt));
    _camTarget.lerp(_desiredTarget, 1 - Math.exp(-followLambda * realDt));

    this.camera.position.copy(_camPos);

    if (this.shakeAmp > 0.005 && !this.reducedMotion) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeAmp;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeAmp * 0.75;
    }

    this.camera.lookAt(_camTarget);
    if (inSlowMo) {
      this.camera.rotateZ(this.crashSide * 0.07);
    } else {
      const steerTilt = this.playerVx * 0.0028;
      this.camera.rotateZ(steerTilt);
    }
    this.camera.updateProjectionMatrix();
  }

  private emitHud() {
    const slowMoFactor = THREE.MathUtils.clamp((1 - this.timeScale) / 0.85, 0, 1);
    const discoveredCount = this.exploreWorld
      ? this.exploreWorld.beacons.filter((b) => b.discovered).length
      : 0;
    this.onHud({
      phase: this.phase,
      gameMode: this.gameMode,
      speedKmh: Math.round(this.speed * 3.6),
      distanceM: Math.floor(this.distance),
      score: Math.floor(this.score),
      bestScore: Math.max(this.bestScore, Math.floor(this.score)),
      nitro: Math.round(this.nitro),
      lives: this.lives,
      maxLives: MAX_LIVES,
      crashCount: this.crashCount,
      nearMissCount: this.nearMissCount,
      discoveredCount,
      totalLandmarks: EXPLORE_LANDMARKS.length,
      exploreMap:
        this.gameMode === 'explore' && this.exploreWorld
          ? {
              playerX: this.playerX,
              playerZ: this.playerZ,
              heading: this.playerHeading,
              mapRadius: EXPLORE_BOUNDARY + 6,
              landmarks: this.exploreWorld.getPins(),
              aiCars: this.exploreAiCars.map((a) => ({
                x: a.rig.root.position.x,
                z: a.rig.root.position.z,
              })),
            }
          : null,
      slowMoActive: this.slowMoTimer > 0.1 || this.hitstopTimer > 0,
      slowMoFactor,
      crashFlash: this.crashFlash,
      timeScale: this.timeScale,
      cameraMode: this.cameraMode,
      muted: this.audio.isMuted(),
      lastBonusText: this.lastBonusText,
      lastBonusId: this.lastBonusId,
      speedBoostActive: this.input.nitro && this.nitro > 4 && this.slowMoTimer <= 0,
      crashLabel: this.crashLabel,
      paused: this.paused,
      webglUnavailable: this.webglUnavailable,
      graphics: { ...this.graphics },
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('pointermove', this.handleCanvasPointerMove);
    window.removeEventListener('pointerup', this.handleCanvasPointerUp);
    window.removeEventListener('pointercancel', this.handleCanvasPointerUp);
    this.renderer?.domElement.removeEventListener('pointerdown', this.handleCanvasPointerDown);
    this.exploreWorld?.dispose();
    this.audio.dispose();
    this.postFX?.dispose();

    if (this.renderer) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
      this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
      this.scene?.traverse((obj) => {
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
      this.roadPBR?.dispose();
      this.groundPBR?.dispose();
      this.rumblePBR?.dispose();
      this.carbonMaps?.normalMap.dispose();
      this.carbonMaps?.roughnessMap.dispose();
      this.rockMaps?.normalMap.dispose();
      this.rockMaps?.roughnessMap.dispose();
      this.shadowTex?.dispose();
      this.smokeTex?.dispose();
      this.snowTex?.dispose();
      this.sakuraPetalTex?.dispose();
      this.snowGroundTex?.dispose();
      this.japanGroundTex?.dispose();
      this.roadSnowTex?.dispose();
      this.carTextures?.dispose();
      this.skyTex?.dispose();
      this.envRT?.dispose();
      this.pmremGenerator?.dispose();
      this.renderer.dispose();
    }
  }
}
