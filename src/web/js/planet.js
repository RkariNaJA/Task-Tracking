// The WebGL planet that sits behind every screen, on the fixed
// <canvas class="planet-canvas">. Loaded as its own module script, apart
// from init.js: Three.js and the planet models come from CDNs, so if this
// server has no internet access only this file fails, and the app still
// runs over the plain CSS background.
//
// Instead of a long landing-page scroll, the planet moves between poses: a
// huge, low globe behind the sign-in gate, then a different resting place
// for each tab, eased across whenever the visible screen changes. Scrolling
// within a screen lifts and turns it a little.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { GammaCorrectionShader } from "three/examples/jsm/shaders/GammaCorrectionShader.js";
import { CopyShader } from "three/examples/jsm/shaders/CopyShader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import * as S from "./planet/shaders.js";

const CONFIG = {
  rimColor: "#c1faff", rimPower: 2.4, nightLights: 10, terrainDepth: 0.33, terrainShade: 1.3,
  oceanGlint: 0.45, oceanDeep: 0.12, oceanFlow: 3, oceanFlowSpeed: 0.8, oceanFlowScale: 2.1,
  glowColor: "#3a6cff", glowIntensity: 3.35, planetRadius: 1.95, spin: 0.03, initRotation: 2.07,
  tilt: 0.37,
  cloud1Height: 1.005, cloud1Opacity: 0.6, cloud1Spin: 0.06,
  cloud2Height: 1.03, cloud2Opacity: 0.5, cloud2Spin: 0.14,
  cloud3Height: 1.075, cloud3Opacity: 0.5, cloud3Spin: 0.1,
  bgColor: "#040a1e", flameColor: "#3a6cff", flameColor2: "#c1faff", flameAmt: 0.15,
  atmoColor: "#9fc4ff", atmoCount: 320, atmoSize: 22, atmoSpeed: 0.8,
  starColor: "#cfe0ff", starCount: 1400, starSize: 1.6, starFlicker: 1,
  markerColor: "#ffd27a", markerCount: 60, markerSize: 16, markerSpeed: 0.5,
};
const LAYERS = { NONE: 0, TORUS_SCENE: 1, BLOOM_SCENE: 2, ENTIRE_SCENE: 3 };

const ASSET_BASE_URL =
  "https://api.getlayers.ai/storage/v1/object/public/public/assets/ascend-d9857ad1f2";
const PLANET_GLB = `${ASSET_BASE_URL}/planet.glb`;
const PLANET_LIGHTS_GLB = `${ASSET_BASE_URL}/planet-lights.glb`;
const PLANET_CLOUDS_PNG = `${ASSET_BASE_URL}/planet-clouds.png`;

// Where the planet rests for each screen: x/y in world units at z=0 (the
// camera sees roughly ±2.9 vertically), s a uniform scale, turn an extra
// spin in radians. App screens park it low and to one side so tables and
// charts sit over dark space, not over the bright globe.
const POSES = {
  gate: { x: 0, y: -4.5, s: 2.15, turn: 0 },
  "my-tasks": { x: 3.9, y: -2.5, s: 1.2, turn: 1.3 },
  team: { x: -3.9, y: -2.5, s: 1.2, turn: 2.7 },
  dashboard: { x: 0, y: -4.15, s: 1.55, turn: 4.1 },
};
const ENTRY_DUR = 1.9;
const ENTRY_START_Y = -6.5;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const hexToVec3 = (hex) => {
  const c = new THREE.Color(hex);
  return new THREE.Vector3(c.r, c.g, c.b);
};
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- Pose tracking: which screen is showing decides where the planet goes.
function currentPose() {
  const gate = document.getElementById("gate");
  const app = document.getElementById("app");
  if (!app || app.hidden || (gate && !gate.hidden)) return "gate";
  const screen = document.querySelector(".screen:not([hidden])");
  const key = screen ? screen.id.replace("screen-", "") : "gate";
  return POSES[key] ? key : "gate";
}
let pose = currentPose();
document.documentElement.dataset.pose = pose;
new MutationObserver(() => {
  pose = currentPose();
  document.documentElement.dataset.pose = pose;
}).observe(document.body, { attributes: true, attributeFilter: ["hidden"], subtree: true });

