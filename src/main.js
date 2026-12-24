// Scene setup, formation flight, mouse following and the Lively Wallpaper settings.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildAnka, buildKizilelma, createPlume } from './aircraft.js';
import { background, cloudScene, cloudTarget, environmentScene, skyUniforms, THEMES } from './sky.js';
import { buildSound, updateSound } from './sound.js';

const query = new URLSearchParams(location.search);
const isStill = query.has('still'); // ?still renders on demand only, used for screenshots

// Keys match wallpaper/LivelyProperties.json.
const settings = {
  theme: +(query.get('theme') ?? 1),
  mouse: 1,
  sway: 1,
  speed: 1,
  burner: 1.5,
  size: 1,
  posX: 0.12,
  fps: 60,
  quality: +(query.get('quality') ?? 1),
  sound: 0,
  gap: 1,
  formation: +(query.get('formation') ?? 1),
};

const { sin, cos, abs, min, max } = Math;

// ---------------------------------------------------------------- renderer and camera

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
document.body.appendChild(renderer.domElement);

const CAMERA_DISTANCE = 31;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 400);
camera.position.set(0, 4.2, CAMERA_DISTANCE);
camera.rotation.x = -0.135;
scene.add(background);

// ---------------------------------------------------------------- lights and themes

const sunLight = new THREE.DirectionalLight();
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(4096, 4096);
Object.assign(sunLight.shadow.camera, { left: -27, right: 27, top: 27, bottom: -27, near: 1, far: 90 });
sunLight.shadow.normalBias = 0;
sunLight.shadow.bias = -0.0012;
const rimLight = new THREE.DirectionalLight();
const fillLight = new THREE.DirectionalLight(0xffffff, 0.8);
fillLight.position.set(-7, 12, 12);
scene.add(sunLight, sunLight.target, rimLight, fillLight);

const pmrem = new THREE.PMREMGenerator(renderer);
const keyLightDirection = new THREE.Vector3();
let environment;
let currentTheme = '';

function themeForHour(hour) {
  if (hour >= 8 && hour < 16) return 'day';
  if ((hour >= 5 && hour < 8) || (hour >= 16 && hour < 20)) return 'dusk';
  return 'night';
}

function applyTheme() {
  let name = ['auto', 'dusk', 'day', 'night'][settings.theme] || 'dusk';
  if (name === 'auto') name = themeForHour(new Date().getHours());
  if (name === currentTheme) return;
  currentTheme = name;
  const theme = THEMES[name];

  skyUniforms.sun.value.set(...theme.sun).normalize();
  for (const key of ['top', 'horizon', 'glow', 'lit', 'shade']) skyUniforms[key].value.set(theme[key]);
  skyUniforms.stars.value = theme.stars;

  keyLightDirection.set(...(theme.key || theme.sun)).normalize();
  sunLight.color.set(theme.sunColor);
  sunLight.intensity = theme.sunIntensity;
  rimLight.position.set(...theme.sun).multiplyScalar(40);
  rimLight.color.set(theme.sunColor);
  rimLight.intensity = theme.rimIntensity;
  fillLight.color.copy(skyUniforms.horizon.value).lerp(new THREE.Color(1, 1, 1), 0.4);
  fillLight.intensity = theme.fillIntensity;

  renderer.toneMappingExposure = theme.exposure;
  scene.environmentIntensity = theme.ambient;
  environment?.dispose();
  environment = pmrem.fromScene(environmentScene, 0, 0.1, 100);
  scene.environment = environment.texture;
}

// ---------------------------------------------------------------- aircraft

const HEADING = -0.72;

// Nested groups, outermost first: position in the scene > mouse yaw > fixed heading > pitch and roll.
// slot: [left, up, back] of the leader in metres; response: how quickly it follows the mouse.
function createRig({ slot, response, phase, burnerScale }) {
  const position = new THREE.Group();
  const yaw = new THREE.Group();
  const heading = new THREE.Group();
  const attitude = new THREE.Group();
  heading.rotation.y = HEADING;
  scene.add(position);
  position.add(yaw);
  yaw.add(heading);
  heading.add(attitude);
  return {
    position,
    yaw,
    attitude,
    slot,
    response,
    phase,
    burnerScale,
    yawSpring: { value: 0, velocity: 0 },
    pitchSpring: { value: 0, velocity: 0 },
    plumes: [],
    nozzleGlows: [],
    navLights: [],
  };
}

