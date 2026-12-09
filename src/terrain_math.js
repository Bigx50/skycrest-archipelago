// Pure deterministic terrain, sky-island, harbor town, weather, and NPC math
// for Skycrest Archipelago v2.
// Zero external imports so Node.js unit tests can import this module directly.

export const SEA_LEVEL = 0;
export const ISLAND_RADIUS = 220;

export const SKY_ISLANDS = [
  {
    id: 'aero-spire',
    name: 'Aero Spire',
    x: -92,
    y: 38,
    z: -64,
    radius: 18,
    thickness: 18,
  },
  {
    id: 'sun-terrace',
    name: 'Sun Terrace',
    x: 102,
    y: 46,
    z: -52,
    radius: 20,
    thickness: 20,
  },
  {
    id: 'cloud-sanctum',
    name: 'Cloud Sanctum',
    x: 82,
    y: 56,
    z: 78,
    radius: 19,
    thickness: 20,
  },
  {
    id: 'star-crown',
    name: 'Star Crown',
    x: -58,
    y: 64,
    z: 74,
    radius: 21,
    thickness: 22,
  },
];

export const SKY_PRESETS = [
  {
    id: 'daylight',
    name: 'Daylight',
    subtitle: 'Sunlit painterly skies',
    skyTop: 0x2569bf,
    skyHorizon: 0xbae0f5,
    skyBottom: 0x4b87ad,
    fogColor: 0xb8dcf0,
    fogNear: 215,
    fogFar: 760,
    sunColor: 0xfff3d4,
    sunIntensity: 2.38,
    sunPosition: [185, 215, -135],
    hemiSky: 0xabd9ff,
    hemiGround: 0x5c7c4d,
    hemiIntensity: 0.9,
    ambientColor: 0xd6e8fa,
    ambientIntensity: 0.34,
    waterColor: 0x22a8bd,
    waterDeepColor: 0x0d4b7a,
    cloudColor: 0xfffcf5,
    starOpacity: 0,
    exposure: 1.08,
  },
  {
    id: 'golden-sunset',
    name: 'Golden Sunset',
    subtitle: 'Amber horizon glow',
    skyTop: 0x2f3b78,
    skyHorizon: 0xf7995b,
    skyBottom: 0x613b5c,
    fogColor: 0xe69669,
    fogNear: 198,
    fogFar: 715,
    sunColor: 0xffb366,
    sunIntensity: 2.45,
    sunPosition: [-240, 78, -145],
    hemiSky: 0xffbf94,
    hemiGround: 0x523947,
    hemiIntensity: 0.82,
    ambientColor: 0xffba94,
    ambientIntensity: 0.35,
    waterColor: 0x2f7087,
    waterDeepColor: 0x1b2b4f,
    cloudColor: 0xffd5b8,
    starOpacity: 0.25,
    exposure: 1.06,
  },
  {
    id: 'starlight',
    name: 'Starlight',
    subtitle: 'Moonlit archipelago',
    skyTop: 0x070d21,
    skyHorizon: 0x1a3059,
    skyBottom: 0x091329,
    fogColor: 0x17284a,
    fogNear: 190,
    fogFar: 685,
    sunColor: 0xcbe0ff,
    sunIntensity: 1.32,
    sunPosition: [155, 190, 145],
    hemiSky: 0x5376b3,
    hemiGround: 0x1b2a40,
    hemiIntensity: 0.68,
    ambientColor: 0x5b78ad,
    ambientIntensity: 0.42,
    waterColor: 0x174875,
    waterDeepColor: 0x07152e,
    cloudColor: 0x677ea8,
    starOpacity: 1.0,
    exposure: 0.98,
  },
];

export const WEATHER_PRESETS = [
  {
    id: 'clear',
    name: 'Clear',
    subtitle: 'Sunlit breeze',
    fogDensityMul: 1.0,
    fogColorBlend: 0.0,
    fogTint: 0xd8ecff,
    lightDim: 1.0,
    cloudDarken: 0.0,
    cloudOpacity: 0.92,
    rainIntensity: 0.0,
    windStrength: 0.18,
    windDirection: [0.8, 0.6],
    waveChop: 1.0,
    lightningFreq: 0.0,
    wetness: 0.0,
    ambientAudioGain: 0.15,
  },
  {
    id: 'coastal-fog',
    name: 'Coastal Fog',
    subtitle: 'Drifting sea mist',
    fogDensityMul: 2.8,
    fogColorBlend: 0.62,
    fogTint: 0xcfdbe6,
    lightDim: 0.72,
    cloudDarken: 0.22,
    cloudOpacity: 0.96,
    rainIntensity: 0.0,
    windStrength: 0.28,
    windDirection: [0.6, 0.8],
    waveChop: 1.15,
    lightningFreq: 0.0,
    wetness: 0.25,
    ambientAudioGain: 0.35,
  },
  {
    id: 'rain',
    name: 'Rain',
    subtitle: 'Steady island shower',
    fogDensityMul: 2.0,
    fogColorBlend: 0.45,
    fogTint: 0x7b93ad,
    lightDim: 0.58,
    cloudDarken: 0.48,
    cloudOpacity: 0.98,
    rainIntensity: 0.65,
    windStrength: 0.55,
    windDirection: [-0.7, 0.7],
    waveChop: 1.65,
    lightningFreq: 0.0,
    wetness: 0.75,
    ambientAudioGain: 0.72,
  },
  {
    id: 'thunderstorm',
    name: 'Thunderstorm',
    subtitle: 'Squalls & distant thunder',
    fogDensityMul: 2.4,
    fogColorBlend: 0.58,
    fogTint: 0x3b4d66,
    lightDim: 0.42,
    cloudDarken: 0.74,
    cloudOpacity: 1.0,
    rainIntensity: 1.0,
    windStrength: 1.0,
    windDirection: [-0.85, 0.52],
    waveChop: 2.35,
    lightningFreq: 1.0,
    wetness: 1.0,
    ambientAudioGain: 1.0,
  },
];

