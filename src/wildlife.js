import * as THREE from 'three';
import {
  SEA_LEVEL,
  ISLAND_RADIUS,
  SKY_ISLANDS,
  TOWN_LAYOUT,
  getTerrainHeight,
  getTerrainNormal,
  resolveTownCollisions,
} from './terrain_math.js';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function wrapAngle(a) {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

function dampAngle(current, target, lambda, dt) {
  const diff = wrapAngle(target - current);
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function createSeededRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createWildlifeSystem(scene) {
  const rng = createSeededRng(904217);
  const group = new THREE.Group();
  group.name = 'SkycrestWildlife';

  const spottedSet = new Set();

  // -------------------------------------------------------------------------
  // 1. Flocking Seabirds (20 articulated gulls / terns)
  // -------------------------------------------------------------------------
  const birds = [];
  const birdBodyMat = new THREE.MeshStandardMaterial({
    color: 0xf4f7fb,
    roughness: 0.72,
  });
  const birdWingMat = new THREE.MeshStandardMaterial({
    color: 0xd9e3ef,
    roughness: 0.74,
  });
  const birdTipMat = new THREE.MeshStandardMaterial({
    color: 0x384657,
    roughness: 0.75,
  });
  const beakMat = new THREE.MeshStandardMaterial({
    color: 0xf0a63b,
    roughness: 0.65,
  });

  const birdCenters = [
    { x: TOWN_LAYOUT.lighthouse.x - 10, y: 26, z: TOWN_LAYOUT.lighthouse.z + 18, r: 34 },
    { x: 0, y: 52, z: -8, r: 44 },
    { x: SKY_ISLANDS[0].x + 25, y: 48, z: SKY_ISLANDS[0].z + 25, r: 40 },
    { x: TOWN_LAYOUT.pier.x, y: 18, z: TOWN_LAYOUT.pier.zEnd + 10, r: 28 },
  ];

  const bodyGeo = new THREE.CapsuleGeometry(0.14, 0.52, 4, 6);
  bodyGeo.rotateX(Math.PI / 2);
  const wingGeo = new THREE.BoxGeometry(0.76, 0.045, 0.28);
  const tipGeo = new THREE.BoxGeometry(0.32, 0.04, 0.22);
  const tailGeo = new THREE.ConeGeometry(0.16, 0.34, 4);
  tailGeo.rotateX(-Math.PI / 2);
  const beakGeo = new THREE.ConeGeometry(0.055, 0.22, 5);
  beakGeo.rotateX(Math.PI / 2);

  const birdBodyMesh = new THREE.InstancedMesh(bodyGeo, birdBodyMat, 20);
  const birdBeakMesh = new THREE.InstancedMesh(beakGeo, beakMat, 20);
  const birdTailMesh = new THREE.InstancedMesh(tailGeo, birdTipMat, 20);
  const birdWingMesh = new THREE.InstancedMesh(wingGeo, birdWingMat, 40);
  const birdTipMesh = new THREE.InstancedMesh(tipGeo, birdTipMat, 40);
  birdBodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birdBeakMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birdTailMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birdWingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birdTipMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birdBodyMesh.frustumCulled = true;
  birdBeakMesh.frustumCulled = true;
  birdTailMesh.frustumCulled = true;
  birdWingMesh.frustumCulled = true;
  birdTipMesh.frustumCulled = true;
  group.add(birdBodyMesh, birdBeakMesh, birdTailMesh, birdWingMesh, birdTipMesh);

  const birdRootDummy = new THREE.Object3D();
  const birdPartDummy = new THREE.Object3D();
  const birdRootMat = new THREE.Matrix4();
  const birdPartMat = new THREE.Matrix4();
  const birdLeftPivotMat = new THREE.Matrix4();
  const birdRightPivotMat = new THREE.Matrix4();

  for (let i = 0; i < 20; i++) {
    const flock = birdCenters[i % birdCenters.length];
    const startAngle = rng() * Math.PI * 2;
    const orbitR = flock.r * (0.55 + rng() * 0.65);
    birds.push({
      flock,
      angle: startAngle,
      orbitR,
      scale: 0.88 + rng() * 0.42,
      angSpeed: (0.22 + rng() * 0.16) * (i % 2 === 0 ? 1 : -1),
      altOffset: (rng() - 0.5) * 9,
      flapPhase: rng() * Math.PI * 2,
      flapSpeed: 6.2 + rng() * 2.4,
      avoidTimer: 0,
      avoidDirX: 0,
      avoidDirZ: 0,
      yaw: 0,
      bank: 0,
      flap: 0,
      pos: new THREE.Vector3(
        flock.x + Math.cos(startAngle) * orbitR,
        flock.y,
        flock.z + Math.sin(startAngle) * orbitR
      ),
      prevPos: new THREE.Vector3(),
    });
  }

  function writeBirdPart(mesh, index, lx, ly, lz, rx, ry, rz) {
    birdPartDummy.position.set(lx, ly, lz);
    birdPartDummy.rotation.set(rx, ry, rz);
    birdPartDummy.scale.set(1, 1, 1);
    birdPartDummy.updateMatrix();
    birdPartMat.multiplyMatrices(birdRootMat, birdPartDummy.matrix);
    mesh.setMatrixAt(index, birdPartMat);
  }

  function syncBirdInstances() {
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      birdRootDummy.position.copy(b.pos);
      birdRootDummy.rotation.set(0, b.yaw, b.bank);
      birdRootDummy.scale.setScalar(b.scale);
      birdRootDummy.updateMatrix();
      birdRootMat.copy(birdRootDummy.matrix);

      writeBirdPart(birdBodyMesh, i, 0, 0, 0, 0, 0, 0);
      writeBirdPart(birdBeakMesh, i, 0, 0.02, 0.42, 0, 0, 0);
      writeBirdPart(birdTailMesh, i, 0, 0.01, -0.44, 0, 0, 0);

      const leftWingIndex = i * 2;
      const rightWingIndex = i * 2 + 1;
      birdPartDummy.position.set(-0.1, 0.04, 0.02);
      birdPartDummy.rotation.set(0, 0, b.flap);
      birdPartDummy.updateMatrix();
      birdLeftPivotMat.copy(birdPartDummy.matrix);
      birdPartDummy.position.set(0.1, 0.04, 0.02);
      birdPartDummy.rotation.set(0, 0, -b.flap);
      birdPartDummy.updateMatrix();
      birdRightPivotMat.copy(birdPartDummy.matrix);

      birdPartDummy.position.set(-0.38, 0, 0);
      birdPartDummy.rotation.set(0, 0, 0);
      birdPartDummy.updateMatrix();
      birdPartMat.multiplyMatrices(birdLeftPivotMat, birdPartDummy.matrix);
      birdPartMat.premultiply(birdRootMat);
      birdWingMesh.setMatrixAt(leftWingIndex, birdPartMat);

      birdPartDummy.position.set(-0.88, 0, -0.02);
      birdPartDummy.updateMatrix();
      birdPartMat.multiplyMatrices(birdLeftPivotMat, birdPartDummy.matrix);
      birdPartMat.premultiply(birdRootMat);
      birdTipMesh.setMatrixAt(leftWingIndex, birdPartMat);

      birdPartDummy.position.set(0.38, 0, 0);
      birdPartDummy.updateMatrix();
      birdPartMat.multiplyMatrices(birdRightPivotMat, birdPartDummy.matrix);
      birdPartMat.premultiply(birdRootMat);
      birdWingMesh.setMatrixAt(rightWingIndex, birdPartMat);

      birdPartDummy.position.set(0.88, 0, -0.02);
      birdPartDummy.updateMatrix();
      birdPartMat.multiplyMatrices(birdRightPivotMat, birdPartDummy.matrix);
      birdPartMat.premultiply(birdRootMat);
      birdTipMesh.setMatrixAt(rightWingIndex, birdPartMat);
    }
    birdBodyMesh.instanceMatrix.needsUpdate = true;
    birdBeakMesh.instanceMatrix.needsUpdate = true;
    birdTailMesh.instanceMatrix.needsUpdate = true;
    birdWingMesh.instanceMatrix.needsUpdate = true;
    birdTipMesh.instanceMatrix.needsUpdate = true;
    birdBodyMesh.computeBoundingSphere();
    birdBeakMesh.computeBoundingSphere();
    birdTailMesh.computeBoundingSphere();
    birdWingMesh.computeBoundingSphere();
    birdTipMesh.computeBoundingSphere();
  }

  // -------------------------------------------------------------------------
  // 2. Sea Life: Schooling Fish (42), Gliding Manta Rays (5), Leaping Dolphins (4)
  // -------------------------------------------------------------------------
  const fishBodyGeo = new THREE.ConeGeometry(0.12, 0.52, 5);
  fishBodyGeo.rotateX(Math.PI / 2);
  const fishMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.3,
    metalness: 0.35,
  });

  const fishCount = 42;
  const fishMesh = new THREE.InstancedMesh(fishBodyGeo, fishMat, fishCount);
  fishMesh.name = 'SchoolingFish';
  group.add(fishMesh);

  const fishSchools = [
    { x: TOWN_LAYOUT.pier.x - 5.5, z: TOWN_LAYOUT.pier.zStart + 24, r: 7.5 },
    { x: TOWN_LAYOUT.pier.x + 6.5, z: TOWN_LAYOUT.pier.zStart + 34, r: 8.5 },
    { x: TOWN_LAYOUT.pier.x + 1.5, z: TOWN_LAYOUT.pier.zEnd + 8, r: 9.5 },
  ];
  const fishPalette = [0x4be3d5, 0xffc857, 0x73c2fb, 0xff8b6a];
  const fishList = [];
  const tmpColor = new THREE.Color();
  for (let i = 0; i < fishCount; i++) {
    const school = fishSchools[i % fishSchools.length];
    tmpColor.setHex(fishPalette[i % fishPalette.length]);
    fishMesh.setColorAt(i, tmpColor);
    fishList.push({
      school,
      angle: rng() * Math.PI * 2,
      speed: 0.65 + rng() * 0.45,
      rOffset: (rng() - 0.5) * 4.5,
      depth: SEA_LEVEL - (0.55 + rng() * 1.4),
      phase: rng() * Math.PI * 2,
      scale: 0.72 + rng() * 0.55,
      scatter: 0,
      pos: new THREE.Vector3(),
    });
  }
  if (fishMesh.instanceColor) fishMesh.instanceColor.needsUpdate = true;

  // Gliding Manta Rays (5)
  const rays = [];
  const rayMat = new THREE.MeshStandardMaterial({
    color: 0x263f66,
    roughness: 0.42,
    metalness: 0.15,
  });
  const rayBellyMat = new THREE.MeshStandardMaterial({
    color: 0xd9e6f0,
    roughness: 0.55,
  });

  const rayCenters = [
    { x: TOWN_LAYOUT.pier.x - 24, z: TOWN_LAYOUT.pier.zEnd + 16, r: 22 },
    { x: TOWN_LAYOUT.pier.x + 28, z: TOWN_LAYOUT.pier.zEnd + 22, r: 24 },
  ];

  const rayCoreGeo = new THREE.BoxGeometry(0.95, 0.18, 1.5);
  const rayBellyGeo = new THREE.BoxGeometry(0.86, 0.1, 1.35);
  const rayTailGeo = new THREE.CylinderGeometry(0.03, 0.07, 1.9, 5);
  const rayWingGeo = new THREE.ConeGeometry(1.05, 1.7, 3);

  for (let i = 0; i < 5; i++) {
    const rc = rayCenters[i % rayCenters.length];
    const rayGroup = new THREE.Group();

    const core = new THREE.Mesh(rayCoreGeo, rayMat);
    const belly = new THREE.Mesh(rayBellyGeo, rayBellyMat);
    belly.position.y = -0.07;
    const tail = new THREE.Mesh(rayTailGeo, rayMat);
    tail.rotation.x = Math.PI / 2;
    tail.position.z = -1.65;
    rayGroup.add(core, belly, tail);

    const lwPivot = new THREE.Group();
    lwPivot.position.set(-0.42, 0, 0.05);
    const lwMesh = new THREE.Mesh(rayWingGeo, rayMat);
    lwMesh.rotation.z = Math.PI / 2;
    lwMesh.scale.set(0.14, 1.0, 0.95);
    lwMesh.position.x = -0.85;
    lwPivot.add(lwMesh);

    const rwPivot = new THREE.Group();
    rwPivot.position.set(0.42, 0, 0.05);
    const rwMesh = new THREE.Mesh(rayWingGeo, rayMat);
    rwMesh.rotation.z = -Math.PI / 2;
    rwMesh.scale.set(0.14, 1.0, 0.95);
    rwMesh.position.x = 0.85;
    rwPivot.add(rwMesh);

    rayGroup.add(lwPivot, rwPivot);
    const sc = 0.95 + rng() * 0.45;
    rayGroup.scale.setScalar(sc);
    group.add(rayGroup);

    rays.push({
      group: rayGroup,
      leftWing: lwPivot,
      rightWing: rwPivot,
      center: rc,
      angle: rng() * Math.PI * 2,
      radius: rc.r * (0.7 + rng() * 0.55),
      speed: 0.14 + rng() * 0.08,
      depth: SEA_LEVEL - (1.1 + rng() * 1.4),
      phase: rng() * Math.PI * 2,
      pos: new THREE.Vector3(),
    });
  }

  // Leaping Dolphins (4) + pooled splash rings
  const dolphins = [];
  const splashRings = [];
  const dolphinMat = new THREE.MeshStandardMaterial({
    color: 0x4d7394,
    roughness: 0.28,
    metalness: 0.22,
  });
  const splashRingGeo = new THREE.RingGeometry(0.45, 0.88, 18);
  splashRingGeo.rotateX(-Math.PI / 2);

  for (let i = 0; i < 6; i++) {
    const sm = new THREE.MeshBasicMaterial({
      color: 0xeaf8ff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(splashRingGeo, sm);
    ring.visible = false;
    group.add(ring);
    splashRings.push({ mesh: ring, mat: sm, life: 0, maxLife: 1.1 });
  }
  let splashCursor = 0;
  function spawnSplash(x, z) {
    const s = splashRings[splashCursor];
    splashCursor = (splashCursor + 1) % splashRings.length;
    s.mesh.position.set(x, SEA_LEVEL + 0.14, z);
    s.mesh.scale.setScalar(0.6);
    s.mesh.visible = true;
    s.life = s.maxLife;
    s.mat.opacity = 0.78;
  }

  const dolphinTorsoGeo = new THREE.CapsuleGeometry(0.32, 1.35, 5, 8);
  const dolphinSnoutGeo = new THREE.ConeGeometry(0.18, 0.65, 6);
  const dolphinDorsalGeo = new THREE.ConeGeometry(0.16, 0.55, 4);
  const dolphinFlukeGeo = new THREE.BoxGeometry(0.95, 0.08, 0.35);

  for (let i = 0; i < 4; i++) {
    const dGroup = new THREE.Group();
    const torso = new THREE.Mesh(dolphinTorsoGeo, dolphinMat);
    torso.rotation.x = Math.PI / 2;
    const snout = new THREE.Mesh(dolphinSnoutGeo, dolphinMat);
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, -0.04, 1.05);
    const dorsal = new THREE.Mesh(dolphinDorsalGeo, dolphinMat);
    dorsal.position.set(0, 0.42, -0.05);
    dorsal.rotation.x = -0.35;
    const fluke = new THREE.Mesh(dolphinFlukeGeo, dolphinMat);
    fluke.position.set(0, 0, -1.15);
    dGroup.add(torso, snout, dorsal, fluke);
    group.add(dGroup);

    dolphins.push({
      group: dGroup,
      centerX: TOWN_LAYOUT.pier.x + (i < 2 ? -18 : 34),
      centerZ: TOWN_LAYOUT.pier.zEnd + 36,
      radius: 24 + (i % 2) * 8,
      angle: i * 1.45,
      speed: 0.28 + rng() * 0.06,
      leapCycle: 4.8 + i * 1.1,
      leapPhase: i * 1.7,
      wasAbove: false,
      pos: new THREE.Vector3(),
    });
  }

  // -------------------------------------------------------------------------
  // 3. Small Reactive Land Animals: Island Foxes (6), Rabbits (8), Beach Crabs (10)
  // -------------------------------------------------------------------------
  function findSafeLandSpot(minH, maxH, nearX = null, nearZ = null, spread = 140) {
    for (let tries = 0; tries < 220; tries++) {
      let x;
      let z;
      if (nearX !== null && nearZ !== null) {
        const a = rng() * Math.PI * 2;
        const r = 10 + rng() * spread;
        x = nearX + Math.cos(a) * r;
        z = nearZ + Math.sin(a) * r;
      } else {
        const a = rng() * Math.PI * 2;
        const r = 24 + Math.sqrt(rng()) * (ISLAND_RADIUS * 0.84);
        x = Math.cos(a) * r;
        z = Math.sin(a) * r;
      }
      const h = getTerrainHeight(x, z);
      if (h < minH || h > maxH) continue;
      const norm = getTerrainNormal(x, z, 0.9);
      if (norm.y < 0.86) continue;
      const col = resolveTownCollisions(x, z, 2.2);
      if (col.collided) continue;
      return { x, y: h, z };
    }
    const fx = 10;
    const fz = 112;
    return { x: fx, y: Math.max(1, getTerrainHeight(fx, fz)), z: fz };
  }

  // Island Foxes (6)
  const foxes = [];
  const foxFurMat = new THREE.MeshStandardMaterial({ color: 0xd1652c, roughness: 0.82 });
  const foxWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf7efe4, roughness: 0.85 });
  const foxDarkMat = new THREE.MeshStandardMaterial({ color: 0x2c2420, roughness: 0.85 });
  const foxBodyGeo = new THREE.BoxGeometry(0.44, 0.36, 0.88);
  const foxHeadGeo = new THREE.BoxGeometry(0.34, 0.3, 0.38);
  const foxSnoutGeo = new THREE.ConeGeometry(0.12, 0.28, 5);
  const foxTailGeo = new THREE.CapsuleGeometry(0.11, 0.45, 4, 6);
  const foxTailTipGeo = new THREE.SphereGeometry(0.11, 6, 6);
  const foxEarGeo = new THREE.ConeGeometry(0.08, 0.18, 4);
  const foxLegGeo = new THREE.BoxGeometry(0.1, 0.32, 0.1);

  for (let i = 0; i < 6; i++) {
    const spot = findSafeLandSpot(3.4, 21.0, i < 3 ? 6 : null, i < 3 ? 98 : null, 58);
    const fGroup = new THREE.Group();
    fGroup.position.set(spot.x, spot.y, spot.z);

    const body = new THREE.Mesh(foxBodyGeo, foxFurMat);
    body.position.y = 0.44;
    body.castShadow = true;
    const head = new THREE.Mesh(foxHeadGeo, foxFurMat);
    head.position.set(0, 0.62, 0.5);
    const snout = new THREE.Mesh(foxSnoutGeo, foxWhiteMat);
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, 0.56, 0.78);
    const tail = new THREE.Mesh(foxTailGeo, foxFurMat);
    tail.rotation.x = -0.95;
    tail.position.set(0, 0.52, -0.62);
    const tailTip = new THREE.Mesh(foxTailTipGeo, foxWhiteMat);
    tailTip.position.set(0, 0.66, -0.84);

    for (const ex of [-0.11, 0.11]) {
      const ear = new THREE.Mesh(foxEarGeo, foxDarkMat);
      ear.position.set(ex, 0.84, 0.46);
      fGroup.add(ear);
    }
    for (const lx of [-0.14, 0.14]) {
      for (const lz of [-0.28, 0.28]) {
        const leg = new THREE.Mesh(foxLegGeo, foxDarkMat);
        leg.position.set(lx, 0.16, lz);
        fGroup.add(leg);
      }
    }
    fGroup.add(body, head, snout, tail, tailTip);
    group.add(fGroup);

    foxes.push({
      group: fGroup,
      tail,
      homeX: spot.x,
      homeZ: spot.z,
      x: spot.x,
      y: spot.y,
      z: spot.z,
      yaw: rng() * Math.PI * 2,
      targetYaw: rng() * Math.PI * 2,
      stateTimer: 1.5 + rng() * 3.0,
      moving: true,
      fleeTimer: 0,
      phase: rng() * Math.PI * 2,
    });
  }

  // Meadow Rabbits (8)
  const rabbits = [];
  const rabbitColors = [0xe8dfd1, 0xb89674, 0xd8c3a8, 0x8e735b];
  const rabbitMats = rabbitColors.map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.86 })
  );
  const rabbitBodyGeo = new THREE.SphereGeometry(0.24, 8, 7);
  const rabbitHeadGeo = new THREE.SphereGeometry(0.16, 8, 7);
  const rabbitTailGeo = new THREE.SphereGeometry(0.09, 6, 6);
  const rabbitEarGeo = new THREE.CapsuleGeometry(0.035, 0.22, 3, 5);
  for (let i = 0; i < 8; i++) {
    const spot = findSafeLandSpot(2.8, 16.0, 22, 108, 48);
    const rGroup = new THREE.Group();
    rGroup.position.set(spot.x, spot.y, spot.z);

    const rMat = rabbitMats[i % rabbitMats.length];
    const body = new THREE.Mesh(rabbitBodyGeo, rMat);
    body.scale.set(0.95, 0.88, 1.25);
    body.position.y = 0.22;
    body.castShadow = true;
    const head = new THREE.Mesh(rabbitHeadGeo, rMat);
    head.position.set(0, 0.36, 0.24);
    const cottonTail = new THREE.Mesh(rabbitTailGeo, foxWhiteMat);
    cottonTail.position.set(0, 0.22, -0.28);
    rGroup.add(body, head, cottonTail);

    for (const ex of [-0.06, 0.06]) {
      const ear = new THREE.Mesh(rabbitEarGeo, rMat);
      ear.position.set(ex, 0.56, 0.2);
      ear.rotation.x = -0.18;
      rGroup.add(ear);
    }
    group.add(rGroup);

    rabbits.push({
      group: rGroup,
      homeX: spot.x,
      homeZ: spot.z,
      x: spot.x,
      y: spot.y,
      z: spot.z,
      yaw: rng() * Math.PI * 2,
      targetYaw: rng() * Math.PI * 2,
      hopTimer: rng() * 2.5,
      fleeTimer: 0,
      phase: rng() * Math.PI * 2,
    });
  }

  // Beach Crabs (10) along sandy cove shorelines
  const crabs = [];
  const crabMat = new THREE.MeshStandardMaterial({
    color: 0xd94b34,
    roughness: 0.58,
    metalness: 0.1,
  });
  const crabShellGeo = new THREE.SphereGeometry(0.22, 8, 6);
  const crabClawGeo = new THREE.SphereGeometry(0.085, 6, 5);
  for (let i = 0; i < 10; i++) {
    const spot = findSafeLandSpot(0.25, 2.0, TOWN_LAYOUT.pier.x, TOWN_LAYOUT.pier.zStart + 2, 70);
    const cGroup = new THREE.Group();
    cGroup.position.set(spot.x, spot.y, spot.z);

    const shell = new THREE.Mesh(crabShellGeo, crabMat);
    shell.scale.set(1.25, 0.55, 0.95);
    shell.position.y = 0.14;
    cGroup.add(shell);

    for (const side of [-1, 1]) {
      const claw = new THREE.Mesh(crabClawGeo, crabMat);
      claw.position.set(side * 0.24, 0.18, 0.18);
      cGroup.add(claw);
    }
    group.add(cGroup);

    crabs.push({
      group: cGroup,
      homeX: spot.x,
      homeZ: spot.z,
      x: spot.x,
      y: spot.y,
      z: spot.z,
      yaw: rng() * Math.PI * 2,
      sideDir: i % 2 === 0 ? 1 : -1,
      timer: 1 + rng() * 2.5,
      fleeTimer: 0,
      phase: rng() * Math.PI * 2,
    });
  }

  scene.add(group);

  // Reusable temporaries for zero-allocation update loop
  const dummy = new THREE.Object3D();
  let lastNearbySpecies = null;
  const cachedSpottedSpecies = [];
  let lastSpottedSize = -1;
  syncBirdInstances();

  function markSpotted(speciesName, dist, threshold) {
    if (dist < threshold) {
      spottedSet.add(speciesName);
      if (dist < threshold * 0.85) {
        lastNearbySpecies = speciesName;
      }
    }
  }

  function update(dt, elapsedTime, playerPos, weatherState = null) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    const t = elapsedTime || 0;
    const isStormy = weatherState && weatherState.rainIntensity > 0.75;
    lastNearbySpecies = null;

    // 1. Update Flocking Seabirds
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      b.prevPos.copy(b.pos);

      b.angle += b.angSpeed * (isStormy ? 1.25 : 1.0) * safeDt;
      const targetAlt = b.flock.y + b.altOffset - (isStormy ? 7.0 : 0.0);
      let tx = b.flock.x + Math.cos(b.angle) * b.orbitR;
      let tz = b.flock.z + Math.sin(b.angle) * b.orbitR;
      let ty = targetAlt + Math.sin(t * 0.9 + b.flapPhase) * 2.2;

      // Reactive scatter if player glides close
      if (playerPos) {
        const dx = b.pos.x - playerPos.x;
        const dy = b.pos.y - playerPos.y;
        const dz = b.pos.z - playerPos.z;
        const dist = Math.hypot(dx, dy, dz);
        markSpotted('Seabirds', dist, 28);
        if (dist < 15 && dist > 0.01) {
          b.avoidTimer = 1.6;
          b.avoidDirX = dx / dist;
          b.avoidDirZ = dz / dist;
        }
      }

      if (b.avoidTimer > 0) {
        b.avoidTimer = Math.max(0, b.avoidTimer - safeDt);
        tx += b.avoidDirX * 14 * b.avoidTimer;
        tz += b.avoidDirZ * 14 * b.avoidTimer;
        ty += 4.0 * b.avoidTimer;
      }

      const groundMin = Math.max(SEA_LEVEL + 5.5, getTerrainHeight(tx, tz) + 5.0);
      ty = Math.max(ty, groundMin);

      b.pos.x = lerp(b.pos.x, tx, 1 - Math.exp(-3.2 * safeDt));
      b.pos.y = lerp(b.pos.y, ty, 1 - Math.exp(-2.8 * safeDt));
      b.pos.z = lerp(b.pos.z, tz, 1 - Math.exp(-3.2 * safeDt));

      const vx = b.pos.x - b.prevPos.x;
      const vz = b.pos.z - b.prevPos.z;
      if (Math.hypot(vx, vz) > 0.001) {
        b.yaw = Math.atan2(vx, vz);
        b.bank = (b.angSpeed > 0 ? -0.22 : 0.22) + (b.avoidTimer > 0 ? 0.32 : 0);
      }

      // Alternate active flapping with serene gliding
      const flapEnv = b.avoidTimer > 0 ? 1.0 : Math.sin(t * 0.7 + b.flapPhase) > -0.25 ? 1.0 : 0.18;
      b.flap = Math.sin(t * b.flapSpeed + b.flapPhase) * 0.62 * flapEnv;
    }
    syncBirdInstances();

    // 2. Update Schooling Fish
    for (let i = 0; i < fishList.length; i++) {
      const f = fishList[i];
      f.angle += f.speed * (1 + f.scatter * 2.2) * safeDt;
      const rad = Math.max(2.0, f.school.r + f.rOffset + f.scatter * 4.5);
      const fx = f.school.x + Math.cos(f.angle) * rad;
      const fz = f.school.z + Math.sin(f.angle) * rad * 0.72;
      const fy = f.depth + Math.sin(t * 2.4 + f.phase) * 0.18;

      if (playerPos) {
        const dist = Math.hypot(fx - playerPos.x, fy - playerPos.y, fz - playerPos.z);
        markSpotted('Schooling Fish', dist, 18);
        if (dist < 8.5) {
          f.scatter = Math.min(1.0, f.scatter + safeDt * 3.5);
        } else {
          f.scatter = Math.max(0, f.scatter - safeDt * 0.8);
        }
      }

      const tx = -Math.sin(f.angle) * rad;
      const tz = Math.cos(f.angle) * rad * 0.72;
      const yaw = Math.atan2(tx, tz) + Math.sin(t * 9.5 + f.phase) * 0.14;

      dummy.position.set(fx, fy, fz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();
      fishMesh.setMatrixAt(i, dummy.matrix);
    }
    fishMesh.instanceMatrix.needsUpdate = true;

    // 3. Update Gliding Manta Rays
    for (let i = 0; i < rays.length; i++) {
      const r = rays[i];
      r.angle += r.speed * safeDt;
      const rx = r.center.x + Math.cos(r.angle) * r.radius;
      const rz = r.center.z + Math.sin(r.angle) * r.radius;
      const ry = r.depth + Math.sin(t * 1.1 + r.phase) * 0.35;
      r.pos.set(rx, ry, rz);
      r.group.position.copy(r.pos);
      r.group.rotation.y = Math.atan2(-Math.sin(r.angle), Math.cos(r.angle));

      const wingWave = Math.sin(t * 2.3 + r.phase) * 0.28;
      r.leftWing.rotation.z = wingWave;
      r.rightWing.rotation.z = -wingWave;

      if (playerPos) {
        markSpotted('Manta Rays', r.pos.distanceTo(playerPos), 28);
      }
    }

    // 4. Update Leaping Dolphins & Splash Rings
    for (let i = 0; i < dolphins.length; i++) {
      const d = dolphins[i];
      d.angle += d.speed * safeDt;
      const dx = d.centerX + Math.cos(d.angle) * d.radius;
      const dz = d.centerZ + Math.sin(d.angle) * d.radius;

      // Parabolic breach leap every few seconds
      const cyclePos = ((t + d.leapPhase) % d.leapCycle) / d.leapCycle;
      let dy = SEA_LEVEL - 0.95;
      let pitch = 0;
      if (cyclePos < 0.28) {
        const u = cyclePos / 0.28; // 0..1 across leap arc
        const arc = Math.sin(u * Math.PI);
        dy = SEA_LEVEL - 0.6 + arc * 4.2;
        pitch = -Math.cos(u * Math.PI) * 0.72;
      }

      const isAbove = dy > SEA_LEVEL + 0.05;
      if (isAbove !== d.wasAbove) {
        spawnSplash(dx, dz);
        d.wasAbove = isAbove;
      }

      d.pos.set(dx, dy, dz);
      d.group.position.copy(d.pos);
      d.group.rotation.y = Math.atan2(-Math.sin(d.angle), Math.cos(d.angle));
      d.group.rotation.x = pitch;

      if (playerPos) {
        markSpotted('Dolphins', d.pos.distanceTo(playerPos), 34);
      }
    }

    for (let i = 0; i < splashRings.length; i++) {
      const s = splashRings[i];
      if (s.life > 0) {
        s.life = Math.max(0, s.life - safeDt);
        const p = 1 - s.life / s.maxLife;
        s.mesh.scale.setScalar(0.6 + p * 3.8);
        s.mat.opacity = (1 - p) * 0.7;
        if (s.life <= 0) s.mesh.visible = false;
      }
    }

    // 5. Update Reactive Island Foxes
    for (let i = 0; i < foxes.length; i++) {
      const f = foxes[i];
      if (playerPos) {
        const dx = f.x - playerPos.x;
        const dz = f.z - playerPos.z;
        const dist = Math.hypot(dx, dz);
        markSpotted('Island Foxes', dist, 18);
        if (dist < 11.5 && dist > 0.01) {
          f.fleeTimer = 2.4;
          f.targetYaw = Math.atan2(dx, dz);
          f.moving = true;
        }
      }

      if (f.fleeTimer > 0) {
        f.fleeTimer = Math.max(0, f.fleeTimer - safeDt);
      } else {
        f.stateTimer -= safeDt;
        if (f.stateTimer <= 0) {
          f.moving = !f.moving;
          f.stateTimer = f.moving ? 2.2 + rng() * 3.2 : 1.4 + rng() * 2.2;
          const homeDist = Math.hypot(f.x - f.homeX, f.z - f.homeZ);
          f.targetYaw =
            homeDist > 26
              ? Math.atan2(f.homeX - f.x, f.homeZ - f.z)
              : f.yaw + (rng() - 0.5) * 2.2;
        }
      }

      f.yaw = dampAngle(f.yaw, f.targetYaw, f.fleeTimer > 0 ? 9.0 : 4.2, safeDt);
      const speed = f.fleeTimer > 0 ? 8.8 : f.moving ? 2.6 : 0;
      if (speed > 0) {
        const nx = f.x + Math.sin(f.yaw) * speed * safeDt;
        const nz = f.z + Math.cos(f.yaw) * speed * safeDt;
        const nh = getTerrainHeight(nx, nz);
        const col = resolveTownCollisions(nx, nz, 1.0);
        if (nh > 1.8 && nh < 26 && !col.collided) {
          f.x = nx;
          f.z = nz;
          f.y = nh;
        } else {
          f.targetYaw += Math.PI * 0.75;
        }
      }

      const trotBob = speed > 0 ? Math.abs(Math.sin(t * (f.fleeTimer > 0 ? 15 : 8) + f.phase)) * 0.12 : 0;
      f.group.position.set(f.x, f.y + trotBob, f.z);
      f.group.rotation.y = f.yaw;
      f.tail.rotation.z = Math.sin(t * 7.5 + f.phase) * 0.16;
    }

    // 6. Update Reactive Meadow Rabbits
    for (let i = 0; i < rabbits.length; i++) {
      const r = rabbits[i];
      if (playerPos) {
        const dx = r.x - playerPos.x;
        const dz = r.z - playerPos.z;
        const dist = Math.hypot(dx, dz);
        markSpotted('Meadow Rabbits', dist, 16);
        if (dist < 10.0 && dist > 0.01) {
          r.fleeTimer = 2.0;
          r.targetYaw = Math.atan2(dx, dz);
        }
      }

      if (r.fleeTimer > 0) {
        r.fleeTimer = Math.max(0, r.fleeTimer - safeDt);
      } else {
        r.hopTimer -= safeDt;
        if (r.hopTimer <= 0) {
          r.hopTimer = 1.6 + rng() * 2.4;
          const hd = Math.hypot(r.x - r.homeX, r.z - r.homeZ);
          r.targetYaw =
            hd > 20 ? Math.atan2(r.homeX - r.x, r.homeZ - r.z) : r.yaw + (rng() - 0.5) * 2.6;
        }
      }

      r.yaw = dampAngle(r.yaw, r.targetYaw, 8.5, safeDt);
      const activeHop = r.fleeTimer > 0 || r.hopTimer > 0.9;
      const hopRate = r.fleeTimer > 0 ? 11.5 : 6.2;
      const hopWave = activeHop ? Math.abs(Math.sin(t * hopRate + r.phase)) : 0;
      const speed = r.fleeTimer > 0 ? 7.2 : activeHop ? 2.2 : 0;

      if (speed > 0) {
        const nx = r.x + Math.sin(r.yaw) * speed * safeDt;
        const nz = r.z + Math.cos(r.yaw) * speed * safeDt;
        const nh = getTerrainHeight(nx, nz);
        const col = resolveTownCollisions(nx, nz, 0.8);
        if (nh > 1.5 && nh < 22 && !col.collided) {
          r.x = nx;
          r.z = nz;
          r.y = nh;
        } else {
          r.targetYaw += Math.PI * 0.8;
        }
      }

      r.group.position.set(r.x, r.y + hopWave * (r.fleeTimer > 0 ? 0.52 : 0.28), r.z);
      r.group.rotation.y = r.yaw;
    }

    // 7. Update Reactive Beach Crabs (sideways scuttling!)
    for (let i = 0; i < crabs.length; i++) {
      const c = crabs[i];
      if (playerPos) {
        const dx = c.x - playerPos.x;
        const dz = c.z - playerPos.z;
        const dist = Math.hypot(dx, dz);
        markSpotted('Beach Crabs', dist, 14);
        if (dist < 8.2 && dist > 0.01) {
          c.fleeTimer = 1.8;
          // Face perpendicular to flee direction so crab scuttles sideways!
          c.yaw = Math.atan2(dx, dz) - Math.PI * 0.5 * c.sideDir;
        }
      }

      if (c.fleeTimer > 0) {
        c.fleeTimer = Math.max(0, c.fleeTimer - safeDt);
      } else {
        c.timer -= safeDt;
        if (c.timer <= 0) {
          c.timer = 1.4 + rng() * 2.2;
          c.sideDir *= -1;
          c.yaw += (rng() - 0.5) * 1.4;
        }
      }

      const speed = c.fleeTimer > 0 ? 4.8 : 1.3;
      const moveAngle = c.yaw + Math.PI * 0.5 * c.sideDir;
      const nx = c.x + Math.sin(moveAngle) * speed * safeDt;
      const nz = c.z + Math.cos(moveAngle) * speed * safeDt;
      const nh = getTerrainHeight(nx, nz);
      if (nh >= 0.15 && nh <= 2.35) {
        c.x = nx;
        c.z = nz;
        c.y = nh;
      } else {
        c.sideDir *= -1;
        c.yaw = Math.atan2(c.homeX - c.x, c.homeZ - c.z);
      }

      c.group.position.set(c.x, c.y, c.z);
      c.group.rotation.y = c.yaw;
      c.group.rotation.z = Math.sin(t * 16 + c.phase) * 0.09;
    }
  }

  const cachedCounts = {
    birds: birds.length,
    fish: fishList.length,
    rays: rays.length,
    dolphins: dolphins.length,
    foxes: foxes.length,
    rabbits: rabbits.length,
    crabs: crabs.length,
  };

  function getSummary(playerPos = null) {
    if (playerPos && spottedSet.size === 0) {
      // Allow immediate spotting check even before first update tick
      for (let i = 0; i < birds.length; i++) {
        markSpotted('Seabirds', birds[i].pos.distanceTo(playerPos), 28);
      }
    }
    if (spottedSet.size !== lastSpottedSize) {
      cachedSpottedSpecies.length = 0;
      spottedSet.forEach((name) => cachedSpottedSpecies.push(name));
      lastSpottedSize = spottedSet.size;
    }
    return {
      counts: cachedCounts,
      spottedSpecies: cachedSpottedSpecies,
      totalSpotted: spottedSet.size,
      nearbySpecies: lastNearbySpecies,
    };
  }

  function dispose() {
    const disposedGeos = new Set();
    const disposedMats = new Set();
    group.traverse((obj) => {
      if (obj.geometry && !disposedGeos.has(obj.geometry)) {
        disposedGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (let i = 0; i < mats.length; i++) {
          if (mats[i] && !disposedMats.has(mats[i])) {
            disposedMats.add(mats[i]);
            mats[i].dispose();
          }
        }
      }
    });
    scene.remove(group);
  }

  return {
    group,
    getSummary,
    update,
    dispose,
  };
}
