import * as THREE from 'three';
import { ISLAND } from './terrain';

export interface Environment {
  group: THREE.Group;
  sunLight: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  ambient: THREE.AmbientLight;
  fog: THREE.Fog;
  night: number;
  setNight(t: number): void;
  update(time: number, camera: THREE.Camera): void;
}

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const SKY_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vDir;
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform float uNight;
  uniform float uTime;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec3 dir = normalize(vDir);
    float h = clamp(dir.y, -0.2, 1.0);
    float t = smoothstep(-0.05, 0.65, h);
    vec3 col = mix(uHorizon, uTop, pow(t, 0.75));

    // sun-side warm glow in day
    vec3 sunDir = normalize(vec3(0.45, 0.55, -0.7));
    float sunAmt = pow(max(dot(dir, sunDir), 0.0), 18.0) * (1.0 - uNight);
    col += vec3(1.0, 0.86, 0.6) * sunAmt * 0.35;

    // stars on the night side
    if (dir.y > 0.02) {
      vec2 uv = vec2(atan(dir.z, dir.x) * 1.2732, asin(clamp(dir.y, -1.0, 1.0)) * 1.2732);
      vec2 cell = floor(uv * vec2(120.0, 60.0));
      float rnd = hash21(cell);
      float stars = step(0.992, rnd);
      vec2 f = fract(uv * vec2(120.0, 60.0)) - 0.5;
      float dotShape = smoothstep(0.42, 0.05, length(f));
      float twinkle = 0.55 + 0.45 * sin(uTime * (1.0 + rnd * 4.0) + rnd * 40.0);
      col += vec3(0.86, 0.94, 1.0) * stars * dotShape * twinkle * uNight * smoothstep(0.02, 0.25, dir.y);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const WATER_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  void main() {
    vec3 p = position;
    float w = sin(p.x * 0.22 + uTime * 0.8) * 0.09
            + sin(p.y * 0.31 - uTime * 0.65) * 0.08
            + sin((p.x + p.y) * 0.14 + uTime * 0.45) * 0.06;
    p.z += w;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const WATER_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vWorld;
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uFoam;
  uniform float uNight;

  void main() {
    float r = length(vWorld.xz);
    float ang = atan(vWorld.z, vWorld.x);

    // blueprint contour rings
    float rings = smoothstep(0.92, 1.0, sin(r * 1.1 - uTime * 0.9) * 0.5 + 0.5);
    // shoreline foam with wobble
    float shore = 29.2 + sin(ang * 9.0 + uTime * 0.6) * 0.35 + sin(r * 1.6 - uTime * 1.4) * 0.3;
    float foam = smoothstep(1.1, 0.0, abs(r - shore));
    float foam2 = smoothstep(0.55, 0.0, abs(r - shore - 1.35 - sin(ang * 6.0 - uTime * 0.5) * 0.25)) * 0.45;

    // sparkle glints
    float glint = smoothstep(0.97, 1.0, sin(vWorld.x * 1.7 + uTime * 0.7) * sin(vWorld.z * 1.9 - uTime * 0.55) * 0.5 + 0.5);

    vec3 col = mix(uShallow, uDeep, smoothstep(24.0, 56.0, r));
    col = mix(col, uFoam, clamp(foam + foam2, 0.0, 1.0) * 0.85);
    col += uFoam * rings * 0.16 * (1.0 - foam);
    col += vec3(0.75, 0.95, 1.0) * glint * (0.22 - 0.12 * uNight);

    // outer fade to horizon colour so the plane edge disappears
    float fade = smoothstep(70.0, 118.0, r);
    vec3 horizon = mix(vec3(0.62, 0.88, 0.94), vec3(0.02, 0.05, 0.12), uNight);
    col = mix(col, horizon, fade);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const C = (hex: string) => new THREE.Color(hex);

const DAY = {
  skyTop: C('#166a9e'),
  skyHorizon: C('#b4eff6'),
  fog: C('#9fe3ef'),
  waterDeep: C('#0c3a63'),
  waterShallow: C('#1f9fc4'),
  waterFoam: C('#e8fbff'),
  sun: C('#fff2d2'),
  hemiSky: C('#c9f3ff'),
  hemiGround: C('#28425e'),
};
const NIGHT = {
  skyTop: C('#03060f'),
  skyHorizon: C('#0d1d42'),
  fog: C('#060c1c'),
  waterDeep: C('#050f2a'),
  waterShallow: C('#0c2a5c'),
  waterFoam: C('#8fdcff'),
  sun: C('#86a8ff'),
  hemiSky: C('#233a78'),
  hemiGround: C('#0a1020'),
};

const DAY_SUN = new THREE.Vector3(38, 56, 26);
const NIGHT_SUN = new THREE.Vector3(-34, 48, -30);

export function createEnvironment(scene: THREE.Scene, glowTexture: THREE.Texture): Environment {
  const group = new THREE.Group();
  scene.add(group);

  /* sky dome */
  const skyUniforms = {
    uTop: { value: DAY.skyTop.clone() },
    uHorizon: { value: DAY.skyHorizon.clone() },
    uNight: { value: 0 },
    uTime: { value: 0 },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(190, 32, 18),
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  group.add(sky);

  /* sun + moon discs */
  const sunSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTexture, color: 0xffe7a8, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
  );
  sunSprite.position.set(74, 96, -112);
  sunSprite.scale.setScalar(44);
  group.add(sunSprite);

  const moonSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTexture, color: 0xcfe0ff, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
  );
  moonSprite.position.set(-70, 88, 96);
  moonSprite.scale.setScalar(22);
  group.add(moonSprite);

  /* water */
  const waterUniforms = {
    uTime: { value: 0 },
    uDeep: { value: DAY.waterDeep.clone() },
    uShallow: { value: DAY.waterShallow.clone() },
    uFoam: { value: DAY.waterFoam.clone() },
    uNight: { value: 0 },
  };
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(250, 250, 84, 84),
    new THREE.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      uniforms: waterUniforms,
    }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = ISLAND.seaLevel;
  water.frustumCulled = false;
  group.add(water);

  /* lights */
  const sunLight = new THREE.DirectionalLight(0xfff2d2, 2.5);
  sunLight.position.copy(DAY_SUN);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -42;
  sunLight.shadow.camera.right = 42;
  sunLight.shadow.camera.top = 42;
  sunLight.shadow.camera.bottom = -42;
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 170;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.035;
  group.add(sunLight);
  group.add(sunLight.target);

  const hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, 1.15);
  group.add(hemi);
  const ambient = new THREE.AmbientLight(0xffffff, 0.22);
  group.add(ambient);

  const fog = new THREE.Fog(DAY.fog.clone().getHex(), 58, 185);
  scene.fog = fog;
  scene.background = DAY.skyHorizon.clone();

  const env: Environment = {
    group,
    sunLight,
    hemi,
    ambient,
    fog,
    night: 0,
    setNight(t: number) {
      env.night = t;
      skyUniforms.uNight.value = t;
      skyUniforms.uTop.value.copy(DAY.skyTop).lerp(NIGHT.skyTop, t);
      skyUniforms.uHorizon.value.copy(DAY.skyHorizon).lerp(NIGHT.skyHorizon, t);
      waterUniforms.uNight.value = t;
      waterUniforms.uDeep.value.copy(DAY.waterDeep).lerp(NIGHT.waterDeep, t);
      waterUniforms.uShallow.value.copy(DAY.waterShallow).lerp(NIGHT.waterShallow, t);
      waterUniforms.uFoam.value.copy(DAY.waterFoam).lerp(NIGHT.waterFoam, t);
      fog.color.copy(DAY.fog).lerp(NIGHT.fog, t);
      scene.background = fog.color;

      sunLight.color.copy(DAY.sun).lerp(NIGHT.sun, t);
      sunLight.intensity = THREE.MathUtils.lerp(2.5, 0.75, t);
      sunLight.position.copy(DAY_SUN).lerp(NIGHT_SUN, t);
      hemi.color.copy(DAY.hemiSky).lerp(NIGHT.hemiSky, t);
      hemi.groundColor.copy(DAY.hemiGround).lerp(NIGHT.hemiGround, t);
      hemi.intensity = THREE.MathUtils.lerp(1.15, 0.55, t);
      ambient.intensity = THREE.MathUtils.lerp(0.22, 0.16, t);

      (sunSprite.material as THREE.SpriteMaterial).opacity = 1 - t;
      (moonSprite.material as THREE.SpriteMaterial).opacity = 0.25 + t * 0.75;
    },
    update(time: number, camera: THREE.Camera) {
      skyUniforms.uTime.value = time;
      waterUniforms.uTime.value = time;
      sky.position.set(camera.position.x, 0, camera.position.z);
      sunLight.target.position.set(0, 0, 0);
    },
  };

  env.setNight(0);
  return env;
}