// Deterministic integer hash for 2D gradient noise.
function hash2D(ix, iz) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function gradDot(ix, iz, dx, dz) {
  const angle = hash2D(ix, iz) * Math.PI * 2;
  return Math.cos(angle) * dx + Math.sin(angle) * dz;
}

/**
 * Smooth deterministic 2D gradient noise strictly in [-1, 1].
 */
export function noise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;

  const u = fade(fx);
  const v = fade(fz);

  const n00 = gradDot(ix, iz, fx, fz);
  const n10 = gradDot(ix + 1, iz, fx - 1, fz);
  const n01 = gradDot(ix, iz + 1, fx, fz - 1);
  const n11 = gradDot(ix + 1, iz + 1, fx - 1, fz - 1);

  const nx0 = lerp(n00, n10, u);
  const nx1 = lerp(n01, n11, u);
  return clamp(lerp(nx0, nx1, v) * Math.SQRT2, -1, 1);
}

/**
 * Deterministic Fractional Brownian Motion built on noise2D.
 */
export function fbm2D(x, z, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;

  const count = Math.max(1, Math.floor(octaves));
  for (let i = 0; i < count; i++) {
    sum += noise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }

  return norm > 0 ? sum / norm : 0;
}

function gaussianHill(x, z, cx, cz, radius, height) {
  const dx = x - cx;
  const dz = z - cz;
  const d2 = dx * dx + dz * dz;
  const r2 = radius * radius;
  return height * Math.exp(-d2 / (2 * r2));
}

function ellipticalGaussian(x, z, cx, cz, rx, rz, height) {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  return height * Math.exp(-0.5 * (dx * dx + dz * dz));
}

// Harbor & spawn landmarks referenced directly by terrain sculpting.
const TOWN_CENTER_X = 46;
const TOWN_CENTER_Z = 112;
const PIER_X = 56;
const PIER_Z_START = 126;
const PIER_Z_END = 168;
const PIER_HALF_WIDTH = 4.2;
const PIER_DECK_Y = 2.3;
const LIGHTHOUSE_X = 92;
const LIGHTHOUSE_Z = 116;
const SPAWN_X = 16;
const SPAWN_Z = 88;

/**
 * Deterministic main island terrain height at world (x, z) for the expanded
 * ISLAND_RADIUS = 220 archipelago.
 * Features:
 *  - Dramatic central mountain peak (~42-46u) near (0, -10)
 *  - Scenic ridges/plateaus (Emerald Ridge, Whispering Bluff, Amber Headland, Meadow Valley)
 *  - Smoothly graded Cresthaven Harbor terrace around (46, 112) at y ~ 3.5..4.1
 *  - Sheltered Harbor Bay Cove around (56, 134..178) dropping cleanly below SEA_LEVEL (-2..-7)
 *  - Coastal rocky Lighthouse Headland at (92, 116) rising to y ~ 9.5
 *  - Smooth sandy beaches & deep ocean seabed (-12..-16) well beyond ISLAND_RADIUS
 */
