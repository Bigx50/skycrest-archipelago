import * as THREE from 'three';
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
  getCrystalLocations,
} from './terrain_math.js';

// Deterministic Mulberry32 PRNG for reproducible flora, boulders, and cloud placement.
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

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// ============================================================================
// Procedural Sky Dome (3-stop gradient + sun/moon glow + twinkling starfield)
// ============================================================================
function createSkyDome() {
  const geometry = new THREE.SphereGeometry(680, 44, 30);

  const uniforms = {
    uSkyTop: { value: new THREE.Color(SKY_PRESETS[0].skyTop) },
    uSkyHorizon: { value: new THREE.Color(SKY_PRESETS[0].skyHorizon) },
    uSkyBottom: { value: new THREE.Color(SKY_PRESETS[0].skyBottom) },
    uSunDir: { value: new THREE.Vector3(...SKY_PRESETS[0].sunPosition).normalize() },
    uSunColor: { value: new THREE.Color(SKY_PRESETS[0].sunColor) },
    uStarOpacity: { value: SKY_PRESETS[0].starOpacity },
    uTime: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyBottom;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uStarOpacity;
      uniform float uTime;

      varying vec3 vDir;

      float hash31(vec3 p) {
        p = fract(p * vec3(443.8975, 397.2973, 491.1871));
        p += dot(p, p.yxz + 19.19);
        return fract((p.x + p.y) * p.z);
      }

      vec3 hash33(vec3 p) {
        p = fract(p * vec3(443.897, 441.423, 437.195));
        p += dot(p, p.yzx + 19.19);
        return fract((p.xxy + p.yxx) * p.zyx);
      }

      float starLayer(vec3 dir, float scale, float threshold, float time) {
        vec3 p = dir * scale;
        vec3 cell = floor(p);
        vec3 local = fract(p) - 0.5;
        vec3 rnd = hash33(cell);
        if (rnd.x < threshold) return 0.0;

        vec3 offset = (rnd - 0.5) * 0.55;
        float dist = length(local - offset);
        float size = mix(0.055, 0.125, fract(rnd.y * 17.3));
        float core = smoothstep(size, 0.0, dist);
        float twinkle = 0.62 + 0.38 * sin(time * (1.7 + rnd.z * 3.1) + rnd.y * 62.8318);
        return core * core * twinkle;
      }

      void main() {
        vec3 dir = normalize(vDir);
        float y = dir.y;

        // Smooth 3-stop sky gradient
        vec3 col;
        if (y >= 0.0) {
          col = mix(uSkyHorizon, uSkyTop, pow(clamp(y, 0.0, 1.0), 0.52));
        } else {
          col = mix(uSkyHorizon, uSkyBottom, pow(clamp(-y, 0.0, 1.0), 0.45));
        }

        // Subtle atmospheric horizon band
        float horizonGlow = exp(-abs(y) * 8.5) * 0.14;
        col += uSkyHorizon * horizonGlow;

        // Sun / moon disc and atmospheric scattering halo
        vec3 sunDir = normalize(uSunDir);
        float sunDot = dot(dir, sunDir);
        float sunDisc = smoothstep(0.9978, 0.99915, sunDot);
        float sunInnerHalo = pow(max(sunDot, 0.0), 46.0) * 0.55;
        float sunOuterGlow = pow(max(sunDot, 0.0), 5.5) * 0.22;

        col += uSunColor * (sunOuterGlow + sunInnerHalo);
        col = mix(col, uSunColor * 1.45 + vec3(0.2), sunDisc);

        // Twinkling procedural starfield in upper hemisphere
        if (uStarOpacity > 0.005 && y > 0.01) {
          float s1 = starLayer(dir, 95.0, 0.968, uTime);
          float s2 = starLayer(dir + vec3(0.37, 0.11, 0.73), 165.0, 0.976, uTime * 1.25) * 0.7;
          float heightFade = smoothstep(0.02, 0.24, y);
          float sunMask = 1.0 - smoothstep(0.92, 0.995, sunDot);
          float starBright = (s1 + s2) * heightFade * sunMask * uStarOpacity;
          vec3 starTint = mix(vec3(0.78, 0.88, 1.0), vec3(1.0, 0.94, 0.82), hash31(floor(dir * 95.0)));
          col += starTint * starBright * 1.45;
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;

  return { mesh, uniforms };
}

// ============================================================================
// Main Island Terrain Mesh (Vertex-colored biomes + shadows)
// ============================================================================
function createMainTerrain() {
  const size = 380;
  const segments = 168;
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const posAttr = geometry.attributes.position;
  const count = posAttr.count;
  const colors = new Float32Array(count * 3);

  const cDeepBed = new THREE.Color(0x164c5c);
  const cShallowSand = new THREE.Color(0x88b4a0);
  const cBeachSand = new THREE.Color(0xe9d4a2);
  const cWarmMeadow = new THREE.Color(0x63b859);
  const cLushEmerald = new THREE.Color(0x409850);
  const cHighlandGrass = new THREE.Color(0x3a7f52);
  const cCliffStone = new THREE.Color(0x7c7a82);
  const cWarmCliff = new THREE.Color(0x8f857a);
  const cAlpineRock = new THREE.Color(0x848b99);
  const cSnow = new THREE.Color(0xf0f6fc);
  const tmpColor = new THREE.Color();
  const cliffColor = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getTerrainHeight(x, z);
    posAttr.setY(i, y);

    const normal = getTerrainNormal(x, z, 0.8);
    const slope = 1.0 - normal.y;
    const micro = noise2D(x * 0.065 + 4.2, z * 0.065 - 9.1);
    const patch = noise2D(x * 0.024 - 12.0, z * 0.024 + 7.5);

    if (y < -2.2) {
      const t = smoothstep(-10.5, -2.2, y);
      tmpColor.copy(cDeepBed).lerp(cShallowSand, t);
    } else if (y < 0.6) {
      const t = smoothstep(-2.2, 0.6, y);
      tmpColor.copy(cShallowSand).lerp(cBeachSand, t);
    } else if (y < 3.1) {
      const t = smoothstep(1.3, 3.1, y + micro * 0.45);
      tmpColor.copy(cBeachSand).lerp(cWarmMeadow, t);
    } else if (y < 12.5) {
      const t = smoothstep(3.1, 12.5, y);
      tmpColor.copy(cWarmMeadow).lerp(cLushEmerald, clamp(t + patch * 0.28, 0, 1));
    } else if (y < 21.5) {
      const t = smoothstep(12.5, 21.5, y);
      tmpColor.copy(cLushEmerald).lerp(cHighlandGrass, t);
    } else {
      const t = smoothstep(21.0, 26.0, y + micro * 0.9);
      tmpColor.copy(cHighlandGrass).lerp(cAlpineRock, t);
    }

    // Blend cliffstone on steeper slopes above shoreline
    if (y > 1.2) {
      const cliffFactor = smoothstep(0.16, 0.38, slope);
      cliffColor.copy(cCliffStone).lerp(cWarmCliff, 0.5 + 0.5 * patch);
      tmpColor.lerp(cliffColor, cliffFactor);
    }

    // Snow-dusted central summit
    if (y > 23.5) {
      const snowBlend =
        smoothstep(24.0, 28.5, y + micro * 1.4) * smoothstep(0.46, 0.14, slope);
      tmpColor.lerp(cSnow, clamp(snowBlend, 0, 1));
    }

    // Subtle organic luminance jitter
    const shade = 1.0 + micro * 0.045;
    colors[i * 3] = clamp(tmpColor.r * shade, 0, 1);
    colors[i * 3 + 1] = clamp(tmpColor.g * shade, 0, 1);
    colors[i * 3 + 2] = clamp(tmpColor.b * shade, 0, 1);
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.03,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'MainIslandTerrain';
  return mesh;
}

// ============================================================================
// Animated Stylized Ocean (Custom Shader with Shore Foam & Sun Shimmer)
// ============================================================================
function createOcean() {
  const size = 1350;
  const segments = 150;
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const posAttr = geometry.attributes.position;
  const terrainHeights = new Float32Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    terrainHeights[i] = getTerrainHeight(x, z);
  }
  geometry.setAttribute('aTerrainHeight', new THREE.BufferAttribute(terrainHeights, 1));

  const uniforms = {
    uTime: { value: 0 },
    uWaterColor: { value: new THREE.Color(SKY_PRESETS[0].waterColor) },
    uWaterDeepColor: { value: new THREE.Color(SKY_PRESETS[0].waterDeepColor) },
    uSunDir: { value: new THREE.Vector3(...SKY_PRESETS[0].sunPosition).normalize() },
    uSunColor: { value: new THREE.Color(SKY_PRESETS[0].sunColor) },
    uSkyHorizon: { value: new THREE.Color(SKY_PRESETS[0].skyHorizon) },
    uFogColor: { value: new THREE.Color(SKY_PRESETS[0].fogColor) },
    uFogNear: { value: SKY_PRESETS[0].fogNear },
    uFogFar: { value: SKY_PRESETS[0].fogFar },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: true,
    vertexShader: /* glsl */ `
      attribute float aTerrainHeight;

      uniform float uTime;

      varying vec3 vWorldPos;
      varying float vTerrainHeight;
      varying float vWaveHeight;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float depth = max(0.0, -aTerrainHeight);
        float shoreDamp = smoothstep(0.0, 4.5, depth);

        float w1 = sin(worldPos.x * 0.055 + uTime * 1.15) * cos(worldPos.z * 0.048 + uTime * 0.85);
        float w2 = sin((worldPos.x * 0.09 - worldPos.z * 0.08) + uTime * 1.55) * 0.5;
        float wave = (w1 * 0.24 + w2 * 0.14) * shoreDamp;

        worldPos.y += wave;
        vWorldPos = worldPos.xyz;
        vTerrainHeight = aTerrainHeight;
        vWaveHeight = wave;

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uWaterColor;
      uniform vec3 uWaterDeepColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyHorizon;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;

      varying vec3 vWorldPos;
      varying float vTerrainHeight;
      varying float vWaveHeight;

      void main() {
        float depth = -vTerrainHeight;
        if (depth < -0.35) discard;

        vec2 p = vWorldPos.xz;
        // Layered analytic wave normal for crisp sunlight shimmer
        float d1x = cos(p.x * 0.14 + uTime * 1.4 + p.y * 0.04) * 0.065;
        float d1z = sin(p.y * 0.15 - uTime * 1.15 + p.x * 0.05) * 0.065;
        float d2x = cos((p.x * 0.29 - p.y * 0.23) + uTime * 2.1) * 0.038;
        float d2z = -cos((p.x * 0.29 - p.y * 0.23) + uTime * 2.1) * 0.038;
        float d3x = sin(p.x * 0.55 + p.y * 0.42 - uTime * 2.7) * 0.02;
        float d3z = cos(p.y * 0.51 - p.x * 0.37 + uTime * 2.4) * 0.02;

        vec3 N = normalize(vec3(-(d1x + d2x + d3x), 1.0, -(d1z + d2z + d3z)));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        // Depth-tinted stylized ocean palette
        float deepT = smoothstep(0.2, 11.5, depth);
        vec3 shallowTint = mix(uWaterColor * 1.32 + vec3(0.05, 0.14, 0.12), uWaterColor, 0.45);
        vec3 waterBase = mix(shallowTint, uWaterDeepColor, deepT);

        // Subtle wave crest brightening
        waterBase += uWaterColor * (vWaveHeight * 0.22);

        // Fresnel sky reflection
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
        vec3 col = mix(waterBase, uSkyHorizon * 0.96, clamp(fresnel * 0.62, 0.0, 0.68));

        // Shimmering sun/moon specular highlights
        float specTight = pow(max(dot(N, H), 0.0), 110.0) * 1.35;
        float specBroad = pow(max(dot(N, H), 0.0), 18.0) * 0.24;
        col += uSunColor * (specTight + specBroad);

        // Animated shoreline foam ripples hugging beaches & coves
        float foamZone = 1.0 - smoothstep(0.0, 2.7, depth);
        float rippleWave = sin(depth * 7.2 - uTime * 2.6 + sin(p.x * 0.18 + p.y * 0.16) * 2.5);
        float foamBands = smoothstep(0.32, 0.85, rippleWave) * foamZone;
        float shoreEdge = 1.0 - smoothstep(-0.08, 0.65, depth);
        float foam = clamp(max(foamBands * 0.8, shoreEdge * 0.92), 0.0, 1.0);
        vec3 foamColor = mix(vec3(0.94, 0.98, 1.0), uSunColor * 0.45 + vec3(0.65), 0.35);
        col = mix(col, foamColor, foam * 0.88);

        // Distance fog matching scene.fog
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = smoothstep(uFogNear, uFogFar, dist);
        col = mix(col, uFogColor, fogFactor);

        // Soft edge feathering where water meets dry beach sand
        float edgeAlpha = smoothstep(-0.32, 0.22, depth);
        float alpha = mix(0.8, 0.97, clamp(deepT + fresnel * 0.35 + foam * 0.4, 0.0, 1.0)) * edgeAlpha;

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = SEA_LEVEL;
  mesh.name = 'ArchipelagoOcean';
  return { mesh, uniforms };
}

// ============================================================================
// Floating Sky Islands (Exact plateau match + craggy spire + glowing veins)
// ============================================================================
function createSkyIslands() {
  const group = new THREE.Group();
  group.name = 'SkyIslandsGroup';
  const animatedParts = [];

  const accentPalette = [0x5cf2ff, 0xffd059, 0xc982ff, 0xff75a0];

  SKY_ISLANDS.forEach((island, idx) => {
    const islandGroup = new THREE.Group();
    islandGroup.position.set(island.x, island.y, island.z);
    islandGroup.name = `SkyIsland_${island.id}`;

    const accentHex = accentPalette[idx % accentPalette.length];

    // --- 1. Sculpted Grassy Top Plateau (exact height from getSkyIslandSurfaceAt) ---
    const topRings = 10;
    const segs = 40;
    const topPositions = [];
    const topColors = [];
    const topIndices = [];

    const cMeadowCenter = new THREE.Color(0x6ec964);
    const cMeadowMid = new THREE.Color(0x4ca855);
    const cRimMoss = new THREE.Color(0x7d9d58);
    const cRimStone = new THREE.Color(0x88847d);
    const tmpCol = new THREE.Color();

    // Center vertex (index 0)
    const centerSurf = getSkyIslandSurfaceAt(island.x, island.z);
    const centerLy = centerSurf ? centerSurf.height - island.y : 0.8;
    topPositions.push(0, centerLy, 0);
    topColors.push(cMeadowCenter.r, cMeadowCenter.g, cMeadowCenter.b);

    for (let r = 1; r <= topRings; r++) {
      const frac = r / topRings;
      const rad = frac * island.radius;
      for (let s = 0; s < segs; s++) {
        const theta = (s / segs) * Math.PI * 2;
        const lx = Math.cos(theta) * rad;
        const lz = Math.sin(theta) * rad;
        const wx = island.x + lx;
        const wz = island.z + lz;
        const surf = getSkyIslandSurfaceAt(wx, wz);
        const ly = surf ? surf.height - island.y : 0;

        topPositions.push(lx, ly, lz);

        const n = noise2D(wx * 0.14, wz * 0.14);
        tmpCol.copy(cMeadowCenter).lerp(cMeadowMid, smoothstep(0.15, 0.85, frac + n * 0.15));
        if (frac > 0.82) {
          tmpCol.lerp(cRimMoss, smoothstep(0.82, 0.96, frac));
        }
        if (frac >= 0.99) {
          tmpCol.lerp(cRimStone, 0.42);
        }
        topColors.push(tmpCol.r, tmpCol.g, tmpCol.b);
      }
    }

    // Center fan triangles (CCW from above -> +Y normals)
    for (let s = 0; s < segs; s++) {
      const sNext = (s + 1) % segs;
      topIndices.push(0, 1 + sNext, 1 + s);
    }

    // Concentric ring quads (CCW from above -> +Y normals)
    for (let r = 1; r < topRings; r++) {
      const prevStart = 1 + (r - 1) * segs;
      const currStart = 1 + r * segs;
      for (let s = 0; s < segs; s++) {
        const sNext = (s + 1) % segs;
        const a = prevStart + s;
        const b = prevStart + sNext;
        const c = currStart + sNext;
        const d = currStart + s;
        topIndices.push(a, b, c, a, c, d);
      }
    }

    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(topPositions, 3));
    topGeo.setAttribute('color', new THREE.Float32BufferAttribute(topColors, 3));
    topGeo.setIndex(topIndices);
    topGeo.computeVertexNormals();

    const topMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.04,
    });
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.receiveShadow = true;
    topMesh.castShadow = true;
    islandGroup.add(topMesh);

    // --- 2. Craggy Tapered Underside Rock Spire ---
    const underRings = 8;
    const underPositions = [];
    const underColors = [];
    const underIndices = [];

    const cRockRim = new THREE.Color(0x888179);
    const cRockMid = new THREE.Color(0x636675);
    const cRockTip = new THREE.Color(0x3f475e);
    const cVeinGlow = new THREE.Color(accentHex);

    for (let r = 0; r <= underRings; r++) {
      const t = r / underRings;
      // Taper radius smoothly down to spire point while keeping top rim exact
      const baseRad = island.radius * Math.pow(Math.max(0, 1 - t), 0.78);
      const baseY = r === 0 ? 0.04 : -Math.pow(t, 0.92) * island.thickness;

      for (let s = 0; s < segs; s++) {
        const theta = (s / segs) * Math.PI * 2;
        const cragMask = Math.sin(t * Math.PI);
        const angleNoise = fbm2D(
          Math.cos(theta) * 2.1 + island.x * 0.07 + t * 2.4,
          Math.sin(theta) * 2.1 - island.z * 0.07 + t * 1.9,
          3
        );
        const strata = Math.sin(t * 14.0 + idx * 1.7) * 0.08 * cragMask;
        const radScale = r === 0 ? 1.0 : clamp(1.0 + angleNoise * 0.34 * cragMask + strata, 0.32, 1.28);
        const rad = baseRad * radScale;
        const yJitter = r === 0 ? 0 : angleNoise * 1.45 * cragMask;

        const lx = Math.cos(theta) * rad;
        const lz = Math.sin(theta) * rad;
        const ly = baseY + yJitter;

        underPositions.push(lx, ly, lz);

        tmpCol.copy(cRockRim).lerp(cRockMid, smoothstep(0.05, 0.6, t));
        tmpCol.lerp(cRockTip, smoothstep(0.55, 1.0, t));
        // Subtle glowing crystal mineral vein tint near deep spire crevices
        const veinFactor = smoothstep(0.45, 0.92, t) * smoothstep(0.18, 0.55, angleNoise);
        tmpCol.lerp(cVeinGlow, veinFactor * 0.45);
        underColors.push(tmpCol.r, tmpCol.g, tmpCol.b);
      }
    }

    // Tip vertex
    const tipIndex = (underRings + 1) * segs;
    underPositions.push(0, -island.thickness * 1.06, 0);
    tmpCol.copy(cRockTip).lerp(cVeinGlow, 0.35);
    underColors.push(tmpCol.r, tmpCol.g, tmpCol.b);

    // Underside strip faces (outward + downward normals)
    for (let r = 0; r < underRings; r++) {
      const upperStart = r * segs;
      const lowerStart = (r + 1) * segs;
      for (let s = 0; s < segs; s++) {
        const sNext = (s + 1) % segs;
        const a = upperStart + s;
        const b = upperStart + sNext;
        const c = lowerStart + sNext;
        const d = lowerStart + s;
        underIndices.push(a, b, d, b, c, d);
      }
    }

    // Bottom cap to tip
    const lastRingStart = underRings * segs;
    for (let s = 0; s < segs; s++) {
      const sNext = (s + 1) % segs;
      underIndices.push(lastRingStart + s, lastRingStart + sNext, tipIndex);
    }

    const indexedUnderGeo = new THREE.BufferGeometry();
    indexedUnderGeo.setAttribute('position', new THREE.Float32BufferAttribute(underPositions, 3));
    indexedUnderGeo.setAttribute('color', new THREE.Float32BufferAttribute(underColors, 3));
    indexedUnderGeo.setIndex(underIndices);
    const underGeo = indexedUnderGeo.toNonIndexed();
    underGeo.computeVertexNormals();
    indexedUnderGeo.dispose();

    const underMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.08,
      flatShading: true,
    });
    const underMesh = new THREE.Mesh(underGeo, underMat);
    underMesh.castShadow = true;
    underMesh.receiveShadow = true;
    islandGroup.add(underMesh);

    // --- 3. Glowing Crystal Veins Embedded Underneath ---
    const shardGeo = new THREE.OctahedronGeometry(1, 0);
    const shardMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.9,
      roughness: 0.25,
      metalness: 0.15,
      flatShading: true,
    });

    const shardCount = 5;
    for (let k = 0; k < shardCount; k++) {
      const angle = (k / shardCount) * Math.PI * 2 + idx * 0.7;
      const tDepth = 0.42 + (k % 3) * 0.16;
      const dist = island.radius * Math.pow(1 - tDepth, 0.78) * 0.85;
      const shard = new THREE.Mesh(shardGeo, shardMat);
      shard.position.set(
        Math.cos(angle) * dist,
        -island.thickness * tDepth,
        Math.sin(angle) * dist
      );
      shard.scale.set(0.65, 1.9 + (k % 2) * 0.6, 0.65);
      shard.rotation.set(
        Math.sin(angle) * 0.45,
        angle,
        -Math.cos(angle) * 0.45
      );
      islandGroup.add(shard);
    }

    // --- 4. Levitation Halo Ring & Orbiting Satellite Rocks ---
    const ringGeo = new THREE.TorusGeometry(island.radius * 0.46, 0.16, 8, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.55,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI / 2;
    ringMesh.position.y = -island.thickness * 0.64;
    islandGroup.add(ringMesh);

    const orbitPivot = new THREE.Group();
    orbitPivot.position.y = -island.thickness * 0.48;
    const moteGeo = new THREE.DodecahedronGeometry(0.95, 0);
    const moteMat = new THREE.MeshStandardMaterial({
      color: 0x6c7080,
      roughness: 0.9,
      flatShading: true,
    });
    for (let m = 0; m < 3; m++) {
      const mAngle = (m / 3) * Math.PI * 2 + idx * 1.1;
      const mRad = island.radius * (0.72 + m * 0.12);
      const mote = new THREE.Mesh(moteGeo, moteMat);
      mote.position.set(
        Math.cos(mAngle) * mRad,
        (m - 1) * 2.2,
        Math.sin(mAngle) * mRad
      );
      const s = 0.65 + (m % 2) * 0.45;
      mote.scale.set(s * 1.15, s * 0.85, s);
      mote.rotation.set(m * 0.9, m * 1.3, m * 0.5);
      orbitPivot.add(mote);
    }
    islandGroup.add(orbitPivot);

    animatedParts.push({
      ring: ringMesh,
      ringBaseY: ringMesh.position.y,
      orbitPivot,
      phase: idx * 1.57,
      speed: 0.14 + idx * 0.03,
    });

    group.add(islandGroup);
  });

  return { group, animatedParts };
}

// ============================================================================
// Stylized Pine Trees (InstancedMesh: trunks + 3 foliage tiers)
// ============================================================================
function createPineTrees(crystals) {
  const rand = createSeededRandom(20260517);
  const placements = [];

  const isClearOfKeyPoints = (x, z, minSpawnDist, minCrystalDist) => {
    if (Math.hypot(x - SPAWN_POINT.x, z - SPAWN_POINT.z) < minSpawnDist) return false;
    for (let i = 0; i < crystals.length; i++) {
      const c = crystals[i];
      if (Math.hypot(x - c.x, z - c.z) < minCrystalDist) return false;
    }
    return true;
  };

  const isSpacedFromTrees = (x, z, minDist) => {
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      if (Math.hypot(x - p.x, z - p.z) < minDist) return false;
    }
    return true;
  };

  // Main island pine forest
  const targetMainTrees = 175;
  for (let attempt = 0; attempt < 2600 && placements.length < targetMainTrees; attempt++) {
    const angle = rand() * Math.PI * 2;
    const radius = 14 + Math.sqrt(rand()) * (ISLAND_RADIUS - 36);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    const y = getTerrainHeight(x, z);
    if (y < 3.4 || y > 21.5) continue;

    const normal = getTerrainNormal(x, z, 0.8);
    if (normal.y < 0.82) continue;

    // Natural forest clustering using noise2D
    const groveBias = noise2D(x * 0.035 + 3.1, z * 0.035 - 5.4);
    if (groveBias < -0.22 && rand() < 0.72) continue;

    if (!isClearOfKeyPoints(x, z, 11.5, 6.8)) continue;
    if (!isSpacedFromTrees(x, z, 4.8)) continue;

    placements.push({
      x,
      y: y - 0.18,
      z,
      scale: 0.78 + rand() * 0.62,
      rotY: rand() * Math.PI * 2,
      tiltX: (rand() - 0.5) * 0.08,
      tiltZ: (rand() - 0.5) * 0.08,
      tint: rand(),
    });
  }

  // Decorative pines on each of the 4 floating sky islands
  SKY_ISLANDS.forEach((island) => {
    let placedOnIsland = 0;
    const goal = 5;
    for (let attempt = 0; attempt < 120 && placedOnIsland < goal; attempt++) {
      const angle = rand() * Math.PI * 2;
      const dist = island.radius * (0.44 + rand() * 0.36);
      const x = island.x + Math.cos(angle) * dist;
      const z = island.z + Math.sin(angle) * dist;
      const surf = getSkyIslandSurfaceAt(x, z);
      if (!surf) continue;
      if (!isClearOfKeyPoints(x, z, 0, 5.5)) continue;
      if (!isSpacedFromTrees(x, z, 4.2)) continue;

      placements.push({
        x,
        y: surf.height - 0.14,
        z,
        scale: 0.62 + rand() * 0.35,
        rotY: rand() * Math.PI * 2,
        tiltX: (rand() - 0.5) * 0.06,
        tiltZ: (rand() - 0.5) * 0.06,
        tint: 0.3 + rand() * 0.7,
      });
      placedOnIsland++;
    }
  });

  const count = placements.length;
  const group = new THREE.Group();
  group.name = 'PineForestInstanced';

  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 2.2, 6);
  trunkGeo.translate(0, 1.1, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  });

  const tier1Geo = new THREE.ConeGeometry(1.75, 2.75, 7);
  tier1Geo.translate(0, 2.85, 0);
  const tier2Geo = new THREE.ConeGeometry(1.36, 2.45, 7);
  tier2Geo.translate(0, 4.35, 0);
  const tier3Geo = new THREE.ConeGeometry(0.92, 2.1, 7);
  tier3Geo.translate(0, 5.68, 0);

  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.02,
    flatShading: true,
  });

  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const tier1Mesh = new THREE.InstancedMesh(tier1Geo, foliageMat, count);
  const tier2Mesh = new THREE.InstancedMesh(tier2Geo, foliageMat, count);
  const tier3Mesh = new THREE.InstancedMesh(tier3Geo, foliageMat, count);

  const dummy = new THREE.Object3D();
  const cTrunkA = new THREE.Color(0x6d4b34);
  const cTrunkB = new THREE.Color(0x553b29);
  const cLeafDark = new THREE.Color(0x236843);
  const cLeafMid = new THREE.Color(0x2f854d);
  const cLeafLight = new THREE.Color(0x4ba158);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const p = placements[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(p.tiltX, p.rotY, p.tiltZ);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();

    trunkMesh.setMatrixAt(i, dummy.matrix);
    tier1Mesh.setMatrixAt(i, dummy.matrix);
    tier2Mesh.setMatrixAt(i, dummy.matrix);
    tier3Mesh.setMatrixAt(i, dummy.matrix);

    tmpColor.copy(cTrunkA).lerp(cTrunkB, p.tint);
    trunkMesh.setColorAt(i, tmpColor);

    tmpColor.copy(cLeafDark).lerp(cLeafMid, p.tint);
    tier1Mesh.setColorAt(i, tmpColor);

    tmpColor.copy(cLeafMid).lerp(cLeafLight, p.tint * 0.7);
    tier2Mesh.setColorAt(i, tmpColor);

    tmpColor.copy(cLeafMid).lerp(cLeafLight, 0.35 + p.tint * 0.65);
    tier3Mesh.setColorAt(i, tmpColor);
  }

  [trunkMesh, tier1Mesh, tier2Mesh, tier3Mesh].forEach((m) => {
    m.castShadow = true;
    m.receiveShadow = true;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    group.add(m);
  });

  return group;
}

// ============================================================================
// Stylized Rocks & Boulders (InstancedMesh)
// ============================================================================
function createRocksAndBoulders(crystals) {
  const rand = createSeededRandom(90817263);
  const placements = [];

  const isClear = (x, z) => {
    if (Math.hypot(x - SPAWN_POINT.x, z - SPAWN_POINT.z) < 9.5) return false;
    for (let i = 0; i < crystals.length; i++) {
      if (Math.hypot(x - crystals[i].x, z - crystals[i].z) < 5.2) return false;
    }
    return true;
  };

  // Coastal and ridge boulders across the main island
  const targetMainRocks = 115;
  for (let attempt = 0; attempt < 2200 && placements.length < targetMainRocks; attempt++) {
    const angle = rand() * Math.PI * 2;
    const radius = 8 + Math.sqrt(rand()) * (ISLAND_RADIUS - 14);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const y = getTerrainHeight(x, z);
    const normal = getTerrainNormal(x, z, 0.8);

    const isCoast = y >= -0.45 && y <= 3.2;
    const isRidge = y >= 13.5 || normal.y < 0.84;
    if (!isCoast && !isRidge) continue;
    if (!isClear(x, z)) continue;

    const baseScale = isCoast ? 0.85 + rand() * 1.9 : 0.7 + rand() * 1.5;
    placements.push({
      x,
      y: y - baseScale * 0.25,
      z,
      sx: baseScale * (0.85 + rand() * 0.55),
      sy: baseScale * (0.55 + rand() * 0.55),
      sz: baseScale * (0.85 + rand() * 0.55),
      rx: rand() * Math.PI,
      ry: rand() * Math.PI,
      rz: rand() * Math.PI,
      tint: rand(),
    });
  }

  // Rim boulders on the 4 sky islands
  SKY_ISLANDS.forEach((island) => {
    for (let k = 0; k < 6; k++) {
      const angle = (k / 6) * Math.PI * 2 + rand() * 0.6;
      const dist = island.radius * (0.62 + rand() * 0.25);
      const x = island.x + Math.cos(angle) * dist;
      const z = island.z + Math.sin(angle) * dist;
      const surf = getSkyIslandSurfaceAt(x, z);
      if (!surf || !isClear(x, z)) continue;

      const s = 0.55 + rand() * 0.85;
      placements.push({
        x,
        y: surf.height - s * 0.22,
        z,
        sx: s * (0.9 + rand() * 0.4),
        sy: s * (0.55 + rand() * 0.45),
        sz: s * (0.9 + rand() * 0.4),
        rx: rand() * Math.PI,
        ry: rand() * Math.PI,
        rz: rand() * Math.PI,
        tint: 0.4 + rand() * 0.6,
      });
    }
  });

  // Deterministic chiseled rock geometry
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
  const pos = rockGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n = noise2D(vx * 1.9 + vy * 0.7, vz * 1.9 - vy * 1.1);
    const f = 1.0 + n * 0.16;
    pos.setXYZ(i, vx * f, vy * f, vz * f);
  }
  rockGeo.computeVertexNormals();

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.05,
    flatShading: true,
  });

  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, placements.length);
  rockMesh.name = 'StylizedBouldersInstanced';

  const dummy = new THREE.Object3D();
  const cWarmStone = new THREE.Color(0x8c8478);
  const cCoolSlate = new THREE.Color(0x6d7480);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(p.rx, p.ry, p.rz);
    dummy.scale.set(p.sx, p.sy, p.sz);
    dummy.updateMatrix();
    rockMesh.setMatrixAt(i, dummy.matrix);

    tmpCol.copy(cWarmStone).lerp(cCoolSlate, p.tint);
    rockMesh.setColorAt(i, tmpCol);
  }

  rockMesh.castShadow = true;
  rockMesh.receiveShadow = true;
  rockMesh.instanceMatrix.needsUpdate = true;
  if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
  rockMesh.computeBoundingSphere();

  return rockMesh;
}

// ============================================================================
// Drifting Stylized Clouds
// ============================================================================
function createClouds() {
  const rand = createSeededRandom(44556677);
  const group = new THREE.Group();
  group.name = 'DriftingClouds';

  const puffGeo = new THREE.IcosahedronGeometry(1, 2);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(SKY_PRESETS[0].cloudColor),
    emissive: new THREE.Color(SKY_PRESETS[0].cloudColor),
    emissiveIntensity: 0.18,
    roughness: 1.0,
    metalness: 0.0,
    transparent: true,
    opacity: 0.86,
  });

  const clouds = [];
  const cloudCount = 20;

  for (let i = 0; i < cloudCount; i++) {
    const cluster = new THREE.Group();
    const angle = (i / cloudCount) * Math.PI * 2 + (rand() - 0.5) * 0.45;
    const dist = 75 + rand() * 195;
    const baseY = 52 + rand() * 44;

    cluster.position.set(Math.cos(angle) * dist, baseY, Math.sin(angle) * dist);
    cluster.rotation.y = rand() * Math.PI * 2;

    const puffCount = 4 + Math.floor(rand() * 3);
    const clusterScale = 0.85 + rand() * 0.75;

    for (let p = 0; p < puffCount; p++) {
      const puff = new THREE.Mesh(puffGeo, cloudMat);
      const isCenter = p === 0;
      const rx = isCenter ? 7.5 : 4.2 + rand() * 3.8;
      const ry = isCenter ? 3.5 : 2.3 + rand() * 1.9;
      const rz = isCenter ? 5.8 : 3.8 + rand() * 3.2;

      puff.scale.set(rx * clusterScale, ry * clusterScale, rz * clusterScale);
      if (!isCenter) {
        const pAngle = ((p - 1) / (puffCount - 1)) * Math.PI * 2 + rand() * 0.4;
        const spread = (4.2 + rand() * 4.5) * clusterScale;
        puff.position.set(
          Math.cos(pAngle) * spread,
          (rand() - 0.4) * 1.8 * clusterScale,
          Math.sin(pAngle) * spread * 0.75
        );
      }
      cluster.add(puff);
    }

    group.add(cluster);
    clouds.push({
      mesh: cluster,
      baseY,
      speed: 1.6 + rand() * 2.1,
      bobPhase: rand() * Math.PI * 2,
      bobAmp: 0.45 + rand() * 0.55,
    });
  }

  return { group, clouds, material: cloudMat };
}

// ============================================================================
// Main Export: createWorld(scene, renderer)
// ============================================================================
export function createWorld(scene, renderer) {
  const skyDome = createSkyDome();
  scene.add(skyDome.mesh);

  // Lighting rig
  const sunLight = new THREE.DirectionalLight(
    SKY_PRESETS[0].sunColor,
    SKY_PRESETS[0].sunIntensity
  );
  sunLight.position.set(...SKY_PRESETS[0].sunPosition);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -175;
  sunLight.shadow.camera.right = 175;
  sunLight.shadow.camera.top = 175;
  sunLight.shadow.camera.bottom = -175;
  sunLight.shadow.camera.near = 15;
  sunLight.shadow.camera.far = 520;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  sunLight.target.position.set(0, 10, 0);
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(
    SKY_PRESETS[0].hemiSky,
    SKY_PRESETS[0].hemiGround,
    SKY_PRESETS[0].hemiIntensity
  );
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(
    SKY_PRESETS[0].ambientColor,
    SKY_PRESETS[0].ambientIntensity
  );
  scene.add(ambientLight);

  scene.fog = new THREE.Fog(
    SKY_PRESETS[0].fogColor,
    SKY_PRESETS[0].fogNear,
    SKY_PRESETS[0].fogFar
  );
  scene.background = new THREE.Color(SKY_PRESETS[0].skyHorizon);

  // World geometry & environment props
  const crystals = getCrystalLocations();
  const terrainMesh = createMainTerrain();
  scene.add(terrainMesh);

  const ocean = createOcean();
  scene.add(ocean.mesh);

  const skyIslands = createSkyIslands();
  scene.add(skyIslands.group);

  const pineTrees = createPineTrees(crystals);
  scene.add(pineTrees);

  const boulders = createRocksAndBoulders(crystals);
  scene.add(boulders);

  const clouds = createClouds();
  scene.add(clouds.group);

  let currentPresetIndex = 0;
  let internalElapsed = 0;

  function resolvePresetIndex(indexOrName) {
    if (typeof indexOrName === 'number' && Number.isFinite(indexOrName)) {
      const len = SKY_PRESETS.length;
      return ((Math.floor(indexOrName) % len) + len) % len;
    }
    if (typeof indexOrName === 'string') {
      const needle = indexOrName.trim().toLowerCase();
      const found = SKY_PRESETS.findIndex(
        (p) => p.id.toLowerCase() === needle || p.name.toLowerCase() === needle
      );
      if (found !== -1) return found;
    }
    return currentPresetIndex;
  }

  function setSkyPreset(indexOrName) {
    currentPresetIndex = resolvePresetIndex(indexOrName);
    const preset = SKY_PRESETS[currentPresetIndex];

    // Sky dome uniforms
    skyDome.uniforms.uSkyTop.value.set(preset.skyTop);
    skyDome.uniforms.uSkyHorizon.value.set(preset.skyHorizon);
    skyDome.uniforms.uSkyBottom.value.set(preset.skyBottom);
    skyDome.uniforms.uSunDir.value.set(...preset.sunPosition).normalize();
    skyDome.uniforms.uSunColor.value.set(preset.sunColor);
    skyDome.uniforms.uStarOpacity.value = preset.starOpacity;

    // Scene lighting & fog
    sunLight.color.set(preset.sunColor);
    sunLight.intensity = preset.sunIntensity;
    sunLight.position.set(...preset.sunPosition);

    hemiLight.color.set(preset.hemiSky);
    hemiLight.groundColor.set(preset.hemiGround);
    hemiLight.intensity = preset.hemiIntensity;

    ambientLight.color.set(preset.ambientColor);
    ambientLight.intensity = preset.ambientIntensity;

    if (scene.fog && scene.fog.isFog) {
      scene.fog.color.set(preset.fogColor);
      scene.fog.near = preset.fogNear;
      scene.fog.far = preset.fogFar;
    } else {
      scene.fog = new THREE.Fog(preset.fogColor, preset.fogNear, preset.fogFar);
    }
    scene.background = new THREE.Color(preset.skyHorizon);

    // Ocean shader uniforms
    ocean.uniforms.uWaterColor.value.set(preset.waterColor);
    ocean.uniforms.uWaterDeepColor.value.set(preset.waterDeepColor);
    ocean.uniforms.uSunDir.value.set(...preset.sunPosition).normalize();
    ocean.uniforms.uSunColor.value.set(preset.sunColor);
    ocean.uniforms.uSkyHorizon.value.set(preset.skyHorizon);
    ocean.uniforms.uFogColor.value.set(preset.fogColor);
    ocean.uniforms.uFogNear.value = preset.fogNear;
    ocean.uniforms.uFogFar.value = preset.fogFar;

    // Stylized clouds tint
    clouds.material.color.set(preset.cloudColor);
    clouds.material.emissive.set(preset.cloudColor);
    clouds.material.emissiveIntensity = preset.id === 'starlight' ? 0.08 : 0.18;

    // Renderer tone mapping exposure
    if (renderer && typeof renderer.toneMappingExposure === 'number') {
      renderer.toneMappingExposure = preset.exposure;
    }

    return preset;
  }

  function cycleSkyPreset() {
    return setSkyPreset((currentPresetIndex + 1) % SKY_PRESETS.length);
  }

  function update(dt, elapsedTime, focusPos) {
    const safeDt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
    internalElapsed = Number.isFinite(elapsedTime) ? elapsedTime : internalElapsed + safeDt;

    // Animate ocean waves and sky star twinkle
    ocean.uniforms.uTime.value = internalElapsed;
    skyDome.uniforms.uTime.value = internalElapsed;

    // Keep sky dome centered around camera/player focus
    if (focusPos) {
      skyDome.mesh.position.set(focusPos.x, focusPos.y, focusPos.z);
    }

    // Drift clouds gently across the archipelago and wrap smoothly
    const wrapLimit = 310;
    for (let i = 0; i < clouds.clouds.length; i++) {
      const c = clouds.clouds[i];
      c.mesh.position.x += c.speed * safeDt;
      c.mesh.position.z += c.speed * 0.22 * safeDt;
      c.mesh.position.y =
        c.baseY + Math.sin(internalElapsed * 0.45 + c.bobPhase) * c.bobAmp;

      if (c.mesh.position.x > wrapLimit) c.mesh.position.x = -wrapLimit;
      if (c.mesh.position.z > wrapLimit) c.mesh.position.z = -wrapLimit;
    }

    // Subtle levitation animation on sky island rune rings and orbiting rock motes
    for (let i = 0; i < skyIslands.animatedParts.length; i++) {
      const part = skyIslands.animatedParts[i];
      part.ring.rotation.z = internalElapsed * part.speed;
      part.ring.position.y =
        part.ringBaseY + Math.sin(internalElapsed * 1.15 + part.phase) * 0.45;
      part.orbitPivot.rotation.y = internalElapsed * (part.speed * 0.85);
    }
  }

  // Apply initial preset (Daylight)
  setSkyPreset(0);

  return {
    presets: SKY_PRESETS,
    getPresetIndex: () => currentPresetIndex,
    getCurrentPreset: () => SKY_PRESETS[currentPresetIndex],
    setSkyPreset,
    cycleSkyPreset,
    update,
  };
}
