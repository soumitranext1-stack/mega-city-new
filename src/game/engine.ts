import * as THREE from 'three';
import { ProceduralAudio } from './audio';
import {
  CAMERA_CONFIG,
  type CircleCollider,
  type GamePhase,
  type LandmarkDef,
  PLAYER_CONFIG,
  QUALITY_PROFILES,
  type QualityPreset,
  type ResolvedQuality,
  WORLD_CONFIG,
} from './config';
import {
  canCraftProduct,
  completeCraftProduct,
  type CraftState,
  createInitialCraftState,
  ECONOMY_CONFIG,
  fulfillContract,
  gatherOak,
  gatherSteel,
  getCraftDuration,
  parseCraftState,
  type ProductId,
  PRODUCTS,
  purchaseUpgrade,
  sellProduct,
  type TimeOfDay,
  type UpgradeId,
  UPGRADES,
} from './economy';
import { createCityMaterials, type CityMaterials } from './materials';
import { ParticlePool } from './particles';
import { CharacterAnimator } from './player/animations';
import {
  buildHumanoidCharacter,
  type HumanoidRig,
  NPC_PRESETS,
  PLAYER_APPEARANCE,
} from './player/character';
import { PlayerController } from './player/controller';
import {
  ANIME_NPC_PALETTES,
  type AnimeAssetPack,
  createAnimeCharacterInstance,
  type GlbCharacterHandle,
  loadAnimeAssetPack,
} from './player/glbCharacter';
import {
  dampValue,
  findDistrictAt,
  findNearestLandmark,
  resolveQualityPreset,
  stepNpcWithAvoidance,
  type TrafficObstacle,
  yawToCompassLabel,
} from './rules';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { buildMegaCity, type CityWorld } from './world/cityBuilder';
import { createSurfaceWalkEffects, type SurfaceWalkEffects } from './world/surfaceWalkEffects';
import { CITY_SPAWN, DISTRICTS, LANDMARKS, PEDESTRIAN_PATHS } from './world/districts';
import {
  applyRealPbrTextures,
  type ExternalAssetPack,
  loadExternalPropModels,
  loadNatureModels,
  loadUrbanHdri,
  type NatureAssetPack,
} from './world/externalAssets';
import { createFilmPipeline, type FilmPipeline } from './postprocessing';
import { TrafficSystem } from './world/traffic';
import { installPcssShadows, updateFoliageSunUniforms } from './world/snow';
import { createCarReflectionProbe, type CarReflectionProbe } from './world/supercar';
import { createVolumetricAtmosphere, type VolumetricAtmosphere } from './world/volumetricLight';
import { type WheelEmitterState, WheelSnowSystem } from './world/wheelSnowParticles';
import {
  blendWeatherParams,
  computeEffectiveFogDensity,
  computeFpsValue,
  computeLightningFlash,
  cycleWeatherMode as stepWeatherMode,
  DEFAULT_GRAPHICS_SETTINGS,
  getWeatherDuration,
  GRAPHICS_STORAGE_KEY,
  type GraphicsSettings,
  parseGraphicsSettings,
  pickNextWeather,
  WEATHER_PRESETS,
  type WeatherMode,
  type WeatherPresetNumeric,
  type WeatherType,
} from './weather';
import {
  createWeatherParticleSystem,
  type WeatherParticleSystem,
} from './world/weatherSystem';
import { createAlpineZone, type AlpineZoneHandle } from './world/alpineZone';
import {
  createInfiniteChunkStreamer,
  type InfiniteChunkStreamer,
} from './world/infiniteChunks';
import { ALPINE_CONFIG, sampleAlpineHeight } from './world/alpineMath';

export interface HudSnapshot {
  phase: GamePhase;
  districtName: string;
  districtShort: string;
  districtAccent: string;
  compass: string;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  speed: number;
  running: boolean;
  nearbyLandmark: LandmarkDef | null;
  activeChunks: number;
  resolvedQuality: ResolvedQuality;
  qualityPreset: QualityPreset;
  muted: boolean;
  isSoftwareGl: boolean;
  webglLost: boolean;
  craftState: CraftState;
  isCrafting: boolean;
  craftingProductId: ProductId;
  craftProgress: number;
  timeOfDay: TimeOfDay;
  toastMessage: string | null;
  graphicsSettings: GraphicsSettings;
  activeWeather: WeatherType;
  fps: number;
  effectiveFogDensity: number;
  chunkX: number;
  chunkZ: number;
  streamedAlpineChunks: number;
  distanceMeters: number;
  inAlpineZone: boolean;
}

interface TimeOfDayPalette {
  skyTop: number;
  skyHorizon: number;
  sunColor: number;
  sunIntensity: number;
  sunOffset: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  lampGlow: number;
  headlightGlow: number;
  windowGlow: number;
  envIntensity: number;
}

const TIME_PALETTES: Record<TimeOfDay, TimeOfDayPalette> = {
  morning: {
    skyTop: WORLD_CONFIG.skyZenithHex,
    skyHorizon: WORLD_CONFIG.skyHorizonHex,
    sunColor: WORLD_CONFIG.sunColorHex,
    sunIntensity: 2.22,
    sunOffset: [42, 68, 46],
    hemiSky: WORLD_CONFIG.hemiSkyHex,
    hemiGround: WORLD_CONFIG.hemiGroundHex,
    hemiIntensity: 0.5,
    rimColor: 0xb7d4f0,
    rimIntensity: 0.42,
    lampGlow: 0.9,
    headlightGlow: 1.0,
    windowGlow: 0.0,
    envIntensity: 0.85,
  },
  golden: {
    skyTop: 0x1c4da8,
    skyHorizon: 0xf4a39a,
    sunColor: 0xffaa68,
    sunIntensity: 2.85,
    sunOffset: [42, 16, -92], // Low warm sun glowing visibly past Meridian Tower ahead!
    hemiSky: 0x7cb0ff, // Cool blue sky fill so shadows are cool blue, NEVER black!
    hemiGround: 0x5c759e, // Cool blue-slate ground bounce
    hemiIntensity: 1.02,
    rimColor: 0xf8b0cb,
    rimIntensity: 0.45,
    lampGlow: 2.2,
    headlightGlow: 2.5,
    windowGlow: 0.56,
    envIntensity: 1.25,
  },
  dusk: {
    skyTop: 0x0e192f,
    skyHorizon: 0x354363,
    sunColor: 0xa4b8db,
    sunIntensity: 0.44,
    sunOffset: [-68, 24, -32],
    hemiSky: 0x283a61,
    hemiGround: 0x2a354d,
    hemiIntensity: 0.36,
    rimColor: 0x5c80b8,
    rimIntensity: 0.46,
    lampGlow: 4.5,
    headlightGlow: 4.2,
    windowGlow: 1.45,
    envIntensity: 0.38,
  },
};

const TIME_ORDER: readonly TimeOfDay[] = ['morning', 'golden', 'dusk'];
const _targetColor = new THREE.Color();
const _targetVec = new THREE.Vector3();