export function getTerrainHeight(x, z) {
  const r = Math.hypot(x, z);

  // Organic coastline contour with headlands and bays inside ISLAND_RADIUS = 220.
  const coastWarp = fbm2D(x * 0.0072 + 11.3, z * 0.0072 - 6.7, 3);
  const coveDetail = noise2D(x * 0.017 - 4.1, z * 0.017 + 8.9) * 8.0;
  const shoreRadius = 170 + coastWarp * 20 + coveDetail;
  const normR = r / Math.max(60, shoreRadius);

  // Deep ocean floor outside the island shelf (-12.5..-16).
  const seabed = -14.2 + fbm2D(x * 0.013 + 3.7, z * 0.013 - 9.2, 2) * 1.5;

  if (normR >= 1.36) {
    return seabed;
  }

  // Smooth island shelf rising from seabed past SEA_LEVEL into coastal meadows.
  const shelfMask = smoothstep(1.34, 0.74, normR);
  const inlandMask = smoothstep(1.06, 0.24, normR);

  // Broad coastal base plateau across the island interior.
  const baseIsland = 6.2 * smoothstep(1.04, 0.46, normR);

  // 1. Dramatic central mountain peak (~43-46u) near (0, -10)
  const centralPeak =
    gaussianHill(x, z, 0, -10, 35, 29.0) +
    gaussianHill(x, z, 4, -14, 15, 7.6) +
    gaussianHill(x, z, -18, -22, 23, 6.2);

  // 2. Scenic surrounding ridges & plateaus
  // Western Emerald Ridge
  const emeraldRidge =
    gaussianHill(x, z, -92, 18, 30, 14.5) +
    gaussianHill(x, z, -72, 42, 24, 5.5);
  // Northern Whispering Bluff
  const whisperingBluff =
    gaussianHill(x, z, 24, -102, 32, 15.2) +
    gaussianHill(x, z, -12, -92, 24, 5.8);
  // Eastern Amber Headland
  const amberHeadland =
    gaussianHill(x, z, 104, 12, 30, 13.8) +
    gaussianHill(x, z, 86, -24, 24, 5.4);
  // Northwestern rolling saddle (stays well underneath Aero Spire at y=38)
  const nwHill = gaussianHill(x, z, -70, -68, 28, 7.5);
  // Scenic Meadow Valley & Spawn Overlook ridge around (16, 88)
  const spawnOverlook = gaussianHill(x, z, SPAWN_X, SPAWN_Z, 26, 4.8);
  const westMeadow = gaussianHill(x, z, -36, 88, 30, 4.2);

  // Natural rolling ridges and fine terrain variation
  const broadNoise = fbm2D(x * 0.012 + 21.4, z * 0.012 + 4.8, 4) * 4.2 * inlandMask;
  const fineNoise = fbm2D(x * 0.036 - 7.2, z * 0.036 + 15.1, 3) * 1.25 * inlandMask;

  // Gently calm noise around SPAWN_POINT for a comfortable scenic overlook
  const spawnDist = Math.hypot(x - SPAWN_X, z - SPAWN_Z);
  const spawnCalm = smoothstep(18, 5, spawnDist);
  const dampedNoise = (broadNoise + fineNoise) * (1 - 0.65 * spawnCalm);

  let h = lerp(
    seabed,
    baseIsland +
      centralPeak +
      emeraldRidge +
      whisperingBluff +
      amberHeadland +
      nwHill +
      spawnOverlook +
      westMeadow +
      dampedNoise,
    shelfMask
  );

  // Gentle sandy beach shelf around the coastline
  const beachFlatten = smoothstep(1.06, 0.89, normR) * smoothstep(0.7, 0.89, normR);
  h -= beachFlatten * 0.45;

  // --- Sculpt Cresthaven Harbor Coastal Terrace around (46, 112) ---
  // Smoothly grade a 34u coastal terrace to y ~ 3.6..4.1 so plaza & cottages sit planted.
  const townDx = x - TOWN_CENTER_X;
  const townDz = z - TOWN_CENTER_Z;
  const townDist = Math.hypot(townDx, townDz);
  const terraceBlend = smoothstep(46, 28, townDist);
  const terraceMicro = noise2D(x * 0.045 + 1.7, z * 0.045 - 3.3) * 0.12;
  // Subtle natural slope down toward the southern waterfront edge
  const terraceSlope = clamp((TOWN_CENTER_Z - z) * 0.014, -0.22, 0.28);
  const targetTerraceY = 3.78 + terraceSlope + terraceMicro;
  h = lerp(h, targetTerraceY, terraceBlend * 0.96);

  // --- Sculpt Coastal Rocky Lighthouse Headland at (92, 116) ---
  // Rises cleanly to y ~ 9.5 with a flattened crown for the lighthouse + keeper.
  const lhDist = Math.hypot(x - LIGHTHOUSE_X, z - LIGHTHOUSE_Z);
  const lhLift = gaussianHill(x, z, LIGHTHOUSE_X, LIGHTHOUSE_Z, 15.5, 6.2);
  h += lhLift;
  const lhCrown = smoothstep(12.5, 6.0, lhDist);
  const targetLhY = 9.5 + noise2D(x * 0.08, z * 0.08) * 0.12;
  h = lerp(h, targetLhY, lhCrown * 0.94);

  // Smooth walkable land bridge connecting Cresthaven Plaza eastward to Lighthouse Headland
  const bridgeDx = (x - 78.5) / 10.0;
  const bridgeDz = (z - 115.0) / 6.2;
  const bridgeMask = Math.exp(-0.5 * (bridgeDx * bridgeDx + bridgeDz * bridgeDz));
  const bridgeTargetY = lerp(3.9, 9.0, smoothstep(66, 89, x));
  h = lerp(h, Math.max(h, bridgeTargetY), bridgeMask * 0.72);

  // --- Sculpt Sheltered Harbor Bay Cove around (56, 134..178) ---
  // Carves clean water (-2..-7) underneath the wooden pier (z = 136..168) opening to the sea,
  // while keeping the shore ramp at (56, 126) smoothly flush with pier.deckY = 2.3!
  const coveMain = ellipticalGaussian(x, z, PIER_X + 1, 159, 20, 23, 1.0);
  const coveMouth = ellipticalGaussian(x, z, PIER_X + 3, 180, 30, 24, 1.0);
  // Directional water-basin mask: 0 north of z=127, ramping cleanly into deep harbor by z=138
  const baySouthGate = smoothstep(127.0, 138.0, z);
  const bayWidthMask = smoothstep(26, 9, Math.abs(x - (PIER_X + 1)));
  const bayMask = clamp(
    Math.max(coveMain, coveMouth * 0.95) * baySouthGate + baySouthGate * bayWidthMask * 0.56,
    0,
    1
  );

  // Target depth along the harbor cove: -2.4 at z=136 down to -6.8 at z=168..185
  const bayDepthProfile = lerp(-2.3, -6.8, smoothstep(134, 166, z));
  const bayBedNoise = noise2D(x * 0.05 + 6.1, z * 0.05 - 2.3) * 0.32;
  h = lerp(h, bayDepthProfile + bayBedNoise, bayMask);

  // Gentle waterfront ramp directly at the pier entrance (x ~ 56, z ~ 121..133)
  // ensures terrain at (56, 126) matches pier.deckY = 2.3 cleanly with zero lip/step!
  const pierRampX = smoothstep(11.5, 4.5, Math.abs(x - PIER_X));
  const pierRampZ = smoothstep(118.5, 124.5, z) * smoothstep(135.5, 127.5, z);
  const pierRampMask = pierRampX * pierRampZ;
  const pierSlopeTarget = lerp(3.45, -1.6, smoothstep(120, 134, z));
  h = lerp(h, pierSlopeTarget, pierRampMask * 0.88);

  // Fine calibration right at pier abutment (56, 126) so player steps seamlessly onto deckY = 2.3
  const abutMask = ellipticalGaussian(x, z, PIER_X, PIER_Z_START, 5.2, 3.0, 1.0);
  h = lerp(h, PIER_DECK_Y - 0.02, abutMask * 0.78);

  return h;
}

