import * as THREE from "three";
import { Sky } from "three/addons/objects/Sky.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import weaponData from "./weapons.json";

const canvas = document.querySelector("#screen");
const minimap = document.querySelector("#minimap");
const map = minimap.getContext("2d");
const $ = selector => document.querySelector(selector);
const TILE = 4;
const GRID = 24;
const WORLD = GRID * TILE;
const BOT_COUNT = 9;
const STATS_KEY = "last-drop-stats";
const SETTINGS_KEY = "last-drop-settings";
const DEFAULT_BINDINGS = {
  forward: "KeyW",
  backward: "KeyS",
  left: "KeyA",
  right: "KeyD",
  sprint: "ShiftLeft",
  reload: "KeyR",
  medkit: "KeyE",
  grenade: "KeyG",
  aim: "KeyC",
  spectate: "KeyN",
  fireMode: "KeyB",
  interact: "KeyF"
};
const BINDING_LABELS = {
  forward: "MOVE FORWARD",
  backward: "MOVE BACK",
  left: "MOVE LEFT",
  right: "MOVE RIGHT",
  sprint: "SPRINT",
  reload: "RELOAD",
  medkit: "USE MEDKIT",
  grenade: "THROW GRENADE",
  aim: "AIM DOWN SIGHTS",
  spectate: "NEXT SPECTATOR",
  fireMode: "SWITCH FIRE MODE",
  interact: "SWAP WEAPON"
};
const FOV = 82;
const WEAPON_GAMEPLAY = {
  ak45: { ammoType: "7.62 MM", spread: .012, falloffStart: 22, minDamage: .56, color: "#b58b54" },
  m4: { ammoType: "5.56 MM", spread: .009, falloffStart: 26, minDamage: .62, color: "#a7bd79" },
  pkm: { ammoType: "7.62 MM", spread: .02, falloffStart: 18, minDamage: .5, color: "#c5a85c" },
  scar_h: { ammoType: "7.62 MM", spread: .011, falloffStart: 28, minDamage: .63, color: "#c6aa76" },
  mp5: { ammoType: "9 MM", spread: .016, falloffStart: 12, minDamage: .45, color: "#8ba6a1" },
  m24: { ammoType: "7.62 MM", spread: .002, falloffStart: 42, minDamage: .72, color: "#c49b68" }
};
const GUNS = weaponData.weapons.map(weapon => {
  const gameplay = WEAPON_GAMEPLAY[weapon.id];
  if (!gameplay) throw new Error(`Missing gameplay settings for weapon: ${weapon.id}`);
  return {
    id: weapon.id,
    name: weapon.name,
    type: weapon.category.toUpperCase().replaceAll("_", " "),
    fireModes: weapon.fireMode.map(mode => mode.toUpperCase()),
    ammoType: gameplay.ammoType,
    damage: weapon.stats.damage,
    fireRate: 60 / weapon.stats.fireRateRPM,
    magazineSize: weapon.stats.magazineSize,
    reserveSize: weapon.stats.reserveAmmo,
    reloadTime: weapon.stats.reloadTimeSeconds,
    recoil: weapon.stats.recoil.vertical * .06,
    horizontalRecoil: weapon.stats.recoil.horizontal * .012,
    recoveryRate: weapon.stats.recoil.recoveryRate,
    moveSpeed: weapon.stats.movementSpeedMultiplier,
    spread: gameplay.spread,
    adsFov: FOV / weapon.stats.adsZoom,
    falloffStart: gameplay.falloffStart,
    maxRange: weapon.stats.range,
    minDamage: gameplay.minDamage,
    color: gameplay.color
  };
});
const LOOT_COLORS = { ammo: 0xddb862, medkit: 0xe9e4cf, armor: 0x8fc3e6, grenade: 0xb7d36a, weapon: 0xf09a4a };
const LOOT_SPAWNS = { ammo: 8, medkit: 4, armor: 3, grenade: 3, weapon: 7 };
const WEAPON_PICKUP_RANGE = 1.5;
const LOOT_LIMITS = { reserve: 240, medkits: 3, armor: 100, grenades: 4 };
const keys = new Set();
const blockers = [];
const pickups = [];
const bots = [];
const scenery = [];
const raycaster = new THREE.Raycaster();
const aimPoint = new THREE.Vector2();
const movementForward = new THREE.Vector3();
const movementRight = new THREE.Vector3();
const clock = new THREE.Clock();
const touchMode = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
const materials = {};
const buildingBounds = [];
const effects = [];
const projectiles = [];
const settings = { sensitivity: 1, volume: .45, graphics: "high", adsMode: "hold", bindings: { ...DEFAULT_BINDINGS } };
let savedStats = { wins: 0, kills: 0, bestPlacement: BOT_COUNT + 1, matches: [] };

let renderer;
let scene;
let camera;
let weapon;
let selectedGun = GUNS[1];
let muzzleLight;
let zoneRing;
let player;
let running = false;
let paused = false;
let kills = 0;
let time = 0;
let zoneRadius = 44.8;
let zoneMode = "wait";
let zoneTimer = 105;
let reloadTimer = 0;
let fireCooldown = 0;
let noticeTimer = 0;
let recoil = 0;
let walkPhase = 0;
let swayX = 0;
let swayY = 0;
let damageTimer = 0;
let lastHudTick = 0;
let shadowUpdateTimer = 0;
let fallbackInput = false;
let pointerLockActive = false;
let dragging = false;
let touchLookPointer = null;
let touchMovePointer = null;
let touchFirePointer = null;
let touchFiring = false;
let touchFireTimer = 0;
const touchMovement = { forward: 0, sideways: 0 };
let lastMouseX = 0;
let lastMouseY = 0;
let sun;
let sky;
let loadoutWasRunning = false;
let aiming = false;
let parachute;
let dropHeight = 0;
let spectating = false;
let spectateIndex = 0;
let playerPlacement = BOT_COUNT + 1;
let statsRecorded = false;
let lastDamageSource = "THE ISLAND";
let settingsWasRunning = false;
let bindingCapture = null;
let grenadeAiming = false;
let grenadePreview;
let audioContext;
let audioBus;
let fireModeIndex = 0;
let triggerHeld = false;
let playerStepTimer = 0;
let nearbyWeapon = null;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const random = (min, max) => min + Math.random() * (max - min);
const currentFireMode = () => selectedGun.fireModes[fireModeIndex] || selectedGun.fireModes[0];
// The loadout can be changed on the menu and during the drop, but is locked once the player lands.
const loadoutLocked = () => running && Boolean(player) && dropHeight <= 0;

function loadSavedData(key, fallback, validate) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    return validate(saved) ? saved : fallback;
  } catch (error) {
    console.warn(`Unable to load ${key}:`, error);
    return fallback;
  }
}

function saveData(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error(`Unable to save ${key}:`, error);
    showNotice("SAVING FAILED · CHECK BROWSER STORAGE");
  }
}

function loadPreferences() {
  savedStats = loadSavedData(STATS_KEY, savedStats, value =>
    value && Number.isInteger(value.wins) && Number.isInteger(value.kills) &&
    Number.isInteger(value.bestPlacement) && value.wins >= 0 && value.kills >= 0 &&
    value.bestPlacement >= 1 && value.bestPlacement <= BOT_COUNT + 1 &&
    (value.matches === undefined || (Array.isArray(value.matches) && value.matches.every(match =>
      Number.isInteger(match.kills) && match.kills >= 0 &&
      Number.isInteger(match.placement) && match.placement >= 1 && match.placement <= BOT_COUNT + 1 &&
      typeof match.won === "boolean" && typeof match.date === "string"
    )))
  );
  const savedSettings = loadSavedData(SETTINGS_KEY, {}, value =>
    value && Number.isFinite(value.sensitivity) && value.sensitivity >= .25 && value.sensitivity <= 2.5 &&
    Number.isFinite(value.volume) && value.volume >= 0 && value.volume <= 1 &&
    ["low", "medium", "high"].includes(value.graphics) &&
    (value.adsMode === undefined || ["hold", "toggle"].includes(value.adsMode)) &&
    (value.bindings === undefined || (value.bindings && typeof value.bindings === "object" &&
      Object.entries(value.bindings).every(([action, code]) =>
        Object.hasOwn(DEFAULT_BINDINGS, action) && typeof code === "string" && code.length > 0
      )))
  );
  Object.assign(settings, savedSettings);
  settings.bindings = { ...DEFAULT_BINDINGS, ...(savedSettings.bindings || {}) };
  savedStats.matches ||= [];
}

function saveStats(place, won) {
  savedStats.kills += kills;
  savedStats.wins += Number(won);
  savedStats.bestPlacement = Math.min(savedStats.bestPlacement, place);
  savedStats.matches.unshift({ date: new Date().toISOString(), kills, placement: place, won });
  savedStats.matches.length = Math.min(savedStats.matches.length, 10);
  saveData(STATS_KEY, savedStats);
  updateSavedStats();
}

function updateSavedStats() {
  $("#savedWins").textContent = String(savedStats.wins);
  $("#savedKills").textContent = String(savedStats.kills);
  $("#savedBest").textContent = `#${savedStats.bestPlacement}`;
  const history = $("#matchHistory");
  history.replaceChildren();
  for (const match of savedStats.matches.slice(0, 5)) {
    const item = document.createElement("li");
    const result = match.won ? "WIN" : `#${match.placement}`;
    item.textContent = `${new Date(match.date).toLocaleDateString()} · ${result} · ${match.kills} KILLS`;
    history.append(item);
  }
}

function isActionDown(action, fallbackCode) {
  const binding = settings.bindings[action];
  return keys.has(binding) || (binding === DEFAULT_BINDINGS[action] && fallbackCode && keys.has(fallbackCode));
}

function keyLabel(code) {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Shift")) return "SHIFT";
  if (code.startsWith("Control")) return "CTRL";
  if (code.startsWith("Alt")) return "ALT";
  if (code.startsWith("Arrow")) return code.slice(5).toUpperCase();
  return code;
}

function updateBindingButtons() {
  document.querySelectorAll("[data-bind-action]").forEach(button => {
    const action = button.dataset.bindAction;
    button.textContent = bindingCapture === action ? "PRESS A KEY…" : keyLabel(settings.bindings[action]);
    button.classList.toggle("binding-capture", bindingCapture === action);
  });
}

function updateAim(value) {
  aiming = value;
  $(".center-reticle").classList.toggle("aiming", aiming);
  $("#aimButton").classList.toggle("selected", aiming);
}

function disposeObjectResources(object) {
  object.traverse?.(part => {
    part.geometry?.dispose();
    const materials = Array.isArray(part.material) ? part.material : [part.material];
    for (const material of materials) {
      material?.map?.dispose();
      material?.dispose();
    }
  });
  if (!object.traverse) {
    object.geometry?.dispose();
    object.material?.map?.dispose();
    object.material?.dispose();
  }
}

const aimInputs = new Set();

function beginAimInput(source) {
  if (!running || paused || spectating) return;
  if (settings.adsMode === "toggle") {
    if (!aimInputs.has(source)) updateAim(!aiming);
  } else {
    aimInputs.add(source);
    updateAim(true);
  }
  aimInputs.add(source);
}

function endAimInput(source) {
  aimInputs.delete(source);
  if (settings.adsMode === "hold") updateAim(aimInputs.size > 0);
}

function resetSettings() {
  Object.assign(settings, {
    sensitivity: 1,
    volume: .45,
    graphics: "high",
    adsMode: "hold",
    bindings: { ...DEFAULT_BINDINGS }
  });
  bindingCapture = null;
  aimInputs.clear();
  updateAim(false);
  applyGraphics();
  updateSettingsUI();
  saveData(SETTINGS_KEY, settings);
  showNotice("SETTINGS RESET");
}

const GUN_SOUNDS = {
  ak45: { crack: 1500, body: 115, tail: .32, level: 1 },
  m4: { crack: 2100, body: 135, tail: .26, level: .85 },
  pkm: { crack: 1250, body: 95, tail: .38, level: 1.1 },
  scar_h: { crack: 1700, body: 105, tail: .34, level: 1.05 },
  mp5: { crack: 2800, body: 170, tail: .18, level: .65 },
  m24: { crack: 1100, body: 70, tail: .7, level: 1.45 }
};
let noiseBuffer;
const footstepTarget = new THREE.Vector3();

function getAudio() {
  if (settings.volume <= 0) return null;
  try {
    audioContext ||= new AudioContext();
    if (audioContext.state === "suspended") audioContext.resume();
    if (!audioBus) {
      audioBus = audioContext.createGain();
      const compressor = audioContext.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.ratio.value = 6;
      audioBus.connect(compressor);
      compressor.connect(audioContext.destination);
    }
    audioBus.gain.value = settings.volume;
    if (!noiseBuffer) {
      noiseBuffer = audioContext.createBuffer(1, audioContext.sampleRate * 2, audioContext.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    return audioContext;
  } catch (error) {
    console.warn("Unable to start game audio:", error);
    return null;
  }
}

// Returns the gain and stereo pan for a sound at a world position, relative to the camera.
function spatial(x, z, reach = 60) {
  if (!camera) return { gain: 1, pan: 0 };
  const dx = x - camera.position.x;
  const dz = z - camera.position.z;
  const distance = Math.hypot(dx, dz);
  if (distance > reach) return null;
  camera.getWorldDirection(footstepTarget);
  const length = Math.hypot(footstepTarget.x, footstepTarget.z) || 1;
  const rightX = -footstepTarget.z / length;
  const rightZ = footstepTarget.x / length;
  const pan = distance > .5 ? clamp((dx * rightX + dz * rightZ) / distance, -1, 1) * .85 : 0;
  return { gain: 1 / (1 + distance / 9), pan, distance };
}

function soundOutput(ctx, pan = 0) {
  if (!pan || !ctx.createStereoPanner) return audioBus;
  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;
  panner.connect(audioBus);
  return panner;
}

function playNoise({ delay = 0, duration, volume, filter = "lowpass", frequency, endFrequency, q = .8, attack = .002, pan = 0 }) {
  const ctx = getAudio();
  if (!ctx || volume <= .001) return;
  const start = ctx.currentTime + delay;
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;
  const biquad = ctx.createBiquadFilter();
  biquad.type = filter;
  biquad.Q.value = q;
  biquad.frequency.setValueAtTime(frequency, start);
  if (endFrequency) biquad.frequency.exponentialRampToValueAtTime(endFrequency, start + duration);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + attack);
  gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
  source.connect(biquad);
  biquad.connect(gain);
  gain.connect(soundOutput(ctx, pan));
  source.start(start, Math.random() * 1.5, duration + .05);
}

function playTone({ delay = 0, frequency, endFrequency, duration, volume, type = "sine", attack = .004, pan = 0 }) {
  const ctx = getAudio();
  if (!ctx || volume <= .001) return;
  const start = ctx.currentTime + delay;
  const oscillator = ctx.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, start + duration);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + attack);
  gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
  oscillator.connect(gain);
  gain.connect(soundOutput(ctx, pan));
  oscillator.start(start);
  oscillator.stop(start + duration + .05);
}

function soundGunshot(gunId, position) {
  const profile = GUN_SOUNDS[gunId] || GUN_SOUNDS.ak45;
  const place = position ? spatial(position.x, position.z, 90) : { gain: 1, pan: 0, distance: 0 };
  if (!place) return;
  const level = profile.level * place.gain;
  // Far shots lose their sharp crack and keep only the low rumble.
  const crack = profile.crack * (1 - clamp(place.distance / 90, 0, .75));
  playNoise({ duration: .06, volume: .55 * level, filter: "highpass", frequency: crack, q: .5, pan: place.pan });
  playNoise({ duration: profile.tail, volume: .45 * level, frequency: crack * .8, endFrequency: 180, pan: place.pan });
  playTone({ frequency: profile.body, endFrequency: 38, duration: profile.tail * .7, volume: .5 * level, pan: place.pan });
  if (gunId === "m24" && !position) {
    playNoise({ delay: .45, duration: .05, volume: .18, filter: "bandpass", frequency: 2400, q: 3 });
    playNoise({ delay: .7, duration: .06, volume: .2, filter: "bandpass", frequency: 1800, q: 3 });
  }
}

function soundDryFire() {
  playNoise({ duration: .03, volume: .2, filter: "bandpass", frequency: 3200, q: 4 });
}

function soundReload(duration) {
  playNoise({ duration: .05, volume: .22, filter: "bandpass", frequency: 1500, q: 3 });
  playNoise({ delay: duration * .55, duration: .07, volume: .26, filter: "bandpass", frequency: 1100, q: 3 });
  playNoise({ delay: duration * .9, duration: .05, volume: .24, filter: "bandpass", frequency: 2600, q: 4 });
  playNoise({ delay: duration * .9 + .08, duration: .06, volume: .2, filter: "bandpass", frequency: 1900, q: 4 });
}

function soundHit(headshot) {
  playTone({ frequency: headshot ? 1400 : 950, duration: .07, volume: .18, type: "triangle" });
  if (headshot) playTone({ delay: .05, frequency: 2100, duration: .1, volume: .14, type: "triangle" });
}

