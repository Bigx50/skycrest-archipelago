import * as THREE from 'three';
import { WEATHER_PRESETS, SEA_LEVEL, ISLAND_RADIUS } from './terrain_math.js';
import { createInstancedBillboards, createInstancedPlanes } from './vfx.js';
import { clamp, lerp, smoothstep, easeInOutSmooth } from './motion.js';

const BLEND_DURATION = 1.4; // seconds for smooth atmospheric transitions

// Rain volume constants (~1100 slanted streaks wrapped continuously around player/camera)
const RAIN_COUNT = 1100;
const RAIN_HALF_X = 38;
const RAIN_HALF_Z = 38;
const RAIN_BELOW_Y = 14;
const RAIN_ABOVE_Y = 34;
const RAIN_SPAN_X = RAIN_HALF_X * 2;
const RAIN_SPAN_Z = RAIN_HALF_Z * 2;
const RAIN_SPAN_Y = RAIN_BELOW_Y + RAIN_ABOVE_Y;

// Coastal mist constants
const LOCAL_MIST_COUNT = 26;
const LOCAL_MIST_HALF = 68;
const LOCAL_MIST_SPAN = LOCAL_MIST_HALF * 2;
const SHORE_MIST_COUNT = 18;

// Lightning geometry constants
const BOLT_MAIN_VERTS = 18;
const BOLT_BRANCH_VERTS = 7;
const BOLT_BRANCH_COUNT = 2;
const FLASH_DURATION = 0.44;
const MAX_PENDING_THUNDER = 4;