/**
 * Unit surface normal of the main island terrain at (x, z), guaranteed y > 0.
 */
export function getTerrainNormal(x, z, eps = 0.6) {
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);

  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;

  return {
    x: nx / len,
    y: ny / len,
    z: nz / len,
  };
}

/**
 * Returns { height, island } if (x, z) lies on the top plateau of a floating sky island,
 * or null otherwise. Surface relief stays within [0, 1.5] and tapers cleanly to 0 at the rim.
 */
export function getSkyIslandSurfaceAt(x, z) {
  for (let i = 0; i < SKY_ISLANDS.length; i++) {
    const island = SKY_ISLANDS[i];
    const dx = x - island.x;
    const dz = z - island.z;
    const dist = Math.hypot(dx, dz);

    if (dist <= island.radius) {
      const t = dist / island.radius;
      const rimFade = Math.max(0, 1 - t * t);
      const gentleMound = 0.65 * rimFade;
      const organicRipple =
        (0.5 + 0.5 * fbm2D(x * 0.08 + island.x * 0.03, z * 0.08 - island.z * 0.03, 3)) *
        0.75 *
        rimFade;
      const relief = clamp(gentleMound + organicRipple, 0, 1.5);

      return {
        height: island.y + relief,
        island,
      };
    }
  }
  return null;
}

// ============================================================================
// Cresthaven Harbor Town Layout, Pier, Paths, Collisions & NPCs
// ============================================================================

const RAW_BUILDINGS = [
  {
    id: 'driftwood-tavern',
    name: 'The Driftwood Tavern',
    x: 51,
    z: 88,
    width: 9.2,
    depth: 7.2,
    height: 6.4,
    rotationY: 0.14,
    roofColor: 0xb8533e,
    wallColor: 0xf1e5cf,
    kind: 'tavern',
  },
  {
    id: 'map-house',
    name: "Elowen's Map House",
    x: 35,
    z: 90,
    width: 6.8,
    depth: 6.0,
    height: 5.2,
    rotationY: 0.48,
    roofColor: 0x456c87,
    wallColor: 0xf4ebd9,
    kind: 'cottage',
  },
  {
    id: 'glider-loft',
    name: "Bram's Glider Loft",
    x: 23,
    z: 105,
    width: 7.4,
    depth: 6.2,
    height: 5.6,
    rotationY: 1.32,
    roofColor: 0x3b7a6d,
    wallColor: 0xeedcb9,
    kind: 'workshop',
  },
  {
    id: 'clover-cottage',
    name: 'Clover Cottage',
    x: 24,
    z: 124,
    width: 6.6,
    depth: 5.8,
    height: 4.9,
    rotationY: 2.28,
    roofColor: 0xc26844,
    wallColor: 0xf0e4ce,
    kind: 'cottage',
  },
  {
    id: 'lantern-cottage',
    name: "Lantern Maker's Cottage",
    x: 36,
    z: 127,
    width: 6.4,
    depth: 5.6,
    height: 4.8,
    rotationY: 2.86,
    roofColor: 0x5c6f82,
    wallColor: 0xf3e8d4,
    kind: 'cottage',
  },
  {
    id: 'harbor-boathouse',
    name: 'Cresthaven Boathouse',
    x: 67,
    z: 123,
    width: 7.6,
    depth: 6.6,
    height: 5.4,
    rotationY: -2.62,
    roofColor: 0x355573,
    wallColor: 0xe6dcc8,
    kind: 'boathouse',
  },
  {
    id: 'chandler-cottage',
    name: 'Sea-Salt Chandler',
    x: 66,
    z: 99,
    width: 6.8,
    depth: 6.0,
    height: 5.1,
    rotationY: -0.78,
    roofColor: 0xc45e47,
    wallColor: 0xf5ebd6,
    kind: 'cottage',
  },
];

const RAW_STALLS = [
  {
    id: 'stall-spices',
    x: 37.5,
    z: 108.5,
    rotationY: 0.62,
    awningColor: 0xd95b43,
  },
  {
    id: 'stall-fish',
    x: 54.5,
    z: 105.5,
    rotationY: -0.78,
    awningColor: 0x3b86a8,
  },
  {
    id: 'stall-crafts',
    x: 41.5,
    z: 120.5,
    rotationY: 2.38,
    awningColor: 0xe0a43b,
  },
];

const RAW_LANTERNS = [
  // Plaza perimeter (4)
  { x: 40, z: 101, onPier: false },
  { x: 54, z: 100, onPier: false },
  { x: 35, z: 117, onPier: false },
  { x: 56, z: 118, onPier: false },
  // Road toward spawn overlook (2)
  { x: 31, z: 98, onPier: false },
  { x: 21, z: 91, onPier: false },
  // Road toward lighthouse headland (2)
  { x: 69, z: 112, onPier: false },
  { x: 82, z: 114, onPier: false },
  // Cresthaven Pier (4)
  { x: PIER_X - 3.3, z: 135, onPier: true },
  { x: PIER_X + 3.3, z: 145, onPier: true },
  { x: PIER_X - 3.3, z: 155, onPier: true },
  { x: PIER_X + 3.3, z: 165, onPier: true },
];