function soundKill() {
  playTone({ frequency: 660, duration: .12, volume: .16, type: "triangle" });
  playTone({ delay: .08, frequency: 990, duration: .18, volume: .16, type: "triangle" });
}

function soundExplosion(position) {
  const place = spatial(position.x, position.z, 120);
  if (!place) return;
  const level = Math.min(1.6, place.gain * 2.2);
  playNoise({ duration: 1.4, volume: .8 * level, frequency: 1800, endFrequency: 70, attack: .006, pan: place.pan });
  playTone({ frequency: 75, endFrequency: 24, duration: 1.1, volume: .7 * level, pan: place.pan });
  playNoise({ delay: .25, duration: .9, volume: .12 * level, filter: "bandpass", frequency: 2500, endFrequency: 600, q: .6, pan: place.pan });
}

function soundThrow() {
  playNoise({ duration: .05, volume: .25, filter: "bandpass", frequency: 3000, q: 5 });
  playNoise({ delay: .05, duration: .25, volume: .14, filter: "bandpass", frequency: 600, endFrequency: 1600, q: 1.2 });
}

function soundBounce(position, strength) {
  const place = spatial(position.x, position.z, 30);
  if (place) playTone({ frequency: random(700, 900), duration: .08, volume: .12 * place.gain * strength, type: "triangle", pan: place.pan });
}

function soundFootstep(position, sprinting) {
  const place = position ? spatial(position.x, position.z, 22) : { gain: .5, pan: 0 };
  if (!place) return;
  const level = place.gain * (sprinting ? 1.3 : 1);
  playNoise({ duration: .09, volume: .22 * level, frequency: random(380, 520), endFrequency: 120, attack: .004, pan: place.pan });
  playNoise({ duration: .05, volume: .05 * level, filter: "highpass", frequency: 3500, pan: place.pan });
}

function soundHurt() {
  playTone({ frequency: 160, endFrequency: 70, duration: .18, volume: .35 });
  playNoise({ duration: .12, volume: .2, frequency: 900, endFrequency: 200 });
}

function soundPickup(type) {
  if (type === "weapon") {
    playNoise({ duration: .06, volume: .3, filter: "bandpass", frequency: 1400, q: 3 });
    playNoise({ delay: .12, duration: .07, volume: .32, filter: "bandpass", frequency: 2200, q: 4 });
    playTone({ delay: .12, frequency: 180, endFrequency: 90, duration: .1, volume: .2 });
    return;
  }
  const notes = { ammo: [520, 780], medkit: [660, 880], armor: [330, 495], grenade: [440, 660] }[type] || [600, 900];
  playTone({ frequency: notes[0], duration: .08, volume: .14, type: "triangle" });
  playTone({ delay: .07, frequency: notes[1], duration: .12, volume: .14, type: "triangle" });
  if (type === "armor") playNoise({ duration: .1, volume: .14, filter: "bandpass", frequency: 1200, q: 2 });
}

function soundUi() {
  playTone({ frequency: 880, duration: .05, volume: .1, type: "triangle" });
}

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeTexture(draw, size = 512, repeat = 1) {
  const textureCanvas = document.createElement("canvas");
  textureCanvas.width = textureCanvas.height = size;
  const textureContext = textureCanvas.getContext("2d");
  draw(textureContext, size);
  const texture = new THREE.CanvasTexture(textureCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return texture;
}

function valueNoise(randomSource, size, cells) {
  const grid = Array.from({ length: cells * cells }, () => randomSource());
  const smooth = value => value * value * (3 - 2 * value);
  return (x, y) => {
    const sx = x / size * cells;
    const sy = y / size * cells;
    const ix = Math.floor(sx);
    const iy = Math.floor(sy);
    const fx = smooth(sx - ix);
    const fy = smooth(sy - iy);
    const at = (gx, gy) => grid[((gy % cells + cells) % cells) * cells + ((gx % cells + cells) % cells)];
    const upper = at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx;
    const lower = at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx;
    return upper * (1 - fy) + lower * fy;
  };
}

function makeGrassTexture() {
  const size = 512;
  const coarse = valueNoise(seeded(1851), size, 8);
  const medium = valueNoise(seeded(1963), size, 32);
  const fine = valueNoise(seeded(2819), size, 128);
  const grain = seeded(4159);
  return makeTexture((context) => {
    const pixels = context.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const broad = (coarse(x, y) - .5) * 38;
        const detail = (medium(x, y) - .5) * 20;
        const blade = (fine(x, y) - .5) * 11 + (grain() - .5) * 8;
        const shade = broad + detail + blade;
        const index = (y * size + x) * 4;
        pixels.data[index] = clamp(91 + shade, 0, 255);
        pixels.data[index + 1] = clamp(103 + shade, 0, 255);
        pixels.data[index + 2] = clamp(68 + shade * .78, 0, 255);
        pixels.data[index + 3] = 255;
      }
    }
    context.putImageData(pixels, 0, 0);
    context.globalAlpha = .25;
    for (let i = 0; i < 6500; i++) {
      const x = grain() * size;
      const y = grain() * size;
      const length = 2 + grain() * 8;
      context.strokeStyle = grain() > .5 ? "#c1bf7a" : "#253c26";
      context.lineWidth = .4 + grain() * .8;
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x + (grain() - .5) * 2.4, y - length);
      context.stroke();
    }
    context.globalAlpha = 1;
  }, size, 18);
}

function makeSidingTexture() {
  const rng = seeded(473);
  return makeTexture((context, size) => {
    context.fillStyle = "#9a927d";
    context.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 25) {
      const light = Math.floor(rng() * 20) - 10;
      context.fillStyle = `rgb(${154 + light},${146 + light},${124 + light})`;
      context.fillRect(0, y + 1, size, 23);
      context.fillStyle = "#554f43";
      context.fillRect(0, y + 23, size, 2);
      for (let x = 0; x < size; x += 90) {
        context.fillStyle = "#746d5e";
        context.fillRect(x + 1, y + 4, 1, 17);
      }
    }
    for (let i = 0; i < 14000; i++) {
      const x = rng() * size;
      const y = rng() * size;
      context.fillStyle = rng() > .5 ? "#d5c7a344" : "#282b2940";
      context.fillRect(x, y, 1 + rng() * 2, 1);
    }
  }, 512, 1);
}

function makeRoofTexture() {
  const rng = seeded(828);
  return makeTexture((context, size) => {
    context.fillStyle = "#45453d";
    context.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 28) {
      const offset = (Math.floor(y / 28) % 2) * 18;
      for (let x = -20 + offset; x < size; x += 36) {
        const variation = Math.floor(rng() * 24);
        context.fillStyle = `rgb(${83 + variation},${79 + variation},${68 + variation})`;
        context.fillRect(x + 1, y + 1, 34, 25);
        context.fillStyle = "#30312c";
        context.fillRect(x + 1, y + 25, 34, 3);
        context.fillStyle = "#c6b68b28";
        context.fillRect(x + 4, y + 2, 23, 1);
      }
    }
  }, 512, 2);
}

function makeMaterials() {
  const grass = makeGrassTexture();
  const siding = makeSidingTexture();
  const roof = makeRoofTexture();
  materials.grass = new THREE.MeshStandardMaterial({ map: grass, roughness: 1 });
  materials.sand = new THREE.MeshStandardMaterial({ color: 0x998b70, roughness: 1 });
  materials.wall = new THREE.MeshStandardMaterial({ map: siding, roughness: .9 });
  materials.plaster = new THREE.MeshStandardMaterial({ color: 0xa99d82, map: siding, roughness: .89 });
  materials.concrete = new THREE.MeshStandardMaterial({ color: 0x929287, map: siding, roughness: .94 });
  materials.roof = new THREE.MeshStandardMaterial({ map: roof, roughness: .95, side: THREE.DoubleSide });
  materials.wood = new THREE.MeshStandardMaterial({ color: 0x65533d, roughness: .9 });
  materials.trim = new THREE.MeshStandardMaterial({ color: 0xddd0ad, roughness: .76 });
  materials.glass = new THREE.MeshStandardMaterial({ color: 0x577078, roughness: .27, metalness: .17 });
  materials.darkGlass = new THREE.MeshStandardMaterial({ color: 0x273940, roughness: .3, metalness: .12 });
  materials.bark = new THREE.MeshStandardMaterial({ color: 0x68543c, roughness: 1 });
  materials.leaves = [
    new THREE.MeshStandardMaterial({ color: 0x425a3b, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x536742, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x64744a, roughness: 1 })
  ];
  materials.stone = new THREE.MeshStandardMaterial({ color: 0x73756b, roughness: 1 });
}

function box(name, dimensions, position, material, parent = scene, castShadow = true) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...dimensions), material);
  mesh.name = name;
  mesh.position.set(...position);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function makeWindow(parent, x, y, z, rotation = 0, width = .82, height = .92) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.y = rotation;
  parent.add(group);
  box("window recess", [width + .12, height + .12, .05], [0, 0, 0], materials.wood, group, false);
  box("window glass", [width, height, .045], [0, 0, .028], materials.glass, group, false);
  for (const side of [-1, 1]) box("window frame", [.055, height + .14, .07], [side * (width / 2 + .025), 0, .057], materials.trim, group, false);
  for (const side of [-1, 1]) box("window sill", [width + .16, .05, .1], [0, side * (height / 2 + .055), .065], materials.trim, group, false);
  box("window mullion", [.035, height, .09], [0, 0, .08], materials.trim, group, false);
  box("window mullion", [width, .035, .09], [0, 0, .08], materials.trim, group, false);
  return group;
}

function addGableRoof(parent, width, depth, wallHeight, ridgeHeight) {
  const eave = wallHeight - .12;
  const ridge = wallHeight + ridgeHeight;
  const positions = [
    -width / 2, eave, -depth / 2, 0, ridge, -depth / 2, 0, ridge, depth / 2, -width / 2, eave, depth / 2,
    width / 2, eave, -depth / 2, 0, ridge, -depth / 2, 0, ridge, depth / 2, width / 2, eave, depth / 2
  ];
  const indices = [0, 2, 1, 0, 3, 2, 4, 6, 7, 4, 5, 6];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute([
    0, 0, .5, 0, .5, 1, 0, 1,
    1, 0, 1, 1, .5, 1, .5, 0
  ], 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const roof = new THREE.Mesh(geometry, materials.roof);
  roof.position.y = 0;
  roof.castShadow = true;
  roof.receiveShadow = true;
  parent.add(roof);
  const endShape = new THREE.Shape();
  endShape.moveTo(-width / 2, eave);
  endShape.lineTo(width / 2, eave);
  endShape.lineTo(0, ridge);
  endShape.closePath();
  const gableGeometry = new THREE.ShapeGeometry(endShape);
  const front = new THREE.Mesh(gableGeometry, materials.plaster);
  front.position.z = -depth / 2 + .015;
  front.castShadow = true;
  parent.add(front);
  const back = new THREE.Mesh(gableGeometry, materials.plaster);
  back.position.z = depth / 2 - .015;
  back.rotation.y = Math.PI;
  back.castShadow = true;
  parent.add(back);
  const ridgeBeam = box("roof ridge", [width + .18, .13, .16], [0, ridge, 0], materials.wood, parent);
  ridgeBeam.castShadow = true;
  for (const z of [-depth / 2, depth / 2]) {
    box("roof fascia", [width + .1, .16, .12], [0, eave, z], materials.wood, parent);
  }
}

function createBuilding(tileX, tileZ, widthTiles, depthTiles, variant) {
  const width = widthTiles * TILE;
  const depth = depthTiles * TILE;
  const height = variant === 0 ? 3.35 : 3.65;
  const centerX = (tileX + widthTiles / 2) * TILE;
  const centerZ = (tileZ + depthTiles / 2) * TILE;
  const building = new THREE.Group();
  building.position.set(centerX, 0, centerZ);
  scene.add(building);

  const facade = variant === 0 ? materials.wall : variant === 1 ? materials.plaster : materials.concrete;
  const body = box("building walls", [width, height, depth], [0, height / 2, 0], facade, building);
  blockers.push(body);
  buildingBounds.push({ minX: centerX - width / 2, maxX: centerX + width / 2, minZ: centerZ - depth / 2, maxZ: centerZ + depth / 2 });
  box("foundation", [width + .18, .25, depth + .18], [0, .12, 0], materials.concrete, building);

  const countX = Math.max(1, Math.floor(width / 2.3));
  for (const side of [-1, 1]) {
    const frontZ = side * (depth / 2 + .035);
    for (let i = 0; i < countX; i++) {
      const windowX = (i - (countX - 1) / 2) * Math.min(2.25, width / countX);
      const skipDoor = side === -1 && i === Math.floor(countX / 2) && width > 5;
      if (!skipDoor) makeWindow(building, windowX, 2.1, frontZ, side < 0 ? Math.PI : 0, .78, .88);
    }
    const sideWindowCount = Math.max(1, Math.floor(depth / 3));
    for (let i = 0; i < sideWindowCount; i++) {
      const z = (i - (sideWindowCount - 1) / 2) * Math.min(2.7, depth / sideWindowCount);
      makeWindow(building, side * (width / 2 + .035), 2.1, z, side > 0 ? Math.PI / 2 : -Math.PI / 2, .72, .82);
    }
  }

  const doorX = width > 5 ? random(-width * .27, width * .27) : 0;
  const door = new THREE.Group();
  door.position.set(doorX, 0, -depth / 2 - .08);
  building.add(door);
  box("front door", [.88, 2.02, .11], [0, 1.06, 0], materials.wood, door);
  box("door inset", [.58, 1.5, .02], [0, 1.08, -.065], materials.plaster, door, false);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(.045, 10, 8), new THREE.MeshStandardMaterial({ color: 0xb7a474, metalness: .65, roughness: .32 }));
  knob.position.set(.29, 1.03, -.11);
  door.add(knob);
  box("front step", [1.18, .18, .58], [doorX, .09, -depth / 2 - .35], materials.stone, building);
  addGableRoof(building, width + .48, depth + .48, height + .16, 1.05);

  const chimney = box("chimney", [.48, 1.35, .5], [width * .28, height + .64, depth * .16], materials.concrete, building);
  chimney.castShadow = true;

  return building;
}

function createTree(x, z, scale = 1) {
  const tree = new THREE.Group();
  tree.position.set(x, 0, z);
  tree.scale.setScalar(scale);
  scene.add(tree);
  const trunkHeight = random(2.4, 3.6);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.14, .25, trunkHeight, 9), materials.bark);
  trunk.position.y = trunkHeight / 2;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  tree.add(trunk);
  const branchMaterial = materials.bark;
  for (let i = 0; i < 3; i++) {
    const branch = new THREE.Mesh(new THREE.CylinderGeometry(.035, .09, 1.1, 7), branchMaterial);
    branch.position.set((i - 1) * .25, trunkHeight * (.64 + (i % 2) * .12), 0);
    branch.rotation.z = (i - 1) * .48;
    branch.rotation.x = (i - 1) * .22;
    branch.castShadow = true;
    tree.add(branch);
  }
  const crownGeometry = new THREE.SphereGeometry(1, 15, 11);
  const crownPositions = crownGeometry.attributes.position;
  const crownRng = seeded(Math.floor(x * 251 + z * 997));
  for (let i = 0; i < crownPositions.count; i++) {
    const perturbation = .92 + crownRng() * .17;
    crownPositions.setXYZ(
      i,
      crownPositions.getX(i) * perturbation,
      crownPositions.getY(i) * perturbation,
      crownPositions.getZ(i) * perturbation
    );
  }
  crownGeometry.computeVertexNormals();
  for (let i = 0; i < 10; i++) {
    const crown = new THREE.Mesh(crownGeometry, materials.leaves[Math.floor(Math.random() * materials.leaves.length)]);
    const angle = i * 2.4;
    const radius = i === 0 ? 0 : random(.4, 1);
    crown.position.set(Math.cos(angle) * radius, trunkHeight + random(-.15, 1), Math.sin(angle) * radius);
    crown.scale.set(random(.65, 1.05), random(.65, 1), random(.65, 1.05));
    crown.rotation.set(random(-.3, .3), random(0, Math.PI), random(-.3, .3));
    crown.castShadow = true;
    crown.receiveShadow = true;
    tree.add(crown);
  }
  scenery.push({ x, z, trunkRadius: .25 * scale });
  return tree;
}

function createRock(x, z, scale) {
  const geometry = new THREE.DodecahedronGeometry(scale, 1);
  const rock = new THREE.Mesh(geometry, materials.stone);
  rock.position.set(x, scale * .42, z);
  rock.scale.set(1.5, .85, 1);
  rock.rotation.set(random(-.2, .2), random(0, Math.PI), random(-.2, .2));
  rock.castShadow = true;
  rock.receiveShadow = true;
  scene.add(rock);
}

