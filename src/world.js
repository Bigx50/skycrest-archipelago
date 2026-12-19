import * as THREE from 'three';
import {
  SEA_LEVEL,
  ISLAND_RADIUS,
  SKY_ISLANDS,
  SKY_PRESETS,
  TOWN_LAYOUT,
  getTerrainHeight,
  getTerrainNormal,
  getSkyIslandSurfaceAt,
  getTownPathMask,
} from './terrain_math.js';
import { clamp, lerp, smoothstep, easeInOutSmooth, advanceBlend } from './motion.js';

const SKY_BLEND_DURATION = 1.25;

// Deterministic mulberry32 PRNG for world decoration placement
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
// Procedural Painterly Canvas Textures (BotW / Ghibli inspired brushwork)
// ---------------------------------------------------------------------------

function makeCanvasTexture(size, drawFn, repeatX = 1, repeatY = 1, isColor = true) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function createPainterlyGrassTexture() {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      const rng = createSeededRng(104729);
      ctx.fillStyle = '#7ea85a';
      ctx.fillRect(0, 0, s, s);

      // Soft watercolor base blotches (wrap-tiled)
      for (let i = 0; i < 90; i++) {
        const x = rng() * s;
        const y = rng() * s;
        const r = 14 + rng() * 34;
        const hue = 84 + rng() * 24;
        const sat = 30 + rng() * 20;
        const light = 42 + rng() * 18;
        ctx.fillStyle = `hsla(${hue}, ${sat}%, ${light}%, 0.22)`;
        for (let ox = -s; ox <= s; ox += s) {
          for (let oy = -s; oy <= s; oy += s) {
            ctx.beginPath();
            ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Directional painterly grass blade brushstrokes
      for (let i = 0; i < 650; i++) {
        const x = rng() * s;
        const y = rng() * s;
        const len = 6 + rng() * 14;
        const angle = -Math.PI * 0.5 + (rng() - 0.5) * 0.85;
        const bright = rng() > 0.45;
        ctx.strokeStyle = bright
          ? `rgba(178, 212, 118, ${0.18 + rng() * 0.24})`
          : `rgba(54, 92, 46, ${0.16 + rng() * 0.22})`;
        ctx.lineWidth = 1.2 + rng() * 2.0;
        ctx.lineCap = 'round';
        for (let ox = -s; ox <= s; ox += s) {
          for (let oy = -s; oy <= s; oy += s) {
            ctx.beginPath();
            ctx.moveTo(x + ox, y + oy);
            ctx.lineTo(x + ox + Math.cos(angle) * len, y + oy + Math.sin(angle) * len);
            ctx.stroke();
          }
        }
      }

      // Tiny sunlit wildflower flecks
      for (let i = 0; i < 42; i++) {
        const x = rng() * s;
        const y = rng() * s;
        ctx.fillStyle = rng() > 0.4 ? 'rgba(248, 236, 178, 0.42)' : 'rgba(255, 212, 184, 0.34)';
        ctx.beginPath();
        ctx.arc(x, y, 1.3 + rng() * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    1,
    1,
    true
  );
}

function createPainterlyRockTexture() {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      const rng = createSeededRng(223344);
      ctx.fillStyle = '#7c766d';
      ctx.fillRect(0, 0, s, s);

      // Stratified horizontal sedimentary bands
      for (let i = 0; i < 48; i++) {
        const y = rng() * s;
        const h = 4 + rng() * 14;
        const shade = 92 + Math.floor(rng() * 52);
        const warm = Math.floor(rng() * 14);
        ctx.fillStyle = `rgba(${shade + warm}, ${shade + Math.floor(warm * 0.6)}, ${shade - 4}, 0.28)`;
        ctx.fillRect(0, y, s, h);
      }

      // Faceted stone brushstrokes & fissures
      for (let i = 0; i < 280; i++) {
        const x = rng() * s;
        const y = rng() * s;
        const w = 10 + rng() * 26;
        const h = 4 + rng() * 10;
        const dark = rng() < 0.45;
        ctx.fillStyle = dark
          ? `rgba(48, 45, 46, ${0.14 + rng() * 0.22})`
          : `rgba(196, 186, 170, ${0.14 + rng() * 0.2})`;
        for (let ox = -s; ox <= s; ox += s) {
          ctx.fillRect(x + ox, y, w, h);
        }
      }

      // Crisp dark geological cracks
      ctx.lineWidth = 1.1;
      for (let i = 0; i < 55; i++) {
        const x = rng() * s;
        const y = rng() * s;
        ctx.strokeStyle = `rgba(38, 36, 40, ${0.22 + rng() * 0.25})`;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rng() - 0.5) * 34, y + (rng() - 0.5) * 14);
        ctx.stroke();
      }
    },
    1,
    1,
    true
  );
}

