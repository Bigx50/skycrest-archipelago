import * as THREE from 'three';
import {
  SEA_LEVEL,
  SKY_ISLANDS,
  SPAWN_POINT,
  TOWN_LAYOUT,
  getTerrainHeight,
  getTerrainNormal,
  getSkyIslandSurfaceAt,
  getTownStructureSurfaceAt,
  getSupportSurface,
  resolveTownCollisions,
  getZoneNameAt,
} from './terrain_math.js';

const UP = new THREE.Vector3(0, 1, 0);

// Heavy & snappy arcade movement and flight tuning constants
const GROUND_RUN_SPEED = 13.6;
const GROUND_SPRINT_SPEED = 20.5;
const GROUND_ACCEL = 96.0;
const GROUND_DECEL = 138.0;
const GROUND_STOP_SNAP = 0.45;
const JUMP_VELOCITY = 15.8;
const GRAVITY = 42.5;
const MAX_FALL_SPEED = -44.0;
const COYOTE_TIME = 0.12;
const STEP_UP_HEIGHT = 2.4;

const GLIDE_BASE_SPEED = 24.5;
const GLIDE_FAST_SPEED = 32.5;
const GLIDE_FLARE_SPEED = 17.0;
const GLIDE_BOOST_SPEED = 36.5;

const GLIDE_BASE_SINK = -3.8;
const GLIDE_DIVE_SINK = -6.8;
const GLIDE_FLARE_SINK = -2.2;
const GLIDE_BOOST_CLIMB = 11.8;

const GLIDE_TURN_SPEED = 2.35;
const BOOST_MAX = 100.0;
const BOOST_DRAIN_AIR = 24.0;
const BOOST_DRAIN_GROUND = 12.0;
const BOOST_REGEN_AIR = 20.0;
const BOOST_REGEN_GROUND = 48.0;

const WATER_SKIM_HEIGHT = 0.6;
const WATER_UPDRAFT_VY = 13.5;

const SOFT_BOUNDARY_RADIUS = 365.0;
const HARD_BOUNDARY_RADIUS = 395.0;