const kaan = createRig({ slot: [0, 0, 0], response: 3.2, phase: 0, burnerScale: 1.5 });
const kizilelma = createRig({ slot: [-12.3, 3.4, 1.2], response: 2.5, phase: 2.1, burnerScale: 1.5 });
const anka = createRig({ slot: [-29.2, 5.3, 3.7], response: 2.1, phase: 4.4, burnerScale: 0.45 });
const fleet = [kaan, kizilelma, anka];

function createGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, '#fff');
  gradient.addColorStop(0.18, 'rgba(255,255,255,.6)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}
const glowTexture = createGlowTexture();

// Red light on the left wing tip, green on the right.
function addNavLights(rig, [x, y, z], size) {
  for (const [side, color] of [
    [1, 0xff2018],
    [-1, 0x20ff60],
  ]) {
    const light = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    light.position.set(side * x, y, z);
    light.scale.setScalar(size);
    rig.attitude.add(light);
    rig.navLights.push(light);
  }
}

function addPlume(rig, [x, y, z], radius) {
  const plume = createPlume(radius);
  plume.group.position.set(x, y, z);
  rig.attitude.add(plume.group);
  rig.plumes.push(plume.material);
}

addNavLights(kaan, [7.75, 0.25, -4.6], 0.9);
addPlume(kaan, [0.93, -0.03, -9], 0.45);
addPlume(kaan, [-0.93, -0.03, -9], 0.45);

for (const [rig, model] of [
  [kizilelma, buildKizilelma()],
  [anka, buildAnka()],
]) {
  rig.attitude.add(model.group);
  rig.nozzleGlows.push(model.nozzleGlow);
  addPlume(rig, model.exhaust.position, model.exhaust.radius);
  addNavLights(rig, model.wingTip, 0.6);
}

// KAAN is a glTF model, embedded as base64 in kaan-model.js so that it also loads from file://.
function loadKaan(buffer) {
  new GLTFLoader().parse(
    buffer,
    '',
    (gltf) => {
      const options = window.KAAN_OPTS || {};
      const model = gltf.scene;
      const holder = new THREE.Group();
      model.rotation.set(...(options.rot || [0, 0, 0]));
      holder.add(model);
      holder.updateMatrixWorld(true);

      const bounds = new THREE.Box3().setFromObject(holder);
      const center = bounds.getCenter(new THREE.Vector3());
      if (options.y != null) center.y = options.y;
      model.position.sub(center);
      holder.scale.setScalar(21 / bounds.getSize(new THREE.Vector3()).z); // 21 m long

      model.traverse((mesh) => {
        if (!mesh.isMesh) return;
        const { name, map, normalMap, roughnessMap } = mesh.material;
        mesh.castShadow = mesh.receiveShadow = true;
        for (const texture of [map, normalMap, roughnessMap]) if (texture) texture.anisotropy = 16;
        // material names in the model: "Kokpit" is the cockpit interior, "Cam" the canopy glass
        if (/Kokpit/.test(name)) mesh.visible = false;
        else if (/Cam/.test(name))
          mesh.material = new THREE.MeshPhysicalMaterial({
            color: 0x3a2c18,
            metalness: 0.85,
            roughness: 0.16,
            clearcoat: 1,
            clearcoatRoughness: 0.04,
            envMapIntensity: 1.5,
            side: THREE.DoubleSide,
          });
      });
      kaan.attitude.add(holder);
      window.__ready = 1;
    },
    (error) => console.warn(error),
  );
}
if (window.KAAN_GLB) {
  loadKaan(Uint8Array.from(atob(window.KAAN_GLB), (char) => char.charCodeAt(0)).buffer);
  window.KAAN_GLB = null;
}

// ---------------------------------------------------------------- air streaks, for a sense of speed

const STREAK_COUNT = 46;
const randomOffset = (range) => (Math.random() - 0.5) * range;
const streaks = Array.from({ length: STREAK_COUNT }, () => ({
  position: new THREE.Vector3(randomOffset(60), randomOffset(24), randomOffset(60)),
  speed: 0.7 + Math.random() * 0.7,
}));
const streakPositions = new Float32Array(STREAK_COUNT * 6);
const streakColors = new Float32Array(STREAK_COUNT * 6); // white at the head, black (invisible) at the tail
for (let i = 0; i < STREAK_COUNT; i++) streakColors.fill(1, i * 6, i * 6 + 3);
const streakGeometry = new THREE.BufferGeometry();
streakGeometry.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3));
streakGeometry.setAttribute('color', new THREE.BufferAttribute(streakColors, 3));
const streakLines = new THREE.LineSegments(
  streakGeometry,
  new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.07,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }),
);
streakLines.frustumCulled = false;
scene.add(streakLines);