// ---- Renderer, scene, camera
const canvas = document.querySelector(".planet-canvas");
const renderer = new THREE.WebGL1Renderer({ canvas, antialias: true });
// Capped at 2: the scene runs behind the app all day, and a 3x phone
// would triple the fill cost of three full-screen composers for no gain.
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(0, 0, 8);
camera.layers.enable(LAYERS.TORUS_SCENE);
camera.layers.enable(LAYERS.BLOOM_SCENE);
camera.layers.enable(LAYERS.ENTIRE_SCENE);
scene.add(camera);

const ambient = new THREE.AmbientLight(0xffffff, 1.8);
const sun = new THREE.DirectionalLight(0xffffff, 0.8);
sun.position.set(0, 10, 2);
ambient.layers.set(LAYERS.ENTIRE_SCENE);
sun.layers.set(LAYERS.ENTIRE_SCENE);
scene.add(ambient, sun);

const onEntire = (obj) => obj.traverse((o) => o.layers.set(LAYERS.ENTIRE_SCENE));
const resVec = () => {
  const v = new THREE.Vector2();
  renderer.getDrawingBufferSize(v);
  return v;
};
const resUniforms = [];

// ---- Composers: torus + bloom render to textures, the final pass adds
// them over the background and corner flames.
const size = new THREE.Vector2(window.innerWidth, window.innerHeight);
const torusComposer = new EffectComposer(renderer);
torusComposer.renderToScreen = false;
torusComposer.addPass(new RenderPass(scene, camera));
torusComposer.addPass(new ShaderPass(GammaCorrectionShader));
torusComposer.addPass(new UnrealBloomPass(size, 0.22, 0.2, 0));
torusComposer.addPass(new ShaderPass(CopyShader));

const bloomComposer = new EffectComposer(renderer);
bloomComposer.renderToScreen = false;
bloomComposer.addPass(new RenderPass(scene, camera));
bloomComposer.addPass(new UnrealBloomPass(size, 0.5, 0.6, 0));
bloomComposer.addPass(new ShaderPass(GammaCorrectionShader));

const FinalPass = {
  uniforms: {
    iTime: { value: 0 }, tDiffuse: { value: null }, torusTexture: { value: null },
    bloomTexture: { value: null }, haloTexture: { value: null },
    uBg: { value: hexToVec3(CONFIG.bgColor) }, uFlameA: { value: hexToVec3(CONFIG.flameColor) },
    uFlameB: { value: hexToVec3(CONFIG.flameColor2) }, uFlameAmt: { value: CONFIG.flameAmt },
  },
  vertexShader: S.FINAL_VERT,
  fragmentShader: S.FINAL_FRAG,
};
const finalComposer = new EffectComposer(renderer);
finalComposer.addPass(new RenderPass(scene, camera));
const finalPass = new ShaderPass(FinalPass);
finalComposer.addPass(finalPass);
const composers = [torusComposer, bloomComposer, finalComposer];

// ---- Groups: worldGroup only ever moves and scales; tilt and spin live
// on the planet and cloud groups inside it.
const worldGroup = new THREE.Group();
const planetGroup = new THREE.Group();
const cloudGroup = new THREE.Group();
planetGroup.rotation.z = CONFIG.tilt;
cloudGroup.rotation.z = CONFIG.tilt;
cloudGroup.visible = false;
worldGroup.add(planetGroup, cloudGroup);
scene.add(worldGroup);

let curX = POSES[pose].x * sideScale();
let curY = POSES[pose].y;
let curS = POSES[pose].s;
let curTurn = POSES[pose].turn;
worldGroup.position.set(curX, curY, 0);
worldGroup.scale.setScalar(curS);
function sideScale() {
  return clamp(window.innerWidth / 1200, 0.5, 1);
}

// ---- Atmosphere halo: an additive billboard behind the globe.
const glowMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  new THREE.ShaderMaterial({
    uniforms: { uGlow: { value: hexToVec3(CONFIG.glowColor) }, uIntensity: { value: CONFIG.glowIntensity } },
    vertexShader: S.GLOW_VERT, fragmentShader: S.GLOW_FRAG,
    transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
  })
);
glowMesh.scale.setScalar(CONFIG.planetRadius * 2.3);
onEntire(glowMesh);
worldGroup.add(glowMesh);

