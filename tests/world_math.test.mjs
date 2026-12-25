import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SEA_LEVEL,
  ISLAND_RADIUS,
  SKY_ISLANDS,
  SKY_PRESETS,
  WEATHER_PRESETS,
  TOWN_LAYOUT,
  NPC_DEFINITIONS,
  SPAWN_POINT,
  noise2D,
  fbm2D,
  getTerrainHeight,
  getTerrainNormal,
  getSkyIslandSurfaceAt,
  getTownPathMask,
  getTownStructureSurfaceAt,
  resolveTownCollisions,
  getSupportSurface,
  getZoneNameAt,
  getCrystalLocations,
} from '../src/terrain_math.js';

test('Expanded main island terrain (220u): determinism, peaks, seabed, normals, and dry spawn', () => {
  assert.equal(SEA_LEVEL, 0);
  assert.equal(ISLAND_RADIUS, 220);

  // Noise & terrain determinism
  const sampleCoords = [
    [0, 0],
    [16, 88],
    [-45, 32],
    [46, 112],
    [180, -140],
  ];
  for (const [x, z] of sampleCoords) {
    const n1 = noise2D(x * 0.05, z * 0.05);
    const n2 = noise2D(x * 0.05, z * 0.05);
    assert.equal(n1, n2);
    assert.ok(n1 >= -1 && n1 <= 1);
    assert.equal(fbm2D(x * 0.02, z * 0.02, 4), fbm2D(x * 0.02, z * 0.02, 4));
    assert.equal(getTerrainHeight(x, z), getTerrainHeight(x, z));
  }

  // Dramatic central mountain peak well above SEA_LEVEL
  let peak = -Infinity;
  for (let x = -40; x <= 40; x += 4) {
    for (let z = -40; z <= 40; z += 4) {
      peak = Math.max(peak, getTerrainHeight(x, z));
    }
  }
  assert.ok(peak > 34, `Expected central mountain peak > 34, got ${peak}`);

  // Deep seabed far beyond ISLAND_RADIUS in all directions
  const farR = ISLAND_RADIUS * 1.45;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const h = getTerrainHeight(Math.cos(a) * farR, Math.sin(a) * farR);
    assert.ok(h < SEA_LEVEL - 8, `Expected seabed < -8 at farR, got ${h}`);
  }

  // Unit upward normals
  for (const [x, z] of sampleCoords) {
    const n = getTerrainNormal(x, z);
    const len = Math.hypot(n.x, n.y, n.z);
    assert.ok(Math.abs(len - 1) < 1e-5, `Normal length should be ~1, got ${len}`);
    assert.ok(n.y > 0.3, `Normal should point upward, got y=${n.y}`);
  }

  // Spawn point dry, finite, matching terrain, and outside town building footprints
  assert.ok(Number.isFinite(SPAWN_POINT.x) && Number.isFinite(SPAWN_POINT.y) && Number.isFinite(SPAWN_POINT.z));
  assert.ok(SPAWN_POINT.y > SEA_LEVEL + 2);
  assert.ok(Math.abs(SPAWN_POINT.y - getTerrainHeight(SPAWN_POINT.x, SPAWN_POINT.z)) < 1e-4);
  const spawnCol = resolveTownCollisions(SPAWN_POINT.x, SPAWN_POINT.z, 0.8);
  assert.equal(spawnCol.collided, false, 'SPAWN_POINT must not collide with town buildings');
});

test('Sky islands: 4 distinct, non-overlapping, elevated islands with accurate surface queries', () => {
  assert.equal(SKY_ISLANDS.length, 4);
  const ids = new Set();
  const names = new Set();

  for (const isl of SKY_ISLANDS) {
    assert.ok(!ids.has(isl.id));
    assert.ok(!names.has(isl.name));
    ids.add(isl.id);
    names.add(isl.name);
    assert.ok(isl.radius > 10 && isl.thickness > 10);
    assert.ok(isl.y > SEA_LEVEL + 25);

    const groundBelow = getTerrainHeight(isl.x, isl.z);
    assert.ok(isl.y - isl.thickness > groundBelow + 4, `${isl.name} should clear terrain below`);

    const centerHit = getSkyIslandSurfaceAt(isl.x, isl.z);
    assert.ok(centerHit && centerHit.island.id === isl.id);
    assert.ok(centerHit.height >= isl.y && centerHit.height <= isl.y + 1.6);

    const outsideHit = getSkyIslandSurfaceAt(isl.x + isl.radius + 3, isl.z);
    assert.equal(outsideHit, null);
  }

  for (let i = 0; i < SKY_ISLANDS.length; i++) {
    for (let j = i + 1; j < SKY_ISLANDS.length; j++) {
      const a = SKY_ISLANDS[i];
      const b = SKY_ISLANDS[j];
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(d > a.radius + b.radius + 10, `Sky islands ${a.id} and ${b.id} overlap`);
    }
  }
});