function updateStreaks(dt) {
  streaks.forEach(({ position, speed }, i) => {
    position.addScaledVector(flightDirection, -dt * 75 * settings.speed * speed);
    if (position.dot(flightDirection) < -38)
      position.set(randomOffset(50), randomOffset(24), randomOffset(20)).addScaledVector(flightDirection, 40);
    const length = 2.6 * settings.speed * speed;
    position.toArray(streakPositions, i * 6);
    streakPositions[i * 6 + 3] = position.x - flightDirection.x * length;
    streakPositions[i * 6 + 4] = position.y;
    streakPositions[i * 6 + 5] = position.z - flightDirection.z * length;
  });
  streakGeometry.attributes.position.needsUpdate = true;
}

// ---------------------------------------------------------------- animation

const flightDirection = new THREE.Vector3(sin(HEADING), 0, cos(HEADING));
const mouse = { x: 0, y: 0 }; // -1..1 across the screen
let time = 0;
let formationBlend = settings.formation; // 0 = KAAN alone, 1 = all three in place

addEventListener('mousemove', (event) => {
  mouse.x = (event.clientX / innerWidth) * 2 - 1;
  mouse.y = (event.clientY / innerHeight) * 2 - 1;
});

// Slightly underdamped spring: the aircraft eases towards the mouse instead of snapping to it.
function updateSpring(spring, target, dt, frequency) {
  const damping = 0.9;
  const pull = frequency * frequency * (target - spring.value);
  spring.velocity += (pull - 2 * frequency * damping * spring.velocity) * dt;
  spring.value += spring.velocity * dt;
}

function updateAircraft(rig, dt) {
  const { yawSpring, pitchSpring, position, yaw, attitude } = rig;
  const { sway, size } = settings;
  const isLeader = rig === kaan;
  const t = time + rig.phase * 3; // own clock, so the three never move in step

  updateSpring(yawSpring, mouse.x * 0.2 * settings.mouse, dt, rig.response);
  updateSpring(pitchSpring, -mouse.y * 0.12 * settings.mouse, dt, rig.response);

  // formation slot, turned from aircraft axes into the scene; wingmen slide in from further out
  const [left, up, back] = rig.slot;
  const spread = size * (isLeader ? 1 : settings.gap + (1 - formationBlend) * 2.5);
  const viewHeight = 2 * Math.tan((camera.fov * Math.PI) / 360) * CAMERA_DISTANCE;
  const centerX = viewHeight * camera.aspect * 0.5 * settings.posX;
  const centerY = -0.1;
  const slotX = spread * (left * cos(HEADING) - back * sin(HEADING));
  const slotZ = spread * (-left * sin(HEADING) - back * cos(HEADING));

  // sums of slow sines with unrelated periods: a drift that never visibly repeats
  const calm = isLeader ? { x: 1, y: 1, z: 1.1, yaw: 1 } : { x: 0.55, y: 0.7, z: 0.5, yaw: 0.5 };
  const driftX = sway * (sin(t * 0.23) * 0.7 + sin(t * 0.41 + 1) * 0.3) * calm.x;
  const driftY = sway * (sin(t * 0.37) * 0.5 + sin(t * 0.83 + 2) * 0.13) * calm.y;
  const driftZ = sway * sin(t * 0.19) * calm.z;
  const swayYaw = sway * sin(t * 0.21 + 0.6) * 0.05 * calm.yaw;
  const swayPitch = sway * (sin(t * 0.47 + 1) * 0.035 + sin(t * 1.3) * 0.006);
  const swayRoll = sway * (sin(t * 0.31) * 0.085 + sin(t * 0.71 + 3) * 0.03 + sin(t * 2.3) * 0.004);

  position.visible = isLeader || formationBlend > 0.02;
  position.position.set(centerX + slotX + driftX, centerY + spread * up + driftY, slotZ + driftZ);
  position.scale.setScalar(size);
  yaw.rotation.set(0.24, yawSpring.value + swayYaw, 0);
  const bank = -yawSpring.velocity * 0.55 - yawSpring.value * 0.35; // lean into the turn
  attitude.rotation.set(-(pitchSpring.value + swayPitch) + 0.02, 0, bank + swayRoll, 'YXZ');

  const { burner } = settings;
  for (const { uniforms } of rig.plumes) {
    uniforms.time.value = t;
    uniforms.strength.value = burner * rig.burnerScale;
  }
  for (const glow of rig.nozzleGlows)
    glow.material.color.setRGB(0.2 + burner * 2.4, 0.08 + burner * 0.9, 0.04 + burner * 0.35);
  const blink = t % 1.4 < 0.9 ? 1 : 0.15;
  for (const light of rig.navLights) light.material.opacity = (currentTheme === 'day' ? 0.35 : 0.9) * blink;
}