function createGrass() {
  const blade = new THREE.BufferGeometry();
  const vertices = new Float32Array([
    -.018, 0, 0, .018, 0, 0, .012, .23, 0,
    -.018, 0, 0, .012, .23, 0, -.023, .19, 0
  ]);
  blade.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
  blade.computeVertexNormals();
  const grassMaterial = new THREE.MeshStandardMaterial({
    color: 0x819064,
    roughness: 1,
    side: THREE.DoubleSide
  });
  const count = 7000;
  const instanced = new THREE.InstancedMesh(blade, grassMaterial, count);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const rng = seeded(2359);
  let placed = 0;
  for (let attempt = 0; attempt < count * 2 && placed < count; attempt++) {
    const x = 1 + rng() * (WORLD - 2);
    const z = 1 + rng() * (WORLD - 2);
    if (buildingBounds.some(bound => x > bound.minX - .8 && x < bound.maxX + .8 && z > bound.minZ - .8 && z < bound.maxZ + .8)) continue;
    position.set(x, .015, z);
    rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI);
    const s = .35 + rng() * .75;
    scale.set(s, s, s);
    matrix.compose(position, rotation, scale);
    instanced.setMatrixAt(placed++, matrix);
    const bladeShade = .76 + rng() * .44;
    instanced.setColorAt(placed - 1, new THREE.Color(bladeShade * .93, bladeShade, bladeShade * .8));
  }
  instanced.count = placed;
  instanced.instanceMatrix.needsUpdate = true;
  instanced.receiveShadow = true;
  instanced.frustumCulled = false;
  scene.add(instanced);
}

function createDistantHills() {
  const hillMaterials = [
    new THREE.MeshStandardMaterial({ color: 0x718172, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x839082, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x929c8e, roughness: 1 })
  ];
  const rng = seeded(716);
  for (let i = 0; i < 28; i++) {
    const angle = i / 28 * Math.PI * 2;
    const radius = 126 + rng() * 18;
    const hill = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 2),
      hillMaterials[i % hillMaterials.length]
    );
    hill.position.set(Math.cos(angle) * radius, 1.5 + rng() * 2, Math.sin(angle) * radius);
    hill.scale.set(20 + rng() * 14, 3.5 + rng() * 3, 15 + rng() * 10);
    hill.rotation.y = rng() * Math.PI;
    hill.receiveShadow = true;
    scene.add(hill);
  }
}

function createWorld() {
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(1000, 1000),
    new THREE.MeshBasicMaterial({ color: 0x49636b })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(WORLD / 2, -.46, WORLD / 2);
  water.receiveShadow = true;
  scene.add(water);

  const shore = new THREE.Mesh(new THREE.PlaneGeometry(101, 101), materials.sand);
  shore.rotation.x = -Math.PI / 2;
  shore.position.set(WORLD / 2, -.17, WORLD / 2);
  shore.receiveShadow = true;
  scene.add(shore);

  const terrain = new THREE.Mesh(new THREE.PlaneGeometry(WORLD, WORLD, 1, 1), materials.grass);
  terrain.rotation.x = -Math.PI / 2;
  terrain.position.set(WORLD / 2, -.1, WORLD / 2);
  terrain.receiveShadow = true;
  scene.add(terrain);
  box("distant island base", [98, .8, 98], [WORLD / 2, -.52, WORLD / 2], materials.sand, scene, false);

  const blocks = [
    [4, 4, 2, 2], [9, 3, 1, 3], [15, 3, 3, 2], [19, 7, 2, 2],
    [3, 10, 3, 1], [8, 9, 2, 3], [14, 8, 2, 3], [18, 12, 3, 1],
    [3, 15, 2, 3], [7, 17, 3, 2], [12, 14, 2, 2], [17, 17, 3, 2],
    [10, 21, 2, 1], [5, 6, 1, 1], [20, 10, 1, 1], [5, 20, 1, 1]
  ];
  blocks.forEach((block, index) => createBuilding(...block, index % 3));
  createGrass();

  const rng = seeded(5209);
  let added = 0;
  for (let attempt = 0; attempt < 280 && added < 55; attempt++) {
    const x = 2 + rng() * (WORLD - 4);
    const z = 2 + rng() * (WORLD - 4);
    if (buildingBounds.some(bound => x > bound.minX - 2.2 && x < bound.maxX + 2.2 && z > bound.minZ - 2.2 && z < bound.maxZ + 2.2)) continue;
    const edgeDistance = Math.min(x, z, WORLD - x, WORLD - z);
    if (edgeDistance < 1.4) continue;
    createTree(x, z, .72 + rng() * .55);
    added++;
  }
  for (let i = 0; i < 28; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 47 + rng() * 3;
    createRock(WORLD / 2 + Math.cos(angle) * radius, WORLD / 2 + Math.sin(angle) * radius, .5 + rng() * 1.2);
  }
  createDistantHills();

  const zoneGeometry = new THREE.TorusGeometry(1, .055, 8, 256);
  const zoneMaterial = new THREE.MeshBasicMaterial({ color: 0xc9ff3b, transparent: true, opacity: .83 });
  zoneRing = new THREE.Mesh(zoneGeometry, zoneMaterial);
  zoneRing.rotation.x = -Math.PI / 2;
  zoneRing.position.set(WORLD / 2, .08, WORLD / 2);
  scene.add(zoneRing);
}

function createHumanoid(bot) {
  const group = new THREE.Group();
  const uniform = new THREE.MeshStandardMaterial({ color: bot.uniform, roughness: .92 });
  const vest = new THREE.MeshStandardMaterial({ color: bot.vest, roughness: .88 });
  const pants = new THREE.MeshStandardMaterial({ color: bot.pants, roughness: .95 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xb68e6d, roughness: .92 });
  const boot = new THREE.MeshStandardMaterial({ color: 0x302e26, roughness: .98 });
  const helmet = new THREE.MeshStandardMaterial({ color: bot.helmet, roughness: .8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x252820, roughness: .82 });
  const webbing = new THREE.MeshStandardMaterial({ color: 0x34392f, roughness: .94 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x4a4b42, roughness: .42, metalness: .65 });
  const skinShadow = new THREE.MeshStandardMaterial({ color: 0x574b3d, roughness: .9 });
  const parts = {};

  const part = (name, geometry, material, position, parent = group) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.position.set(...position);
    if (name.includes("helmet") || name.startsWith("ear ")) mesh.userData.hitRegion = "head";
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const torso = part("torso", new THREE.CapsuleGeometry(.255, .49, 6, 12), uniform, [0, 1.2, 0]);
  torso.scale.set(1.08, 1, .9);
  const plate = part("armour plate", new RoundedBoxGeometry(.43, .49, .1, 3, .035), vest, [0, 1.23, .235]);
  plate.rotation.x = -.04;
  part("plate carrier upper", new RoundedBoxGeometry(.41, .09, .11, 2, .025), webbing, [0, 1.49, .22]);

  for (const side of [-1, 1]) {
    part("plate carrier strap", new RoundedBoxGeometry(.075, .38, .07, 2, .024), webbing, [side * .19, 1.47, .15]);
    const pouchX = side * .255;
    const pouch = part("magazine pouch", new RoundedBoxGeometry(.14, .18, .13, 2, .018), webbing, [pouchX, 1.12, .25]);
    pouch.rotation.y = side * -.08;
    part("pouch flap", new RoundedBoxGeometry(.11, .045, .018, 2, .008), vest, [pouchX, 1.21, .32]);
    part("radio pouch", new RoundedBoxGeometry(.11, .24, .09, 2, .018), webbing, [side * .27, 1.45, -.01]);
    const buckle = part("carrier buckle", new THREE.BoxGeometry(.04, .045, .02), metal, [side * .19, 1.46, .22]);
    buckle.material = metal;
  }
  part("belt", new THREE.CylinderGeometry(.235, .235, .105, 12), webbing, [0, .83, 0]);
  part("belt buckle", new RoundedBoxGeometry(.12, .09, .035, 2, .015), metal, [0, .84, .235]);
  part("utility pouch", new RoundedBoxGeometry(.16, .16, .11, 2, .02), webbing, [-.31, .81, .035]);
  part("holster", new THREE.BoxGeometry(.12, .27, .13), webbing, [.3, .72, 0]);
  part("backpack body", new RoundedBoxGeometry(.36, .46, .2, 3, .045), dark, [0, 1.2, -.265]);
  part("backpack lid", new RoundedBoxGeometry(.37, .13, .215, 2, .03), vest, [0, 1.43, -.27]);
  for (const side of [-1, 1]) {
    part("pack side pouch", new RoundedBoxGeometry(.11, .23, .15, 2, .025), webbing, [side * .21, 1.14, -.27]);
    part("pack strap", new RoundedBoxGeometry(.045, .4, .04, 2, .014), vest, [side * .18, 1.2, -.15]);
  }

  const head = new THREE.Group();
  head.position.set(0, 1.72, .015);
  head.name = "head";
  group.add(head);
  part("face", new THREE.SphereGeometry(.15, 20, 14), skin, [0, .015, .018], head).scale.set(.83, 1.07, .85);
  part("jaw", new THREE.SphereGeometry(.115, 16, 10), skin, [0, -.07, .095], head).scale.set(.8, .52, .64);
  const eyeMaterial = new THREE.MeshStandardMaterial({ color: 0x232722, roughness: .32 });
  const eyeLens = new THREE.MeshStandardMaterial({ color: 0x293a39, roughness: .22, metalness: .18 });
  for (const side of [-1, 1]) {
    part("eye", new THREE.SphereGeometry(.022, 8, 6), eyeMaterial, [side * .052, .035, .137], head);
    part("goggle rim", new THREE.BoxGeometry(.09, .072, .045), metal, [side * .055, .043, .143], head);
    part("goggle lens", new RoundedBoxGeometry(.069, .047, .012, 2, .009), eyeLens, [side * .055, .043, .17], head);
  }
  part("goggle bridge", new THREE.BoxGeometry(.035, .025, .04), webbing, [0, .04, .159], head);
  part("nose", new THREE.ConeGeometry(.027, .085, 5), skin, [0, -.012, .159], head).rotation.x = Math.PI / 2;
  part("neck", new THREE.CylinderGeometry(.09, .11, .14, 10), skinShadow, [0, 1.58, 0]);
  const helmetShell = part("helmet shell", new THREE.SphereGeometry(.195, 20, 14, 0, Math.PI * 2, 0, Math.PI * .57), helmet, [0, 1.82, 0]);
  helmetShell.scale.set(1.04, .96, 1.08);
  part("helmet front brim", new RoundedBoxGeometry(.31, .04, .16, 3, .018), helmet, [0, 1.805, .13]).rotation.x = -.12;
  part("helmet mount", new RoundedBoxGeometry(.07, .1, .07, 2, .014), webbing, [0, 1.86, .2]);
  for (const side of [-1, 1]) {
    part("helmet rail", new RoundedBoxGeometry(.17, .035, .04, 2, .012), webbing, [side * .17, 1.77, 0]);
    part("ear protection", new RoundedBoxGeometry(.07, .12, .08, 3, .02), dark, [side * .181, 1.74, .025]);
    part("ear pad", new THREE.CylinderGeometry(.047, .047, .022, 12), vest, [side * .22, 1.74, .03]).rotation.z = Math.PI / 2;
  }
  const strap = part("helmet chin strap", new THREE.TorusGeometry(.14, .012, 5, 18, Math.PI), webbing, [0, 1.73, .03]);
  strap.rotation.x = Math.PI / 2;

  const hips = part("hips", new RoundedBoxGeometry(.42, .22, .29, 3, .06), pants, [0, .78, 0]);
  hips.rotation.x = -.02;

  for (const side of [-1, 1]) {
    const shoulder = part("shoulder pad", new THREE.SphereGeometry(.135, 14, 10), vest, [side * .29, 1.43, .015]);
    shoulder.scale.set(1.12, .9, 1.12);
    part("arm patch", new RoundedBoxGeometry(.09, .1, .025, 2, .02), webbing, [side * .37, 1.39, .04]);

    const armPivot = new THREE.Group();
    armPivot.name = side < 0 ? "leftArm" : "rightArm";
    armPivot.position.set(side * .32, 1.4, .015);
    armPivot.rotation.x = -.84;
    armPivot.rotation.z = -side * .24;
    armPivot.userData.walkPose = { x: -.84, z: -side * .24 };
    group.add(armPivot);
    const upperArm = part("upper arm", new THREE.CapsuleGeometry(.083, .31, 5, 9), uniform, [0, -.2, .035], armPivot);
    upperArm.rotation.x = .1;
    const elbow = part("elbow pad", new THREE.SphereGeometry(.09, 10, 8), vest, [0, -.4, .06], armPivot);
    elbow.scale.set(1, .82, .9);

    const forearm = new THREE.Group();
    forearm.position.set(0, -.4, .06);
    forearm.rotation.x = -.48;
    forearm.rotation.z = side * .28;
    armPivot.add(forearm);
    part("forearm", new THREE.CapsuleGeometry(.065, .29, 5, 8), uniform, [0, -.19, .015], forearm);
    part("glove cuff", new RoundedBoxGeometry(.13, .09, .11, 2, .022), webbing, [0, -.34, .025], forearm);
    part("gloved hand", new RoundedBoxGeometry(.105, .13, .09, 3, .033), skinShadow, [0, -.42, .105], forearm);
    parts[armPivot.name] = armPivot;

    const legPivot = new THREE.Group();
    legPivot.name = side < 0 ? "leftLeg" : "rightLeg";
    legPivot.position.set(side * .13, .78, 0);
    legPivot.userData.walkPose = { x: 0 };
    group.add(legPivot);
    part("thigh", new THREE.CapsuleGeometry(.105, .31, 5, 9), pants, [0, -.23, 0], legPivot);
    const knee = part("knee pad", new RoundedBoxGeometry(.16, .17, .065, 3, .035), vest, [0, -.43, .08], legPivot);
    knee.rotation.x = -.06;
    const lowerLeg = new THREE.Group();
    lowerLeg.name = side < 0 ? "leftCalf" : "rightCalf";
    lowerLeg.position.set(0, -.47, 0);
    legPivot.add(lowerLeg);
    part("calf", new THREE.CapsuleGeometry(.075, .31, 5, 8), pants, [0, -.2, 0], lowerLeg);
    part("boot", new RoundedBoxGeometry(.19, .15, .33, 3, .036), boot, [0, -.41, .055], lowerLeg);
    part("boot sole", new RoundedBoxGeometry(.195, .036, .34, 2, .009), dark, [0, -.49, .055], lowerLeg);
    parts[legPivot.name] = legPivot;
    parts[lowerLeg.name] = lowerLeg;
  }

  const rifle = new THREE.Group();
  rifle.name = "bot rifle";
  rifle.position.set(.105, 1.17, .34);
  const rifleBody = part("rifle receiver", new RoundedBoxGeometry(.14, .13, .38, 3, .025), dark, [0, 0, 0], rifle);
  rifleBody.rotation.y = 0;
  part("rifle upper", new RoundedBoxGeometry(.12, .045, .32, 2, .012), metal, [0, .078, .015], rifle);
  part("rifle handguard", new RoundedBoxGeometry(.115, .105, .25, 2, .018), webbing, [0, .012, .29], rifle);
  part("rifle stock", new RoundedBoxGeometry(.105, .11, .23, 2, .02), materials.wood, [0, 0, -.3], rifle);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.024, .03, .43, 10), metal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, .035, .59);
  barrel.castShadow = true;
  rifle.add(barrel);
  const sight = part("rifle sight", new RoundedBoxGeometry(.065, .07, .08, 2, .012), metal, [0, .145, .06], rifle);
  sight.rotation.x = -.04;
  part("rifle magazine", new RoundedBoxGeometry(.095, .2, .13, 2, .02), dark, [0, -.16, .03], rifle).rotation.x = -.12;
  part("rifle grip", new RoundedBoxGeometry(.075, .15, .085, 2, .018), dark, [0, -.135, -.11], rifle).rotation.x = -.24;
  part("rifle front post", new RoundedBoxGeometry(.025, .12, .025, 2, .006), metal, [0, .105, .49], rifle);
  part("rifle front ears", new RoundedBoxGeometry(.11, .025, .035, 2, .006), metal, [0, .075, .49], rifle);
  part("charging handle", new RoundedBoxGeometry(.07, .045, .06, 2, .01), metal, [-.09, .04, -.07], rifle);
  part("ejection port", new RoundedBoxGeometry(.014, .055, .14, 2, .006), webbing, [.075, .015, .025], rifle);
  part("selector switch", new THREE.CylinderGeometry(.035, .035, .018, 12), metal, [.075, -.02, -.105], rifle).rotation.z = Math.PI / 2;
  for (const z of [.17, .24, .31, .38, .45]) {
    part("handguard vent", new RoundedBoxGeometry(.015, .035, .035, 2, .007), dark, [.061, .015, z], rifle);
    part("handguard vent", new RoundedBoxGeometry(.015, .035, .035, 2, .007), dark, [-.061, .015, z], rifle);
  }
  for (const z of [-.08, .015]) {
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, .015, 12), metal);
    pin.rotation.z = Math.PI / 2;
    pin.position.set(.077, -.01, z);
    rifle.add(pin);
  }
  const muzzleFlash = new THREE.Mesh(
    new THREE.ConeGeometry(.075, .25, 7),
    new THREE.MeshBasicMaterial({ color: 0xffdd8a, transparent: true, opacity: 0 })
  );
  muzzleFlash.rotation.x = -Math.PI / 2;
  muzzleFlash.position.set(0, .035, .85);
  muzzleFlash.name = "bot muzzle flash";
  rifle.add(muzzleFlash);
  group.add(rifle);
  parts.rifle = rifle;

  head.traverse(object => {
    if (object.isMesh) object.userData.hitRegion = "head";
  });
  group.userData.bot = bot;
  group.traverse(object => {
    if (object.isMesh) {
      object.userData.bot = bot;
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  bot.group = group;
  bot.parts = Object.values(parts);
  bot.flashMaterials = [uniform, vest];
  return group;
}

function createWeapon() {
  weapon = new THREE.Group();
  const receiverMat = new THREE.MeshStandardMaterial({ color: 0x4b5349, roughness: .42, metalness: .62 });
  const polymer = new THREE.MeshStandardMaterial({ color: 0x41453d, roughness: .78 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x85867d, roughness: .35, metalness: .76 });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x394438, roughness: .95 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x4d493d, roughness: .9 });

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(.16, .15, .43), receiverMat);
  receiver.position.set(.07, -.015, -.17);
  weapon.add(receiver);
  const receiverSide = new THREE.Mesh(new RoundedBoxGeometry(.014, .082, .2, 3, .018), polymer);
  receiverSide.position.set(.153, -.005, -.19);
  weapon.add(receiverSide);
  const ejectionPort = new THREE.Mesh(new RoundedBoxGeometry(.009, .036, .11, 2, .008), metal);
  ejectionPort.position.set(.164, .018, -.17);
  weapon.add(ejectionPort);
  const chargingHandle = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, .09, 10), metal);
  chargingHandle.rotation.z = Math.PI / 2;
  chargingHandle.position.set(.17, .075, -.1);
  weapon.add(chargingHandle);
  const fireSelector = new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, .022, 12), metal);
  fireSelector.rotation.z = Math.PI / 2;
  fireSelector.position.set(.165, -.045, -.005);
  weapon.add(fireSelector);
  const upper = new THREE.Mesh(new THREE.BoxGeometry(.14, .045, .37), metal);
  upper.position.set(.07, .065, -.19);
  weapon.add(upper);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.023, .03, .48, 12), metal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(.075, .045, -.58);
  weapon.add(barrel);
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(.038, .03, .1, 12), polymer);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(.075, .045, -.87);
  weapon.add(muzzle);
  for (let i = 0; i < 4; i++) {
    const port = new THREE.Mesh(new THREE.BoxGeometry(.008, .018, .035), metal);
    port.position.set(.075 + (i % 2 ? .025 : -.025), .045 + (i < 2 ? .025 : -.025), -.87);
    weapon.add(port);
  }
  const stock = new THREE.Mesh(new THREE.BoxGeometry(.13, .12, .31), polymer);
  stock.position.set(.06, -.015, .18);
  weapon.add(stock);
  const magazine = new THREE.Group();
  magazine.name = "magazine";
  magazine.position.set(.075, -.17, -.17);
  magazine.rotation.x = -.12;
  weapon.add(magazine);
  const magBody = new THREE.Mesh(new RoundedBoxGeometry(.105, .24, .15, 3, .022), polymer);
  magazine.add(magBody);
  const magFloor = new THREE.Mesh(new RoundedBoxGeometry(.115, .025, .16, 2, .008), metal);
  magFloor.position.y = -.125;
  magazine.add(magFloor);
  for (let i = -1; i <= 1; i++) {
    const rib = new THREE.Mesh(new RoundedBoxGeometry(.012, .17, .008, 2, .003), receiverMat);
    rib.position.set(i * .031, 0, .077);
    magazine.add(rib);
  }
  weapon.userData.magazine = magazine;
  const grip = new THREE.Mesh(new THREE.BoxGeometry(.09, .17, .11), polymer);
  grip.position.set(.07, -.15, -.005);
  grip.rotation.x = -.23;
  weapon.add(grip);
  const handguard = new THREE.Mesh(new THREE.BoxGeometry(.13, .1, .32), polymer);
  handguard.position.set(.07, -.005, -.48);
  weapon.add(handguard);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const vent = new THREE.Mesh(new RoundedBoxGeometry(.012, .026, .026, 2, .005), metal);
      vent.position.set(side * .071, -.005, -.59 + i * .038);
      weapon.add(vent);
    }
    const rail = new THREE.Mesh(new RoundedBoxGeometry(.02, .042, .29, 2, .006), metal);
    rail.position.set(side * .072, .058, -.48);
    weapon.add(rail);
  }
  for (let i = 0; i < 9; i++) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(.15, .017, .018), metal);
    tooth.position.set(.07, .089, -.55 + i * .035);
    weapon.add(tooth);
  }
  const sight = new THREE.Mesh(new THREE.BoxGeometry(.055, .06, .08), metal);
  sight.position.set(.07, .115, -.32);
  weapon.add(sight);
  const optic = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .15), polymer);
  optic.position.set(.07, .15, -.19);
  weapon.add(optic);
  const opticGlass = new THREE.Mesh(new THREE.BoxGeometry(.06, .055, .008), new THREE.MeshBasicMaterial({ color: 0x80b3ac }));
  opticGlass.position.set(.07, .15, -.267);
  weapon.add(opticGlass);

  const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(.085, .35, 4, 8), sleeve);
  forearm.position.set(-.09, -.31, -.34);
  forearm.rotation.x = -.78;
  forearm.rotation.z = .18;
  weapon.add(forearm);
  const hand = new THREE.Mesh(new THREE.SphereGeometry(.095, 12, 10), glove);
  hand.position.set(-.01, -.2, -.43);
  hand.scale.set(1, .65, 1.25);
  weapon.add(hand);
  const rearArm = new THREE.Mesh(new THREE.CapsuleGeometry(.1, .4, 4, 8), sleeve);
  rearArm.position.set(.22, -.38, .05);
  rearArm.rotation.z = -.2;
  weapon.add(rearArm);
  const gripHand = new THREE.Mesh(new RoundedBoxGeometry(.12, .12, .1, 3, .035), glove);
  gripHand.position.set(.095, -.12, -.005);
  weapon.add(gripHand);
  const chargingHand = new THREE.Mesh(new RoundedBoxGeometry(.11, .1, .13, 3, .032), glove);
  chargingHand.position.set(.005, -.175, -.42);
  weapon.add(chargingHand);
  const sling = new THREE.Mesh(new THREE.TorusGeometry(.18, .014, 5, 20, Math.PI * 1.25), sleeve);
  sling.position.set(.16, -.08, .08);
  sling.rotation.set(Math.PI / 2, 0, -.42);
  weapon.add(sling);

  muzzleLight = new THREE.PointLight(0xffc477, 0, 5, 2);
  muzzleLight.position.set(.075, .045, -.9);
  weapon.add(muzzleLight);
  const flashGeometry = new THREE.SphereGeometry(.08, 8, 8);
  const flashMesh = new THREE.Mesh(flashGeometry, new THREE.MeshBasicMaterial({ color: 0xffdf93, transparent: true, opacity: 0 }));
  flashMesh.position.copy(muzzleLight.position);
  flashMesh.name = "muzzleFlash";
  weapon.add(flashMesh);

  weapon.scale.setScalar(.65);
  weapon.position.set(.3, -.33, -.82);
  camera.add(weapon);
  receiverMat.emissive.setHex(0x121712);
  receiverMat.emissiveIntensity = .65;
  polymer.emissive.setHex(0x10130f);
  polymer.emissiveIntensity = .6;
  metal.emissive.setHex(0x191c19);
  metal.emissiveIntensity = .35;
  const details = new THREE.Group();
  details.name = "weapon profile details";
  const ammoBox = new THREE.Mesh(new RoundedBoxGeometry(.17, .18, .24, 3, .025), polymer);
  ammoBox.position.set(.075, -.2, -.18);
  details.add(ammoBox);
  const ammoBoxBand = new THREE.Mesh(new RoundedBoxGeometry(.18, .025, .25, 2, .008), metal);
  ammoBoxBand.position.set(.075, -.2, -.18);
  details.add(ammoBoxBand);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(.012, .018, .38, 7), metal);
    leg.position.set(.075 + side * .11, -.22, -.59);
    leg.rotation.z = side * -.28;
    details.add(leg);
  }
  weapon.add(details);
  weapon.userData.visualParts = { receiverMat, polymer, metal, magazine, stock, barrel, details };
  weapon.userData.detailMeshes = details.children;
  applyGunVisual();
  const cameraFill = new THREE.PointLight(0xe5e0ce, 28, 4.5, 2);
  cameraFill.position.set(-.25, .35, .4);
  camera.add(cameraFill);
}

