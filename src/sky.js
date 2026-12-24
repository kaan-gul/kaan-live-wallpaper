// Sky, volumetric clouds and the environment light derived from them.
import * as THREE from 'three';

// sun: visible sun direction, key: light direction when it differs from the visible sun
export const THEMES = {
  day: {
    sun: [0.5, 0.62, 0.45],
    sunColor: 0xfff2dd,
    sunIntensity: 4.2,
    rimIntensity: 1.2,
    fillIntensity: 0.5,
    ambient: 1,
    exposure: 0.82,
    top: 0x1c5cab,
    horizon: 0xa9cde8,
    glow: 0xfff0d0,
    lit: 0xffffff,
    shade: 0x8199b8,
    stars: 0,
  },
  dusk: {
    sun: [-0.36, 0.1, -0.9],
    key: [-0.6, 0.75, 0.6],
    sunColor: 0xffa860,
    sunIntensity: 6.5,
    rimIntensity: 5,
    fillIntensity: 1.7,
    ambient: 1.05,
    exposure: 0.92,
    top: 0x142a63,
    horizon: 0xf08a55,
    glow: 0xffa850,
    lit: 0xffc08c,
    shade: 0x3f3f70,
    stars: 0.15,
  },
  night: {
    sun: [-0.5, 0.5, 0.45],
    sunColor: 0xa9c4ff,
    sunIntensity: 2.3,
    rimIntensity: 1.2,
    fillIntensity: 1.1,
    ambient: 1.5,
    exposure: 1,
    top: 0x050a1a,
    horizon: 0x1d3050,
    glow: 0x9db8e8,
    lit: 0x7f97bd,
    shade: 0x10192c,
    stars: 1,
  },
};