// ---- Ambient motes that drift around the camera.
const motes = (() => {
  const n = CONFIG.atmoCount;
  const pos = new Float32Array(n * 3), sz = new Float32Array(n), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos.set([Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1], i * 3);
    sz[i] = CONFIG.atmoSize * (0.4 + Math.random());
    seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("size", new THREE.BufferAttribute(sz, 1));
  geo.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uRes: { value: resVec() }, uColor: { value: new THREE.Color(CONFIG.atmoColor) } },
    vertexShader: S.MOTES_VERT, fragmentShader: S.MOTES_FRAG,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  });
  resUniforms.push(mat.uniforms.uRes);
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.onBeforeRender = () => {
    const t = performance.now() / 1000;
    mat.uniforms.uTime.value = t * CONFIG.atmoSpeed * 8;
    finalPass.uniforms.iTime.value = t;
  };
  onEntire(pts);
  scene.add(pts);
  return pts;
})();

// ---- Starfield on a sphere of radius 90.
const starMat = (() => {
  const n = CONFIG.starCount;
  const pos = new Float32Array(n * 3), seed = new Float32Array(n), bright = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    pos.set([90 * r * Math.cos(th), 90 * r * Math.sin(th), 90 * u], i * 3);
    seed[i] = Math.random() * 100;
    bright[i] = 0.35 + Math.random() * 0.65;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  geo.setAttribute("bright", new THREE.BufferAttribute(bright, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uSize: { value: CONFIG.starSize }, uFlicker: { value: CONFIG.starFlicker },
      uColor: { value: new THREE.Color(CONFIG.starColor) }, uRes: { value: resVec() },
    },
    vertexShader: S.STARS_VERT, fragmentShader: S.STARS_FRAG,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true,
  });
  resUniforms.push(mat.uniforms.uRes);
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  onEntire(pts);
  scene.add(pts);
  return mat;
})();

// ---- Shared clocks
const planetTime = { value: 0 };
const cloudTime = { value: 0 };
let markerMat = null;
let spinPhase = 0;
let entryStart = null; // set when the planet finishes loading
const clouds = [];

// ---- Cloud shells
new THREE.TextureLoader().load(PLANET_CLOUDS_PNG, (tex) => {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  const layers = [
    { h: CONFIG.cloud1Height, o: CONFIG.cloud1Opacity, spin: "cloud1Spin", ry: 0.0, phase: 0.0 },
    { h: CONFIG.cloud2Height, o: CONFIG.cloud2Opacity, spin: "cloud2Spin", ry: 2.2, phase: 13.0 },
    { h: CONFIG.cloud3Height, o: CONFIG.cloud3Opacity, spin: "cloud3Spin", ry: 4.3, phase: 27.0 },
  ];
  for (const layer of layers) {
    const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        uTime: cloudTime, noiseScale: { value: 20 }, uSpeedX: { value: 1 }, uSpeedY: { value: 2 },
        uSpeedZ: { value: 2 }, uOpacity: { value: layer.o }, uPhase: { value: layer.phase },
      });
      shader.vertexShader = "varying vec2 vCloudUv;\n" +
        shader.vertexShader.replace(/void main\(\)\s*\{/, "void main() {\n  vCloudUv = uv;");
      shader.fragmentShader = S.CLOUD_UNIFORMS + S.SNOISE + "\n" +
        shader.fragmentShader.replace("#include <dithering_fragment>", S.CLOUD_FRAG_TAIL);
    };
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(CONFIG.planetRadius * layer.h, 64, 64), mat);
    mesh.rotation.y = layer.ry;
    mesh.renderOrder = 2;
    mesh.userData.spinKey = layer.spin;
    onEntire(mesh);
    cloudGroup.add(mesh);
    clouds.push(mesh);
  }
});

// ---- Planet
const firstMesh = (root) => {
  let found = null;
  root.traverse((o) => { if (!found && o.isMesh) found = o; });
  return found;
};

const draco = new DRACOLoader();
draco.setDecoderPath("https://www.gstatic.com/draco/versioned/decoders/1.5.5/");
const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(draco);

