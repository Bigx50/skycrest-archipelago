import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SEA_LEVEL,
  ISLAND_RADIUS,
  SKY_ISLANDS,
  SKY_PRESETS,
  SPAWN_POINT,
  noise2D,
  fbm2D,
  getTerrainHeight,
  getTerrainNormal,
  getSkyIslandSurfaceAt,
  getSupportSurface,
  getCrystalLocations,
} from '../src/terrain_math.js';

test('Main island terrain: determinism, peaks, ocean floor, coastline, normals, and spawn', () => {
  assert.equal(typeof SEA_LEVEL, 'number');
  assert.equal(SEA_LEVEL, 0);
  assert.ok(typeof ISLAND_RADIUS === 'number' && ISLAND_RADIUS > 50, 'ISLAND_RADIUS should be positive');

  // Determinism & noise bounds
  const sampleCoords = [
    [0, 0],
    [17.3, -24.8],
    [-62.1, 41.5],
    [115.4, 88.2],
    [-190, -140],
  ];
  for (const [x, z] of sampleCoords) {
    const n1 = noise2D(x, z);
    const n2 = noise2D(x, z);
    assert.equal(n1, n2, `noise2D(${x}, ${z}) must be deterministic`);
    assert.ok(Number.isFinite(n1) && n1 >= -1 && n1 <= 1, `noise2D(${x}, ${z})=${n1} must be in [-1, 1]`);

    const f1 = fbm2D(x, z, 4);
    const f2 = fbm2D(x, z, 4);
    assert.equal(f1, f2, `fbm2D(${x}, ${z}) must be deterministic`);
    assert.ok(Number.isFinite(f1), `fbm2D(${x}, ${z}) must be finite`);

    const h1 = getTerrainHeight(x, z);
    const h2 = getTerrainHeight(x, z);
    assert.equal(h1, h2, `getTerrainHeight(${x}, ${z}) must be deterministic`);
    assert.ok(Number.isFinite(h1), `getTerrainHeight(${x}, ${z}) must be finite`);
  }

  // Central highland peaks well above SEA_LEVEL
  let maxCentralHeight = -Infinity;
  for (let x = -45; x <= 45; x += 3) {
    for (let z = -45; z <= 45; z += 3) {
      const h = getTerrainHeight(x, z);
      if (h > maxCentralHeight) maxCentralHeight = h;
    }
  }
  assert.ok(
    maxCentralHeight >= SEA_LEVEL + 18,
    `Expected central highland peak >= ${SEA_LEVEL + 18}, got ${maxCentralHeight.toFixed(2)}`
  );

  // Ocean depth well below SEA_LEVEL far from center
  const farDist = ISLAND_RADIUS + 45;
  const farAngles = 8;
  for (let i = 0; i < farAngles; i++) {
    const angle = (i / farAngles) * Math.PI * 2;
    const x = Math.cos(angle) * farDist;
    const z = Math.sin(angle) * farDist;
    const h = getTerrainHeight(x, z);
    assert.ok(
      h <= SEA_LEVEL - 4,
      `Expected deep ocean <= ${SEA_LEVEL - 4} at (${x.toFixed(1)}, ${z.toFixed(1)}), got ${h.toFixed(2)}`
    );
  }

  // Smooth beach/coastline transition along radial rays (no massive jumps)
  for (let ray = 0; ray < 4; ray++) {
    const angle = (ray / 4) * Math.PI * 2 + 0.35;
    let prevH = getTerrainHeight(0, 0);
    let crossedSeaLevel = false;
    let maxStepDelta = 0;
    for (let r = 2; r <= ISLAND_RADIUS + 30; r += 2) {
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      const h = getTerrainHeight(x, z);
      const delta = Math.abs(h - prevH);
      if (delta > maxStepDelta) maxStepDelta = delta;
      if (prevH >= SEA_LEVEL && h < SEA_LEVEL) {
        crossedSeaLevel = true;
      }
      prevH = h;
    }
    assert.ok(crossedSeaLevel, `Radial ray ${ray} should transition from land above SEA_LEVEL into ocean`);
    assert.ok(
      maxStepDelta < 6,
      `Radial ray ${ray} should have smooth terrain transitions (max 2-unit step delta=${maxStepDelta.toFixed(2)})`
    );
  }

  // Valid unit normals pointing upward
  for (const [x, z] of sampleCoords) {
    const n = getTerrainNormal(x, z);
    assert.ok(
      n && Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.z),
      `getTerrainNormal(${x}, ${z}) must return finite {x, y, z}`
    );
    const len = Math.hypot(n.x, n.y, n.z);
    assert.ok(Math.abs(len - 1) < 1e-4, `Normal at (${x}, ${z}) should be unit length, got ${len}`);
    assert.ok(n.y > 0, `Normal at (${x}, ${z}) should point upward (y > 0), got y=${n.y}`);
  }

  // Valid SPAWN_POINT on dry land
  assert.ok(
    SPAWN_POINT &&
      Number.isFinite(SPAWN_POINT.x) &&
      Number.isFinite(SPAWN_POINT.y) &&
      Number.isFinite(SPAWN_POINT.z),
    'SPAWN_POINT must have finite x, y, z'
  );
  const spawnTerrainH = getTerrainHeight(SPAWN_POINT.x, SPAWN_POINT.z);
  assert.ok(
    Math.abs(SPAWN_POINT.y - spawnTerrainH) < 0.05,
    `SPAWN_POINT.y (${SPAWN_POINT.y}) should match getTerrainHeight (${spawnTerrainH})`
  );
  assert.ok(
    SPAWN_POINT.y > SEA_LEVEL + 1,
    `SPAWN_POINT must be safely on dry land above SEA_LEVEL, got y=${SPAWN_POINT.y}`
  );
  const spawnNormal = getTerrainNormal(SPAWN_POINT.x, SPAWN_POINT.z);
  assert.ok(spawnNormal.y > 0.7, `SPAWN_POINT should not be on a sheer cliff (normal.y=${spawnNormal.y})`);
});