// Tiling 3D value noise: four octaves summed into one small texture.
function createNoiseTexture(size = 64) {
  let seed = 1234;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sum = new Float32Array(size ** 3);

  for (const [frequency, amplitude] of [
    [4, 0.5],
    [8, 0.27],
    [16, 0.15],
    [32, 0.08],
  ]) {
    const lattice = Float32Array.from({ length: frequency ** 3 }, random);
    // for every texel along an axis: the two lattice cells around it and the smooth blend between them
    const axis = Array.from({ length: size }, (_, i) => {
      const position = (i * frequency) / size;
      const cell = Math.floor(position);
      const f = position - cell;
      return [cell % frequency, (cell + 1) % frequency, f * f * (3 - 2 * f)];
    });
    let index = 0;
    for (const [z0, z1, tz] of axis)
      for (const [y0, y1, ty] of axis) {
        const row00 = (z0 * frequency + y0) * frequency;
        const row01 = (z0 * frequency + y1) * frequency;
        const row10 = (z1 * frequency + y0) * frequency;
        const row11 = (z1 * frequency + y1) * frequency;
        for (const [x0, x1, tx] of axis) {
          const alongX = (row) => lattice[row + x0] + (lattice[row + x1] - lattice[row + x0]) * tx;
          const front = alongX(row00) + (alongX(row01) - alongX(row00)) * ty;
          const back = alongX(row10) + (alongX(row11) - alongX(row10)) * ty;
          sum[index++] += amplitude * (front + (back - front) * tz);
        }
      }
  }

  const data = Uint8Array.from(sum, (value) => Math.max(0, Math.min(255, ((value - 0.2) / 0.6) * 255)));
  const texture = new THREE.Data3DTexture(data, size, size, size);
  texture.format = THREE.RedFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

const colorUniform = () => ({ value: new THREE.Color() });

export const skyUniforms = {
  noise: { value: createNoiseTexture() },
  offset: { value: new THREE.Vector3() }, // how far we have flown through the clouds
  sun: { value: new THREE.Vector3() },
  top: colorUniform(),
  horizon: colorUniform(),
  glow: colorUniform(),
  lit: colorUniform(),
  shade: colorUniform(),
  stars: { value: 0 },
  steps: { value: 44 },
  inverseViewProjection: { value: new THREE.Matrix4() },
};

const SKY_GLSL = /* glsl */ `
precision highp float;
precision highp sampler3D;
uniform sampler3D noise;
uniform vec3 offset, sun, top, horizon, glow, lit, shade;
uniform float stars;

// the cloud layer lies between these two heights
const float CLOUD_TOP = -3.;
const float CLOUD_BOTTOM = -9.5;

float dither(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715))));
}

vec3 skyColor(vec3 dir) {
  float height = max(dir.y, 0.);
  float toSun = max(dot(dir, sun), 0.);
  vec3 color = mix(horizon, top, 1. - exp(-height * 3.6));
  color += glow * (pow(toSun, 8.) * .2 + pow(toSun, 90.) * .45 + pow(toSun, 900.) * 1.2
    + smoothstep(.99975, .99988, toSun) * 8.);
  if (stars > 0.) {
    vec2 grid = dir.xy / (abs(dir.z) + .3) * 330.;
    float random = fract(sin(dot(floor(grid), vec2(127.1, 311.7))) * 43758.5);
    color += stars * step(.988, random) * smoothstep(.35, .0, length(fract(grid) - .5))
      * smoothstep(.02, .2, height) * fract(random * 913.);
  }
  return color;
}

float heightInLayer(vec3 p) {
  return (p.y - CLOUD_BOTTOM) / (CLOUD_TOP - CLOUD_BOTTOM);
}

// Density before fine erosion. Anything <= 0 is empty, so the finer lookups can be skipped.
float baseDensity(vec3 p) {
  vec3 q = p + offset;
  float h = heightInLayer(p);
  float shape = smoothstep(0., .25, h) * (1. - smoothstep(.25, 1., h) * .95);
  float density = texture(noise, q * vec3(.011, .02, .011)).r * .9 - .86 + shape * .42;
  if (density < -.6) return 0.;
  return density + texture(noise, q * .047).r * .6;
}

float cloudDensity(vec3 p) {
  float base = baseDensity(p);
  if (base <= 0.) return 0.;
  float erosion = 1. - texture(noise, (p + offset) * .17).r;
  return clamp(base - erosion * .2, 0., 1.);
}

// For light samples the average erosion is close enough.
float lightDensity(vec3 p) {
  return clamp(baseDensity(p) - .1, 0., 1.);
}

// March a ray through the cloud layer. Returns the colour gathered and how much sky still shows through.
vec4 marchClouds(vec3 origin, vec3 dir, vec2 pixel, int steps) {
  if (dir.y > -.004) return vec4(0., 0., 0., 1.);
  float enter = (CLOUD_TOP - origin.y) / dir.y;
  float leave = min((CLOUD_BOTTOM - origin.y) / dir.y, enter + 70.);
  if (enter > 300.) return vec4(0., 0., 0., 1.);

  float stepLength = (leave - enter) / float(steps);
  float travel = enter + stepLength * dither(pixel); // a random start hides the step pattern
  float transmittance = 1.;
  vec3 color = vec3(0.);
  float forwardGlow = pow(max(dot(dir, sun), 0.), 5.);

  for (int i = 0; i < steps; i++) {
    vec3 p = origin + dir * travel;
    float density = cloudDensity(p);
    if (density > .004) {
      float towardSun = lightDensity(p + sun * .9) + lightDensity(p + sun * 2.2) * .8;
      float light = exp(-towardSun * 4.6);
      vec3 cloud = mix(shade * (.55 + .6 * heightInLayer(p)), lit * 1.12, light)
        + glow * forwardGlow * light * .7;
      float opacity = 1. - exp(-density * stepLength * 2.6);
      color += transmittance * opacity * cloud;
      transmittance *= 1. - opacity;
      if (transmittance < .03) break;
    }
    travel += stepLength;
  }

  float fog = 1. - exp(-enter * .0085);
  vec3 fogColor = skyColor(normalize(vec3(dir.x, .012, dir.z)));
  return vec4(mix(color, fogColor * (1. - transmittance), fog), transmittance);
}
`;

const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 1., 1.);
}`;

const fullscreenQuad = (material) => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  return mesh;
};

// Clouds are rendered into a smaller texture first ...
export const cloudScene = new THREE.Scene();
cloudScene.add(
  fullscreenQuad(
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: /* glsl */ `${SKY_GLSL}
uniform mat4 inverseViewProjection;
uniform int steps;
varying vec2 vUv;
void main() {
  vec4 farPoint = inverseViewProjection * vec4(vUv * 2. - 1., 1., 1.);
  vec3 dir = normalize(farPoint.xyz / farPoint.w - cameraPosition);
  vec4 clouds = marchClouds(cameraPosition, dir, gl_FragCoord.xy, steps);
  vec3 behind = dir.y < 0.
    ? mix(shade * .75, skyColor(normalize(vec3(dir.x, .01, dir.z))), exp(dir.y * 9.))
    : skyColor(dir);
  gl_FragColor = vec4(clouds.rgb + behind * clouds.a, 1.);
}`,
    }),
  ),
);

export const cloudTarget = new THREE.WebGLRenderTarget(4, 4, {
  type: THREE.HalfFloatType,
  depthBuffer: false,
});

// ... then drawn behind the aircraft with a light blur, a little saturation and a vignette.
export const background = fullscreenQuad(
  new THREE.ShaderMaterial({
    uniforms: { image: { value: cloudTarget.texture }, texel: { value: new THREE.Vector2() } },
    depthTest: false,
    depthWrite: false,
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: /* glsl */ `
uniform sampler2D image;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec3 color = texture2D(image, vUv).rgb * .36;
  color += (texture2D(image, vUv + texel * vec2(1, 0)).rgb + texture2D(image, vUv - texel * vec2(1, 0)).rgb
    + texture2D(image, vUv + texel * vec2(0, 1)).rgb + texture2D(image, vUv - texel * vec2(0, 1)).rgb) * .16;
  color = mix(vec3(dot(color, vec3(.2126, .7152, .0722))), color, 1.16);
  color *= 1. - .3 * smoothstep(.4, .95, length(vUv - .5));
  gl_FragColor = vec4(color, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  }),
);
background.renderOrder = -10;

// The same sky wrapped around a sphere: this is what the aircraft skin reflects.
export const environmentScene = new THREE.Scene();
environmentScene.add(
  new THREE.Mesh(
    new THREE.SphereGeometry(50, 48, 32),
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`,
      fragmentShader: /* glsl */ `${SKY_GLSL}
varying vec3 vDir;
void main() {
  vec3 dir = normalize(vDir);
  vec3 sky = min(skyColor(vec3(dir.x, abs(dir.y), dir.z)), vec3(4.));
  gl_FragColor = vec4(mix(sky, mix(shade, lit, .45), smoothstep(.02, -.12, dir.y)), 1.);
}`,
    }),
  ),
);