gltfLoader.load(PLANET_LIGHTS_GLB, (lightsGltf) => {
  const nightTex = firstMesh(lightsGltf.scene)?.material?.map ?? null;
  gltfLoader.load(PLANET_GLB, (gltf) => {
    const mesh = firstMesh(gltf.scene);
    if (!mesh) return;
    mesh.geometry.computeBoundingSphere();
    mesh.scale.setScalar(CONFIG.planetRadius / mesh.geometry.boundingSphere.radius);

    const mat = mesh.material.clone();
    mat.metalness = 0;
    mat.roughness = 1;
    mat.envMapIntensity = 0;
    mat.extensions = { derivatives: true }; // dFdx/dFdy under WebGL1
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        time: planetTime, noiseScale: { value: 30 }, speedX: { value: 1.5 }, speedY: { value: 2.0 },
        speedZ: { value: 2.5 }, rimColor: { value: new THREE.Color(CONFIG.rimColor) },
        rimPower: { value: CONFIG.rimPower }, nightBlendTexture: { value: nightTex },
        nightLights: { value: CONFIG.nightLights }, terrainDepth: { value: CONFIG.terrainDepth },
        terrainShade: { value: CONFIG.terrainShade }, oceanGlint: { value: CONFIG.oceanGlint },
        oceanDeep: { value: CONFIG.oceanDeep }, oceanFlow: { value: CONFIG.oceanFlow },
        oceanFlowSpeed: { value: CONFIG.oceanFlowSpeed }, oceanFlowScale: { value: CONFIG.oceanFlowScale },
      });
      shader.vertexShader = "varying vec2 vCustomUv;\n" +
        shader.vertexShader.replace(/void main\(\)\s*\{/, "void main() {\n  vCustomUv = uv;");
      shader.fragmentShader = S.PLANET_UNIFORMS + S.SNOISE + "\n" +
        shader.fragmentShader.replace("#include <dithering_fragment>", S.PLANET_FRAG_TAIL);
    };
    mesh.material = mat;
    onEntire(mesh);
    planetGroup.add(mesh);

    try {
      addMarkers(mesh);
    } catch (err) {
      console.warn("planet: land markers skipped", err);
    }
    cloudGroup.visible = true;
    entryStart = reducedMotion ? -Infinity : performance.now() / 1000;
  }, undefined, (err) => console.warn("planet: model failed to load", err));
}, undefined, (err) => console.warn("planet: night lights failed to load", err));

// ---- Land markers: golden radar pings sampled on land, never on ocean.
function addMarkers(mesh) {
  const img = mesh.material.map?.image;
  if (!img) return;
  const cv = document.createElement("canvas");
  cv.width = img.width;
  cv.height = img.height;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, cv.width, cv.height).data;

  const geo = mesh.geometry;
  const P = geo.attributes.position, UV = geo.attributes.uv;
  const idx = geo.index ? geo.index.array : null;
  const triCount = idx ? idx.length / 3 : P.count / 3;
  const vi = (t, k) => (idx ? idx[t * 3 + k] : t * 3 + k);

  // Cumulative triangle areas, so a binary search picks triangles in
  // proportion to their surface area.
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const cum = new Float64Array(triCount);
  let total = 0;
  for (let t = 0; t < triCount; t++) {
    a.fromBufferAttribute(P, vi(t, 0));
    b.fromBufferAttribute(P, vi(t, 1));
    c.fromBufferAttribute(P, vi(t, 2));
    total += b.clone().sub(a).cross(c.clone().sub(a)).length() / 2;
    cum[t] = total;
  }

  const out = [], seeds = [];
  for (let tries = 0; out.length < CONFIG.markerCount * 3 && tries < 20000; tries++) {
    const r = Math.random() * total;
    let lo = 0, hi = triCount - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < r) lo = mid + 1; else hi = mid;
    }
    let u = Math.random(), v = Math.random();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = 1 - u - v;
    const [i0, i1, i2] = [vi(lo, 0), vi(lo, 1), vi(lo, 2)];
    const tu = UV.getX(i0) * w + UV.getX(i1) * u + UV.getX(i2) * v;
    const tv = UV.getY(i0) * w + UV.getY(i1) * u + UV.getY(i2) * v;
    const x = Math.floor((((tu % 1) + 1) % 1) * (cv.width - 1));
    const y = Math.floor((((tv % 1) + 1) % 1) * (cv.height - 1));
    const o = (y * cv.width + x) * 4;
    const cr = px[o], cg = px[o + 1], cb = px[o + 2];
    if (cb > cr + 6 && cb > cg + 6) continue; // ocean
    a.fromBufferAttribute(P, i0).multiplyScalar(w);
    b.fromBufferAttribute(P, i1).multiplyScalar(u);
    c.fromBufferAttribute(P, i2).multiplyScalar(v);
    const p = a.add(b).add(c).multiplyScalar(1.012);
    out.push(p.x, p.y, p.z);
    seeds.push(Math.random());
  }
  if (!out.length) return;

  const mgeo = new THREE.BufferGeometry();
  mgeo.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  mgeo.setAttribute("seed", new THREE.Float32BufferAttribute(seeds, 1));
  markerMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uColor: { value: new THREE.Color(CONFIG.markerColor) },
      uSize: { value: CONFIG.markerSize }, uSpeed: { value: CONFIG.markerSpeed }, uRes: { value: resVec() },
    },
    vertexShader: S.MARKERS_VERT, fragmentShader: S.MARKERS_FRAG,
    transparent: true, blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false,
  });
  resUniforms.push(markerMat.uniforms.uRes);
  const pts = new THREE.Points(mgeo, markerMat);
  pts.frustumCulled = false;
  // Not on the bloom layer: that chain gamma-corrects after the blur, which
  // lifts the blur kernel's faint square tails into visible boxes.
  pts.layers.set(LAYERS.ENTIRE_SCENE);
  mesh.add(pts);
}