function applyGunVisual() {
  if (!weapon?.userData.visualParts) return;
  const { receiverMat, polymer, metal, magazine, stock, barrel, details } = weapon.userData.visualParts;
  const colors = {
    ak45: [0x6a4930, 0x805939],
    m4: [0x41453d, 0x4b5349],
    pkm: [0x41443a, 0x5b5948],
    scar_h: [0x75634a, 0x81704f],
    mp5: [0x333a38, 0x46504b],
    m24: [0x705238, 0x766047]
  };
  const [furnitureColor, receiverColor] = colors[selectedGun.id];
  polymer.color.setHex(furnitureColor);
  receiverMat.color.setHex(receiverColor);
  metal.color.setHex(selectedGun.id === "ak45" || selectedGun.id === "m24" ? 0x77705e : 0x85867d);
  magazine.scale.set(1, selectedGun.magazineSize > 40 ? 1.28 : selectedGun.magazineSize <= 5 ? .76 : 1, 1);
  magazine.rotation.z = selectedGun.id === "ak45" ? -.12 : 0;
  stock.scale.set(selectedGun.id === "m24" ? 1.22 : 1, 1, selectedGun.id === "mp5" ? .75 : 1);
  barrel.scale.set(1, selectedGun.id === "m24" ? 1.55 : selectedGun.id === "mp5" ? .72 : selectedGun.id === "pkm" ? 1.18 : 1, 1);
  details.visible = selectedGun.id === "pkm";
}

function findSpawn(minDistance = 0, avoid) {
  for (let attempt = 0; attempt < 300; attempt++) {
    const x = random(21, WORLD - 21);
    const z = random(21, WORLD - 21);
    if (buildingBounds.some(bound => x > bound.minX - .8 && x < bound.maxX + .8 && z > bound.minZ - .8 && z < bound.maxZ + .8)) continue;
    if (scenery.some(tree => Math.hypot(x - tree.x, z - tree.z) < tree.trunkRadius + 1.1)) continue;
    if (avoid && Math.hypot(x - avoid.x, z - avoid.z) < minDistance) continue;
    return { x, z };
  }
  return { x: WORLD / 2, z: WORLD / 2 };
}

// A simplified world model of a gun, shaped roughly like the weapon it represents.
function createPickupGun(gun, group) {
  const body = new THREE.MeshStandardMaterial({ color: 0x3d423a, roughness: .6, metalness: .45 });
  const accent = new THREE.MeshStandardMaterial({ color: new THREE.Color(gun.color), roughness: .55, metalness: .3 });
  const barrelLength = { m24: .78, scar_h: .5, ak45: .46, m4: .42, pkm: .52, mp5: .22 }[gun.id] ?? .42;
  const model = new THREE.Group();
  model.rotation.z = .12;
  group.add(model);
  box("pickup receiver", [.46, .11, .07], [0, 0, 0], body, model);
  box("pickup stock", [.24, .09, .06], [-.34, -.02, 0], gun.id === "m24" ? accent : body, model);
  box("pickup grip", [.05, .12, .05], [-.08, -.1, 0], body, model);
  box("pickup accent", [.3, .03, .075], [.02, .04, 0], accent, model, false);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, barrelLength, 8), body);
  barrel.rotation.z = Math.PI / 2;
  barrel.position.set(.23 + barrelLength / 2, .02, 0);
  barrel.castShadow = true;
  model.add(barrel);
  if (gun.id === "pkm") box("pickup ammo box", [.13, .13, .12], [.02, -.12, 0], accent, model);
  else box("pickup magazine", [.06, gun.magazineSize > 20 ? .16 : .09, .05], [.07, -.11, 0], body, model);
  if (gun.id === "m24" || gun.id === "scar_h") {
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .22, 10), body);
    scope.rotation.z = Math.PI / 2;
    scope.position.set(.02, .1, 0);
    model.add(scope);
  }
}

function createPickup(type, position, details = {}) {
  const pos = position || findSpawn();
  const group = new THREE.Group();
  group.position.set(pos.x, .35, pos.z);
  if (type === "weapon") {
    const gun = GUNS.find(item => item.id === details.gunId);
    if (!gun) throw new Error(`Unknown weapon pickup: ${details.gunId}`);
    createPickupGun(gun, group);
  } else if (type === "ammo") {
    const boxMat = new THREE.MeshStandardMaterial({ color: 0xb88e42, roughness: .55, metalness: .35 });
    const caseMesh = new THREE.Mesh(new THREE.BoxGeometry(.44, .3, .32), boxMat);
    caseMesh.castShadow = true;
    group.add(caseMesh);
    for (let i = -1; i <= 1; i++) {
      const round = new THREE.Mesh(new THREE.CylinderGeometry(.026, .026, .18, 8), materials.trim);
      round.position.set(i * .105, .19, 0);
      group.add(round);
    }
  } else if (type === "armor") {
    const plateMaterial = new THREE.MeshStandardMaterial({ color: 0x3f4a3a, roughness: .7, metalness: .2 });
    const plate = new THREE.Mesh(new RoundedBoxGeometry(.4, .5, .09, 2, .04), plateMaterial);
    plate.castShadow = true;
    plate.rotation.x = -.25;
    group.add(plate);
    const insert = new THREE.MeshStandardMaterial({ color: 0x8fa6b8, roughness: .35, metalness: .6 });
    box("armor insert", [.28, .34, .03], [0, .01, .045], insert, plate, false);
    box("armor strap", [.44, .05, .11], [0, .15, 0], materials.trim, plate, false);
  } else if (type === "grenade") {
    const grenadeMaterial = new THREE.MeshStandardMaterial({ color: 0x555b43, roughness: .8 });
    for (const offset of [-.12, .12]) {
      const body = new THREE.Mesh(new THREE.SphereGeometry(.12, 12, 10), grenadeMaterial);
      body.scale.y = 1.2;
      body.position.set(offset, 0, 0);
      body.castShadow = true;
      group.add(body);
      box("grenade fuse", [.06, .07, .06], [offset, .16, 0], materials.trim, group, false);
      box("grenade lever", [.025, .14, .04], [offset + .05, .07, 0], materials.trim, group, false);
    }
  } else {
    const bag = new THREE.Mesh(new THREE.BoxGeometry(.38, .46, .25), new THREE.MeshStandardMaterial({ color: 0xd7d6bf, roughness: .86 }));
    bag.castShadow = true;
    group.add(bag);
    const crossMaterial = new THREE.MeshStandardMaterial({ color: 0x9d4032, roughness: .68 });
    box("medical cross", [.09, .29, .025], [0, 0, -.14], crossMaterial, group, false);
    box("medical cross", [.23, .09, .025], [0, .015, -.155], crossMaterial, group, false);
  }
  group.userData.type = type;
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(.35, .012, 5, 24),
    new THREE.MeshBasicMaterial({ color: LOOT_COLORS[type], transparent: true, opacity: .68 })
  );
  halo.rotation.x = Math.PI / 2;
  group.add(halo);
  scene.add(group);
  pickups.push({ ...pos, ...details, type, active: true, group, halo });
}

function createWeaponPickup(gunId, position, ammo, reserve) {
  const gun = GUNS.find(item => item.id === gunId);
  createPickup("weapon", position, {
    gunId,
    ammo: ammo ?? gun.magazineSize,
    reserve: reserve ?? Math.round(gun.reserveSize * .5)
  });
}

function clearMatchEntities() {
  for (const bot of bots) scene.remove(bot.group);
  for (const pickup of pickups) scene.remove(pickup.group);
  for (const effect of effects) {
    scene.remove(effect.object);
    disposeObjectResources(effect.object);
  }
  for (const projectile of projectiles) {
    scene.remove(projectile.mesh);
    disposeObjectResources(projectile.mesh);
  }
  if (grenadePreview) {
    scene.remove(grenadePreview.line, grenadePreview.ring);
    grenadePreview.line.geometry.dispose();
    grenadePreview.line.material.dispose();
    grenadePreview.ring.geometry.dispose();
    grenadePreview.ring.material.dispose();
    grenadePreview = null;
  }
  if (parachute) {
    scene.remove(parachute);
    disposeObjectResources(parachute);
  }
  bots.length = 0;
  pickups.length = 0;
  effects.length = 0;
  projectiles.length = 0;
  parachute = null;
}

