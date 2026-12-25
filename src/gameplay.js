import * as THREE from 'three';
import { getCrystalLocations } from './terrain_math.js';

const COLLECTION_RADIUS = 3.6;

// Ascending C-Lydian crystal scale (C5 -> C6) for magical progressive chimes
const CRYSTAL_CHIME_FREQS = [
  523.25, // 1: C5
  587.33, // 2: D5
  659.25, // 3: E5
  739.99, // 4: F#5
  783.99, // 5: G5
  880.00, // 6: A5
  987.77, // 7: B5
  1046.50, // 8: C6
];

// Subtle atmospheric chords for sky presets (0: Daylight, 1: Golden Sunset, 2: Starlight)
const PRESET_CHORDS = [
  [349.23, 440.00, 523.25, 659.25], // Daylight: Fmaj7 bright open
  [293.66, 369.99, 440.00, 554.37], // Golden Sunset: Dmaj7 warm glow
  [261.63, 392.00, 493.88, 587.33], // Starlight: Cmaj9 ethereal
];

// Shimmering victory arpeggio (C5 -> C7)
const VICTORY_ARPEGGIO = [
  523.25,
  659.25,
  783.99,
  987.77,
  1174.66,
  1318.51,
  1567.98,
  2093.00,
];

function createRadialGlowTexture() {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.22)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function createSparkleTexture() {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.3, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.65, 'rgba(255, 255, 255, 0.18)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle 4-point star glint
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fillRect(half - 1, 6, 2, size - 12);
  ctx.fillRect(6, half - 1, size - 12, 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

// Atmospheric weather toggle motifs (0: Clear, 1: Coastal Fog, 2: Rain, 3: Thunderstorm)
const WEATHER_CHIME_PROFILES = [
  { notes: [523.25, 783.99], filterStart: 1200, filterEnd: 1850, noiseGain: 0.022, type: 'sine' },         // Clear: airy sunlit fifth
  { notes: [392.00, 523.25, 440.00], filterStart: 540, filterEnd: 780, noiseGain: 0.028, type: 'sine' },  // Coastal Fog: soft misty triad
  { notes: [587.33, 493.88, 392.00], filterStart: 1450, filterEnd: 920, noiseGain: 0.036, type: 'triangle' }, // Rain: descending droplets
  { notes: [196.00, 293.66, 440.00], filterStart: 320, filterEnd: 680, noiseGain: 0.052, type: 'triangle' },  // Thunderstorm: deep gust + rumble
];

// Warm marimba/harp pluck pitches for dialogue opening/advancing
const DIALOGUE_BLIP_NOTES = [440.00, 493.88, 523.25, 587.33];

// Joyful 4-note major triad shimmer for errand completion (C5 -> E5 -> G5 -> C6)
const ERRAND_COMPLETE_NOTES = [523.25, 659.25, 783.99, 1046.50];

function createAudioSynth() {
  let audioCtx = null;
  let muted = false;
  let noiseBuffer = null;
  let dialogueStep = 0;

  function ensureContext() {
    if (audioCtx) return audioCtx;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      audioCtx = new AudioCtx();
    } catch {
      audioCtx = null;
    }
    return audioCtx;
  }

  function ensureNoiseBuffer(ctx) {
    if (noiseBuffer) return noiseBuffer;
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.floor(sampleRate * 0.55);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.14) * 1.4));
    }
    noiseBuffer = buffer;
    return noiseBuffer;
  }

  function unlockAudio() {
    const ctx = ensureContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {});
        }
      }
    } catch {
      // Ignore audio resume restrictions in headless / locked environments
    }
  }

  function playTone(ctx, {
    freq,
    startTime,
    duration = 0.8,
    gainPeak = 0.12,
    type = 'sine',
    detune = 0,
    attack = 0.016,
  }) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (detune !== 0) {
      osc.detune.setValueAtTime(detune, startTime);
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.04);
  }

  function canPlay() {
    if (muted) return null;
    const ctx = ensureContext();
    if (!ctx) return null;
    try {
      if (ctx.state === 'suspended') {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {});
        }
      }
      if (ctx.state !== 'running') return null;
      return ctx;
    } catch {
      return null;
    }
  }

  function playCrystalChime(collectedStep) {
    const ctx = canPlay();
    if (!ctx) return;
    try {
      const idx = Math.max(0, Math.min(CRYSTAL_CHIME_FREQS.length - 1, collectedStep - 1));
      const baseFreq = CRYSTAL_CHIME_FREQS[idx];
      const now = ctx.currentTime;

      // Primary bell fundamental
      playTone(ctx, { freq: baseFreq, startTime: now, duration: 0.95, gainPeak: 0.14, type: 'sine' });
      // Shimmering octave harmonic
      playTone(ctx, { freq: baseFreq * 2, startTime: now, duration: 0.65, gainPeak: 0.055, type: 'triangle', detune: 4 });
      // Sparkling fifth follow-up chime
      playTone(ctx, { freq: baseFreq * 1.498, startTime: now + 0.075, duration: 0.85, gainPeak: 0.085, type: 'sine', detune: -3 });
      // High crystalline ping
      playTone(ctx, { freq: baseFreq * 3, startTime: now + 0.05, duration: 0.42, gainPeak: 0.025, type: 'sine' });
    } catch {
      // Never throw on Web Audio failures
    }
  }

  function playVictoryFanfare() {
    const ctx = canPlay();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + 0.08;

      // Rising luminous arpeggio
      VICTORY_ARPEGGIO.forEach((freq, i) => {
        const t = now + i * 0.085;
        const isLast = i === VICTORY_ARPEGGIO.length - 1;
        playTone(ctx, {
          freq,
          startTime: t,
          duration: isLast ? 2.1 : 1.15,
          gainPeak: isLast ? 0.14 : 0.095,
          type: 'sine',
        });
        playTone(ctx, {
          freq: freq * 2,
          startTime: t,
          duration: isLast ? 1.5 : 0.65,
          gainPeak: 0.032,
          type: 'triangle',
          detune: 5,
        });
      });

      // Warm sustained harmonic shimmer pad
      const padNotes = [261.63, 392.00, 523.25, 659.25];
      padNotes.forEach((freq) => {
        playTone(ctx, {
          freq,
          startTime: now + 0.12,
          duration: 2.5,
          gainPeak: 0.042,
          type: 'sine',
        });
      });
    } catch {
      // Never throw on Web Audio failures
    }
  }

  function playPresetChime(presetIndex = 0) {
    const ctx = canPlay();
    if (!ctx) return;
    try {
      const chord = PRESET_CHORDS[((presetIndex % PRESET_CHORDS.length) + PRESET_CHORDS.length) % PRESET_CHORDS.length];
      const now = ctx.currentTime;
      chord.forEach((freq, i) => {
        playTone(ctx, {
          freq,
          startTime: now + i * 0.045,
          duration: 0.72,
          gainPeak: 0.045,
          type: i === chord.length - 1 ? 'triangle' : 'sine',
          detune: i % 2 === 0 ? -2 : 2,
        });
      });
    } catch {
      // Never throw on Web Audio failures
    }
  }

  function playWeatherChime(weatherIndex = 0) {
    const ctx = canPlay();
    if (!ctx) return;
    try {
      const count = WEATHER_CHIME_PROFILES.length;
      const idx = ((Math.floor(weatherIndex) % count) + count) % count;
      const profile = WEATHER_CHIME_PROFILES[idx];
      const now = ctx.currentTime;

      // Subtle atmospheric filtered noise whoosh
      const buf = ensureNoiseBuffer(ctx);
      if (buf) {
        const src = ctx.createBufferSource();
        src.buffer = buf;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.setValueAtTime(1.6, now);
        filter.frequency.setValueAtTime(profile.filterStart, now);
        filter.frequency.exponentialRampToValueAtTime(profile.filterEnd, now + 0.36);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(profile.noiseGain, now + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);

        src.start(now);
        src.stop(now + 0.48);
      }

      // Delicate atmospheric tonal chime tailored to the weather mood
      profile.notes.forEach((freq, i) => {
        playTone(ctx, {
          freq,
          startTime: now + 0.02 + i * 0.055,
          duration: 0.62,
          gainPeak: 0.044,
          type: profile.type,
          detune: i % 2 === 0 ? -3 : 3,
        });
      });
    } catch {
      // Never throw on Web Audio failures
    }
  }

  function playDialogueBlip() {
    const ctx = canPlay();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const baseFreq = DIALOGUE_BLIP_NOTES[dialogueStep % DIALOGUE_BLIP_NOTES.length];
      dialogueStep = (dialogueStep + 1) % DIALOGUE_BLIP_NOTES.length;

      // Warm wooden marimba fundamental with quick organic decay
      playTone(ctx, {
        freq: baseFreq,
        startTime: now,
        duration: 0.21,
        gainPeak: 0.082,
        type: 'triangle',
        attack: 0.007,
      });
      // Soft wooden overtone knock (near 2x + gentle harp fifth)
      playTone(ctx, {
        freq: baseFreq * 1.5,
        startTime: now + 0.028,
        duration: 0.24,
        gainPeak: 0.042,
        type: 'sine',
        attack: 0.008,
      });
    } catch {
      // Never throw on Web Audio failures
    }
  }

  function playErrandCompleteChime() {
    const ctx = canPlay();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;

      // Joyful rising 4-note triad shimmer
      ERRAND_COMPLETE_NOTES.forEach((freq, i) => {
        const t = now + i * 0.075;
        const isLast = i === ERRAND_COMPLETE_NOTES.length - 1;
        playTone(ctx, {
          freq,
          startTime: t,
          duration: isLast ? 1.18 : 0.72,
          gainPeak: isLast ? 0.115 : 0.085,
          type: 'sine',
          attack: 0.012,
        });
        playTone(ctx, {
          freq: freq * 2,
          startTime: t + 0.01,
          duration: isLast ? 0.85 : 0.46,
          gainPeak: 0.034,
          type: 'triangle',
          detune: 4,
          attack: 0.01,
        });
      });

      // High airy sparkle glint at the peak
      playTone(ctx, {
        freq: 1318.51, // E6
        startTime: now + 0.26,
        duration: 0.9,
        gainPeak: 0.036,
        type: 'sine',
        attack: 0.015,
      });
    } catch {
      // Never throw on Web Audio failures
    }
  }

  let stepParity = 0;

  function playFootstep(surfaceType = 'terrain') {
    const ctx = canPlay();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      stepParity = 1 - stepParity;
      const pitchJitter = stepParity === 0 ? 1.0 : 1.09;

      if (surfaceType === 'pier') {
        // Resonant hollow wooden pier plank knock
        playTone(ctx, {
          freq: 145 * pitchJitter,
          startTime: now,
          duration: 0.085,
          gainPeak: 0.055,
          type: 'triangle',
          attack: 0.004,
        });
        playTone(ctx, {
          freq: 310 * pitchJitter,
          startTime: now,
          duration: 0.055,
          gainPeak: 0.028,
          type: 'sine',
          attack: 0.003,
        });
      } else {
        // Soft earthy grass / trail step brush + subtle low weight
        const buf = ensureNoiseBuffer(ctx);
        if (buf) {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          const filter = ctx.createBiquadFilter();
          filter.type = 'bandpass';
          filter.frequency.setValueAtTime(620 * pitchJitter, now);
          filter.Q.setValueAtTime(1.1, now);
          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(0.032, now + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
          src.connect(filter);
          filter.connect(gain);
          gain.connect(ctx.destination);
          src.start(now);
          src.stop(now + 0.09);
        }
        playTone(ctx, {
          freq: 92 * pitchJitter,
          startTime: now,
          duration: 0.065,
          gainPeak: 0.025,
          type: 'sine',
          attack: 0.005,
        });
      }
    } catch {
      // Never throw on Web Audio failures
    }
  }

  function playLandingThud(strength = 0.6, surfaceType = 'terrain') {
    const ctx = canPlay();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const s = Math.max(0.25, Math.min(1.0, Number(strength) || 0.6));

      // Low-end weighted impact punch
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const startFreq = surfaceType === 'pier' ? 140 : 105;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.11 * s, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.2);

      // Soft dust/wood scuff transient
      const buf = ensureNoiseBuffer(ctx);
      if (buf) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(surfaceType === 'pier' ? 950 : 680, now);
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.0001, now);
        nGain.gain.linearRampToValueAtTime(0.055 * s, now + 0.01);
        nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
        src.connect(filter);
        filter.connect(nGain);
        nGain.connect(ctx.destination);
        src.start(now);
        src.stop(now + 0.15);
      }
    } catch {
      // Never throw on Web Audio failures
    }
  }

  function setMuted(value) {
    muted = Boolean(value);
  }

  function isMuted() {
    return muted;
  }

  return {
    unlockAudio,
    setMuted,
    isMuted,
    playCrystalChime,
    playVictoryFanfare,
    playPresetChime,
    playWeatherChime,
    playDialogueBlip,
    playErrandCompleteChime,
    playFootstep,
    playLandingThud,
  };
}