function createPainterlyPathTexture() {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      const rng = createSeededRng(771199);
      // Warm packed sandy-earth mortar base
      ctx.fillStyle = '#a89172';
      ctx.fillRect(0, 0, s, s);

      // Soft dusty grain
      for (let i = 0; i < 120; i++) {
        const x = rng() * s;
        const y = rng() * s;
        const r = 6 + rng() * 16;
        ctx.fillStyle =
          rng() > 0.5 ? 'rgba(218, 198, 166, 0.22)' : 'rgba(116, 94, 72, 0.22)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Hand-painted rounded harbor cobblestones
      const rows = 8;
      const cols = 8;
      const cellW = s / cols;
      const cellH = s / rows;
      for (let row = 0; row < rows; row++) {
        const offset = (row % 2) * (cellW * 0.5);
        for (let col = -1; col <= cols; col++) {
          const cx = col * cellW + offset + (rng() - 0.5) * 4;
          const cy = (row + 0.5) * cellH + (rng() - 0.5) * 3.5;
          const rx = cellW * (0.37 + rng() * 0.08);
          const ry = cellH * (0.35 + rng() * 0.08);
          const tone = 148 + Math.floor(rng() * 44);
          const warm = Math.floor(rng() * 14);
          ctx.fillStyle = `rgb(${tone + warm}, ${tone + Math.floor(warm * 0.55)}, ${tone - 6})`;
          ctx.strokeStyle = 'rgba(84, 68, 52, 0.45)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, ry, (rng() - 0.5) * 0.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Warm sunlit top highlight on each cobble
          ctx.fillStyle = 'rgba(255, 245, 224, 0.18)';
          ctx.beginPath();
          ctx.ellipse(cx - rx * 0.18, cy - ry * 0.2, rx * 0.5, ry * 0.35, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
    1,
    1,
    true
  );
}

function createTerrainBumpTexture() {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      const rng = createSeededRng(990011);
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 420; i++) {
        const x = rng() * s;
        const y = rng() * s;
        const r = 3 + rng() * 14;
        const v = Math.floor(85 + rng() * 90);
        ctx.fillStyle = `rgba(${v}, ${v}, ${v}, 0.25)`;
        for (let ox = -s; ox <= s; ox += s) {
          for (let oy = -s; oy <= s; oy += s) {
            ctx.beginPath();
            ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    },
    26,
    26,
    false
  );
}

function createFoliageTexture() {
  return makeCanvasTexture(
    128,
    (ctx, s) => {
      const rng = createSeededRng(55123);
      ctx.fillStyle = '#5a8a48';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 240; i++) {
        const x = rng() * s;
        const y = rng() * s;
        const r = 4 + rng() * 11;
        const bright = rng() > 0.42;
        ctx.fillStyle = bright
          ? `rgba(148, 198, 96, ${0.26 + rng() * 0.28})`
          : `rgba(34, 68, 38, ${0.24 + rng() * 0.28})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    2,
    2,
    true
  );
}

function createBarkTexture() {
  return makeCanvasTexture(
    128,
    (ctx, s) => {
      const rng = createSeededRng(33991);
      ctx.fillStyle = '#5b402d';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 95; i++) {
        const x = rng() * s;
        const w = 2 + rng() * 5;
        ctx.fillStyle =
          rng() > 0.48 ? 'rgba(116, 86, 62, 0.35)' : 'rgba(42, 26, 18, 0.42)';
        ctx.fillRect(x, 0, w, s);
      }
    },
    2,
    3,
    true
  );
}

// ---------------------------------------------------------------------------
// Town clearance check so wild trees/boulders never spawn inside Cresthaven Harbor
// ---------------------------------------------------------------------------

function isNearTownFeature(x, z, pad = 3.5) {
  // Cobblestone plaza & road paths
  if (getTownPathMask(x, z) > 0.08) return true;

  const dxPlaza = x - TOWN_LAYOUT.center.x;
  const dzPlaza = z - TOWN_LAYOUT.center.z;
  if (Math.hypot(dxPlaza, dzPlaza) < TOWN_LAYOUT.plazaRadius + pad + 4) return true;

  // Pier & harbor waterfront launch strip
  const pier = TOWN_LAYOUT.pier;
  if (
    Math.abs(x - pier.x) <= pier.halfWidth + pad + 5 &&
    z >= pier.zStart - 8 &&
    z <= pier.zEnd + 10
  ) {
    return true;
  }

  // Lighthouse headland clearing
  const lh = TOWN_LAYOUT.lighthouse;
  if (Math.hypot(x - lh.x, z - lh.z) < lh.radius + pad + 5.5) return true;

  // Buildings
  for (let i = 0; i < TOWN_LAYOUT.buildings.length; i++) {
    const b = TOWN_LAYOUT.buildings[i];
    const br = Math.hypot(b.width * 0.5, b.depth * 0.5) + pad + 2.5;
    if (Math.hypot(x - b.x, z - b.z) < br) return true;
  }

  // Spawn overlook clearing
  if (Math.hypot(x - 16, z - 88) < 11) return true;

  return false;
}

// ---------------------------------------------------------------------------
// Custom GLSL Sky Dome (3-stop painterly gradient + aerial horizon + stars + lightning)
// ---------------------------------------------------------------------------

function createSkyDome() {
  const skyGeo = new THREE.SphereGeometry(1250, 40, 28);
  const skyUniforms = {
    uTopColor: { value: new THREE.Color(SKY_PRESETS[0].skyTop) },
    uHorizonColor: { value: new THREE.Color(SKY_PRESETS[0].skyHorizon) },
    uBottomColor: { value: new THREE.Color(SKY_PRESETS[0].skyBottom) },
    uSunColor: { value: new THREE.Color(SKY_PRESETS[0].sunColor) },
    uSunDir: { value: new THREE.Vector3(...SKY_PRESETS[0].sunPosition).normalize() },
    uStarOpacity: { value: SKY_PRESETS[0].starOpacity },
    uOvercast: { value: 0.0 },
    uOvercastColor: { value: new THREE.Color(0x5d728a) },
    uLightningFlash: { value: 0.0 },
    uTime: { value: 0 },
  };

  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uBottomColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uStarOpacity;
      uniform float uOvercast;
      uniform vec3 uOvercastColor;
      uniform float uLightningFlash;
      uniform float uTime;

      varying vec3 vWorldDir;

      float hash31(vec3 p) {
        p = fract(p * vec3(443.8975, 397.2973, 491.1871));
        p += dot(p.zxy, p.yxz + 19.19);
        return fract(p.x * p.y * p.z);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = dir.y;

        vec3 col;
        if (h >= 0.0) {
          float t = pow(clamp(h, 0.0, 1.0), 0.58);
          col = mix(uHorizonColor, uTopColor, t);
        } else {
          float t = pow(clamp(-h, 0.0, 1.0), 0.55);
          col = mix(uHorizonColor, uBottomColor, t);
        }

        // Painterly aerial horizon haze band
        float horizonBand = exp(-abs(h) * 6.5);
        col = mix(col, uHorizonColor * 1.08, horizonBand * 0.28);

        // Soft sun/moon halo & disc (dimmed under heavy storm cloud cover)
        float sunVis = 1.0 - clamp(uOvercast * 0.85, 0.0, 0.88);
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float sunHalo = pow(sunDot, 10.0) * 0.34 + pow(sunDot, 72.0) * 0.58;
        float sunDisc = smoothstep(0.9980, 0.9994, sunDot) * 1.45;
        col += uSunColor * (sunHalo + sunDisc) * sunVis;

        // Subtle warm painterly horizon scattering near sun azimuth
        float sunHorizonGlow = pow(sunDot, 3.0) * exp(-max(h, 0.0) * 4.0) * 0.24 * sunVis;
        col += uSunColor * sunHorizonGlow;

        // Overcast/storm sky veil
        vec3 stormZenith = uOvercastColor * 0.65;
        vec3 stormCol = mix(uOvercastColor, stormZenith, clamp(h * 1.1, 0.0, 1.0));
        col = mix(col, stormCol, clamp(uOvercast * 0.78, 0.0, 0.82));

        // Procedural twinkling starfield (visible in Starlight & dusk when clear)
        float starVis = uStarOpacity * (1.0 - clamp(uOvercast * 1.1, 0.0, 1.0));
        if (starVis > 0.01 && h > 0.03) {
          vec3 grid = floor(dir * 290.0);
          float rnd = hash31(grid);
          if (rnd > 0.9925) {
            vec3 cellCenter = normalize((grid + 0.5) / 290.0);
            float d = length(dir - cellCenter) * 290.0;
            float star = smoothstep(0.42, 0.05, d);
            float twinkle = 0.62 + 0.38 * sin(uTime * (2.0 + rnd * 5.0) + rnd * 91.0);
            float elevFade = smoothstep(0.03, 0.24, h);
            vec3 starTint = mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.92, 0.82), fract(rnd * 37.0));
            col += starTint * star * twinkle * elevFade * starVis * 1.35;
          }
        }

        // Thunderstorm sheet-lightning illumination across upper sky
        if (uLightningFlash > 0.005) {
          float skyMask = smoothstep(-0.05, 0.45, h);
          col += vec3(0.76, 0.88, 1.0) * uLightningFlash * (0.45 + 0.55 * skyMask);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms: skyUniforms };
}

// ---------------------------------------------------------------------------
// Painterly Main Island Terrain (BotW / Ghibli textured + stratified slopes + paths + wetness)
// ---------------------------------------------------------------------------

function createMainIsland(textures, sunDirRef) {
  const size = 560;
  const segments = 144;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const pathMasks = new Float32Array(count);

  const cDeepSand = new THREE.Color(0x9b8e6e);
  const cWarmSand = new THREE.Color(0xe3cb98);
  const cCoastalGrass = new THREE.Color(0x699d4a);
  const cSunlitMeadow = new THREE.Color(0x88b552);
  const cHighlandGrass = new THREE.Color(0x4f7f46);
  const cCliffStone = new THREE.Color(0x6e6862);
  const cWarmStone = new THREE.Color(0x8a7d6d);
  const cAlpineSnow = new THREE.Color(0xeef5fc);
  const cCobbleRoad = new THREE.Color(0xb89f7c);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = getTerrainHeight(x, z);
    pos.setY(i, h);

    const normal = getTerrainNormal(x, z, 0.9);
    const slope = clamp(1 - normal.y, 0, 1);
    const pMask = getTownPathMask(x, z);
    pathMasks[i] = pMask;

    // Gentle organic biome color variation
    const micro = Math.sin(x * 0.045 + z * 0.03) * 0.5 + 0.5;
    const meadowHue = Math.cos(x * 0.022 - z * 0.028) * 0.5 + 0.5;

    if (h < SEA_LEVEL + 0.45) {
      tmpColor.copy(cDeepSand).lerp(cWarmSand, smoothstep(-5.5, 0.45, h));
    } else if (h < 2.6) {
      const t = smoothstep(0.45, 2.6, h);
      tmpColor.copy(cWarmSand).lerp(cCoastalGrass, t);
    } else if (h < 24.5) {
      tmpColor.copy(cCoastalGrass).lerp(cSunlitMeadow, meadowHue * 0.65);
      const highlandT = smoothstep(12.0, 24.5, h);
      tmpColor.lerp(cHighlandGrass, highlandT * 0.72);
    } else {
      const snowT = smoothstep(25.0, 34.5, h);
      tmpColor.copy(cHighlandGrass).lerp(cAlpineSnow, snowT);
    }

    // Stratified cliff rock on steeper slopes
    const cliffBlend = smoothstep(0.11, 0.34, slope);
    const rockTint = tmpColor.clone().copy(cCliffStone).lerp(cWarmStone, micro * 0.5);
    tmpColor.lerp(rockTint, cliffBlend * 0.9);

    // Keep snow dusting on upper mountain shoulders
    if (h > 31.0) {
      const capSnow = smoothstep(31.0, 39.0, h) * (1 - smoothstep(0.32, 0.56, slope));
      tmpColor.lerp(cAlpineSnow, capSnow * 0.92);
    }

    // Warm Cresthaven Harbor cobblestone & dirt paths
    if (pMask > 0.01 && h > SEA_LEVEL + 0.3) {
      tmpColor.lerp(cCobbleRoad, pMask * 0.82);
    }

    // Subtle valley AO & elevation warmth for painterliness
    const ao = lerp(0.87, 1.04, smoothstep(-2.0, 18.0, h));
    tmpColor.multiplyScalar(ao);

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aPathMask', new THREE.BufferAttribute(pathMasks, 1));
  geo.computeVertexNormals();

  const terrainUniforms = {
    uGrassTex: { value: textures.grass },
    uRockTex: { value: textures.rock },
    uPathTex: { value: textures.path },
    uWetness: { value: 0.0 },
    uSunDir: { value: sunDirRef.clone() },
    uSunColor: { value: new THREE.Color(SKY_PRESETS[0].sunColor) },
  };

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.03,
    bumpMap: textures.bump,
    bumpScale: 0.24,
  });

  mat.customProgramCacheKey = () => 'skycrest-painterly-terrain-v2';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrassTex = terrainUniforms.uGrassTex;
    shader.uniforms.uRockTex = terrainUniforms.uRockTex;
    shader.uniforms.uPathTex = terrainUniforms.uPathTex;
    shader.uniforms.uWetness = terrainUniforms.uWetness;
    shader.uniforms.uSunDir = terrainUniforms.uSunDir;
    shader.uniforms.uSunColor = terrainUniforms.uSunColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aPathMask;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying float vPathMask;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 wp = modelMatrix * vec4(transformed, 1.0);
        vWorldPos = wp.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
        vPathMask = aPathMask;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uGrassTex;
        uniform sampler2D uRockTex;
        uniform sampler2D uPathTex;
        uniform float uWetness;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying float vPathMask;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 uvGrass = vWorldPos.xz * 0.055;
        vec2 uvPath = vWorldPos.xz * 0.14;
        // Triplanar-style stratified cliff coordinates
        vec2 uvRockSide = vec2((vWorldPos.x + vWorldPos.z) * 0.042, vWorldPos.y * 0.075);

        vec3 grassDetail = texture2D(uGrassTex, uvGrass).rgb;
        vec3 rockDetail = texture2D(uRockTex, uvRockSide).rgb;
        vec3 pathDetail = texture2D(uPathTex, uvPath).rgb;

        float slopeFactor = smoothstep(0.10, 0.36, 1.0 - clamp(vWorldNorm.y, 0.0, 1.0));
        float snowMask = smoothstep(26.5, 35.0, vWorldPos.y) * (1.0 - slopeFactor * 0.7);
        float sandMask = 1.0 - smoothstep(0.3, 2.8, vWorldPos.y);

        // Modulate painterly brushwork onto vertex biome colors without washing out depth
        vec3 brushMod = mix(grassDetail * 1.18, rockDetail * 1.24, slopeFactor);
        brushMod = mix(brushMod, vec3(1.02, 0.99, 0.92), sandMask * 0.55);
        brushMod = mix(brushMod, vec3(1.03, 1.04, 1.06), snowMask * 0.75);
        brushMod = mix(brushMod, pathDetail * 1.18, clamp(vPathMask * 0.92, 0.0, 0.92));

        diffuseColor.rgb *= mix(vec3(1.0), brushMod, 0.64);

        // Subtle atmospheric warm rim glow on sunlit hillside silhouettes
        vec3 viewDirW = normalize(cameraPosition - vWorldPos);
        float rim = pow(1.0 - max(dot(normalize(vWorldNorm), viewDirW), 0.0), 3.0);
        float sunFacing = max(dot(normalize(vWorldNorm), normalize(uSunDir)), 0.0);
        diffuseColor.rgb += uSunColor * rim * (0.045 + 0.08 * sunFacing) * (1.0 - uWetness * 0.65);

        // Rain / storm surface wetness darkening
        float wetMask = clamp(uWetness * (1.0 - snowMask * 0.75), 0.0, 1.0);
        diffuseColor.rgb *= mix(1.0, 0.78, wetMask);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.34, clamp(uWetness * 0.85, 0.0, 0.85));`
      );
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'SkycrestMainIsland';

  return { mesh, uniforms: terrainUniforms };
}

// ---------------------------------------------------------------------------
// Painterly Ocean (Fresnel sky reflection + turquoise shallows + animated shore foam + wave chop)
// ---------------------------------------------------------------------------

function createOcean() {
  const oceanGeo = new THREE.PlaneGeometry(1750, 1750, 64, 64);
  oceanGeo.rotateX(-Math.PI / 2);

  // Precompute signed coastal water depth so coastal cove & beaches glow turquoise + foam!
  const pos = oceanGeo.attributes.position;
  const depths = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const groundY = getTerrainHeight(x, z);
    depths[i] = SEA_LEVEL - groundY; // positive = water depth, negative = inland beneath terrain
  }
  oceanGeo.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));

  const oceanUniforms = {
    uTime: { value: 0 },
    uWaveChop: { value: 1.0 },
    uWaterColor: { value: new THREE.Color(SKY_PRESETS[0].waterColor) },
    uDeepColor: { value: new THREE.Color(SKY_PRESETS[0].waterDeepColor) },
    uShallowColor: { value: new THREE.Color(0x48d2cf) },
    uSunColor: { value: new THREE.Color(SKY_PRESETS[0].sunColor) },
    uSunDir: { value: new THREE.Vector3(...SKY_PRESETS[0].sunPosition).normalize() },
    uSkyHorizon: { value: new THREE.Color(SKY_PRESETS[0].skyHorizon) },
    uFogColor: { value: new THREE.Color(SKY_PRESETS[0].fogColor) },
    uFogDensity: { value: 0.0014 },
    uLightningFlash: { value: 0.0 },
  };

  const oceanMat = new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    transparent: true,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWaveChop;
      attribute float aDepth;
      varying vec3 vWorldPos;
      varying float vWave;
      varying float vDepth;

      void main() {
        vec3 p = position;
        vec4 worldPos = modelMatrix * vec4(p, 1.0);

        float chop = clamp(uWaveChop, 0.6, 2.8);
        float shoreDamp = smoothstep(0.0, 4.5, max(aDepth, 0.0));
        float w1 = sin(worldPos.x * 0.048 + uTime * (1.15 * sqrt(chop))) * 0.24;
        float w2 = cos(worldPos.z * 0.062 - uTime * (1.42 * sqrt(chop))) * 0.19;
        float w3 = sin((worldPos.x - worldPos.z) * 0.095 + uTime * 2.15) * 0.11;
        float wave = (w1 + w2 + w3) * chop * (0.28 + 0.72 * shoreDamp);

        worldPos.y += wave;
        vWorldPos = worldPos.xyz;
        vWave = wave;
        vDepth = aDepth;

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uWaveChop;
      uniform vec3 uWaterColor;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform vec3 uSkyHorizon;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uLightningFlash;

      varying vec3 vWorldPos;
      varying float vWave;
      varying float vDepth;

      void main() {
        float chop = clamp(uWaveChop, 0.6, 2.8);
        vec2 uv = vWorldPos.xz;

        // Multi-layered painterly ripple normals
        float r1 = sin(uv.x * 0.22 + uTime * 1.45 + sin(uv.y * 0.14) * 1.2);
        float r2 = cos(uv.y * 0.27 - uTime * 1.65 + cos(uv.x * 0.12) * 1.1);
        float r3 = sin((uv.x + uv.y) * 0.44 + uTime * 2.4) * 0.5;
        vec3 normal = normalize(vec3(
          (r1 + r3) * 0.065 * chop,
          1.0,
          (r2 - r3) * 0.065 * chop
        ));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.6);

        // Depth-driven turquoise shallows -> mid ocean -> deep sea
        float shallowMask = 1.0 - smoothstep(0.0, 6.5, max(vDepth, 0.0));
        float deepMask = smoothstep(5.0, 14.0, max(vDepth, 0.0));
        vec3 waterCol = mix(uWaterColor, uShallowColor, shallowMask * 0.72);
        waterCol = mix(waterCol, uDeepColor, deepMask * 0.65);

        // Sky Fresnel reflection
        waterCol = mix(waterCol, uSkyHorizon * 0.96, fresnel * 0.56);

        // Painterly wave crest highlights & storm whitecaps
        float crest = smoothstep(0.18, 0.56, vWave + (r1 + r2) * 0.08);
        waterCol += vec3(0.16, 0.24, 0.28) * crest * (0.35 + 0.35 * (chop - 1.0));

        // Animated shoreline foam ribbons hugging beaches & cove rocks
        float shoreZone = smoothstep(3.6, 0.0, max(vDepth, 0.0)) * smoothstep(-0.8, 0.12, vDepth);
        float foamWave = sin(vDepth * 3.8 - uTime * 2.6 + r1 * 1.8);
        float foamLine = smoothstep(0.32, 0.78, foamWave) * shoreZone;
        float foamEdge = smoothstep(1.1, 0.0, max(vDepth, 0.0)) * smoothstep(-0.5, 0.05, vDepth);
        float foam = clamp(foamLine * 0.68 + foamEdge * 0.85, 0.0, 1.0);
        vec3 foamColor = mix(vec3(0.84, 0.93, 0.98), vec3(1.0, 0.98, 0.94), 0.45);
        waterCol = mix(waterCol, foamColor, foam * 0.78);

        // Sun / moon specular glints
        vec3 sunDir = normalize(uSunDir);
        vec3 halfVec = normalize(sunDir + viewDir);
        float specSharp = pow(max(dot(normal, halfVec), 0.0), 140.0);
        float specBroad = pow(max(dot(normal, halfVec), 0.0), 22.0);
        waterCol += uSunColor * (specSharp * 1.15 + specBroad * 0.16);

        // Lightning flash reflection on wet ocean swells
        if (uLightningFlash > 0.005) {
          waterCol += vec3(0.7, 0.85, 1.0) * uLightningFlash * (0.28 + fresnel * 0.5);
        }

        // Exponential aerial-perspective fog matching THREE.FogExp2
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = mix(0.84, 0.96, clamp(deepMask + fresnel * 0.4 + foam * 0.4, 0.0, 1.0));
        gl_FragColor = vec4(waterCol, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(oceanGeo, oceanMat);
  mesh.position.y = SEA_LEVEL;
  mesh.receiveShadow = true;
  mesh.name = 'SkycrestOcean';
  return { mesh, uniforms: oceanUniforms };
}

// ---------------------------------------------------------------------------
// 4 Floating Sky Islands (Painterly moss tops, stratified spires, waterfalls & rings)
// ---------------------------------------------------------------------------

function createSkyIslands(textures) {
  const root = new THREE.Group();
  root.name = 'SkyIslands';
  const rings = [];
  const waterfalls = [];

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x7b756f,
    map: textures.rock,
    bumpMap: textures.bump,
    bumpScale: 0.25,
    roughness: 0.88,
    metalness: 0.05,
    flatShading: true,
  });

  const fragGeo = new THREE.DodecahedronGeometry(1.0, 0);
  const fragMesh = new THREE.InstancedMesh(fragGeo, rockMat, SKY_ISLANDS.length * 4);
  fragMesh.castShadow = true;
  fragMesh.receiveShadow = true;
  fragMesh.name = 'SkyIslandFragments';
  const fragDummy = new THREE.Object3D();
  let fragIdx = 0;

  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x7fb456,
    map: textures.grass,
    roughness: 0.84,
    metalness: 0.02,
  });

  const mossRimMat = new THREE.MeshStandardMaterial({
    color: 0x5c9148,
    map: textures.grass,
    roughness: 0.88,
    flatShading: true,
  });

  const accentColors = [0x63f5ff, 0xffd152, 0xc27dff, 0xff7da6];

  SKY_ISLANDS.forEach((island, idx) => {
    const islandGroup = new THREE.Group();
    islandGroup.position.set(island.x, island.y, island.z);
    islandGroup.name = `SkyIsland_${island.id}`;

    // 1. Sculpted plateau top matching getSkyIslandSurfaceAt closely
    const topGeo = new THREE.CircleGeometry(island.radius * 1.01, 32);
    topGeo.rotateX(-Math.PI / 2);
    const topPos = topGeo.attributes.position;
    for (let i = 0; i < topPos.count; i++) {
      const lx = topPos.getX(i);
      const lz = topPos.getZ(i);
      const hit = getSkyIslandSurfaceAt(island.x + lx, island.z + lz);
      topPos.setY(i, hit ? hit.height - island.y : 0);
    }
    topGeo.computeVertexNormals();
    const topMesh = new THREE.Mesh(topGeo, grassMat);
    topMesh.receiveShadow = true;
    topMesh.castShadow = true;
    islandGroup.add(topMesh);

    // 2. Sculpted organic mossy lip around rim
    const rimGeo = new THREE.CylinderGeometry(
      island.radius * 1.01,
      island.radius * 0.94,
      1.7,
      26,
      1
    );
    const rimMesh = new THREE.Mesh(rimGeo, mossRimMat);
    rimMesh.position.y = -0.82;
    rimMesh.castShadow = true;
    rimMesh.receiveShadow = true;
    islandGroup.add(rimMesh);

    // 3. Stratified tapered craggy rock spire underside
    const spireGeo = new THREE.ConeGeometry(island.radius * 0.95, island.thickness, 18, 6);
    spireGeo.rotateX(Math.PI);
    const spirePos = spireGeo.attributes.position;
    for (let i = 0; i < spirePos.count; i++) {
      const vx = spirePos.getX(i);
      const vy = spirePos.getY(i);
      const vz = spirePos.getZ(i);
      const r = Math.hypot(vx, vz);
      if (r > 0.3) {
        const ang = Math.atan2(vz, vx);
        const crag =
          1 +
          Math.sin(ang * 4.0 + idx * 1.7 + vy * 0.25) * 0.1 +
          Math.cos(ang * 7.0 - vy * 0.42) * 0.065;
        spirePos.setX(i, vx * crag);
        spirePos.setZ(i, vz * crag);
      }
    }
    spireGeo.computeVertexNormals();
    const spireMesh = new THREE.Mesh(spireGeo, rockMat);
    spireMesh.position.y = -1.4 - island.thickness * 0.5;
    spireMesh.castShadow = true;
    spireMesh.receiveShadow = true;
    islandGroup.add(spireMesh);

    // 4. Orbiting smaller floating pebble fragments (instanced across all sky islands)
    const fragRng = createSeededRng(4100 + idx * 131);
    for (let f = 0; f < 4; f++) {
      const a = (f / 4) * Math.PI * 2 + fragRng() * 0.8;
      const dist = island.radius + 2.8 + fragRng() * 3.8;
      const fragScale = 0.9 + fragRng() * 1.2;
      fragDummy.position.set(
        island.x + Math.cos(a) * dist,
        island.y - 2.2 - fragRng() * 5.2,
        island.z + Math.sin(a) * dist
      );
      fragDummy.scale.set(fragScale * 1.1, fragScale * 0.72, fragScale * 0.95);
      fragDummy.rotation.set(fragRng() * 3, fragRng() * 3, fragRng() * 3);
      fragDummy.updateMatrix();
      fragMesh.setMatrixAt(fragIdx++, fragDummy.matrix);
    }

    // 5. Shimmering sky-waterfall mist ribbon cascading off the island rim
    const fallAngle = idx * 1.55 + 0.5;
    const fallHeight = 16 + idx * 2.5;
    const fallGeo = new THREE.PlaneGeometry(2.6, fallHeight, 2, 10);
    const fallMat = new THREE.MeshBasicMaterial({
      color: 0xdaf6ff,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const fallMesh = new THREE.Mesh(fallGeo, fallMat);
    fallMesh.position.set(
      Math.cos(fallAngle) * (island.radius * 0.96),
      -fallHeight * 0.5 - 0.3,
      Math.sin(fallAngle) * (island.radius * 0.96)
    );
    fallMesh.rotation.y = -fallAngle + Math.PI * 0.5;
    islandGroup.add(fallMesh);
    waterfalls.push({ mesh: fallMesh, mat: fallMat, phase: idx * 1.7 });

    // 6. Glowing levitation rune band underneath
    const accent = accentColors[idx % accentColors.length];
    const runeMat = new THREE.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.68,
    });
    const ringGeo = new THREE.TorusGeometry(island.radius * 0.58, 0.16, 8, 42);
    ringGeo.rotateX(Math.PI / 2);
    const ringMesh = new THREE.Mesh(ringGeo, runeMat);
    ringMesh.position.y = -island.thickness * 0.56;
    islandGroup.add(ringMesh);
    rings.push({ mesh: ringMesh, baseY: ringMesh.position.y, phase: idx * 1.5 });

    root.add(islandGroup);
  });

  fragMesh.instanceMatrix.needsUpdate = true;
  root.add(fragMesh);

  return { root, rings, waterfalls };
}