// Deterministic Mulberry32 PRNG for reproducible drop/mist layouts
function createSeededRandom(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapCoord(val, minBound, span) {
  let rel = val - minBound;
  rel = ((rel % span) + span) % span;
  return minBound + rel;
}

function normalizeDir2(dx, dz, fallbackX = 0.8, fallbackZ = 0.6) {
  const len = Math.hypot(dx, dz);
  if (len > 1e-4) {
    return [dx / len, dz / len];
  }
  const fLen = Math.hypot(fallbackX, fallbackZ) || 1;
  return [fallbackX / fLen, fallbackZ / fLen];
}

// ============================================================================
// Procedural Soft Radial Mist Texture (zero hard square edges)
// ============================================================================
function createMistTexture() {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  const half = size * 0.5;

  // Soft wispy puffs composed inside a strictly zero-edge radial envelope
  const puffs = [
    { x: half, y: half, r: half * 0.9, a: 0.42 },
    { x: half - 26, y: half + 10, r: half * 0.62, a: 0.34 },
    { x: half + 28, y: half - 8, r: half * 0.6, a: 0.34 },
    { x: half + 8, y: half + 20, r: half * 0.52, a: 0.26 },
    { x: half - 14, y: half - 18, r: half * 0.54, a: 0.28 },
  ];

  for (let i = 0; i < puffs.length; i++) {
    const p = puffs[i];
    const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
    grad.addColorStop(0.0, `rgba(255, 255, 255, ${p.a})`);
    grad.addColorStop(0.45, `rgba(255, 255, 255, ${(p.a * 0.52).toFixed(3)})`);
    grad.addColorStop(0.78, `rgba(255, 255, 255, ${(p.a * 0.12).toFixed(3)})`);
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  // Multiply by a clean circular radial falloff mask to guarantee alpha === 0 at borders
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createRadialGradient(half, half, half * 0.12, half, half, half * 0.94);
  mask.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  mask.addColorStop(0.62, 'rgba(255, 255, 255, 0.72)');
  mask.addColorStop(0.88, 'rgba(255, 255, 255, 0.16)');
  mask.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

// ============================================================================
// Procedural Web Audio Weather Ambience (Pink-Noise Rain, Wind Rush, Thunder)
// ============================================================================
function createWeatherAudio() {
  let audioCtx = null;
  let pinkBuffer = null;
  let masterGain = null;
  let rainHighGain = null;
  let rainBodyGain = null;
  let rainBandpass = null;
  let windGain = null;
  let windFilter = null;
  let rainSource = null;
  let windSource = null;
  let muted = false;
  let initialized = false;
  let disposed = false;

  function buildPinkNoiseBuffer(ctx) {
    const durationSec = 3.6;
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    // Paul Kellet's refined pink-noise IIR filter
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    const rand = createSeededRandom(0x57ea74e7);

    for (let i = 0; i < length; i++) {
      const white = rand() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      b6 = white * 0.115926;
      data[i] = pink * 0.095;
    }

    // Crossfade the final 100ms into the start so looping is seamlessly click-free
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.1), Math.floor(length * 0.1));
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const tailIdx = length - fadeSamples + i;
      data[tailIdx] = data[tailIdx] * (1 - t) + data[i] * t;
    }

    return buffer;
  }

  function ensureGraph() {
    if (disposed) return null;
    if (initialized && audioCtx) return audioCtx;
    if (typeof window === 'undefined') return null;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      audioCtx = new AudioCtx();
      pinkBuffer = buildPinkNoiseBuffer(audioCtx);

      masterGain = audioCtx.createGain();
      masterGain.gain.setValueAtTime(muted ? 0.0 : 1.0, audioCtx.currentTime);
      masterGain.connect(audioCtx.destination);

      // --- Rain Patter Layer (bandpass + high-shelf shimmer + warm low-mid body) ---
      rainSource = audioCtx.createBufferSource();
      rainSource.buffer = pinkBuffer;
      rainSource.loop = true;

      rainBandpass = audioCtx.createBiquadFilter();
      rainBandpass.type = 'bandpass';
      rainBandpass.frequency.setValueAtTime(1350, audioCtx.currentTime);
      rainBandpass.Q.setValueAtTime(0.65, audioCtx.currentTime);

      const rainHighShelf = audioCtx.createBiquadFilter();
      rainHighShelf.type = 'highshelf';
      rainHighShelf.frequency.setValueAtTime(3600, audioCtx.currentTime);
      rainHighShelf.gain.setValueAtTime(3.6, audioCtx.currentTime);

      rainHighGain = audioCtx.createGain();
      rainHighGain.gain.setValueAtTime(0.0, audioCtx.currentTime);

      const rainBodyFilter = audioCtx.createBiquadFilter();
      rainBodyFilter.type = 'lowpass';
      rainBodyFilter.frequency.setValueAtTime(480, audioCtx.currentTime);
      rainBodyFilter.Q.setValueAtTime(0.7, audioCtx.currentTime);

      rainBodyGain = audioCtx.createGain();
      rainBodyGain.gain.setValueAtTime(0.0, audioCtx.currentTime);

      rainSource.connect(rainBandpass);
      rainBandpass.connect(rainHighShelf);
      rainHighShelf.connect(rainHighGain);
      rainHighGain.connect(masterGain);

      rainSource.connect(rainBodyFilter);
      rainBodyFilter.connect(rainBodyGain);
      rainBodyGain.connect(masterGain);
      rainSource.start(0, 0);

      // --- Modulated Wind-Rush Layer ---
      windSource = audioCtx.createBufferSource();
      windSource.buffer = pinkBuffer;
      windSource.loop = true;

      windFilter = audioCtx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.setValueAtTime(220, audioCtx.currentTime);
      windFilter.Q.setValueAtTime(2.3, audioCtx.currentTime);

      windGain = audioCtx.createGain();
      windGain.gain.setValueAtTime(0.0, audioCtx.currentTime);

      windSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(masterGain);
      // Offset loop start so wind and rain noise stay uncorrelated
      windSource.start(0, pinkBuffer.duration * 0.47);

      initialized = true;
    } catch {
      audioCtx = null;
      initialized = false;
    }
    return audioCtx;
  }

  function unlockAudio() {
    const ctx = ensureGraph();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {});
        }
      }
    } catch {
      // Safe no-op in headless/autoplay-restricted browsers
    }
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    if (audioCtx && masterGain) {
      try {
        const now = audioCtx.currentTime;
        masterGain.gain.setTargetAtTime(muted ? 0.0 : 1.0, now, 0.05);
      } catch {
        // Ignore
      }
    }
  }

  function isMuted() {
    return muted;
  }

  function updateMix(rainIntensity, windStrength, ambientAudioGain, altitude, elapsedTime) {
    if (!initialized || !audioCtx || audioCtx.state !== 'running') return;
    try {
      const now = audioCtx.currentTime;
      const masterScale = clamp(ambientAudioGain, 0, 1.25);

      // Rain patter gain + subtle center-frequency lift in heavier downpours
      const rainTarget = clamp(rainIntensity, 0, 1) * masterScale * 0.24;
      const rainBodyTarget = clamp(rainIntensity * rainIntensity, 0, 1) * masterScale * 0.14;
      rainHighGain.gain.setTargetAtTime(rainTarget, now, 0.12);
      rainBodyGain.gain.setTargetAtTime(rainBodyTarget, now, 0.15);
      rainBandpass.frequency.setTargetAtTime(1150 + rainIntensity * 520, now, 0.2);

      // Wind rush modulated by windStrength, player altitude, and organic gust swells
      const altFactor = clamp((altitude - 4) / 72, 0, 1);
      const gustWave =
        0.5 +
        0.3 * Math.sin(elapsedTime * 0.62) +
        0.2 * Math.sin(elapsedTime * 1.43 + 1.1);
      const windLevel =
        (0.02 + windStrength * 0.16 + altFactor * (0.04 + windStrength * 0.09)) *
        (0.68 + 0.52 * gustWave) *
        clamp(0.45 + masterScale * 0.75, 0.3, 1.25);
      const windFreq =
        165 +
        windStrength * 270 +
        altFactor * 165 +
        gustWave * (55 + windStrength * 90);

      windGain.gain.setTargetAtTime(clamp(windLevel, 0, 0.34), now, 0.12);
      windFilter.frequency.setTargetAtTime(clamp(windFreq, 130, 820), now, 0.14);
    } catch {
      // Safe no-op
    }
  }

  function playThunder(intensity = 1.0) {
    if (muted || !initialized || !audioCtx || !pinkBuffer || !masterGain) return;
    if (audioCtx.state !== 'running') return;

    try {
      const now = audioCtx.currentTime;
      const power = clamp(intensity, 0.35, 1.15);
      const duration = 2.8 + power * 1.35;

      const src = audioCtx.createBufferSource();
      src.buffer = pinkBuffer;
      src.loop = true;

      // Deep rolling sub-rumble path
      const rumbleFilter = audioCtx.createBiquadFilter();
      rumbleFilter.type = 'lowpass';
      rumbleFilter.frequency.setValueAtTime(165 + power * 45, now);
      rumbleFilter.frequency.exponentialRampToValueAtTime(52, now + duration);
      rumbleFilter.Q.setValueAtTime(1.4, now);

      const rumbleGain = audioCtx.createGain();
      rumbleGain.gain.setValueAtTime(0.0001, now);
      rumbleGain.gain.linearRampToValueAtTime(0.42 * power, now + 0.08);
      rumbleGain.gain.exponentialRampToValueAtTime(0.16 * power, now + 0.55);
      // Secondary rolling echo swell
      rumbleGain.gain.linearRampToValueAtTime(0.28 * power, now + 0.95);
      rumbleGain.gain.exponentialRampToValueAtTime(0.11 * power, now + 1.65);
      // Distant tail rumble
      rumbleGain.gain.linearRampToValueAtTime(0.15 * power, now + 2.05);
      rumbleGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      src.connect(rumbleFilter);
      rumbleFilter.connect(rumbleGain);
      rumbleGain.connect(masterGain);

      // Brief atmospheric crackle burst at onset
      const crackleFilter = audioCtx.createBiquadFilter();
      crackleFilter.type = 'bandpass';
      crackleFilter.frequency.setValueAtTime(420 + power * 240, now);
      crackleFilter.Q.setValueAtTime(1.1, now);

      const crackleGain = audioCtx.createGain();
      crackleGain.gain.setValueAtTime(0.0001, now);
      crackleGain.gain.linearRampToValueAtTime(0.16 * power, now + 0.025);
      crackleGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

      src.connect(crackleFilter);
      crackleFilter.connect(crackleGain);
      crackleGain.connect(masterGain);

      const offset = (Math.random() * 0.7) * pinkBuffer.duration;
      src.start(now, offset);
      src.stop(now + duration + 0.08);

      src.onended = () => {
        try {
          src.disconnect();
          rumbleFilter.disconnect();
          rumbleGain.disconnect();
          crackleFilter.disconnect();
          crackleGain.disconnect();
        } catch {
          // Ignore already disconnected nodes
        }
      };
    } catch {
      // Safe no-op
    }
  }

  function dispose() {
    disposed = true;
    try {
      if (rainSource) {
        rainSource.stop();
        rainSource.disconnect();
      }
      if (windSource) {
        windSource.stop();
        windSource.disconnect();
      }
      if (audioCtx && typeof audioCtx.close === 'function') {
        const p = audioCtx.close();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {});
        }
      }
    } catch {
      // Ignore cleanup errors
    }
    audioCtx = null;
    pinkBuffer = null;
    masterGain = null;
    rainHighGain = null;
    rainBodyGain = null;
    rainBandpass = null;
    windGain = null;
    windFilter = null;
    rainSource = null;
    windSource = null;
    initialized = false;
  }

  return {
    unlockAudio,
    setMuted,
    isMuted,
    updateMix,
    playThunder,
    dispose,
  };
}