function addKillfeed(message) {
  const feed = $("#killfeed");
  const line = document.createElement("div");
  line.className = "killfeed-line";
  line.textContent = message;
  feed.prepend(line);
  while (feed.children.length > 4) feed.lastElementChild.remove();
  setTimeout(() => line.remove(), 6500);
}

function eliminateBot(bot, killer = "YOU") {
  if (!bot.alive) return;
  bot.alive = false;
  scene.remove(bot.group);
  addKillfeed(`${killer}  ✕  ${bot.name}`);
  if (killer === "YOU") {
    kills++;
    soundKill();
    showNotice("TARGET ELIMINATED");
  }
  // Every elimination leaves a small loot pile, so fights are worth seeking out.
  if (Math.random() < .8) createPickup("ammo", { x: bot.x, z: bot.z });
  if (Math.random() < .55) {
    const bonus = ["armor", "medkit", "grenade"][Math.floor(Math.random() * 3)];
    const angle = random(0, Math.PI * 2);
    const x = clamp(bot.x + Math.cos(angle) * .7, 1, WORLD - 1);
    const z = clamp(bot.z + Math.sin(angle) * .7, 1, WORLD - 1);
    if (!intersectsBuilding(x, z, .2)) createPickup(bonus, { x, z });
  }
  if (Math.random() < .4) {
    const angle = random(0, Math.PI * 2);
    const x = clamp(bot.x + Math.cos(angle) * .9, 1, WORLD - 1);
    const z = clamp(bot.z + Math.sin(angle) * .9, 1, WORLD - 1);
    if (!intersectsBuilding(x, z, .2)) createWeaponPickup(bot.gunSound, { x, z });
  }
  if (bots.every(item => !item.alive)) finish(player.health > 0);
}

function addTracer(start, end, color = 0xffe6a1) {
  if (settings.graphics === "low") return;
  const geometry = new THREE.BufferGeometry().setFromPoints([start, end]);
  const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity: .9 });
  const line = new THREE.Line(geometry, material);
  scene.add(line);
  effects.push({ object: line, life: .09, maxLife: .09, material });
}

function addHitSparks(position, targetType = "wall") {
  if (settings.graphics === "low") return;
  const color = targetType === "bot" ? 0xc9ff3b : 0xe7a66e;
  for (let i = 0; i < 5; i++) {
    const material = new THREE.MeshBasicMaterial({ color, transparent: true });
    const spark = new THREE.Mesh(new THREE.SphereGeometry(targetType === "bot" ? .035 : .025, 5, 5), material);
    const velocity = new THREE.Vector3(random(-1.5, 1.5), random(.2, 1.8), random(-1.5, 1.5));
    spark.position.copy(position);
    scene.add(spark);
    effects.push({ object: spark, life: .32, maxLife: .32, velocity, material });
  }
}

function addDamageNumber(position, damage, headshot) {
  const canvasTexture = document.createElement("canvas");
  canvasTexture.width = 320;
  canvasTexture.height = 64;
  const context = canvasTexture.getContext("2d");
  context.font = "bold 32px Consolas, monospace";
  context.textAlign = "center";
  context.lineWidth = 6;
  context.strokeStyle = "#10150f";
  context.fillStyle = headshot ? "#ffdf74" : "#f4f3e8";
  const label = `${Math.round(damage)}${headshot ? "  HEADSHOT" : ""}`;
  context.strokeText(label, 160, 44);
  context.fillText(label, 160, 44);
  const texture = new THREE.CanvasTexture(canvasTexture);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.position.copy(position).add(new THREE.Vector3(0, .35, 0));
  sprite.scale.set(headshot ? 3.1 : 1.3, .46, 1);
  scene.add(sprite);
  effects.push({ object: sprite, life: .8, maxLife: .8, velocity: new THREE.Vector3(0, 1, 0), material });
}

function isHeadshot(object) {
  return object.userData.hitRegion === "head";
}

function updateEffects(dt) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const effect = effects[i];
    effect.life -= dt;
    if (effect.velocity) {
      effect.object.position.addScaledVector(effect.velocity, dt);
      if (effect.maxLife < .5) effect.velocity.y -= 4 * dt;
    }
    if (effect.material?.transparent) effect.material.opacity = clamp(effect.life / effect.maxLife, 0, 1);
    if (effect.life <= 0) {
      scene.remove(effect.object);
      disposeObjectResources(effect.object);
      effects.splice(i, 1);
    }
  }
}

function throwGrenade() {
  if (!running || paused || !player || player.health <= 0) return;
  if (dropHeight > 0) {
    showNotice("LAND BEFORE THROWING");
    return;
  }
  if (player.grenades <= 0) {
    showNotice("NO GRENADES LEFT");
    return;
  }
  player.grenades--;
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(.16, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0x555b43, roughness: .8 })
  );
  const direction = new THREE.Vector3();
  camera.getWorldDirection(direction);
  mesh.position.copy(camera.position).addScaledVector(direction, .55);
  scene.add(mesh);
  projectiles.push({
    mesh,
    velocity: direction.multiplyScalar(12).add(new THREE.Vector3(0, 4.5, 0)),
    fuse: 1.7
  });
  soundThrow();
  updateHud();
}

function updateGrenadePreview() {
  if (!grenadeAiming || !running || paused) return;
  if (!grenadePreview) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(21 * 3), 3));
    const line = new THREE.Line(geometry, new THREE.LineDashedMaterial({
      color: 0xc9ff3b, dashSize: .45, gapSize: .25, transparent: true, opacity: .8
    }));
    line.name = "grenade trajectory";
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(6.5, .045, 4, 48),
      new THREE.MeshBasicMaterial({ color: 0xffb35c, transparent: true, opacity: .7 })
    );
    ring.name = "grenade blast radius";
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = .06;
    ring.userData.grenadePreview = true;
    scene.add(line, ring);
    grenadePreview = { line, ring };
  }
  const direction = camera.getWorldDirection(new THREE.Vector3());
  const start = camera.position.clone().addScaledVector(direction, .55);
  const velocity = direction.multiplyScalar(12).add(new THREE.Vector3(0, 4.5, 0));
  const duration = (velocity.y + Math.sqrt(velocity.y * velocity.y + 19.6 * start.y)) / 9.8;
  const positions = grenadePreview.line.geometry.attributes.position;
  for (let i = 0; i <= 20; i++) {
    const t = duration * i / 20;
    positions.setXYZ(
      i,
      start.x + velocity.x * t,
      Math.max(.06, start.y + velocity.y * t - 4.9 * t * t),
      start.z + velocity.z * t
    );
  }
  positions.needsUpdate = true;
  grenadePreview.line.geometry.computeBoundingSphere();
  const landingX = start.x + velocity.x * duration;
  const landingZ = start.z + velocity.z * duration;
  grenadePreview.ring.position.set(landingX, .06, landingZ);
  grenadePreview.line.computeLineDistances();
  grenadePreview.line.visible = settings.graphics !== "low";
}

function setGrenadeAiming(value, throwOnRelease = false) {
  if (value) {
    if (!running || paused || player.health <= 0 || player.grenades <= 0) return;
    if (dropHeight > 0) {
      showNotice("LAND BEFORE THROWING");
      return;
    }
    grenadeAiming = true;
    updateGrenadePreview();
    return;
  }
  if (!grenadeAiming) return;
  grenadeAiming = false;
  if (grenadePreview) {
    scene.remove(grenadePreview.line, grenadePreview.ring);
    grenadePreview.line.geometry.dispose();
    grenadePreview.line.material.dispose();
    grenadePreview.ring.geometry.dispose();
    grenadePreview.ring.material.dispose();
    grenadePreview = null;
  }
  if (throwOnRelease) throwGrenade();
}

function explodeGrenade(projectile) {
  const center = projectile.mesh.position.clone();
  scene.remove(projectile.mesh);
  disposeObjectResources(projectile.mesh);
  const blast = new THREE.Mesh(
    new THREE.SphereGeometry(3.2, 14, 10),
    new THREE.MeshBasicMaterial({ color: 0xffb35c, transparent: true, opacity: .6, wireframe: true })
  );
  blast.position.copy(center);
  scene.add(blast);
  effects.push({ object: blast, life: .28, maxLife: .28, material: blast.material });
  soundExplosion(center);
  for (const bot of bots) {
    if (!bot.alive) continue;
    const distance = Math.hypot(bot.x - center.x, bot.z - center.z);
    if (distance < 6.5 && !intersectsBuilding((bot.x + center.x) / 2, (bot.z + center.z) / 2, .05)) {
      bot.health -= 115 * (1 - distance / 8);
      bot.hitFlash = .2;
      if (bot.health <= 0) eliminateBot(bot);
    }
  }
  const playerDistance = Math.hypot(player.x - center.x, player.z - center.z);
  if (player.health > 0 && playerDistance < 5) hurt(50 * (1 - playerDistance / 6));
}

function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const projectile = projectiles[i];
    projectile.fuse -= dt;
    projectile.velocity.y -= 9.8 * dt;
    projectile.mesh.position.addScaledVector(projectile.velocity, dt);
    if (projectile.mesh.position.y < .18) {
      projectile.mesh.position.y = .18;
      if (projectile.velocity.y < -1.5) soundBounce(projectile.mesh.position, clamp(-projectile.velocity.y / 8, .2, 1));
      projectile.velocity.y = Math.abs(projectile.velocity.y) * .28;
      projectile.velocity.x *= .72;
      projectile.velocity.z *= .72;
    }
    if (projectile.fuse <= 0) {
      explodeGrenade(projectile);
      projectiles.splice(i, 1);
    }
  }
}

function updateHud() {
  const alive = bots.filter(bot => bot.alive).length + (player.health > 0 ? 1 : 0);
  $("#aliveCount").textContent = String(alive).padStart(2, "0");
  $("#killCount").textContent = String(kills).padStart(2, "0");
  $("#healthText").textContent = Math.ceil(player.health);
  $("#armorText").textContent = Math.ceil(player.armor);
  $("#healthFill").style.width = `${clamp(player.health, 0, 100)}%`;
  $("#armorFill").style.width = `${clamp(player.armor, 0, 100)}%`;
  $(".weapon-name").textContent = selectedGun.name;
  $(".weapon-type").innerHTML = `${selectedGun.type} <b>·</b> ${currentFireMode()}`;
  $(".ammo-label").textContent = selectedGun.ammoType;
  $("#ammoText").textContent = reloadTimer > 0 ? "··" : String(player.ammo).padStart(2, "0");
  $("#reserveText").textContent = String(player.reserve).padStart(3, "0");
  $("#zoneTimer").textContent = formatTime(zoneTimer);
  $("#zoneStatus").textContent = zoneMode === "wait" ? "SHRINKS IN" : "ZONE SHRINKING";
  $("#zoneCard").classList.toggle("danger", zoneMode === "shrink");
  $("#grenadeCount").textContent = String(player.grenades).padStart(2, "0");
  $("#medkitCount").textContent = String(player.medkits).padStart(2, "0");
  const locked = loadoutLocked();
  const loadoutButton = $("#headerLoadouts");
  loadoutButton.classList.toggle("locked", locked);
  loadoutButton.setAttribute("aria-disabled", String(locked));
  loadoutButton.title = locked ? "Loadout locks after landing. Find weapons on the island." : "";
}

function gunSvg(gun) {
  const barrel = gun.id === "m24" ? "M282 65h116v10H282z" : gun.id === "mp5" ? "M276 65h58v10h-58z" : "M282 65h90v10h-90z";
  const magazine = gun.id === "pkm"
    ? "M176 98h72v31h-72z"
    : gun.id === "m24"
      ? "M190 96h33v33h-33z"
      : gun.id === "ak45"
        ? "M194 96h39l9 54-22 8-24-48z"
        : "M190 96h37l-4 49h-30z";
  const stock = gun.id === "mp5" ? "M49 57h71v18H49z" : gun.id === "m24" ? "M28 52h124v28H28z" : "M35 55h111v22H35z";
  const optic = gun.id === "m24" || gun.id === "scar_h"
    ? '<path d="M202 40h45v20h-45zM211 34h27v6h-27z" />'
    : '<path d="M207 49h31v13h-31z" />';
  return `<svg viewBox="0 0 440 180" class="gun-svg gun-${gun.id}" style="--gun-accent:${gun.color}">
    <g class="gun-outline">
      <path d="${stock}" />
      <path d="M119 57h171v43H119z" />
      <path d="M136 48h133v12H136z" />
      <path d="M160 100h104v13H160z" />
      <path d="M155 95h15v45h-15z" />
      <path d="M174 100h12v31h-12z" />
      <path d="M280 62h20v17h-20z" />
      <path d="${barrel}" />
      <path d="${magazine}" />
      <path d="M173 94h23v5h-23z" />
      <path d="M129 101h31v35h-31z" />
      <path d="M148 133h25v7h-25z" />
      ${optic}
      <path d="M371 62h11v16h-11z" />
      <path d="M91 52h26v29H91z" />
      <path d="M125 48v-9h124v9" />
    </g>
    <g class="gun-detail">
      <path d="M55 62h57M139 67h134M203 55h30M297 68h74" />
      <path d="M181 74v15M190 74v15M199 74v15M208 74v15M217 74v15" />
      <path d="M135 111h19M135 119h19" />
      ${gun.id === "pkm" ? '<path d="M185 131 167 164M236 131l19 33M169 164h18M247 164h18" />' : ""}
      ${gun.id === "ak45" ? '<path d="m200 111 23 43M206 108l23 42" />' : ""}
      ${gun.id === "m24" ? '<path d="M49 53 89 49M58 78l49 7" />' : ""}
    </g>
  </svg>`;
}

function renderLoadout() {
  const list = $("#gunList");
  list.innerHTML = GUNS.map((gun, index) => `
    <button class="gun-option${gun.id === selectedGun.id ? " selected" : ""}" type="button"
      data-gun="${gun.id}" aria-pressed="${gun.id === selectedGun.id}">
      <span class="gun-option-index">0${index + 1}</span>
      <span class="gun-option-art">${gunSvg(gun)}</span>
      <span class="gun-option-copy"><strong>${gun.name}</strong><small>${gun.type}</small></span>
      <span class="gun-option-damage">${gun.damage}<small>DMG</small></span>
    </button>`).join("");
  list.querySelectorAll(".gun-option").forEach(button => {
    button.addEventListener("click", () => selectGun(button.dataset.gun));
  });
  updateLoadoutDetails();
}