test('Sky islands: 4 distinct, non-overlapping, elevated islands with accurate surface queries', () => {
  assert.ok(Array.isArray(SKY_ISLANDS), 'SKY_ISLANDS must be an array');
  assert.equal(SKY_ISLANDS.length, 4, 'Expected exactly 4 sky islands');

  const ids = new Set();
  const names = new Set();

  for (const isl of SKY_ISLANDS) {
    assert.equal(typeof isl.id, 'string');
    assert.ok(isl.id.length > 0, 'Sky island id must be non-empty');
    assert.equal(typeof isl.name, 'string');
    assert.ok(isl.name.length > 0, 'Sky island name must be non-empty');
    assert.ok(!ids.has(isl.id), `Duplicate sky island id: ${isl.id}`);
    assert.ok(!names.has(isl.name), `Duplicate sky island name: ${isl.name}`);
    ids.add(isl.id);
    names.add(isl.name);

    assert.ok(Number.isFinite(isl.x) && Number.isFinite(isl.y) && Number.isFinite(isl.z));
    assert.ok(Number.isFinite(isl.radius) && isl.radius > 0, `${isl.id} radius must be > 0`);
    assert.ok(Number.isFinite(isl.thickness) && isl.thickness > 0, `${isl.id} thickness must be > 0`);

    // Elevated clearly above SEA_LEVEL and main terrain below
    const groundBelow = getTerrainHeight(isl.x, isl.z);
    assert.ok(
      isl.y > SEA_LEVEL + 15,
      `${isl.id} y=${isl.y} must be clearly elevated above SEA_LEVEL`
    );
    assert.ok(
      isl.y > groundBelow + 10,
      `${isl.id} y=${isl.y} must be clearly above main terrain below (${groundBelow.toFixed(2)})`
    );

    // Surface hit inside radius
    const centerHit = getSkyIslandSurfaceAt(isl.x, isl.z);
    assert.ok(centerHit !== null, `getSkyIslandSurfaceAt should hit center of ${isl.id}`);
    assert.equal(centerHit.island.id, isl.id);
    assert.ok(
      Number.isFinite(centerHit.height) && centerHit.height >= isl.y - 0.5 && centerHit.height <= isl.y + 4,
      `${isl.id} center surface height (${centerHit.height}) should be near isl.y (${isl.y})`
    );

    const midHit = getSkyIslandSurfaceAt(isl.x + isl.radius * 0.5, isl.z);
    assert.ok(midHit !== null, `getSkyIslandSurfaceAt should hit mid-radius of ${isl.id}`);
    assert.equal(midHit.island.id, isl.id);
    assert.ok(Number.isFinite(midHit.height));
  }

  // Non-overlapping horizontally
  for (let i = 0; i < SKY_ISLANDS.length; i++) {
    for (let j = i + 1; j < SKY_ISLANDS.length; j++) {
      const a = SKY_ISLANDS[i];
      const b = SKY_ISLANDS[j];
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(
        dist > a.radius + b.radius,
        `Sky islands ${a.id} and ${b.id} overlap horizontally (dist=${dist.toFixed(2)}, sumRadii=${a.radius + b.radius})`
      );
    }
  }

  // Outside radius returns null (check points just beyond each island's rim that aren't inside any other island)
  assert.equal(getSkyIslandSurfaceAt(999, 999), null, 'Far open sky should return null');
  for (const isl of SKY_ISLANDS) {
    // Pick a direction pointing radially away from origin so it is well outside the rim
    const mag = Math.hypot(isl.x, isl.z) || 1;
    const outX = isl.x + (isl.x / mag) * (isl.radius + 3);
    const outZ = isl.z + (isl.z / mag) * (isl.radius + 3);
    const insideAnother = SKY_ISLANDS.some(
      (other) => Math.hypot(outX - other.x, outZ - other.z) <= other.radius
    );
    if (!insideAnother) {
      assert.equal(
        getSkyIslandSurfaceAt(outX, outZ),
        null,
        `Point outside ${isl.id} radius should return null`
      );
    }
  }
});