test('Sky presets (3) and Weather presets (4) in exact order with required fields', () => {
  assert.equal(SKY_PRESETS.length, 3);
  assert.deepEqual(
    SKY_PRESETS.map((p) => p.name),
    ['Daylight', 'Golden Sunset', 'Starlight']
  );
  assert.equal(SKY_PRESETS[0].starOpacity, 0);
  assert.ok(SKY_PRESETS[2].starOpacity > 0.8);

  assert.equal(WEATHER_PRESETS.length, 4);
  assert.deepEqual(
    WEATHER_PRESETS.map((w) => w.id),
    ['clear', 'coastal-fog', 'rain', 'thunderstorm']
  );
  assert.deepEqual(
    WEATHER_PRESETS.map((w) => w.name),
    ['Clear', 'Coastal Fog', 'Rain', 'Thunderstorm']
  );

  for (const w of WEATHER_PRESETS) {
    assert.ok(typeof w.fogDensityMul === 'number' && w.fogDensityMul >= 1);
    assert.ok(typeof w.windStrength === 'number' && w.windStrength > 0);
    assert.ok(Array.isArray(w.windDirection) && w.windDirection.length === 2);
    assert.ok(typeof w.rainIntensity === 'number' && w.rainIntensity >= 0 && w.rainIntensity <= 1);
    assert.ok(typeof w.waveChop === 'number' && w.waveChop >= 1);
  }
  assert.equal(WEATHER_PRESETS[0].rainIntensity, 0);
  assert.ok(WEATHER_PRESETS[1].fogDensityMul > WEATHER_PRESETS[0].fogDensityMul);
  assert.ok(WEATHER_PRESETS[2].rainIntensity > 0.5);
  assert.ok(WEATHER_PRESETS[3].lightningFreq > 0);
});

test('Cresthaven Harbor town layout, walkable pier, path mask, building collisions, and support surfaces', () => {
  assert.equal(TOWN_LAYOUT.name, 'Cresthaven Harbor');
  assert.ok(TOWN_LAYOUT.buildings.length >= 6);
  assert.ok(TOWN_LAYOUT.stalls.length >= 3);
  assert.ok(TOWN_LAYOUT.lanterns.length >= 10);
  assert.ok(TOWN_LAYOUT.paths.length >= 1);

  // Path mask stays in [0, 1] and is active in plaza center
  const plazaMask = getTownPathMask(TOWN_LAYOUT.center.x, TOWN_LAYOUT.center.z);
  assert.ok(plazaMask > 0.5 && plazaMask <= 1);
  assert.equal(getTownPathMask(-160, -160), 0);

  // Pier extends over water and supports walking on top
  const pier = TOWN_LAYOUT.pier;
  const pierMidZ = (pier.zStart + pier.zEnd) * 0.5;
  const pierSurface = getTownStructureSurfaceAt(pier.x, pierMidZ);
  assert.ok(pierSurface && pierSurface.type === 'pier');
  assert.equal(pierSurface.height, pier.deckY);
  assert.equal(getTownStructureSurfaceAt(pier.x + pier.halfWidth + 4, pierMidZ), null);

  // Support surface resolves pier deck when above pier, water when deep under/away, and sky island without upward teleport
  const onPier = getSupportSurface(pier.x, pierMidZ, pier.deckY + 1.0, 2.4);
  assert.equal(onPier.type, 'pier');
  assert.equal(onPier.height, pier.deckY);
  assert.equal(
    getZoneNameAt(pier.x, pierMidZ, pier.deckY, true, 'pier', null),
    'Cresthaven Pier'
  );

  const isl = SKY_ISLANDS[0];
  const aboveSky = getSupportSurface(isl.x, isl.z, isl.y + 4, 2.4);
  assert.equal(aboveSky.type, 'sky');
  assert.equal(aboveSky.island.id, isl.id);

  const belowSky = getSupportSurface(isl.x, isl.z, isl.y - 12, 2.4);
  assert.notEqual(belowSky.type, 'sky', 'Must not teleport player upward from underneath a sky island');

  const farOcean = getSupportSurface(ISLAND_RADIUS * 1.6, 0, 5, 2.4);
  assert.equal(farOcean.type, 'water');
  assert.equal(farOcean.height, SEA_LEVEL);

  // Building, stall, fountain & lighthouse collisions push points cleanly outside
  for (const b of TOWN_LAYOUT.buildings) {
    const pushed = resolveTownCollisions(b.x, b.z, 0.7);
    assert.equal(pushed.collided, true, `Center of building ${b.id} must collide`);
    assert.ok(Math.hypot(pushed.x - b.x, pushed.z - b.z) > 1.0);

    // Verify exact Three.js right-handed rotation.y parity at building corner
    const cosY = Math.cos(b.rotationY || 0);
    const sinY = Math.sin(b.rotationY || 0);
    const lx = b.width * 0.44;
    const lz = b.depth * 0.44;
    const trueCornerX = b.x + lx * cosY + lz * sinY;
    const trueCornerZ = b.z - lx * sinY + lz * cosY;
    const cornerHit = resolveTownCollisions(trueCornerX, trueCornerZ, 0.25);
    assert.equal(cornerHit.collided, true, `True Three.js rotated corner of ${b.id} must collide`);
  }

  // Market stalls collide cleanly
  for (const st of TOWN_LAYOUT.stalls) {
    const stHit = resolveTownCollisions(st.x, st.z, 0.5);
    assert.equal(stHit.collided, true, `Market stall ${st.id} must collide`);
  }

  // Plaza stone fountain collides cleanly
  const fountainHit = resolveTownCollisions(TOWN_LAYOUT.center.x + 1.0, TOWN_LAYOUT.center.z, 0.5);
  assert.equal(fountainHit.collided, true, 'Plaza fountain must collide');
  assert.ok(
    Math.hypot(fountainHit.x - TOWN_LAYOUT.center.x, fountainHit.z - TOWN_LAYOUT.center.z) >= 3.9
  );

  const lh = TOWN_LAYOUT.lighthouse;
  const lhPush = resolveTownCollisions(lh.x + 0.5, lh.z, 0.7);
  assert.equal(lhPush.collided, true, 'Inside lighthouse must collide');
  assert.ok(Math.hypot(lhPush.x - lh.x, lhPush.z - lh.z) >= lh.radius + 0.65);
});

