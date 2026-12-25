import * as THREE from 'three';
import { createWorld } from './world.js';
import { createWeatherSystem } from './weather.js';
import { createTownAndNPCs } from './town.js';
import { createWildlifeSystem } from './wildlife.js';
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

const WEATHER_ICON_PATHS = {
  clear:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  'coastal-fog':
    '<path d="M4 14.5a4.5 4.5 0 0 1 .9-8.9A5.5 5.5 0 0 1 15.8 7a3.5 3.5 0 0 1 .7 6.9"/><path d="M3 18h14"/><path d="M6 21h14"/>',
  rain:
    '<path d="M4 14.5a4.5 4.5 0 0 1 .9-8.9A5.5 5.5 0 0 1 15.8 7a3.5 3.5 0 0 1 1.2 6.8H4z"/><path d="M8 17l-1 4"/><path d="M12 17l-1 4"/><path d="M16 17l-1 4"/>',
  thunderstorm:
    '<path d="M4 14.5a4.5 4.5 0 0 1 .9-8.9A5.5 5.5 0 0 1 15.8 7a3.5 3.5 0 0 1 1.2 6.8H4z"/><polyline points="13 13 9 18 13 18 10 23"/>',
};

const ERRAND_STATUS_LABELS = {
  available: 'Available',
  active: 'In Progress',
  ready: 'Ready!',
  completed: 'Completed',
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

function formatCompactErrandStatus(errand) {
  if (!errand) return '';
  if (errand.status === 'completed') return 'Done';
  if (errand.status === 'ready') return 'Turn In!';
  if (errand.status === 'available') return 'New';
  // Active: prefer concise numeric progress like "2/3" if present
  const match = typeof errand.progressText === 'string' ? errand.progressText.match(/\d+\s*\/\s*\d+/) : null;
  return match ? match[0].replace(/\s+/g, '') : 'Active';
}

function init() {
  const canvas = document.getElementById('viewport');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    const notice = document.createElement('div');
    notice.style.cssText =
      'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0b1829;color:#f0f6ff;font-family:system-ui,sans-serif;padding:24px;text-align:center;z-index:9999;';
    notice.textContent =
      'Skycrest Archipelago requires WebGL to render its 3D world. Please enable hardware acceleration or try another browser.';
    document.body.appendChild(notice);
    return;
  }

  let contextLost = false;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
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
    2200
  );

  // Instantiate all v2 archipelago systems
  const world = createWorld(scene, renderer);
  const weather = createWeatherSystem(scene, world, renderer);
  const town = createTownAndNPCs(scene);
  const wildlife = createWildlifeSystem(scene);
  const player = createPlayerController(scene, camera, renderer.domElement);
  const gameplay = createGameplay(scene);

  // DOM References
  const elLocation = document.getElementById('hud-location');
  const elCrystalCount = document.getElementById('hud-crystal-count');
  const elCrystalPips = document.getElementById('hud-crystal-pips');
  const elNearestName = document.getElementById('hud-nearest-name');
  const elNearestDist = document.getElementById('hud-nearest-dist');
  const elCompassArrow = document.getElementById('hud-compass-arrow');

  const elErrandsList = document.getElementById('hud-errands-list');
  const elFaunaCount = document.getElementById('hud-fauna-count');

  const btnSkyPreset = document.getElementById('btn-sky-preset');
  const elPresetName = document.getElementById('hud-preset-name');
  const elSkyIcon = document.getElementById('icon-sky');

  const btnWeather = document.getElementById('btn-weather');
  const elWeatherName = document.getElementById('hud-weather-name');
  const elWeatherIcon = document.getElementById('icon-weather');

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

  const btnNpcPrompt = document.getElementById('npc-prompt');
  const elNpcPromptName = document.getElementById('npc-prompt-name');
  const elNpcPromptRole = document.getElementById('npc-prompt-role');

  const elDialogueModal = document.getElementById('dialogue-modal');
  const elDlgSpeakerName = document.getElementById('dlg-speaker-name');
  const elDlgSpeakerRole = document.getElementById('dlg-speaker-role');
  const elDlgWeatherChip = document.getElementById('dlg-weather-chip');
  const elDlgWeatherRemark = document.getElementById('dlg-weather-remark');
  const elDlgGreeting = document.getElementById('dlg-greeting');
  const elDlgBody = document.getElementById('dlg-body');
  const elDlgHintBox = document.getElementById('dlg-hint-box');
  const elDlgHintText = document.getElementById('dlg-hint-text');
  const elDlgErrandCard = document.getElementById('dlg-errand-card');
  const elDlgErrandTitle = document.getElementById('dlg-errand-title');
  const elDlgErrandBadge = document.getElementById('dlg-errand-badge');
  const elDlgErrandDesc = document.getElementById('dlg-errand-desc');
  const elDlgErrandProgress = document.getElementById('dlg-errand-progress');
  const btnDlgErrand = document.getElementById('btn-dlg-errand');
  const btnDlgNext = document.getElementById('btn-dlg-next');
  const btnDlgClose = document.getElementById('btn-dlg-close');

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

  // UI & Dialogue State
  let toastTimeout = null;
  let victoryShown = false;
  let activeDialogueNpcId = null;
  let currentNearbyNpc = null;
  let lastErrandsSig = '';
  let lastFaunaCount = -1;
  let lastNearbyKey = '';

  function unlockAllAudio() {
    gameplay.unlockAudio();
    if (typeof weather.unlockAudio === 'function') {
      weather.unlockAudio();
    }
  }

  function buildContext(pStateOverride = null, wildlifeOverride = null) {
    const pState = pStateOverride || player.getState();
    const wPreset = weather.getCurrentWeather();
    const skyPreset = world.getCurrentPreset();
    const wildlifeSummary = wildlifeOverride || wildlife.getSummary(pState.position);
    return {
      weatherId: wPreset?.id ?? 'clear',
      skyPresetId: skyPreset?.id ?? 'daylight',
      crystals: gameplay.getCrystals(),
      playerStats: pState,
      wildlifeSummary,
    };
  }

  function syncSkyUI(preset) {
    if (!preset) return;
    const presetId = preset.id || 'daylight';
    document.body.dataset.sky = presetId;
    elPresetName.textContent = preset.name || 'Daylight';
    if (elSkyIcon && SKY_ICON_PATHS[presetId]) {
      elSkyIcon.innerHTML = SKY_ICON_PATHS[presetId];
    }
  }

  function syncWeatherUI(wPreset) {
    if (!wPreset) return;
    const weatherId = wPreset.id || 'clear';
    document.body.dataset.weather = weatherId;
    if (btnWeather) {
      btnWeather.dataset.weather = weatherId;
    }
    if (elWeatherName) {
      elWeatherName.textContent = wPreset.name || 'Clear';
    }
    if (elWeatherIcon && WEATHER_ICON_PATHS[weatherId]) {
      elWeatherIcon.innerHTML = WEATHER_ICON_PATHS[weatherId];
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

  function syncErrandsUI(errands) {
    if (!elErrandsList || !Array.isArray(errands)) return;
    let sig = '';
    for (let i = 0; i < errands.length; i++) {
      const e = errands[i];
      sig += `${e.id}:${e.status}:${e.progressText || ''}|`;
    }
    if (sig === lastErrandsSig) return;
    lastErrandsSig = sig;

    elErrandsList.innerHTML = '';
    for (let i = 0; i < errands.length; i++) {
      const e = errands[i];
      const row = document.createElement('div');
      row.className = 'errand-row';
      row.setAttribute('role', 'listitem');
      row.dataset.status = e.status || 'available';
      row.title = `${e.title} (${e.npcName}): ${e.progressText || ERRAND_STATUS_LABELS[e.status] || ''}`;

      const left = document.createElement('div');
      left.className = 'errand-row-left';

      const dot = document.createElement('span');
      dot.className = 'errand-dot';
      dot.setAttribute('aria-hidden', 'true');

      const title = document.createElement('span');
      title.className = 'errand-row-title';
      title.textContent = e.title;

      left.appendChild(dot);
      left.appendChild(title);

      const prog = document.createElement('span');
      prog.className = 'errand-row-prog';
      prog.textContent = formatCompactErrandStatus(e);

      row.appendChild(left);
      row.appendChild(prog);
      elErrandsList.appendChild(row);
    }
  }

  function syncFaunaUI(wildlifeSummary) {
    if (!elFaunaCount || !wildlifeSummary) return;
    const count = Number(wildlifeSummary.totalSpotted ?? 0);
    if (count !== lastFaunaCount) {
      elFaunaCount.textContent = String(count);
      lastFaunaCount = count;
    }
  }

  function syncNpcPromptUI(nearby) {
    currentNearbyNpc = nearby;
    const visible = Boolean(nearby) && activeDialogueNpcId === null;
    const key = visible
      ? `${nearby.id}|${nearby.name}|${nearby.role}|${Boolean(nearby.hasErrandAction)}`
      : 'hidden';
    if (key === lastNearbyKey) return;
    lastNearbyKey = key;

    if (visible) {
      elNpcPromptName.textContent = nearby.name;
      elNpcPromptRole.textContent = nearby.role;
      btnNpcPrompt.dataset.errand = String(Boolean(nearby.hasErrandAction));
      btnNpcPrompt.classList.add('visible');
      btnNpcPrompt.setAttribute('aria-hidden', 'false');
    } else {
      btnNpcPrompt.classList.remove('visible');
      btnNpcPrompt.setAttribute('aria-hidden', 'true');
    }
  }

  function showToast(text, hexColor = '#56ecff') {
    elToast.style.setProperty('--toast-color', hexColor);
    elToast.style.setProperty('--toast-glow', `${hexColor}88`);
    elToastText.textContent = text;
    elToast.classList.add('visible');

    if (toastTimeout) clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => {
      elToast.classList.remove('visible');
    }, 3200);
  }

  function showCollectionToast(crystal, collectedCount) {
    const hex = toHexColor(crystal.color ?? 0x56ecff);
    showToast(`Collected: ${crystal.name} (${collectedCount}/${gameplay.totalCount})`, hex);
  }

  function setVictoryModalVisible(visible) {
    elVictoryModal.classList.toggle('visible', visible);
    elVictoryModal.setAttribute('aria-hidden', String(!visible));
  }

  function renderDialoguePayload(payload) {
    if (!payload) return;
    elDlgSpeakerName.textContent = payload.npc?.name || 'Villager';
    elDlgSpeakerRole.textContent = payload.npc?.role || 'Cresthaven Harbor';

    if (payload.weatherRemark) {
      elDlgWeatherRemark.textContent = payload.weatherRemark;
      elDlgWeatherChip.style.display = '';
    } else {
      elDlgWeatherChip.style.display = 'none';
    }

    if (payload.greeting) {
      elDlgGreeting.textContent = payload.greeting;
      elDlgGreeting.style.display = '';
    } else {
      elDlgGreeting.style.display = 'none';
    }

    elDlgBody.textContent = payload.body || '';

    if (payload.crystalHint) {
      elDlgHintText.textContent = payload.crystalHint;
      elDlgHintBox.classList.remove('hidden');
    } else {
      elDlgHintBox.classList.add('hidden');
    }

    const errand = payload.errand;
    if (errand) {
      const status = errand.status || 'available';
      elDlgErrandCard.classList.remove('hidden');
      elDlgErrandCard.dataset.status = status;
      elDlgErrandTitle.textContent = errand.title || 'Harbor Errand';
      elDlgErrandBadge.textContent = ERRAND_STATUS_LABELS[status] || status;
      elDlgErrandDesc.textContent = errand.description || '';
      elDlgErrandProgress.textContent = errand.progressText || '';
      elDlgErrandProgress.style.display = errand.progressText ? '' : 'none';

      btnDlgErrand.dataset.status = status;
      if (status === 'available') {
        btnDlgErrand.textContent = 'Accept Errand';
        btnDlgErrand.disabled = false;
      } else if (status === 'ready') {
        btnDlgErrand.textContent = 'Complete Errand!';
        btnDlgErrand.disabled = false;
      } else if (status === 'active') {
        btnDlgErrand.textContent = 'In Progress';
        btnDlgErrand.disabled = true;
      } else {
        btnDlgErrand.textContent = 'Completed';
        btnDlgErrand.disabled = true;
      }
    } else {
      elDlgErrandCard.classList.add('hidden');
    }
  }

  function openDialogueFor(npcId) {
    if (!npcId) return null;
    const context = buildContext();
    const payload = town.getDialoguePayload(npcId, context);
    if (!payload) return null;

    activeDialogueNpcId = payload.npc?.id ?? npcId;
    if (typeof player.setInputFrozen === 'function') {
      player.setInputFrozen(true);
    }
    gameplay.playDialogueBlip();

    renderDialoguePayload(payload);
    elDialogueModal.classList.add('visible');
    elDialogueModal.setAttribute('aria-hidden', 'false');
    syncNpcPromptUI(null);
    return payload;
  }

  function closeDialogue() {
    if (activeDialogueNpcId === null) return false;
    activeDialogueNpcId = null;
    if (typeof player.setInputFrozen === 'function') {
      player.setInputFrozen(false);
    }
    elDialogueModal.classList.remove('visible');
    elDialogueModal.setAttribute('aria-hidden', 'true');
    lastNearbyKey = '';
    return true;
  }

  function advanceDialogue() {
    if (activeDialogueNpcId === null) return null;
    const payload = town.getDialoguePayload(activeDialogueNpcId, buildContext());
    if (!payload) return null;
    gameplay.playDialogueBlip();
    renderDialoguePayload(payload);
    return payload;
  }

  function handleErrandButtonClick() {
    if (activeDialogueNpcId === null) return;
    unlockAllAudio();
    const context = buildContext();
    const result = town.acceptOrCompleteErrand(activeDialogueNpcId, context);
    if (result && result.event === 'completed') {
      gameplay.playErrandCompleteChime();
      showToast(`Errand Completed: ${result.errand?.title || 'Harbor Errand'}`, '#64ffa8');
    } else if (result && result.event === 'accepted') {
      gameplay.playDialogueBlip();
      showToast(`Errand Accepted: ${result.errand?.title || 'Harbor Errand'}`, '#ffd475');
    }

    const updatedContext = buildContext();
    syncErrandsUI(town.getErrandsSummary(updatedContext));
    const refreshed = town.getDialoguePayload(activeDialogueNpcId, updatedContext, false);
    if (refreshed) {
      renderDialoguePayload(refreshed);
    }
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

  function cycleWeather() {
    const wPreset = weather.cycleWeather();
    gameplay.playWeatherChime(weather.getWeatherIndex());
    syncWeatherUI(wPreset);
    if (activeDialogueNpcId !== null) {
      const updated = town.getDialoguePayload(activeDialogueNpcId, buildContext(), false);
      if (updated?.weatherRemark) {
        elDlgWeatherRemark.textContent = updated.weatherRemark;
        elDlgWeatherChip.style.display = '';
      }
    }
    return wPreset;
  }

  function setWeather(idxOrName) {
    const wPreset = weather.setWeather(idxOrName);
    syncWeatherUI(wPreset);
    if (activeDialogueNpcId !== null) {
      const updated = town.getDialoguePayload(activeDialogueNpcId, buildContext(), false);
      if (updated?.weatherRemark) {
        elDlgWeatherRemark.textContent = updated.weatherRemark;
        elDlgWeatherChip.style.display = '';
      }
    }
    return wPreset;
  }

  function toggleCameraMode() {
    const mode = player.toggleCameraMode();
    syncCameraUI(mode);
    return mode;
  }

  function toggleMute() {
    const nextMuted = !gameplay.isMuted();
    gameplay.setMuted(nextMuted);
    if (typeof weather.setMuted === 'function') {
      weather.setMuted(nextMuted);
    }
    syncMuteUI();
  }

  // Wire HUD Button Events
  btnSkyPreset.addEventListener('click', () => {
    unlockAllAudio();
    cycleSkyPreset();
    btnSkyPreset.blur();
  });

  btnWeather.addEventListener('click', () => {
    unlockAllAudio();
    cycleWeather();
    btnWeather.blur();
  });

  btnCameraMode.addEventListener('click', () => {
    unlockAllAudio();
    toggleCameraMode();
    btnCameraMode.blur();
  });

  btnAudioMute.addEventListener('click', () => {
    unlockAllAudio();
    toggleMute();
    btnAudioMute.blur();
  });

  btnControlsToggle.addEventListener('click', () => {
    const collapsed = elControlsCard.classList.toggle('collapsed');
    btnControlsToggle.textContent = collapsed ? 'Show' : 'Hide';
    btnControlsToggle.setAttribute('aria-expanded', String(!collapsed));
    btnControlsToggle.blur();
  });

  btnNpcPrompt.addEventListener('click', () => {
    unlockAllAudio();
    if (activeDialogueNpcId === null && currentNearbyNpc) {
      openDialogueFor(currentNearbyNpc.id);
    }
    btnNpcPrompt.blur();
  });

  btnDlgErrand.addEventListener('click', () => {
    handleErrandButtonClick();
    btnDlgErrand.blur();
  });

  btnDlgNext.addEventListener('click', () => {
    unlockAllAudio();
    advanceDialogue();
    btnDlgNext.blur();
  });

  btnDlgClose.addEventListener('click', () => {
    closeDialogue();
    btnDlgClose.blur();
  });

  btnVictoryReset.addEventListener('click', () => {
    unlockAllAudio();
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

  // Unlock Web Audio on both gameplay and weather systems on first interaction
  const onFirstInteract = () => {
    unlockAllAudio();
  };
  window.addEventListener('pointerdown', onFirstInteract, { passive: true });
  window.addEventListener('keydown', onFirstInteract, { passive: true });

  // Keyboard shortcuts (per-key debounce prevents double-firing under slow frames without blocking different keys)
  const lastKeyTimes = Object.create(null);
  function canFireKey(code, now, cooldownMs = 120) {
    const prev = lastKeyTimes[code] || 0;
    if (now - prev < cooldownMs) return false;
    lastKeyTimes[code] = now;
    return true;
  }

  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;

    const now = performance.now();
    if (event.code === 'KeyT') {
      if (!canFireKey('KeyT', now)) return;
      cycleSkyPreset();
    } else if (event.code === 'KeyG') {
      if (!canFireKey('KeyG', now)) return;
      cycleWeather();
    } else if (event.code === 'KeyE') {
      if (!canFireKey('KeyE', now)) return;
      if (activeDialogueNpcId !== null) {
        closeDialogue();
      } else {
        const nearby = town.getNearbyNPC(player.getState().position);
        if (nearby) {
          openDialogueFor(nearby.id);
        }
      }
    } else if (event.code === 'Escape') {
      if (activeDialogueNpcId !== null) {
        closeDialogue();
      } else if (elVictoryModal.classList.contains('visible')) {
        setVictoryModalVisible(false);
      }
    } else if (event.code === 'KeyM') {
      toggleMute();
    } else if (event.code === 'KeyR') {
      if (activeDialogueNpcId === null) {
        player.resetPosition();
      }
    }
  });

  // Resize Handler
  function handleResize() {
    const width = window.innerWidth;
    const height = Math.max(1, window.innerHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height, false);
  }
  window.addEventListener('resize', handleResize);

  // Initialize HUD from live modules
  const initState = player.getState();
  const initWildlife = wildlife.getSummary(initState.position);
  syncSkyUI(world.getCurrentPreset());
  syncWeatherUI(weather.getCurrentWeather());
  syncCameraUI(initState.cameraMode);
  syncMuteUI();
  syncCrystalsUI();
  syncFaunaUI(initWildlife);
  syncErrandsUI(town.getErrandsSummary(buildContext(initState, initWildlife)));

  // Expose live inspection & control handle for debugging and automated verification
  window.__SKYCREST__ = {
    world,
    weather,
    town,
    wildlife,
    player,
    gameplay,
    scene,
    renderer,
    camera,
    setSkyPreset,
    cycleSkyPreset,
    setWeather,
    cycleWeather,
    toggleCameraMode,
    openDialogueFor,
    closeDialogue,
    getPerf() {
      const info = renderer.info;
      return {
        calls: info.render.calls,
        triangles: info.render.triangles,
        points: info.render.points,
        lines: info.render.lines,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      };
    },
    getStatus() {
      const pState = player.getState();
      const preset = world.getCurrentPreset();
      const wPreset = weather.getCurrentWeather();
      const wildlifeSummary = wildlife.getSummary(pState.position);
      const context = buildContext(pState, wildlifeSummary);
      const nearbyNpc = town.getNearbyNPC(pState.position);
      const errands = town.getErrandsSummary(context);
      return {
        skyPreset: preset?.id ?? 'daylight',
        skyPresetIndex: world.getPresetIndex(),
        presetIndex: world.getPresetIndex(),
        presetId: preset?.id ?? null,
        presetName: preset?.name ?? '',
        weather: wPreset?.id ?? 'clear',
        weatherIndex: weather.getWeatherIndex(),
        weatherName: wPreset?.name ?? 'Clear',
        cameraMode: pState.cameraMode,
        collectedCount: gameplay.getCollectedCount(),
        totalCrystals: gameplay.totalCount,
        crystals: gameplay.getCrystals(),
        nearestUncollected: gameplay.getNearestUncollected(pState.position),
        nearbyNpc,
        dialogueOpen: activeDialogueNpcId !== null,
        activeDialogueNpcId,
        errands,
        wildlife: wildlifeSummary,
        player: pState,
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
  let compassDeg = 0;

  const camForward = new THREE.Vector3();

  function updateHUD(pState, wildlifeSummary, dt) {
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
        let delta = deg - compassDeg;
        delta = ((delta + 180) % 360 + 360) % 360 - 180;
        const follow = 1 - Math.exp(-14 * Math.max(dt || 0.016, 0.0001));
        compassDeg += delta * follow;
        elCompassArrow.style.transform = `rotate(${compassDeg.toFixed(1)}deg)`;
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

    // Slow HUD updates (NPC proximity, fauna counter, Harbor Errands) throttled to ~7 Hz
    if (wildlifeSummary !== null) {
      const nearby = activeDialogueNpcId === null ? town.getNearbyNPC(pState.position) : null;
      syncNpcPromptUI(nearby);
      syncFaunaUI(wildlifeSummary);
      syncErrandsUI(town.getErrandsSummary(buildContext(pState, wildlifeSummary)));
    }
  }

  // Main Animation Loop (exact v2 system order)
  let lastNow = performance.now();
  let elapsedTime = 0;
  let hudSlowAccum = 0.14;
  let footstepAccum = 0;
  let wasLandingImpact = false;
  const lastPlayerPos = {
    x: initState.position.x,
    y: initState.position.y,
    z: initState.position.z,
  };

  function animate(now) {
    requestAnimationFrame(animate);
    if (contextLost) return;

    const rawDelta = (now - lastNow) / 1000;
    lastNow = now;
    const dt = Math.min(0.05, Math.max(0.0001, rawDelta));
    elapsedTime += dt;

    // 1. Compute active wind vector at player's last known position (zero duplicate getState)
    const windVec = weather.getWindVector(lastPlayerPos, elapsedTime);

    // 2. Update player physics & camera with wind
    player.update(dt, elapsedTime, windVec);

    // 3. Single player state snapshot per frame
    const pState = player.getState();
    lastPlayerPos.x = pState.position.x;
    lastPlayerPos.y = pState.position.y;
    lastPlayerPos.z = pState.position.z;

    // Tactile surface-aware footsteps & weighted landing impact audio
    if (pState.isLandingImpact && !wasLandingImpact) {
      if (typeof gameplay.playLandingThud === 'function') {
        gameplay.playLandingThud(pState.landingImpactStrength || 0.6, pState.supportType);
      }
      footstepAccum = 0;
    }
    wasLandingImpact = Boolean(pState.isLandingImpact);

    if (pState.isGrounded && pState.speed > 1.8) {
      const stepInterval = pState.isBoosting ? 0.25 : 0.34;
      footstepAccum += dt;
      if (footstepAccum >= stepInterval) {
        footstepAccum -= stepInterval;
        if (typeof gameplay.playFootstep === 'function') {
          gameplay.playFootstep(pState.supportType);
        }
      }
    } else {
      footstepAccum = 0.18;
    }

    // 4. Update atmospheric weather (rain, fog wisps, lightning, world visuals, audio)
    weather.update(dt, elapsedTime, pState.position, camera);

    // 5. Update world (sky dome, ocean waves, clouds, foliage sway)
    world.update(dt, elapsedTime, pState.position);

    // 6. Query night factor for warm town windows, lanterns, and lighthouse beam
    const nightFactor = typeof world.getNightFactor === 'function' ? world.getNightFactor() : 0;

    // 7. Update Cresthaven Harbor & interactive NPCs
    town.update(dt, elapsedTime, pState.position, nightFactor, windVec);

    // 8. Update flocks, sea life, and reactive land wildlife
    wildlife.update(dt, elapsedTime, pState.position, weather.getBlendedState());

    // 9. Update Skycrest crystals & collection bursts
    const { newlyCollected, allCollected } = gameplay.update(dt, elapsedTime, pState.position);
    if (newlyCollected) {
      syncCrystalsUI();
      showCollectionToast(newlyCollected, gameplay.getCollectedCount());
      if (allCollected && !victoryShown) {
        victoryShown = true;
        setVictoryModalVisible(true);
      }
    }

    // 10. Sync HUD (fast telemetry every frame, slow errand/fauna/NPC checks at ~7 Hz)
    hudSlowAccum += dt;
    let wildlifeSummary = null;
    if (hudSlowAccum >= 0.14 || newlyCollected) {
      hudSlowAccum = 0;
      wildlifeSummary = wildlife.getSummary(pState.position);
    }
    updateHUD(pState, wildlifeSummary, dt);

    // 11. Render frame
    renderer.render(scene, camera);
  }

  requestAnimationFrame(animate);
}

init();