const CAM_CLEARANCE = 1.8;
const ORBIT_MIN_DIST = 8.0;
const ORBIT_MAX_DIST = 46.0;
const ORBIT_MIN_PITCH = -0.35;
const ORBIT_MAX_PITCH = 1.35;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function damp(a, b, lambda, dt) {
  return lerp(a, b, 1 - Math.exp(-lambda * dt));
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

function isEditableElement(el) {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(el.isContentEditable);
}

/**
 * Builds the stylized explorer character + articulated hang-glider rig.
 */
function buildPlayerRig() {
  const group = new THREE.Group();
  group.name = 'SkycrestPlayer';

  // Visual root handles smooth slope alignment, banking, and pitch
  const visualRoot = new THREE.Group();
  group.add(visualRoot);

  const disposables = {
    geometries: [],
    materials: [],
  };

  const trackGeo = (g) => {
    disposables.geometries.push(g);
    return g;
  };
  const trackMat = (m) => {
    disposables.materials.push(m);
    return m;
  };

  // Materials
  const tunicMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x265c6f,
      roughness: 0.62,
      metalness: 0.08,
    })
  );
  const darkClothMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1d3544,
      roughness: 0.72,
      metalness: 0.05,
    })
  );
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b3224,
      roughness: 0.78,
      metalness: 0.08,
    })
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2b154,
      roughness: 0.35,
      metalness: 0.62,
    })
  );
  const scarfMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf25c54,
      roughness: 0.58,
      metalness: 0.04,
    })
  );
  const helmetMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf5f1e1,
      roughness: 0.38,
      metalness: 0.12,
    })
  );
  const visorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x56cfe1,
      emissive: 0x2ec4b6,
      emissiveIntensity: 0.7,
      roughness: 0.18,
      metalness: 0.45,
    })
  );
  const wingSailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfdf6e4,
      roughness: 0.5,
      metalness: 0.05,
      side: THREE.DoubleSide,
    })
  );
  const wingTealMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2ec4b6,
      roughness: 0.45,
      metalness: 0.1,
      side: THREE.DoubleSide,
    })
  );
  const wingCoralMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf25c54,
      roughness: 0.48,
      metalness: 0.08,
      side: THREE.DoubleSide,
    })
  );
  const coreMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x72efdd,
      emissive: 0x48cae4,
      emissiveIntensity: 1.0,
      roughness: 0.2,
      metalness: 0.2,
    })
  );
  const exhaustOuterMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x48cae4,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const exhaustInnerMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfff3b0,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );

  // Character body container (allows slight forward lean when gliding/running)
  const bodyRoot = new THREE.Group();
  visualRoot.add(bodyRoot);

  // Legs
  const legUpperGeo = trackGeo(new THREE.CapsuleGeometry(0.085, 0.32, 5, 8));
  const bootGeo = trackGeo(new THREE.BoxGeometry(0.15, 0.14, 0.26));

  function makeLeg(xOffset) {
    const pivot = new THREE.Group();
    pivot.position.set(xOffset, 0.68, 0);

    const upper = new THREE.Mesh(legUpperGeo, darkClothMat);
    upper.position.set(0, -0.26, 0);
    upper.castShadow = true;
    pivot.add(upper);

    const boot = new THREE.Mesh(bootGeo, leatherMat);
    boot.position.set(0, -0.58, -0.04);
    boot.castShadow = true;
    pivot.add(boot);

    return pivot;
  }

  const leftLeg = makeLeg(-0.15);
  const rightLeg = makeLeg(0.15);
  bodyRoot.add(leftLeg, rightLeg);

  // Torso / tunic
  const torsoGeo = trackGeo(new THREE.CapsuleGeometry(0.24, 0.42, 6, 12));
  const torso = new THREE.Mesh(torsoGeo, tunicMat);
  torso.position.set(0, 1.02, 0);
  torso.scale.set(1.04, 1.0, 0.88);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyRoot.add(torso);

  // Belt & chest harness
  const beltGeo = trackGeo(new THREE.CylinderGeometry(0.255, 0.255, 0.09, 12));
  const belt = new THREE.Mesh(beltGeo, leatherMat);
  belt.position.set(0, 0.82, 0);
  belt.scale.set(1.04, 1, 0.88);
  belt.castShadow = true;
  bodyRoot.add(belt);

  const buckleGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.11, 0.06));
  const buckle = new THREE.Mesh(buckleGeo, brassMat);
  buckle.position.set(0, 0.82, -0.22);
  bodyRoot.add(buckle);

  // Shoulder cloak mantle
  const mantleGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.34, 0.24, 12));
  const mantle = new THREE.Mesh(mantleGeo, darkClothMat);
  mantle.position.set(0, 1.24, 0.02);
  mantle.castShadow = true;
  bodyRoot.add(mantle);

  // Scarf collar & flowing 2-segment scarf tail
  const collarGeo = trackGeo(new THREE.TorusGeometry(0.19, 0.065, 8, 16));
  const collar = new THREE.Mesh(collarGeo, scarfMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 1.36, 0.0);
  collar.castShadow = true;
  bodyRoot.add(collar);

  const scarfSeg1Pivot = new THREE.Group();
  scarfSeg1Pivot.position.set(0, 1.35, 0.17);
  bodyRoot.add(scarfSeg1Pivot);

  const scarfSeg1Geo = trackGeo(new THREE.BoxGeometry(0.22, 0.05, 0.44));
  const scarfSeg1 = new THREE.Mesh(scarfSeg1Geo, scarfMat);
  scarfSeg1.position.set(0, -0.02, 0.21);
  scarfSeg1.castShadow = true;
  scarfSeg1Pivot.add(scarfSeg1);

  const scarfSeg2Pivot = new THREE.Group();
  scarfSeg2Pivot.position.set(0, -0.02, 0.42);
  scarfSeg1Pivot.add(scarfSeg2Pivot);

  const scarfSeg2Geo = trackGeo(new THREE.BoxGeometry(0.17, 0.04, 0.42));
  const scarfSeg2 = new THREE.Mesh(scarfSeg2Geo, scarfMat);
  scarfSeg2.position.set(0, 0, 0.2);
  scarfSeg2.castShadow = true;
  scarfSeg2Pivot.add(scarfSeg2);

  // Head / aviator helmet + glowing visor
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.61, 0);
  bodyRoot.add(headGroup);

  const helmetGeo = trackGeo(new THREE.SphereGeometry(0.23, 14, 12));
  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.castShadow = true;
  headGroup.add(helmet);

  const visorGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.13, 0.14));
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.position.set(0, 0.01, -0.17);
  headGroup.add(visor);

  const earGeo = trackGeo(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 10));
  const leftEar = new THREE.Mesh(earGeo, brassMat);
  leftEar.rotation.z = Math.PI / 2;
  leftEar.position.set(-0.22, -0.01, 0.0);
  const rightEar = new THREE.Mesh(earGeo, brassMat);
  rightEar.rotation.z = Math.PI / 2;
  rightEar.position.set(0.22, -0.01, 0.0);
  headGroup.add(leftEar, rightEar);

  // Arms
  const armGeo = trackGeo(new THREE.CapsuleGeometry(0.068, 0.34, 5, 8));
  const gloveGeo = trackGeo(new THREE.SphereGeometry(0.078, 8, 8));

  function makeArm(xOffset) {
    const pivot = new THREE.Group();
    pivot.position.set(xOffset, 1.28, 0);

    const limb = new THREE.Mesh(armGeo, tunicMat);
    limb.position.set(0, -0.22, 0);
    limb.castShadow = true;
    pivot.add(limb);

    const glove = new THREE.Mesh(gloveGeo, leatherMat);
    glove.position.set(0, -0.45, 0);
    glove.castShadow = true;
    pivot.add(glove);

    return pivot;
  }

  const leftArm = makeArm(-0.29);
  const rightArm = makeArm(0.29);
  bodyRoot.add(leftArm, rightArm);

  // Backpack & boost energy core
  const packGroup = new THREE.Group();
  packGroup.position.set(0, 1.07, 0.24);
  bodyRoot.add(packGroup);

  const packGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.44, 0.2));
  const packMesh = new THREE.Mesh(packGeo, leatherMat);
  packMesh.castShadow = true;
  packGroup.add(packMesh);

  const packFrameGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.08, 0.23));
  const packTopRim = new THREE.Mesh(packFrameGeo, brassMat);
  packTopRim.position.set(0, 0.19, 0);
  packGroup.add(packTopRim);

  const coreGeo = trackGeo(new THREE.CapsuleGeometry(0.065, 0.2, 5, 8));
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.position.set(0, 0, 0.1);
  packGroup.add(coreMesh);

  // Pack boost thruster cone
  const packThruster = new THREE.Group();
  packThruster.position.set(0, -0.05, 0.15);
  packGroup.add(packThruster);

  const packOuterConeGeo = trackGeo(new THREE.ConeGeometry(0.14, 1.1, 10, 1, true));
  packOuterConeGeo.translate(0, 0.55, 0);
  packOuterConeGeo.rotateX(Math.PI / 2);
  const packOuterMesh = new THREE.Mesh(packOuterConeGeo, exhaustOuterMat);
  packThruster.add(packOuterMesh);

  const packInnerConeGeo = trackGeo(new THREE.ConeGeometry(0.07, 0.72, 8, 1, true));
  packInnerConeGeo.translate(0, 0.36, 0);
  packInnerConeGeo.rotateX(Math.PI / 2);
  const packInnerMesh = new THREE.Mesh(packInnerConeGeo, exhaustInnerMat);
  packThruster.add(packInnerMesh);

  // =========================================================================
  // Articulated Hang-Glider Assembly
  // =========================================================================
  const gliderRoot = new THREE.Group();
  gliderRoot.position.set(0, 1.16, 0.34);
  visualRoot.add(gliderRoot);

  // Central keel spine
  const keelGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.028, 1.65, 8));
  keelGeo.rotateX(Math.PI / 2);
  const keel = new THREE.Mesh(keelGeo, brassMat);
  keel.position.set(0, 0, 0.08);
  keel.castShadow = true;
  gliderRoot.add(keel);

  // Nose cone
  const noseGeo = trackGeo(new THREE.ConeGeometry(0.085, 0.34, 8));
  noseGeo.rotateX(-Math.PI / 2);
  const nose = new THREE.Mesh(noseGeo, wingCoralMat);
  nose.position.set(0, 0, -0.82);
  nose.castShadow = true;
  gliderRoot.add(nose);

  // Dorsal stabilizer fin
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.42, 0);
  finShape.lineTo(0.55, 0.24);
  finShape.lineTo(0.24, 0.24);
  finShape.closePath();
  const finGeo = trackGeo(
    new THREE.ExtrudeGeometry(finShape, { depth: 0.028, bevelEnabled: false })
  );
  finGeo.translate(-0.014, 0, 0);
  finGeo.rotateY(-Math.PI / 2);
  const finMesh = new THREE.Mesh(finGeo, wingTealMat);
  finMesh.position.set(0, 0.02, 0.35);
  finMesh.castShadow = true;
  gliderRoot.add(finMesh);

  // Control bar trapeze (folds neatly when stowed)
  const trapezeGroup = new THREE.Group();
  trapezeGroup.position.set(0, -0.04, -0.18);
  gliderRoot.add(trapezeGroup);

  const strutGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.56, 6));
  const leftStrut = new THREE.Mesh(strutGeo, brassMat);
  leftStrut.position.set(-0.22, -0.24, 0);
  leftStrut.rotation.z = -0.34;
  const rightStrut = new THREE.Mesh(strutGeo, brassMat);
  rightStrut.position.set(0.22, -0.24, 0);
  rightStrut.rotation.z = 0.34;

  const gripBarGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.68, 8));
  gripBarGeo.rotateZ(Math.PI / 2);
  const gripBar = new THREE.Mesh(gripBarGeo, leatherMat);
  gripBar.position.set(0, -0.49, 0);
  trapezeGroup.add(leftStrut, rightStrut, gripBar);

  // Swept delta wing builder (sign = -1 for left wing, +1 for right wing)
  const exhaustTipOuterGeo = trackGeo(new THREE.ConeGeometry(0.11, 1.55, 10, 1, true));
  exhaustTipOuterGeo.translate(0, 0.775, 0);
  exhaustTipOuterGeo.rotateX(Math.PI / 2);

  const exhaustTipInnerGeo = trackGeo(new THREE.ConeGeometry(0.055, 1.0, 8, 1, true));
  exhaustTipInnerGeo.translate(0, 0.5, 0);
  exhaustTipInnerGeo.rotateX(Math.PI / 2);

  function buildWing(sign) {
    const pivot = new THREE.Group();
    pivot.position.set(sign * 0.06, 0.02, -0.35);

    // Shape in XY, then rotated flat to XZ (rotateX(+PI/2) maps +Y -> +Z)
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, -0.36);
    wingShape.lineTo(sign * 2.42, 0.96);
    wingShape.lineTo(sign * 2.34, 1.32);
    wingShape.lineTo(sign * 1.4, 1.02);
    wingShape.lineTo(sign * 0.58, 1.06);
    wingShape.lineTo(0, 0.84);
    wingShape.closePath();

    const wingGeo = trackGeo(
      new THREE.ExtrudeGeometry(wingShape, { depth: 0.04, bevelEnabled: false })
    );
    wingGeo.rotateX(Math.PI / 2);
    const wingMesh = new THREE.Mesh(wingGeo, wingSailMat);
    wingMesh.position.y = 0.02;
    wingMesh.castShadow = true;
    wingMesh.receiveShadow = true;
    pivot.add(wingMesh);

    // Turquoise inner stripe panel (both top and bottom slight offset)
    const tealShape = new THREE.Shape();
    tealShape.moveTo(sign * 0.34, -0.14);
    tealShape.lineTo(sign * 1.15, 0.30);
    tealShape.lineTo(sign * 1.04, 0.98);
    tealShape.lineTo(sign * 0.34, 0.92);
    tealShape.closePath();
    const tealGeo = trackGeo(
      new THREE.ExtrudeGeometry(tealShape, { depth: 0.054, bevelEnabled: false })
    );
    tealGeo.rotateX(Math.PI / 2);
    const tealMesh = new THREE.Mesh(tealGeo, wingTealMat);
    tealMesh.position.y = 0.027;
    pivot.add(tealMesh);

    // Coral outer wingtip accent stripe
    const coralShape = new THREE.Shape();
    coralShape.moveTo(sign * 1.52, 0.48);
    coralShape.lineTo(sign * 2.36, 0.95);
    coralShape.lineTo(sign * 2.28, 1.28);
    coralShape.lineTo(sign * 1.46, 1.02);
    coralShape.closePath();
    const coralGeo = trackGeo(
      new THREE.ExtrudeGeometry(coralShape, { depth: 0.056, bevelEnabled: false })
    );
    coralGeo.rotateX(Math.PI / 2);
    const coralMesh = new THREE.Mesh(coralGeo, wingCoralMat);
    coralMesh.position.y = 0.028;
    pivot.add(coralMesh);

    // Leading edge metallic spar
    const sparLen = Math.hypot(2.42, 1.32);
    const sparGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.022, sparLen, 7));
    const spar = new THREE.Mesh(sparGeo, brassMat);
    spar.position.set(sign * 1.21, 0.0, 0.3);
    spar.rotation.order = 'YXZ';
    spar.rotation.x = Math.PI / 2;
    spar.rotation.z = -sign * Math.atan2(2.42, 1.32);
    spar.castShadow = true;
    pivot.add(spar);

    // Wingtip glowing fin + boost exhaust plume
    const tipPodGeo = trackGeo(new THREE.CapsuleGeometry(0.042, 0.24, 4, 8));
    tipPodGeo.rotateX(Math.PI / 2);
    const tipPod = new THREE.Mesh(tipPodGeo, coreMat);
    tipPod.position.set(sign * 2.36, 0.02, 1.12);
    pivot.add(tipPod);

    const exhaustGroup = new THREE.Group();
    exhaustGroup.position.set(sign * 2.36, 0.02, 1.26);
    pivot.add(exhaustGroup);

    const outerPlume = new THREE.Mesh(exhaustTipOuterGeo, exhaustOuterMat);
    const innerPlume = new THREE.Mesh(exhaustTipInnerGeo, exhaustInnerMat);
    exhaustGroup.add(outerPlume, innerPlume);

    return { pivot, exhaustGroup };
  }

  const leftWing = buildWing(-1);
  const rightWing = buildWing(1);
  gliderRoot.add(leftWing.pivot, rightWing.pivot);

  return {
    group,
    visualRoot,
    bodyRoot,
    headGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    scarfSeg1Pivot,
    scarfSeg2Pivot,
    gliderRoot,
    trapezeGroup,
    leftWingPivot: leftWing.pivot,
    rightWingPivot: rightWing.pivot,
    leftExhaust: leftWing.exhaustGroup,
    rightExhaust: rightWing.exhaustGroup,
    packThruster,
    coreMat,
    exhaustOuterMat,
    exhaustInnerMat,
    disposables,
  };
}

/**
 * Lightweight world-space wingtip wake & boost spark pool (zero per-frame allocations).
 */