const TOWN_PATHS = [
  // Pier -> Plaza -> Spawn Overlook -> Meadow / Summit Trail
  [
    [PIER_X, PIER_Z_START],
    [51, 119],
    [TOWN_CENTER_X, TOWN_CENTER_Z],
    [35, 102],
    [25, 95],
    [SPAWN_X, SPAWN_Z],
    [8, 72],
    [1, 50],
    [-4, 24],
    [-2, 4],
  ],
  // Plaza -> Lighthouse Headland
  [
    [TOWN_CENTER_X, TOWN_CENTER_Z],
    [60, 112],
    [74, 114],
    [85, 115],
    [90, 116],
  ],
  // Plaza -> Western Meadow Edge
  [
    [TOWN_CENTER_X, TOWN_CENTER_Z],
    [33, 115],
    [20, 117],
    [8, 116],
  ],
];

export const TOWN_LAYOUT = {
  name: 'Cresthaven Harbor',
  center: { x: TOWN_CENTER_X, z: TOWN_CENTER_Z },
  plazaRadius: 17,
  townRadius: 52,
  pier: {
    x: PIER_X,
    zStart: PIER_Z_START,
    zEnd: PIER_Z_END,
    halfWidth: PIER_HALF_WIDTH,
    deckY: PIER_DECK_Y,
  },
  lighthouse: {
    x: LIGHTHOUSE_X,
    z: LIGHTHOUSE_Z,
    radius: 5.2,
    height: 24,
    baseY: getTerrainHeight(LIGHTHOUSE_X, LIGHTHOUSE_Z),
  },
  buildings: RAW_BUILDINGS.map((b) => ({
    ...b,
    y: getTerrainHeight(b.x, b.z),
  })),
  stalls: RAW_STALLS.map((s) => ({
    ...s,
    y: getTerrainHeight(s.x, s.z),
  })),
  lanterns: RAW_LANTERNS.map((l) => ({
    x: l.x,
    z: l.z,
    y: l.onPier ? PIER_DECK_Y : getTerrainHeight(l.x, l.z),
    onPier: l.onPier,
  })),
  paths: TOWN_PATHS,
};

function distToSegment2D(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const apx = px - ax;
  const apz = pz - az;
  const abLenSq = abx * abx + abz * abz;
  const t = abLenSq > 1e-8 ? clamp((apx * abx + apz * abz) / abLenSq, 0, 1) : 0;
  const cx = ax + abx * t;
  const cz = az + abz * t;
  return Math.hypot(px - cx, pz - cz);
}

/**
 * Returns [0, 1] mask indicating cobblestone plaza / packed-earth town paths.
 * 1 on plaza & path centers, smoothly feathering to 0 off-path or underwater.
 */
export function getTownPathMask(x, z) {
  const terrainH = getTerrainHeight(x, z);
  if (terrainH < 0.7) return 0;

  // Cobblestone harbor plaza disc
  const plazaDist = Math.hypot(x - TOWN_LAYOUT.center.x, z - TOWN_LAYOUT.center.z);
  let mask = smoothstep(TOWN_LAYOUT.plazaRadius + 1.5, TOWN_LAYOUT.plazaRadius - 2.2, plazaDist);

  // Lighthouse courtyard apron
  const lhDist = Math.hypot(x - TOWN_LAYOUT.lighthouse.x, z - TOWN_LAYOUT.lighthouse.z);
  const lhApron = smoothstep(10.5, 6.8, lhDist);
  if (lhApron > mask) mask = lhApron;

  // Connecting cobblestone / packed-earth roads
  const paths = TOWN_LAYOUT.paths;
  for (let p = 0; p < paths.length; p++) {
    const poly = paths[p];
    const halfWidth = p === 0 ? 2.8 : 2.4;
    for (let i = 0; i < poly.length - 1; i++) {
      const d = distToSegment2D(
        x,
        z,
        poly[i][0],
        poly[i][1],
        poly[i + 1][0],
        poly[i + 1][1]
      );
      const segMask = smoothstep(halfWidth + 1.4, halfWidth - 0.8, d);
      if (segMask > mask) mask = segMask;
    }
  }

  // Feather out smoothly near shoreline
  const shoreFade = smoothstep(0.7, 1.8, terrainH);
  return clamp(mask * shoreFade, 0, 1);
}

/**
 * Returns walkable town structure surface (Cresthaven Pier deck) at (x, z), or null.
 */
export function getTownStructureSurfaceAt(x, z) {
  const pier = TOWN_LAYOUT.pier;
  if (
    Math.abs(x - pier.x) <= pier.halfWidth &&
    z >= pier.zStart - 0.5 &&
    z <= pier.zEnd + 0.5
  ) {
    return {
      height: pier.deckY,
      type: 'pier',
      name: 'Cresthaven Pier',
    };
  }
  return null;
}

/**
 * Helper: resolves circle vs Three.js Y-rotated OBB in XZ plane.
 * Three.js rotation.y = theta maps local (lx, lz) -> world:
 *   wx =  lx * cos(theta) + lz * sin(theta)
 *   wz = -lx * sin(theta) + lz * cos(theta)
 * Inverse (world -> local):
 *   lx =  dx * cos(theta) - dz * sin(theta)
 *   lz =  dx * sin(theta) + dz * cos(theta)
 */