export function createGameplay(scene) {
  const audio = createAudioSynth();
  const rootGroup = new THREE.Group();
  rootGroup.name = 'SkycrestCrystals';
  scene.add(rootGroup);

  const glowTexture = createRadialGlowTexture();
  const sparkleTexture = createSparkleTexture();

  // Shared geometries for crystals
  const outerGemGeo = new THREE.OctahedronGeometry(0.92, 0);
  outerGemGeo.scale(0.76, 1.48, 0.76);

  const innerCoreGeo = new THREE.OctahedronGeometry(0.46, 0);
  innerCoreGeo.scale(0.56, 1.15, 0.56);

  const ringGeo = new THREE.TorusGeometry(1.58, 0.044, 10, 48);
  const moteGeo = new THREE.OctahedronGeometry(0.14, 0);

  const rawLocations = getCrystalLocations();
  const crystals = [];
  let collectedCount = 0;

  rawLocations.forEach((loc, index) => {
    const baseColor = new THREE.Color(loc.color ?? 0x4ef2ff);
    const brightCoreColor = baseColor.clone().lerp(new THREE.Color(0xffffff), 0.72);

    const group = new THREE.Group();
    group.position.set(loc.x, loc.y, loc.z);
    group.name = `crystal-${loc.id}`;

    // Outer sculpted faceted crystal mesh
    const gemMat = new THREE.MeshStandardMaterial({
      color: baseColor,
      emissive: baseColor,
      emissiveIntensity: 1.45,
      roughness: 0.14,
      metalness: 0.25,
      flatShading: true,
    });
    const gemMesh = new THREE.Mesh(outerGemGeo, gemMat);
    gemMesh.castShadow = false;
    group.add(gemMesh);

    // Bright additive inner core
    const coreMat = new THREE.MeshBasicMaterial({
      color: brightCoreColor,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(innerCoreGeo, coreMat);
    group.add(coreMesh);

    // Luminous additive radial aura sprite
    let haloSprite = null;
    if (glowTexture) {
      const spriteMat = new THREE.SpriteMaterial({
        map: glowTexture,
        color: baseColor,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      haloSprite = new THREE.Sprite(spriteMat);
      haloSprite.scale.set(5.2, 5.2, 1);
      group.add(haloSprite);
    }

    // Delicate tilted orbital ring with twin glowing motes
    const ringPivot = new THREE.Group();
    ringPivot.rotation.set(0.46 + (index % 3) * 0.14, index * 0.7, 0.34);

    const ringMat = new THREE.MeshBasicMaterial({
      color: brightCoreColor,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI * 0.5;
    ringPivot.add(ringMesh);

    const moteMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const moteA = new THREE.Mesh(moteGeo, moteMat);
    moteA.position.set(1.58, 0, 0);
    ringPivot.add(moteA);

    const moteB = new THREE.Mesh(moteGeo, moteMat);
    moteB.position.set(-1.58, 0, 0);
    moteB.scale.setScalar(0.75);
    ringPivot.add(moteB);

    group.add(ringPivot);
    rootGroup.add(group);

    crystals.push({
      id: loc.id,
      name: loc.name,
      x: loc.x,
      y: loc.y,
      z: loc.z,
      location: loc.location,
      islandId: loc.islandId ?? null,
      color: loc.color ?? 0x4ef2ff,
      collected: false,
      phase: index * 0.92,
      group,
      gemMesh,
      gemMat,
      coreMesh,
      haloSprite,
      ringPivot,
      ringMat,
    });
  });

  // Pooled sparkle collection bursts — reuse geometry/materials instead of allocating per pickup
  const BURST_POOL = 3;
  const BURST_PARTICLES = 42;
  const burstPool = [];
  const burstColor = new THREE.Color();
  const burstBright = new THREE.Color();
  const burstWhite = new THREE.Color(0xffffff);

  for (let s = 0; s < BURST_POOL; s++) {
    const positions = new Float32Array(BURST_PARTICLES * 3);
    const velocities = new Float32Array(BURST_PARTICLES * 3);
    const colors = new Float32Array(BURST_PARTICLES * 3);
    const geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    const colAttr = new THREE.BufferAttribute(colors, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', posAttr);
    geometry.setAttribute('color', colAttr);

    const pointsMat = new THREE.PointsMaterial({
      size: 0.78,
      map: sparkleTexture || undefined,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const points = new THREE.Points(geometry, pointsMat);
    points.visible = false;
    rootGroup.add(points);

    const waveGeo = new THREE.TorusGeometry(0.65, 0.06, 8, 40);
    const waveMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const waveMesh = new THREE.Mesh(waveGeo, waveMat);
    waveMesh.rotation.x = Math.PI * 0.5;
    waveMesh.visible = false;
    rootGroup.add(waveMesh);

    burstPool.push({
      active: false,
      points,
      geometry,
      pointsMat,
      waveMesh,
      waveMat,
      positions,
      velocities,
      colors,
      age: 0,
      duration: 1.45,
      originY: 0,
    });
  }

  function spawnCollectionBurst(x, y, z, hexColor) {
    let slot = burstPool.find((b) => !b.active);
    if (!slot) slot = burstPool[0];

    burstColor.setHex(hexColor);
    burstBright.copy(burstColor).lerp(burstWhite, 0.55);

    for (let i = 0; i < BURST_PARTICLES; i++) {
      const i3 = i * 3;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 2.6 + Math.random() * 5.8;

      slot.positions[i3] = x + (Math.random() - 0.5) * 0.6;
      slot.positions[i3 + 1] = y + (Math.random() - 0.5) * 0.6;
      slot.positions[i3 + 2] = z + (Math.random() - 0.5) * 0.6;

      slot.velocities[i3] = Math.sin(phi) * Math.cos(theta) * speed;
      slot.velocities[i3 + 1] = Math.abs(Math.cos(phi)) * speed * 0.9 + 3.2 + Math.random() * 2.5;
      slot.velocities[i3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;

      const c = i % 3 === 0 ? burstBright : burstColor;
      slot.colors[i3] = c.r;
      slot.colors[i3 + 1] = c.g;
      slot.colors[i3 + 2] = c.b;
    }

    slot.geometry.getAttribute('position').needsUpdate = true;
    slot.geometry.getAttribute('color').needsUpdate = true;
    slot.points.visible = true;
    slot.pointsMat.opacity = 1;
    slot.pointsMat.size = 0.78;
    slot.waveMesh.visible = true;
    slot.waveMesh.position.set(x, y, z);
    slot.waveMesh.scale.set(1, 1, 1);
    slot.waveMat.color.copy(burstBright);
    slot.waveMat.opacity = 0.9;
    slot.originY = y;
    slot.age = 0;
    slot.active = true;
  }

  function updateBursts(dt) {
    for (let i = 0; i < burstPool.length; i++) {
      const b = burstPool[i];
      if (!b.active) continue;
      b.age += dt;
      const t = Math.min(1, b.age / b.duration);

      const arr = b.positions;
      const vels = b.velocities;
      const drag = Math.exp(-2.1 * dt);

      for (let p = 0; p < arr.length; p += 3) {
        vels[p] *= drag;
        vels[p + 1] = vels[p + 1] * drag + 1.6 * dt;
        vels[p + 2] *= drag;

        arr[p] += vels[p] * dt;
        arr[p + 1] += vels[p + 1] * dt;
        arr[p + 2] += vels[p + 2] * dt;
      }
      b.geometry.getAttribute('position').needsUpdate = true;

      b.pointsMat.opacity = Math.pow(1 - t, 1.45);
      b.pointsMat.size = 0.78 * (1 + t * 0.45);

      const waveScale = 1 + t * 6.8;
      b.waveMesh.scale.set(waveScale, waveScale, 1);
      b.waveMesh.position.y += dt * 1.4;
      b.waveMat.opacity = Math.max(0, (1 - t * 1.35) * 0.85);

      if (b.age >= b.duration) {
        b.active = false;
        b.points.visible = false;
        b.waveMesh.visible = false;
        b.pointsMat.opacity = 0;
        b.waveMat.opacity = 0;
      }
    }
  }

  function toPublicCrystal(c) {
    return {
      id: c.id,
      name: c.name,
      position: { x: c.x, y: c.y, z: c.z },
      location: c.location,
      islandId: c.islandId,
      color: c.color,
      collected: c.collected,
    };
  }

  function getCollectedCount() {
    return collectedCount;
  }

  function getCrystals() {
    return crystals.map(toPublicCrystal);
  }

  function getNearestUncollected(playerPos) {
    if (!playerPos) return null;
    let best = null;
    let bestDistSq = Infinity;

    for (let i = 0; i < crystals.length; i++) {
      const c = crystals[i];
      if (c.collected) continue;
      const dx = c.x - playerPos.x;
      const dy = c.y - playerPos.y;
      const dz = c.z - playerPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = {
          crystal: toPublicCrystal(c),
          distance: Math.sqrt(distSq),
          dx,
          dz,
        };
      }
    }
    return best;
  }

  function reset() {
    collectedCount = 0;
    for (let i = 0; i < crystals.length; i++) {
      const c = crystals[i];
      c.collected = false;
      c.group.visible = true;
      c.group.position.set(c.x, c.y, c.z);
    }
  }

  function update(dt, elapsedTime, playerPos) {
    let newlyCollected = null;

    // Player body center is ~0.85 above feet/origin
    const px = playerPos ? playerPos.x : 0;
    const py = playerPos ? playerPos.y + 0.85 : 0;
    const pz = playerPos ? playerPos.z : 0;
    const collectRadSq = COLLECTION_RADIUS * COLLECTION_RADIUS;

    for (let i = 0; i < crystals.length; i++) {
      const c = crystals[i];
      if (c.collected) continue;

      // Gentle vertical bob & hypnotic spin
      const bob = Math.sin(elapsedTime * 1.9 + c.phase) * 0.42;
      c.group.position.y = c.y + bob;
      c.gemMesh.rotation.y = elapsedTime * 0.95 + c.phase;
      c.coreMesh.rotation.y = -elapsedTime * 1.45 + c.phase;

      // Smooth orbital ring rotation
      c.ringPivot.rotation.y = elapsedTime * 1.15 + c.phase;
      c.ringPivot.rotation.z = 0.34 + Math.sin(elapsedTime * 0.8 + c.phase) * 0.16;

      // Subtle emissive and halo pulse
      const pulse = 0.5 + 0.5 * Math.sin(elapsedTime * 2.8 + c.phase);
      c.gemMat.emissiveIntensity = 1.25 + pulse * 0.55;
      c.ringMat.opacity = 0.56 + pulse * 0.28;
      if (c.haloSprite) {
        const haloScale = 4.9 + pulse * 0.95;
        c.haloSprite.scale.set(haloScale, haloScale, 1);
        c.haloSprite.material.opacity = 0.5 + pulse * 0.22;
      }

      // Proximity collection check
      if (playerPos) {
        const dx = c.x - px;
        const dy = c.group.position.y - py;
        const dz = c.z - pz;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq <= collectRadSq) {
          c.collected = true;
          c.group.visible = false;
          collectedCount += 1;

          spawnCollectionBurst(c.x, c.group.position.y, c.z, c.color);
          audio.playCrystalChime(collectedCount);
          if (collectedCount === crystals.length) {
            audio.playVictoryFanfare();
          }
          newlyCollected = toPublicCrystal(c);
        }
      }
    }

    updateBursts(dt);

    return {
      newlyCollected,
      allCollected: collectedCount === crystals.length,
    };
  }

  return {
    totalCount: crystals.length,
    getCollectedCount,
    getCrystals,
    getNearestUncollected,
    unlockAudio: audio.unlockAudio,
    setMuted: audio.setMuted,
    isMuted: audio.isMuted,
    playPresetChime: audio.playPresetChime,
    playWeatherChime: audio.playWeatherChime,
    playDialogueBlip: audio.playDialogueBlip,
    playErrandCompleteChime: audio.playErrandCompleteChime,
    playFootstep: audio.playFootstep,
    playLandingThud: audio.playLandingThud,
    reset,
    update,
  };
}
