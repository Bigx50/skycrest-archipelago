import * as THREE from 'three';

/**
 * Instanced camera-facing quads with per-instance opacity.
 * One draw call for mist, lantern glow, and similar additive/soft sprites.
 */
export function createInstancedBillboards({
  count,
  map = null,
  color = 0xffffff,
  blending = THREE.NormalBlending,
  depthWrite = false,
  fog = true,
  renderOrder = 0,
  name = 'InstancedBillboards',
} = {}) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const opacity = new Float32Array(count);
  const opacityAttr = new THREE.InstancedBufferAttribute(opacity, 1);
  opacityAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aOpacity', opacityAttr);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uColor: { value: new THREE.Color(color) },
      uUseMap: { value: map ? 1 : 0 },
      uFogColor: { value: new THREE.Color(0xb8dcf0) },
      uFogDensity: { value: 0.00145 },
      uUseFog: { value: fog ? 1 : 0 },
    },
    transparent: true,
    depthWrite,
    blending,
    side: THREE.DoubleSide,
    fog: false,
    vertexShader: /* glsl */ `
      attribute float aOpacity;
      varying vec2 vUv;
      varying float vOpacity;
      varying float vFogDepth;
      void main() {
        vUv = uv;
        vOpacity = aOpacity;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float sx = length(instanceMatrix[0].xyz);
        float sy = length(instanceMatrix[1].xyz);
        mvPosition.xy += position.xy * vec2(sx, sy);
        vFogDepth = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      uniform float uUseMap;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uUseFog;
      varying vec2 vUv;
      varying float vOpacity;
      varying float vFogDepth;
      void main() {
        vec4 texel = uUseMap > 0.5 ? texture2D(uMap, vUv) : vec4(1.0);
        float alpha = texel.a * vOpacity;
        if (alpha < 0.01) discard;
        vec3 col = texel.rgb * uColor;
        if (uUseFog > 0.5) {
          float fogFactor = 1.0 - exp(-pow(vFogDepth * uFogDensity, 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        }
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.name = name;
  mesh.renderOrder = renderOrder;
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  const dummy = new THREE.Object3D();

  function setInstance(index, x, y, z, scaleX, scaleY, instanceOpacity) {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(scaleX, scaleY, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
    opacity[index] = instanceOpacity;
  }

  function commit() {
    mesh.instanceMatrix.needsUpdate = true;
    opacityAttr.needsUpdate = true;
  }

  function setFog(fogColor, fogDensity) {
    if (fogColor) material.uniforms.uFogColor.value.copy(fogColor);
    if (typeof fogDensity === 'number') material.uniforms.uFogDensity.value = fogDensity;
  }

  function dispose() {
    geometry.dispose();
    material.dispose();
  }

  return { mesh, material, geometry, opacity, setInstance, commit, setFog, dispose };
}

/**
 * Instanced horizontal mist cards that keep independent transforms and opacity.
 */
export function createInstancedPlanes({
  count,
  map = null,
  color = 0xffffff,
  blending = THREE.NormalBlending,
  depthWrite = false,
  fog = true,
  renderOrder = 0,
  name = 'InstancedPlanes',
} = {}) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.rotateX(-Math.PI * 0.5);
  const opacity = new Float32Array(count);
  const opacityAttr = new THREE.InstancedBufferAttribute(opacity, 1);
  opacityAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aOpacity', opacityAttr);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uColor: { value: new THREE.Color(color) },
      uUseMap: { value: map ? 1 : 0 },
      uFogColor: { value: new THREE.Color(0xb8dcf0) },
      uFogDensity: { value: 0.00145 },
      uUseFog: { value: fog ? 1 : 0 },
    },
    transparent: true,
    depthWrite,
    blending,
    side: THREE.DoubleSide,
    fog: false,
    vertexShader: /* glsl */ `
      attribute float aOpacity;
      varying vec2 vUv;
      varying float vOpacity;
      varying float vFogDepth;
      void main() {
        vUv = uv;
        vOpacity = aOpacity;
        vec4 world = instanceMatrix * vec4(position, 1.0);
        vec4 mvPosition = modelViewMatrix * world;
        vFogDepth = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      uniform float uUseMap;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uUseFog;
      varying vec2 vUv;
      varying float vOpacity;
      varying float vFogDepth;
      void main() {
        vec4 texel = uUseMap > 0.5 ? texture2D(uMap, vUv) : vec4(1.0);
        float alpha = texel.a * vOpacity;
        if (alpha < 0.01) discard;
        vec3 col = texel.rgb * uColor;
        if (uUseFog > 0.5) {
          float fogFactor = 1.0 - exp(-pow(vFogDepth * uFogDensity, 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        }
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.name = name;
  mesh.renderOrder = renderOrder;

  const dummy = new THREE.Object3D();

  function setInstance(index, x, y, z, scaleX, scaleZ, rotY, instanceOpacity) {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(scaleX, 1, scaleZ);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
    opacity[index] = instanceOpacity;
  }

  function commit() {
    mesh.instanceMatrix.needsUpdate = true;
    opacityAttr.needsUpdate = true;
  }

  function setFog(fogColor, fogDensity) {
    if (fogColor) material.uniforms.uFogColor.value.copy(fogColor);
    if (typeof fogDensity === 'number') material.uniforms.uFogDensity.value = fogDensity;
  }

  function dispose() {
    geometry.dispose();
    material.dispose();
  }

  return { mesh, material, geometry, opacity, setInstance, commit, setFog, dispose };
}