interface PedestrianAgent {
  anchor: THREE.Group;
  rig: HumanoidRig;
  anime: GlbCharacterHandle | null;
  animator: CharacterAnimator;
  path: ReadonlyArray<{ x: number; z: number }>;
  segIdx: number;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  waitTimer: number;
  movedSpeed: number;
  speed: number;
  animAccum: number;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/** Creates a procedural evening sky dome: low warm sun ahead, blue zenith, pink clouds. */
function createSkyDome(): {
  mesh: THREE.Mesh;
  uniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uTime: { value: number };
    uEveningAmount: { value: number };
    uCloudBoost: { value: number };
    uOvercast: { value: number };
    uFlash: { value: number };
  };
} {
  const geo = new THREE.SphereGeometry(740, 32, 20);
  const eveningPal = TIME_PALETTES.golden;
  const uniforms = {
    uTopColor: { value: new THREE.Color(eveningPal.skyTop) },
    uHorizonColor: { value: new THREE.Color(eveningPal.skyHorizon) },
    uSunDir: { value: new THREE.Vector3(...eveningPal.sunOffset).normalize() },
    uTime: { value: 0 },
    uEveningAmount: { value: 1.0 },
    uCloudBoost: { value: 0.0 },
    uOvercast: { value: 0.0 },
    uFlash: { value: 0.0 },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uEveningAmount;
      uniform float uCloudBoost;
      uniform float uOvercast;
      uniform float uFlash;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);

        // Rich blue zenith descending into warm peach-pink evening horizon
        vec3 midBand = mix(uHorizonColor, vec3(0.42, 0.54, 0.80), uEveningAmount * 0.45);
        vec3 col = mix(uHorizonColor, midBand, smoothstep(0.0, 0.22, h));
        col = mix(col, uTopColor, smoothstep(0.16, 0.82, h));

        // Ground bounce reflection below horizon (soft blue-grey snowy floor for PMREM!)
        if (dir.y < 0.0) {
          vec3 groundBounce = mix(vec3(0.32, 0.38, 0.48), vec3(0.48, 0.56, 0.72), clamp(-dir.y * 2.0, 0.0, 1.0));
          col = mix(uHorizonColor * 0.78, groundBounce, smoothstep(0.0, -0.35, dir.y));
        }

        // Low warm evening sun ahead & radiant Mie scattering halo (softened by overcast weather)
        float sunAmt = max(dot(dir, uSunDir), 0.0);
        float sunVis = 1.0 - clamp(uOvercast * 0.85, 0.0, 0.88);
        vec3 warmHalo = mix(vec3(1.0, 0.90, 0.76), vec3(1.0, 0.62, 0.34), uEveningAmount);
        col += warmHalo * pow(sunAmt, 5.5) * (0.28 + 0.38 * uEveningAmount) * sunVis;
        col += vec3(1.0, 0.82, 0.58) * pow(sunAmt, 24.0) * (0.45 + 0.55 * uEveningAmount) * sunVis;
        col += vec3(1.0, 0.96, 0.88) * smoothstep(0.9965, 0.9993, sunAmt) * 1.45 * sunVis;

        // Lush drifting pink & rose-gold evening clouds above the horizon (thickens in rain/snow/storm)
        if (dir.y > 0.015) {
          vec2 uv = dir.xz / (dir.y + 0.20) * 1.25 + vec2(uTime * (0.008 + uCloudBoost * 0.022), uTime * 0.003);
          float n = fbm(uv);
          float nDetail = fbm(uv * 2.1 + vec2(4.7, -2.3));
          float cloudDensity = n * 0.72 + nDetail * 0.28 + uCloudBoost * 0.24;
          float cloudMask = smoothstep(0.40 - uCloudBoost * 0.16, 0.72 - uCloudBoost * 0.10, cloudDensity) * smoothstep(0.015, 0.16, dir.y) * smoothstep(0.98, 0.45, dir.y);

          // Sunlit rose-peach edges vs soft lavender-pink undersides (or moody slate-grey in storm)
          float rim = smoothstep(0.38, 0.78, cloudDensity) * (0.45 + 0.55 * pow(sunAmt, 2.0));
          vec3 dayShadow = vec3(0.82, 0.87, 0.94);
          vec3 dayLit = vec3(0.99, 0.97, 0.95);
          vec3 eveShadow = vec3(0.68, 0.52, 0.72); // cool lilac-rose underside
          vec3 eveLit = mix(vec3(0.98, 0.66, 0.74), vec3(1.0, 0.82, 0.66), pow(sunAmt, 1.8)); // pink -> peach gold

          vec3 cloudShade = mix(dayShadow, eveShadow, uEveningAmount);
          vec3 cloudBright = mix(dayLit, eveLit, uEveningAmount);
          vec3 stormShade = mix(uHorizonColor * 0.52, uTopColor * 0.68, 0.45);
          vec3 stormBright = mix(uHorizonColor * 0.95, vec3(0.62, 0.69, 0.78), 0.5);
          cloudShade = mix(cloudShade, stormShade, uOvercast);
          cloudBright = mix(cloudBright, stormBright, uOvercast);
          vec3 cloudCol = mix(cloudShade, cloudBright, clamp(rim, 0.0, 1.0));
          col = mix(col, cloudCol, clamp(cloudMask * (0.68 + 0.16 * uEveningAmount + uCloudBoost * 0.25), 0.0, 0.94));
        }

        // Brief storm lightning illumination across upper sky & cloud deck
        if (uFlash > 0.001) {
          col += vec3(0.76, 0.84, 1.0) * uFlash * (0.45 + 0.55 * smoothstep(0.0, 0.5, dir.y));
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return { mesh: new THREE.Mesh(geo, mat), uniforms };
}

export class MegaCityEngine {
  private container: HTMLElement;
  private onHudUpdate: (snap: HudSnapshot) => void;
  private onInteractLandmark: (landmark: LandmarkDef) => void;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private fog: THREE.FogExp2;
  private textures: ProceduralTextureSet;
  private mats: CityMaterials;
  private city: CityWorld;
  private alpineZone: AlpineZoneHandle;
  private surfaceEffects: SurfaceWalkEffects;
  private infiniteChunks: InfiniteChunkStreamer;
  private traffic: TrafficSystem;
  private particles: ParticlePool;
  private wheelSnow: WheelSnowSystem;
  private wheelBuf: WheelEmitterState[] = [];
  private volumetrics: VolumetricAtmosphere;
  private weatherParticles: WeatherParticleSystem;
  private filmPipeline: FilmPipeline;
  private carProbe: CarReflectionProbe;
  private sharpFocusVec = new THREE.Vector3();
  private playerRoot = new THREE.Group();
  private playerRig: HumanoidRig;
  private animePack: AnimeAssetPack | null = null;
  private glbPlayer: GlbCharacterHandle | null = null;
  private playerAnim = new CharacterAnimator();
  private controller = new PlayerController();
  private pedestrians: PedestrianAgent[] = [];
  private npcColliders: CircleCollider[] = [];
  private otherNpcBuf: CircleCollider[] = [];
  private trafficObstacles: TrafficObstacle[] = [];
  private playerObstacle: TrafficObstacle = { x: 0, z: 0, radius: PLAYER_CONFIG.radius };
  private playerCircle: CircleCollider = { x: 0, z: 0, r: PLAYER_CONFIG.radius };
  private audio = new ProceduralAudio();
  private envRT: THREE.WebGLRenderTarget;
  private urbanHdriRT: THREE.WebGLRenderTarget | null = null;
  private skyEnvRT: THREE.WebGLRenderTarget | null = null;
  private externalPack: ExternalAssetPack | null = null;
  private naturePack: NatureAssetPack | null = null;
  private disposeRealTextures: (() => void) | null = null;
  private skyDome: THREE.Mesh;
  private skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uTime: { value: number };
    uEveningAmount: { value: number };
    uCloudBoost: { value: number };
    uOvercast: { value: number };
    uFlash: { value: number };
  };
  private beaconRing: THREE.Mesh;
  private contractBeacon: THREE.Mesh;

  private phase: GamePhase = 'title';
  private qualityPreset: QualityPreset = 'auto';
  private resolvedQuality: ResolvedQuality = 'balanced';
  private readonly isSoftwareGl: boolean;
  private readonly isTouchDevice: boolean;
  private readonly reducedMotion: boolean;
  private webglLost = false;
  private disposed = false;

  private craftState: CraftState;
  private graphicsSettings: GraphicsSettings;
  private fromWeather: WeatherType = 'clear';
  private targetWeather: WeatherType = 'clear';
  private weatherBlend = 1;
  private weatherTimer = 42;
  private weatherParams: WeatherPresetNumeric = blendWeatherParams('clear', 'clear', 1);
  private lightningElapsed = 10;
  private lightningCooldown = 4.5;
  private lightningIntensity = 0;
  private weatherAudioTimer = 0;
  private effectiveFogDensity = 0.0019;
  private settingsDirty = false;
  private fpsSamples = new Float32Array(28);
  private fpsIdx = 0;
  private fpsCount = 0;
  private fpsWarmupSkipped = false;
  private currentFps = 0;
  private isCrafting = false;
  private craftingProductId: ProductId = 'stool';
  private craftElapsed = 0;
  private timeOfDay: TimeOfDay = 'golden';
  private lightingSettled = true;
  private shadowFrameCounter = 0;
  private lastShadowX = Number.NaN;
  private lastShadowZ = Number.NaN;
  private lastBeaconLandmarkId: string | null = null;
  private smoothedFrameMs = 16.7;
  private slowFrameDuration = 0;
  private dprThrottled = false;
  private mistTimer = 0;
  private toastMessage: string | null = null;
  private toastTimer = 0;

  private frameId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private hudEmitTimer = 0;
  private activeChunks = 0;
  private chunkX = 0;
  private chunkZ = 0;
  private streamedAlpineChunks = 0;
  private distanceMeters = 0;
  private resizeObserver: ResizeObserver;
  private onReady?: () => void;
  private readyFired = false;

  constructor(
    container: HTMLElement,
    opts: {
      autostart: boolean;
      initialView?: 'city' | 'alpine' | 'cabin';
      onHudUpdate: (snap: HudSnapshot) => void;
      onInteractLandmark: (landmark: LandmarkDef) => void;
      onReady?: () => void;
    },
  ) {
    this.container = container;
    this.onHudUpdate = opts.onHudUpdate;
    this.onInteractLandmark = opts.onInteractLandmark;
    this.onReady = opts.onReady;
    this.isSoftwareGl = detectSoftwareGl();
    this.isTouchDevice =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0);
    this.reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try {
      this.craftState = parseCraftState(
        typeof window !== 'undefined'
          ? window.localStorage.getItem(ECONOMY_CONFIG.saveStorageKey)
          : null,
      );
    } catch {
      this.craftState = createInitialCraftState();
    }
    try {
      this.graphicsSettings = parseGraphicsSettings(
        typeof window !== 'undefined'
          ? window.localStorage.getItem(GRAPHICS_STORAGE_KEY)
          : null,
      );
    } catch {
      this.graphicsSettings = { ...DEFAULT_GRAPHICS_SETTINGS };
    }
    if (this.graphicsSettings.weatherMode !== 'auto') {
      this.fromWeather = this.graphicsSettings.weatherMode;
      this.targetWeather = this.graphicsSettings.weatherMode;
    } else {
      this.fromWeather = 'clear';
      this.targetWeather = 'clear';
      this.weatherTimer = getWeatherDuration('clear', Math.random());
    }
    this.weatherParams = blendWeatherParams(this.fromWeather, this.targetWeather, 1);

    // 1. Renderer setup with ACESFilmic tone mapping and software-GL guard
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'megacity-canvas');
    container.appendChild(this.renderer.domElement);

    // 2. Scene, Evening Sky Dome, Horizon-Matched Fog & Same-Sky PMREM Reflections
    const initPal = TIME_PALETTES[this.timeOfDay];
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(initPal.skyHorizon);
    this.fog = new THREE.FogExp2(initPal.skyHorizon, 0.0028);
    this.scene.fog = this.fog;

    const sky = createSkyDome();
    this.skyDome = sky.mesh;
    this.skyUniforms = sky.uniforms;
    this.scene.add(this.skyDome);

    // Bake the EXACT evening sky dome (low warm sun ahead, blue above, pink clouds) into scene.environment
    // so car paint, glass skyscrapers, water, and icy 0.20 snow patches all reflect the exact same sky!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const skyEnvScene = new THREE.Scene();
    const skyEnvClone = new THREE.Mesh(this.skyDome.geometry, this.skyDome.material);
    skyEnvScene.add(skyEnvClone);
    this.skyEnvRT = pmrem.fromScene(skyEnvScene, 0);
    this.envRT = this.skyEnvRT;
    this.scene.environment = this.skyEnvRT.texture;
    this.scene.environmentIntensity = initPal.envIntensity;
    pmrem.dispose();

    // 3. Camera
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(
      CAMERA_CONFIG.fov,
      w / h,
      CAMERA_CONFIG.near,
      CAMERA_CONFIG.far,
    );
    this.renderer.setSize(w, h, false);

    // 4. Evening Sky Lighting Rig (Low warm sun ahead + Blue light from above + Soft blue-grey bounce)
    this.hemiLight = new THREE.HemisphereLight(
      initPal.hemiSky,
      initPal.hemiGround,
      initPal.hemiIntensity,
    );
    this.hemiLight.position.set(0, 120, 0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(initPal.sunColor, initPal.sunIntensity);
    this.sunLight.position.set(initPal.sunOffset[0], initPal.sunOffset[1], initPal.sunOffset[2]);
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.028;
    this.sunLight.shadow.radius = 1.5;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(initPal.rimColor, initPal.rimIntensity);
    this.rimLight.position.set(-48, 38, 62);
    this.scene.add(this.rimLight);

    // 5. Upgrade shadow chunk to contact-hardening PCSS (Prompt 6) BEFORE creating materials
    installPcssShadows();

    // Procedural PBR textures & shared materials
    const maxAniso = this.isSoftwareGl
      ? 1
      : Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.textures = createProceduralTextures(maxAniso);
    this.mats = createCityMaterials(this.textures, this.isSoftwareGl);

    // 6. Build Chunk-Streamed 6-District City (includes frozen mirror lake, SSS snowbanks & hero supercars)
    this.city = buildMegaCity(this.mats, maxAniso, this.isSoftwareGl);
    this.scene.add(this.city.root);

    // 6a. Live CubeCamera reflection probe mirroring city buildings, sky & traffic onto hero supercars
    this.carProbe = createCarReflectionProbe(
      this.isSoftwareGl,
      this.renderer.capabilities.isWebGL2,
    );
    if (this.carProbe.envMap) {
      for (const m of this.city.heroSupercars.reflectiveMaterials) {
        m.envMap = this.carProbe.envMap;
        m.needsUpdate = true;
      }
    }

    // 6b. Build Hero Alpine Vista (512×512 ridged peaks, vertical cliff, waterfall, planar lake,
    // cabin + glowing orange windows/lamps, 25-ring alpha-cut spruce trees, 10k+ grass tufts, mist)
    this.alpineZone = createAlpineZone({
      isSoftwareGl: this.isSoftwareGl,
      maxAnisotropy: maxAniso,
    });
    this.scene.add(this.alpineZone.group);

    // 6c. Build Infinite Procedural Chunk Streamer ("Chalte rhao, duniya khatam nahi hogi!")
    this.infiniteChunks = createInfiniteChunkStreamer({
      sharedGroundMat: this.alpineZone.groundMat,
      isSoftwareGl: this.isSoftwareGl,
    });
    this.scene.add(this.infiniteChunks.root);

    this.surfaceEffects = createSurfaceWalkEffects();
    this.scene.add(this.surfaceEffects.group);

    // 7. Traffic Pool, Wheel Snow Spray (Prompt 9), Volumetric Haze/Shafts (Prompt 10) & Particle Pool
    this.traffic = new TrafficSystem(this.mats, 22);
    this.scene.add(this.traffic.group);

    this.wheelSnow = new WheelSnowSystem(2400, 180);
    this.scene.add(this.wheelSnow.group);
    this.wheelSnow.prewarm(this.traffic.getWheelStates(this.wheelBuf));

    this.volumetrics = createVolumetricAtmosphere();
    this.scene.add(this.volumetrics.group);

    this.weatherParticles = createWeatherParticleSystem(1600, 1200);
    this.scene.add(this.weatherParticles.group);

    this.particles = new ParticlePool(96);
    this.scene.add(this.particles.mesh);

    // Film post-processing pipeline: Bloom + Velocity Motion Blur + Film Color Grade (Prompts 11 & 12)
    this.filmPipeline = createFilmPipeline(this.renderer, this.scene, this.camera, w, h);
    this.filmPipeline.bloomPass.strength = this.graphicsSettings.bloomStrength;

    // 8. Grounded Landmark Beacon Ring & Rotating Active Contract Diamond
    const ringGeo = new THREE.RingGeometry(1.05, 1.32, 32);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xd4822a,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.beaconRing = new THREE.Mesh(ringGeo, ringMat);
    this.beaconRing.position.set(LANDMARKS[0].x, WORLD_CONFIG.sidewalkHeight + 0.03, LANDMARKS[0].z);
    this.scene.add(this.beaconRing);

    const diamondGeo = new THREE.OctahedronGeometry(0.85, 0);
    const diamondMat = new THREE.MeshStandardMaterial({
      color: 0xf4c462,
      emissive: 0xc9821d,
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.65,
    });
    this.contractBeacon = new THREE.Mesh(diamondGeo, diamondMat);
    this.scene.add(this.contractBeacon);
    this.syncContractBeaconPosition(0);

    // Tower dusk emissiveMaps carry their own warm amber & cool office pane tints
    this.mats.glassTowerCool.emissive.setHex(0xffffff);
    this.mats.glassTowerWarm.emissive.setHex(0xffffff);
    this.mats.glassTowerBronze.emissive.setHex(0xffffff);
    this.mats.glassTowerCool.emissiveIntensity = 0;
    this.mats.glassTowerWarm.emissiveIntensity = 0;
    this.mats.glassTowerBronze.emissiveIntensity = 0;

    // 9. Articulated Player Character (instant procedural fallback + async CC0 anime swap)
    this.playerRig = buildHumanoidCharacter(this.mats, PLAYER_APPEARANCE);
    this.playerRoot.add(this.playerRig.root);
    this.scene.add(this.playerRoot);
    const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const viewParam = urlParams?.get('view');
    if (viewParam === 'road') {
      // Clear close-up vista framing parked blue sedan (40,2), plowed snowbanks (50), and glossy tyre tracks (52.9) looking toward low evening sun
      this.controller.reset(46.8, 12.5, 0.14);
      this.controller.camYaw = 0.08;
      this.controller.camPitch = 0.28;
    } else if (viewParam === 'lake') {
      // Low grazing shoreline angle straight across the frozen mirror lake (25.5, -10.5) toward Meridian/Apex towers & evening sun
      this.controller.reset(24.5, -3.2, -0.12);
      this.controller.camYaw = -0.14;
      this.controller.camPitch = 0.15;
    } else {
      this.controller.reset(CITY_SPAWN.x, CITY_SPAWN.z, CITY_SPAWN.yaw);
    }
    this.playerRoot.position.set(this.controller.x, this.controller.y, this.controller.z);
    this.playerRoot.rotation.y = this.controller.yaw;

    // 10. Sidewalk NPC Pedestrians
    this.spawnPedestrians();

    // Load CC0 VRoid anime cast + retargeted Mixamo locomotion once and apply to player & all NPCs
    void loadAnimeAssetPack()
      .then((pack) => {
        if (this.disposed) {
          pack.dispose();
          return;
        }
        this.animePack = pack;

        // Player: handsome anime protagonist (HairSample_Male)
        const hero = createAnimeCharacterInstance(pack, this.mats, {
          kind: 'hero',
          isPlayer: true,
        });
        this.glbPlayer = hero;
        this.playerRoot.add(hero.root);
        this.playerRig.root.visible = false;

        // Replace all city pedestrians with matching diverse anime citizens
        for (let i = 0; i < this.pedestrians.length; i++) {
          const p = this.pedestrians[i];
          const spec = ANIME_NPC_PALETTES[i % ANIME_NPC_PALETTES.length];
          const npc = createAnimeCharacterInstance(pack, this.mats, {
            kind: spec.kind,
            isPlayer: false,
            tint: spec.tint,
            initialPhase: (i * 0.29) % 1,
          });
          p.anime = npc;
          p.anchor.add(npc.root);
          p.rig.root.visible = false;
        }

        if (this.renderer.shadowMap.enabled) {
          this.renderer.shadowMap.needsUpdate = true;
        }
      })
      .catch(() => {
        // Keep upgraded procedural rigs if anime assets fail to load
      });

    // Load real CC0 Poly Haven HDRI for morning daylight mode ONLY — never overwrite the evening sky PMREM!
    void loadUrbanHdri(this.renderer).then((hdriRT) => {
      if (!hdriRT) return;
      if (this.disposed) {
        hdriRT.dispose();
        return;
      }
      this.urbanHdriRT = hdriRT;
      if (this.timeOfDay === 'morning') {
        this.scene.environment = hdriRT.texture;
      }
    });

    void applyRealPbrTextures(this.mats, maxAniso).then((disposeFn) => {
      if (this.disposed) {
        disposeFn();
        return;
      }
      this.disposeRealTextures = disposeFn;
      this.city.syncLawnTextures();
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    });

    void loadExternalPropModels(maxAniso, this.isSoftwareGl).then((pack) => {
      if (this.disposed) {
        pack.dispose();
        return;
      }
      this.externalPack = pack;
      this.city.populateExternalProps(pack, this.renderer);
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    });

    void loadNatureModels(maxAniso, this.isSoftwareGl).then((pack) => {
      if (this.disposed) {
        pack.dispose();
        return;
      }
      this.naturePack = pack;
      this.city.populateNatureAssets(this.renderer, pack);
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    });

    void this.city.foliageBank.loadPhotorealAssets(this.renderer, maxAniso).then(() => {
      if (this.disposed) return;
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    });

    // 11. Apply quality profile (let visible meshes compile lazily so Frame 1 shows much faster!)
    this.applyQualityPreset('auto');

    // 12. Bind DOM listeners & ResizeObserver
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.bindEvents();

    // 13. Set initial state (Title Live-World Tour or ?autostart=1) & snap evening lighting/glows
    if (opts.initialView === 'alpine') {
      const ov = this.alpineZone.overlookSpawn;
      this.controller.reset(ov.x, ov.z, ov.yaw);
      this.controller.y = Math.max(ALPINE_CONFIG.waterLevel + 0.25, sampleAlpineHeight(ov.x, ov.z).height);
      this.controller.camYaw = ov.camYaw;
      this.controller.camPitch = ov.camPitch;
      this.controller.camDist = 9.0;
      this.playerRoot.position.set(this.controller.x, this.controller.y, this.controller.z);
      this.playerRoot.rotation.y = this.controller.yaw;
      const stats = this.infiniteChunks.update(this.controller.x, this.controller.z);
      this.chunkX = stats.chunkX;
      this.chunkZ = stats.chunkZ;
      this.streamedAlpineChunks = stats.activeChunks;
      this.distanceMeters = stats.distanceMeters;
    } else if (opts.initialView === 'cabin') {
      const cab = this.alpineZone.cabinInteriorSpawn;
      this.controller.reset(cab.x, cab.z, cab.yaw);
      this.controller.y = cab.y;
      this.controller.camYaw = cab.camYaw;
      this.controller.camPitch = cab.camPitch;
      this.controller.camDist = 1.85;
      this.playerRoot.position.set(cab.x, cab.y, cab.z);
      this.playerRoot.rotation.y = this.controller.yaw;
      const stats = this.infiniteChunks.update(this.controller.x, this.controller.z);
      this.chunkX = stats.chunkX;
      this.chunkZ = stats.chunkZ;
      this.streamedAlpineChunks = stats.activeChunks;
      this.distanceMeters = stats.distanceMeters;
    }
    this.applyTimeOfDayLighting(0.016, true);
    this.setPhase(opts.autostart ? 'playing' : 'title', false);
    this.controller.updateCamera(0.016, this.camera, true);
    if (this.phase === 'title') {
      this.updateTitleCamera(0);
    }
    this.emitHud();

    // 14. Start render loop
    this.lastTime = performance.now();
    this.tick();
  }

  private spawnPedestrians(): void {
    const total = 7;
    for (let i = 0; i < total; i++) {
      const preset = NPC_PRESETS[i % NPC_PRESETS.length];
      const path = PEDESTRIAN_PATHS[i % PEDESTRIAN_PATHS.length];
      const anchor = new THREE.Group();
      const rig = buildHumanoidCharacter(this.mats, preset);
      anchor.add(rig.root);
      const segIdx = i % path.length;
      const t = (i * 0.37) % 1;
      const a = path[segIdx];
      const b = path[(segIdx + 1) % path.length];
      const startX = a.x + (b.x - a.x) * t;
      const startZ = a.z + (b.z - a.z) * t;
      const startYaw = Math.atan2(b.x - a.x, b.z - a.z);
      anchor.position.set(startX, WORLD_CONFIG.sidewalkHeight, startZ);
      anchor.rotation.y = startYaw;
      this.scene.add(anchor);
      this.pedestrians.push({
        anchor,
        rig,
        anime: null,
        animator: new CharacterAnimator(),
        path,
        segIdx: (segIdx + 1) % path.length,
        x: startX,
        z: startZ,
        yaw: startYaw,
        radius: 0.42,
        waitTimer: 0,
        movedSpeed: 0,
        speed: 1.45 + (i % 4) * 0.22,
        animAccum: 0,
      });
    }
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.controller.handleKeyDown);
    window.addEventListener('keyup', this.controller.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.controller.handlePointerDown);
    window.addEventListener('pointermove', this.controller.handlePointerMove);
    window.addEventListener('pointerup', this.controller.handlePointerUp);
    canvas.addEventListener('wheel', this.controller.handleWheel, { passive: true });
    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  private handleWindowBlur = (): void => {
    this.controller.clearHeldInputs();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.controller.clearHeldInputs();
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.webglLost = true;
    this.emitHud();
  };

  private handleContextRestored = (): void => {
    this.webglLost = false;
    this.emitHud();
  };

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const profile = QUALITY_PROFILES[this.resolvedQuality];
    const dpr =
      this.isSoftwareGl || this.dprThrottled
        ? 1
        : Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.filmPipeline.setSize(w, h, dpr);
    if (this.phase === 'paused' && !this.webglLost) {
      this.filmPipeline.render();
    }
  }

  applyQualityPreset(preset: QualityPreset): void {
    this.qualityPreset = preset;
    this.resolvedQuality = resolveQualityPreset(preset, {
      isSoftwareGl: this.isSoftwareGl,
      isTouchDevice: this.isTouchDevice,
      hardwareCores: navigator.hardwareConcurrency || 4,
    });
    this.dprThrottled = false;
    this.slowFrameDuration = 0;
    this.smoothedFrameMs = 16.7;
    this.handleResize();

    const profile = QUALITY_PROFILES[this.resolvedQuality];
    const useShadows =
      profile.shadows && this.graphicsSettings.shadowsEnabled && !this.isSoftwareGl;
    this.renderer.shadowMap.enabled = useShadows;
    this.sunLight.castShadow = useShadows;
    if (useShadows) {
      this.sunLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      const d = profile.shadowFrustum;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.camera.near = 10;
      this.sunLight.shadow.camera.far = 220;
      this.sunLight.shadow.camera.updateProjectionMatrix();
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.lastShadowX = Number.NaN;
      this.lastShadowZ = Number.NaN;
      this.renderer.shadowMap.needsUpdate = true;
    }

    this.effectiveFogDensity = computeEffectiveFogDensity(
      profile.fogDensity,
      this.weatherParams.fogMultiplier,
      this.graphicsSettings.fogDensity,
    );
    this.fog.density = this.effectiveFogDensity;
    this.traffic.setActiveCount(profile.trafficCount);
    this.city.petals.setActiveCount(
      this.resolvedQuality === 'low' ? 95 : this.resolvedQuality === 'balanced' ? 185 : 260,
    );
    for (let i = 0; i < this.pedestrians.length; i++) {
      this.pedestrians[i].anchor.visible = i < profile.pedestrianCount;
    }
    this.activeChunks = this.city.updateStreaming(
      this.controller.x,
      this.controller.z,
      profile.chunkRadius,
    );
    this.settingsDirty = true;
    this.emitHud();
  }

  setPhase(next: GamePhase, playClick = true): void {
    if (playClick) {
      this.audio.unlock();
      this.audio.playClick();
    }
    this.phase = next;
    document.body.dataset.state = next;
    if (next === 'playing') {
      if (playClick) this.audio.unlock();
      this.controller.clearHeldInputs();
      this.controller.updateCamera(0.016, this.camera, true);
      // Attempt landscape lock on supported mobile browsers
      try {
        const orientation = screen.orientation as unknown as { lock?: (mode: string) => Promise<void> };
        void orientation.lock?.('landscape')?.catch(() => {});
      } catch {
        // Ignore unsupported orientation lock
      }
    } else if (next === 'paused') {
      this.controller.clearHeldInputs();
    }
    this.emitHud();
  }

  resetPlayerPosition(): void {
    this.cancelCrafting(false);
    this.controller.reset(CITY_SPAWN.x, CITY_SPAWN.z, CITY_SPAWN.yaw);
    this.playerRoot.position.set(this.controller.x, this.controller.y, this.controller.z);
    this.playerRoot.rotation.y = this.controller.yaw;
    this.controller.updateCamera(0.016, this.camera, true, this.reducedMotion);
    const stats = this.infiniteChunks.update(this.controller.x, this.controller.z);
    this.chunkX = stats.chunkX;
    this.chunkZ = stats.chunkZ;
    this.streamedAlpineChunks = stats.activeChunks;
    this.distanceMeters = stats.distanceMeters;
    this.emitHud();
  }

  teleportToAlpine(): void {
    this.cancelCrafting(false);
    const ov = this.alpineZone.overlookSpawn;
    this.controller.reset(ov.x, ov.z, ov.yaw);
    this.controller.y = Math.max(ALPINE_CONFIG.waterLevel + 0.25, sampleAlpineHeight(ov.x, ov.z).height);
    this.controller.camYaw = ov.camYaw;
    this.controller.camPitch = ov.camPitch;
    this.controller.camDist = 9.0;
    this.playerRoot.position.set(this.controller.x, this.controller.y, this.controller.z);
    this.playerRoot.rotation.y = this.controller.yaw;
    this.controller.updateCamera(0.016, this.camera, true, this.reducedMotion);
    const stats = this.infiniteChunks.update(this.controller.x, this.controller.z);
    this.chunkX = stats.chunkX;
    this.chunkZ = stats.chunkZ;
    this.streamedAlpineChunks = stats.activeChunks;
    this.distanceMeters = stats.distanceMeters;
    this.settingsDirty = true;
    this.showToast('Alpine Lake — Chalte rhao, duniya khatam nahi hogi!');
    this.emitHud();
  }

  teleportToCity(): void {
    this.resetPlayerPosition();
    this.settingsDirty = true;
    this.showToast('Returned to Civic Plaza');
    this.emitHud();
  }

  teleportToCabin(): void {
    this.cancelCrafting(false);
    const cab = this.alpineZone.cabinInteriorSpawn;
    this.controller.reset(cab.x, cab.z, cab.yaw);
    this.controller.y = cab.y;
    this.controller.camYaw = cab.camYaw;
    this.controller.camPitch = cab.camPitch;
    this.controller.camDist = 1.85;
    this.playerRoot.position.set(cab.x, cab.y, cab.z);
    this.playerRoot.rotation.y = this.controller.yaw;
    this.controller.updateCamera(0.016, this.camera, true, this.reducedMotion);
    const stats = this.infiniteChunks.update(this.controller.x, this.controller.z);
    this.chunkX = stats.chunkX;
    this.chunkZ = stats.chunkZ;
    this.streamedAlpineChunks = stats.activeChunks;
    this.distanceMeters = stats.distanceMeters;
    this.settingsDirty = true;
    this.showToast('Entered Lakeside Cabin Interior');
    this.emitHud();
  }

  private triggerPlayerInteractAnim(): void {
    this.playerAnim.triggerInteract();
    this.glbPlayer?.triggerInteract();
  }

  private saveCraftState(): void {
    try {
      window.localStorage.setItem(
        ECONOMY_CONFIG.saveStorageKey,
        JSON.stringify(this.craftState),
      );
    } catch {
      // Ignore storage quota/private-mode errors
    }
  }

  private showToast(msg: string, duration = 2.6): void {
    this.toastMessage = msg;
    this.toastTimer = duration;
  }

  private syncContractBeaconPosition(t: number): void {
    const targetLm = LANDMARKS.find((l) => l.id === this.craftState.activeContract.landmarkId);
    if (!targetLm) {
      this.contractBeacon.visible = false;
      return;
    }
    this.contractBeacon.visible = true;
    this.contractBeacon.position.set(
      targetLm.x,
      7.4 + Math.sin(t * 2.4) * 0.55,
      targetLm.z,
    );
    this.contractBeacon.rotation.y = t * 1.4;
  }

  private applyTimeOfDayLighting(dt: number, snap = false): void {
    const wp = this.weatherParams;
    const gs = this.graphicsSettings;
    const wTarget = WEATHER_PRESETS[this.targetWeather];
    const wFrom = WEATHER_PRESETS[this.fromWeather];
    const wb = this.weatherBlend;

    const baseFog = QUALITY_PROFILES[this.resolvedQuality].fogDensity;
    this.effectiveFogDensity = computeEffectiveFogDensity(
      baseFog,
      wp.fogMultiplier,
      gs.fogDensity,
    );
    this.fog.density = this.effectiveFogDensity;
    this.filmPipeline.bloomPass.strength = gs.bloomStrength;

    const needsUpdate =
      snap ||
      !this.lightingSettled ||
      this.settingsDirty ||
      this.weatherBlend < 1 ||
      this.lightningIntensity > 0.001;
    if (!needsUpdate) return;

    const p = TIME_PALETTES[this.timeOfDay];
    const lambda = snap ? 100 : 7.5;
    const k = snap ? 1 : 1 - Math.exp(-lambda * dt);

    // Blend sky & fog colors with active weather palette
    const tintAmt = wp.skyTintStrength * Math.min(1, gs.weatherIntensity);
    const skyTopTarget = _targetColor.setHex(p.skyTop).clone();
    const wTop = new THREE.Color(wFrom.skyTopTint).lerp(new THREE.Color(wTarget.skyTopTint), wb);
    skyTopTarget.lerp(wTop, tintAmt);

    const skyHorizTarget = new THREE.Color(p.skyHorizon);
    const wHoriz = new THREE.Color(wFrom.skyHorizonTint).lerp(new THREE.Color(wTarget.skyHorizonTint), wb);
    skyHorizTarget.lerp(wHoriz, tintAmt);

    const fogTarget = new THREE.Color(p.skyHorizon);
    const wFog = new THREE.Color(wFrom.fogTint).lerp(new THREE.Color(wTarget.fogTint), wb);
    fogTarget.lerp(wFog, tintAmt);

    this.skyUniforms.uTopColor.value.lerp(skyTopTarget, k);
    this.skyUniforms.uHorizonColor.value.lerp(skyHorizTarget, k);
    (this.scene.background as THREE.Color).lerp(fogTarget, k);
    this.fog.color.lerp(fogTarget, k);

    _targetVec.set(p.sunOffset[0], p.sunOffset[1], p.sunOffset[2]).normalize();
    this.skyUniforms.uSunDir.value.lerp(_targetVec, k).normalize();

    const baseEvening = this.timeOfDay === 'golden' ? 1.0 : this.timeOfDay === 'dusk' ? 0.5 : 0.0;
    const targetEvening = baseEvening * (1 - wp.overcast * 0.72);
    this.skyUniforms.uEveningAmount.value = dampValue(
      this.skyUniforms.uEveningAmount.value,
      targetEvening,
      lambda,
      dt,
    );
    this.skyUniforms.uCloudBoost.value = dampValue(
      this.skyUniforms.uCloudBoost.value,
      wp.cloudBoost * Math.min(1.2, gs.weatherIntensity),
      lambda,
      dt,
    );
    this.skyUniforms.uOvercast.value = dampValue(
      this.skyUniforms.uOvercast.value,
      wp.overcast * Math.min(1.0, gs.weatherIntensity),
      lambda,
      dt,
    );
    this.skyUniforms.uFlash.value = this.lightningIntensity;

    const targetSunInt =
      p.sunIntensity * wp.sunMultiplier * gs.sunIntensity + this.lightningIntensity * 2.4;
    const targetHemiInt =
      p.hemiIntensity * wp.hemiMultiplier * gs.ambientIntensity + this.lightningIntensity * 0.9;
    const targetRimInt = p.rimIntensity * wp.rimMultiplier * gs.ambientIntensity;
    const targetEnvInt =
      p.envIntensity * wp.envMultiplier * (0.45 + 0.55 * gs.ambientIntensity);
    const targetLampGlow = p.lampGlow + wp.lampGlowBoost;
    const targetHeadlightGlow = p.headlightGlow + wp.lampGlowBoost * 0.65;
    const targetWindowGlow = p.windowGlow + wp.windowGlowBoost;

    _targetColor.setHex(p.sunColor);
    if (this.lightningIntensity > 0.05) {
      _targetColor.lerp(new THREE.Color(0xcce2ff), Math.min(0.85, this.lightningIntensity));
    }
    this.sunLight.color.lerp(_targetColor, k);
    this.sunLight.intensity = dampValue(this.sunLight.intensity, targetSunInt, lambda, dt);

    _targetColor.setHex(p.hemiSky);
    this.hemiLight.color.lerp(_targetColor, k);
    _targetColor.setHex(p.hemiGround);
    this.hemiLight.groundColor.lerp(_targetColor, k);
    this.hemiLight.intensity = dampValue(this.hemiLight.intensity, targetHemiInt, lambda, dt);

    _targetColor.setHex(p.rimColor);
    this.rimLight.color.lerp(_targetColor, k);
    this.rimLight.intensity = dampValue(this.rimLight.intensity, targetRimInt, lambda, dt);

    this.scene.environmentIntensity = dampValue(
      this.scene.environmentIntensity,
      targetEnvInt,
      lambda,
      dt,
    );

    this.mats.lampGlow.emissiveIntensity = dampValue(
      this.mats.lampGlow.emissiveIntensity,
      targetLampGlow,
      lambda,
      dt,
    );
    this.mats.headlightGlow.emissiveIntensity = dampValue(
      this.mats.headlightGlow.emissiveIntensity,
      targetHeadlightGlow,
      lambda,
      dt,
    );
    this.mats.glassTowerCool.emissiveIntensity = dampValue(
      this.mats.glassTowerCool.emissiveIntensity,
      targetWindowGlow,
      lambda,
      dt,
    );
    this.mats.glassTowerWarm.emissiveIntensity = dampValue(
      this.mats.glassTowerWarm.emissiveIntensity,
      targetWindowGlow,
      lambda,
      dt,
    );
    this.mats.glassTowerBronze.emissiveIntensity = dampValue(
      this.mats.glassTowerBronze.emissiveIntensity,
      targetWindowGlow,
      lambda,
      dt,
    );
    const targetFountainGlow =
      (this.timeOfDay === 'dusk' ? 2.4 : this.timeOfDay === 'golden' ? 0.95 : 0.25) +
      wp.lampGlowBoost * 0.22;
    this.mats.fountainGlow.emissiveIntensity = dampValue(
      this.mats.fountainGlow.emissiveIntensity,
      targetFountainGlow,
      lambda,
      dt,
    );
    const targetBeam =
      (this.timeOfDay === 'dusk' ? 0.42 : this.timeOfDay === 'golden' ? 0.28 : 0.08) +
      wp.overcast * 0.2;
    this.traffic.setHeadlightBeamIntensity(targetBeam);

    const converged =
      snap ||
      (this.weatherBlend >= 1 &&
        this.lightningIntensity <= 0.001 &&
        Math.abs(this.sunLight.intensity - targetSunInt) < 0.01 &&
        Math.abs(this.scene.environmentIntensity - targetEnvInt) < 0.01 &&
        Math.abs(this.mats.lampGlow.emissiveIntensity - targetLampGlow) < 0.02);
    if (converged) {
      this.lightingSettled = true;
      this.settingsDirty = false;
      if (snap) {
        this.skyUniforms.uTopColor.value.copy(skyTopTarget);
        this.skyUniforms.uHorizonColor.value.copy(skyHorizTarget);
        (this.scene.background as THREE.Color).copy(fogTarget);
        this.fog.color.copy(fogTarget);
        this.skyUniforms.uEveningAmount.value = targetEvening;
        this.skyUniforms.uCloudBoost.value = wp.cloudBoost * Math.min(1.2, gs.weatherIntensity);
        this.skyUniforms.uOvercast.value = wp.overcast * Math.min(1.0, gs.weatherIntensity);
        this.sunLight.intensity = targetSunInt;
        this.hemiLight.intensity = targetHemiInt;
        this.rimLight.intensity = targetRimInt;
        this.scene.environmentIntensity = targetEnvInt;
        this.mats.lampGlow.emissiveIntensity = targetLampGlow;
        this.mats.headlightGlow.emissiveIntensity = targetHeadlightGlow;
        this.mats.glassTowerCool.emissiveIntensity = targetWindowGlow;
        this.mats.glassTowerWarm.emissiveIntensity = targetWindowGlow;
        this.mats.glassTowerBronze.emissiveIntensity = targetWindowGlow;
        this.mats.fountainGlow.emissiveIntensity = targetFountainGlow;
      }
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
  }

  private updateFountainEffects(dt: number): void {
    // Scroll water normal ripples gently across basin surfaces
    if (this.mats.water.normalMap) {
      this.mats.water.normalMap.offset.x = (this.mats.water.normalMap.offset.x + dt * 0.06) % 1;
      this.mats.water.normalMap.offset.y = (this.mats.water.normalMap.offset.y + dt * 0.04) % 1;
    }
    // Scroll overflowing 360° waterfall curtain downward
    if (this.mats.waterfallFoam.map) {
      this.mats.waterfallFoam.map.offset.y = (this.mats.waterfallFoam.map.offset.y + dt * 0.65) % 1;
    }
    // Scroll central foaming geyser upward
    if (this.mats.fountainPlume.map) {
      this.mats.fountainPlume.map.offset.y = (this.mats.fountainPlume.map.offset.y - dt * 0.95 + 1) % 1;
    }
    // Gentle vertical breathing pulse on central geyser layers
    for (let i = 0; i < this.city.waterPlumes.length; i++) {
      const pl = this.city.waterPlumes[i];
      pl.scale.y = 0.95 + Math.sin(this.elapsed * 4.8 + i * 0.85) * 0.08;
    }
    // Concentric expanding surface ripples on the pool
    for (let i = 0; i < this.city.waterRipples.length; i++) {
      const rip = this.city.waterRipples[i];
      const basePhase = Number(rip.userData.ripplePhase ?? 0);
      const phase = (this.elapsed * 0.34 + basePhase) % 1;
      const sc = 0.96 + phase * 1.18;
      rip.scale.set(sc, sc, 1);
      const mat = rip.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - phase) * 0.44;
    }
  }

  cycleTimeOfDay(): TimeOfDay {
    this.audio.unlock();
    this.audio.playClick();
    const idx = TIME_ORDER.indexOf(this.timeOfDay);
    this.timeOfDay = TIME_ORDER[(idx + 1) % TIME_ORDER.length];
    this.lightingSettled = false;
    this.lastShadowX = Number.NaN;
    this.lastShadowZ = Number.NaN;
    const p = TIME_PALETTES[this.timeOfDay];
    if (this.phase === 'title') {
      this.sunLight.position.set(p.sunOffset[0], p.sunOffset[1], p.sunOffset[2]);
      this.sunLight.target.position.set(0, 0, 0);
    }
    if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    const labels: Record<TimeOfDay, string> = {
      morning: 'Morning Daylight',
      golden: 'Evening Sky',
      dusk: 'City Dusk',
    };
    // Swap environment map cleanly so evening mode ALWAYS reflects the exact pink/blue evening sky!
    if (this.timeOfDay === 'morning' && this.urbanHdriRT) {
      this.scene.environment = this.urbanHdriRT.texture;
    } else if (this.skyEnvRT) {
      this.scene.environment = this.skyEnvRT.texture;
    }
    this.showToast(`Lighting: ${labels[this.timeOfDay]}`, 1.8);
    this.emitHud();
    return this.timeOfDay;
  }

  private saveGraphicsSettings(): void {
    try {
      window.localStorage.setItem(
        GRAPHICS_STORAGE_KEY,
        JSON.stringify(this.graphicsSettings),
      );
    } catch {
      // Ignore storage quota/private-mode errors
    }
  }

  private transitionWeatherTo(next: WeatherType, announce = false): void {
    if (next === this.targetWeather && this.weatherBlend >= 1) return;
    this.fromWeather = this.targetWeather;
    this.targetWeather = next;
    this.weatherBlend = 0;
    this.lightingSettled = false;
    this.settingsDirty = true;
    this.weatherTimer = getWeatherDuration(next, Math.random());
    if (next === 'storm') {
      this.lightningCooldown = 1.6 + Math.random() * 2.2;
    } else {
      this.lightningIntensity = 0;
    }
    if (announce) {
      this.showToast(`Weather: ${WEATHER_PRESETS[next].label}`, 2.1);
    }
  }

  private updateWeatherSimulation(dt: number): void {
    // Auto weather cycle countdown
    if (this.graphicsSettings.weatherMode === 'auto') {
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        const next = pickNextWeather(this.targetWeather, Math.random());
        this.transitionWeatherTo(next, this.phase === 'playing');
      }
    }

    // Smooth cross-fade between previous and target weather preset
    if (this.weatherBlend < 1) {
      this.weatherBlend = Math.min(1, this.weatherBlend + dt / 1.8);
      this.weatherParams = blendWeatherParams(
        this.fromWeather,
        this.targetWeather,
        this.weatherBlend,
      );
      this.lightingSettled = false;
    } else {
      this.weatherParams = blendWeatherParams(
        this.targetWeather,
        this.targetWeather,
        1,
      );
    }

    const wInt = this.graphicsSettings.weatherIntensity;
    const rainAmt = this.weatherParams.rainRate * wInt;
    const snowAmt = this.weatherParams.snowRate * wInt;
    const windSpd = this.weatherParams.windSpeed * (0.65 + 0.35 * wInt);

    // Storm lightning flash & thunder trigger
    if (this.weatherParams.lightningChance > 0.02) {
      this.lightningElapsed += dt;
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningElapsed = 0;
        this.lightningCooldown = 4.2 + Math.random() * 6.5;
        this.audio.playThunder();
      }
      this.lightningIntensity = computeLightningFlash(this.lightningElapsed) * Math.min(1.2, wInt);
    } else {
      this.lightningElapsed = 10;
      this.lightningIntensity = 0;
    }

    this.weatherParticles.update(
      dt,
      this.elapsed,
      this.camera.position,
      rainAmt,
      snowAmt,
      windSpd,
    );

    // Throttle smooth weather ambience ramps (~4 Hz)
    this.weatherAudioTimer += dt;
    if (this.weatherAudioTimer >= 0.25) {
      this.weatherAudioTimer = 0;
      this.audio.setWeatherAudio(
        Math.min(1, rainAmt),
        Math.min(1, windSpd / 6.5),
      );
    }
  }

  updateGraphicsSettings(patch: Partial<GraphicsSettings>): void {
    const prevShadows = this.graphicsSettings.shadowsEnabled;
    const prevWeather = this.graphicsSettings.weatherMode;
    this.graphicsSettings = {
      ...this.graphicsSettings,
      ...patch,
    };
    this.saveGraphicsSettings();

    this.filmPipeline.bloomPass.strength = this.graphicsSettings.bloomStrength;
    if (this.graphicsSettings.shadowsEnabled !== prevShadows) {
      const profile = QUALITY_PROFILES[this.resolvedQuality];
      const useShadows =
        profile.shadows && this.graphicsSettings.shadowsEnabled && !this.isSoftwareGl;
      this.renderer.shadowMap.enabled = useShadows;
      this.sunLight.castShadow = useShadows;
      if (useShadows) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    if (
      patch.weatherMode !== undefined &&
      patch.weatherMode !== prevWeather
    ) {
      if (patch.weatherMode === 'auto') {
        this.weatherTimer = getWeatherDuration(this.targetWeather, Math.random());
        this.showToast(`Weather: Auto (${WEATHER_PRESETS[this.targetWeather].shortLabel})`, 1.9);
      } else {
        this.transitionWeatherTo(patch.weatherMode, true);
        // Fast blend + immediate particle update for crisp manual weather switching
        this.weatherBlend = 0.78;
        this.weatherParams = blendWeatherParams(
          this.fromWeather,
          this.targetWeather,
          this.weatherBlend,
        );
        this.weatherParticles.update(
          0.016,
          this.elapsed,
          this.camera.position,
          this.weatherParams.rainRate * this.graphicsSettings.weatherIntensity,
          this.weatherParams.snowRate * this.graphicsSettings.weatherIntensity,
          this.weatherParams.windSpeed * (0.65 + 0.35 * this.graphicsSettings.weatherIntensity),
        );
      }
    }

    this.lightingSettled = false;
    this.settingsDirty = true;
    this.applyTimeOfDayLighting(0.016, true);
    this.volumetrics.update(
      this.elapsed,
      this.skyUniforms.uSunDir.value,
      this.sunLight.color,
      this.weatherParams.hazeOpacityScale * this.graphicsSettings.fogDensity,
      Math.max(0.15, 1 - this.weatherParams.overcast * 0.78),
    );
    if (this.phase === 'paused' && !this.webglLost) {
      this.filmPipeline.updateMotion(
        this.camera,
        null,
        this.elapsed,
        this.graphicsSettings.exposure * this.weatherParams.exposureMultiplier,
        0.04,
      );
      this.filmPipeline.render();
    }
    this.emitHud();
  }

  resetGraphicsSettings(): void {
    this.audio.unlock();
    this.audio.playClick();
    this.updateGraphicsSettings({ ...DEFAULT_GRAPHICS_SETTINGS });
    this.transitionWeatherTo('clear', false);
    this.weatherBlend = 1;
    this.weatherParams = blendWeatherParams('clear', 'clear', 1);
    this.lightingSettled = false;
    this.settingsDirty = true;
    this.applyTimeOfDayLighting(0.016, true);
    this.showToast('Graphics & weather reset to default', 1.8);
    this.emitHud();
  }

  setWeatherMode(mode: WeatherMode): void {
    this.audio.unlock();
    this.audio.playClick();
    this.updateGraphicsSettings({ weatherMode: mode });
  }

  cycleWeatherMode(): WeatherMode {
    const next = stepWeatherMode(this.graphicsSettings.weatherMode);
    this.setWeatherMode(next);
    return next;
  }

  toggleFpsOverlay(): boolean {
    const next = !this.graphicsSettings.showFps;
    this.updateGraphicsSettings({ showFps: next });
    return next;
  }

  gatherOakAction(sourceLabel: string): void {
    this.audio.unlock();
    const res = gatherOak(this.craftState, sourceLabel);
    if (!res.changed) {
      this.showToast(res.reason ?? 'Cannot gather oak right now.');
      this.emitHud();
      return;
    }
    this.craftState = res.state;
    this.saveCraftState();
    this.triggerPlayerInteractAnim();
    this.audio.playWoodPickup();
    this.particles.emitBurst(this.controller.x, this.controller.y + 1.1, this.controller.z, 8, {
      colorHex: 0xc29258,
      speed: 1.8,
      upBias: 2.0,
      scale: 0.9,
    });
    this.showToast(`+${ECONOMY_CONFIG.oakBundleQty} Oak Planks loaded.`);
    this.emitHud();
  }

  gatherSteelAction(sourceLabel: string): void {
    this.audio.unlock();
    const res = gatherSteel(this.craftState, sourceLabel);
    if (!res.changed) {
      this.showToast(res.reason ?? 'Cannot buy steel right now.');
      this.emitHud();
      return;
    }
    this.craftState = res.state;
    this.saveCraftState();
    this.triggerPlayerInteractAnim();
    this.audio.playWoodPickup();
    this.particles.emitBurst(this.controller.x, this.controller.y + 1.1, this.controller.z, 9, {
      colorHex: 0xbac7d4,
      speed: 2.1,
      upBias: 2.3,
      scale: 0.85,
    });
    this.showToast(`+${ECONOMY_CONFIG.steelBundleQty} Steel Bracket (-$${ECONOMY_CONFIG.steelBundleCost}).`);
    this.emitHud();
  }

  startCraftProductAction(productId: ProductId): boolean {
    this.audio.unlock();
    if (this.isCrafting) return false;
    const check = canCraftProduct(this.craftState, productId);
    if (!check.ok) {
      this.showToast(check.reason ?? 'Cannot craft right now.');
      this.emitHud();
      return false;
    }
    this.isCrafting = true;
    this.craftingProductId = productId;
    this.craftElapsed = 0;
    this.playerAnim.resetWorkCycle();
    this.glbPlayer?.resetWorkCycle();
    this.controller.clearHeldInputs();
    this.controller.yaw = -Math.PI * 0.5;
    this.playerRoot.rotation.y = this.controller.yaw;
    this.showToast(
      `Crafting ${PRODUCTS[productId].name}… Move to cancel`,
      getCraftDuration(this.craftState, productId),
    );
    this.emitHud();
    return true;
  }

  startCraftStoolAction(): boolean {
    return this.startCraftProductAction('stool');
  }

  cancelCrafting(showFeedback = true): void {
    if (!this.isCrafting) return;
    this.isCrafting = false;
    this.craftElapsed = 0;
    this.playerAnim.resetWorkCycle();
    this.glbPlayer?.resetWorkCycle();
    if (showFeedback) {
      this.showToast('Crafting cancelled — materials kept.');
    }
    this.emitHud();
  }

  sellProductAction(productId: ProductId, buyerLabel: string): void {
    this.audio.unlock();
    const res = sellProduct(this.craftState, productId, buyerLabel);
    if (!res.changed) {
      this.showToast(res.reason ?? 'Nothing to sell right now.');
      this.emitHud();
      return;
    }
    this.craftState = res.state;
    this.saveCraftState();
    this.triggerPlayerInteractAnim();
    this.audio.playCoin();
    this.particles.emitBurst(this.controller.x, this.controller.y + 1.4, this.controller.z, 14, {
      colorHex: 0xf4c462,
      speed: 2.6,
      upBias: 3.1,
      gravity: -5.2,
      scale: 0.95,
    });
    this.showToast(`Sold ${PRODUCTS[productId].name} (+$${res.payout}).`);
    this.emitHud();
  }

  sellStoolAction(buyerLabel: string): void {
    this.sellProductAction('stool', buyerLabel);
  }

  fulfillContractAction(landmarkId: string): void {
    this.audio.unlock();
    const buyer = this.craftState.activeContract.buyerName;
    const bonus = this.craftState.activeContract.bonusPayout;
    const res = fulfillContract(this.craftState, landmarkId);
    if (!res.changed) {
      this.showToast(res.reason ?? 'Cannot fulfill contract right now.');
      this.emitHud();
      return;
    }
    this.craftState = res.state;
    this.saveCraftState();
    this.triggerPlayerInteractAnim();
    this.audio.playContractComplete();
    this.syncContractBeaconPosition(this.elapsed);
    this.particles.emitBurst(this.controller.x, this.controller.y + 1.5, this.controller.z, 22, {
      colorHex: 0xffd166,
      speed: 3.4,
      upBias: 3.8,
      gravity: -4.8,
      scale: 1.15,
      life: 0.95,
    });
    this.showToast(`Contract delivered to ${buyer}! +$${res.payout} (incl. $${bonus} bonus)`, 3.6);
    this.emitHud();
  }

  purchaseUpgradeAction(upgradeId: UpgradeId): void {
    this.audio.unlock();
    const res = purchaseUpgrade(this.craftState, upgradeId);
    if (!res.changed) {
      this.showToast(res.reason ?? 'Cannot purchase upgrade.');
      this.emitHud();
      return;
    }
    this.craftState = res.state;
    this.saveCraftState();
    this.triggerPlayerInteractAnim();
    this.audio.playUpgrade();
    this.particles.emitBurst(this.controller.x, this.controller.y + 1.5, this.controller.z, 20, {
      colorHex: 0x61c4d9,
      speed: 3.0,
      upBias: 3.4,
      gravity: -4.2,
      scale: 1.1,
    });
    this.showToast(`Unlocked ${UPGRADES[upgradeId].name}!`, 3.2);
    this.emitHud();
  }

  resetProgress(): void {
    this.cancelCrafting(false);
    this.craftState = createInitialCraftState();
    this.saveCraftState();
    this.showToast('Workshop progress & ledger reset.');
    this.emitHud();
  }

  setMuted(muted: boolean): void {
    this.audio.unlock();
    this.audio.setMuted(muted);
    this.emitHud();
  }

  setVirtualMove(x: number, y: number, run?: boolean): void {
    this.controller.setVirtualMove(x, y, run);
  }

  setVirtualRun(run: boolean): void {
    this.controller.setVirtualRun(run);
  }

  applyTouchLookDelta(dx: number, dy: number): void {
    this.controller.applyLookDelta(dx, dy, true);
  }

  triggerInteract(): void {
    this.audio.unlock();
    this.controller.queueInteract();
  }

  triggerJump(): void {
    this.audio.unlock();
    this.controller.queueJump();
  }

  private updateTitleCamera(t: number): void {
    // Elevated postcard vista clear of foreground oak canopy: shows pink/blue evening sky,
    // low warm sun ahead, snowy plaza, parked car, fountain, and glass tower reflections!
    const sweep = Math.sin(t * 0.14) * 5;
    this.camera.position.set(-13 + sweep, 14.2 + Math.sin(t * 0.11) * 0.8, 39 + Math.cos(t * 0.12) * 2.5);
    this.camera.lookAt(10, 4.8, -22);
  }

  private syncTrafficObstacles(includePlayer: boolean): void {
    this.trafficObstacles.length = 0;
    if (includePlayer) {
      this.playerObstacle.x = this.controller.x;
      this.playerObstacle.z = this.controller.z;
      this.playerObstacle.radius = PLAYER_CONFIG.radius;
      this.trafficObstacles.push(this.playerObstacle);
    }
    for (let i = 0; i < this.npcColliders.length; i++) {
      const nc = this.npcColliders[i];
      this.trafficObstacles.push({ x: nc.x, z: nc.z, radius: nc.r });
    }
  }

  private updatePedestrians(dt: number): void {
    const profile = QUALITY_PROFILES[this.resolvedQuality];
    const activeCount = Math.min(this.pedestrians.length, profile.pedestrianCount);
    const cx = this.camera.position.x;
    const cz = this.camera.position.z;
    const fwdX = -Math.sin(this.controller.camYaw);
    const fwdZ = -Math.cos(this.controller.camYaw);
    const isTitle = this.phase === 'title';
    const cars = this.traffic.getColliders();

    let playerCircle: CircleCollider | null = null;
    if (!isTitle) {
      this.playerCircle.x = this.controller.x;
      this.playerCircle.z = this.controller.z;
      this.playerCircle.r = PLAYER_CONFIG.radius;
      playerCircle = this.playerCircle;
    }

    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (i >= activeCount) {
        p.anchor.visible = false;
        continue;
      }

      // Build list of other active NPC circles (reused buffer)
      this.otherNpcBuf.length = 0;
      for (let j = 0; j < activeCount; j++) {
        if (j === i) continue;
        const o = this.pedestrians[j];
        this.otherNpcBuf.push({ x: o.x, z: o.z, r: o.radius });
      }

      const goal = p.path[p.segIdx];
      const res = stepNpcWithAvoidance({
        index: i,
        x: p.x,
        z: p.z,
        goalX: goal.x,
        goalZ: goal.z,
        speed: p.speed,
        radius: p.radius,
        waitTimer: p.waitTimer,
        dt,
        otherNpcs: this.otherNpcBuf,
        player: playerCircle,
        cars,
        aabbs: this.city.colliders,
        staticCircles: this.city.circleColliders,
        staticBoxes: this.city.staticBoxes,
        worldBound: WORLD_CONFIG.playableBound,
      });

      p.x = res.x;
      p.z = res.z;
      p.yaw = res.yaw;
      p.waitTimer = res.waitTimer;
      p.movedSpeed = res.movedSpeed;
      if (res.reachedGoal) {
        p.segIdx = (p.segIdx + 1) % p.path.length;
      }

      // Keep feet grounded cleanly across sidewalks and any road crossing
      const absX = Math.abs(p.x);
      const absZ = Math.abs(p.z);
      let onRoad = false;
      for (let r = 0; r < WORLD_CONFIG.roadCenters.length; r++) {
        const rc = Math.abs(WORLD_CONFIG.roadCenters[r]);
        if (Math.abs(absX - rc) < 6.5 || Math.abs(absZ - rc) < 6.5) {
          onRoad = true;
          break;
        }
      }
      const groundY = onRoad ? 0.02 : WORLD_CONFIG.sidewalkHeight;
      p.anchor.position.set(p.x, groundY, p.z);
      p.anchor.rotation.y = p.yaw;

      const dx = p.x - cx;
      const dz = p.z - cz;
      const distSq = dx * dx + dz * dz;
      const inRange = distSq < 56 * 56;
      // Fast behind-camera cull during gameplay (keep all visible during title sweep)
      const inFront = isTitle || distSq < 12 * 12 || dx * fwdX + dz * fwdZ > -2;
      const shouldShow = inRange && inFront;
      p.anchor.visible = shouldShow;
      if (!shouldShow) continue;

      // Throttle distant NPC skeletal updates (~20–30 Hz past 18m) to cut CPU skinning overhead
      p.animAccum += dt;
      const minStep = distSq > 18 * 18 ? 0.048 : 0.0;
      if (p.animAccum >= minStep) {
        const stepDt = Math.min(0.1, p.animAccum);
        p.animAccum = 0;
        const animSpeed = p.movedSpeed > 0.12 ? p.movedSpeed : 0;
        if (p.anime) {
          p.anime.update(stepDt, animSpeed, false);
        } else {
          p.animator.update(p.rig, stepDt, animSpeed, false, 0);
        }
      }
    }

    // Sync active NPC circle colliders for player collision & traffic braking
    this.npcColliders.length = 0;
    for (let i = 0; i < activeCount; i++) {
      const p = this.pedestrians[i];
      this.npcColliders.push({ x: p.x, z: p.z, r: p.radius });
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    if (!this.webglLost) {
      const frameMs = rawDt * 1000;
      if (!this.fpsWarmupSkipped) {
        this.fpsWarmupSkipped = true;
      } else if (frameMs >= 2 && frameMs <= 15000) {
        this.fpsSamples[this.fpsIdx] = frameMs;
        this.fpsIdx = (this.fpsIdx + 1) % this.fpsSamples.length;
        if (this.fpsCount < this.fpsSamples.length) this.fpsCount++;
        this.currentFps = computeFpsValue(
          this.fpsCount === this.fpsSamples.length
            ? this.fpsSamples
            : this.fpsSamples.subarray(0, this.fpsCount),
        );
      }

      this.shadowFrameCounter++;
      if (this.phase === 'title') {
        this.elapsed += dt;
        this.skyUniforms.uTime.value = this.elapsed;
        this.updateWeatherSimulation(dt);
        this.applyTimeOfDayLighting(dt);
        this.updatePedestrians(dt);
        this.syncTrafficObstacles(false);
        this.traffic.update(dt, this.trafficObstacles);
        this.wheelSnow.update(dt, this.traffic.getWheelStates(this.wheelBuf));
        this.particles.update(dt);
        this.syncContractBeaconPosition(this.elapsed);
        if (this.glbPlayer) {
          this.glbPlayer.update(dt, 0, false, 'idle');
        } else {
          this.playerAnim.update(this.playerRig, dt, 0, false, 0, 'idle');
        }
        this.updateTitleCamera(this.elapsed);
        this.updateFountainEffects(dt);
        this.city.petals.update(dt);
        if (this.renderer.shadowMap.enabled && !this.lightingSettled) {
          this.renderer.shadowMap.needsUpdate = true;
        }
      } else if (this.phase === 'playing') {
        this.elapsed += dt;
        this.skyUniforms.uTime.value = this.elapsed;
        this.updateWeatherSimulation(dt);
        this.applyTimeOfDayLighting(dt);

        if (this.toastTimer > 0) {
          this.toastTimer = Math.max(0, this.toastTimer - dt);
          if (this.toastTimer === 0) this.toastMessage = null;
        }

        // If player moves or jumps while crafting, interrupt cleanly with zero material loss
        if (this.isCrafting && (this.controller.hasMoveIntent() || this.controller.hasJumpIntent())) {
          this.cancelCrafting(true);
        }

        if (this.isCrafting) {
          this.craftElapsed += dt;
          this.controller.speed = 0;
          this.controller.forwardAccel = 0;
          this.controller.updateCamera(dt, this.camera, false, this.reducedMotion);
          const animEv = this.glbPlayer
            ? this.glbPlayer.update(dt, 0, false, 'work')
            : this.playerAnim.update(this.playerRig, dt, 0, false, 0, 'work', 0);
          if (animEv.hammerHit) {
            this.audio.playHammerTap();
            this.particles.emitBurst(this.controller.x - 0.6, this.controller.y + 0.95, this.controller.z, 6, {
              colorHex: 0xd8b17b,
              speed: 1.7,
              upBias: 1.8,
              spread: 0.3,
              scale: 0.75,
              life: 0.5,
            });
          }

          const duration = getCraftDuration(this.craftState, this.craftingProductId);
          if (this.craftElapsed >= duration) {
            const finishedId = this.craftingProductId;
            this.isCrafting = false;
            this.craftElapsed = 0;
            this.playerAnim.resetWorkCycle();
            this.glbPlayer?.resetWorkCycle();
            const res = completeCraftProduct(this.craftState, finishedId);
            if (res.changed) {
              const p = PRODUCTS[finishedId];
              this.craftState = res.state;
              this.saveCraftState();
              this.audio.playCoin();
              this.particles.emitBurst(this.controller.x, this.controller.y + 1.35, this.controller.z, 16, {
                colorHex: 0xf4c462,
                speed: 2.5,
                upBias: 3.0,
                scale: 0.95,
              });
              this.showToast(`${p.name} ready! (-$${p.hardwareCost}, -${p.oakCost} Oak${p.steelCost ? `, -${p.steelCost} Steel` : ''})`);
            } else {
              this.showToast(res.reason ?? 'Could not complete crafting.');
            }
            this.emitHud();
          }
        } else {
          this.controller.updateSimulation(
            dt,
            this.city.colliders,
            this.playerRoot,
            this.traffic.getColliders(),
            this.city.circleColliders,
            this.city.staticBoxes,
            this.npcColliders,
          );
          this.controller.updateCamera(dt, this.camera, false, this.reducedMotion);

          if (this.controller.justJumped) {
            this.audio.playJump();
            this.particles.emitBurst(this.controller.x, this.controller.y + 0.08, this.controller.z, 5, {
              colorHex: 0xddd6c9,
              speed: 1.4,
              upBias: 0.7,
              spread: 0.35,
              scale: 0.65,
              life: 0.38,
            });
          } else if (this.controller.justLanded) {
            this.audio.playLand();
            this.particles.emitBurst(this.controller.x, this.controller.y + 0.06, this.controller.z, 6, {
              colorHex: 0xd5cebf,
              speed: 1.6,
              upBias: 0.45,
              spread: 0.42,
              scale: 0.7,
              life: 0.42,
            });
          }

          const animEv = this.glbPlayer
            ? this.glbPlayer.update(
                dt,
                this.controller.speed,
                this.controller.running,
                undefined,
                !this.controller.grounded,
                this.controller.airHeight,
              )
            : this.playerAnim.update(
                this.playerRig,
                dt,
                this.controller.speed,
                this.controller.running,
                this.controller.turnRate,
                undefined,
                this.controller.forwardAccel,
              );
          if (animEv.stepHit && this.controller.grounded) {
            this.audio.playFootstep(this.controller.running);
          }
        }

        this.updatePedestrians(dt);
        this.syncTrafficObstacles(true);
        this.traffic.update(dt, this.trafficObstacles);
        this.wheelSnow.update(dt, this.traffic.getWheelStates(this.wheelBuf));

        // Ambient fountain crest mist sparkles (only when within 55m of Civic Plaza fountain)
        this.mistTimer += dt;
        const distToPlazaSq =
          this.controller.x * this.controller.x + this.controller.z * this.controller.z;
        if (this.mistTimer >= 0.36) {
          this.mistTimer = 0;
          if (distToPlazaSq < 55 * 55) {
            this.particles.emitBurst(0, 4.9, 0, 2, {
              colorHex: 0xecf8ff,
              speed: 1.05,
              upBias: 1.65,
              spread: 0.65,
              gravity: -3.2,
              scale: 0.7,
              life: 0.9,
            });
          }
        }
        this.particles.update(dt);

        // Snap directional shadow frustum to a 2m grid and throttle shadow redraws
        const pal = TIME_PALETTES[this.timeOfDay];
        const snapX = Math.round(this.controller.x * 0.5) * 2;
        const snapZ = Math.round(this.controller.z * 0.5) * 2;
        const shadowMoved =
          !(Math.abs(snapX - this.lastShadowX) < 2) ||
          !(Math.abs(snapZ - this.lastShadowZ) < 2);
        if (shadowMoved || !this.lightingSettled) {
          this.sunLight.position.set(
            snapX + pal.sunOffset[0],
            pal.sunOffset[1],
            snapZ + pal.sunOffset[2],
          );
          this.sunLight.target.position.set(snapX, 0, snapZ);
        }
        if (
          this.renderer.shadowMap.enabled &&
          (shadowMoved ||
            !this.lightingSettled ||
            (this.controller.speed > 0.25 && this.shadowFrameCounter % 6 === 0) ||
            this.shadowFrameCounter % 18 === 0)
        ) {
          this.lastShadowX = snapX;
          this.lastShadowZ = snapZ;
          this.renderer.shadowMap.needsUpdate = true;
        }

        // Update city chunk streaming + infinite procedural alpine terrain chunks
        const profile = QUALITY_PROFILES[this.resolvedQuality];
        this.activeChunks = this.city.updateStreaming(
          this.controller.x,
          this.controller.z,
          profile.chunkRadius,
        );
        const infStats = this.infiniteChunks.update(this.controller.x, this.controller.z);
        this.chunkX = infStats.chunkX;
        this.chunkZ = infStats.chunkZ;
        this.streamedAlpineChunks = infStats.activeChunks;
        this.distanceMeters = infStats.distanceMeters;
        this.city.updateLandmarkMarkers(this.controller.x, this.controller.z);

        // Animate fountain ripples, overflow waterfall curtain, aerated plume & falling sakura petals
        this.updateFountainEffects(dt);
        this.city.petals.update(dt);

        // Rotating contract beacon & grounded nearest-landmark ring
        this.syncContractBeaconPosition(this.elapsed);
        const near = findNearestLandmark(this.controller.x, this.controller.z, LANDMARKS);
        if (near) {
          this.beaconRing.visible = true;
          if (this.lastBeaconLandmarkId !== near.landmark.id) {
            this.lastBeaconLandmarkId = near.landmark.id;
            this.beaconRing.position.set(near.landmark.x, WORLD_CONFIG.sidewalkHeight + 0.04, near.landmark.z);
            (this.beaconRing.material as THREE.MeshBasicMaterial).color.set(near.landmark.accentHex);
          }
          const s = 1 + Math.sin(this.elapsed * 3.0) * 0.08;
          this.beaconRing.scale.set(s, 1, s);
        } else {
          this.beaconRing.visible = false;
          this.lastBeaconLandmarkId = null;
        }

        if (this.controller.consumeInteract() && near) {
          this.triggerPlayerInteractAnim();
          this.audio.playInteract();
          this.onInteractLandmark(near.landmark);
        }

        // Adaptive DPR guard: step pixel ratio down to 1 swiftly if sustained frame time lags
        if (!this.isSoftwareGl && !this.dprThrottled && this.renderer.getPixelRatio() > 1) {
          const clampedMs = Math.min(100, Math.max(1, rawDt * 1000));
          this.smoothedFrameMs = this.smoothedFrameMs * 0.94 + clampedMs * 0.06;
          if (this.smoothedFrameMs > 28) {
            this.slowFrameDuration += dt;
            if (this.slowFrameDuration >= 1.4) {
              this.dprThrottled = true;
              this.handleResize();
            }
          } else {
            this.slowFrameDuration = Math.max(0, this.slowFrameDuration - dt * 0.5);
          }
        }
      } else if (this.phase === 'paused' && (!this.lightingSettled || this.settingsDirty)) {
        this.applyTimeOfDayLighting(dt);
      }

      if (this.phase !== 'paused' || !this.lightingSettled || this.settingsDirty) {
        const hazeScale =
          this.weatherParams.hazeOpacityScale * this.graphicsSettings.fogDensity;
        const shaftScale = Math.max(0.12, 1 - this.weatherParams.overcast * 0.82);
        this.volumetrics.update(
          this.elapsed,
          this.skyUniforms.uSunDir.value,
          this.sunLight.color,
          hazeScale,
          shaftScale,
        );
        this.city.updateSnowSSS(this.skyUniforms.uSunDir.value, this.sunLight.color);
        updateFoliageSunUniforms(this.skyUniforms.uSunDir.value, this.sunLight.color);
        this.wheelSnow.setSunLighting(this.skyUniforms.uSunDir.value, this.sunLight.color);
        const fogHazeScale = Math.max(0.25, this.graphicsSettings.fogDensity * this.weatherParams.fogMultiplier);
        const walkFx = this.surfaceEffects.update({
          dt,
          playerX: this.controller.x,
          playerY: this.controller.y,
          playerZ: this.controller.z,
          playerYaw: this.controller.yaw,
          speed: this.controller.speed,
          grounded: this.controller.grounded,
          justLanded: this.controller.justLanded,
          isSnowWeather: this.weatherParams.snowRate > 0.25,
        });
        this.alpineZone.update(
          this.elapsed,
          dt,
          this.skyUniforms.uSunDir.value,
          this.sunLight.color,
          fogHazeScale,
          this.controller.x,
          this.controller.z,
          walkFx.waterWake,
        );
        this.infiniteChunks.updateAtmosphere(
          this.elapsed,
          this.skyUniforms.uSunDir.value,
          this.sunLight.color,
        );
        // Planar reflection pass for both the city frozen lake and the alpine lake
        this.city.frozenLake.renderReflection(
          this.renderer,
          this.scene,
          this.camera,
          this.skyUniforms.uSunDir.value,
          this.sunLight.color,
          this.elapsed,
        );
        this.alpineZone.renderReflection(
          this.renderer,
          this.scene,
          this.camera,
          this.skyUniforms.uSunDir.value,
          this.sunLight.color,
          this.elapsed,
        );
        // Update live CubeCamera reflection probe when near Civic Plaza hero supercars
        const dHero = Math.hypot(
          this.camera.position.x - this.city.heroSupercars.probeAnchor.x,
          this.camera.position.z - this.city.heroSupercars.probeAnchor.z,
        );
        if (dHero < 95) {
          this.carProbe.update(
            this.renderer,
            this.scene,
            this.city.heroSupercars.probeAnchor,
            this.city.heroSupercars.groups,
          );
        }
        let focus: THREE.Vector3 | null = null;
        let motionStrength = 0.03; // Keep title sweep crystal sharp like a film postcard
        if (this.phase === 'playing') {
          this.sharpFocusVec.set(this.playerRoot.position.x, this.playerRoot.position.y + 1.1, this.playerRoot.position.z);
          focus = this.sharpFocusVec;
          const speedRatio = Math.min(1, this.controller.speed / PLAYER_CONFIG.runSpeed);
          motionStrength = 0.16 + speedRatio * 0.52;
        }
        const effectiveExposure =
          this.graphicsSettings.exposure * this.weatherParams.exposureMultiplier +
          this.lightningIntensity * 0.18;
        this.filmPipeline.updateMotion(
          this.camera,
          focus,
          this.elapsed,
          effectiveExposure,
          motionStrength,
        );
        this.filmPipeline.render();
        this.settingsDirty = false;
        if (!this.readyFired) {
          this.readyFired = true;
          this.onReady?.();
        }
      }
    }

    // Throttle React HUD updates to <= 8 Hz
    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.125) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private emitHud(): void {
    const dist = findDistrictAt(this.controller.x, this.controller.z, DISTRICTS);
    const near = findNearestLandmark(this.controller.x, this.controller.z, LANDMARKS);
    const inAlpine =
      Math.abs(this.controller.x) > ALPINE_CONFIG.cityHalfExtent ||
      Math.abs(this.controller.z) > ALPINE_CONFIG.cityHalfExtent;
    this.onHudUpdate({
      phase: this.phase,
      districtName: inAlpine ? 'Alpine Lake & Ridged Peaks' : dist.name,
      districtShort: inAlpine ? 'Alpine Valley' : dist.shortLabel,
      districtAccent: inAlpine ? '#60A5FA' : dist.accentHex,
      compass: yawToCompassLabel(this.controller.camYaw),
      playerX: Math.round(this.controller.x),
      playerZ: Math.round(this.controller.z),
      playerYaw: this.controller.yaw,
      speed: this.controller.speed,
      running: this.controller.running,
      nearbyLandmark: near ? near.landmark : null,
      activeChunks: this.activeChunks,
      resolvedQuality: this.resolvedQuality,
      qualityPreset: this.qualityPreset,
      muted: this.audio.isMuted(),
      isSoftwareGl: this.isSoftwareGl,
      webglLost: this.webglLost,
      craftState: this.craftState,
      isCrafting: this.isCrafting,
      craftingProductId: this.craftingProductId,
      craftProgress: this.isCrafting
        ? Math.min(1, this.craftElapsed / getCraftDuration(this.craftState, this.craftingProductId))
        : 0,
      timeOfDay: this.timeOfDay,
      toastMessage: this.toastMessage,
      graphicsSettings: this.graphicsSettings,
      activeWeather: this.targetWeather,
      fps: this.currentFps,
      effectiveFogDensity: this.effectiveFogDensity,
      chunkX: this.chunkX,
      chunkZ: this.chunkZ,
      streamedAlpineChunks: this.streamedAlpineChunks,
      distanceMeters: this.distanceMeters,
      inAlpineZone:
        Math.abs(this.controller.x) > ALPINE_CONFIG.cityHalfExtent ||
        Math.abs(this.controller.z) > ALPINE_CONFIG.cityHalfExtent,
    });
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    window.removeEventListener('keydown', this.controller.handleKeyDown);
    window.removeEventListener('keyup', this.controller.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.controller.handlePointerDown);
    window.removeEventListener('pointermove', this.controller.handlePointerMove);
    window.removeEventListener('pointerup', this.controller.handlePointerUp);
    canvas.removeEventListener('wheel', this.controller.handleWheel);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.city.dispose();
    this.alpineZone.dispose();
    this.surfaceEffects.dispose();
    this.infiniteChunks.dispose();
    this.traffic.dispose();
    this.wheelSnow.dispose();
    this.volumetrics.dispose();
    this.weatherParticles.dispose();
    this.carProbe.dispose();
    this.filmPipeline.dispose();
    this.particles.dispose();
    this.glbPlayer?.dispose();
    this.playerRig.dispose();
    for (const p of this.pedestrians) {
      p.anime?.dispose();
      p.rig.dispose();
    }
    this.animePack?.dispose();
    this.externalPack?.dispose();
    this.naturePack?.dispose();
    this.disposeRealTextures?.();
    this.mats.dispose();
    this.textures.dispose();
    this.skyEnvRT?.dispose();
    this.urbanHdriRT?.dispose();
    this.skyDome.geometry.dispose();
    (this.skyDome.material as THREE.Material).dispose();
    this.beaconRing.geometry.dispose();
    (this.beaconRing.material as THREE.Material).dispose();
    this.contractBeacon.geometry.dispose();
    (this.contractBeacon.material as THREE.Material).dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
