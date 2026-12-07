// Pure deterministic terrain, sky-island, and atmosphere math for Skycrest Archipelago.
// Zero external imports so Node.js unit tests can import this module directly.

export const SEA_LEVEL = 0;
export const ISLAND_RADIUS = 140;

export const SKY_ISLANDS = [
  {
    id: 'aero-spire',
    name: 'Aero Spire',
    x: -64,
    y: 34,
    z: -48,
    radius: 16,
    thickness: 16,
  },
  {
    id: 'sun-terrace',
    name: 'Sun Terrace',
    x: 72,
    y: 42,
    z: -38,
    radius: 18,
    thickness: 18,
  },
  {
    id: 'cloud-sanctum',
    name: 'Cloud Sanctum',
    x: 52,
    y: 52,
    z: 68,
    radius: 17,
    thickness: 19,
  },
  {
    id: 'star-crown',
    name: 'Star Crown',
    x: -36,
    y: 60,
    z: 64,
    radius: 19,
    thickness: 21,
  },
];

export const SKY_PRESETS = [
  {
    id: 'daylight',
    name: 'Daylight',
    subtitle: 'Crisp azure skies',
    skyTop: 0x1c66c8,
    skyHorizon: 0x9cd6f8,
    skyBottom: 0x3b86b8,
    fogColor: 0xa6d8f5,
    fogNear: 145,
    fogFar: 520,
    sunColor: 0xfff5dc,
    sunIntensity: 2.25,
    sunPosition: [145, 165, -95],
    hemiSky: 0x9fd8ff,
    hemiGround: 0x4b7447,
    hemiIntensity: 0.85,
    ambientColor: 0xcbe4ff,
    ambientIntensity: 0.32,
    waterColor: 0x1ea8bf,
    waterDeepColor: 0x0b4b7a,
    cloudColor: 0xffffff,
    starOpacity: 0,
    exposure: 1.08,
  },
  {
    id: 'golden-sunset',
    name: 'Golden Sunset',
    subtitle: 'Amber horizon glow',
    skyTop: 0x2c3673,
    skyHorizon: 0xff8e53,
    skyBottom: 0x5c3659,
    fogColor: 0xe98b63,
    fogNear: 130,
    fogFar: 490,
    sunColor: 0xffb36b,
    sunIntensity: 2.35,
    sunPosition: [-185, 58, -110],
    hemiSky: 0xffb88c,
    hemiGround: 0x4a3444,
    hemiIntensity: 0.78,
    ambientColor: 0xffb592,
    ambientIntensity: 0.34,
    waterColor: 0x2b6e87,
    waterDeepColor: 0x1b274b,
    cloudColor: 0xffcfb3,
    starOpacity: 0.25,
    exposure: 1.05,
  },
  {
    id: 'starlight',
    name: 'Starlight',
    subtitle: 'Moonlit archipelago',
    skyTop: 0x050918,
    skyHorizon: 0x17294d,
    skyBottom: 0x081124,
    fogColor: 0x132240,
    fogNear: 125,
    fogFar: 460,
    sunColor: 0xc9dcff,
    sunIntensity: 1.25,
    sunPosition: [120, 145, 115],
    hemiSky: 0x4c6ea8,
    hemiGround: 0x182538,
    hemiIntensity: 0.65,
    ambientColor: 0x526fa3,
    ambientIntensity: 0.42,
    waterColor: 0x14416b,
    waterDeepColor: 0x061329,
    cloudColor: 0x5f749c,
    starOpacity: 1.0,
    exposure: 0.96,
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
  // 2D gradient noise on a unit square peaks at ~1/sqrt(2); scale by sqrt(2) and clamp.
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

/**
 * Deterministic main island terrain height at world (x, z).
 * Features a dramatic central peak (~30 units), scenic ridges/meadows,
 * sandy coves/beaches near SEA_LEVEL, and deep ocean floor (-10..-14) beyond ~ISLAND_RADIUS.
 */
export function getTerrainHeight(x, z) {
  const r = Math.hypot(x, z);

  // Organic coastline contour with coves and headlands inside ISLAND_RADIUS.
  const coastWarp = fbm2D(x * 0.011 + 11.3, z * 0.011 - 6.7, 3);
  const coveDetail = noise2D(x * 0.025 - 4.1, z * 0.025 + 8.9) * 5.5;
  const shoreRadius = 108 + coastWarp * 15 + coveDetail;
  const normR = r / Math.max(40, shoreRadius);

  // Deep ocean floor outside the island shelf (-10..-14).
  const seabed = -12.2 + fbm2D(x * 0.018 + 3.7, z * 0.018 - 9.2, 2) * 1.4;

  if (normR >= 1.32) {
    return seabed;
  }

  // Smooth island shelf rising from seabed past SEA_LEVEL into coastal flats.
  const shelfMask = smoothstep(1.3, 0.72, normR);
  const inlandMask = smoothstep(1.04, 0.28, normR);

  // Base meadow elevation across the interior of the island.
  const baseIsland = 5.4 * smoothstep(1.02, 0.42, normR);

  // Dramatic central mountain peak near (0, -4).
  const centralPeak =
    gaussianHill(x, z, 0, -4, 23, 21.5) +
    gaussianHill(x, z, 4, -8, 11, 5.2);

  // Scenic surrounding landmarks & rolling landforms:
  // 1. Southern elevated overlook plateau (around SPAWN_POINT near (0, 62))
  const southOverlook = gaussianHill(x, z, 0, 62, 22, 6.2);
  // 2. Western Emerald Ridge
  const westRidge = gaussianHill(x, z, -52, 14, 21, 9.8);
  // 3. Northern Whispering Bluff
  const northBluff = gaussianHill(x, z, 16, -58, 22, 9.2);
  // 4. Southeastern Amber Headland
  const eastHeadland = gaussianHill(x, z, 58, 22, 21, 8.2);
  // 5. Northwestern saddle ridge
  const nwHill = gaussianHill(x, z, -38, -36, 18, 5.0);

  // Natural rolling meadows and ridgeline texture.
  const broadNoise = fbm2D(x * 0.017 + 21.4, z * 0.017 + 4.8, 4) * 3.8 * inlandMask;
  const fineNoise = fbm2D(x * 0.048 - 7.2, z * 0.048 + 15.1, 3) * 1.15 * inlandMask;

  // Slightly flatten the spawn overlook crown so the player spawns on a comfortable terrace.
  const spawnDist = Math.hypot(x - 0, z - 62);
  const spawnCalm = smoothstep(16, 4, spawnDist);
  const dampedNoise = (broadNoise + fineNoise) * (1 - 0.65 * spawnCalm);

  const landHeight =
    baseIsland +
    centralPeak +
    southOverlook +
    westRidge +
    northBluff +
    eastHeadland +
    nwHill +
    dampedNoise;

  // Blend smoothly from deep ocean seabed up onto the island beaches and hills.
  const blended = lerp(seabed, landHeight, shelfMask);

  // Gentle sandy beach shelf easing around SEA_LEVEL for inviting shorelines.
  const beachFlatten = smoothstep(1.06, 0.88, normR) * smoothstep(0.68, 0.88, normR);
  return blended - beachFlatten * 0.35;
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

/**
 * Resolves the highest valid support surface beneath/near a character at (x, z, currentY).
 * Sky islands only support when the character is at/above the plateau (within stepUp),
 * never snapping a character flying underneath a sky island up onto its roof.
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

// Scenic elevated southern overlook facing north toward the central peak & sky islands.
const SPAWN_X = 0;
const SPAWN_Z = 62;
export const SPAWN_POINT = {
  x: SPAWN_X,
  y: getTerrainHeight(SPAWN_X, SPAWN_Z),
  z: SPAWN_Z,
};

/**
 * Returns exactly 8 well-separated crystal placement objects:
 * 4 on distinct main island landmarks and 4 atop the 4 floating sky islands.
 */
export function getCrystalLocations() {
  const mainDefs = [
    {
      id: 'skycrest-summit',
      name: 'Skycrest Summit',
      x: 1,
      z: -5,
      color: 0x38e8ff,
    },
    {
      id: 'emerald-ridge',
      name: 'Emerald Ridge',
      x: -52,
      z: 14,
      color: 0x4dff9b,
    },
    {
      id: 'whispering-bluff',
      name: 'Whispering Bluff',
      x: 16,
      z: -58,
      color: 0xff6bd6,
    },
    {
      id: 'amber-headland',
      name: 'Amber Headland',
      x: 58,
      z: 22,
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