// ============================================================================
// Main Weather System Factory
// ============================================================================
export function createWeatherSystem(scene, world, renderer) {
  const presets = WEATHER_PRESETS;
  const rand = createSeededRandom(0x41a7e209);
  const weatherGroup = new THREE.Group();
  weatherGroup.name = 'WeatherSystem';
  if (scene) {
    scene.add(weatherGroup);
  }

  // --------------------------------------------------------------------------
  // 1. Smooth Weather Blending State
  // --------------------------------------------------------------------------
  let currentIndex = 0;
  let blendProgress = 1.0;
  let internalElapsed = 0;

  function makeNumericSnapshot(preset) {
    const dir = normalizeDir2(
      preset.windDirection ? preset.windDirection[0] : 0.8,
      preset.windDirection ? preset.windDirection[1] : 0.6
    );
    return {
      fogDensityMul: preset.fogDensityMul ?? 1.0,
      fogColorBlend: preset.fogColorBlend ?? 0.0,
      lightDim: preset.lightDim ?? 1.0,
      cloudDarken: preset.cloudDarken ?? 0.0,
      cloudOpacity: preset.cloudOpacity ?? 0.92,
      rainIntensity: preset.rainIntensity ?? 0.0,
      windStrength: preset.windStrength ?? 0.18,
      windDirX: dir[0],
      windDirZ: dir[1],
      waveChop: preset.waveChop ?? 1.0,
      lightningFreq: preset.lightningFreq ?? 0.0,
      wetness: preset.wetness ?? 0.0,
      ambientAudioGain: preset.ambientAudioGain ?? 0.15,
    };
  }

  const initialPreset = presets[0];
  const blendFrom = makeNumericSnapshot(initialPreset);
  const blendTo = makeNumericSnapshot(initialPreset);
  const blended = makeNumericSnapshot(initialPreset);

  const blendFromFogTint = new THREE.Color(initialPreset.fogTint ?? 0xd8ecff);
  const blendToFogTint = new THREE.Color(initialPreset.fogTint ?? 0xd8ecff);
  const blendedFogTint = new THREE.Color(initialPreset.fogTint ?? 0xd8ecff);

  let lightningFlash = 0;
  let mistIntensity = 0;

  // Pre-allocated object passed to world.applyWeatherVisuals every frame (zero GC churn)
  const visualPayload = {
    fogDensityMul: blended.fogDensityMul,
    fogColorBlend: blended.fogColorBlend,
    fogTint: blendedFogTint.getHex(),
    lightDim: blended.lightDim,
    cloudDarken: blended.cloudDarken,
    cloudOpacity: blended.cloudOpacity,
    waveChop: blended.waveChop,
    wetness: blended.wetness,
    lightningFlash: 0,
  };

  function computeMistIntensity() {
    // High in Coastal Fog (~0.95) & Thunderstorm (~0.82), soft in Rain (~0.45), 0 in Clear
    const fogExcess = Math.max(0, blended.fogDensityMul - 1.05);
    return clamp(fogExcess * 0.42 + blended.fogColorBlend * 0.72 + blended.rainIntensity * 0.18, 0, 1);
  }

  function syncVisualPayload() {
    visualPayload.fogDensityMul = blended.fogDensityMul;
    visualPayload.fogColorBlend = blended.fogColorBlend;
    visualPayload.fogTint = blendedFogTint.getHex();
    visualPayload.lightDim = blended.lightDim;
    visualPayload.cloudDarken = blended.cloudDarken;
    visualPayload.cloudOpacity = blended.cloudOpacity;
    visualPayload.waveChop = blended.waveChop;
    visualPayload.wetness = blended.wetness;
    visualPayload.lightningFlash = lightningFlash;
  }

  function applyWorldVisuals() {
    syncVisualPayload();
    if (world && typeof world.applyWeatherVisuals === 'function') {
      world.applyWeatherVisuals(visualPayload);
    }
  }

  // --------------------------------------------------------------------------
  // 2. 3D Falling Rain Streaks (THREE.LineSegments, zero per-frame allocations)
  // --------------------------------------------------------------------------
  const dropX = new Float32Array(RAIN_COUNT);
  const dropY = new Float32Array(RAIN_COUNT);
  const dropZ = new Float32Array(RAIN_COUNT);
  const dropSpeedMul = new Float32Array(RAIN_COUNT);
  const dropLenMul = new Float32Array(RAIN_COUNT);

  const rainPositions = new Float32Array(RAIN_COUNT * 6);
  const rainColors = new Float32Array(RAIN_COUNT * 6);

  for (let i = 0; i < RAIN_COUNT; i++) {
    dropX[i] = (rand() - 0.5) * RAIN_SPAN_X;
    dropY[i] = rand() * RAIN_SPAN_Y - RAIN_BELOW_Y;
    dropZ[i] = (rand() - 0.5) * RAIN_SPAN_Z;
    dropSpeedMul[i] = 0.82 + rand() * 0.4;
    dropLenMul[i] = 0.76 + rand() * 0.56;

    const cIdx = i * 6;
    const bright = 0.86 + rand() * 0.14;
    // Head (bottom) brighter crisp silver-blue
    rainColors[cIdx] = 0.78 * bright;
    rainColors[cIdx + 1] = 0.88 * bright;
    rainColors[cIdx + 2] = 0.99 * bright;
    // Tail (top) softer tapered mist-blue
    rainColors[cIdx + 3] = 0.42 * bright;
    rainColors[cIdx + 4] = 0.55 * bright;
    rainColors[cIdx + 5] = 0.72 * bright;
  }

  const rainGeometry = new THREE.BufferGeometry();
  const rainPosAttr = new THREE.BufferAttribute(rainPositions, 3);
  rainPosAttr.setUsage(THREE.DynamicDrawUsage);
  rainGeometry.setAttribute('position', rainPosAttr);
  rainGeometry.setAttribute('color', new THREE.BufferAttribute(rainColors, 3));
  rainGeometry.setDrawRange(0, 0);

  const rainMaterial = new THREE.LineBasicMaterial({
    color: 0xdceeff,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: true,
  });

  const rainLines = new THREE.LineSegments(rainGeometry, rainMaterial);
  rainLines.name = 'RainStreaks';
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  rainLines.renderOrder = 4;
  weatherGroup.add(rainLines);

  // --------------------------------------------------------------------------
  // 3. Soft Drifting Coastal Mist (Local Sprites + Shoreline Mist Ribbons)
  // --------------------------------------------------------------------------
  const mistTexture = createMistTexture();
  const mistGroup = new THREE.Group();
  mistGroup.name = 'CoastalMist';
  mistGroup.visible = false;
  weatherGroup.add(mistGroup);

  const localMistBatch = createInstancedBillboards({
    count: LOCAL_MIST_COUNT,
    map: mistTexture,
    color: 0xdce7f2,
    renderOrder: 3,
    name: 'LocalCoastalMist',
  });
  mistGroup.add(localMistBatch.mesh);

  const localMistItems = [];
  for (let i = 0; i < LOCAL_MIST_COUNT; i++) {
    localMistItems.push({
      x: (rand() - 0.5) * LOCAL_MIST_SPAN,
      baseY: SEA_LEVEL + 2.2 + rand() * 14.5,
      z: (rand() - 0.5) * LOCAL_MIST_SPAN,
      width: 20 + rand() * 20,
      height: 8 + rand() * 7,
      speedMul: 0.65 + rand() * 0.75,
      bobPhase: rand() * Math.PI * 2,
      bobAmp: 0.5 + rand() * 1.1,
      opacityScale: 0.16 + rand() * 0.14,
      followPlayerY: i < 12, // Half hug player altitude when gliding, half hug sea/lowlands
      relY: -3 + rand() * 11,
    });
  }

  const shoreMistBatch = createInstancedPlanes({
    count: SHORE_MIST_COUNT,
    map: mistTexture,
    color: 0xd8e6f2,
    renderOrder: 2,
    name: 'ShoreCoastalMist',
  });
  mistGroup.add(shoreMistBatch.mesh);

  const shoreMistItems = [];
  const shoreRadiusBase = (typeof ISLAND_RADIUS === 'number' ? ISLAND_RADIUS : 220) * 0.72;
  for (let i = 0; i < SHORE_MIST_COUNT; i++) {
    const angle = (i / SHORE_MIST_COUNT) * Math.PI * 2 + (rand() - 0.5) * 0.25;
    const dist = shoreRadiusBase * (0.72 + rand() * 0.45);
    shoreMistItems.push({
      angle,
      radius: dist,
      sx: 34 + rand() * 28,
      sz: 24 + rand() * 24,
      rotY: rand() * Math.PI * 2,
      angularSpeed: (rand() < 0.5 ? -1 : 1) * (0.008 + rand() * 0.012),
      baseY: SEA_LEVEL + 1.5 + rand() * 4.0,
      bobPhase: rand() * Math.PI * 2,
      spinSpeed: (rand() - 0.5) * 0.08,
      opacityScale: 0.18 + rand() * 0.14,
    });
  }

  // --------------------------------------------------------------------------
  // 4. Thunderstorm Lightning Bolts, Cloud Flash & Delayed Thunder Queue
  // --------------------------------------------------------------------------
  const lightningGroup = new THREE.Group();
  lightningGroup.name = 'LightningBolts';
  lightningGroup.visible = false;
  weatherGroup.add(lightningGroup);

  const mainBoltPositions = new Float32Array(BOLT_MAIN_VERTS * 3);
  const mainBoltGeo = new THREE.BufferGeometry();
  const mainBoltAttr = new THREE.BufferAttribute(mainBoltPositions, 3);
  mainBoltAttr.setUsage(THREE.DynamicDrawUsage);
  mainBoltGeo.setAttribute('position', mainBoltAttr);

  const mainBoltMat = new THREE.LineBasicMaterial({
    color: 0xf4f9ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const mainBoltLine = new THREE.Line(mainBoltGeo, mainBoltMat);
  mainBoltLine.frustumCulled = false;
  mainBoltLine.renderOrder = 6;
  lightningGroup.add(mainBoltLine);

  // Secondary electric-blue glow bolt offset slightly from main spine
  const glowBoltPositions = new Float32Array(BOLT_MAIN_VERTS * 3);
  const glowBoltGeo = new THREE.BufferGeometry();
  const glowBoltAttr = new THREE.BufferAttribute(glowBoltPositions, 3);
  glowBoltAttr.setUsage(THREE.DynamicDrawUsage);
  glowBoltGeo.setAttribute('position', glowBoltAttr);

  const glowBoltMat = new THREE.LineBasicMaterial({
    color: 0x7bc2ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const glowBoltLine = new THREE.Line(glowBoltGeo, glowBoltMat);
  glowBoltLine.frustumCulled = false;
  glowBoltLine.renderOrder = 5;
  lightningGroup.add(glowBoltLine);

  // Pre-allocated forked lightning branches
  const branchBolts = [];
  for (let b = 0; b < BOLT_BRANCH_COUNT; b++) {
    const arr = new Float32Array(BOLT_BRANCH_VERTS * 3);
    const geo = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(arr, 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr);
    const mat = new THREE.LineBasicMaterial({
      color: 0xbce2ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    line.renderOrder = 5;
    lightningGroup.add(line);
    branchBolts.push({ positions: arr, attr, geometry: geo, material: mat, line });
  }

  // Cloud-origin illumination glow sprite
  const cloudFlashMat = new THREE.SpriteMaterial({
    map: mistTexture,
    color: 0xd6ecff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const cloudFlashSprite = new THREE.Sprite(cloudFlashMat);
  cloudFlashSprite.scale.set(110, 70, 1);
  cloudFlashSprite.renderOrder = 5;
  lightningGroup.add(cloudFlashSprite);

  // Brief scene flash directional light (no shadow map for high FPS)
  const flashLight = new THREE.DirectionalLight(0xcbe6ff, 0);
  flashLight.castShadow = false;
  flashLight.visible = false;
  weatherGroup.add(flashLight);

  // Lightning state & zero-allocation pending thunder slots
  let strikeActive = false;
  let strikeAge = 0;
  let nextStrikeTimer = 3.2;
  let strikeIntensity = 1.0;

  const pendingThunders = [];
  for (let i = 0; i < MAX_PENDING_THUNDER; i++) {
    pendingThunders.push({ active: false, delay: 0, intensity: 1.0 });
  }

  const audio = createWeatherAudio();

  // Scratch vectors & colors reused across frames (zero per-frame heap allocations)
  const tmpCamForward = new THREE.Vector3(0, 0, -1);
  const tmpMistColor = new THREE.Color();
  const tmpWhite = new THREE.Color(0xf0f6fc);
  const tmpRainColor = new THREE.Color();
  const tmpRainBase = new THREE.Color(0xd2e6fa);
  const tmpLightningTint = new THREE.Color(0xffffff);
  const cachedWind = { x: 0, y: 0, z: 0, strength: 0, turbulence: 0 };
  const cachedBlendedState = {
    id: 'clear',
    fogDensityMul: 1,
    fogColorBlend: 0,
    fogTint: 0xd8ecff,
    lightDim: 1,
    cloudDarken: 0,
    cloudOpacity: 0.92,
    rainIntensity: 0,
    windStrength: 0.18,
    windDirection: [0.8, 0.6],
    waveChop: 1,
    lightningFreq: 0,
    wetness: 0,
    ambientAudioGain: 0.15,
    lightningFlash: 0,
    mistIntensity: 0,
    blendProgress: 1,
  };

  function scheduleThunder(delaySec, intensity) {
    for (let i = 0; i < MAX_PENDING_THUNDER; i++) {
      if (!pendingThunders[i].active) {
        pendingThunders[i].active = true;
        pendingThunders[i].delay = delaySec;
        pendingThunders[i].intensity = intensity;
        return;
      }
    }
    // Overwrite oldest slot if all full
    pendingThunders[0].active = true;
    pendingThunders[0].delay = delaySec;
    pendingThunders[0].intensity = intensity;
  }

  function triggerLightningStrike(focusX, focusY, focusZ, camera) {
    // Choose a dramatic sky azimuth generally visible ahead of the camera when available
    let baseAngle = rand() * Math.PI * 2;
    if (camera && typeof camera.getWorldDirection === 'function') {
      camera.getWorldDirection(tmpCamForward);
      if (Math.hypot(tmpCamForward.x, tmpCamForward.z) > 0.05) {
        baseAngle = Math.atan2(tmpCamForward.z, tmpCamForward.x) + (rand() - 0.5) * 2.1;
      }
    }

    const dist = 145 + rand() * 115;
    const dirX = Math.cos(baseAngle);
    const dirZ = Math.sin(baseAngle);
    const perpX = -dirZ;
    const perpZ = dirX;

    const topX = focusX + dirX * dist;
    const topY = Math.max(focusY + 95, 148) + rand() * 34;
    const topZ = focusZ + dirZ * dist;

    const botX = topX + perpX * (rand() - 0.5) * 26;
    const botY = SEA_LEVEL + 6 + rand() * 30;
    const botZ = topZ + perpZ * (rand() - 0.5) * 26;

    // Build jagged main lightning spine in-place
    let driftPerp = 0;
    let driftRad = 0;
    for (let i = 0; i < BOLT_MAIN_VERTS; i++) {
      const frac = i / (BOLT_MAIN_VERTS - 1);
      const envelope = Math.sin(frac * Math.PI);
      if (i > 0 && i < BOLT_MAIN_VERTS - 1) {
        driftPerp = driftPerp * 0.55 + (rand() - 0.5) * 14.5;
        driftRad = driftRad * 0.55 + (rand() - 0.5) * 9.5;
      } else {
        driftPerp = 0;
        driftRad = 0;
      }

      const vx = lerp(topX, botX, frac) + (perpX * driftPerp + dirX * driftRad) * envelope;
      const vy = lerp(topY, botY, frac) + (rand() - 0.5) * 2.5 * envelope;
      const vz = lerp(topZ, botZ, frac) + (perpZ * driftPerp + dirZ * driftRad) * envelope;

      const idx = i * 3;
      mainBoltPositions[idx] = vx;
      mainBoltPositions[idx + 1] = vy;
      mainBoltPositions[idx + 2] = vz;

      // Slight offset for glowing aura double-line
      const j = (0.7 + rand() * 0.9) * envelope;
      glowBoltPositions[idx] = vx + perpX * j;
      glowBoltPositions[idx + 1] = vy;
      glowBoltPositions[idx + 2] = vz + perpZ * j;
    }
    mainBoltAttr.needsUpdate = true;
    glowBoltAttr.needsUpdate = true;

    // Build 2 forked branches from upper-mid vertices
    for (let b = 0; b < BOLT_BRANCH_COUNT; b++) {
      const branch = branchBolts[b];
      const anchorVert = (b === 0 ? 4 : 8) + Math.floor(rand() * 3);
      const aIdx = anchorVert * 3;
      let bx = mainBoltPositions[aIdx];
      let by = mainBoltPositions[aIdx + 1];
      let bz = mainBoltPositions[aIdx + 2];

      const sideSign = b === 0 ? (rand() < 0.5 ? -1 : 1) : (rand() < 0.5 ? 1 : -1);
      const stepX = perpX * sideSign * (5.2 + rand() * 3.8) + dirX * (rand() - 0.5) * 3.5;
      const stepY = -(8.5 + rand() * 4.5);
      const stepZ = perpZ * sideSign * (5.2 + rand() * 3.8) + dirZ * (rand() - 0.5) * 3.5;

      for (let v = 0; v < BOLT_BRANCH_VERTS; v++) {
        const vIdx = v * 3;
        branch.positions[vIdx] = bx;
        branch.positions[vIdx + 1] = by;
        branch.positions[vIdx + 2] = bz;

        bx += stepX * (0.72 + rand() * 0.55) + (rand() - 0.5) * 4.0;
        by += stepY * (0.75 + rand() * 0.45);
        bz += stepZ * (0.72 + rand() * 0.55) + (rand() - 0.5) * 4.0;
      }
      branch.attr.needsUpdate = true;
    }

    cloudFlashSprite.position.set(topX, topY - 6, topZ);
    flashLight.position.set(topX - focusX, Math.max(80, topY - focusY), topZ - focusZ);

    strikeActive = true;
    strikeAge = 0;
    // Closer bolts flash slightly brighter & rumble sooner/stronger
    const proximity = clamp(1.0 - (dist - 145) / 140, 0.35, 1.0);
    strikeIntensity = 0.78 + proximity * 0.22;
    lightningGroup.visible = true;

    // Schedule rolling thunder 0.5–1.5s after the lightning bolt
    const thunderDelay = 0.5 + (1.0 - proximity) * 0.65 + rand() * 0.35;
    scheduleThunder(clamp(thunderDelay, 0.5, 1.5), 0.72 + proximity * 0.38);
  }

  function evaluateFlashEnvelope(age) {
    if (age < 0 || age >= FLASH_DURATION) return 0;
    // Double-pulse lightning flash: primary sharp strike + rapid restrike glow
    if (age < 0.03) {
      return age / 0.03;
    }
    if (age < 0.11) {
      return lerp(1.0, 0.16, (age - 0.03) / 0.08);
    }
    if (age < 0.15) {
      return lerp(0.16, 0.88, (age - 0.11) / 0.04);
    }
    const tail = (age - 0.15) / (FLASH_DURATION - 0.15);
    return 0.88 * Math.pow(1 - tail, 2.2);
  }

  // --------------------------------------------------------------------------
  // 5. Preset Resolution & Smooth Transitions
  // --------------------------------------------------------------------------
  function resolveWeatherIndex(indexOrName) {
    if (typeof indexOrName === 'number' && Number.isFinite(indexOrName)) {
      const len = presets.length;
      return ((Math.floor(indexOrName) % len) + len) % len;
    }
    if (typeof indexOrName === 'string') {
      const needle = indexOrName.trim().toLowerCase();
      const found = presets.findIndex(
        (p) => p.id.toLowerCase() === needle || p.name.toLowerCase() === needle
      );
      if (found !== -1) return found;
    }
    return currentIndex;
  }

  function setWeather(indexOrName) {
    const nextIndex = resolveWeatherIndex(indexOrName);
    if (nextIndex === currentIndex) {
      return presets[currentIndex];
    }

    // Snapshot current smoothly blended values as new blend start
    blendFrom.fogDensityMul = blended.fogDensityMul;
    blendFrom.fogColorBlend = blended.fogColorBlend;
    blendFrom.lightDim = blended.lightDim;
    blendFrom.cloudDarken = blended.cloudDarken;
    blendFrom.cloudOpacity = blended.cloudOpacity;
    blendFrom.rainIntensity = blended.rainIntensity;
    blendFrom.windStrength = blended.windStrength;
    blendFrom.windDirX = blended.windDirX;
    blendFrom.windDirZ = blended.windDirZ;
    blendFrom.waveChop = blended.waveChop;
    blendFrom.lightningFreq = blended.lightningFreq;
    blendFrom.wetness = blended.wetness;
    blendFrom.ambientAudioGain = blended.ambientAudioGain;
    blendFromFogTint.copy(blendedFogTint);

    const target = presets[nextIndex];
    const targetSnap = makeNumericSnapshot(target);
    blendTo.fogDensityMul = targetSnap.fogDensityMul;
    blendTo.fogColorBlend = targetSnap.fogColorBlend;
    blendTo.lightDim = targetSnap.lightDim;
    blendTo.cloudDarken = targetSnap.cloudDarken;
    blendTo.cloudOpacity = targetSnap.cloudOpacity;
    blendTo.rainIntensity = targetSnap.rainIntensity;
    blendTo.windStrength = targetSnap.windStrength;
    blendTo.windDirX = targetSnap.windDirX;
    blendTo.windDirZ = targetSnap.windDirZ;
    blendTo.waveChop = targetSnap.waveChop;
    blendTo.lightningFreq = targetSnap.lightningFreq;
    blendTo.wetness = targetSnap.wetness;
    blendTo.ambientAudioGain = targetSnap.ambientAudioGain;
    blendToFogTint.set(target.fogTint ?? 0xd8ecff);

    currentIndex = nextIndex;
    blendProgress = 0.0;

    // Trigger an early atmospheric bolt soon after entering Thunderstorm
    if ((target.lightningFreq ?? 0) > 0.2) {
      nextStrikeTimer = Math.min(nextStrikeTimer, 1.8 + rand() * 1.3);
    }

    return presets[currentIndex];
  }

  function cycleWeather() {
    return setWeather((currentIndex + 1) % presets.length);
  }

  // --------------------------------------------------------------------------
  // 6. Subtle Wind & Turbulence Physics
  // --------------------------------------------------------------------------
  function getWindVector(pos, elapsedTime) {
    const px = pos && Number.isFinite(pos.x) ? pos.x : 0;
    const py = pos && Number.isFinite(pos.y) ? pos.y : 10;
    const pz = pos && Number.isFinite(pos.z) ? pos.z : 0;
    const t = Number.isFinite(elapsedTime) ? elapsedTime : internalElapsed;

    const w = blended.windStrength;
    const rain = blended.rainIntensity;
    const storm = blended.lightningFreq;

    // Smooth curve calibrated to preset targets:
    // Clear (~0.6 u/s), Coastal Fog (~1.0 u/s), Rain (~2.4 u/s), Thunderstorm (~4.2 u/s)
    const baseHorizSpeed = Math.max(0, w * 4.1 - 0.14 + rain * 0.28);
    const turbulence = clamp(w * 0.42 + storm * 0.48 + rain * 0.12 - 0.02, 0.04, 1.0);

    // Organic spatial + temporal gust modulation
    const gustWave =
      Math.sin(t * 0.85 + px * 0.017 + pz * 0.013) * 0.55 +
      Math.sin(t * 1.92 - px * 0.029 + py * 0.021) * 0.45;
    const gustMul = 1.0 + gustWave * (0.08 + turbulence * 0.22);

    // Slight smooth altitude boost when soaring high above the archipelago
    const altBoost = 1.0 + clamp((py - 14) / 95, 0, 0.2);
    const horizSpeed = baseHorizSpeed * gustMul * altBoost;

    // Subtle lateral cross-eddy perpendicular to primary wind direction
    const crossWave = Math.sin(t * 1.28 - px * 0.023 + pz * 0.027);
    const crossSpeed = crossWave * baseHorizSpeed * (0.04 + turbulence * 0.14);

    const dx = blended.windDirX;
    const dz = blended.windDirZ;
    const perpX = -dz;
    const perpZ = dx;

    const vx = dx * horizSpeed + perpX * crossSpeed;
    const vz = dz * horizSpeed + perpZ * crossSpeed;

    // Vertical wind component:
    // - Clear/Fog: gentle ±0.05u/s air shimmer
    // - Rain: slight downward rain weight (-0.25..-0.35 u/s)
    // - Thunderstorm: oscillating vertical gust up to ±1.2 u/s
    const gentleFloat = Math.sin(t * 0.72 + px * 0.019 - pz * 0.017) * 0.05;
    const rainWeight = -rain * (1.0 - storm * 0.55) * 0.34;
    const stormVertical =
      storm *
      (Math.sin(t * 1.38 + px * 0.022 + pz * 0.018) * 0.74 +
        Math.cos(t * 2.48 - px * 0.031 + py * 0.024) * 0.46);
    const vy = gentleFloat + rainWeight + stormVertical;

    cachedWind.x = vx;
    cachedWind.y = vy;
    cachedWind.z = vz;
    cachedWind.strength = Math.hypot(vx, vy, vz);
    cachedWind.turbulence = turbulence;
    return cachedWind;
  }

  function getBlendedState() {
    const active = presets[currentIndex];
    cachedBlendedState.id = active ? active.id : 'clear';
    cachedBlendedState.fogDensityMul = blended.fogDensityMul;
    cachedBlendedState.fogColorBlend = blended.fogColorBlend;
    cachedBlendedState.fogTint = blendedFogTint.getHex();
    cachedBlendedState.lightDim = blended.lightDim;
    cachedBlendedState.cloudDarken = blended.cloudDarken;
    cachedBlendedState.cloudOpacity = blended.cloudOpacity;
    cachedBlendedState.rainIntensity = blended.rainIntensity;
    cachedBlendedState.windStrength = blended.windStrength;
    cachedBlendedState.windDirection[0] = blended.windDirX;
    cachedBlendedState.windDirection[1] = blended.windDirZ;
    cachedBlendedState.waveChop = blended.waveChop;
    cachedBlendedState.lightningFreq = blended.lightningFreq;
    cachedBlendedState.wetness = blended.wetness;
    cachedBlendedState.ambientAudioGain = blended.ambientAudioGain;
    cachedBlendedState.lightningFlash = lightningFlash;
    cachedBlendedState.mistIntensity = mistIntensity;
    cachedBlendedState.blendProgress = blendProgress;
    return cachedBlendedState;
  }

  // --------------------------------------------------------------------------
  // 7. Frame Update Loop (zero per-frame heap allocations)
  // --------------------------------------------------------------------------
  function updateBlending(safeDt) {
    if (blendProgress < 1.0) {
      blendProgress = Math.min(1.0, blendProgress + safeDt / BLEND_DURATION);
      const eased = easeInOutSmooth(blendProgress);
      blended.fogDensityMul = lerp(blendFrom.fogDensityMul, blendTo.fogDensityMul, eased);
      blended.fogColorBlend = lerp(blendFrom.fogColorBlend, blendTo.fogColorBlend, eased);
      blended.lightDim = lerp(blendFrom.lightDim, blendTo.lightDim, eased);
      blended.cloudDarken = lerp(blendFrom.cloudDarken, blendTo.cloudDarken, eased);
      blended.cloudOpacity = lerp(blendFrom.cloudOpacity, blendTo.cloudOpacity, eased);
      blended.rainIntensity = lerp(blendFrom.rainIntensity, blendTo.rainIntensity, eased);
      blended.windStrength = lerp(blendFrom.windStrength, blendTo.windStrength, eased);
      blended.waveChop = lerp(blendFrom.waveChop, blendTo.waveChop, eased);
      blended.lightningFreq = lerp(blendFrom.lightningFreq, blendTo.lightningFreq, eased);
      blended.wetness = lerp(blendFrom.wetness, blendTo.wetness, eased);
      blended.ambientAudioGain = lerp(blendFrom.ambientAudioGain, blendTo.ambientAudioGain, eased);

      const rawDx = lerp(blendFrom.windDirX, blendTo.windDirX, eased);
      const rawDz = lerp(blendFrom.windDirZ, blendTo.windDirZ, eased);
      const dirLen = Math.hypot(rawDx, rawDz);
      if (dirLen > 1e-4) {
        blended.windDirX = rawDx / dirLen;
        blended.windDirZ = rawDz / dirLen;
      } else {
        blended.windDirX = blendTo.windDirX;
        blended.windDirZ = blendTo.windDirZ;
      }

      blendedFogTint.lerpColors(blendFromFogTint, blendToFogTint, eased);
    }
    mistIntensity = computeMistIntensity();
  }

  function updateRain(safeDt, focusX, focusY, focusZ, camera) {
    const rain = blended.rainIntensity;
    if (rain <= 0.01) {
      if (rainLines.visible) {
        rainLines.visible = false;
      }
      return;
    }

    rainLines.visible = true;
    const activeDrops = Math.max(1, Math.floor(RAIN_COUNT * clamp(rain * 1.15, 0.08, 1.0)));
    rainGeometry.setDrawRange(0, activeDrops * 2);

    // Shift rain wrap box slightly ahead of camera so the view frustum stays densely filled
    let boxX = focusX;
    let boxY = focusY;
    let boxZ = focusZ;
    if (camera && typeof camera.getWorldDirection === 'function') {
      camera.getWorldDirection(tmpCamForward);
      boxX += tmpCamForward.x * 7.5;
      boxZ += tmpCamForward.z * 7.5;
    }

    const minX = boxX - RAIN_HALF_X;
    const minY = boxY - RAIN_BELOW_Y;
    const minZ = boxZ - RAIN_HALF_Z;

    const fallSpeed = 27 + rain * 13;
    const windHoriz = (1.5 + blended.windStrength * 10.5);
    const windMoveX = blended.windDirX * windHoriz * safeDt;
    const windMoveZ = blended.windDirZ * windHoriz * safeDt;

    const baseLen = 1.05 + rain * 0.95;
    const slantRatio = (0.06 + blended.windStrength * 0.36);
    const slantDirX = blended.windDirX * slantRatio;
    const slantDirZ = blended.windDirZ * slantRatio;

    for (let i = 0; i < activeDrops; i++) {
      const nx = wrapCoord(dropX[i] + windMoveX, minX, RAIN_SPAN_X);
      const ny = wrapCoord(dropY[i] - fallSpeed * dropSpeedMul[i] * safeDt, minY, RAIN_SPAN_Y);
      const nz = wrapCoord(dropZ[i] + windMoveZ, minZ, RAIN_SPAN_Z);

      dropX[i] = nx;
      dropY[i] = ny;
      dropZ[i] = nz;

      const len = baseLen * dropLenMul[i];
      const vIdx = i * 6;
      // Head (bottom)
      rainPositions[vIdx] = nx;
      rainPositions[vIdx + 1] = ny;
      rainPositions[vIdx + 2] = nz;
      // Tail (top, slanted cleanly against active wind vector)
      rainPositions[vIdx + 3] = nx - slantDirX * len;
      rainPositions[vIdx + 4] = ny + len;
      rainPositions[vIdx + 5] = nz - slantDirZ * len;
    }

    rainPosAttr.needsUpdate = true;

    // Brighten rain slightly during lightning flashes
    tmpRainColor.copy(tmpRainBase).lerp(tmpLightningTint, lightningFlash * 0.65);
    rainMaterial.color.copy(tmpRainColor);
    rainMaterial.opacity = clamp(rain * 0.56 + lightningFlash * 0.16, 0, 0.75);
  }

  function updateMist(safeDt, focusX, focusY, focusZ, camX, camY, camZ) {
    if (mistIntensity <= 0.015 || !mistTexture) {
      if (mistGroup.visible) {
        mistGroup.visible = false;
      }
      return;
    }

    mistGroup.visible = true;

    // Tint mist harmoniously with blended fogTint, subtle sky fog color, and lightning flashes
    tmpMistColor.copy(blendedFogTint).lerp(tmpWhite, 0.32);
    if (scene && scene.fog && scene.fog.color) {
      tmpMistColor.lerp(scene.fog.color, 0.38);
    }
    if (lightningFlash > 0.005) {
      tmpMistColor.lerp(tmpLightningTint, lightningFlash * 0.42);
    }
    localMistBatch.material.uniforms.uColor.value.copy(tmpMistColor);
    shoreMistBatch.material.uniforms.uColor.value.copy(tmpMistColor);
    if (scene && scene.fog) {
      localMistBatch.setFog(scene.fog.color, scene.fog.density);
      shoreMistBatch.setFog(scene.fog.color, scene.fog.density);
    }

    const driftSpeed = 1.2 + blended.windStrength * 5.2;
    const driftX = blended.windDirX * driftSpeed * safeDt;
    const driftZ = blended.windDirZ * driftSpeed * safeDt;
    const minX = focusX - LOCAL_MIST_HALF;
    const minZ = focusZ - LOCAL_MIST_HALF;

    for (let i = 0; i < LOCAL_MIST_COUNT; i++) {
      const m = localMistItems[i];
      m.x = wrapCoord(m.x + driftX * m.speedMul, minX, LOCAL_MIST_SPAN);
      m.z = wrapCoord(m.z + driftZ * m.speedMul, minZ, LOCAL_MIST_SPAN);

      const targetY = m.followPlayerY
        ? Math.max(SEA_LEVEL + 2.0, focusY + m.relY)
        : m.baseY;
      const y = targetY + Math.sin(internalElapsed * 0.42 + m.bobPhase) * m.bobAmp;

      // Smoothly fade near camera lens and near wrap box edges so mist never pops
      const dxFocus = m.x - focusX;
      const dzFocus = m.z - focusZ;
      const horizDist = Math.hypot(dxFocus, dzFocus);
      const edgeFade = 1.0 - smoothstep(LOCAL_MIST_HALF * 0.66, LOCAL_MIST_HALF * 0.96, horizDist);

      const camDist = Math.hypot(m.x - camX, y - camY, m.z - camZ);
      const nearFade = smoothstep(5.5, 16.0, camDist);

      localMistBatch.setInstance(
        i,
        m.x,
        y,
        m.z,
        m.width,
        m.height,
        m.opacityScale * mistIntensity * edgeFade * nearFade
      );
    }
    localMistBatch.commit();

    // Coastal shoreline mist ribbons drifting gently around the island perimeter
    const shoreBoost = clamp(mistIntensity * 1.1, 0, 1);
    for (let i = 0; i < SHORE_MIST_COUNT; i++) {
      const s = shoreMistItems[i];
      s.angle += s.angularSpeed * (0.6 + blended.windStrength * 1.2) * safeDt;
      const sx = Math.cos(s.angle) * s.radius;
      const sz = Math.sin(s.angle) * s.radius;
      const sy = s.baseY + Math.sin(internalElapsed * 0.35 + s.bobPhase) * 0.7;

      s.rotY += s.spinSpeed * safeDt;

      const camDist = Math.hypot(sx - camX, sy - camY, sz - camZ);
      const nearFade = smoothstep(6.0, 18.0, camDist);

      shoreMistBatch.setInstance(
        i,
        sx,
        sy,
        sz,
        s.sx,
        s.sz,
        s.rotY,
        s.opacityScale * shoreBoost * nearFade
      );
    }
    shoreMistBatch.commit();
  }

  function updateLightning(safeDt, focusX, focusY, focusZ, camera) {
    // Process any scheduled thunder rumbles even if player switched out of Thunderstorm mid-delay
    for (let i = 0; i < MAX_PENDING_THUNDER; i++) {
      const slot = pendingThunders[i];
      if (!slot.active) continue;
      slot.delay -= safeDt;
      if (slot.delay <= 0) {
        slot.active = false;
        audio.playThunder(slot.intensity);
      }
    }

    // Advance active bolt flash animation
    if (strikeActive) {
      strikeAge += safeDt;
      const env = evaluateFlashEnvelope(strikeAge);
      if (strikeAge >= FLASH_DURATION || env <= 0.001) {
        strikeActive = false;
        lightningFlash = 0;
        lightningGroup.visible = false;
        flashLight.intensity = 0;
        flashLight.visible = false;
      } else {
        lightningFlash = clamp(env * strikeIntensity, 0, 1);
        mainBoltMat.opacity = clamp(lightningFlash * 1.05, 0, 1);
        glowBoltMat.opacity = clamp(lightningFlash * 0.65, 0, 0.8);
        for (let b = 0; b < BOLT_BRANCH_COUNT; b++) {
          branchBolts[b].material.opacity = clamp(lightningFlash * 0.85, 0, 0.9);
        }
        cloudFlashMat.opacity = clamp(lightningFlash * 0.72, 0, 0.82);

        flashLight.visible = true;
        flashLight.intensity = lightningFlash * 2.85;
      }
    } else {
      lightningFlash = 0;
      if (flashLight.visible) {
        flashLight.visible = false;
        flashLight.intensity = 0;
      }
    }

    // Trigger periodic lightning bolts when thunderstorm intensity is active
    const freq = blended.lightningFreq;
    if (freq > 0.08 && !strikeActive) {
      nextStrikeTimer -= safeDt * (0.45 + freq * 0.55);
      if (nextStrikeTimer <= 0) {
        triggerLightningStrike(focusX, focusY, focusZ, camera);
        nextStrikeTimer = 4.6 + rand() * 5.2;
      }
    }
  }

  function update(dt, elapsedTime, playerPos, camera) {
    const safeDt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
    internalElapsed = Number.isFinite(elapsedTime) ? elapsedTime : internalElapsed + safeDt;

    const focusX = playerPos && Number.isFinite(playerPos.x)
      ? playerPos.x
      : camera && camera.position
        ? camera.position.x
        : 0;
    const focusY = playerPos && Number.isFinite(playerPos.y)
      ? playerPos.y
      : camera && camera.position
        ? camera.position.y
        : 10;
    const focusZ = playerPos && Number.isFinite(playerPos.z)
      ? playerPos.z
      : camera && camera.position
        ? camera.position.z
        : 0;

    const camX = camera && camera.position ? camera.position.x : focusX;
    const camY = camera && camera.position ? camera.position.y : focusY + 4;
    const camZ = camera && camera.position ? camera.position.z : focusZ + 8;

    updateBlending(safeDt);
    updateLightning(safeDt, focusX, focusY, focusZ, camera);
    updateRain(safeDt, focusX, focusY, focusZ, camera);
    updateMist(safeDt, focusX, focusY, focusZ, camX, camY, camZ);

    // Sync world visuals every frame (fog, light dimming, clouds, wave chop, wetness, flash)
    applyWorldVisuals();

    // Update procedural weather audio layers
    audio.updateMix(
      blended.rainIntensity,
      blended.windStrength,
      blended.ambientAudioGain,
      Math.max(0, focusY - SEA_LEVEL),
      internalElapsed
    );
  }

  function dispose() {
    audio.dispose();

    rainGeometry.dispose();
    rainMaterial.dispose();

    localMistBatch.dispose();
    shoreMistBatch.dispose();
    if (mistTexture) {
      mistTexture.dispose();
    }

    mainBoltGeo.dispose();
    mainBoltMat.dispose();
    glowBoltGeo.dispose();
    glowBoltMat.dispose();
    for (let b = 0; b < branchBolts.length; b++) {
      branchBolts[b].geometry.dispose();
      branchBolts[b].material.dispose();
    }
    cloudFlashMat.dispose();

    if (scene) {
      scene.remove(weatherGroup);
    }
  }

  // Push initial Clear weather state to world immediately
  mistIntensity = computeMistIntensity();
  applyWorldVisuals();

  return {
    presets,
    getWeatherIndex: () => currentIndex,
    getCurrentWeather: () => presets[currentIndex],
    getBlendedState,
    setWeather,
    cycleWeather,
    getWindVector,
    unlockAudio: audio.unlockAudio,
    setMuted: audio.setMuted,
    isMuted: audio.isMuted,
    update,
    dispose,
  };
}