function updateLoadoutDetails() {
  const index = GUNS.findIndex(gun => gun.id === selectedGun.id) + 1;
  $("#selectedGunIndex").textContent = `0${index} / 0${GUNS.length}`;
  $("#selectedGunName").textContent = selectedGun.name;
  $("#selectedGunType").textContent = `${selectedGun.type} · ${selectedGun.fireModes.join(" / ")}`;
  $("#selectedGunDamage").textContent = String(selectedGun.damage);
  $("#equipGunName").textContent = selectedGun.name;
  $("#gunArtwork").innerHTML = gunSvg(selectedGun);
  const stats = [
    { name: "POWER", value: Math.round(selectedGun.damage / 80 * 100) },
    { name: "FIRE RATE", value: Math.round((1 - selectedGun.fireRate / 1) * 100) },
    { name: "MAG SIZE", value: Math.round(selectedGun.magazineSize / 60 * 100) },
    { name: "ADS ZOOM", value: Math.round((FOV - selectedGun.adsFov) / (FOV - 39) * 100) },
    { name: "MOBILITY", value: Math.round((selectedGun.moveSpeed - .8) / .25 * 100) },
    { name: "CONTROL", value: Math.round((1 - selectedGun.recoil / .09) * 100) }
  ];
  $("#gunStats").innerHTML = stats.map(stat => `
    <div class="gun-stat"><span>${stat.name}</span><div><i style="width:${clamp(stat.value, 8, 100)}%"></i></div></div>`).join("");
  $("#gunList").querySelectorAll(".gun-option").forEach(button => {
    const active = button.dataset.gun === selectedGun.id;
    button.classList.toggle("selected", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function selectGun(gunId) {
  const gun = GUNS.find(item => item.id === gunId);
  if (!gun) throw new Error(`Unknown loadout weapon: ${gunId}`);
  selectedGun = gun;
  applyGunVisual();
  fireCooldown = 0;
  fireModeIndex = 0;
  triggerHeld = false;
  if (player) {
    player.ammo = selectedGun.magazineSize;
    player.reserve = selectedGun.reserveSize;
    reloadTimer = 0;
    updateHud();
  }
  updateLoadoutDetails();
}

function openLoadouts() {
  if (loadoutLocked()) {
    showNotice("LOADOUT LOCKED · FIND WEAPONS ON THE ISLAND");
    return;
  }
  loadoutWasRunning = running && !paused;
  if (running) {
    paused = true;
    setGrenadeAiming(false);
    aimInputs.clear();
    updateAim(false);
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }
  updateLoadoutDetails();
  $("#loadoutScreen").classList.remove("hidden");
}

function closeLoadouts() {
  $("#loadoutScreen").classList.add("hidden");
  if (loadoutWasRunning) {
    paused = false;
    clock.getDelta();
    if (!touchMode && !spectating) requestCapture();
  }
  loadoutWasRunning = false;
}

function formatTime(seconds) {
  const value = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function showNotice(message) {
  $("#notice").textContent = message;
  $("#notice").classList.add("visible");
  noticeTimer = 2;
}

function createParachute() {
  const canopy = new THREE.Group();
  const fabric = new THREE.MeshStandardMaterial({ color: 0xc9ff3b, side: THREE.DoubleSide, roughness: .8 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3.2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), fabric);
  dome.scale.y = .6;
  dome.position.y = 4;
  canopy.add(dome);
  const ropeMaterial = new THREE.LineBasicMaterial({ color: 0xe7e6d7 });
  for (const x of [-2.4, 2.4]) {
    for (const z of [-1.4, 1.4]) {
      const rope = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x, 3.8, z),
          new THREE.Vector3(0, .1, 0)
        ]),
        ropeMaterial
      );
      canopy.add(rope);
    }
  }
  scene.add(canopy);
  return canopy;
}

function resetMatch() {
  clearMatchEntities();
  statsRecorded = false;
  playerPlacement = BOT_COUNT + 1;
  lastDamageSource = "THE ISLAND";
  weapon.visible = true;
  aiming = false;
  aimInputs.clear();
  grenadeAiming = false;
  $(".center-reticle").classList.remove("aiming");
  $("#aimButton").classList.remove("selected");
  player = {
    ...findSpawn(),
    altitude: 34,
    health: 100,
    armor: 50,
    ammo: selectedGun.magazineSize,
    reserve: selectedGun.reserveSize,
    medkits: 1,
    grenades: 2,
    pitch: 0
  };
  dropHeight = 34;
  spectating = false;
  spectateIndex = 0;
  $("#spectateHud").classList.add("hidden");
  $("#dropNotice").classList.remove("hidden");
  $("#killfeed").replaceChildren();
  touchMovement.forward = 0;
  touchMovement.sideways = 0;
  touchFiring = false;
  touchFireTimer = 0;
  camera.position.set(player.x, player.altitude + 1.68, player.z);
  camera.rotation.set(0, Math.atan2(player.x - WORLD / 2, player.z - WORLD / 2), 0);
  camera.fov = FOV;
  camera.updateProjectionMatrix();
  parachute = createParachute();
  for (let i = 0; i < BOT_COUNT; i++) {
    const palette = [
      [0x4c5948, 0x47483c, 0x343a30],
      [0x666148, 0x4b4938, 0x4a493d],
      [0x424e4d, 0x3a413c, 0x303938],
      [0x66604b, 0x4f493a, 0x3b4038]
    ][i % 4];
    const bot = {
      ...findSpawn(30, player),
      name: ["Rook", "Viper", "Mako", "Sable", "Ghost", "Ranger", "Cinder", "Wolf", "Hawk"][i],
      alive: true,
      health: 100,
      zoneDamageTimer: random(0, .8),
      attack: random(.7, 2),
      wander: random(0, 3),
      strafe: Math.random() < .5 ? -1 : 1,
      direction: random(0, Math.PI * 2),
      speed: random(.52, .9),
      phase: random(0, Math.PI * 2),
      shotFlash: 0,
      stepTimer: random(0, .5),
      gunSound: ["ak45", "m4", "scar_h", "mp5"][i % 4],
      uniform: palette[0],
      vest: palette[1],
      pants: palette[2],
      helmet: palette[1],
      hitFlash: 0
    };
    const paletteIndex = Math.floor(Math.random() * materials.leaves.length);
    bot.uniform = [0x4e5944, 0x51534a, 0x555b4e][paletteIndex];
    bot.group = createHumanoid(bot);
    bot.group.position.set(bot.x, 0, bot.z);
    scene.add(bot.group);
    bots.push(bot);
  }
  // Cycle through the arsenal so every gun appears at least once, starting from a random gun.
  const weaponOffset = Math.floor(Math.random() * GUNS.length);
  for (const [type, count] of Object.entries(LOOT_SPAWNS)) {
    for (let i = 0; i < count; i++) {
      if (type === "weapon") createWeaponPickup(GUNS[(i + weaponOffset) % GUNS.length].id);
      else createPickup(type);
    }
  }
  setNearbyWeapon(null);
  kills = 0;
  zoneRadius = 44.8;
  zoneMode = "wait";
  zoneTimer = 105;
  $("#grenadeCount").textContent = "02";
  reloadTimer = 0;
  fireCooldown = 0;
  recoil = 0;
  time = 0;
  updateHud();
  showNotice("DROP IN · LAND, LOOT, SURVIVE");
}

function makeScene() {
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xaeb9ac, .0028);
  camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, .08, 260);
  camera.rotation.order = "YXZ";

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const hemisphere = new THREE.HemisphereLight(0xd9e8f1, 0x596047, 1.55);
  scene.add(hemisphere);
  const sunDirection = new THREE.Vector3(-.55, .72, -.42).normalize();
  sun = new THREE.DirectionalLight(0xffe6c2, 2.15);
  sun.position.copy(sunDirection).multiplyScalar(110).add(new THREE.Vector3(WORLD / 2, 0, WORLD / 2));
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -66;
  sun.shadow.camera.right = 66;
  sun.shadow.camera.top = 66;
  sun.shadow.camera.bottom = -66;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 160;
  sun.shadow.normalBias = .035;
  sun.shadow.bias = -.00012;
  sun.target.position.set(WORLD / 2, 0, WORLD / 2);
  scene.add(sun, sun.target);
  sky = new Sky();
  sky.scale.setScalar(450000);
  sky.material.uniforms.turbidity.value = 5;
  sky.material.uniforms.rayleigh.value = 1.6;
  sky.material.uniforms.mieCoefficient.value = .004;
  sky.material.uniforms.mieDirectionalG.value = .79;
  sky.material.uniforms.sunPosition.value.copy(sunDirection);
  scene.add(sky);
  makeMaterials();
  createWorld();
  createWeapon();
  scene.add(camera);
}

function makeMinimap() {
  const size = minimap.width;
  map.clearRect(0, 0, size, size);
  map.fillStyle = "#283b31";
  map.fillRect(0, 0, size, size);
  const unit = size / WORLD;
  map.fillStyle = "#786c50";
  for (const bound of buildingBounds) map.fillRect(bound.minX * unit, bound.minZ * unit, (bound.maxX - bound.minX) * unit, (bound.maxZ - bound.minZ) * unit);
  map.strokeStyle = zoneMode === "shrink" ? "#ff7965" : "#c9ff3b";
  map.lineWidth = 2;
  map.beginPath();
  map.arc(size / 2, size / 2, zoneRadius / WORLD * size, 0, Math.PI * 2);
  map.stroke();
  for (const tree of scenery) {
    map.fillStyle = "#658058";
    map.fillRect(tree.x / WORLD * size - 1, tree.z / WORLD * size - 1, 2, 2);
  }
  for (const pickup of pickups) {
    if (!pickup.active) continue;
    map.fillStyle = `#${LOOT_COLORS[pickup.type].toString(16).padStart(6, "0")}`;
    map.fillRect(pickup.x / WORLD * size - 1.5, pickup.z / WORLD * size - 1.5, 3, 3);
  }
  for (const bot of bots) {
    if (!bot.alive) continue;
    map.fillStyle = "#ff785f";
    map.beginPath();
    map.arc(bot.x / WORLD * size, bot.z / WORLD * size, 2.5, 0, Math.PI * 2);
    map.fill();
  }
  map.save();
  map.translate(player.x / WORLD * size, player.z / WORLD * size);
  map.rotate(-camera.rotation.y);
  map.fillStyle = "#c9ff3b";
  map.beginPath();
  map.moveTo(5, 0);
  map.lineTo(-3, -3);
  map.lineTo(-3, 3);
  map.closePath();
  map.fill();
  map.restore();
}

function intersectsBuilding(x, z, radius) {
  return buildingBounds.some(bound =>
    x + radius > bound.minX && x - radius < bound.maxX &&
    z + radius > bound.minZ && z - radius < bound.maxZ
  );
}

function intersectsTree(x, z, radius) {
  return scenery.some(tree => Math.hypot(x - tree.x, z - tree.z) < tree.trunkRadius + radius);
}

function movePlayer(dt) {
  if (player.health <= 0) return;
  let forward = Number(isActionDown("forward", "ArrowUp")) - Number(isActionDown("backward", "ArrowDown")) + touchMovement.forward;
  let sideways = Number(isActionDown("right", "ArrowRight")) - Number(isActionDown("left", "ArrowLeft")) + touchMovement.sideways;
  forward = clamp(forward, -1, 1);
  sideways = clamp(sideways, -1, 1);
  const moving = forward !== 0 || sideways !== 0;
  if (!moving) {
    swayX *= Math.max(0, 1 - dt * 5);
    swayY *= Math.max(0, 1 - dt * 5);
    return;
  }
  const length = Math.hypot(forward, sideways);
  forward /= length;
  sideways /= length;
  const sprint = !dropHeight && isActionDown("sprint", "ShiftRight");
  const speed = dropHeight ? 2.8 : (sprint ? 7.2 : 4.8) * selectedGun.moveSpeed;
  camera.getWorldDirection(movementForward);
  movementForward.y = 0;
  movementForward.normalize();
  movementRight.crossVectors(movementForward, camera.up).normalize();
  const dx = (movementForward.x * forward + movementRight.x * sideways) * speed * dt;
  const dz = (movementForward.z * forward + movementRight.z * sideways) * speed * dt;
  const nextX = clamp(player.x + dx, 1, WORLD - 1);
  const nextZ = clamp(player.z + dz, 1, WORLD - 1);
  if (!intersectsBuilding(nextX, player.z, .29) && !intersectsTree(nextX, player.z, .29)) player.x = nextX;
  if (!intersectsBuilding(player.x, nextZ, .29) && !intersectsTree(player.x, nextZ, .29)) player.z = nextZ;
  walkPhase += dt * (sprint ? 13 : 9);
  playerStepTimer -= dt;
  if (!dropHeight && playerStepTimer <= 0) {
    soundFootstep(null, sprint);
    playerStepTimer = (sprint ? .3 : .44) / selectedGun.moveSpeed;
  }
  swayX += sideways * dt * (sprint ? 1.4 : 1);
  swayY += dt * (sprint ? 1.5 : 1);
}

function fire() {
  if (!running || paused || player.health <= 0 || reloadTimer > 0 || fireCooldown > 0) return;
  if (player.ammo <= 0) {
    triggerHeld = false;
    fireCooldown = .25;
    soundDryFire();
    showNotice("PRESS R TO RELOAD");
    return;
  }
  fireCooldown = selectedGun.fireRate;
  player.ammo--;
  recoil = Math.min(.22, recoil + selectedGun.recoil * (aiming ? .75 : 1));
  // Horizontal kick drifts mostly one way, so long bursts pull sideways and need correcting.
  camera.rotation.y += selectedGun.horizontalRecoil * (aiming ? .6 : 1) * (Math.random() < .7 ? 1 : -1);
  muzzleLight.intensity = 13;
  soundGunshot(selectedGun.id);
  const flash = weapon.getObjectByName("muzzleFlash");
  flash.material.opacity = 1;
  flash.scale.setScalar(random(.75, 1.4));
  setTimeout(() => { if (flash) flash.material.opacity = 0; }, 65);
  setTimeout(() => { muzzleLight.intensity = 0; }, 85);
  const centerReticle = $(".center-reticle");
  centerReticle.classList.add("firing");
  setTimeout(() => centerReticle.classList.remove("firing"), 75);

  const moving = touchMovement.forward !== 0 || touchMovement.sideways !== 0 ||
    isActionDown("forward") || isActionDown("backward") || isActionDown("left") || isActionDown("right") ||
    isActionDown("sprint", "ShiftRight");
  const spread = selectedGun.spread * (aiming ? .42 : 1) * (moving ? 2.2 : 1) + recoil * .06;
  aimPoint.set(random(-spread, spread), random(-spread, spread));
  raycaster.far = selectedGun.maxRange;
  raycaster.setFromCamera(aimPoint, camera);
  const targets = [...blockers, ...bots.filter(bot => bot.alive).map(bot => bot.group)];
  const intersections = raycaster.intersectObjects(targets, true);
  const hit = intersections.find(item => item.object.userData.bot || blockers.includes(item.object));
  const muzzle = weapon.localToWorld(new THREE.Vector3(.075, .045, -.9));
  const shotDirection = raycaster.ray.direction.clone();
  addTracer(muzzle, hit?.point || raycaster.ray.origin.clone().addScaledVector(shotDirection, selectedGun.maxRange));
  if (hit?.object.userData.bot) {
    const target = hit.object.userData.bot;
    const headshot = isHeadshot(hit.object);
    const falloff = hit.distance <= selectedGun.falloffStart
      ? 1
      : 1 - (1 - selectedGun.minDamage) * clamp(
        (hit.distance - selectedGun.falloffStart) / (selectedGun.maxRange - selectedGun.falloffStart),
        0,
        1
      );
    const damage = selectedGun.damage * falloff * (headshot ? 1.8 : 1);
    target.health -= damage;
    target.hitFlash = .15;
    addHitSparks(hit.point, "bot");
    addDamageNumber(hit.point, damage, headshot);
    soundHit(headshot);
    const marker = $("#hitMarker");
    marker.classList.remove("visible");
    marker.classList.toggle("headshot", headshot);
    marker.textContent = headshot ? "HEADSHOT" : "✕";
    void marker.offsetWidth;
    marker.classList.add("visible");
    if (target.health <= 0) {
      eliminateBot(target);
    }
  } else if (hit) {
    addHitSparks(hit.point, "wall");
  }
  aimPoint.set(0, 0);
  updateHud();
}

function reload() {
  if (!running || paused || player.health <= 0 || reloadTimer > 0 || player.ammo >= selectedGun.magazineSize || player.reserve <= 0) return;
  reloadTimer = selectedGun.reloadTime;
  triggerHeld = false;
  soundReload(selectedGun.reloadTime);
  showNotice("RELOADING");
  updateHud();
}

function switchFireMode() {
  if (!running || paused || !player || player.health <= 0) return;
  if (selectedGun.fireModes.length < 2) {
    showNotice(`${selectedGun.name} IS ${selectedGun.fireModes[0]} ONLY`);
    return;
  }
  fireModeIndex = (fireModeIndex + 1) % selectedGun.fireModes.length;
  triggerHeld = false;
  soundUi();
  showNotice(`FIRE MODE · ${currentFireMode()}`);
  updateHud();
}

function useMedkit() {
  if (!running || paused || player.health <= 0) return;
  if (player.medkits < 1) {
    showNotice("NO MEDKITS");
    return;
  }
  if (player.health >= 100) {
    showNotice("HEALTH ALREADY FULL");
    return;
  }
  player.medkits--;
  player.health = Math.min(100, player.health + 45);
  soundPickup("medkit");
  showNotice("MEDKIT USED  +45");
  updateHud();
}

function hurt(amount, source = "THE ISLAND") {
  if (player.health <= 0 || spectating) return;
  lastDamageSource = source;
  const absorbed = Math.min(player.armor, amount * .65);
  player.armor -= absorbed;
  player.health -= amount - absorbed;
  if (damageTimer <= 0) soundHurt();
  damageTimer = .25;
  $("#damageVignette").classList.add("active");
  updateHud();
  if (player.health <= 0) {
    addKillfeed(`${lastDamageSource}  ✕  YOU`);
    finish(false);
  }
}

function finish(won) {
  if (!running && statsRecorded) return;
  setNearbyWeapon(null);
  if (!statsRecorded) playerPlacement = won ? 1 : bots.filter(bot => bot.alive).length + 1;
  if (!statsRecorded) {
    saveStats(playerPlacement, won);
    statsRecorded = true;
  }
  setGrenadeAiming(false);
  aimInputs.clear();
  updateAim(false);
  if (!won && bots.some(bot => bot.alive)) {
    running = true;
    paused = false;
    spectating = true;
    aiming = false;
    $(".center-reticle").classList.remove("aiming");
    weapon.visible = false;
    touchFiring = false;
    $("#touchControls").classList.remove("active");
    $("#spectateHud").classList.remove("hidden");
    pointerLockActive = false;
    document.exitPointerLock?.();
    showNotice("ELIMINATED · WATCH THE MATCH");
    selectSpectator();
    return;
  }
  running = false;
  spectating = false;
  touchFiring = false;
  $("#touchControls").classList.remove("active");
  $("#spectateHud").classList.add("hidden");
  pointerLockActive = false;
  document.exitPointerLock?.();
  camera.fov = FOV;
  camera.updateProjectionMatrix();
  $("#resultTitle").textContent = won ? "VICTORY" : "ELIMINATED";
  $("#resultTitle").style.color = won ? "var(--acid)" : "#ff7864";
  $("#resultMessage").textContent = won ? "You are the last one standing." : `Match over · final placement #${playerPlacement}.`;
  $("#finalKills").textContent = String(kills).padStart(2, "0");
  $("#finalPlace").textContent = `#${playerPlacement}`;
  $("#endScreen").classList.remove("hidden");
}