test('Interactive NPCs (6) and Crystals (8) placement integrity', () => {
  assert.equal(NPC_DEFINITIONS.length, 6);
  const npcIds = new Set();
  let errandCount = 0;

  for (const npc of NPC_DEFINITIONS) {
    assert.ok(!npcIds.has(npc.id));
    npcIds.add(npc.id);
    assert.ok(npc.name && npc.role && npc.greeting);
    assert.ok(Array.isArray(npc.lines) && npc.lines.length >= 1);
    assert.ok(npc.weatherLines && npc.weatherLines.clear && npc.weatherLines.thunderstorm);
    if (npc.errandId) errandCount++;

    const col = resolveTownCollisions(npc.x, npc.z, 0.72);
    assert.equal(col.collided, false, `NPC ${npc.id} must have >= 0.72u clearance from colliders`);

    const pierHit = getTownStructureSurfaceAt(npc.x, npc.z);
    const expectedY = pierHit ? pierHit.height : getTerrainHeight(npc.x, npc.z);
    assert.ok(Math.abs(npc.y - expectedY) < 0.2, `NPC ${npc.id} y=${npc.y} should sit on surface ${expectedY}`);
  }
  assert.equal(errandCount, 3, 'Expected exactly 3 errand-giving NPCs');

  // Verify spawn overlook is walkable (not a vertical cliff)
  const spawnNormal = getTerrainNormal(SPAWN_POINT.x, SPAWN_POINT.z);
  assert.ok(spawnNormal.y > 0.8, `SPAWN_POINT slope should be walkable, got normal.y=${spawnNormal.y}`);

  // Verify buildings do not overlap each other
  const buildings = TOWN_LAYOUT.buildings;
  for (let i = 0; i < buildings.length; i++) {
    for (let j = i + 1; j < buildings.length; j++) {
      const a = buildings[i];
      const b = buildings[j];
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      const minCenterDist = Math.hypot(a.width, a.depth) * 0.5 + Math.hypot(b.width, b.depth) * 0.5;
      assert.ok(dist >= minCenterDist, `Buildings ${a.id} and ${b.id} are too close (${dist.toFixed(2)})`);
    }
  }

  // 8 well-separated crystals covering main island + all 4 sky islands
  const crystals = getCrystalLocations();
  assert.equal(crystals.length, 8);
  const cIds = new Set();
  const coveredSkyIds = new Set();
  let mainCount = 0;

  for (const c of crystals) {
    assert.ok(!cIds.has(c.id));
    cIds.add(c.id);
    assert.ok(c.y > SEA_LEVEL + 3);
    if (c.location === 'sky') {
      coveredSkyIds.add(c.islandId);
      const hit = getSkyIslandSurfaceAt(c.x, c.z);
      assert.ok(hit && c.y > hit.height + 1.0);
    } else {
      mainCount++;
      assert.ok(c.y > getTerrainHeight(c.x, c.z) + 1.0);
      const col = resolveTownCollisions(c.x, c.z, 1.0);
      assert.equal(col.collided, false, `Main crystal ${c.id} must not be inside a building`);
    }
  }
  assert.equal(mainCount, 4);
  assert.equal(coveredSkyIds.size, 4);

  for (let i = 0; i < crystals.length; i++) {
    for (let j = i + 1; j < crystals.length; j++) {
      const a = crystals[i];
      const b = crystals[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      assert.ok(dist > 25, `Crystals ${a.id} and ${b.id} too close (${dist})`);
    }
  }
});