function resolveOBB2D(px, pz, cx, cz, halfW, halfD, rotationY, r) {
  const dx = px - cx;
  const dz = pz - cz;
  const cosY = Math.cos(rotationY);
  const sinY = Math.sin(rotationY);

  const localX = dx * cosY - dz * sinY;
  const localZ = dx * sinY + dz * cosY;

  const clampedX = clamp(localX, -halfW, halfW);
  const clampedZ = clamp(localZ, -halfD, halfD);

  const diffX = localX - clampedX;
  const diffZ = localZ - clampedZ;
  const distSq = diffX * diffX + diffZ * diffZ;

  if (distSq >= r * r) {
    return null;
  }

  let pushLocalX = 0;
  let pushLocalZ = 0;
  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const overlap = r - dist;
    pushLocalX = (diffX / dist) * overlap;
    pushLocalZ = (diffZ / dist) * overlap;
  } else {
    const penX = halfW - Math.abs(localX);
    const penZ = halfD - Math.abs(localZ);
    if (penX < penZ) {
      pushLocalX = (localX >= 0 ? 1 : -1) * (penX + r);
    } else {
      pushLocalZ = (localZ >= 0 ? 1 : -1) * (penZ + r);
    }
  }

  return {
    dx: pushLocalX * cosY + pushLocalZ * sinY,
    dz: -pushLocalX * sinY + pushLocalZ * cosY,
  };
}

/**
 * Resolves horizontal circle vs OBB/circle collisions against all Cresthaven Harbor
 * buildings, market stalls, the central plaza fountain, and the Lighthouse.
 * Returns { x, z, collided }.
 */
export function resolveTownCollisions(x, z, radius = 0.7) {
  let outX = x;
  let outZ = z;
  let collided = false;
  const r = Math.max(0.1, Number.isFinite(radius) ? radius : 0.7);

  for (let pass = 0; pass < 2; pass++) {
    // 1. Oriented bounding box collision against all buildings (exact Three.js rotation.y parity)
    for (let i = 0; i < TOWN_LAYOUT.buildings.length; i++) {
      const b = TOWN_LAYOUT.buildings[i];
      const push = resolveOBB2D(
        outX,
        outZ,
        b.x,
        b.z,
        b.width * 0.5 + 0.12,
        b.depth * 0.5 + 0.12,
        b.rotationY || 0,
        r
      );
      if (push) {
        collided = true;
        outX += push.dx;
        outZ += push.dz;
      }
    }

    // 2. Oriented bounding box collision against market stalls
    for (let i = 0; i < TOWN_LAYOUT.stalls.length; i++) {
      const st = TOWN_LAYOUT.stalls[i];
      const push = resolveOBB2D(
        outX,
        outZ,
        st.x,
        st.z,
        1.78,
        0.78,
        st.rotationY || 0,
        r
      );
      if (push) {
        collided = true;
        outX += push.dx;
        outZ += push.dz;
      }
    }

    // 3. Cylindrical collision against the central stone plaza fountain
    const fMinDist = 3.45 + r;
    const fdx = outX - TOWN_LAYOUT.center.x;
    const fdz = outZ - TOWN_LAYOUT.center.z;
    const fDistSq = fdx * fdx + fdz * fdz;
    if (fDistSq < fMinDist * fMinDist) {
      collided = true;
      const fDist = Math.sqrt(fDistSq);
      if (fDist > 1e-6) {
        const push = fMinDist - fDist;
        outX += (fdx / fDist) * push;
        outZ += (fdz / fDist) * push;
      } else {
        outX += fMinDist;
      }
    }

    // 4. Cylindrical collision against the Lighthouse tower
    const lh = TOWN_LAYOUT.lighthouse;
    const lhMinDist = lh.radius + r;
    const ldx = outX - lh.x;
    const ldz = outZ - lh.z;
    const lDistSq = ldx * ldx + ldz * ldz;
    if (lDistSq < lhMinDist * lhMinDist) {
      collided = true;
      const lDist = Math.sqrt(lDistSq);
      if (lDist > 1e-6) {
        const push = lhMinDist - lDist;
        outX += (ldx / lDist) * push;
        outZ += (ldz / lDist) * push;
      } else {
        outX += lhMinDist;
      }
    }
  }

  return { x: outX, z: outZ, collided };
}

/**
 * Resolves the highest valid support surface beneath/near a character at (x, z, currentY).
 * Priority:
 *  1. Sky islands (only when at/above plateau within stepUp — never snaps upward from below!)
 *  2. Cresthaven Pier deck (when at/above deck within stepUp)
 *  3. Main island terrain (when >= SEA_LEVEL)
 *  4. Ocean water surface (SEA_LEVEL)
 */
export function getSupportSurface(x, z, currentY, stepUp = 2.4) {
  const skyHit = getSkyIslandSurfaceAt(x, z);
  if (skyHit && currentY + stepUp >= skyHit.height) {
    return {
      height: skyHit.height,
      type: 'sky',
      island: skyHit.island,
    };
  }

  const terrainH = getTerrainHeight(x, z);

  const structHit = getTownStructureSurfaceAt(x, z);
  if (structHit && currentY + stepUp >= structHit.height && structHit.height >= terrainH - 0.25) {
    return {
      height: structHit.height,
      type: structHit.type,
      island: null,
      name: structHit.name,
    };
  }

  if (terrainH >= SEA_LEVEL) {
    return {
      height: terrainH,
      type: 'terrain',
      island: null,
    };
  }

  return {
    height: SEA_LEVEL,
    type: 'water',
    island: null,
  };
}

/**
 * Returns a clean human-readable zone name for the HUD based on player state and position.
 */