function selectSpectator(step = 0) {
  const survivors = bots.filter(bot => bot.alive);
  if (!survivors.length) {
    finish(false);
    return;
  }
  spectateIndex = (spectateIndex + step + survivors.length) % survivors.length;
  $("#spectateName").textContent = survivors[spectateIndex].name.toUpperCase();
  followSpectatedBot();
}

function followSpectatedBot() {
  if (!spectating) return;
  const survivors = bots.filter(bot => bot.alive);
  if (!survivors.length) return;
  spectateIndex %= survivors.length;
  const target = survivors[spectateIndex];
  $("#spectateName").textContent = target.name.toUpperCase();
  $("#spectateHealth").textContent = String(Math.max(0, Math.ceil(target.health)));
  $("#spectateAlive").textContent = String(survivors.length).padStart(2, "0");
  camera.position.set(target.x, 1.68, target.z);
  camera.rotation.set(0, target.group.rotation.y, 0);
}

function updateZone(dt) {
  zoneTimer -= dt;
  if (zoneTimer <= 0) {
    if (zoneMode === "wait") {
      zoneMode = "shrink";
      zoneTimer = 48;
      showNotice("THE SAFE ZONE IS CLOSING");
    } else {
      zoneRadius = Math.max(12.8, zoneRadius - 5.4);
      if (zoneRadius <= 12.8) {
        zoneMode = "wait";
        zoneTimer = 24;
      } else zoneTimer = 48;
    }
  }
  zoneRing.scale.setScalar(zoneRadius);
  if (Math.hypot(player.x - WORLD / 2, player.z - WORLD / 2) > zoneRadius) {
    hurt(9 * dt);
    if (Math.random() < dt * 1.8) showNotice("OUTSIDE SAFE ZONE");
  }
}

function botCanSeePlayer(bot, direction, distance) {
  raycaster.set(new THREE.Vector3(bot.x, 1.25, bot.z), direction);
  raycaster.far = distance;
  const hit = raycaster.intersectObjects(blockers, false)[0];
  raycaster.far = Infinity;
  return !hit || hit.distance >= distance - .35;
}

function findCoverPoint(bot, threatX, threatZ) {
  let best = null;
  for (const bound of buildingBounds) {
    const centerX = (bound.minX + bound.maxX) / 2;
    const centerZ = (bound.minZ + bound.maxZ) / 2;
    const away = new THREE.Vector2(centerX - threatX, centerZ - threatZ).normalize();
    const point = {
      x: clamp(centerX + away.x * ((bound.maxX - bound.minX) / 2 + .75), 1, WORLD - 1),
      z: clamp(centerZ + away.y * ((bound.maxZ - bound.minZ) / 2 + .75), 1, WORLD - 1)
    };
    const distance = Math.hypot(point.x - bot.x, point.z - bot.z);
    if (!best || distance < best.distance) best = { ...point, distance };
  }
  return best;
}

function updateBots(dt) {
  for (const bot of bots) {
    if (!bot.alive) continue;
    bot.attack -= dt;
    bot.wander -= dt;
    bot.hitFlash = Math.max(0, bot.hitFlash - dt);
    bot.zoneDamageTimer -= dt;
    if (Math.hypot(bot.x - WORLD / 2, bot.z - WORLD / 2) > zoneRadius && bot.zoneDamageTimer <= 0) {
      bot.health -= 9;
      bot.zoneDamageTimer = 1;
      if (bot.health <= 0) {
        eliminateBot(bot, "THE ISLAND");
        continue;
      }
    }
    const rivalMode = spectating || player.health <= 0;
    const rival = rivalMode
      ? bots.filter(other => other.alive && other !== bot).sort((a, b) =>
        Math.hypot(a.x - bot.x, a.z - bot.z) - Math.hypot(b.x - bot.x, b.z - bot.z))[0]
      : null;
    if (rivalMode && !rival) continue;
    const targetX = rival?.x ?? player.x;
    const targetZ = rival?.z ?? player.z;
    const dx = targetX - bot.x;
    const dz = targetZ - bot.z;
    const distance = Math.hypot(dx, dz);
    const direction = new THREE.Vector3(dx / Math.max(distance, .001), 0, dz / Math.max(distance, .001));
    const visible = distance < (rivalMode ? 42 : 34) && botCanSeePlayer(bot, direction, distance);
    let moving = false;
    if (visible) {
      bot.group.rotation.y = Math.atan2(direction.x, direction.z);
      if (bot.health < 42) {
        const cover = findCoverPoint(bot, targetX, targetZ);
        if (cover && cover.distance > .9) {
          const awayX = (cover.x - bot.x) / cover.distance;
          const awayZ = (cover.z - bot.z) / cover.distance;
          const nx = bot.x + awayX * bot.speed * dt;
          const nz = bot.z + awayZ * bot.speed * dt;
          if (!intersectsBuilding(nx, bot.z, .31) && !intersectsTree(nx, bot.z, .31)) bot.x = nx;
          if (!intersectsBuilding(bot.x, nz, .31) && !intersectsTree(bot.x, nz, .31)) bot.z = nz;
          moving = true;
        }
      } else if (distance > 11) {
        const pace = distance > 25 ? bot.speed : bot.speed * .6;
        const nx = bot.x + direction.x * pace * dt;
        const nz = bot.z + direction.z * pace * dt;
        if (!intersectsBuilding(nx, bot.z, .31) && !intersectsTree(nx, bot.z, .31)) bot.x = nx;
        if (!intersectsBuilding(bot.x, nz, .31) && !intersectsTree(bot.x, nz, .31)) bot.z = nz;
        moving = true;
      } else {
        const nx = bot.x + direction.z * bot.strafe * .43 * dt;
        const nz = bot.z - direction.x * bot.strafe * .43 * dt;
        if (!intersectsBuilding(nx, nz, .31) && !intersectsTree(nx, nz, .31)) {
          bot.x = nx;
          bot.z = nz;
          moving = true;
        }
        if (bot.wander <= 0) {
          bot.strafe *= -1;
          bot.wander = random(.8, 2.1);
        }
      }
      if (distance < 25 && bot.attack <= 0) {
        const canShoot = rivalMode ? rival?.alive : dropHeight <= 0;
        if (canShoot) {
          bot.shotFlash = .085;
          soundGunshot(bot.gunSound, bot);
        }
        if (canShoot && Math.random() > .3) {
          if (rivalMode) {
            rival.health -= random(8, 15);
            rival.hitFlash = .16;
            if (rival.health <= 0) eliminateBot(rival, bot.name);
          } else {
            hurt(random(4, 8), bot.name);
          }
        }
        bot.attack = random(1.2, 2.2);
      }
    } else {
      if (bot.wander <= 0) {
        if (Math.hypot(bot.x - WORLD / 2, bot.z - WORLD / 2) > zoneRadius - 2) {
          bot.direction = Math.atan2(WORLD / 2 - bot.x, WORLD / 2 - bot.z);
        } else {
          const needsHealth = bot.health < 80;
          const loot = pickups.filter(item => item.active && item.type !== "weapon" && (!needsHealth || item.type === "medkit"))
            .sort((a, b) => Math.hypot(a.x - bot.x, a.z - bot.z) - Math.hypot(b.x - bot.x, b.z - bot.z))[0];
          if (loot && Math.hypot(loot.x - bot.x, loot.z - bot.z) < 22) {
            bot.direction = Math.atan2(loot.x - bot.x, loot.z - bot.z);
            if (Math.hypot(loot.x - bot.x, loot.z - bot.z) < 1.4) {
              if (loot.type === "medkit") bot.health = Math.min(100, bot.health + 35);
              loot.active = false;
              scene.remove(loot.group);
            }
          } else bot.direction += random(-1.6, 1.6);
        }
        bot.wander = random(1.6, 3.4);
      }
      const nx = bot.x + Math.sin(bot.direction) * bot.speed * .35 * dt;
      const nz = bot.z + Math.cos(bot.direction) * bot.speed * .35 * dt;
      if (intersectsBuilding(nx, nz, .31) || intersectsTree(nx, nz, .31)) {
        bot.direction += Math.PI * random(.5, 1.5);
        bot.wander = .1;
      } else {
        bot.x = nx;
        bot.z = nz;
        bot.group.rotation.y = bot.direction;
        moving = true;
      }
    }
    bot.phase += dt * (moving ? 9 : 2);
    if (moving) {
      bot.stepTimer -= dt;
      if (bot.stepTimer <= 0) {
        soundFootstep(bot, false);
        bot.stepTimer = .48;
      }
    }
    bot.shotFlash = Math.max(0, bot.shotFlash - dt);
    const hitGlow = bot.hitFlash > 0 ? 0x633a20 : 0x000000;
    for (const material of bot.flashMaterials) material.emissive.setHex(hitGlow);
    bot.group.position.set(bot.x, 0, bot.z);
    for (const part of bot.parts) {
      if (part.name === "leftLeg") part.rotation.x = Math.sin(bot.phase) * (moving ? .39 : .012);
      if (part.name === "rightLeg") part.rotation.x = Math.sin(bot.phase + Math.PI) * (moving ? .39 : .012);
      if (part.name === "leftCalf") part.rotation.x = Math.max(0, Math.sin(bot.phase + .5)) * (moving ? .48 : 0);
      if (part.name === "rightCalf") part.rotation.x = Math.max(0, Math.sin(bot.phase + Math.PI + .5)) * (moving ? .48 : 0);
      if (part.name === "leftArm" || part.name === "rightArm") {
        const basePose = part.userData.walkPose;
        part.rotation.x = basePose.x + Math.sin(bot.phase + (part.name === "leftArm" ? Math.PI : 0)) * (moving ? .07 : .01);
        part.rotation.z = basePose.z;
      }
      if (part.name === "rifle") part.position.z = .34 + bot.shotFlash * .42;
    }
    const botFlash = bot.group.getObjectByName("bot muzzle flash");
    if (botFlash) botFlash.material.opacity = bot.shotFlash > 0 ? .92 : 0;
  }
  if (spectating) {
    if (bots.filter(bot => bot.alive).length <= 1) {
      finish(false);
      return;
    }
    followSpectatedBot();
  }
}

// Applies a pickup to the player. Returns false (leaving it on the ground) when already full.
function collectPickup(type) {
  if (type === "ammo") {
    if (player.reserve >= LOOT_LIMITS.reserve) return false;
    const amount = Math.max(selectedGun.magazineSize, 30);
    player.reserve = Math.min(LOOT_LIMITS.reserve, player.reserve + amount);
    showNotice(`AMMO PICKED UP  +${amount}`);
  } else if (type === "medkit") {
    if (player.medkits >= LOOT_LIMITS.medkits) return false;
    player.medkits++;
    showNotice("MEDKIT PICKED UP  ·  PRESS E");
  } else if (type === "armor") {
    if (player.armor >= LOOT_LIMITS.armor) return false;
    player.armor = Math.min(LOOT_LIMITS.armor, player.armor + 35);
    showNotice("ARMOR PLATE  +35");
  } else if (type === "grenade") {
    if (player.grenades >= LOOT_LIMITS.grenades) return false;
    player.grenades++;
    showNotice("GRENADE PICKED UP  ·  HOLD G");
  }
  return true;
}

function removePickup(pickup) {
  pickup.active = false;
  scene.remove(pickup.group);
}

function setNearbyWeapon(pickup) {
  if (nearbyWeapon === pickup) return;
  nearbyWeapon = pickup;
  const prompt = $("#interactPrompt");
  const swapButton = $("#swapButton");
  if (!pickup) {
    prompt.classList.add("hidden");
    swapButton.classList.add("hidden");
    return;
  }
  const gun = GUNS.find(item => item.id === pickup.gunId);
  const key = touchMode ? "TAP SWAP" : keyLabel(settings.bindings.interact);
  prompt.innerHTML = `<b>${key}</b> SWAP TO ${gun.name} <span>${gun.type} · ${pickup.ammo}/${pickup.reserve}</span>`;
  prompt.classList.remove("hidden");
  swapButton.classList.remove("hidden");
}

function swapWeapon() {
  if (!running || paused || !player || player.health <= 0 || !nearbyWeapon?.active) return;
  const pickup = nearbyWeapon;
  const gun = GUNS.find(item => item.id === pickup.gunId);
  // Leave the current gun, with whatever ammo it has left, where the new one was.
  const dropped = { gunId: selectedGun.id, ammo: player.ammo, reserve: player.reserve };
  removePickup(pickup);
  setNearbyWeapon(null);
  createWeaponPickup(dropped.gunId, { x: pickup.x, z: pickup.z }, dropped.ammo, dropped.reserve);
  selectedGun = gun;
  applyGunVisual();
  fireModeIndex = 0;
  triggerHeld = false;
  reloadTimer = 0;
  fireCooldown = .35;
  player.ammo = pickup.ammo;
  player.reserve = pickup.reserve;
  soundPickup("weapon");
  showNotice(`${gun.name} EQUIPPED`);
  updateHud();
  updateLoadoutDetails();
}

function updatePickups(dt) {
  if (!running || player.health <= 0) {
    setNearbyWeapon(null);
    return;
  }
  let closestWeapon = null;
  let closestDistance = WEAPON_PICKUP_RANGE;
  for (const pickup of pickups) {
    if (!pickup.active) continue;
    pickup.group.rotation.y += dt * .45;
    pickup.halo.material.opacity = .48 + Math.sin(time * 2 + pickup.x) * .15;
    const distance = Math.hypot(player.x - pickup.x, player.z - pickup.z);
    if (pickup.type === "weapon") {
      if (distance > WEAPON_PICKUP_RANGE || dropHeight > 0) continue;
      if (pickup.gunId === selectedGun.id) {
        // Walking over a copy of your own gun takes its ammo instead of offering a swap.
        const total = pickup.ammo + pickup.reserve;
        if (player.reserve >= LOOT_LIMITS.reserve || total <= 0) continue;
        const taken = Math.min(total, LOOT_LIMITS.reserve - player.reserve);
        player.reserve += taken;
        showNotice(`AMMO FROM ${selectedGun.name}  +${taken}`);
        soundPickup("ammo");
        removePickup(pickup);
        updateHud();
      } else if (distance < closestDistance) {
        closestWeapon = pickup;
        closestDistance = distance;
      }
      continue;
    }
    if (distance > 1.25) continue;
    if (!collectPickup(pickup.type)) continue;
    soundPickup(pickup.type);
    removePickup(pickup);
    updateHud();
  }
  setNearbyWeapon(closestWeapon);
}

function updateWeapon(dt, moving) {
  if (spectating) {
    followSpectatedBot();
    return;
  }
  recoil = Math.max(0, recoil - dt * selectedGun.recoveryRate * (aiming ? .18 : .3));
  const sprint = isActionDown("sprint", "ShiftRight");
  const bob = moving ? Math.sin(walkPhase) * (sprint ? .035 : .022) : 0;
  const sideBob = moving ? Math.cos(walkPhase * .5) * .012 : 0;
  const ads = aiming ? 1 : 0;
  weapon.position.x = .37 + sideBob + swayX * .008 - ads * .29;
  weapon.position.y = -.34 + bob - (sprint && moving ? .07 : 0) + ads * .18;
  weapon.position.z = -.57 + recoil * .72 + ads * .08;
  weapon.rotation.x = -.025 + recoil * 1.15 + bob * .42;
  weapon.rotation.y = sideBob * 1.4;
  const reloadProgress = reloadTimer > 0 ? 1 - reloadTimer / selectedGun.reloadTime : 0;
  const reloadDip = reloadTimer > 0 ? Math.sin(clamp(reloadProgress, 0, 1) * Math.PI) : 0;
  const magazine = weapon.userData.magazine;
  magazine.position.y = -.17 - reloadDip * .24;
  magazine.rotation.x = -.12 - reloadDip * .24;
  weapon.rotation.z = reloadDip * .045;
  camera.position.set(player.x, 1.68 + player.altitude + bob * .28, player.z);
  camera.rotation.x = clamp(player.pitch + recoil * .8, -1.35, 1.35);
  camera.fov += ((aiming ? selectedGun.adsFov : FOV) - camera.fov) * Math.min(1, dt * 12);
  camera.updateProjectionMatrix();
  swayX *= Math.max(0, 1 - dt * 4);
  swayY *= Math.max(0, 1 - dt * 4);
}