// ---- Resize
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  const pr = renderer.getPixelRatio();
  for (const c of composers) {
    c.setPixelRatio(pr);
    c.setSize(w, h);
  }
  const res = resVec();
  for (const u of resUniforms) u.value.copy(res);
}
window.addEventListener("resize", resize);
resize();

// ---- Loop
const sample = (from, to, k) => from + (to - from) * k;
let last = performance.now() / 1000;

function frame() {
  const now = performance.now() / 1000;
  const dt = Math.min(now - last, 0.05);
  last = now;

  const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const p = clamp(window.scrollY / maxScroll, 0, 1);
  const target = POSES[pose];
  const k = Math.min(1, dt * 3.2);
  curX = sample(curX, target.x * sideScale(), k);
  curY = sample(curY, target.y + p * 1.2, k);
  curS = sample(curS, target.s - p * 0.08, k);
  curTurn = sample(curTurn, target.turn + p * Math.PI * 0.6, k);

  let entryY = 0;
  if (entryStart !== null) {
    const t = clamp((now - entryStart) / ENTRY_DUR, 0, 1);
    entryY = ENTRY_START_Y * Math.pow(1 - t, 3);
  } else {
    entryY = ENTRY_START_Y; // keep it below the fold until it has loaded
  }
  worldGroup.position.set(curX, curY + entryY, 0);
  worldGroup.scale.setScalar(curS);

  spinPhase += dt * CONFIG.spin;
  planetGroup.rotation.y = CONFIG.initRotation + spinPhase + curTurn;
  for (const m of clouds) m.rotation.y += dt * CONFIG[m.userData.spinKey];
  glowMesh.quaternion.copy(camera.quaternion);
  motes.position.copy(camera.position);

  planetTime.value += dt / 12;
  cloudTime.value += dt / 20;
  starMat.uniforms.uTime.value += dt;
  if (markerMat) markerMat.uniforms.uTime.value += dt;

  camera.layers.set(LAYERS.TORUS_SCENE);
  torusComposer.render();
  camera.layers.set(LAYERS.BLOOM_SCENE);
  bloomComposer.render();
  // readBuffer holds each composer's last output; a fixed renderTarget1
  // would alternate between frames whenever a chain swaps an odd number
  // of times, making the bloom flicker.
  finalPass.uniforms.torusTexture.value = torusComposer.readBuffer.texture;
  finalPass.uniforms.bloomTexture.value = bloomComposer.readBuffer.texture;
  camera.layers.set(LAYERS.ENTIRE_SCENE);
  finalComposer.render();

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
document.documentElement.classList.add("has-planet");
