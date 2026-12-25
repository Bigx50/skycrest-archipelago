import * as THREE from 'three';
import {
  TOWN_LAYOUT,
  NPC_DEFINITIONS,
  SEA_LEVEL,
  getTerrainHeight,
} from './terrain_math.js';
import { createInstancedBillboards } from './vfx.js';
import { clamp, lerp, dampAngle } from './motion.js';


function createSeededRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Procedural Painterly Architectural Textures
// ---------------------------------------------------------------------------

function makeTexture(size, drawFn, repeatX = 1, repeatY = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createStuccoTexture() {
  return makeTexture(
    192,
    (ctx, s) => {
      const rng = createSeededRng(10203);
      ctx.fillStyle = '#ede3cf';
      ctx.fillRect(0, 0, s, s);
      // Warm hand-troweled plaster variation
      for (let i = 0; i < 160; i++) {
        const x = rng() * s;
        const y = rng() * s;
        const r = 8 + rng() * 22;
        ctx.fillStyle =
          rng() > 0.5 ? 'rgba(255, 250, 238, 0.22)' : 'rgba(182, 162, 134, 0.16)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Subtle timber half-timber border lines
      ctx.strokeStyle = 'rgba(110, 78, 52, 0.22)';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, s - 4, s - 4);
    },
    1,
    1
  );
}

function createShingleTexture() {
  return makeTexture(
    192,
    (ctx, s) => {
      const rng = createSeededRng(40506);
      ctx.fillStyle = '#a85a43';
      ctx.fillRect(0, 0, s, s);
      const rows = 8;
      const cols = 6;
      const rh = s / rows;
      const cw = s / cols;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x = c * cw + offset;
          const y = r * rh;
          const shade = 0.86 + rng() * 0.26;
          ctx.fillStyle = `rgba(${Math.floor(180 * shade)}, ${Math.floor(110 * shade)}, ${Math.floor(92 * shade)}, 0.52)`;
          ctx.fillRect(x + 1, y + 1, cw - 2, rh - 2);
          ctx.strokeStyle = 'rgba(56, 30, 22, 0.42)';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x + 1, y + 1, cw - 2, rh - 2);
        }
      }
    },
    2,
    2
  );
}

function createPlankTexture() {
  return makeTexture(
    192,
    (ctx, s) => {
      const rng = createSeededRng(70809);
      ctx.fillStyle = '#8b6849';
      ctx.fillRect(0, 0, s, s);
      const planks = 8;
      const ph = s / planks;
      for (let i = 0; i < planks; i++) {
        const y = i * ph;
        const tone = 115 + Math.floor(rng() * 36);
        ctx.fillStyle = `rgb(${tone}, ${Math.floor(tone * 0.76)}, ${Math.floor(tone * 0.55)})`;
        ctx.fillRect(0, y + 1, s, ph - 2);
        // Wood grain streaks
        ctx.strokeStyle = 'rgba(64, 42, 26, 0.24)';
        ctx.lineWidth = 1;
        for (let g = 0; g < 4; g++) {
          const gy = y + 3 + rng() * (ph - 6);
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(s, gy + (rng() - 0.5) * 3);
          ctx.stroke();
        }
        // Dark seam between planks
        ctx.fillStyle = 'rgba(42, 28, 18, 0.55)';
        ctx.fillRect(0, y, s, 1.5);
      }
    },
    2,
    6
  );
}

function createLighthouseStripeTexture() {
  return makeTexture(
    256,
    (ctx, s) => {
      const rng = createSeededRng(91204);
      const bands = 6;
      const bh = s / bands;
      for (let b = 0; b < bands; b++) {
        ctx.fillStyle = b % 2 === 0 ? '#f0e9db' : '#b84239';
        ctx.fillRect(0, b * bh, s, bh);
      }
      // Painterly stone masonry lines & weathering
      for (let i = 0; i < 240; i++) {
        const x = rng() * s;
        const y = rng() * s;
        ctx.fillStyle =
          rng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(40,32,28,0.09)';
        ctx.fillRect(x, y, 12 + rng() * 18, 4 + rng() * 6);
      }
    },
    1,
    1
  );
}

function createGlowSpriteTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(48, 48, 2, 48, 48, 46);
  g.addColorStop(0, 'rgba(255, 240, 195, 1.0)');
  g.addColorStop(0.32, 'rgba(255, 196, 112, 0.55)');
  g.addColorStop(0.7, 'rgba(255, 154, 72, 0.14)');
  g.addColorStop(1, 'rgba(255, 140, 60, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 96, 96);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Errand Metadata
// ---------------------------------------------------------------------------

const ERRAND_CATALOG = {
  'errand-lighthouse': {
    id: 'errand-lighthouse',
    npcId: 'harbor-master',
    npcName: 'Harbor Master Tomas',
    title: 'Lighthouse Beacon Check',
    description:
      'Visit the Cresthaven Lighthouse headland (east of town) or collect any Sky Island crystal, then report back to Tomas on the pier.',
    rewardText: 'Harbor lantern salute! The eastern channel is clear for every glider and skiff.',
  },
  'errand-sky-trial': {
    id: 'errand-sky-trial',
    npcId: 'glider-mechanic',
    npcName: 'Bram',
    title: 'High-Altitude Sky Trial',
    description:
      'Soar past 48 m altitude OR touch down on any of the 4 Floating Sky Islands, then report back to Bram.',
    rewardText: 'Clean flying! Those wing spars handled the upper thermals like a dream.',
  },
  'errand-fauna': {
    id: 'errand-fauna',
    npcId: 'naturalist',
    npcName: 'Pip',
    title: 'Archipelago Fauna Survey',
    description:
      'Observe at least 3 different wildlife species (seabirds, fish, rays, dolphins, foxes, rabbits, or crabs), then tell Pip.',
    rewardText: 'Marvelous field notes! The archipelago ecosystem is thriving from tidepool to summit.',
  },
};

// ---------------------------------------------------------------------------
// Public Factory: Cresthaven Harbor + 6 Interactive Animated NPCs
// ---------------------------------------------------------------------------

export function createTownAndNPCs(scene) {
  const group = new THREE.Group();
  group.name = 'CresthavenHarbor';

  const textures = {
    stucco: createStuccoTexture(),
    shingle: createShingleTexture(),
    planks: createPlankTexture(),
    lighthouse: createLighthouseStripeTexture(),
    glow: createGlowSpriteTexture(),
  };

  // Shared materials
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x827a70,
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  });
  const timberMat = new THREE.MeshStandardMaterial({
    color: 0x5c3e29,
    roughness: 0.88,
    metalness: 0.04,
  });
  const plankMat = new THREE.MeshStandardMaterial({
    color: 0xb68d68,
    map: textures.planks,
    roughness: 0.86,
    metalness: 0.02,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x3b4d63,
    emissive: new THREE.Color(0xffb454),
    emissiveIntensity: 0.08,
    roughness: 0.3,
    metalness: 0.15,
  });
  const lanternGlassMat = new THREE.MeshStandardMaterial({
    color: 0xfff0cc,
    emissive: new THREE.Color(0xffbd63),
    emissiveIntensity: 0.35,
    roughness: 0.2,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x2d343d,
    roughness: 0.62,
    metalness: 0.55,
  });

  const smokePuffs = [];
  const lanternGlowSlots = [];
  const harborBoats = [];

  // -------------------------------------------------------------------------
  // 1. Coastal Cottages, Tavern, Boathouse & Workshop
  // -------------------------------------------------------------------------
  const smokeGeo = new THREE.IcosahedronGeometry(0.42, 1);
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xeaf0f6,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  let smokeMesh = null;
  const smokeDummy = new THREE.Object3D();
  const smokeHidden = new THREE.Matrix4().makeScale(0, 0, 0);

  TOWN_LAYOUT.buildings.forEach((b, idx) => {
    const bGroup = new THREE.Group();
    const baseY = typeof b.y === 'number' ? b.y : getTerrainHeight(b.x, b.z);
    bGroup.position.set(b.x, baseY, b.z);
    bGroup.rotation.y = b.rotationY || 0;
    bGroup.name = `Building_${b.id}`;

    const w = b.width;
    const d = b.depth;
    const h = b.height;

    // Deep stone plinth so building never floats on coastal slopes (covers up to ~2.8u drop)
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.5, 3.4, d + 0.5),
      stoneMat
    );
    plinth.position.y = -1.35;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    bGroup.add(plinth);

    // Plaster/stucco main walls
    const wallMat = new THREE.MeshStandardMaterial({
      color: b.wallColor || 0xf0e6d2,
      map: textures.stucco,
      roughness: 0.86,
      metalness: 0.02,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    body.position.y = h * 0.5 + 0.2;
    body.castShadow = true;
    body.receiveShadow = true;
    bGroup.add(body);

    // Corner timber framing posts
    const postGeo = new THREE.BoxGeometry(0.28, h + 0.15, 0.28);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, timberMat);
        post.position.set(sx * (w * 0.5 - 0.06), h * 0.5 + 0.2, sz * (d * 0.5 - 0.06));
        bGroup.add(post);
      }
    }

    // Pitched shingle roof (extruded prism-style via 4-sided cone/cylinder or dual pitched slabs)
    const roofMat = new THREE.MeshStandardMaterial({
      color: b.roofColor || 0xb5533e,
      map: textures.shingle,
      roughness: 0.82,
      metalness: 0.04,
    });
    const roofHeight = Math.max(2.3, Math.min(w, d) * 0.44);
    const overhang = 0.72;
    const slopeLen = Math.hypot(d * 0.5 + overhang, roofHeight);
    const slopeAngle = Math.atan2(roofHeight, d * 0.5 + overhang);
    const slabGeo = new THREE.BoxGeometry(w + overhang * 2, 0.28, slopeLen + 0.2);

    const roofFront = new THREE.Mesh(slabGeo, roofMat);
    roofFront.position.set(0, h + 0.2 + roofHeight * 0.5, (d * 0.5 + overhang) * 0.5);
    roofFront.rotation.x = slopeAngle;
    roofFront.castShadow = true;
    roofFront.receiveShadow = true;

    const roofBack = new THREE.Mesh(slabGeo, roofMat);
    roofBack.position.set(0, h + 0.2 + roofHeight * 0.5, -(d * 0.5 + overhang) * 0.5);
    roofBack.rotation.x = -slopeAngle;
    roofBack.castShadow = true;
    roofBack.receiveShadow = true;
    bGroup.add(roofFront, roofBack);

    // Gable triangles (left & right endcaps)
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-d * 0.5, 0);
    gableShape.lineTo(d * 0.5, 0);
    gableShape.lineTo(0, roofHeight);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, {
      depth: w - 0.04,
      bevelEnabled: false,
    });
    gableGeo.rotateY(Math.PI / 2);
    gableGeo.translate(-(w - 0.04) * 0.5, h + 0.2, 0);
    const gableMesh = new THREE.Mesh(gableGeo, wallMat);
    gableMesh.castShadow = true;
    bGroup.add(gableMesh);

    // Ridge beam
    const ridge = new THREE.Mesh(
      new THREE.BoxGeometry(w + overhang * 2.1, 0.26, 0.3),
      timberMat
    );
    ridge.position.set(0, h + 0.25 + roofHeight, 0);
    bGroup.add(ridge);

    // Wooden arched-style doorway + small porch awning
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.35, 2.35, 0.24), timberMat);
    door.position.set(0, 1.38, d * 0.5 + 0.04);
    bGroup.add(door);

    // Warm night-lit windows on front, back, and sides
    const winGeo = new THREE.BoxGeometry(1.15, 1.1, 0.16);
    const winOffsets = [
      [-w * 0.28, h * 0.55 + 0.2, d * 0.5 + 0.05, 0],
      [w * 0.28, h * 0.55 + 0.2, d * 0.5 + 0.05, 0],
      [-w * 0.24, h * 0.55 + 0.2, -d * 0.5 - 0.05, 0],
      [w * 0.24, h * 0.55 + 0.2, -d * 0.5 - 0.05, 0],
      [w * 0.5 + 0.05, h * 0.55 + 0.2, 0, Math.PI / 2],
      [-w * 0.5 - 0.05, h * 0.55 + 0.2, 0, Math.PI / 2],
    ];
    for (let wi = 0; wi < winOffsets.length; wi++) {
      const [wx, wy, wz, wry] = winOffsets[wi];
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.34, 1.28, 0.12), timberMat);
      frame.position.set(wx, wy, wz);
      frame.rotation.y = wry;
      bGroup.add(frame);

      const pane = new THREE.Mesh(winGeo, windowMat);
      pane.position.set(wx, wy, wz);
      pane.rotation.y = wry;
      bGroup.add(pane);
    }

    // Cozy stone chimney + rising smoke puffs (on cottages & tavern)
    if (b.kind === 'cottage' || b.kind === 'tavern' || b.kind === 'workshop') {
      const chimX = w * 0.28;
      const chimZ = -d * 0.16;
      const chimTop = h + roofHeight + 1.1;
      const chimney = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, roofHeight + 1.4, 0.95),
        stoneMat
      );
      chimney.position.set(chimX, h + roofHeight * 0.45, chimZ);
      chimney.castShadow = true;
      bGroup.add(chimney);

      // Compute world chimney top for soft rising smoke puffs
      const cosR = Math.cos(b.rotationY || 0);
      const sinR = Math.sin(b.rotationY || 0);
      const worldChimX = b.x + chimX * cosR + chimZ * sinR;
      const worldChimZ = b.z - chimX * sinR + chimZ * cosR;
      const worldChimY = baseY + chimTop;

      for (let p = 0; p < 3; p++) {
        smokePuffs.push({
          originX: worldChimX,
          originY: worldChimY,
          originZ: worldChimZ,
          phase: p / 3 + idx * 0.27,
        });
      }
    }

    group.add(bGroup);
  });

  smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, Math.max(1, smokePuffs.length));
  smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  smokeMesh.frustumCulled = false;
  smokeMesh.name = 'ChimneySmoke';
  for (let i = 0; i < smokeMesh.count; i++) {
    smokeMesh.setMatrixAt(i, smokeHidden);
  }
  smokeMesh.instanceMatrix.needsUpdate = true;
  group.add(smokeMesh);

  // -------------------------------------------------------------------------
  // 2. Walkable Wooden Harbor Pier + Moored Bobbing Sailboats
  // -------------------------------------------------------------------------
  const pier = TOWN_LAYOUT.pier;
  const pierLen = pier.zEnd - pier.zStart;
  const pierWidth = pier.halfWidth * 2;
  const pierCenterZ = (pier.zStart + pier.zEnd) * 0.5;

  const pierGroup = new THREE.Group();
  pierGroup.name = 'CresthavenPier';

  // Main walkable plank deck aligned strictly with pier.deckY
  const deckGeo = new THREE.BoxGeometry(pierWidth, 0.36, pierLen);
  const deckMesh = new THREE.Mesh(deckGeo, plankMat);
  deckMesh.position.set(pier.x, pier.deckY - 0.18, pierCenterZ);
  deckMesh.receiveShadow = true;
  deckMesh.castShadow = true;
  pierGroup.add(deckMesh);

  // Subtle shore entry ramp blending terrain into pier deck
  const rampMesh = new THREE.Mesh(
    new THREE.BoxGeometry(pierWidth * 0.94, 0.34, 4.4),
    plankMat
  );
  rampMesh.position.set(pier.x, pier.deckY - 0.32, pier.zStart - 1.6);
  rampMesh.rotation.x = -0.1;
  rampMesh.receiveShadow = true;
  pierGroup.add(rampMesh);

  // Timber support pilings & mooring bollards along both sides
  const pilingGeo = new THREE.CylinderGeometry(0.3, 0.34, 11.0, 8);
  const bollardGeo = new THREE.CylinderGeometry(0.22, 0.28, 0.95, 8);
  const postSteps = 7;
  for (let i = 0; i <= postSteps; i++) {
    const z = lerp(pier.zStart + 1.5, pier.zEnd - 1.2, i / postSteps);
    for (const side of [-1, 1]) {
      const px = pier.x + side * (pier.halfWidth - 0.45);
      const piling = new THREE.Mesh(pilingGeo, timberMat);
      piling.position.set(px, pier.deckY - 5.4, z);
      pierGroup.add(piling);

      if (i % 2 === 0 || i === postSteps) {
        const bollard = new THREE.Mesh(bollardGeo, timberMat);
        bollard.position.set(px, pier.deckY + 0.45, z);
        pierGroup.add(bollard);
      }
    }
  }

  // Harbor cargo crates & barrels near pier entrance
  const crateMat = new THREE.MeshStandardMaterial({
    color: 0x9b7148,
    roughness: 0.9,
  });
  const cratePositions = [
    [pier.x - 2.9, pier.deckY + 0.5, pier.zStart + 6.5, 1.0],
    [pier.x - 2.8, pier.deckY + 1.35, pier.zStart + 6.7, 0.72],
    [pier.x + 2.8, pier.deckY + 0.5, pier.zStart + 14.0, 0.95],
  ];
  cratePositions.forEach(([cx, cy, cz, cs]) => {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(cs, cs, cs), crateMat);
    crate.position.set(cx, cy, cz);
    crate.rotation.y = cx * 0.4;
    crate.receiveShadow = true;
    pierGroup.add(crate);
  });

  // 3 Moored Wooden Sailboats / Skiffs bobbing beside the pier
  const sailMat = new THREE.MeshStandardMaterial({
    color: 0xf7efe0,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  const hullColors = [0x6c462e, 0x385e73, 0x8d4537];
  const boatConfigs = [
    { x: pier.x - 7.8, z: pier.zStart + 18, rotY: 0.16, scale: 1.08, sail: true },
    { x: pier.x + 8.1, z: pier.zStart + 26, rotY: -0.22, scale: 1.0, sail: true },
    { x: pier.x - 8.2, z: pier.zEnd - 4, rotY: 0.42, scale: 0.86, sail: false },
  ];
  boatConfigs.forEach((cfg, idx) => {
    const boat = new THREE.Group();
    boat.position.set(cfg.x, SEA_LEVEL + 0.12, cfg.z);
    boat.rotation.y = cfg.rotY;
    boat.scale.setScalar(cfg.scale);

    const hullMat = new THREE.MeshStandardMaterial({
      color: hullColors[idx % hullColors.length],
      roughness: 0.82,
    });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.95, 6.2), hullMat);
    hull.position.y = 0.25;
    hull.castShadow = true;
    boat.add(hull);

    // Tapered bow
    const bow = new THREE.Mesh(new THREE.ConeGeometry(1.25, 2.2, 4), hullMat);
    bow.rotation.x = Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.scale.set(1.0, 1.0, 0.56);
    bow.position.set(0, 0.3, 3.85);
    boat.add(bow);

    // Deck bench
    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.16, 0.65), plankMat);
    bench.position.set(0, 0.72, 0.2);
    boat.add(bench);

    if (cfg.sail) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 6.4, 7), timberMat);
      mast.position.set(0, 3.5, 0.4);
      mast.castShadow = true;
      boat.add(mast);

      const sailGeo = new THREE.PlaneGeometry(2.8, 4.4);
      const sail = new THREE.Mesh(sailGeo, sailMat);
      sail.position.set(0.15, 3.8, -0.9);
      sail.rotation.y = Math.PI * 0.48;
      sail.castShadow = true;
      boat.add(sail);
    }

    pierGroup.add(boat);
    harborBoats.push({ group: boat, baseY: SEA_LEVEL + 0.12, phase: idx * 2.1, baseRotY: cfg.rotY });
  });

  group.add(pierGroup);

  // -------------------------------------------------------------------------
  // 3. Coastal Lighthouse with Rotating Volumetric Beam
  // -------------------------------------------------------------------------
  const lh = TOWN_LAYOUT.lighthouse;
  const lhBaseY = typeof lh.baseY === 'number' ? lh.baseY : getTerrainHeight(lh.x, lh.z);
  const lhGroup = new THREE.Group();
  lhGroup.position.set(lh.x, lhBaseY, lh.z);
  lhGroup.name = 'CresthavenLighthouse';

  const lhFoundation = new THREE.Mesh(
    new THREE.CylinderGeometry(lh.radius * 1.04, lh.radius * 1.18, 3.2, 14),
    stoneMat
  );
  lhFoundation.position.y = 0.6;
  lhFoundation.castShadow = true;
  lhFoundation.receiveShadow = true;
  lhGroup.add(lhFoundation);

  const lhTowerMat = new THREE.MeshStandardMaterial({
    map: textures.lighthouse,
    roughness: 0.78,
    metalness: 0.04,
  });
  const towerH = lh.height - 5.2;
  const lhTower = new THREE.Mesh(
    new THREE.CylinderGeometry(lh.radius * 0.56, lh.radius * 0.88, towerH, 16),
    lhTowerMat
  );
  lhTower.position.y = 2.0 + towerH * 0.5;
  lhTower.castShadow = true;
  lhTower.receiveShadow = true;
  lhGroup.add(lhTower);

  // Gallery deck
  const galleryY = 2.0 + towerH;
  const gallery = new THREE.Mesh(
    new THREE.CylinderGeometry(lh.radius * 0.72, lh.radius * 0.64, 0.7, 16),
    ironMat
  );
  gallery.position.y = galleryY;
  gallery.castShadow = true;
  lhGroup.add(gallery);

  // Lantern glass room
  const lanternRoomMat = new THREE.MeshStandardMaterial({
    color: 0xfff5d6,
    emissive: new THREE.Color(0xffc96b),
    emissiveIntensity: 1.4,
    roughness: 0.15,
    transparent: true,
    opacity: 0.88,
  });
  const lanternRoom = new THREE.Mesh(
    new THREE.CylinderGeometry(lh.radius * 0.45, lh.radius * 0.45, 2.8, 12),
    lanternRoomMat
  );
  lanternRoom.position.y = galleryY + 1.6;
  lhGroup.add(lanternRoom);

  // Dome cap
  const lhCap = new THREE.Mesh(
    new THREE.ConeGeometry(lh.radius * 0.56, 2.5, 12),
    new THREE.MeshStandardMaterial({ color: 0x3b4d5e, roughness: 0.55, metalness: 0.35 })
  );
  lhCap.position.y = galleryY + 4.1;
  lhCap.castShadow = true;
  lhGroup.add(lhCap);

  // Rotating volumetric light beam cones (two opposing warm beams)
  const beamPivot = new THREE.Group();
  beamPivot.position.y = galleryY + 1.65;
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe4a0,
    transparent: true,
    opacity: 0.18,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beamGeo = new THREE.ConeGeometry(8.5, 68, 16, 1, true);
  beamGeo.rotateX(Math.PI / 2);
  beamGeo.translate(0, 0, 34);
  const beamA = new THREE.Mesh(beamGeo, beamMat);
  const beamB = new THREE.Mesh(beamGeo, beamMat);
  beamB.rotation.y = Math.PI;
  beamPivot.add(beamA, beamB);
  lhGroup.add(beamPivot);

  group.add(lhGroup);

  // -------------------------------------------------------------------------
  // 4. Market Square Fountain, Market Stalls & Glowing Lantern Posts
  // -------------------------------------------------------------------------
  const plazaY = getTerrainHeight(TOWN_LAYOUT.center.x, TOWN_LAYOUT.center.z);
  const fountain = new THREE.Group();
  fountain.position.set(TOWN_LAYOUT.center.x, plazaY, TOWN_LAYOUT.center.z);

  const basinRim = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.5, 0.95, 14), stoneMat);
  basinRim.position.y = 0.42;
  basinRim.castShadow = true;
  basinRim.receiveShadow = true;
  fountain.add(basinRim);

  const basinWater = new THREE.Mesh(
    new THREE.CylinderGeometry(2.72, 2.72, 0.16, 14),
    new THREE.MeshStandardMaterial({
      color: 0x45c4cc,
      roughness: 0.15,
      metalness: 0.1,
      emissive: new THREE.Color(0x16525e),
      emissiveIntensity: 0.22,
    })
  );
  basinWater.position.y = 0.78;
  fountain.add(basinWater);

  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.72, 2.8, 10), stoneMat);
  spire.position.y = 1.65;
  spire.castShadow = true;
  fountain.add(spire);

  const topBowl = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.55, 0.45, 10), stoneMat);
  topBowl.position.y = 2.85;
  fountain.add(topBowl);

  group.add(fountain);

  // Market stalls
  TOWN_LAYOUT.stalls.forEach((st) => {
    const sGroup = new THREE.Group();
    const sy = typeof st.y === 'number' ? st.y : getTerrainHeight(st.x, st.z);
    sGroup.position.set(st.x, sy, st.z);
    sGroup.rotation.y = st.rotationY || 0;

    const counter = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.05, 1.45), plankMat);
    counter.position.y = 0.52;
    counter.castShadow = true;
    counter.receiveShadow = true;
    sGroup.add(counter);

    const poleGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.75, 6);
    for (const sx of [-1.55, 1.55]) {
      for (const sz of [-0.62, 0.62]) {
        const pole = new THREE.Mesh(poleGeo, timberMat);
        pole.position.set(sx, 1.38, sz);
        sGroup.add(pole);
      }
    }

    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 0.14, 2.15),
      new THREE.MeshStandardMaterial({
        color: st.awningColor || 0xd95b43,
        roughness: 0.85,
      })
    );
    awning.position.set(0, 2.75, 0);
    awning.rotation.x = 0.18;
    awning.castShadow = true;
    sGroup.add(awning);

    group.add(sGroup);
  });

  // Lantern posts along plaza, roads, and pier
  const lanternPoleGeo = new THREE.CylinderGeometry(0.07, 0.1, 3.6, 6);
  const lanternBulbGeo = new THREE.OctahedronGeometry(0.24, 0);

  TOWN_LAYOUT.lanterns.forEach((l) => {
    const ly = l.onPier ? pier.deckY : typeof l.y === 'number' ? l.y : getTerrainHeight(l.x, l.z);
    const lGroup = new THREE.Group();
    lGroup.position.set(l.x, ly, l.z);

    const pole = new THREE.Mesh(lanternPoleGeo, ironMat);
    pole.position.y = 1.8;
    lGroup.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, 0.08), ironMat);
    arm.position.set(0.28, 3.45, 0);
    lGroup.add(arm);

    const bulb = new THREE.Mesh(lanternBulbGeo, lanternGlassMat);
    bulb.position.set(0.55, 3.22, 0);
    lGroup.add(bulb);

    lanternGlowSlots.push({
      x: l.x + 0.55,
      y: ly + 3.22,
      z: l.z,
    });

    group.add(lGroup);
  });

  const lanternGlowBatch = createInstancedBillboards({
    count: Math.max(1, lanternGlowSlots.length),
    map: textures.glow,
    color: 0xffc978,
    blending: THREE.AdditiveBlending,
    fog: false,
    name: 'LanternGlows',
  });
  group.add(lanternGlowBatch.mesh);

  // Two strategic warm PointLights for cozy plaza & pier night illumination (high FPS)
  const plazaLight = new THREE.PointLight(0xffb866, 0.2, 42, 1.4);
  plazaLight.position.set(TOWN_LAYOUT.center.x, plazaY + 6.5, TOWN_LAYOUT.center.z);
  group.add(plazaLight);

  const pierLight = new THREE.PointLight(0xffbc70, 0.2, 34, 1.5);
  pierLight.position.set(pier.x, pier.deckY + 5.0, pier.zStart + 20);
  group.add(pierLight);

  // -------------------------------------------------------------------------
  // 5. Six Stylized Interactive NPCs
  // -------------------------------------------------------------------------
  const npcs = [];
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf2c9a6, roughness: 0.72 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x3b2c23, roughness: 0.88 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.85 });

  NPC_DEFINITIONS.forEach((def, idx) => {
    const npcGroup = new THREE.Group();
    const ny = typeof def.y === 'number' ? def.y : getTerrainHeight(def.x, def.z);
    npcGroup.position.set(def.x, ny, def.z);
    npcGroup.rotation.y = def.facingY || 0;
    npcGroup.name = `NPC_${def.id}`;

    const coatMat = new THREE.MeshStandardMaterial({
      color: def.coatColor || 0x3d688a,
      roughness: 0.78,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: def.accentColor || 0xe2b15b,
      roughness: 0.72,
    });

    const bodyRoot = new THREE.Group();
    npcGroup.add(bodyRoot);

    // Legs / boots
    for (const sx of [-0.18, 0.18]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.72, 7), bootMat);
      leg.position.set(sx, 0.36, 0);
      bodyRoot.add(leg);
    }

    // Tunic / coat torso
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.92, 9), coatMat);
    torso.position.y = 1.1;
    torso.castShadow = true;
    bodyRoot.add(torso);

    // Accent scarf / shoulder cape
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.085, 6, 12), accentMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 1.52;
    bodyRoot.add(scarf);

    // Arms
    const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.44, 4, 6), coatMat);
    leftArm.position.set(-0.38, 1.16, 0.02);
    leftArm.rotation.z = 0.14;
    const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.44, 4, 6), coatMat);
    rightArm.position.set(0.38, 1.16, 0.02);
    rightArm.rotation.z = -0.14;
    bodyRoot.add(leftArm, rightArm);

    // Head + hat
    const headPivot = new THREE.Group();
    headPivot.position.y = 1.72;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), skinMat);
    headPivot.add(head);

    // Subtle eyes facing +Z
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x20242c });
    for (const ex of [-0.08, 0.08]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), eyeMat);
      eye.position.set(ex, 0.03, 0.21);
      headPivot.add(eye);
    }

    // Distinct hat styles
    if (def.hatType === 'captain' || def.hatType === 'cap') {
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.16, 10), coatMat);
      crown.position.y = 0.2;
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.22), ironMat);
      visor.position.set(0, 0.13, 0.18);
      headPivot.add(crown, visor);
    } else if (def.hatType === 'brim') {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.05, 12), accentMat);
      brim.position.y = 0.15;
      const crown = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.28, 10), accentMat);
      crown.position.y = 0.29;
      headPivot.add(brim, crown);
    } else if (def.hatType === 'hood') {
      const hood = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), coatMat);
      hood.position.set(0, 0.04, -0.05);
      headPivot.add(hood);
    } else if (def.hatType === 'goggles') {
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), hairMat);
      hair.position.set(0, 0.06, -0.04);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 6, 12), timberMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.12;
      const lensMat = new THREE.MeshStandardMaterial({
        color: 0x73e8ff,
        emissive: new THREE.Color(0x2899b8),
        emissiveIntensity: 0.45,
      });
      for (const gx of [-0.09, 0.09]) {
        const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.06, 8), lensMat);
        lens.rotation.x = Math.PI / 2;
        lens.position.set(gx, 0.12, 0.22);
        headPivot.add(lens);
      }
      headPivot.add(hair, band);
    } else {
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.255, 10, 8), hairMat);
      hair.position.set(0, 0.06, -0.04);
      headPivot.add(hair);
    }

    bodyRoot.add(headPivot);

    // Floating quest/errand indicator diamond above errand-giving NPCs
    let beacon = null;
    if (def.errandId) {
      const bMat = new THREE.MeshBasicMaterial({
        color: 0xffd86b,
        transparent: true,
        opacity: 0.9,
      });
      beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), bMat);
      beacon.position.y = 2.75;
      npcGroup.add(beacon);
    }

    group.add(npcGroup);
    npcs.push({
      def,
      group: npcGroup,
      bodyRoot,
      headPivot,
      rightArm,
      beacon,
      x: def.x,
      y: ny,
      z: def.z,
      baseYaw: def.facingY || 0,
      currentYaw: def.facingY || 0,
      phase: idx * 1.35,
      dialogueIndex: 0,
    });
  });

  scene.add(group);

  // -------------------------------------------------------------------------
  // 6. Live Errand State & Dynamic Dialogue Engine
  // -------------------------------------------------------------------------
  const errandProgress = {
    'errand-lighthouse': { accepted: false, completed: false },
    'errand-sky-trial': { accepted: false, completed: false },
    'errand-fauna': { accepted: false, completed: false },
  };

  function evaluateErrand(errandId, context) {
    const meta = ERRAND_CATALOG[errandId];
    const st = errandProgress[errandId];
    if (!meta || !st) return null;

    const pStats = context?.playerStats || {};
    const crystals = Array.isArray(context?.crystals) ? context.crystals : [];
    const wildlife = context?.wildlifeSummary || {};

    let requirementMet = false;
    let progressText = '';

    if (errandId === 'errand-lighthouse') {
      const visitedLh = Boolean(pStats.visitedLighthouse);
      const skyCrystalCollected = crystals.some((c) => c.location === 'sky' && c.collected);
      requirementMet = visitedLh || skyCrystalCollected;
      progressText = requirementMet
        ? 'Beacon checked — return to Tomas!'
        : 'Visit Lighthouse Headland (east of town)';
    } else if (errandId === 'errand-sky-trial') {
      const maxAlt = Math.round(pStats.maxAltitudeReached ?? pStats.altitude ?? 0);
      const skyVisits = Array.isArray(pStats.visitedSkyIslands) ? pStats.visitedSkyIslands.length : 0;
      requirementMet = maxAlt >= 48 || skyVisits > 0;
      progressText = requirementMet
        ? 'Sky trial passed — return to Bram!'
        : `Peak altitude ${maxAlt}/48 m (or land on a Sky Island)`;
    } else if (errandId === 'errand-fauna') {
      const spotted = Number(wildlife.totalSpotted ?? 0);
      requirementMet = spotted >= 3;
      progressText = requirementMet
        ? `${spotted}/3 species spotted — return to Pip!`
        : `${spotted}/3 wildlife species spotted`;
    }

    let status = 'available';
    if (st.completed) {
      status = 'completed';
      progressText = 'Completed';
    } else if (requirementMet) {
      // Allow immediate one-click turn-in when requirement is already fulfilled
      status = 'ready';
    } else if (st.accepted) {
      status = 'active';
    }

    return {
      id: meta.id,
      npcId: meta.npcId,
      npcName: meta.npcName,
      title: meta.title,
      description: meta.description,
      status,
      progressText,
      requirementMet,
    };
  }

  function getErrandsSummary(context) {
    return Object.keys(ERRAND_CATALOG).map((id) => evaluateErrand(id, context));
  }

  function buildCrystalHint(def, crystals) {
    if (!Array.isArray(crystals) || crystals.length === 0) return '';
    const target = def.hintCrystalId
      ? crystals.find((c) => c.id === def.hintCrystalId)
      : null;

    if (target && !target.collected) {
      const locLabel = target.location === 'sky' ? 'floating high above the clouds' : 'on the main island';
      return `"${target.name}" shines ${locLabel} — follow your compass indicator to claim it.`;
    }

    const remaining = crystals.filter((c) => !c.collected);
    if (remaining.length === 0) {
      return 'Every Skycrest crystal has been awakened! The entire archipelago is singing.';
    }
    const next = remaining[0];
    return `${remaining.length} crystal${remaining.length === 1 ? '' : 's'} left — try searching near "${next.name}".`;
  }

  function getNearbyNPC(playerPos) {
    if (!playerPos) return null;
    let best = null;
    let bestDist = 6.2;

    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      const d = Math.hypot(playerPos.x - n.x, playerPos.y - n.y, playerPos.z - n.z);
      if (d < bestDist) {
        bestDist = d;
        const st = n.def.errandId ? errandProgress[n.def.errandId] : null;
        best = {
          id: n.def.id,
          name: n.def.name,
          role: n.def.role,
          distance: d,
          hasErrandAction: Boolean(st && !st.completed),
        };
      }
    }
    return best;
  }

  function getDialoguePayload(npcId, context, advance = true) {
    const entry = npcs.find((n) => n.def.id === npcId);
    if (!entry) return null;

    const def = entry.def;
    const lines = Array.isArray(def.lines) && def.lines.length > 0 ? def.lines : [def.greeting];
    const lineIdx = advance ? entry.dialogueIndex : (entry.dialogueIndex - 1 + lines.length) % lines.length;
    const body = lines[lineIdx % lines.length];
    if (advance) {
      entry.dialogueIndex = (entry.dialogueIndex + 1) % lines.length;
    }

    const weatherId = context?.weatherId || 'clear';
    const weatherRemark =
      (def.weatherLines && def.weatherLines[weatherId]) ||
      (def.weatherLines && def.weatherLines.clear) ||
      '';

    const errand = def.errandId ? evaluateErrand(def.errandId, context) : null;
    const crystalHint = buildCrystalHint(def, context?.crystals);

    return {
      npc: { id: def.id, name: def.name, role: def.role },
      greeting: def.greeting,
      body,
      weatherRemark,
      crystalHint,
      errand,
    };
  }

  function acceptOrCompleteErrand(npcId, context) {
    const entry = npcs.find((n) => n.def.id === npcId);
    if (!entry || !entry.def.errandId) return { event: null, errand: null };

    const errandId = entry.def.errandId;
    const st = errandProgress[errandId];
    const evaluated = evaluateErrand(errandId, context);
    if (!st || !evaluated || st.completed) return { event: null, errand: evaluated };

    if (evaluated.requirementMet) {
      st.accepted = true;
      st.completed = true;
      return { event: 'completed', errand: evaluateErrand(errandId, context) };
    }

    if (!st.accepted) {
      st.accepted = true;
      return { event: 'accepted', errand: evaluateErrand(errandId, context) };
    }

    return { event: null, errand: evaluated };
  }

  // -------------------------------------------------------------------------
  // 7. Per-Frame Animation Update
  // -------------------------------------------------------------------------
  function update(dt, elapsedTime, playerPos, nightFactor = 0, windVec = null) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    const t = elapsedTime || 0;
    const nf = clamp(nightFactor, 0, 1);

    // Warm window & lantern night glow
    windowMat.emissiveIntensity = lerp(0.06, 1.35, nf);
    lanternGlassMat.emissiveIntensity = lerp(0.28, 2.1, nf);
    const spriteOpacity = lerp(0.1, 0.72, nf);
    for (let i = 0; i < lanternGlowSlots.length; i++) {
      const ls = lanternGlowSlots[i];
      const flicker = 1.0 + Math.sin(t * 5.2 + i * 1.9) * 0.08;
      const sc = lerp(2.0, 4.2, nf) * flicker;
      lanternGlowBatch.setInstance(i, ls.x, ls.y, ls.z, sc, sc, spriteOpacity * flicker);
    }
    lanternGlowBatch.commit();
    plazaLight.intensity = lerp(0.15, 2.2, nf);
    pierLight.intensity = lerp(0.1, 1.8, nf);

    // Rotating lighthouse beacon
    beamPivot.rotation.y = t * 0.52;
    beamMat.opacity = lerp(0.07, 0.28, nf);
    lanternRoomMat.emissiveIntensity = lerp(0.9, 2.4, nf);

    // Bobbing harbor boats
    const windStrength = windVec && typeof windVec.strength === 'number' ? windVec.strength : 0.2;
    for (let i = 0; i < harborBoats.length; i++) {
      const b = harborBoats[i];
      const chop = 1.0 + windStrength * 0.55;
      b.group.position.y = b.baseY + Math.sin(t * 1.55 + b.phase) * 0.16 * chop;
      b.group.rotation.z = Math.sin(t * 1.25 + b.phase) * 0.055 * chop;
      b.group.rotation.x = Math.cos(t * 1.05 + b.phase) * 0.035 * chop;
    }

    // Rising chimney smoke puffs drifting with wind
    const wx = windVec ? windVec.x * 0.55 : 0.4;
    const wz = windVec ? windVec.z * 0.55 : 0.25;
    for (let i = 0; i < smokePuffs.length; i++) {
      const sp = smokePuffs[i];
      const life = (t * 0.22 + sp.phase) % 1.0;
      const fade = life < 0.12 ? life / 0.12 : life > 0.72 ? (1 - life) / 0.28 : 1;
      const sc = (0.55 + life * 1.45) * (0.35 + 0.65 * fade);
      smokeDummy.position.set(
        sp.originX + wx * life * 4.5 + Math.sin(t * 1.6 + i) * 0.22 * life,
        sp.originY + life * 5.2,
        sp.originZ + wz * life * 4.5
      );
      smokeDummy.scale.setScalar(sc);
      smokeDummy.rotation.set(0, 0, 0);
      smokeDummy.updateMatrix();
      smokeMesh.setMatrixAt(i, smokeDummy.matrix);
    }
    if (smokeMesh) smokeMesh.instanceMatrix.needsUpdate = true;
    smokeMat.opacity = 0.34;

    // Animate NPCs (breathing, gentle wave, smooth turn toward player, errand beacon)
    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      const breathe = Math.sin(t * 2.1 + n.phase) * 0.025;
      n.bodyRoot.position.y = breathe;

      let targetYaw = n.baseYaw;
      let near = false;
      if (playerPos) {
        const dx = playerPos.x - n.x;
        const dz = playerPos.z - n.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 10.5) {
          targetYaw = Math.atan2(dx, dz);
          near = dist < 6.5;
        }
      }
      n.currentYaw = dampAngle(n.currentYaw, targetYaw, 5.5, safeDt);
      n.group.rotation.y = n.currentYaw;

      // Subtle welcoming gesture when player is close
      const targetArmZ = near ? -0.55 + Math.sin(t * 5.0 + n.phase) * 0.2 : -0.14;
      n.rightArm.rotation.z = lerp(n.rightArm.rotation.z, targetArmZ, 1 - Math.exp(-8 * safeDt));

      if (n.beacon) {
        const st = errandProgress[n.def.errandId];
        n.beacon.visible = Boolean(st && !st.completed);
        n.beacon.rotation.y = t * 2.2 + n.phase;
        n.beacon.position.y = 2.75 + Math.sin(t * 3.0 + n.phase) * 0.14;
      }
    }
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
    Object.values(textures).forEach((tex) => tex.dispose());
    scene.remove(group);
  }

  return {
    group,
    getNPCs: () =>
      npcs.map((n) => ({
        id: n.def.id,
        name: n.def.name,
        role: n.def.role,
        position: { x: n.x, y: n.y, z: n.z },
        errandId: n.def.errandId,
      })),
    getNearbyNPC,
    getDialoguePayload,
    acceptOrCompleteErrand,
    getErrandsSummary,
    update,
    dispose,
  };
}
