import * as THREE from 'three';
import { createWorld } from './world.js';
import { createPlayerController } from './player.js';
import { createGameplay } from './gameplay.js';

const SKY_ICON_PATHS = {
  daylight:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  'golden-sunset':
    '<path d="M12 10V4"/><path d="M5.22 10.22l1.42 1.42"/><path d="M18.78 10.22l-1.42 1.42"/><path d="M2 18h20"/><path d="M6 18a6 6 0 0 1 12 0"/><path d="M5 22h14"/>',
  starlight:
    '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/><path d="M19 3v4M17 5h4"/>',
};

function isEditableTarget(target) {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function toHexColor(num) {
  return `#${(Number(num) & 0xffffff).toString(16).padStart(6, '0')}`;
}

function formatCameraLabel(mode) {
  return mode === 'orbit' ? 'Orbit' : 'Follow';
}

function init() {
  const canvas = document.getElementById('viewport');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    62,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.2,
    1600
  );

  // Instantiate world, player physics/camera, and crystal gameplay
  const world = createWorld(scene, renderer);
  const player = createPlayerController(scene, camera, renderer.domElement);
  const gameplay = createGameplay(scene);

  // DOM References
  const elLocation = document.getElementById('hud-location');
  const elCrystalCount = document.getElementById('hud-crystal-count');
  const elCrystalPips = document.getElementById('hud-crystal-pips');
  const elNearestName = document.getElementById('hud-nearest-name');
  const elNearestDist = document.getElementById('hud-nearest-dist');
  const elCompassArrow = document.getElementById('hud-compass-arrow');

  const btnSkyPreset = document.getElementById('btn-sky-preset');
  const elPresetName = document.getElementById('hud-preset-name');
  const elSkyIcon = document.getElementById('icon-sky');

  const btnCameraMode = document.getElementById('btn-camera-mode');
  const elCameraMode = document.getElementById('hud-camera-mode');

  const btnAudioMute = document.getElementById('btn-audio-mute');
  const elIconAudioOn = document.getElementById('icon-audio-on');
  const elIconAudioOff = document.getElementById('icon-audio-off');

  const elAltitude = document.getElementById('hud-altitude');
  const elSpeed = document.getElementById('hud-speed');
  const elFlightState = document.getElementById('hud-flight-state');
  const elBoostFill = document.getElementById('hud-boost-fill');
  const elBoostPct = document.getElementById('hud-boost-pct');

  const elControlsCard = document.getElementById('hud-controls');
  const btnControlsToggle = document.getElementById('btn-controls-toggle');

  const elToast = document.getElementById('crystal-toast');
  const elToastText = document.getElementById('crystal-toast-text');

  const elVictoryModal = document.getElementById('victory-modal');
  const btnVictoryReset = document.getElementById('btn-victory-reset');
  const btnVictoryClose = document.getElementById('btn-victory-close');

  // Build 8 crystal progress pips
  const pipElements = [];
  const initialCrystals = gameplay.getCrystals();
  elCrystalPips.innerHTML = '';
  initialCrystals.forEach((c) => {
    const pip = document.createElement('span');
    pip.className = 'crystal-pip';
    pip.setAttribute('role', 'listitem');
    pip.setAttribute('title', c.name);
    pip.style.setProperty('--pip-color', toHexColor(c.color ?? 0x56ecff));
    elCrystalPips.appendChild(pip);
    pipElements.push({ id: c.id, el: pip });
  });

  // UI Sync Helpers
  let toastTimeout = null;
  let victoryShown = false;

  function syncSkyUI(preset) {
    if (!preset) return;
    const presetId = preset.id || 'daylight';
    document.body.dataset.sky = presetId;
    elPresetName.textContent = preset.name || 'Daylight';
    if (elSkyIcon && SKY_ICON_PATHS[presetId]) {
      elSkyIcon.innerHTML = SKY_ICON_PATHS[presetId];
    }
  }

  function syncCameraUI(mode) {
    elCameraMode.textContent = formatCameraLabel(mode);
  }

  function syncMuteUI() {
    const muted = gameplay.isMuted();
    btnAudioMute.dataset.muted = String(muted);
    btnAudioMute.setAttribute('aria-pressed', String(muted));
    elIconAudioOn.style.display = muted ? 'none' : '';
    elIconAudioOff.style.display = muted ? '' : 'none';
  }

  function syncCrystalsUI() {
    const collected = gameplay.getCollectedCount();
    elCrystalCount.textContent = `${collected} / ${gameplay.totalCount}`;
    const list = gameplay.getCrystals();
    for (let i = 0; i < list.length && i < pipElements.length; i++) {
      pipElements[i].el.classList.toggle('collected', Boolean(list[i].collected));
    }
  }

  function showCollectionToast(crystal, collectedCount) {
    const hex = toHexColor(crystal.color ?? 0x56ecff);
    elToast.style.setProperty('--toast-color', hex);
    elToast.style.setProperty('--toast-glow', `${hex}88`);
    elToastText.textContent = `Collected: ${crystal.name} (${collectedCount}/${gameplay.totalCount})`;
    elToast.classList.add('visible');

    if (toastTimeout) clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => {
      elToast.classList.remove('visible');
    }, 3200);
  }

  function setVictoryModalVisible(visible) {
    elVictoryModal.classList.toggle('visible', visible);
    elVictoryModal.setAttribute('aria-hidden', String(!visible));
  }

  function cycleSkyPreset() {
    const preset = world.cycleSkyPreset();
    gameplay.playPresetChime(world.getPresetIndex());
    syncSkyUI(preset);
    return preset;
  }

  function setSkyPreset(idxOrName) {
    const preset = world.setSkyPreset(idxOrName);
    syncSkyUI(preset);
    return preset;
  }

  function toggleCameraMode() {
    const mode = player.toggleCameraMode();
    syncCameraUI(mode);
    return mode;
  }

  function toggleMute() {
    gameplay.setMuted(!gameplay.isMuted());
    syncMuteUI();
  }

  // Wire HUD Button Events
  btnSkyPreset.addEventListener('click', () => {
    gameplay.unlockAudio();
    cycleSkyPreset();
    btnSkyPreset.blur();
  });

  btnCameraMode.addEventListener('click', () => {
    gameplay.unlockAudio();
    toggleCameraMode();
    btnCameraMode.blur();
  });

  btnAudioMute.addEventListener('click', () => {
    gameplay.unlockAudio();
    toggleMute();
    btnAudioMute.blur();
  });

  btnControlsToggle.addEventListener('click', () => {
    const collapsed = elControlsCard.classList.toggle('collapsed');
    btnControlsToggle.textContent = collapsed ? 'Show' : 'Hide';
    btnControlsToggle.setAttribute('aria-expanded', String(!collapsed));
    btnControlsToggle.blur();
  });

  btnVictoryReset.addEventListener('click', () => {
    gameplay.unlockAudio();
    gameplay.reset();
    victoryShown = false;
    setVictoryModalVisible(false);
    syncCrystalsUI();
    btnVictoryReset.blur();
  });

  btnVictoryClose.addEventListener('click', () => {
    setVictoryModalVisible(false);
    btnVictoryClose.blur();
  });

  // Unlock Web Audio on first user interaction
  const onFirstInteract = () => {
    gameplay.unlockAudio();
  };
  window.addEventListener('pointerdown', onFirstInteract, { passive: true });
  window.addEventListener('keydown', onFirstInteract, { passive: true });

  // Keyboard shortcuts (T = Sky Preset, R = Reset Position, M = Mute; C is handled by player.js)
  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;

    if (event.code === 'KeyT') {
      cycleSkyPreset();
    } else if (event.code === 'KeyR') {
      player.resetPosition();
    } else if (event.code === 'KeyM') {
      toggleMute();
    } else if (event.code === 'Escape' && elVictoryModal.classList.contains('visible')) {
      setVictoryModalVisible(false);
    }
  });

  // Resize Handler
  function handleResize() {
    const width = window.innerWidth;
    const height = Math.max(1, window.innerHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
  }
  window.addEventListener('resize', handleResize);

  // Initialize HUD from live modules
  syncSkyUI(world.getCurrentPreset());
  syncCameraUI(player.getState().cameraMode);
  syncMuteUI();
  syncCrystalsUI();

  // Expose live inspection & control handle for debugging and automated verification
  window.__SKYCREST__ = {
    world,
    player,
    gameplay,
    setSkyPreset,
    cycleSkyPreset,
    toggleCameraMode,
    getStatus() {
      const pState = player.getState();
      const preset = world.getCurrentPreset();
      return {
        presetIndex: world.getPresetIndex(),
        presetId: preset?.id ?? null,
        presetName: preset?.name ?? '',
        cameraMode: pState.cameraMode,
        player: pState,
        collectedCount: gameplay.getCollectedCount(),
        totalCrystals: gameplay.totalCount,
        crystals: gameplay.getCrystals(),
        nearestUncollected: gameplay.getNearestUncollected(pState.position),
        muted: gameplay.isMuted(),
      };
    },
  };

  // Cached HUD values to avoid unnecessary DOM writes
  let lastLocation = '';
  let lastCameraMode = '';
  let lastFlightState = '';
  let lastAltStr = '';
  let lastSpeedStr = '';
  let lastBoostPct = -1;
  let lastBoosting = false;
  let lastNearestName = '';
  let lastNearestDist = '';

  const camForward = new THREE.Vector3();

  function updateHUD(pState) {
    // Location pill
    const locText = pState.currentIsland || 'Open Skies';
    if (locText !== lastLocation) {
      elLocation.textContent = locText;
      lastLocation = locText;
    }

    // Camera mode (syncs when C is pressed in player.js)
    if (pState.cameraMode !== lastCameraMode) {
      syncCameraUI(pState.cameraMode);
      lastCameraMode = pState.cameraMode;
    }

    // Telemetry: altitude & speed
    const altStr = String(Math.round(pState.altitude));
    if (altStr !== lastAltStr) {
      elAltitude.textContent = altStr;
      lastAltStr = altStr;
    }

    const speedStr = pState.speed.toFixed(1);
    if (speedStr !== lastSpeedStr) {
      elSpeed.textContent = speedStr;
      lastSpeedStr = speedStr;
    }

    // Flight state badge
    let flightState = 'Airborne';
    if (pState.isBoosting) {
      flightState = 'Boost';
    } else if (pState.isGliding) {
      flightState = 'Gliding';
    } else if (pState.isGrounded) {
      flightState = 'Grounded';
    }
    if (flightState !== lastFlightState) {
      elFlightState.textContent = flightState;
      elFlightState.dataset.state = flightState;
      lastFlightState = flightState;
    }

    // Boost energy bar
    const boostPct = Math.max(0, Math.min(100, Math.round(pState.boostEnergy)));
    if (boostPct !== lastBoostPct) {
      elBoostFill.style.width = `${boostPct}%`;
      elBoostPct.textContent = `${boostPct}%`;
      lastBoostPct = boostPct;
    }
    if (Boolean(pState.isBoosting) !== lastBoosting) {
      lastBoosting = Boolean(pState.isBoosting);
      elBoostFill.classList.toggle('boosting', lastBoosting);
    }

    // Nearest uncollected crystal + live compass bearing
    const nearest = gameplay.getNearestUncollected(pState.position);
    if (nearest) {
      const nameStr = nearest.crystal.name;
      const distStr = `${Math.round(nearest.distance)} m`;
      if (nameStr !== lastNearestName) {
        elNearestName.textContent = nameStr;
        lastNearestName = nameStr;
      }
      if (distStr !== lastNearestDist) {
        elNearestDist.textContent = distStr;
        lastNearestDist = distStr;
      }

      camera.getWorldDirection(camForward);
      const horizLen = Math.hypot(camForward.x, camForward.z);
      const targetLen = Math.hypot(nearest.dx, nearest.dz);
      if (horizLen > 1e-4 && targetLen > 1e-4) {
        const fx = camForward.x / horizLen;
        const fz = camForward.z / horizLen;
        const tx = nearest.dx / targetLen;
        const tz = nearest.dz / targetLen;
        const forwardDot = fx * tx + fz * tz;
        const rightDot = -fz * tx + fx * tz;
        const deg = (Math.atan2(rightDot, forwardDot) * 180) / Math.PI;
        elCompassArrow.style.transform = `rotate(${deg.toFixed(1)}deg)`;
        elCompassArrow.style.opacity = '1';
      }
    } else {
      if (lastNearestName !== 'All Crystals Discovered') {
        elNearestName.textContent = 'All Crystals Discovered';
        lastNearestName = 'All Crystals Discovered';
      }
      if (lastNearestDist !== '8 / 8') {
        elNearestDist.textContent = '8 / 8';
        lastNearestDist = '8 / 8';
      }
      elCompassArrow.style.opacity = '0.35';
      elCompassArrow.style.transform = 'rotate(0deg)';
    }
  }

  // Main Animation Loop
  let lastNow = performance.now();
  let elapsedTime = 0;

  function animate(now) {
    requestAnimationFrame(animate);

    const rawDelta = (now - lastNow) / 1000;
    lastNow = now;
    const dt = Math.min(0.05, Math.max(0.0001, rawDelta));
    elapsedTime += dt;

    player.update(dt, elapsedTime);
    const pState = player.getState();

    world.update(dt, elapsedTime, pState.position);

    const { newlyCollected, allCollected } = gameplay.update(dt, elapsedTime, pState.position);
    if (newlyCollected) {
      syncCrystalsUI();
      showCollectionToast(newlyCollected, gameplay.getCollectedCount());
      if (allCollected && !victoryShown) {
        victoryShown = true;
        setVictoryModalVisible(true);
      }
    }

    updateHUD(pState);
    renderer.render(scene, camera);
  }

  requestAnimationFrame(animate);
}

init();