export function getZoneNameAt(x, z, y, isGrounded, supportType, island) {
  if (supportType === 'sky' && island) {
    return island.name;
  }
  if (supportType === 'pier') {
    return 'Cresthaven Pier';
  }

  const groundRef = Math.max(getTerrainHeight(x, z), SEA_LEVEL);

  // When gliding high above the terrain and not on a sky island, report Open Skies
  if (!isGrounded && y > groundRef + 14) {
    return 'Open Skies';
  }

  // Pier proximity when slightly hopping above the wooden deck
  if (getTownStructureSurfaceAt(x, z) && y <= TOWN_LAYOUT.pier.deckY + 10) {
    return 'Cresthaven Pier';
  }

  // Cresthaven Harbor town & lighthouse headland zone
  const townDist = Math.hypot(x - TOWN_LAYOUT.center.x, z - TOWN_LAYOUT.center.z);
  const lhDist = Math.hypot(x - TOWN_LAYOUT.lighthouse.x, z - TOWN_LAYOUT.lighthouse.z);
  if ((townDist <= TOWN_LAYOUT.townRadius + 6 || lhDist <= 22) && y <= groundRef + 16) {
    return TOWN_LAYOUT.name;
  }

  if (isGrounded || (Math.hypot(x, z) <= ISLAND_RADIUS + 18 && y <= groundRef + 14)) {
    return 'Skycrest Main Island';
  }

  return 'Open Skies';
}

// ============================================================================
// Interactive NPC Definitions in Cresthaven Harbor (6 distinct characters)
// ============================================================================

export const NPC_DEFINITIONS = [
  {
    id: 'harbor-master',
    name: 'Harbor Master Tomas',
    role: 'Dockmaster',
    x: 54.5,
    y: TOWN_LAYOUT.pier.deckY,
    z: 146,
    facingY: Math.PI,
    coatColor: 0x2b4d6f,
    accentColor: 0xd9a441,
    hatType: 'captain',
    errandId: 'errand-lighthouse',
    greeting: 'Ahoy, traveler! Mind the tideboards — Cresthaven Pier holds steady even in a gale.',
    lines: [
      'Keeper Maren keeps the headland beacon burning, though the fog rolls thick off the eastern shoals.',
      'If you have the legs for it, hike up to the Lighthouse Headland and check the beacon lamp for me.',
      'From the eastern headland cliffs you can also spot a golden crystal glinting toward Amber Headland.',
    ],
    weatherLines: {
      clear: 'Smooth seas and a fair south wind — best day all week to sail or glide.',
      'coastal-fog': 'Pea-soup mist creeping into the cove! Good thing Maren lit the headland lantern.',
      rain: 'Slick planks on the pier today, friend. Watch your footing near the bollards.',
      thunderstorm: 'Now that is a proper archipelago squall! Tie down the skiffs and mind the crosswinds!',
    },
    hintCrystalId: 'amber-headland',
  },
  {
    id: 'lighthouse-keeper',
    name: 'Keeper Maren',
    role: 'Lighthouse Keeper',
    x: 84.5,
    y: getTerrainHeight(84.5, 115.5),
    z: 115.5,
    facingY: -1.65,
    coatColor: 0xc98a2e,
    accentColor: 0x2d4a5e,
    hatType: 'souwester',
    errandId: null,
    greeting: 'Welcome up to the headland! You can see every floating isle from this parapet.',
    lines: [
      'Every dusk I wind the brass Fresnel gears so the beam sweeps clear across Cresthaven Bay.',
      'Look northeast above the cliffs — Sun Terrace catches the first warm gold of morning.',
      'With a good running launch and a burst of glider boost, you can ride right up to its mossy rim.',
    ],
    weatherLines: {
      clear: 'Crystal-clear visibility — I can count the pines on Sun Terrace without my spyglass.',
      'coastal-fog': 'The mist wraps the tower like wool. The rotating beam earns its keep in weather like this.',
      rain: 'Rain drums loud against the lantern glass, yet the hearth inside stays warm and dry.',
      thunderstorm: 'Lightning forks over the outer reef! Keep your glider steady if you launch in this gale.',
    },
    hintCrystalId: 'sun-terrace-crystal',
  },
  {
    id: 'cartographer',
    name: 'Cartographer Elowen',
    role: 'Archipelago Mapper',
    x: 42,
    y: getTerrainHeight(42, 110),
    z: 110,
    facingY: 0.55,
    coatColor: 0x3b6e61,
    accentColor: 0xe3b868,
    hatType: 'beret',
    errandId: null,
    greeting: 'Oh, splendid timing! My charts still have blank ink around the upper sky spires.',
    lines: [
      'Cresthaven Harbor sits nestled on the southern terrace, sheltered by the central peak to the north.',
      'Skycrest Summit rises over forty spans above the waves — the cleanest vantage point on the island.',
      'Folks say an azure crystal sings right atop the snowy crown whenever the breeze shifts.',
    ],
    weatherLines: {
      clear: 'Dry parchment and bright sun — a cartographer could not ask for better surveying weather.',
      'coastal-fog': 'Half the coastline just vanished behind sea mist. Thank goodness for my compass rose!',
      rain: 'Careful, my ink runs in this downpour! I had to tuck the island atlas under my cloak.',
      thunderstorm: 'Barometer dropped like an anchor! Even the gulls are circling low over the rooftops.',
    },
    hintCrystalId: 'skycrest-summit',
  },
  {
    id: 'glider-mechanic',
    name: 'Bram',
    role: 'Glider Wright',
    x: 29,
    y: getTerrainHeight(29, 98),
    z: 98,
    facingY: -0.72,
    coatColor: 0x7d4c36,
    accentColor: 0x5bc2d9,
    hatType: 'goggles',
    errandId: 'errand-sky-trial',
    greeting: 'Hey, crisp wing rigging! You look ready to test how high these island thermals carry.',
    lines: [
      'I tuned the glider spars for tighter banking — zero floaty drift, just solid bite in the air.',
      'Think you can climb past 45 spans and touch down on one of the floating sky islands?',
      'Aero Spire hovers northwest of the summit; catch a boost off the ridge and you will glide right in.',
    ],
    weatherLines: {
      clear: 'Steady air, crisp lift — textbook conditions for a clean glide out to Aero Spire.',
      'coastal-fog': 'Flying in coastal mist is all about instruments and landmarks. Keep an eye on the beacons!',
      rain: 'Wet canvas feels a shade heavier, so save a touch of boost energy before your final flare.',
      thunderstorm: 'Crosswinds are howling off the summit! Lean into the gusts — it is the ultimate pilot test.',
    },
    hintCrystalId: 'aero-spire-crystal',
  },
  {
    id: 'naturalist',
    name: 'Pip',
    role: 'Island Naturalist',
    x: 11,
    y: getTerrainHeight(11, 116),
    z: 116,
    facingY: 1.28,
    coatColor: 0x527a42,
    accentColor: 0xe6884c,
    hatType: 'sunhat',
    errandId: 'errand-fauna',
    greeting: 'Shh — listen! Red foxes roam the clover hills, and manta rays glide right through the bay.',
    lines: [
      'I am compiling a field journal of Skycrest wildlife across shore, meadow, sea, and sky.',
      'Keep your eyes open while exploring — if you spot 4 different kinds of wild creatures, come tell me!',
      'West past these rolling meadows lies Emerald Ridge, where a bright green crystal hums among the pines.',
    ],
    weatherLines: {
      clear: 'Meadow rabbits are hopping through the clover and seabirds are wheeling high over the cove!',
      'coastal-fog': 'The foxes love the damp mist — their bright coats stand out like embers against the fog.',
      rain: 'Look closely along the sandy shore: the coastal crabs come right out when the rain patters down.',
      thunderstorm: 'Most meadow critters tuck beneath the boulders in a storm, though dolphins still leap the swell!',
    },
    hintCrystalId: 'emerald-ridge',
  },
  {
    id: 'archivist',
    name: 'Elder Orin',
    role: 'Shrine Archivist',
    x: 49.5,
    y: getTerrainHeight(49.5, 114.5),
    z: 114.5,
    facingY: -2.2,
    coatColor: 0x4f4370,
    accentColor: 0xd9c27e,
    hatType: 'hood',
    errandId: null,
    greeting: 'Peace upon your journey, explorer. The ancient stones remember every footstep across these isles.',
    lines: [
      'Eight resonance crystals bind the floating sky isles to the deep bedrock of Skycrest.',
      'Four rest upon the old landmarks of the main island, and four crown the drifting sanctuaries above.',
      'Highest of them all floats Star Crown to the southwest — its violet chime answers only at the summit of the skies.',
    ],
    weatherLines: {
      clear: 'Under open skies, the floating rune rings gleam like compass needles pointing upward.',
      'coastal-fog': 'When mist veils the harbor, listen closely — the distant crystals still hum on the breeze.',
      rain: 'Rain washes the ancient stone bright and dark, waking the moss along every trail.',
      thunderstorm: 'Thunder rolls between the sky islands just as it did a thousand years ago. Fear not the storm.',
    },
    hintCrystalId: 'star-crown-crystal',
  },
];