test('Support surface / landing logic: sky islands, no upward teleport underneath, main terrain, and open ocean', () => {
  for (const isl of SKY_ISLANDS) {
    const skyHit = getSkyIslandSurfaceAt(isl.x, isl.z);
    assert.ok(skyHit, `Expected sky surface for ${isl.id}`);

    // Above the sky island -> lands on top of the sky island
    const above = getSupportSurface(isl.x, isl.z, skyHit.height + 5);
    assert.equal(above.type, 'sky', `Player above ${isl.id} should land on 'sky'`);
    assert.equal(above.island?.id, isl.id);
    assert.equal(above.height, skyHit.height);

    // Slightly below top surface within stepUp -> still steps onto sky island
    const stepOn = getSupportSurface(isl.x, isl.z, skyHit.height - 1.0, 2.4);
    assert.equal(stepOn.type, 'sky', `Player stepping onto ${isl.id} rim should resolve to 'sky'`);
    assert.equal(stepOn.island?.id, isl.id);

    // Flying underneath the sky island -> MUST NOT teleport up to the sky island!
    const underY = skyHit.height - 10;
    const under = getSupportSurface(isl.x, isl.z, underY, 2.4);
    assert.notEqual(
      under.type,
      'sky',
      `Player flying underneath ${isl.id} (y=${underY.toFixed(1)}) must not snap upward to sky island`
    );
    assert.ok(
      under.type === 'terrain' || under.type === 'water',
      `Underneath ${isl.id} should fall back to terrain or water, got ${under.type}`
    );
    assert.equal(under.island, null);

    const terrainH = getTerrainHeight(isl.x, isl.z);
    const expectedFallbackH = terrainH >= SEA_LEVEL ? terrainH : SEA_LEVEL;
    assert.ok(
      Math.abs(under.height - expectedFallbackH) < 1e-6,
      `Fallback height under ${isl.id} should equal ${expectedFallbackH}, got ${under.height}`
    );
  }

  // Open ocean returns 'water' at SEA_LEVEL
  const oceanX = ISLAND_RADIUS + 60;
  const oceanZ = 0;
  assert.equal(getSkyIslandSurfaceAt(oceanX, oceanZ), null);
  const oceanSupport = getSupportSurface(oceanX, oceanZ, 12);
  assert.equal(oceanSupport.type, 'water');
  assert.equal(oceanSupport.height, SEA_LEVEL);
  assert.equal(oceanSupport.island, null);

  // Dry land at SPAWN_POINT (outside sky islands) returns 'terrain'
  const spawnUnderSky = getSkyIslandSurfaceAt(SPAWN_POINT.x, SPAWN_POINT.z);
  const spawnSupport = getSupportSurface(SPAWN_POINT.x, SPAWN_POINT.z, SPAWN_POINT.y + 1);
  if (!spawnUnderSky) {
    assert.equal(spawnSupport.type, 'terrain');
    assert.ok(Math.abs(spawnSupport.height - SPAWN_POINT.y) < 0.05);
    assert.equal(spawnSupport.island, null);
  }
});

