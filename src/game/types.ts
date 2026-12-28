export type GamePhase = 'title' | 'playing' | 'gameover';

export type GameMode = 'explore' | 'race';

export type CameraMode = 'chase' | 'close' | 'hood';

export interface ExploreLandmarkPin {
  id: string;
  label: string;
  x: number;
  z: number;
  discovered: boolean;
}

export interface ExploreMapSnapshot {
  playerX: number;
  playerZ: number;
  heading: number; // radians; 0 = facing -Z (North)
  mapRadius: number;
  landmarks: ExploreLandmarkPin[];
  aiCars: Array<{ x: number; z: number }>;
}

export interface CarColorOption {
  id: string;
  label: string;
  hex: number;
  css: string;
  accentHex: number;
}

export const CAR_COLORS: CarColorOption[] = [
  { id: 'vermilion', label: 'लाल', hex: 0xdc2626, css: '#dc2626', accentHex: 0xfef08a },
  { id: 'cobalt', label: 'नीला', hex: 0x0284c7, css: '#0284c7', accentHex: 0x38bdf8 },
  { id: 'amber', label: 'पीला', hex: 0xf59e0b, css: '#f59e0b', accentHex: 0x1e293b },
  { id: 'emerald', label: 'हरा', hex: 0x10b981, css: '#10b981', accentHex: 0x0f172a },
];

export interface InputState {
  left: boolean;
  right: boolean;
  gas: boolean;
  brake: boolean;
  nitro: boolean;
}

export type MapPreset = 'japan' | 'alpine';

export type SkyPreset = 'sunset' | 'dawn' | 'day' | 'night';

export type ColorGradePreset = 'cinema' | 'sunset' | 'vintage' | 'cool' | 'natural';

export interface GraphicsSettings {
  mapPreset: MapPreset;
  skyPreset: SkyPreset;
  colorGrade: ColorGradePreset;
  motionBlur: boolean;
  particles: boolean;
  snow: boolean;
  shiftShadows: boolean;
  sunAngle: number; // 0..1 shifts sun across the horizon arc
  normalDetail: number; // 0..1.5
  aoIntensity: number; // 0..1.2
}

export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  mapPreset: 'japan',
  skyPreset: 'sunset',
  colorGrade: 'cinema',
  motionBlur: true,
  particles: true,
  snow: false,
  shiftShadows: true,
  sunAngle: 0.34,
  normalDetail: 1.0,
  aoIntensity: 0.9,
};

export interface HudSnapshot {
  phase: GamePhase;
  gameMode: GameMode;
  speedKmh: number;
  distanceM: number;
  score: number;
  bestScore: number;
  nitro: number; // 0..100
  lives: number;
  maxLives: number;
  crashCount: number;
  nearMissCount: number;
  discoveredCount: number;
  totalLandmarks: number;
  exploreMap: ExploreMapSnapshot | null;
  slowMoActive: boolean;
  slowMoFactor: number; // 0..1 where 1 = max slow-mo visual intensity
  crashFlash: number; // 0..1
  timeScale: number;
  cameraMode: CameraMode;
  muted: boolean;
  lastBonusText: string | null;
  lastBonusId: number;
  speedBoostActive: boolean;
  crashLabel: string | null;
  paused: boolean;
  webglUnavailable: boolean;
  graphics: GraphicsSettings;
}

export const ROAD_WIDTH = 16.4;
export const LANE_COUNT = 4;
export const LANE_WIDTH = ROAD_WIDTH / LANE_COUNT; // 4.1
export const LANE_CENTERS = [
  -1.5 * LANE_WIDTH, // -6.15
  -0.5 * LANE_WIDTH, // -2.05
  0.5 * LANE_WIDTH,  // +2.05
  1.5 * LANE_WIDTH,  // +6.15
];
export const GUARDRAIL_HALF_X = ROAD_WIDTH / 2 + 0.85; // 9.05