// Scenic overlook northwest of Cresthaven Harbor facing both the coastal town & summit/sky islands.
export const SPAWN_POINT = {
  x: SPAWN_X,
  y: getTerrainHeight(SPAWN_X, SPAWN_Z),
  z: SPAWN_Z,
};

/**
 * Returns exactly 8 well-separated crystal placement objects:
 * 4 on distinct main island landmarks (outside town buildings) and 4 atop the 4 floating sky islands.
 */
export function getCrystalLocations() {
  const mainDefs = [
    {
      id: 'skycrest-summit',
      name: 'Skycrest Summit',
      x: 2,
      z: -11,
      color: 0x38e8ff,
    },
    {
      id: 'emerald-ridge',
      name: 'Emerald Ridge',
      x: -92,
      z: 18,
      color: 0x4dff9b,
    },
    {
      id: 'whispering-bluff',
      name: 'Whispering Bluff',
      x: 24,
      z: -102,
      color: 0xff6bd6,
    },
    {
      id: 'amber-headland',
      name: 'Amber Headland',
      x: 104,
      z: 12,
      color: 0xffbe3b,
    },
  ];

  const skyColors = [0x63f5ff, 0xffd152, 0xc27dff, 0xff6e9c];

  const mainCrystals = mainDefs.map((def) => ({
    id: def.id,
    name: def.name,
    x: def.x,
    y: getTerrainHeight(def.x, def.z) + 2.2,
    z: def.z,
    location: 'main',
    islandId: null,
    color: def.color,
  }));

  const skyCrystals = SKY_ISLANDS.map((island, idx) => {
    const surface = getSkyIslandSurfaceAt(island.x, island.z);
    return {
      id: `${island.id}-crystal`,
      name: `${island.name} Shrine`,
      x: island.x,
      y: surface.height + 2.4,
      z: island.z,
      location: 'sky',
      islandId: island.id,
      color: skyColors[idx],
    };
  });

  return [...mainCrystals, ...skyCrystals];
}