test('Sky presets: Daylight, Golden Sunset, Starlight in exact order with required properties', () => {
  assert.ok(Array.isArray(SKY_PRESETS), 'SKY_PRESETS must be an array');
  assert.equal(SKY_PRESETS.length, 3, 'Expected exactly 3 sky presets');

  const expectedNames = ['Daylight', 'Golden Sunset', 'Starlight'];
  const requiredProps = [
    'id',
    'name',
    'subtitle',
    'skyTop',
    'skyHorizon',
    'skyBottom',
    'fogColor',
    'fogNear',
    'fogFar',
    'sunColor',
    'sunIntensity',
    'sunPosition',
    'hemiSky',
    'hemiGround',
    'hemiIntensity',
    'ambientColor',
    'ambientIntensity',
    'waterColor',
    'waterDeepColor',
    'cloudColor',
    'starOpacity',
    'exposure',
  ];

  for (let i = 0; i < expectedNames.length; i++) {
    const preset = SKY_PRESETS[i];
    assert.equal(preset.name, expectedNames[i], `Preset ${i} should be named "${expectedNames[i]}"`);
    for (const prop of requiredProps) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(preset, prop) && preset[prop] !== undefined && preset[prop] !== null,
        `Preset "${preset.name}" is missing required property "${prop}"`
      );
    }
    assert.ok(Array.isArray(preset.sunPosition) && preset.sunPosition.length === 3, `${preset.name} sunPosition must be [x,y,z]`);
    for (const coord of preset.sunPosition) {
      assert.ok(Number.isFinite(coord), `${preset.name} sunPosition coordinates must be finite numbers`);
    }
    assert.ok(preset.fogNear > 0 && preset.fogFar > preset.fogNear, `${preset.name} fogNear < fogFar required`);
    assert.ok(Number.isFinite(preset.sunIntensity) && preset.sunIntensity > 0);
    assert.ok(Number.isFinite(preset.hemiIntensity) && preset.hemiIntensity > 0);
    assert.ok(Number.isFinite(preset.ambientIntensity) && preset.ambientIntensity >= 0);
    assert.ok(Number.isFinite(preset.exposure) && preset.exposure > 0);
    assert.ok(Number.isFinite(preset.starOpacity) && preset.starOpacity >= 0 && preset.starOpacity <= 1);
  }

  assert.equal(SKY_PRESETS[0].starOpacity, 0, 'Daylight starOpacity must be 0');
  assert.ok(SKY_PRESETS[2].starOpacity > 0, 'Starlight starOpacity must be > 0');
  assert.ok(
    SKY_PRESETS[2].starOpacity > SKY_PRESETS[1].starOpacity,
    'Starlight starOpacity should exceed Golden Sunset starOpacity'
  );
});

test('Crystal locations: 8 unique, above-surface, well-separated crystals covering main and all 4 sky islands', () => {
  const crystals = getCrystalLocations();
  assert.ok(Array.isArray(crystals), 'getCrystalLocations() must return an array');
  assert.equal(crystals.length, 8, 'Expected exactly 8 crystals');

  const ids = new Set();
  const names = new Set();
  const islandMap = new Map(SKY_ISLANDS.map((isl) => [isl.id, isl]));
  const coveredSkyIslands = new Set();
  let mainIslandCount = 0;

  for (const c of crystals) {
    assert.equal(typeof c.id, 'string');
    assert.ok(c.id.length > 0);
    assert.equal(typeof c.name, 'string');
    assert.ok(c.name.length > 0);
    assert.ok(!ids.has(c.id), `Duplicate crystal id: ${c.id}`);
    assert.ok(!names.has(c.name), `Duplicate crystal name: ${c.name}`);
    ids.add(c.id);
    names.add(c.name);

    assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.z), `Crystal ${c.id} must have finite coordinates`);
    assert.equal(typeof c.color, 'number', `Crystal ${c.id} color must be a numeric hex value`);
    assert.ok(c.y > SEA_LEVEL, `Crystal ${c.id} must be strictly above SEA_LEVEL (got y=${c.y})`);

    if (c.location === 'main') {
      mainIslandCount++;
      assert.equal(c.islandId, null, `Main island crystal ${c.id} should have islandId === null`);
      const groundH = getTerrainHeight(c.x, c.z);
      assert.ok(
        groundH > SEA_LEVEL,
        `Main island crystal ${c.id} must be positioned over dry terrain (groundH=${groundH.toFixed(2)})`
      );
      assert.ok(
        c.y > groundH + 0.5,
        `Main island crystal ${c.id} (y=${c.y.toFixed(2)}) must float above terrain (${groundH.toFixed(2)})`
      );
    } else if (c.location === 'sky') {
      assert.ok(islandMap.has(c.islandId), `Sky crystal ${c.id} references unknown islandId "${c.islandId}"`);
      coveredSkyIslands.add(c.islandId);
      const hit = getSkyIslandSurfaceAt(c.x, c.z);
      assert.ok(hit !== null, `Sky crystal ${c.id} must lie within its sky island radius`);
      assert.equal(hit.island.id, c.islandId, `Sky crystal ${c.id} must sit over island "${c.islandId}"`);
      assert.ok(
        c.y > hit.height + 0.5,
        `Sky crystal ${c.id} (y=${c.y.toFixed(2)}) must float above sky island surface (${hit.height.toFixed(2)})`
      );
    } else {
      assert.fail(`Crystal ${c.id} has invalid location "${c.location}"`);
    }
  }

  assert.ok(mainIslandCount >= 1, 'Crystals must cover the main island');
  assert.equal(mainIslandCount, 4, 'Expected 4 crystals on the main island');
  assert.equal(coveredSkyIslands.size, SKY_ISLANDS.length, 'Crystals must cover all 4 sky islands');

  // Well separated from each other
  for (let i = 0; i < crystals.length; i++) {
    for (let j = i + 1; j < crystals.length; j++) {
      const a = crystals[i];
      const b = crystals[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      assert.ok(
        dist > 20,
        `Crystals ${a.id} and ${b.id} are too close (3D dist=${dist.toFixed(2)}, expected > 20)`
      );
    }
  }
});