function step(dt) {
  time += dt;
  formationBlend += (settings.formation - formationBlend) * min(1, dt * 1.5);
  for (const rig of fleet) updateAircraft(rig, dt);

  // the aircraft stay in place, the clouds move past them
  const offset = skyUniforms.offset.value;
  offset.addScaledVector(flightDirection, dt * 3.4 * settings.speed);
  for (const axis of 'xyz') if (abs(offset[axis]) > 1e5) offset[axis] = 0;
  updateStreaks(dt);

  // keep the shadow area centred on the formation
  const center = sunLight.target.position
    .copy(kaan.position.position)
    .multiplyScalar(1 - 0.6 * formationBlend)
    .addScaledVector(kizilelma.position.position, 0.3 * formationBlend)
    .addScaledVector(anka.position.position, 0.3 * formationBlend);
  sunLight.position.copy(center).addScaledVector(keyLightDirection, 40);
}

// ---------------------------------------------------------------- drawing

// index = quality setting: Normal, High, Ultra
const QUALITY = [
  { pixelRatio: 1, cloudSteps: 36, cloudWidth: 960, shadowSize: 2048 },
  { pixelRatio: 1.5, cloudSteps: 56, cloudWidth: 1280, shadowSize: 4096 },
  { pixelRatio: 2, cloudSteps: 72, cloudWidth: 1600, shadowSize: 4096 },
];
let drawCount = 0;
let frameCount = 0;

function resize() {
  const width = innerWidth;
  const height = innerHeight;
  const quality = QUALITY[settings.quality];
  drawCount = 0;

  const { shadow } = sunLight;
  if (shadow.mapSize.x !== quality.shadowSize) {
    shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
    shadow.map?.dispose();
    shadow.map = null;
  }
  renderer.setPixelRatio(min(2, devicePixelRatio * quality.pixelRatio));
  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();

  const cloudScale = min(1, quality.cloudWidth / width);
  cloudTarget.setSize(max(2, Math.floor(width * cloudScale)), max(2, Math.floor(height * cloudScale)));
  background.material.uniforms.texel.value.set(1 / cloudTarget.width, 1 / cloudTarget.height);
  skyUniforms.steps.value = quality.cloudSteps;
}

function draw() {
  camera.updateMatrixWorld();
  skyUniforms.inverseViewProjection.value.copy(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
  // Clouds are the expensive part and drift slowly: below Ultra, every second frame is enough.
  if (isStill || settings.quality === 2 || drawCount++ % 2 === 0) {
    renderer.setRenderTarget(cloudTarget);
    renderer.render(cloudScene, camera);
    renderer.setRenderTarget(null);
  }
  renderer.shadowMap.needsUpdate = true; // shadows must match the pose of this very frame
  renderer.render(scene, camera);
}

let lastFrame = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const elapsed = now - lastFrame;
  // 800 instead of 1000: rounds to a whole number of display refreshes, which keeps motion even
  if (elapsed < 800 / settings.fps) return;
  lastFrame = now;
  step(min(elapsed / 1000, 0.05));
  draw();
  frameCount++;
  const turnRate = (abs(kaan.yawSpring.velocity) + abs(kaan.pitchSpring.velocity)) * 2.5;
  updateSound({
    volume: settings.sound,
    burner: settings.burner,
    speed: settings.speed,
    turn: turnRate,
    pan: 0.12 - kaan.yawSpring.value * 0.4,
  });
}

// Lively calls this for every setting at start-up and whenever the user changes one.
window.livelyPropertyListener = (name, value) => {
  if (name === 'fps') settings.fps = [30, 60, 144][value] || 60;
  else if (name in settings) settings[name] = +value;
  if (name === 'theme') applyTheme();
  if (name === 'quality') resize();
};

addEventListener('resize', resize);
resize();
applyTheme();
setInterval(applyTheme, 60000); // the automatic theme follows the clock
if (!isStill) requestAnimationFrame(loop);

// handle for screenshots and measurements from the browser console
window.__wallpaper = { settings, mouse, fleet, renderer, step, draw, buildSound, frames: () => frameCount };