// ---------------------------------------------------------------------------
// Organic Painterly Forest (Multi-Cluster Pines & Broadleaf Meadow Trees)
// ---------------------------------------------------------------------------

function createPainterlyForest(textures) {
  const rng = createSeededRng(20261208);
  const pinePlacements = [];
  const broadleafPlacements = [];

  // Scatter trees naturally across the expanded 220u main island
  for (let i = 0; i < 850 && pinePlacements.length + broadleafPlacements.length < 195; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 14 + Math.sqrt(rng()) * (ISLAND_RADIUS * 0.86);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    if (isNearTownFeature(x, z, 3.8)) continue;

    const h = getTerrainHeight(x, z);
    if (h < 2.6 || h > 27.5) continue;

    const normal = getTerrainNormal(x, z, 1.0);
    if (normal.y < 0.84) continue;

    // Keep clear of crystal shrines & tight overlaps
    let tooClose = false;
    const minDist = 7.4;
    for (let j = 0; j < pinePlacements.length; j++) {
      if (Math.hypot(x - pinePlacements[j].x, z - pinePlacements[j].z) < minDist) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      for (let j = 0; j < broadleafPlacements.length; j++) {
        if (Math.hypot(x - broadleafPlacements[j].x, z - broadleafPlacements[j].z) < minDist) {
          tooClose = true;
          break;
        }
      }
    }
    if (tooClose) continue;

    // Broadleaf sunlit trees favor lower warm meadows/harbor hillsides; pines favor highlands & ridges
    const isBroadleaf = h < 12.5 && rng() < 0.44;
    const entry = {
      x,
      y: h,
      z,
      scale: (isBroadleaf ? 0.88 : 0.85) + rng() * 0.72,
      rotY: rng() * Math.PI * 2,
      leanX: (rng() - 0.5) * 0.1,
      leanZ: (rng() - 0.5) * 0.1,
      hueShift: rng(),
    };

    if (isBroadleaf) {
      broadleafPlacements.push(entry);
    } else {
      pinePlacements.push(entry);
    }
  }

  // Add windswept trees atop each floating sky island (ringed outside center crystal)
  SKY_ISLANDS.forEach((island, idx) => {
    const sRng = createSeededRng(9100 + idx * 41);
    const count = 5;
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + sRng() * 0.55;
      const dist = island.radius * (0.48 + sRng() * 0.3);
      const x = island.x + Math.cos(a) * dist;
      const z = island.z + Math.sin(a) * dist;
      const hit = getSkyIslandSurfaceAt(x, z);
      if (!hit) continue;
      (k % 2 === 0 ? broadleafPlacements : pinePlacements).push({
        x,
        y: hit.height,
        z,
        scale: 0.74 + sRng() * 0.42,
        rotY: sRng() * Math.PI * 2,
        leanX: (sRng() - 0.5) * 0.12,
        leanZ: (sRng() - 0.5) * 0.12,
        hueShift: sRng(),
      });
    }
  });

  const group = new THREE.Group();
  group.name = 'SkycrestPainterlyForest';

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x6b4b36,
    map: textures.bark,
    roughness: 0.94,
    metalness: 0.02,
  });

  const pineLeafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.foliage,
    roughness: 0.82,
    metalness: 0.02,
    flatShading: true,
  });

  const broadleafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.foliage,
    roughness: 0.78,
    metalness: 0.02,
    flatShading: true,
  });

  const foliageWind = {
    uTime: { value: 0 },
    uWindSway: { value: 0.55 },
  };

  function applyFoliageWind(mat, cacheKey) {
    mat.customProgramCacheKey = () => cacheKey;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = foliageWind.uTime;
      shader.uniforms.uWindSway = foliageWind.uWindSway;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform float uWindSway;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #else
            vec3 instOrigin = vec3(0.0);
          #endif
          float canopy = max(transformed.y + 0.35, 0.0);
          float phase = instOrigin.x * 0.17 + instOrigin.z * 0.13;
          transformed.x += sin(uTime * 1.18 + phase) * uWindSway * canopy * 0.038;
          transformed.z += cos(uTime * 0.93 + phase * 1.17) * uWindSway * canopy * 0.028;`
        );
    };
  }

  applyFoliageWind(pineLeafMat, 'skycrest-pine-wind-v1');
  applyFoliageWind(broadleafMat, 'skycrest-broadleaf-wind-v1');

  // Sculpted tapered bark trunk
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.42, 3.6, 6);
  trunkGeo.translate(0, 1.8, 0);

  // Sculpted organic painterly foliage clusters (crisp BotW faceted silhouettes, low poly cost)
  const boughGeo = new THREE.IcosahedronGeometry(1.55, 0);
  const bPos = boughGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    const vx = bPos.getX(i);
    const vy = bPos.getY(i);
    const vz = bPos.getZ(i);
    const squashY = vy > 0 ? 0.86 : 0.54;
    const ruff = 1.0 + Math.sin(vx * 3.1 + vz * 2.7) * 0.14;
    bPos.setXYZ(i, vx * ruff, vy * squashY * ruff, vz * ruff);
  }
  boughGeo.computeVertexNormals();

  // Broadleaf fluffy canopy puff
  const canopyGeo = new THREE.IcosahedronGeometry(1.75, 0);
  const cPos = canopyGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    const vx = cPos.getX(i);
    const vy = cPos.getY(i);
    const vz = cPos.getZ(i);
    const ruff = 1.0 + Math.cos(vx * 2.6 - vz * 2.9 + vy * 2.1) * 0.12;
    cPos.setXYZ(i, vx * ruff * 1.12, vy * ruff * 0.82, vz * ruff * 1.08);
  }
  canopyGeo.computeVertexNormals();

  const totalTrunks = pinePlacements.length + broadleafPlacements.length;
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, barkMat, totalTrunks);
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;

  // 4 layered asymmetric foliage clusters per pine tree
  const pineClusterCount = pinePlacements.length * 4;
  const pineMesh = new THREE.InstancedMesh(boughGeo, pineLeafMat, pineClusterCount);
  pineMesh.castShadow = true;
  pineMesh.receiveShadow = true;

  // 3 lush painterly foliage puffs per broadleaf tree
  const broadClusterCount = broadleafPlacements.length * 3;
  const broadMesh = new THREE.InstancedMesh(canopyGeo, broadleafMat, broadClusterCount);
  broadMesh.castShadow = true;
  broadMesh.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();
  const pineDark = new THREE.Color(0x28543a);
  const pineMid = new THREE.Color(0x3a7047);
  const pineSun = new THREE.Color(0x558f51);

  const broadOlive = new THREE.Color(0x5f9446);
  const broadWarm = new THREE.Color(0x88b44c);
  const broadGolden = new THREE.Color(0xb8a846);

  let trunkIdx = 0;
  let pineIdx = 0;

  for (let i = 0; i < pinePlacements.length; i++) {
    const p = pinePlacements[i];
    const s = p.scale;

    dummy.position.set(p.x, p.y - 0.35, p.z);
    dummy.rotation.set(p.leanX, p.rotY, p.leanZ);
    dummy.scale.set(s * 0.9, s * 1.15, s * 0.9);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(trunkIdx++, dummy.matrix);

    const tiers = [
      { y: 2.8, rx: 1.38, ry: 0.95, ox: 0.18, oz: -0.1, tint: 0.0 },
      { y: 4.5, rx: 1.15, ry: 0.92, ox: -0.16, oz: 0.14, tint: 0.35 },
      { y: 6.0, rx: 0.88, ry: 0.86, ox: 0.1, oz: 0.12, tint: 0.68 },
      { y: 7.25, rx: 0.56, ry: 0.78, ox: 0.0, oz: 0.0, tint: 1.0 },
    ];
    for (let t = 0; t < tiers.length; t++) {
      const tier = tiers[t];
      const cosR = Math.cos(p.rotY);
      const sinR = Math.sin(p.rotY);
      const wx = p.x + (tier.ox * cosR - tier.oz * sinR) * s;
      const wz = p.z + (tier.ox * sinR + tier.oz * cosR) * s;

      dummy.position.set(wx, p.y + tier.y * s - 0.35, wz);
      dummy.rotation.set(p.leanX, p.rotY + t * 1.1, p.leanZ);
      dummy.scale.set(tier.rx * s, tier.ry * s, tier.rx * s);
      dummy.updateMatrix();
      pineMesh.setMatrixAt(pineIdx, dummy.matrix);

      colorTmp
        .copy(pineDark)
        .lerp(pineMid, clamp(tier.tint * 0.8 + p.hueShift * 0.35, 0, 1))
        .lerp(pineSun, clamp((tier.tint - 0.45) * 1.35, 0, 0.7));
      pineMesh.setColorAt(pineIdx, colorTmp);
      pineIdx++;
    }
  }

  let broadIdx = 0;
  for (let i = 0; i < broadleafPlacements.length; i++) {
    const b = broadleafPlacements[i];
    const s = b.scale;

    dummy.position.set(b.x, b.y - 0.35, b.z);
    dummy.rotation.set(b.leanX * 1.4, b.rotY, b.leanZ * 1.4);
    dummy.scale.set(s * 1.05, s * 0.92, s * 1.05);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(trunkIdx++, dummy.matrix);

    const puffs = [
      { y: 3.6, ox: -0.95, oz: 0.35, sc: 0.95, lift: 0.1 },
      { y: 3.9, ox: 0.92, oz: -0.42, sc: 0.92, lift: 0.45 },
      { y: 4.85, ox: 0.05, oz: 0.1, sc: 1.12, lift: 0.95 },
    ];
    for (let k = 0; k < puffs.length; k++) {
      const pf = puffs[k];
      const cosR = Math.cos(b.rotY);
      const sinR = Math.sin(b.rotY);
      dummy.position.set(
        b.x + (pf.ox * cosR - pf.oz * sinR) * s,
        b.y + pf.y * s - 0.3,
        b.z + (pf.ox * sinR + pf.oz * cosR) * s
      );
      dummy.rotation.set(b.leanX, b.rotY + k * 1.6, b.leanZ);
      dummy.scale.setScalar(pf.sc * s);
      dummy.updateMatrix();
      broadMesh.setMatrixAt(broadIdx, dummy.matrix);

      colorTmp.copy(broadOlive).lerp(broadWarm, clamp(pf.lift * 0.75 + b.hueShift * 0.3, 0, 1));
      if (b.hueShift > 0.78) {
        colorTmp.lerp(broadGolden, 0.45 * pf.lift);
      }
      broadMesh.setColorAt(broadIdx, colorTmp);
      broadIdx++;
    }
  }

  trunkMesh.instanceMatrix.needsUpdate = true;
  pineMesh.instanceMatrix.needsUpdate = true;
  broadMesh.instanceMatrix.needsUpdate = true;
  if (pineMesh.instanceColor) pineMesh.instanceColor.needsUpdate = true;
  if (broadMesh.instanceColor) broadMesh.instanceColor.needsUpdate = true;

  group.add(trunkMesh, pineMesh, broadMesh);
  group.userData.foliageWind = foliageWind;
  return group;
}

// ---------------------------------------------------------------------------
// Sculpted Painterly Boulders & Coastal Rock Outcrops
// ---------------------------------------------------------------------------

function createRocks(textures) {
  const rng = createSeededRng(733177);
  const placements = [];

  for (let i = 0; i < 320 && placements.length < 95; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 10 + Math.sqrt(rng()) * (ISLAND_RADIUS * 0.92);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (isNearTownFeature(x, z, 2.8)) continue;

    const h = getTerrainHeight(x, z);
    if (h < -0.6 || h > 36) continue;

    placements.push({
      x,
      y: h,
      z,
      sx: 1.0 + rng() * 2.5,
      sy: 0.65 + rng() * 1.45,
      sz: 1.0 + rng() * 2.3,
      rx: rng() * Math.PI,
      ry: rng() * Math.PI * 2,
      rz: rng() * Math.PI,
      shade: 0.78 + rng() * 0.34,
    });
  }

  SKY_ISLANDS.forEach((island, idx) => {
    const sRng = createSeededRng(5400 + idx * 71);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + sRng() * 0.9;
      const dist = island.radius * (0.4 + sRng() * 0.42);
      const x = island.x + Math.cos(a) * dist;
      const z = island.z + Math.sin(a) * dist;
      const hit = getSkyIslandSurfaceAt(x, z);
      if (!hit) continue;
      placements.push({
        x,
        y: hit.height,
        z,
        sx: 0.95 + sRng() * 1.2,
        sy: 0.65 + sRng() * 0.85,
        sz: 0.9 + sRng() * 1.15,
        rx: sRng() * Math.PI,
        ry: sRng() * Math.PI * 2,
        rz: sRng() * Math.PI,
        shade: 0.85 + sRng() * 0.25,
      });
    }
  });

  const geo = new THREE.DodecahedronGeometry(1.0, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n = 1 + Math.sin(vx * 3.7 + vz * 2.9) * 0.14 + Math.cos(vy * 4.1) * 0.08;
    pos.setXYZ(i, vx * n, vy * n, vz * n);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.rock,
    bumpMap: textures.bump,
    bumpScale: 0.22,
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, placements.length);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'SkycrestRocks';

  const dummy = new THREE.Object3D();
  const baseTone = new THREE.Color(0x8a8278);
  const col = new THREE.Color();

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    dummy.position.set(p.x, p.y + p.sy * 0.22, p.z);
    dummy.rotation.set(p.rx, p.ry, p.rz);
    dummy.scale.set(p.sx, p.sy, p.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    col.copy(baseTone).multiplyScalar(p.shade);
    mesh.setColorAt(i, col);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  return mesh;
}

// ---------------------------------------------------------------------------
// Painterly Drifting Cloud Banks (weather-reactive darkening & opacity)
// ---------------------------------------------------------------------------

function createClouds() {
  const rng = createSeededRng(88421);
  const root = new THREE.Group();
  root.name = 'SkycrestClouds';

  const puffGeo = new THREE.IcosahedronGeometry(1, 1);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: SKY_PRESETS[0].cloudColor,
    roughness: 0.96,
    metalness: 0.0,
    transparent: true,
    opacity: 0.92,
  });

  const clouds = [];
  const puffLocals = [];
  const cloudCount = 22;
  const wrapExtent = 540;

  for (let i = 0; i < cloudCount; i++) {
    const x = (rng() - 0.5) * wrapExtent * 2;
    const z = (rng() - 0.5) * wrapExtent * 2;
    const y = 78 + rng() * 58;
    const puffCount = 3 + Math.floor(rng() * 4);
    const puffStart = puffLocals.length;

    for (let p = 0; p < puffCount; p++) {
      puffLocals.push({
        ox: (p - (puffCount - 1) * 0.5) * (6.2 + rng() * 4.5),
        oy: (rng() - 0.35) * 3.0,
        oz: (rng() - 0.5) * 7.5,
        sx: 8.5 + rng() * 11.5,
        sy: 4.2 + rng() * 5.0,
        sz: 7.5 + rng() * 10.0,
      });
    }

    clouds.push({
      x,
      y,
      z,
      puffStart,
      puffCount,
      baseSpeed: 2.0 + rng() * 3.2,
      bobPhase: rng() * Math.PI * 2,
      baseY: y,
      wrapExtent,
    });
  }

  const puffMesh = new THREE.InstancedMesh(puffGeo, cloudMat, puffLocals.length);
  puffMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  puffMesh.frustumCulled = true;
  puffMesh.name = 'SkycrestCloudPuffs';
  puffMesh.castShadow = false;
  puffMesh.receiveShadow = false;
  root.add(puffMesh);

  const dummy = new THREE.Object3D();

  function syncInstances() {
    let idx = 0;
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      for (let p = 0; p < c.puffCount; p++) {
        const local = puffLocals[c.puffStart + p];
        dummy.position.set(c.x + local.ox, c.y + local.oy, c.z + local.oz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(local.sx, local.sy, local.sz);
        dummy.updateMatrix();
        puffMesh.setMatrixAt(idx++, dummy.matrix);
      }
    }
    puffMesh.instanceMatrix.needsUpdate = true;
    puffMesh.computeBoundingSphere();
  }

  syncInstances();
  return { root, clouds, material: cloudMat, puffMesh, syncInstances };
}

// ---------------------------------------------------------------------------
// Public World Factory
// ---------------------------------------------------------------------------

export function createWorld(scene, renderer) {
  let presetIndex = 0;
  const sunDir = new THREE.Vector3(...SKY_PRESETS[0].sunPosition).normalize();

  // Procedural painterly texture library
  const textures = {
    grass: createPainterlyGrassTexture(),
    rock: createPainterlyRockTexture(),
    path: createPainterlyPathTexture(),
    bump: createTerrainBumpTexture(),
    foliage: createFoliageTexture(),
    bark: createBarkTexture(),
  };

  if (renderer && renderer.capabilities) {
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    Object.values(textures).forEach((t) => {
      t.anisotropy = maxAniso;
    });
  }

  // 1. Sky Dome
  const sky = createSkyDome();
  scene.add(sky.mesh);

  // 2. Lush Exponential Aerial-Perspective Fog (FogExp2)
  const fog = new THREE.FogExp2(SKY_PRESETS[0].fogColor, 0.00145);
  scene.fog = fog;

  // 3. Lighting Rig (wide shadow frustum covering 220u island + Cresthaven Harbor)
  const sunLight = new THREE.DirectionalLight(
    SKY_PRESETS[0].sunColor,
    SKY_PRESETS[0].sunIntensity
  );
  sunLight.position.set(...SKY_PRESETS[0].sunPosition);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 25;
  sunLight.shadow.camera.far = 700;
  const shadowExtent = 235;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.06;
  scene.add(sunLight);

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

  // 4. Painterly Main Island, Ocean, Sky Islands, Organic Forest, Rocks, Clouds
  const mainIsland = createMainIsland(textures, sunDir);
  scene.add(mainIsland.mesh);

  const ocean = createOcean();
  scene.add(ocean.mesh);

  const skyIslands = createSkyIslands(textures);
  scene.add(skyIslands.root);

  const forest = createPainterlyForest(textures);
  scene.add(forest);

  const rocks = createRocks(textures);
  scene.add(rocks);

  const cloudSystem = createClouds();
  scene.add(cloudSystem.root);

  // Live weather modifier state (blended every frame by weather.js)
  const weatherMod = {
    fogDensityMul: 1.0,
    fogColorBlend: 0.0,
    fogTint: new THREE.Color(0xd8ecff),
    lightDim: 1.0,
    cloudDarken: 0.0,
    cloudOpacity: 0.92,
    waveChop: 1.0,
    wetness: 0.0,
    lightningFlash: 0.0,
  };

  // Reusable colors for zero-GC updates
  const tmpFogColor = new THREE.Color();
  const tmpCloudColor = new THREE.Color();
  const tmpStormCloud = new THREE.Color(0x3a4659);
  const tmpLightningFog = new THREE.Color(0xbcd8ff);
  const tmpLightningCloud = new THREE.Color(0xdceaff);
  const tmpHorizonColor = new THREE.Color();
  const tmpWaterColor = new THREE.Color();
  const tmpDeepColor = new THREE.Color();
  let lastFogTintHex = weatherMod.fogTint.getHex();

  function fogDensityForPreset(preset) {
    return preset.id === 'starlight' ? 0.00175 : preset.id === 'golden-sunset' ? 0.0016 : 0.00142;
  }

  function nightBaseForPreset(preset) {
    return preset.id === 'starlight' ? 1.0 : preset.id === 'golden-sunset' ? 0.62 : 0.0;
  }

  function makeSkySnapshot(preset) {
    return {
      skyTop: new THREE.Color(preset.skyTop),
      skyHorizon: new THREE.Color(preset.skyHorizon),
      skyBottom: new THREE.Color(preset.skyBottom),
      fogColor: new THREE.Color(preset.fogColor),
      sunColor: new THREE.Color(preset.sunColor),
      sunPosition: new THREE.Vector3(...preset.sunPosition),
      hemiSky: new THREE.Color(preset.hemiSky),
      hemiGround: new THREE.Color(preset.hemiGround),
      ambientColor: new THREE.Color(preset.ambientColor),
      waterColor: new THREE.Color(preset.waterColor),
      waterDeepColor: new THREE.Color(preset.waterDeepColor),
      cloudColor: new THREE.Color(preset.cloudColor),
      starOpacity: preset.starOpacity,
      sunIntensity: preset.sunIntensity,
      hemiIntensity: preset.hemiIntensity,
      ambientIntensity: preset.ambientIntensity,
      exposure: preset.exposure,
      fogDensity: fogDensityForPreset(preset),
      nightBase: nightBaseForPreset(preset),
    };
  }

  function copySkySnapshot(dst, src) {
    dst.skyTop.copy(src.skyTop);
    dst.skyHorizon.copy(src.skyHorizon);
    dst.skyBottom.copy(src.skyBottom);
    dst.fogColor.copy(src.fogColor);
    dst.sunColor.copy(src.sunColor);
    dst.sunPosition.copy(src.sunPosition);
    dst.hemiSky.copy(src.hemiSky);
    dst.hemiGround.copy(src.hemiGround);
    dst.ambientColor.copy(src.ambientColor);
    dst.waterColor.copy(src.waterColor);
    dst.waterDeepColor.copy(src.waterDeepColor);
    dst.cloudColor.copy(src.cloudColor);
    dst.starOpacity = src.starOpacity;
    dst.sunIntensity = src.sunIntensity;
    dst.hemiIntensity = src.hemiIntensity;
    dst.ambientIntensity = src.ambientIntensity;
    dst.exposure = src.exposure;
    dst.fogDensity = src.fogDensity;
    dst.nightBase = src.nightBase;
  }

  function lerpSkySnapshot(dst, a, b, t) {
    dst.skyTop.copy(a.skyTop).lerp(b.skyTop, t);
    dst.skyHorizon.copy(a.skyHorizon).lerp(b.skyHorizon, t);
    dst.skyBottom.copy(a.skyBottom).lerp(b.skyBottom, t);
    dst.fogColor.copy(a.fogColor).lerp(b.fogColor, t);
    dst.sunColor.copy(a.sunColor).lerp(b.sunColor, t);
    dst.sunPosition.copy(a.sunPosition).lerp(b.sunPosition, t);
    dst.hemiSky.copy(a.hemiSky).lerp(b.hemiSky, t);
    dst.hemiGround.copy(a.hemiGround).lerp(b.hemiGround, t);
    dst.ambientColor.copy(a.ambientColor).lerp(b.ambientColor, t);
    dst.waterColor.copy(a.waterColor).lerp(b.waterColor, t);
    dst.waterDeepColor.copy(a.waterDeepColor).lerp(b.waterDeepColor, t);
    dst.cloudColor.copy(a.cloudColor).lerp(b.cloudColor, t);
    dst.starOpacity = lerp(a.starOpacity, b.starOpacity, t);
    dst.sunIntensity = lerp(a.sunIntensity, b.sunIntensity, t);
    dst.hemiIntensity = lerp(a.hemiIntensity, b.hemiIntensity, t);
    dst.ambientIntensity = lerp(a.ambientIntensity, b.ambientIntensity, t);
    dst.exposure = lerp(a.exposure, b.exposure, t);
    dst.fogDensity = lerp(a.fogDensity, b.fogDensity, t);
    dst.nightBase = lerp(a.nightBase, b.nightBase, t);
  }

  const skyFrom = makeSkySnapshot(SKY_PRESETS[0]);
  const skyTo = makeSkySnapshot(SKY_PRESETS[0]);
  const skyLive = makeSkySnapshot(SKY_PRESETS[0]);
  let skyBlendProgress = 1;

  function recomputeAtmosphere() {
    const live = skyLive;
    const baseFogDensity = live.fogDensity;

    // Fog color & exponential density
    tmpFogColor.copy(live.fogColor);
    if (weatherMod.fogColorBlend > 0.001) {
      tmpFogColor.lerp(weatherMod.fogTint, clamp(weatherMod.fogColorBlend, 0, 0.92));
    }
    if (weatherMod.lightningFlash > 0.005) {
      tmpFogColor.lerp(tmpLightningFog, weatherMod.lightningFlash * 0.35);
    }
    fog.color.copy(tmpFogColor);
    fog.density = baseFogDensity * clamp(weatherMod.fogDensityMul, 0.7, 4.5);

    // Sky Dome
    sky.uniforms.uTopColor.value.copy(live.skyTop);
    tmpHorizonColor.copy(live.skyHorizon);
    if (weatherMod.fogColorBlend > 0.001) {
      tmpHorizonColor.lerp(weatherMod.fogTint, clamp(weatherMod.fogColorBlend * 0.65, 0, 0.75));
    }
    sky.uniforms.uHorizonColor.value.copy(tmpHorizonColor);
    sky.uniforms.uBottomColor.value.copy(live.skyBottom);
    sky.uniforms.uSunColor.value.copy(live.sunColor);
    sunDir.copy(live.sunPosition).normalize();
    sky.uniforms.uSunDir.value.copy(sunDir);
    sky.uniforms.uStarOpacity.value = live.starOpacity;
    sky.uniforms.uOvercast.value = clamp(
      weatherMod.cloudDarken * 0.85 + weatherMod.fogColorBlend * 0.35,
      0,
      1
    );
    sky.uniforms.uOvercastColor.value.copy(weatherMod.fogTint);
    sky.uniforms.uLightningFlash.value = weatherMod.lightningFlash;

    // Lights (dimmed in rain/fog/storm, briefly boosted during lightning)
    const dim = clamp(weatherMod.lightDim, 0.25, 1.15);
    const flashBoost = weatherMod.lightningFlash * 1.45;
    sunLight.color.copy(live.sunColor);
    sunLight.intensity = live.sunIntensity * dim + flashBoost;
    sunLight.position.copy(live.sunPosition);

    hemiLight.color.copy(live.hemiSky);
    hemiLight.groundColor.copy(live.hemiGround);
    hemiLight.intensity = live.hemiIntensity * lerp(1.0, dim, 0.55) + flashBoost * 0.45;

    ambientLight.color.copy(live.ambientColor);
    ambientLight.intensity = live.ambientIntensity * lerp(1.0, dim, 0.35) + flashBoost * 0.3;

    // Terrain shader uniforms
    mainIsland.uniforms.uWetness.value = clamp(weatherMod.wetness, 0, 1);
    mainIsland.uniforms.uSunDir.value.copy(sunDir);
    mainIsland.uniforms.uSunColor.value.copy(live.sunColor);

    // Ocean shader uniforms
    tmpWaterColor.copy(live.waterColor);
    tmpDeepColor.copy(live.waterDeepColor);
    if (weatherMod.cloudDarken > 0.01) {
      tmpWaterColor.lerp(tmpStormCloud, weatherMod.cloudDarken * 0.45);
      tmpDeepColor.lerp(tmpStormCloud, weatherMod.cloudDarken * 0.35);
    }
    ocean.uniforms.uWaterColor.value.copy(tmpWaterColor);
    ocean.uniforms.uDeepColor.value.copy(tmpDeepColor);
    ocean.uniforms.uSunColor.value.copy(live.sunColor);
    ocean.uniforms.uSunDir.value.copy(sunDir);
    ocean.uniforms.uSkyHorizon.value.copy(tmpHorizonColor);
    ocean.uniforms.uFogColor.value.copy(tmpFogColor);
    ocean.uniforms.uFogDensity.value = fog.density;
    ocean.uniforms.uWaveChop.value = weatherMod.waveChop;
    ocean.uniforms.uLightningFlash.value = weatherMod.lightningFlash;

    // Clouds
    tmpCloudColor.copy(live.cloudColor);
    if (weatherMod.cloudDarken > 0.005) {
      tmpCloudColor.lerp(tmpStormCloud, clamp(weatherMod.cloudDarken * 0.88, 0, 0.88));
    }
    if (weatherMod.lightningFlash > 0.005) {
      tmpCloudColor.lerp(tmpLightningCloud, weatherMod.lightningFlash * 0.55);
    }
    cloudSystem.material.color.copy(tmpCloudColor);
    cloudSystem.material.opacity = clamp(weatherMod.cloudOpacity, 0.65, 1.0);

    // Renderer tone mapping exposure
    if (renderer) {
      renderer.toneMappingExposure =
        live.exposure * lerp(1.0, 0.92, weatherMod.cloudDarken) + weatherMod.lightningFlash * 0.22;
    }
  }

  function resolvePresetIndex(indexOrName) {
    if (typeof indexOrName === 'number' && Number.isFinite(indexOrName)) {
      const len = SKY_PRESETS.length;
      return ((Math.floor(indexOrName) % len) + len) % len;
    }
    if (typeof indexOrName === 'string') {
      const needle = indexOrName.trim().toLowerCase();
      const idx = SKY_PRESETS.findIndex(
        (p) => p.id.toLowerCase() === needle || p.name.toLowerCase() === needle
      );
      if (idx !== -1) return idx;
    }
    return presetIndex;
  }

  function setSkyPreset(indexOrName) {
    const nextIndex = resolvePresetIndex(indexOrName);
    if (nextIndex === presetIndex && skyBlendProgress >= 1) {
      recomputeAtmosphere();
      return SKY_PRESETS[presetIndex];
    }
    copySkySnapshot(skyFrom, skyLive);
    copySkySnapshot(skyTo, makeSkySnapshot(SKY_PRESETS[nextIndex]));
    presetIndex = nextIndex;
    skyBlendProgress = 0;
    recomputeAtmosphere();
    return SKY_PRESETS[presetIndex];
  }

  function cycleSkyPreset() {
    return setSkyPreset((presetIndex + 1) % SKY_PRESETS.length);
  }

  function applyWeatherVisuals(state) {
    if (!state) return;
    let dirty = false;
    const eps = 1e-4;
    if (typeof state.fogDensityMul === 'number' && Math.abs(state.fogDensityMul - weatherMod.fogDensityMul) > eps) {
      weatherMod.fogDensityMul = state.fogDensityMul;
      dirty = true;
    }
    if (typeof state.fogColorBlend === 'number' && Math.abs(state.fogColorBlend - weatherMod.fogColorBlend) > eps) {
      weatherMod.fogColorBlend = state.fogColorBlend;
      dirty = true;
    }
    if (typeof state.fogTint === 'number' && state.fogTint !== lastFogTintHex) {
      lastFogTintHex = state.fogTint;
      weatherMod.fogTint.setHex(state.fogTint);
      dirty = true;
    }
    if (typeof state.lightDim === 'number' && Math.abs(state.lightDim - weatherMod.lightDim) > eps) {
      weatherMod.lightDim = state.lightDim;
      dirty = true;
    }
    if (typeof state.cloudDarken === 'number' && Math.abs(state.cloudDarken - weatherMod.cloudDarken) > eps) {
      weatherMod.cloudDarken = state.cloudDarken;
      dirty = true;
    }
    if (typeof state.cloudOpacity === 'number' && Math.abs(state.cloudOpacity - weatherMod.cloudOpacity) > eps) {
      weatherMod.cloudOpacity = state.cloudOpacity;
      dirty = true;
    }
    if (typeof state.waveChop === 'number' && Math.abs(state.waveChop - weatherMod.waveChop) > eps) {
      weatherMod.waveChop = state.waveChop;
      dirty = true;
    }
    if (typeof state.wetness === 'number' && Math.abs(state.wetness - weatherMod.wetness) > eps) {
      weatherMod.wetness = state.wetness;
      dirty = true;
    }
    if (typeof state.lightningFlash === 'number' && Math.abs(state.lightningFlash - weatherMod.lightningFlash) > eps) {
      weatherMod.lightningFlash = state.lightningFlash;
      dirty = true;
    }
    if (dirty) {
      recomputeAtmosphere();
    }
  }

  function getNightFactor() {
    const stormGlow = clamp(weatherMod.cloudDarken * 0.45 + (weatherMod.fogColorBlend > 0.5 ? 0.2 : 0), 0, 0.55);
    return clamp(Math.max(skyLive.nightBase, stormGlow), 0, 1);
  }

  function update(dt, elapsedTime, focusPos) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    const t = elapsedTime || 0;

    sky.uniforms.uTime.value = t;
    ocean.uniforms.uTime.value = t;

    if (skyBlendProgress < 1) {
      skyBlendProgress = advanceBlend(skyBlendProgress, safeDt, SKY_BLEND_DURATION);
      lerpSkySnapshot(skyLive, skyFrom, skyTo, easeInOutSmooth(skyBlendProgress));
      recomputeAtmosphere();
    }

    if (forest.userData.foliageWind) {
      forest.userData.foliageWind.uTime.value = t;
      forest.userData.foliageWind.uWindSway.value = 0.42 + weatherMod.cloudDarken * 0.85 + weatherMod.waveChop * 0.12;
    }

    if (focusPos) {
      sky.mesh.position.set(focusPos.x, 0, focusPos.z);
    }

    // Drift clouds faster when windy/stormy
    const speedMul = 1.0 + weatherMod.cloudDarken * 1.6;
    for (let i = 0; i < cloudSystem.clouds.length; i++) {
      const c = cloudSystem.clouds[i];
      c.x += c.baseSpeed * speedMul * safeDt;
      c.z += c.baseSpeed * 0.22 * speedMul * safeDt;
      if (c.x > c.wrapExtent) c.x = -c.wrapExtent;
      if (c.z > c.wrapExtent) c.z = -c.wrapExtent;
      c.y = c.baseY + Math.sin(t * 0.35 + c.bobPhase) * 1.4;
    }
    cloudSystem.syncInstances();

    // Animate sky-island levitation rings & mist waterfalls
    for (let i = 0; i < skyIslands.rings.length; i++) {
      const r = skyIslands.rings[i];
      r.mesh.rotation.z = t * (0.28 + i * 0.06);
      r.mesh.position.y = r.baseY + Math.sin(t * 1.35 + r.phase) * 0.45;
    }
    for (let i = 0; i < skyIslands.waterfalls.length; i++) {
      const wf = skyIslands.waterfalls[i];
      wf.mat.opacity = 0.26 + Math.sin(t * 2.8 + wf.phase) * 0.08;
    }
  }

  // Apply initial Daylight preset
  setSkyPreset(0);

  return {
    presets: SKY_PRESETS,
    getPresetIndex: () => presetIndex,
    getCurrentPreset: () => SKY_PRESETS[presetIndex],
    setSkyPreset,
    cycleSkyPreset,
    applyWeatherVisuals,
    getNightFactor,
    update,
  };
}