function createWingtipTrailPool(scene) {
  const POOL_SIZE = 36;
  const trailGroup = new THREE.Group();
  trailGroup.name = 'SkycrestWingtipTrails';

  const geo = new THREE.SphereGeometry(0.14, 6, 6);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, POOL_SIZE);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  trailGroup.add(mesh);

  const nodes = [];
  const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  const colorBoost = new THREE.Color(0x64dfdf);
  const colorGlide = new THREE.Color(0xeaf6ff);
  const tmpColor = new THREE.Color();
  for (let i = 0; i < POOL_SIZE; i++) {
    mesh.setMatrixAt(i, hiddenMatrix);
    mesh.setColorAt(i, colorGlide);
    nodes.push({
      x: 0,
      y: 0,
      z: 0,
      life: 0,
      maxLife: 0.45,
      baseScale: 1,
      boosting: false,
    });
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  if (scene) {
    scene.add(trailGroup);
  }

  let cursor = 0;
  let emitAccum = 0;
  const tmpWorldPos = new THREE.Vector3();
  const dummy = new THREE.Object3D();

  function spawnAt(object3D, isBoosting) {
    object3D.getWorldPosition(tmpWorldPos);
    const node = nodes[cursor];
    cursor = (cursor + 1) % POOL_SIZE;

    node.x = tmpWorldPos.x;
    node.y = tmpWorldPos.y;
    node.z = tmpWorldPos.z;
    node.maxLife = isBoosting ? 0.52 : 0.36;
    node.life = node.maxLife;
    node.baseScale = isBoosting ? 1.45 : 0.72;
    node.boosting = isBoosting;
  }

  function update(dt, active, isBoosting, leftSource, rightSource) {
    if (active) {
      const rate = isBoosting ? 0.022 : 0.048;
      emitAccum += dt;
      while (emitAccum >= rate) {
        emitAccum -= rate;
        spawnAt(leftSource, isBoosting);
        spawnAt(rightSource, isBoosting);
      }
    } else {
      emitAccum = 0;
    }

    for (let i = 0; i < POOL_SIZE; i++) {
      const node = nodes[i];
      if (node.life <= 0) {
        mesh.setMatrixAt(i, hiddenMatrix);
        continue;
      }
      node.life -= dt;
      if (node.life <= 0) {
        node.life = 0;
        mesh.setMatrixAt(i, hiddenMatrix);
        continue;
      }
      const t = node.life / node.maxLife;
      const scale = node.baseScale * (0.35 + 0.65 * t);
      dummy.position.set(node.x, node.y, node.z);
      dummy.scale.setScalar(scale);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      const fade = t * t * (node.boosting ? 0.72 : 0.26);
      tmpColor.copy(node.boosting ? colorBoost : colorGlide).multiplyScalar(0.35 + fade);
      mesh.setColorAt(i, tmpColor);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function clear() {
    emitAccum = 0;
    for (let i = 0; i < POOL_SIZE; i++) {
      nodes[i].life = 0;
      mesh.setMatrixAt(i, hiddenMatrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    if (scene && trailGroup.parent === scene) {
      scene.remove(trailGroup);
    }
    geo.dispose();
    mat.dispose();
  }

  return { update, clear, dispose };
}

/**
 * Computes minimum safe camera Y above terrain, ocean, and handles sky-island avoidance.
 */
function clampCameraToWorld(camPos, lookTarget, playerY) {
  // Sample terrain at camera position + small neighborhood to prevent near-plane hill clipping
  let maxTerrain = getTerrainHeight(camPos.x, camPos.z);
  const r = 1.7;
  maxTerrain = Math.max(
    maxTerrain,
    getTerrainHeight(camPos.x + r, camPos.z),
    getTerrainHeight(camPos.x - r, camPos.z),
    getTerrainHeight(camPos.x, camPos.z + r),
    getTerrainHeight(camPos.x, camPos.z - r)
  );

  // Also sample along sightline from player/target to camera so ridges don't swallow the camera
  const midX1 = lerp(lookTarget.x, camPos.x, 0.55);
  const midZ1 = lerp(lookTarget.z, camPos.z, 0.55);
  const midX2 = lerp(lookTarget.x, camPos.x, 0.8);
  const midZ2 = lerp(lookTarget.z, camPos.z, 0.8);
  const midTerrain1 = getTerrainHeight(midX1, midZ1);
  const midTerrain2 = getTerrainHeight(midX2, midZ2);

  // Check if sightline dips under terrain at midpoint samples; lift camera proportionally if needed
  const lineY1 = lerp(lookTarget.y, camPos.y, 0.55);
  const lineY2 = lerp(lookTarget.y, camPos.y, 0.8);
  let sightlineMinCamY = -Infinity;
  if (lineY1 < midTerrain1 + 1.2) {
    const needed = midTerrain1 + 1.2 - lookTarget.y;
    sightlineMinCamY = Math.max(sightlineMinCamY, lookTarget.y + needed / 0.55);
  }
  if (lineY2 < midTerrain2 + 1.4) {
    const needed = midTerrain2 + 1.4 - lookTarget.y;
    sightlineMinCamY = Math.max(sightlineMinCamY, lookTarget.y + needed / 0.8);
  }

  let strictFloor = Math.max(maxTerrain + CAM_CLEARANCE, SEA_LEVEL + CAM_CLEARANCE);

  // Keep camera above Cresthaven Pier deck when player is standing on or above the pier
  const pierHit = getTownStructureSurfaceAt(camPos.x, camPos.z);
  if (pierHit && playerY >= pierHit.height - 0.6) {
    strictFloor = Math.max(strictFloor, pierHit.height + CAM_CLEARANCE);
  }

  // Prevent camera from swinging inside Cresthaven Harbor buildings, stalls, fountain, or lighthouse
  const lh = TOWN_LAYOUT ? TOWN_LAYOUT.lighthouse : null;
  const lhTopY = lh ? (lh.baseY || 9) + lh.height + 2.5 : 35;
  const nearLh = lh && Math.hypot(camPos.x - lh.x, camPos.z - lh.z) < lh.radius + 3.5;
  if ((nearLh && camPos.y < lhTopY) || camPos.y < 14.5) {
    const col = resolveTownCollisions(camPos.x, camPos.z, 0.95);
    if (col.collided) {
      camPos.x = col.x;
      camPos.z = col.z;
      const pushedTerrain = getTerrainHeight(camPos.x, camPos.z);
      strictFloor = Math.max(strictFloor, pushedTerrain + CAM_CLEARANCE);
    }
  }

  // Check sky island bodies so camera never clips inside a floating island
  for (let i = 0; i < SKY_ISLANDS.length; i++) {
    const isl = SKY_ISLANDS[i];
    const dx = camPos.x - isl.x;
    const dz = camPos.z - isl.z;
    const horizDist = Math.hypot(dx, dz);
    const checkRadius = isl.radius + 1.6;

    if (horizDist <= checkRadius) {
      const surfaceHit = getSkyIslandSurfaceAt(camPos.x, camPos.z);
      const topY = surfaceHit ? surfaceHit.height : isl.y;
      const normDist = clamp(horizDist / checkRadius, 0, 1);
      const taper = Math.max(0.18, 1 - Math.pow(normDist, 1.5));
      const bottomY = isl.y - isl.thickness * taper - 1.6;

      if (camPos.y < topY + CAM_CLEARANCE && camPos.y > bottomY) {
        if (playerY >= isl.y - 3.0) {
          camPos.y = Math.max(camPos.y, topY + CAM_CLEARANCE);
        } else {
          camPos.y = Math.max(strictFloor, Math.min(camPos.y, bottomY));
        }
      }
    }
  }

  const finalMinY = Math.max(strictFloor, sightlineMinCamY);
  if (camPos.y < finalMinY) {
    camPos.y = finalMinY;
  }
}

function createLandingDustPool(scene) {
  const COUNT = 10;
  const dustGroup = new THREE.Group();
  dustGroup.name = 'SkycrestLandingDust';
  const geo = new THREE.IcosahedronGeometry(0.24, 0);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xe6dcc8,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  dustGroup.add(mesh);

  const puffs = [];
  const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < COUNT; i++) {
    mesh.setMatrixAt(i, hiddenMatrix);
    puffs.push({ x: 0, y: 0, z: 0, scale: 1, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.42 });
  }
  mesh.instanceMatrix.needsUpdate = true;

  if (scene) scene.add(dustGroup);

  function emit(x, y, z, strength = 1.0) {
    const s = clamp(strength, 0.5, 1.5);
    for (let i = 0; i < COUNT; i++) {
      const p = puffs[i];
      const ang = (i / COUNT) * Math.PI * 2 + (i % 2) * 0.22;
      const spd = (2.4 + (i % 3) * 0.9) * s;
      p.x = x + Math.cos(ang) * 0.25;
      p.y = y + 0.14;
      p.z = z + Math.sin(ang) * 0.25;
      p.scale = 0.55 * s;
      p.vx = Math.cos(ang) * spd;
      p.vy = (0.9 + (i % 2) * 0.6) * s;
      p.vz = Math.sin(ang) * spd;
      p.maxLife = 0.36 + (i % 3) * 0.06;
      p.life = p.maxLife;
    }
  }

  function update(dt) {
    for (let i = 0; i < COUNT; i++) {
      const p = puffs[i];
      if (p.life <= 0) {
        mesh.setMatrixAt(i, hiddenMatrix);
        continue;
      }
      p.life = Math.max(0, p.life - dt);
      const t = 1 - p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 1 - Math.min(1, dt * 4.5);
      p.vz *= 1 - Math.min(1, dt * 4.5);
      p.vy = Math.max(0, p.vy - 2.4 * dt);
      p.scale = (0.6 + t * 1.45) * (0.35 + 0.65 * (1 - t));
      if (p.life <= 0) {
        mesh.setMatrixAt(i, hiddenMatrix);
        continue;
      }
      dummy.position.set(p.x, p.y, p.z);
      dummy.scale.setScalar(p.scale);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mat.opacity = 0.52;
  }

  function dispose() {
    if (scene && dustGroup.parent === scene) scene.remove(dustGroup);
    geo.dispose();
    mat.dispose();
  }

  return { emit, update, dispose };
}

export function createPlayerController(scene, camera, domElement) {
  const rig = buildPlayerRig();
  const { group } = rig;
  if (scene) {
    scene.add(group);
  }

  const trails = createWingtipTrailPool(scene);
  const landingDust = createLandingDustPool(scene);

  // Physics & movement state
  const position = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  let yaw = 0;
  let isGrounded = true;
  let isGliding = false;
  let isBoosting = false;
  let boostEnergy = BOOST_MAX;
  let boostExhausted = false;
  let coyoteTimer = COYOTE_TIME;
  let airTime = 0;
  let currentIsland = 'Skycrest Main Island';
  let currentSupportType = 'terrain';
  let inputFrozen = false;

  // Heavy arcade weight feedback & exploration milestone state
  let landingSquash = 0;
  let cameraLandDip = 0;
  let maxAltitudeReached = 0;
  const visitedSkyIslandsSet = new Set();
  const visitedSkyIslandsArray = [];
  let visitedLighthouse = false;

  // Jump / Spacebar state machine
  let spaceHeld = false;
  let spaceHoldInitiatedJump = false;
  let manualStowLock = false;

  // Animation smoothing state
  let deployAmount = 0;
  let bankAngle = 0;
  let pitchAngle = 0;
  let groundSlopePitch = 0;
  let groundSlopeRoll = 0;
  let walkCycle = 0;
  let boostVisual = 0;
  let smoothTurnInput = 0;
  let internalTime = 0;

  // Camera state
  let cameraMode = 'follow';
  const baseFov = camera && typeof camera.fov === 'number' ? camera.fov : 60;
  let currentFov = baseFov;

  const currentCamPos = new THREE.Vector3();
  const currentLookTarget = new THREE.Vector3();
  const desiredCamPos = new THREE.Vector3();
  const desiredLookTarget = new THREE.Vector3();

  // Follow-mode temporary mouse-drag offset & zoom
  let followYawOffset = 0;
  let followPitchOffset = 0;
  let followDistanceScale = 1.0;

  // Orbit-mode spherical angles & distance
  let orbitYaw = 0;
  let orbitPitch = 0.34;
  let orbitDistance = 16.0;

  // Pointer drag tracking
  let isPointerDragging = false;
  let activePointerId = null;
  let lastPointerX = 0;
  let lastPointerY = 0;

  // Scratch vectors (zero GC allocations in update loop)
  const scratchCamDir = new THREE.Vector3();
  const scratchCamRight = new THREE.Vector3();
  const scratchMoveDir = new THREE.Vector3();
  const scratchOffset = new THREE.Vector3();

  // Input key state
  const keysDown = new Set();

  function setInputFrozen(frozen) {
    inputFrozen = Boolean(frozen);
    if (inputFrozen) {
      keysDown.clear();
      spaceHeld = false;
      spaceHoldInitiatedJump = false;
      manualStowLock = false;
      if (isGrounded) {
        velocity.x = 0;
        velocity.z = 0;
      }
    }
  }

  function isForwardHeld() {
    return !inputFrozen && (keysDown.has('KeyW') || keysDown.has('ArrowUp'));
  }
  function isBackwardHeld() {
    return !inputFrozen && (keysDown.has('KeyS') || keysDown.has('ArrowDown'));
  }
  function isLeftHeld() {
    return !inputFrozen && (keysDown.has('KeyA') || keysDown.has('ArrowLeft'));
  }
  function isRightHeld() {
    return !inputFrozen && (keysDown.has('KeyD') || keysDown.has('ArrowRight'));
  }
  function isShiftHeld() {
    return !inputFrozen && (keysDown.has('ShiftLeft') || keysDown.has('ShiftRight'));
  }

  function deployGlider(fromAutoHold) {
    if (isGliding) return;
    isGliding = true;
    isGrounded = false;
    manualStowLock = false;

    // Crisp glider catch with realistic downward weight
    velocity.y = Math.max(velocity.y, fromAutoHold ? -3.4 : -4.2);

    // Ensure healthy forward glide momentum in facing direction
    const horizSpeed = Math.hypot(velocity.x, velocity.z);
    const minDeploySpeed = 19.5;
    if (horizSpeed < minDeploySpeed) {
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      velocity.x = fx * minDeploySpeed;
      velocity.z = fz * minDeploySpeed;
    }
  }

  function handleSpacePress() {
    if (inputFrozen) return;
    spaceHeld = true;

    if (isGrounded || coyoteTimer > 0) {
      // Jump!
      velocity.y = JUMP_VELOCITY;
      isGrounded = false;
      isGliding = false;
      coyoteTimer = 0;
      airTime = 0;
      spaceHoldInitiatedJump = true;
      manualStowLock = false;
      return;
    }

    // Airborne toggle: deploy if not gliding, stow to dive if already gliding
    if (!isGliding) {
      deployGlider(false);
      spaceHoldInitiatedJump = false;
    } else {
      isGliding = false;
      manualStowLock = true;
    }
  }

  function setCameraMode(mode) {
    if (mode !== 'follow' && mode !== 'orbit') {
      return cameraMode;
    }
    if (mode === cameraMode) {
      return cameraMode;
    }

    if (mode === 'orbit') {
      // Seamlessly inherit current camera orientation around player
      scratchOffset.subVectors(currentCamPos, currentLookTarget);
      const dist = clamp(scratchOffset.length(), ORBIT_MIN_DIST, ORBIT_MAX_DIST);
      orbitDistance = dist;
      const horiz = Math.hypot(scratchOffset.x, scratchOffset.z);
      orbitYaw = Math.atan2(scratchOffset.x, scratchOffset.z);
      orbitPitch = clamp(Math.atan2(scratchOffset.y, Math.max(horiz, 0.001)), ORBIT_MIN_PITCH, ORBIT_MAX_PITCH);
    } else {
      followYawOffset = 0;
      followPitchOffset = 0;
    }

    cameraMode = mode;
    return cameraMode;
  }

  function toggleCameraMode() {
    return setCameraMode(cameraMode === 'follow' ? 'orbit' : 'follow');
  }

  function snapCameraBehindPlayer() {
    const behindX = Math.sin(yaw);
    const behindZ = Math.cos(yaw);
    const dist = 12.0 * followDistanceScale;

    currentLookTarget.set(position.x, position.y + 1.85, position.z);
    currentCamPos.set(
      position.x + behindX * dist,
      position.y + 4.5,
      position.z + behindZ * dist
    );
    clampCameraToWorld(currentCamPos, currentLookTarget, position.y);

    orbitYaw = yaw;
    orbitPitch = 0.34;
    orbitDistance = 16.0;
    followYawOffset = 0;
    followPitchOffset = 0;

    if (camera) {
      camera.position.copy(currentCamPos);
      camera.lookAt(currentLookTarget);
      if (typeof camera.fov === 'number' && Math.abs(camera.fov - baseFov) > 0.01) {
        camera.fov = baseFov;
        currentFov = baseFov;
        camera.updateProjectionMatrix();
      }
    }
  }

  function resetPosition() {
    const sx = SPAWN_POINT ? SPAWN_POINT.x : 16;
    const sz = SPAWN_POINT ? SPAWN_POINT.z : 88;
    const terrainY = getTerrainHeight(sx, sz);
    const sy = SPAWN_POINT ? Math.max(SPAWN_POINT.y, terrainY) : Math.max(terrainY, SEA_LEVEL + 1);

    position.set(sx, sy, sz);
    velocity.set(0, 0, 0);

    // Face down the overlook road toward Cresthaven Harbor, pier, lighthouse & sea
    const lookDx = (TOWN_LAYOUT ? TOWN_LAYOUT.center.x : 0) - sx;
    const lookDz = (TOWN_LAYOUT ? TOWN_LAYOUT.center.z : 0) - sz;
    yaw = Math.hypot(lookDx, lookDz) > 0.5 ? Math.atan2(-lookDx, -lookDz) : 0;

    isGrounded = true;
    isGliding = false;
    isBoosting = false;
    boostEnergy = BOOST_MAX;
    boostExhausted = false;
    coyoteTimer = COYOTE_TIME;
    airTime = 0;
    landingSquash = 0;
    cameraLandDip = 0;
    spaceHoldInitiatedJump = false;
    manualStowLock = false;

    const support = getSupportSurface(position.x, position.z, position.y, STEP_UP_HEIGHT);
    currentSupportType = support.type;
    if (support.type === 'sky' || support.type === 'pier' || support.type === 'terrain') {
      position.y = support.height;
      currentIsland = getZoneNameAt(
        position.x,
        position.z,
        position.y,
        true,
        support.type,
        support.island
      );
    } else {
      position.y = Math.max(sy, SEA_LEVEL + 1.5);
      isGrounded = false;
      isGliding = true;
      currentIsland = 'Open Skies';
    }

    maxAltitudeReached = Math.max(maxAltitudeReached, position.y - SEA_LEVEL);

    deployAmount = isGliding ? 1 : 0;
    bankAngle = 0;
    pitchAngle = 0;
    groundSlopePitch = 0;
    groundSlopeRoll = 0;
    boostVisual = 0;

    group.position.copy(position);
    group.rotation.set(0, yaw, 0);
    trails.clear();
    snapCameraBehindPlayer();
  }

  // =========================================================================
  // Event Listeners
  // =========================================================================
  const SCROLL_PREVENT_CODES = new Set([
    'Space',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
  ]);

  function onKeyDown(e) {
    if (
      isEditableElement(e.target) ||
      (typeof document !== 'undefined' && isEditableElement(document.activeElement))
    ) {
      return;
    }

    if (SCROLL_PREVENT_CODES.has(e.code)) {
      e.preventDefault();
    }

    if (e.code === 'KeyC' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
      toggleCameraMode();
      return;
    }

    if (e.code === 'Space') {
      if (!e.repeat && !keysDown.has('Space')) {
        keysDown.add('Space');
        handleSpacePress();
      }
      return;
    }

    keysDown.add(e.code);
  }

  function onKeyUp(e) {
    keysDown.delete(e.code);
    if (e.code === 'Space') {
      spaceHeld = false;
      spaceHoldInitiatedJump = false;
      manualStowLock = false;
    }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      if (!isShiftHeld()) {
        boostExhausted = false;
      }
    }
  }

  function onWindowBlur() {
    keysDown.clear();
    spaceHeld = false;
    spaceHoldInitiatedJump = false;
    manualStowLock = false;
    boostExhausted = false;
    isPointerDragging = false;
    activePointerId = null;
  }

  function onPointerDown(e) {
    // Allow left mouse button or touch/pen drag
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    isPointerDragging = true;
    activePointerId = e.pointerId;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    if (domElement && typeof domElement.setPointerCapture === 'function') {
      try {
        domElement.setPointerCapture(e.pointerId);
      } catch (_) {
        // Ignore capture failures on detached/synthetic events
      }
    }
  }

  function onPointerMove(e) {
    if (!isPointerDragging || (activePointerId !== null && e.pointerId !== activePointerId)) {
      return;
    }
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;

    const sensitivity = 0.0055;
    if (cameraMode === 'orbit') {
      orbitYaw -= dx * sensitivity;
      orbitPitch = clamp(orbitPitch + dy * sensitivity, ORBIT_MIN_PITCH, ORBIT_MAX_PITCH);
    } else {
      followYawOffset = wrapAngle(followYawOffset - dx * sensitivity);
      followPitchOffset = clamp(followPitchOffset + dy * sensitivity * 0.65, -0.35, 0.55);
    }
  }

  function onPointerUp(e) {
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    isPointerDragging = false;
    activePointerId = null;
    if (domElement && typeof domElement.releasePointerCapture === 'function') {
      try {
        domElement.releasePointerCapture(e.pointerId);
      } catch (_) {
        // Ignore
      }
    }
  }

  function onWheel(e) {
    e.preventDefault();
    const delta = clamp(e.deltaY, -120, 120) * 0.015;
    if (cameraMode === 'orbit') {
      orbitDistance = clamp(orbitDistance + delta, ORBIT_MIN_DIST, ORBIT_MAX_DIST);
    } else {
      followDistanceScale = clamp(followDistanceScale + delta * 0.035, 0.72, 1.55);
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
  }

  if (domElement) {
    domElement.addEventListener('pointerdown', onPointerDown);
    domElement.addEventListener('pointermove', onPointerMove);
    domElement.addEventListener('pointerup', onPointerUp);
    domElement.addEventListener('pointercancel', onPointerUp);
    domElement.addEventListener('wheel', onWheel, { passive: false });
  }

  // =========================================================================
  // Physics Substep
  // =========================================================================
  function triggerLandingImpact(impactVy) {
    const impact = clamp((-impactVy - 5.5) / 22.0, 0, 1);
    if (impact > 0.05) {
      landingSquash = Math.max(landingSquash, 0.24 + impact * 0.42);
      cameraLandDip = Math.max(cameraLandDip, 0.14 + impact * 0.24);
      landingDust.emit(position.x, position.y, position.z, 0.7 + impact * 0.8);
    }
  }

  function stepPhysics(dt, externalWind) {
    const forwardIn = (isForwardHeld() ? 1 : 0) - (isBackwardHeld() ? 1 : 0);
    const strafeIn = (isRightHeld() ? 1 : 0) - (isLeftHeld() ? 1 : 0);
    const shiftHeld = isShiftHeld();

    // Update coyote timer & airborne clock
    if (isGrounded) {
      coyoteTimer = COYOTE_TIME;
      airTime = 0;
    } else {
      coyoteTimer = Math.max(0, coyoteTimer - dt);
      airTime += dt;
    }

    // Auto-deploy glider if holding Space past jump apex or while falling off a cliff
    if (!isGrounded && !isGliding && spaceHeld && !manualStowLock) {
      const passedJumpApex = !spaceHoldInitiatedJump || (airTime > 0.22 && velocity.y <= 1.2);
      if (passedJumpApex && velocity.y <= 1.2) {
        deployGlider(true);
      }
    }

    // Boost energy hysteresis recovery
    if (boostExhausted && boostEnergy >= 10.0) {
      boostExhausted = false;
    }

    const prevY = position.y;
    const prevVy = velocity.y;
    isBoosting = false;

    if (isGrounded) {
      // Camera-relative horizontal movement on the ground (crisp, planted, zero icy slide)
      if (camera) {
        camera.getWorldDirection(scratchCamDir);
        scratchCamDir.y = 0;
        if (scratchCamDir.lengthSq() < 1e-5) {
          scratchCamDir.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        } else {
          scratchCamDir.normalize();
        }
      } else {
        scratchCamDir.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      }
      scratchCamRight.crossVectors(scratchCamDir, UP).normalize();

      scratchMoveDir
        .set(0, 0, 0)
        .addScaledVector(scratchCamDir, forwardIn)
        .addScaledVector(scratchCamRight, strafeIn);

      const moveLen = scratchMoveDir.length();
      const hasMoveInput = moveLen > 0.01;
      if (hasMoveInput) {
        scratchMoveDir.divideScalar(moveLen);
      }

      const canSprint = shiftHeld && hasMoveInput && !boostExhausted && boostEnergy > 0.5;
      if (canSprint) {
        isBoosting = true;
        boostEnergy = Math.max(0, boostEnergy - BOOST_DRAIN_GROUND * dt);
        if (boostEnergy <= 0.01) {
          boostExhausted = true;
        }
      } else {
        boostEnergy = Math.min(BOOST_MAX, boostEnergy + BOOST_REGEN_GROUND * dt);
      }

      // Subtle uphill weight resistance so slopes feel tangible without sluggishness
      let slopeFactor = 1.0;
      if (hasMoveInput) {
        const n = getTerrainNormal(position.x, position.z, 0.7);
        const uphill = -(n.x * scratchMoveDir.x + n.z * scratchMoveDir.z);
        if (uphill > 0.05) {
          slopeFactor = clamp(1.0 - uphill * 0.28, 0.76, 1.0);
        }
      }

      const targetSpeed = (canSprint ? GROUND_SPRINT_SPEED : GROUND_RUN_SPEED) * slopeFactor;
      const targetVx = hasMoveInput ? scratchMoveDir.x * targetSpeed : 0;
      const targetVz = hasMoveInput ? scratchMoveDir.z * targetSpeed : 0;

      if (!hasMoveInput) {
        // Ultra-crisp heavy brake with instant zero-drift snap
        const horizSpd = Math.hypot(velocity.x, velocity.z);
        const brakeDelta = GROUND_DECEL * dt;
        if (horizSpd <= Math.max(brakeDelta, GROUND_STOP_SNAP)) {
          velocity.x = 0;
          velocity.z = 0;
        } else {
          const nextSpd = horizSpd - brakeDelta;
          const ratio = nextSpd / horizSpd;
          velocity.x *= ratio;
          velocity.z *= ratio;
        }
      } else {
        // Crisp directional traction (instant redirect with punchy acceleration)
        const dvx = targetVx - velocity.x;
        const dvz = targetVz - velocity.z;
        const dvLen = Math.hypot(dvx, dvz);
        const maxDelta = GROUND_ACCEL * dt;
        if (dvLen <= maxDelta) {
          velocity.x = targetVx;
          velocity.z = targetVz;
        } else if (dvLen > 1e-5) {
          velocity.x += (dvx / dvLen) * maxDelta;
          velocity.z += (dvz / dvLen) * maxDelta;
        }
      }

      // Snappy facing turn toward input direction
      const horizSpeed = Math.hypot(velocity.x, velocity.z);
      if (horizSpeed > 0.35) {
        const targetYaw = Math.atan2(-velocity.x, -velocity.z);
        yaw = dampAngle(yaw, targetYaw, 18.0, dt);
      }

      smoothTurnInput = damp(smoothTurnInput, 0, 14.0, dt);
    } else if (isGliding) {
      // Firm, damped glider steering — stops rotating immediately when turn keys release
      const turnInput = (isLeftHeld() ? 1 : 0) - (isRightHeld() ? 1 : 0);
      const turnDamp = turnInput !== 0 ? 14.5 : 22.0;
      smoothTurnInput = damp(smoothTurnInput, turnInput, turnDamp, dt);
      if (turnInput === 0 && Math.abs(smoothTurnInput) < 0.025) {
        smoothTurnInput = 0;
      }
      yaw = wrapAngle(yaw + smoothTurnInput * GLIDE_TURN_SPEED * dt);

      const canAirBoost = shiftHeld && !boostExhausted && boostEnergy > 0.5;
      if (canAirBoost) {
        isBoosting = true;
        boostEnergy = Math.max(0, boostEnergy - BOOST_DRAIN_AIR * dt);
        if (boostEnergy <= 0.01) {
          boostExhausted = true;
        }
      } else {
        boostEnergy = Math.min(BOOST_MAX, boostEnergy + BOOST_REGEN_AIR * dt);
      }

      let targetForwardSpeed = GLIDE_BASE_SPEED;
      let targetVy = GLIDE_BASE_SINK;

      if (canAirBoost) {
        targetForwardSpeed = GLIDE_BOOST_SPEED;
        targetVy = forwardIn > 0 ? GLIDE_BOOST_CLIMB * 0.72 : GLIDE_BOOST_CLIMB;
        if (forwardIn < 0) {
          targetVy = GLIDE_BOOST_CLIMB + 1.4;
          targetForwardSpeed = GLIDE_BOOST_SPEED * 0.86;
        }
      } else if (forwardIn > 0) {
        // Weighted dive for crisp speed gain
        targetForwardSpeed = GLIDE_FAST_SPEED;
        targetVy = GLIDE_DIVE_SINK;
      } else if (forwardIn < 0) {
        // Controlled flare for pinpoint harbor / sky-island landings
        targetForwardSpeed = GLIDE_FLARE_SPEED;
        targetVy = GLIDE_FLARE_SINK;
      }

      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);

      // Subtle atmospheric weather wind & turbulence nudge (never fights control harshly)
      const windX = externalWind && Number.isFinite(externalWind.x) ? externalWind.x * 0.34 : 0;
      const windY = externalWind && Number.isFinite(externalWind.y) ? externalWind.y * 0.28 : 0;
      const windZ = externalWind && Number.isFinite(externalWind.z) ? externalWind.z * 0.34 : 0;

      const targetVx = fx * targetForwardSpeed + windX;
      const targetVz = fz * targetForwardSpeed + windZ;

      velocity.x = damp(velocity.x, targetVx, canAirBoost ? 7.8 : 6.4, dt);
      velocity.z = damp(velocity.z, targetVz, canAirBoost ? 7.8 : 6.4, dt);
      velocity.y = damp(velocity.y, targetVy + windY, canAirBoost ? 7.5 : 5.8, dt);
    } else {
      // Weighty airborne jump / freefall arc (glider stowed)
      boostEnergy = Math.min(BOOST_MAX, boostEnergy + BOOST_REGEN_AIR * 0.65 * dt);

      if (camera) {
        camera.getWorldDirection(scratchCamDir);
        scratchCamDir.y = 0;
        if (scratchCamDir.lengthSq() < 1e-5) {
          scratchCamDir.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        } else {
          scratchCamDir.normalize();
        }
      } else {
        scratchCamDir.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      }
      scratchCamRight.crossVectors(scratchCamDir, UP).normalize();

      scratchMoveDir
        .set(0, 0, 0)
        .addScaledVector(scratchCamDir, forwardIn)
        .addScaledVector(scratchCamRight, strafeIn);

      const moveLen = scratchMoveDir.length();
      if (moveLen > 0.01) {
        scratchMoveDir.divideScalar(moveLen);
        const airTargetSpeed = shiftHeld ? 16.5 : 13.0;
        velocity.x = damp(velocity.x, scratchMoveDir.x * airTargetSpeed, 4.2, dt);
        velocity.z = damp(velocity.z, scratchMoveDir.z * airTargetSpeed, 4.2, dt);
        const targetYaw = Math.atan2(-scratchMoveDir.x, -scratchMoveDir.z);
        yaw = dampAngle(yaw, targetYaw, 8.0, dt);
      }

      velocity.y = Math.max(MAX_FALL_SPEED, velocity.y - GRAVITY * dt);
      smoothTurnInput = damp(smoothTurnInput, 0, 10.0, dt);
    }

    // Soft radial archipelago boundary (~365..395u for expanded 220u island)
    const radialDist = Math.hypot(position.x, position.z);
    if (radialDist > SOFT_BOUNDARY_RADIUS) {
      const excess = radialDist - SOFT_BOUNDARY_RADIUS;
      const inX = -position.x / radialDist;
      const inZ = -position.z / radialDist;
      const pushStrength = clamp(excess / 18.0, 0, 2.5);

      velocity.x += inX * (18.0 * pushStrength) * dt;
      velocity.z += inZ * (18.0 * pushStrength) * dt;

      const inwardYaw = Math.atan2(-inX, -inZ);
      yaw = dampAngle(yaw, inwardYaw, 1.8 * pushStrength, dt);
    }

    // Integrate position
    position.x += velocity.x * dt;
    position.y += velocity.y * dt;
    position.z += velocity.z * dt;

    // Solid building & lighthouse wall collisions in Cresthaven Harbor
    const lh = TOWN_LAYOUT ? TOWN_LAYOUT.lighthouse : null;
    const lhMaxY = lh ? (lh.baseY || 9) + lh.height + 2 : 34;
    if (position.y < lhMaxY) {
      const nearLighthouse = lh && Math.hypot(position.x - lh.x, position.z - lh.z) < lh.radius + 3;
      if (nearLighthouse || position.y < 14.5) {
        const col = resolveTownCollisions(position.x, position.z, 0.72);
        if (col.collided) {
          position.x = col.x;
          position.z = col.z;
          if (isGrounded) {
            velocity.x *= 0.65;
            velocity.z *= 0.65;
          }
        }
      }
    }

    // Hard safety cap on radial distance
    const postRadial = Math.hypot(position.x, position.z);
    if (postRadial > HARD_BOUNDARY_RADIUS) {
      const scale = HARD_BOUNDARY_RADIUS / postRadial;
      position.x *= scale;
      position.z *= scale;
    }

    // Gentle sky-island underside body deflection
    if (!isGrounded) {
      for (let i = 0; i < SKY_ISLANDS.length; i++) {
        const isl = SKY_ISLANDS[i];
        if (position.y < isl.y - 1.6 && position.y > isl.y - isl.thickness) {
          const dx = position.x - isl.x;
          const dz = position.z - isl.z;
          const dist = Math.hypot(dx, dz);
          const depthFrac = clamp((isl.y - position.y) / Math.max(isl.thickness, 1), 0, 1);
          const bodyRadius = isl.radius * 0.78 * (1 - depthFrac * 0.72);
          if (dist < bodyRadius) {
            const nx = dist > 0.001 ? dx / dist : 1;
            const nz = dist > 0.001 ? dz / dist : 0;
            position.x = isl.x + nx * bodyRadius;
            position.z = isl.z + nz * bodyRadius;
            const outwardDot = velocity.x * nx + velocity.z * nz;
            if (outwardDot < 6.0) {
              velocity.x += nx * (6.0 - outwardDot);
              velocity.z += nz * (6.0 - outwardDot);
            }
          }
        }
      }
    }

    // Surface support resolution (4 sky islands, Cresthaven Pier, main terrain, ocean)
    const queryY = Math.max(prevY, position.y);
    const support = getSupportSurface(position.x, position.z, queryY, STEP_UP_HEIGHT);
    const isSolidSupport =
      support.type === 'sky' || support.type === 'pier' || support.type === 'terrain';

    if (isGrounded) {
      if (!isSolidSupport) {
        isGrounded = false;
        coyoteTimer = 0;
      } else {
        const heightDelta = support.height - position.y;
        if (heightDelta >= -1.25 && heightDelta <= STEP_UP_HEIGHT) {
          position.y = support.height;
          velocity.y = 0;
          isGrounded = true;
          isGliding = false;
        } else if (heightDelta < -1.25) {
          isGrounded = false;
          coyoteTimer = COYOTE_TIME;
        } else {
          position.y = support.height;
          velocity.y = 0;
        }
      }
    } else {
      if (isSolidSupport) {
        const landedOnSurface =
          velocity.y <= 0 &&
          position.y <= support.height + 0.16 &&
          prevY >= support.height - STEP_UP_HEIGHT;

        if (landedOnSurface) {
          position.y = support.height;
          velocity.y = 0;
          isGrounded = true;
          isGliding = false;
          coyoteTimer = COYOTE_TIME;
          airTime = 0;
          triggerLandingImpact(prevVy);
        } else if (support.type === 'terrain' && position.y < support.height) {
          position.y = support.height;
          if (velocity.y < 0) velocity.y = 0;
          if (velocity.y <= 0.5) {
            isGrounded = true;
            isGliding = false;
            triggerLandingImpact(prevVy);
          }
        }
      }
    }

    // Water skimming & wind updraft safety (skip if standing on Cresthaven Pier!)
    const isOverWater =
      support.type === 'water' ||
      (!isGrounded &&
        getTerrainHeight(position.x, position.z) < SEA_LEVEL &&
        support.type !== 'sky' &&
        support.type !== 'pier');
    if (isOverWater && position.y <= SEA_LEVEL + WATER_SKIM_HEIGHT) {
      position.y = SEA_LEVEL + WATER_SKIM_HEIGHT;
      velocity.y = Math.max(velocity.y, WATER_UPDRAFT_VY);
      isGrounded = false;
      isGliding = true;
      manualStowLock = false;

      const horizSpeed = Math.hypot(velocity.x, velocity.z);
      if (horizSpeed < 20.0) {
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        velocity.x = fx * 20.0;
        velocity.z = fz * 20.0;
      }
      boostEnergy = Math.max(boostEnergy, 28.0);
      boostExhausted = false;
    }

    if (position.y < SEA_LEVEL + WATER_SKIM_HEIGHT && support.type === 'water') {
      position.y = SEA_LEVEL + WATER_SKIM_HEIGHT;
    }

    // Resolve live zone name & exploration milestones
    currentSupportType = support.type;
    currentIsland = getZoneNameAt(
      position.x,
      position.z,
      position.y,
      isGrounded,
      support.type,
      support.island
    );

    const alt = position.y - SEA_LEVEL;
    if (alt > maxAltitudeReached) {
      maxAltitudeReached = alt;
    }
    if (isGrounded && support.type === 'sky' && support.island) {
      if (!visitedSkyIslandsSet.has(support.island.id)) {
        visitedSkyIslandsSet.add(support.island.id);
        visitedSkyIslandsArray.push(support.island.id);
      }
    }
    if (lh && !visitedLighthouse) {
      const distLh = Math.hypot(position.x - lh.x, position.z - lh.z);
      if (distLh <= 22.0) {
        visitedLighthouse = true;
      }
    }
  }

  // =========================================================================
  // Visual Rig Animation
  // =========================================================================
  function updateVisuals(dt, t) {
    const horizSpeed = Math.hypot(velocity.x, velocity.z);
    const forwardIn = (isForwardHeld() ? 1 : 0) - (isBackwardHeld() ? 1 : 0);

    // Smoothly deploy / fold glider wings
    const targetDeploy = isGliding ? 1.0 : 0.0;
    deployAmount = damp(deployAmount, targetDeploy, isGliding ? 10.5 : 8.5, dt);

    // Smooth boost glow intensity
    const targetBoostVis = isBoosting ? 1.0 : isGliding && horizSpeed > 26 ? 0.25 : 0.0;
    boostVisual = damp(boostVisual, targetBoostVis, 10.0, dt);

    // Terrain slope alignment when grounded
    let targetSlopePitch = 0;
    let targetSlopeRoll = 0;
    if (isGrounded) {
      const skyHit = getSkyIslandSurfaceAt(position.x, position.z);
      if (!skyHit || Math.abs(position.y - skyHit.height) > 2.5) {
        const n = getTerrainNormal(position.x, position.z);
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        const rx = Math.cos(yaw);
        const rz = -Math.sin(yaw);
        // Project terrain normal onto character forward and right axes
        const forwardDot = n.x * fx + n.z * fz;
        const rightDot = n.x * rx + n.z * rz;
        targetSlopePitch = clamp(Math.asin(clamp(forwardDot, -0.5, 0.5)), -0.36, 0.36);
        targetSlopeRoll = clamp(-Math.asin(clamp(rightDot, -0.5, 0.5)), -0.36, 0.36);
      }
    }
    groundSlopePitch = damp(groundSlopePitch, targetSlopePitch, 9.0, dt);
    groundSlopeRoll = damp(groundSlopeRoll, targetSlopeRoll, 9.0, dt);

    // Flight banking & pitch attitude
    let targetBank = 0;
    let targetPitch = 0;
    if (isGliding) {
      targetBank = clamp(smoothTurnInput * 0.56, -0.62, 0.62);
      const climbPitch = clamp(velocity.y * 0.026, -0.28, 0.34);
      targetPitch = climbPitch - forwardIn * 0.08 + (isBoosting ? 0.1 : 0);
    } else if (!isGrounded) {
      targetPitch = clamp(velocity.y * 0.014, -0.22, 0.18);
      targetBank = 0;
    } else {
      // Subtle forward run lean
      targetPitch = -clamp(horizSpeed / GROUND_SPRINT_SPEED, 0, 1) * 0.14;
      targetBank = 0;
    }

    bankAngle = damp(bankAngle, targetBank, 11.5, dt);
    pitchAngle = damp(pitchAngle, targetPitch, 11.5, dt);
    landingSquash = damp(landingSquash, 0, 12.5, dt);
    if (landingSquash < 0.004) landingSquash = 0;

    // Apply transform to root & visual container (with subtle squash-and-stretch on firm landings)
    group.position.copy(position);
    group.rotation.set(0, yaw, 0);

    const squashY = 1 - landingSquash * 0.24;
    const squashXZ = 1 + landingSquash * 0.14;
    rig.visualRoot.scale.set(squashXZ, squashY, squashXZ);
    rig.visualRoot.rotation.order = 'YXZ';
    rig.visualRoot.rotation.x = lerp(groundSlopePitch + pitchAngle, pitchAngle, deployAmount);
    rig.visualRoot.rotation.z = lerp(groundSlopeRoll, bankAngle, deployAmount);

    // Glider unfolding animation (0 = tucked sleekly on back, 1 = wide wings overhead)
    rig.gliderRoot.position.set(
      0,
      lerp(1.22, 2.08, deployAmount),
      lerp(0.36, -0.06, deployAmount)
    );
    rig.gliderRoot.rotation.x = lerp(1.32, 0.05, deployAmount);
    const gliderScale = lerp(0.42, 1.0, deployAmount);
    rig.gliderRoot.scale.set(gliderScale, gliderScale, gliderScale);

    // Wings sweep & dihedral fold (+Y on left, -Y on right sweeps both wingtips backward toward +Z)
    const wingSweep = lerp(1.08, 0.0, deployAmount);
    const wingDihedral = lerp(-0.35, 0.07, deployAmount);
    const wingFlex = isGliding ? Math.sin(t * (isBoosting ? 18 : 6)) * (isBoosting ? 0.04 : 0.015) : 0;

    rig.leftWingPivot.rotation.order = 'YXZ';
    rig.rightWingPivot.rotation.order = 'YXZ';
    rig.leftWingPivot.rotation.set(0, wingSweep, -(wingDihedral + wingFlex));
    rig.rightWingPivot.rotation.set(0, -wingSweep, wingDihedral + wingFlex);

    // Trapeze hangs down cleanly only when deployed
    rig.trapezeGroup.scale.setScalar(lerp(0.15, 1.0, deployAmount));
    rig.trapezeGroup.rotation.x = lerp(-1.1, 0.0, deployAmount);

    // Explorer limbs & body pose
    if (isGrounded && horizSpeed > 0.35) {
      walkCycle += dt * (4.5 + horizSpeed * 0.45);
      const strideAmp = clamp(horizSpeed / GROUND_RUN_SPEED, 0, 1.35) * 0.62;
      const swing = Math.sin(walkCycle) * strideAmp;
      rig.leftLeg.rotation.x = swing;
      rig.rightLeg.rotation.x = -swing;
      rig.leftArm.rotation.x = -swing * 0.78;
      rig.rightArm.rotation.x = swing * 0.78;
      rig.leftArm.rotation.z = 0.08;
      rig.rightArm.rotation.z = -0.08;
      rig.bodyRoot.position.y = Math.abs(Math.sin(walkCycle)) * 0.07 * Math.min(1, horizSpeed / 8);
      rig.bodyRoot.rotation.x = 0;
    } else if (deployAmount > 0.25) {
      // Gliding pose: body leans slightly forward, legs stream back (-X rot), hands reach up & forward (+X rot) to control bar
      const g = deployAmount;
      rig.bodyRoot.position.y = lerp(0, 0.08, g);
      rig.bodyRoot.rotation.x = lerp(0, -0.22, g);
      rig.leftLeg.rotation.x = damp(rig.leftLeg.rotation.x, -0.44 + Math.sin(t * 4) * 0.05, 8, dt);
      rig.rightLeg.rotation.x = damp(rig.rightLeg.rotation.x, -0.34 - Math.sin(t * 4) * 0.05, 8, dt);
      rig.leftArm.rotation.x = damp(rig.leftArm.rotation.x, 2.48, 10, dt);
      rig.rightArm.rotation.x = damp(rig.rightArm.rotation.x, 2.48, 10, dt);
      rig.leftArm.rotation.z = damp(rig.leftArm.rotation.z, 0.22, 10, dt);
      rig.rightArm.rotation.z = damp(rig.rightArm.rotation.z, -0.22, 10, dt);
    } else {
      // Idle or jump pose
      const jumpLeg = isGrounded ? 0 : clamp(velocity.y * 0.03, -0.45, 0.35);
      const idleBreath = isGrounded ? Math.sin(t * 2.05) * 0.018 : 0;
      const idleSway = isGrounded ? Math.sin(t * 1.35) * 0.025 : 0;
      rig.leftLeg.rotation.x = damp(rig.leftLeg.rotation.x, jumpLeg, 10, dt);
      rig.rightLeg.rotation.x = damp(rig.rightLeg.rotation.x, -jumpLeg * 0.5, 10, dt);
      rig.leftArm.rotation.x = damp(rig.leftArm.rotation.x, isGrounded ? idleSway * 0.4 : 0.45, 10, dt);
      rig.rightArm.rotation.x = damp(rig.rightArm.rotation.x, isGrounded ? -idleSway * 0.4 : 0.45, 10, dt);
      rig.leftArm.rotation.z = damp(rig.leftArm.rotation.z, isGrounded ? 0.08 + idleSway : 0.32, 10, dt);
      rig.rightArm.rotation.z = damp(rig.rightArm.rotation.z, isGrounded ? -0.08 - idleSway : -0.32, 10, dt);
      rig.bodyRoot.position.y = damp(rig.bodyRoot.position.y, idleBreath, 10, dt);
      rig.bodyRoot.rotation.x = damp(rig.bodyRoot.rotation.x, 0, 10, dt);
    }

    // Flowing scarf drapes down at rest (+X rot) and streams horizontally backward at high airspeed
    const speedNorm = clamp(Math.hypot(velocity.x, velocity.y, velocity.z) / 34.0, 0, 1.2);
    const waveFreq = 5.5 + speedNorm * 14.0;
    const waveAmp = 0.08 + speedNorm * 0.24;
    rig.scarfSeg1Pivot.rotation.x = lerp(0.85, -0.06, speedNorm) + Math.sin(t * waveFreq) * waveAmp;
    rig.scarfSeg1Pivot.rotation.y = Math.sin(t * waveFreq * 0.7) * 0.14 - smoothTurnInput * 0.25;
    rig.scarfSeg2Pivot.rotation.x = Math.sin(t * waveFreq - 1.1) * (waveAmp * 1.35);
    rig.scarfSeg2Pivot.rotation.y = Math.cos(t * waveFreq * 0.75) * 0.18;

    // Energy core & wingtip boost exhausts
    const energyFrac = boostEnergy / BOOST_MAX;
    rig.coreMat.emissiveIntensity = isBoosting ? 2.4 : 0.35 + energyFrac * 0.9;
    rig.coreMat.color.setHex(energyFrac < 0.2 ? 0xff7b54 : 0x72efdd);

    const flicker = 0.88 + Math.sin(t * 18.0) * 0.08 + Math.sin(t * 31.0) * 0.04;
    const wingExhaustScale = boostVisual * deployAmount;
    rig.exhaustOuterMat.opacity = clamp(boostVisual * 0.62 * flicker, 0, 0.75);
    rig.exhaustInnerMat.opacity = clamp(boostVisual * 0.9 * flicker, 0, 0.95);

    const tipLen = 0.35 + wingExhaustScale * 1.35 * flicker;
    const tipRad = 0.4 + wingExhaustScale * 0.9;
    rig.leftExhaust.visible = wingExhaustScale > 0.03;
    rig.rightExhaust.visible = wingExhaustScale > 0.03;
    rig.leftExhaust.scale.set(tipRad, tipRad, tipLen);
    rig.rightExhaust.scale.set(tipRad, tipRad, tipLen);

    rig.packThruster.visible = isBoosting && boostVisual > 0.05;
    rig.packThruster.scale.set(
      0.5 + boostVisual * 0.7,
      0.5 + boostVisual * 0.7,
      0.4 + boostVisual * 1.25 * flicker
    );

    // Update world matrices before emitting world-space wingtip trails
    group.updateMatrixWorld(true);
    trails.update(dt, isGliding && deployAmount > 0.65, isBoosting, rig.leftExhaust, rig.rightExhaust);
  }

  // =========================================================================
  // Camera Update (Follow & Orbit + STRICT Terrain Clamping)
  // =========================================================================
  function updateCamera(dt) {
    if (!camera) return;

    const totalSpeed = Math.hypot(velocity.x, velocity.y, velocity.z);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);

    if (cameraMode === 'follow') {
      // Gently return temporary mouse-drag offset back behind player when moving
      if (!isPointerDragging && (totalSpeed > 1.2 || isGliding)) {
        followYawOffset = dampAngle(followYawOffset, 0, 2.2, dt);
        followPitchOffset = damp(followPitchOffset, 0, 2.2, dt);
      }

      const camYaw = yaw + followYawOffset;
      const behindX = Math.sin(camYaw);
      const behindZ = Math.cos(camYaw);

      const baseDist = isGliding ? (isBoosting ? 15.2 : 13.6) : 11.4;
      const dist = baseDist * followDistanceScale;
      const baseHeight = isGliding ? (isBoosting ? 4.1 : 4.7) : 4.2;
      const pitchLift = Math.sin(followPitchOffset) * dist * 0.75;

      const lead = isGliding ? 2.4 : 0.8;
      desiredLookTarget.set(
        position.x + fx * lead,
        position.y + (isGliding ? 1.95 : 1.75),
        position.z + fz * lead
      );

      desiredCamPos.set(
        position.x + behindX * dist,
        position.y + baseHeight + pitchLift,
        position.z + behindZ * dist
      );

      // Clamp desired target before damping AND clamp final position after damping
      clampCameraToWorld(desiredCamPos, desiredLookTarget, position.y);

      const posDamp = isGliding ? 6.5 : 8.5;
      const lookDamp = 11.0;
      currentCamPos.x = damp(currentCamPos.x, desiredCamPos.x, posDamp, dt);
      currentCamPos.y = damp(currentCamPos.y, desiredCamPos.y, posDamp, dt);
      currentCamPos.z = damp(currentCamPos.z, desiredCamPos.z, posDamp, dt);

      currentLookTarget.x = damp(currentLookTarget.x, desiredLookTarget.x, lookDamp, dt);
      currentLookTarget.y = damp(currentLookTarget.y, desiredLookTarget.y, lookDamp, dt);
      currentLookTarget.z = damp(currentLookTarget.z, desiredLookTarget.z, lookDamp, dt);
    } else {
      // Spherical orbit camera around player
      desiredLookTarget.set(position.x, position.y + 1.85, position.z);
      const cosP = Math.cos(orbitPitch);
      desiredCamPos.set(
        desiredLookTarget.x + Math.sin(orbitYaw) * cosP * orbitDistance,
        desiredLookTarget.y + Math.sin(orbitPitch) * orbitDistance,
        desiredLookTarget.z + Math.cos(orbitYaw) * cosP * orbitDistance
      );

      clampCameraToWorld(desiredCamPos, desiredLookTarget, position.y);

      currentCamPos.x = damp(currentCamPos.x, desiredCamPos.x, 12.0, dt);
      currentCamPos.y = damp(currentCamPos.y, desiredCamPos.y, 12.0, dt);
      currentCamPos.z = damp(currentCamPos.z, desiredCamPos.z, 12.0, dt);

      currentLookTarget.x = damp(currentLookTarget.x, desiredLookTarget.x, 14.0, dt);
      currentLookTarget.y = damp(currentLookTarget.y, desiredLookTarget.y, 14.0, dt);
      currentLookTarget.z = damp(currentLookTarget.z, desiredLookTarget.z, 14.0, dt);
    }

    // Subtle weighted landing camera settle dip
    cameraLandDip = damp(cameraLandDip, 0, 10.5, dt);
    if (cameraLandDip < 0.003) cameraLandDip = 0;
    currentCamPos.y -= cameraLandDip;

    // STRICT final terrain, ocean, and sky-island clamping in BOTH modes
    clampCameraToWorld(currentCamPos, currentLookTarget, position.y);

    camera.position.copy(currentCamPos);
    camera.lookAt(currentLookTarget);

    // Subtle speed FOV kick in follow mode (returns to baseFov in orbit mode)
    let targetFov = baseFov;
    if (cameraMode === 'follow') {
      const speedExtra = clamp((totalSpeed - 14.0) / 26.0, 0, 1) * 7.5;
      const boostExtra = isBoosting ? (isGliding ? 6.5 : 2.5) : 0;
      targetFov = baseFov + speedExtra + boostExtra;
    }
    currentFov = damp(currentFov, targetFov, 6.0, dt);
    if (typeof camera.fov === 'number' && Math.abs(camera.fov - currentFov) > 0.02) {
      camera.fov = currentFov;
      camera.updateProjectionMatrix();
    }
  }

  // Initialize cleanly at SPAWN_POINT
  resetPosition();

  function update(dt, elapsedTime, externalWind = null) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    internalTime += safeDt;
    const t = Number.isFinite(elapsedTime) ? elapsedTime : internalTime;

    if (safeDt > 0) {
      // Substep larger frames for rock-solid sky-island & pier landing detection
      const steps = safeDt > 0.025 ? 2 : 1;
      const subDt = safeDt / steps;
      for (let i = 0; i < steps; i++) {
        stepPhysics(subDt, externalWind);
      }
    }

    updateVisuals(safeDt, t);
    landingDust.update(safeDt);
    updateCamera(safeDt);
  }

  const cachedState = {
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    speed: 0,
    altitude: 0,
    isGrounded: true,
    isGliding: false,
    isBoosting: false,
    boostEnergy: BOOST_MAX,
    cameraMode: 'follow',
    currentIsland: 'Skycrest Main Island',
    supportType: 'terrain',
    isLandingImpact: false,
    landingImpactStrength: 0,
    maxAltitudeReached: 0,
    visitedSkyIslands: visitedSkyIslandsArray,
    visitedLighthouse: false,
  };

  function getState() {
    cachedState.position.x = position.x;
    cachedState.position.y = position.y;
    cachedState.position.z = position.z;
    cachedState.velocity.x = velocity.x;
    cachedState.velocity.y = velocity.y;
    cachedState.velocity.z = velocity.z;
    cachedState.speed = Math.hypot(velocity.x, velocity.y, velocity.z);
    cachedState.altitude = position.y - SEA_LEVEL;
    cachedState.isGrounded = isGrounded;
    cachedState.isGliding = isGliding;
    cachedState.isBoosting = isBoosting;
    cachedState.boostEnergy = boostEnergy;
    cachedState.cameraMode = cameraMode;
    cachedState.currentIsland = currentIsland;
    cachedState.supportType = currentSupportType;
    cachedState.isLandingImpact = landingSquash > 0.08;
    cachedState.landingImpactStrength = landingSquash;
    cachedState.maxAltitudeReached = maxAltitudeReached;
    cachedState.visitedLighthouse = visitedLighthouse;
    return cachedState;
  }

  function dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    }

    if (domElement) {
      domElement.removeEventListener('pointerdown', onPointerDown);
      domElement.removeEventListener('pointermove', onPointerMove);
      domElement.removeEventListener('pointerup', onPointerUp);
      domElement.removeEventListener('pointercancel', onPointerUp);
      domElement.removeEventListener('wheel', onWheel);
    }

    keysDown.clear();
    trails.dispose();
    landingDust.dispose();

    if (scene && group.parent === scene) {
      scene.remove(group);
    }

    for (let i = 0; i < rig.disposables.geometries.length; i++) {
      rig.disposables.geometries[i].dispose();
    }
    for (let i = 0; i < rig.disposables.materials.length; i++) {
      rig.disposables.materials[i].dispose();
    }
  }

  return {
    group,
    getState,
    setCameraMode,
    toggleCameraMode,
    setInputFrozen,
    resetPosition,
    update,
    dispose,
  };
}