function updateDrop(dt) {
  if (dropHeight <= 0) return;
  dropHeight = Math.max(0, dropHeight - dt * 5.7);
  player.altitude = dropHeight;
  if (parachute) {
    parachute.position.set(player.x, dropHeight, player.z);
    parachute.rotation.y += dt * .12;
  }
  if (dropHeight <= 0) {
    player.altitude = 0;
    if (parachute) {
      scene.remove(parachute);
      disposeObjectResources(parachute);
    }
    parachute = null;
    $("#dropNotice").classList.add("hidden");
    showNotice("LANDED · LOADOUT LOCKED · LOOT AND SURVIVE");
    updateHud();
  }
}

function animate(dt) {
  time += dt;
  updateDrop(dt);
  if (grenadeAiming) updateGrenadePreview();
  fireCooldown = Math.max(0, fireCooldown - dt);
  if (triggerHeld && currentFireMode() === "AUTO" && fireCooldown <= 0) fire();
  if (touchFiring && currentFireMode() === "AUTO") {
    touchFireTimer -= dt;
    if (touchFireTimer <= 0) {
      fire();
      touchFireTimer = selectedGun.fireRate;
      if (player.ammo <= 0) touchFiring = false;
    }
  }
  const moving = isActionDown("forward", "ArrowUp") || isActionDown("backward", "ArrowDown") ||
    isActionDown("left", "ArrowLeft") || isActionDown("right", "ArrowRight") ||
    Math.abs(touchMovement.forward) > .05 || Math.abs(touchMovement.sideways) > .05;
  const reticleGap = 2 + Number(moving) * 6 + recoil * 24;
  $(".center-reticle").style.setProperty("--reticle-gap", `${reticleGap}px`);
  movePlayer(dt);
  updateBots(dt);
  updatePickups(dt);
  updateProjectiles(dt);
  updateEffects(dt);
  updateZone(dt);
  updateWeapon(dt, moving);
  if (reloadTimer > 0) {
    reloadTimer -= dt;
    if (reloadTimer <= 0) {
      const loaded = Math.min(selectedGun.magazineSize - player.ammo, player.reserve);
      player.ammo += loaded;
      player.reserve -= loaded;
      reloadTimer = 0;
      showNotice("RELOADED");
      updateHud();
    }
  }
  if (noticeTimer > 0) {
    noticeTimer -= dt;
    if (noticeTimer <= 0) $("#notice").classList.remove("visible");
  }
  if (damageTimer > 0) {
    damageTimer -= dt;
    if (damageTimer <= 0) $("#damageVignette").classList.remove("active");
  }
  if (time - lastHudTick > 1) {
    lastHudTick = time;
    updateHud();
  }
  makeMinimap();
}

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), .05);
  if (running && !paused) {
    animate(dt);
    shadowUpdateTimer -= dt;
    if (shadowUpdateTimer <= 0) {
      renderer.shadowMap.needsUpdate = true;
      shadowUpdateTimer = .12;
    }
  }
  else {
    time += dt;
    camera.position.set(player.x, 1.68 + player.altitude, player.z);
    makeMinimap();
  }
  renderer.render(scene, camera);
}

function startMatch() {
  resetMatch();
  running = true;
  paused = false;
  $("#startScreen").classList.add("hidden");
  $("#endScreen").classList.add("hidden");
  $("#touchControls").classList.toggle("active", touchMode);
  if (touchMode) {
    fallbackInput = true;
    showNotice("MOVE · DRAG RIGHT SIDE TO AIM · HOLD FIRE");
  } else requestCapture();
}

function requestCapture() {
  try {
    const request = canvas.requestPointerLock();
    request?.catch(() => {
      fallbackInput = true;
      showNotice("DRAG TO LOOK · CLICK TO FIRE");
    });
  } catch {
    fallbackInput = true;
    showNotice("DRAG TO LOOK · CLICK TO FIRE");
  }
}

function applyGraphics() {
  if (!renderer) return;
  const quality = settings.graphics;
  const ratio = quality === "low" ? 1 : quality === "medium" ? 1.25 : 1.5;
  renderer.setPixelRatio(Math.min(devicePixelRatio, ratio));
  renderer.shadowMap.enabled = quality === "high";
  if (quality === "high") renderer.shadowMap.needsUpdate = true;
  sun.castShadow = quality === "high";
  renderer.setSize(innerWidth, innerHeight, false);
}

function updateSettingsUI() {
  $("#sensitivitySetting").value = settings.sensitivity;
  $("#sensitivityValue").value = `${settings.sensitivity.toFixed(2)}×`;
  $("#volumeSetting").value = settings.volume;
  $("#volumeValue").value = `${Math.round(settings.volume * 100)}%`;
  $("#graphicsSetting").value = settings.graphics;
  $("#adsModeSetting").value = settings.adsMode;
  updateBindingButtons();
}

function renderBindingControls() {
  const list = $("#bindingList");
  list.replaceChildren();
  for (const [action, label] of Object.entries(BINDING_LABELS)) {
    const row = document.createElement("div");
    row.className = "binding-row";
    const name = document.createElement("span");
    name.textContent = label;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "binding-button";
    button.dataset.bindAction = action;
    button.setAttribute("aria-label", `${label} key binding`);
    row.append(name, button);
    list.append(row);
  }
  updateBindingButtons();
}

function openSettings() {
  settingsWasRunning = running && !paused;
  if (running) {
    paused = true;
    setGrenadeAiming(false);
    aimInputs.clear();
    updateAim(false);
    document.exitPointerLock?.();
  }
  bindingCapture = null;
  updateSettingsUI();
  $("#settingsScreen").classList.remove("hidden");
}

function closeSettings() {
  $("#settingsScreen").classList.add("hidden");
  if (settingsWasRunning) {
    paused = false;
    clock.getDelta();
    if (!touchMode && !spectating) requestCapture();
  }
  settingsWasRunning = false;
}

function resize() {
  if (!renderer || !camera) return;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  applyGraphics();
}

function boot() {
  loadPreferences();
  if (!window.WebGLRenderingContext) {
    showNotice("WEBGL IS REQUIRED TO PLAY");
    return;
  }
  makeScene();
  applyGraphics();
  resetMatch();
  renderLoadout();
  renderBindingControls();
  updateSavedStats();
  updateSettingsUI();
  $("#zoneTimer").textContent = formatTime(zoneTimer);
  $("#aliveCount").textContent = String(BOT_COUNT + 1);
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && running) {
      paused = true;
      keys.clear();
      setGrenadeAiming(false);
      aimInputs.clear();
      updateAim(false);
      showNotice("PAUSED · CLICK TO RESUME");
    }
  });
  $("#sensitivitySetting").addEventListener("input", event => {
    settings.sensitivity = Number(event.currentTarget.value);
    updateSettingsUI();
    saveData(SETTINGS_KEY, settings);
  });
  $("#volumeSetting").addEventListener("input", event => {
    settings.volume = Number(event.currentTarget.value);
    updateSettingsUI();
    saveData(SETTINGS_KEY, settings);
  });
  $("#graphicsSetting").addEventListener("change", event => {
    settings.graphics = event.currentTarget.value;
    applyGraphics();
    saveData(SETTINGS_KEY, settings);
  });
  $("#adsModeSetting").addEventListener("change", event => {
    settings.adsMode = event.currentTarget.value;
    aimInputs.clear();
    updateAim(false);
    saveData(SETTINGS_KEY, settings);
  });
  $("#bindingList").addEventListener("click", event => {
    const button = event.target.closest("[data-bind-action]");
    if (!button) return;
    bindingCapture = button.dataset.bindAction;
    updateBindingButtons();
  });
  $("#resetSettings").addEventListener("click", resetSettings);
    const movePad = $("#movePad");
    const moveStick = $("#moveStick");
    const fireButton = $("#fireButton");
    const updateTouchMovement = event => {
    const bounds = movePad.getBoundingClientRect();
    const radius = bounds.width / 2 - 25;
    const dx = event.clientX - (bounds.left + bounds.width / 2);
    const dy = event.clientY - (bounds.top + bounds.height / 2);
    const distance = Math.min(Math.hypot(dx, dy), radius);
    const angle = Math.atan2(dy, dx);
    const x = Math.cos(angle) * distance;
    const y = Math.sin(angle) * distance;
    touchMovement.sideways = x / radius;
    touchMovement.forward = -y / radius;
    moveStick.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
  };
  movePad.addEventListener("pointerdown", event => {
    if (!running || paused || event.pointerType !== "touch") return;
    event.preventDefault();
    touchMovePointer = event.pointerId;
    movePad.setPointerCapture(event.pointerId);
    updateTouchMovement(event);
  });
  movePad.addEventListener("pointermove", event => {
    if (event.pointerId === touchMovePointer) updateTouchMovement(event);
  });
  const releaseMove = event => {
    if (event.pointerId !== touchMovePointer) return;
    touchMovePointer = null;
    touchMovement.forward = 0;
    touchMovement.sideways = 0;
    moveStick.style.transform = "translate(-50%, -50%)";
  };
  movePad.addEventListener("pointerup", releaseMove);
  movePad.addEventListener("pointercancel", releaseMove);
  movePad.addEventListener("lostpointercapture", releaseMove);
  fireButton.addEventListener("pointerdown", event => {
    if (!running || paused || event.pointerType !== "touch") return;
    event.preventDefault();
    touchFirePointer = event.pointerId;
    fireButton.setPointerCapture(event.pointerId);
    touchFiring = true;
    touchFireTimer = selectedGun.fireRate;
    fire();
  });
  const releaseFire = event => {
    if (event.pointerId !== touchFirePointer) return;
    touchFirePointer = null;
    touchFiring = false;
  };
  fireButton.addEventListener("pointerup", releaseFire);
  fireButton.addEventListener("pointercancel", releaseFire);
  fireButton.addEventListener("lostpointercapture", releaseFire);
  $("#reloadButton").addEventListener("click", reload);
  $("#medkitButton").addEventListener("click", useMedkit);
  $("#swapButton").addEventListener("click", swapWeapon);
  $("#grenadeButton").addEventListener("pointerdown", event => {
    event.preventDefault();
    $("#grenadeButton").setPointerCapture(event.pointerId);
    setGrenadeAiming(true);
  });
  $("#grenadeButton").addEventListener("pointerup", () => setGrenadeAiming(false, true));
  $("#grenadeButton").addEventListener("pointercancel", () => setGrenadeAiming(false));
  $("#aimButton").addEventListener("pointerdown", event => {
    event.preventDefault();
    $("#aimButton").setPointerCapture(event.pointerId);
    beginAimInput("touch");
  });
  $("#aimButton").addEventListener("pointerup", () => endAimInput("touch"));
  $("#aimButton").addEventListener("pointercancel", () => endAimInput("touch"));
  $("#spectateNext").addEventListener("click", () => selectSpectator(1));
  window.addEventListener("wheel", event => {
    if (!spectating || event.deltaY === 0) return;
    event.preventDefault();
    selectSpectator(Math.sign(event.deltaY));
  }, { passive: false });
  $("#menuSettings").addEventListener("click", openSettings);
  $("#headerSettings").addEventListener("click", openSettings);
  $("#closeSettings").addEventListener("click", closeSettings);
  $("#settingsScreen").addEventListener("click", event => {
    if (event.target === $("#settingsScreen")) closeSettings();
  });
  canvas.addEventListener("pointerdown", event => {
    if (!running || paused || event.pointerType !== "touch" || event.clientX < innerWidth / 2) return;
    event.preventDefault();
    touchLookPointer = event.pointerId;
    lastMouseX = event.clientX;
    lastMouseY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (event.pointerId !== touchLookPointer) return;
    const dx = (event.clientX - lastMouseX) * settings.sensitivity;
    const dy = (event.clientY - lastMouseY) * settings.sensitivity;
    lastMouseX = event.clientX;
    lastMouseY = event.clientY;
    camera.rotation.y -= dx * .00215;
    player.pitch = clamp(player.pitch - dy * .00185, -1.35, 1.35);
    camera.rotation.x = player.pitch;
  });
  const releaseLook = event => {
    if (event.pointerId === touchLookPointer) touchLookPointer = null;
  };
  canvas.addEventListener("pointerup", releaseLook);
  canvas.addEventListener("pointercancel", releaseLook);
  document.addEventListener("keydown", event => {
    if (bindingCapture) {
      event.preventDefault();
      if (event.code === "Escape") {
        bindingCapture = null;
        updateBindingButtons();
        return;
      }
      const conflictingAction = Object.entries(settings.bindings)
        .find(([action, code]) => action !== bindingCapture && code === event.code)?.[0];
      if (conflictingAction) {
        showNotice(`${keyLabel(event.code)} IS ALREADY BOUND`);
        bindingCapture = null;
        updateBindingButtons();
        return;
      }
      settings.bindings[bindingCapture] = event.code;
      bindingCapture = null;
      updateBindingButtons();
      saveData(SETTINGS_KEY, settings);
      return;
    }
    keys.add(event.code);
    if (event.code === settings.bindings.grenade && !event.repeat) setGrenadeAiming(true);
    if (event.code === settings.bindings.aim && !event.repeat) beginAimInput("keyboard");
    if (event.code === settings.bindings.spectate && spectating && !event.repeat) selectSpectator(1);
    if (event.code === "Escape" && !$("#settingsScreen").classList.contains("hidden")) {
      event.preventDefault();
      closeSettings();
      return;
    }
    if (event.code === "Escape" && !$("#loadoutScreen").classList.contains("hidden")) {
      event.preventDefault();
      closeLoadouts();
      return;
    }
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault();
    if (event.code === settings.bindings.reload) reload();
    if (event.code === settings.bindings.fireMode && !event.repeat) switchFireMode();
    if (event.code === settings.bindings.interact && !event.repeat) swapWeapon();
    if (event.code === settings.bindings.medkit && running && !paused) useMedkit();
    if (event.code === "Escape" && running && document.pointerLockElement !== canvas) {
      paused = true;
      showNotice("PAUSED · CLICK TO RESUME");
    }
  });
  document.addEventListener("keyup", event => {
    keys.delete(event.code);
    if (event.code === settings.bindings.aim) endAimInput("keyboard");
    if (event.code === settings.bindings.grenade) setGrenadeAiming(false, true);
  });
  document.addEventListener("mousemove", event => {
    if (!running || paused) return;
    const captured = document.pointerLockElement === canvas;
    if (!captured && (!fallbackInput || !dragging)) return;
    const dx = (captured ? event.movementX : event.clientX - lastMouseX) * settings.sensitivity;
    const dy = (captured ? event.movementY : event.clientY - lastMouseY) * settings.sensitivity;
    lastMouseX = event.clientX;
    lastMouseY = event.clientY;
    camera.rotation.y -= dx * .00215;
    player.pitch = clamp(player.pitch - dy * .00185, -1.35, 1.35);
    camera.rotation.x = player.pitch;
    swayX += dx * .00025;
    swayY += dy * .0002;
  });
  document.addEventListener("pointerlockchange", () => {
    const captured = document.pointerLockElement === canvas;
    if (!captured) triggerHeld = false;
    if (running && pointerLockActive && !captured) {
      paused = true;
      showNotice("PAUSED · CLICK TO RESUME");
    }
    pointerLockActive = captured;
  });
  document.addEventListener("mousedown", event => {
    if (event.button === 2 && running && !paused) {
      beginAimInput("mouse");
    }
  });
  document.addEventListener("mouseup", event => {
    if (event.button === 2) {
      endAimInput("mouse");
    }
  });
  document.addEventListener("contextmenu", event => event.preventDefault());
  canvas.addEventListener("click", () => {
    if (!running) return;
    if (paused) {
      requestCapture();
      paused = false;
      clock.getDelta();
      return;
    }
    if (document.pointerLockElement !== canvas && !fallbackInput) requestCapture();
  });
  canvas.addEventListener("mousedown", event => {
    if (event.button !== 0 || !running || paused) return;
    if (document.pointerLockElement === canvas || fallbackInput) {
      triggerHeld = true;
      fire();
    }
    if (document.pointerLockElement === canvas || !fallbackInput) return;
    dragging = true;
    lastMouseX = event.clientX;
    lastMouseY = event.clientY;
  });
  window.addEventListener("mouseup", event => {
    dragging = false;
    if (event.button === 0) triggerHeld = false;
  });
  window.addEventListener("blur", () => { triggerHeld = false; });
  $("#startButton").addEventListener("click", startMatch);
  $("#playAgainButton").addEventListener("click", startMatch);
  $("#menuLoadouts").addEventListener("click", openLoadouts);
  $("#headerLoadouts").addEventListener("click", openLoadouts);
  $("#closeLoadouts").addEventListener("click", closeLoadouts);
  $("#equipGun").addEventListener("click", closeLoadouts);
  $("#loadoutScreen").addEventListener("click", event => {
    if (event.target === $("#loadoutScreen")) closeLoadouts();
  });
  frame();
}

try {
  boot();
} catch (error) {
  console.error("Unable to initialize Last Drop:", error);
  $("#notice").textContent = `3D STARTUP ERROR · ${error.message}`;
  $("#notice").classList.add("visible");
}