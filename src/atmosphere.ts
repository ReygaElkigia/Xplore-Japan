import { Cartesian3, Material, Matrix4, PostProcessStage, type Scene, Transforms } from "cesium";
import { SKY } from "./shaders";

const NOISE = /* glsl */ `
float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
`;

/** Last step of every frame on foot: air, clouds, contact shadows and colour. */
const LOOK = /* glsl */ `
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform vec3 east;
uniform vec3 north;
uniform vec3 up;
uniform float time;
uniform float detail;
in vec2 v_textureCoordinates;
${SKY}
${NOISE}
float cloudCover(vec2 p) {
  float sum = 0.0, size = 0.5;
  for (int i = 0; i < 5; i++) { sum += size * noise2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; size *= 0.5; }
  return sum;
}
vec3 eyeAt(vec2 uv) {
  // Takes the depth as stored, on Cesium's logarithmic scale.
  vec4 p = czm_windowToEyeCoordinates(uv * czm_viewport.zw, texture(depthTexture, uv).r);
  return p.xyz / p.w;
}
void main() {
  vec2 uv = v_textureCoordinates;
  vec2 pixel = 1.0 / czm_viewport.zw;
  vec3 color = texture(colorTexture, uv).rgb;
  // Sharpens a little, but never beyond the range of the pixels next to it.
  vec3 a = texture(colorTexture, uv + vec2(pixel.x, 0.0)).rgb, b = texture(colorTexture, uv - vec2(pixel.x, 0.0)).rgb;
  vec3 c = texture(colorTexture, uv + vec2(0.0, pixel.y)).rgb, d = texture(colorTexture, uv - vec2(0.0, pixel.y)).rgb;
  vec3 low = min(color, min(min(a, b), min(c, d))), high = max(color, max(max(a, b), max(c, d)));
  color = clamp(color + (color * 4.0 - a - b - c - d) * 0.15, low, high);

  vec4 far = czm_inverseProjection * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 ray = normalize((czm_inverseView * vec4(normalize(far.xyz / far.w), 0.0)).xyz);
  float height = dot(ray, up);
  float toSun = max(dot(ray, czm_sunDirectionWC), 0.0);
  vec3 haze = mix(vec3(0.70, 0.79, 0.88), vec3(1.0, 0.93, 0.80), pow(toSun, 6.0) * 0.6);

  if (texture(depthTexture, uv).r >= 1.0) {
    vec3 sky = pow(skyLight(max(height, 0.0)), vec3(0.4545));
    sky = mix(sky, haze, pow(1.0 - clamp(height, 0.0, 1.0), 9.0) * 0.8);
    sky += vec3(1.0, 0.85, 0.6) * (pow(toSun, 90.0) * 0.28 + smoothstep(0.99985, 0.99995, toSun));
    if (height > 0.02) {
      vec2 p = vec2(dot(ray, east), dot(ray, north)) / (height + 0.12) * 1.3 + vec2(time * 0.004, 3.0);
      float cover = cloudCover(p);
      float cloud = smoothstep(0.50, 0.78, cover) * smoothstep(0.02, 0.22, height);
      float shaded = smoothstep(0.55, 0.95, cloudCover(p + 0.12));
      sky = mix(sky, mix(vec3(0.99, 0.98, 0.96), vec3(0.74, 0.78, 0.84), shaded), cloud * 0.88);
    }
    color = sky;
  } else {
    vec3 eye = eyeAt(uv);
    float range = length(eye);
    if (detail > 0.5 && range < 90.0) {
      // Darkens corners and the foot of walls, where less of the sky is visible.
      vec3 normal = normalize(cross(dFdx(eye), dFdy(eye)));
      float reach = 1.1 / max(-eye.z, 0.6) * czm_projection[1][1] * 0.5;
      float turn = hash2(gl_FragCoord.xy) * 6.283;
      float hidden = 0.0;
      for (int i = 0; i < 8; i++) {
        float angle = turn + float(i) * 2.4;
        vec2 offset = vec2(cos(angle), sin(angle)) * reach * (float(i) + 0.6) / 8.0;
        offset.x *= czm_viewport.w / czm_viewport.z;
        vec3 to = eyeAt(uv + offset) - eye;
        float l = length(to);
        hidden += max(dot(normal, to) / (l + 1e-3) - 0.12, 0.0) * (1.0 - smoothstep(0.8, 1.9, l));
      }
      color *= 1.0 - min(hidden / 8.0 * 1.5, 0.6) * (1.0 - smoothstep(50.0, 90.0, range));
    }
    // Air between you and the city: farther away is paler and bluer.
    float air = 1.0 - exp(-max(range - 40.0, 0.0) * 0.00042);
    color = mix(color, haze, air * 0.92);
  }
  color = mix(color, color * color * (3.0 - 2.0 * color), 0.35);
  float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(grey), color, 1.10);
  // Hides the steps in smooth gradients such as the sky.
  color += (hash2(gl_FragCoord.xy + 7.0) - 0.5) / 255.0;
  out_FragColor = vec4(color, 1.0);
}
`;

/** Asphalt up close: the aerial photos have one pixel for every 12 centimetres. */
const GROUND = /* glsl */ `
uniform vec3 east;
uniform vec3 north;
uniform vec3 offset;
${NOISE}
czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material material = czm_getDefaultMaterial(materialInput);
  vec3 world = czm_inverseViewRotation * -materialInput.positionToEyeEC;
  float range = length(world);
  vec2 p = vec2(dot(world, east), dot(world, north)) + offset.xy;
  float grain = 0.0;
  grain += (noise2(p * 0.9) + noise2(p * 2.3) - 1.0) * 0.30 * (1.0 - smoothstep(30.0, 120.0, range));
  grain += (noise2(p * 11.0) - 0.5) * 0.42 * (1.0 - smoothstep(8.0, 32.0, range));
  grain += (noise2(p * 55.0) - 0.5) * 0.60 * (1.0 - smoothstep(3.0, 11.0, range));
  grain += (hash2(floor(p * 160.0)) - 0.5) * 0.40 * (1.0 - smoothstep(1.5, 4.5, range));
  material.diffuse = vec3(step(0.0, grain));
  material.alpha = min(abs(grain) * 0.42, 0.5);
  return material;
}
`;

/** Daylight, air and ground detail for the view on foot. */
export class Atmosphere {
  private readonly east = new Cartesian3(1, 0, 0);
  private readonly north = new Cartesian3(0, 1, 0);
  private readonly up = new Cartesian3(0, 0, 1);
  private readonly origin = new Cartesian3();
  private readonly look: PostProcessStage;
  private readonly ground: Material;
  /** Contact shadows: the first thing to go on a slow graphics chip. */
  detail = true;
  private sunShadows = true;

  constructor(private readonly scene: Scene) {
    const { east, north, up } = this;
    this.look = new PostProcessStage({
      fragmentShader: LOOK,
      uniforms: {
        east: () => east,
        north: () => north,
        up: () => up,
        time: () => performance.now() / 1000,
        detail: () => (this.detail ? 1 : 0),
      },
    });
    this.look.enabled = false;
    scene.postProcessStages.add(this.look);
    this.ground = new Material({
      fabric: { type: "XploreGround", uniforms: { east, north, offset: new Cartesian3() }, source: GROUND },
      translucent: false,
    });
  }

  /** Sets everything up around the place where the player arrives. */
  enter(at: Cartesian3): void {
    const { scene, east, north, up } = this;
    const frame = Transforms.eastNorthUpToFixedFrame(at);
    Matrix4.multiplyByPointAsVector(frame, Cartesian3.UNIT_X, east);
    Matrix4.multiplyByPointAsVector(frame, Cartesian3.UNIT_Y, north);
    Matrix4.multiplyByPointAsVector(frame, Cartesian3.UNIT_Z, up);
    Cartesian3.clone(at, this.origin);
    this.look.enabled = true;
    scene.globe.material = this.ground;
    scene.shadowMap.enabled = this.sunShadows;
  }

  set shadows(on: boolean) {
    this.sunShadows = on;
    this.scene.shadowMap.enabled = on && this.look.enabled;
  }

  exit(): void {
    this.look.enabled = false;
    this.scene.globe.material = undefined;
    this.scene.shadowMap.enabled = false;
  }

  private readonly moved = new Cartesian3();
  update(): void {
    if (!this.look.enabled) return;
    // Measured from where the player arrived, because numbers the size of the
    // Earth are too coarse for grains of asphalt.
    Cartesian3.subtract(this.scene.camera.positionWC, this.origin, this.moved);
    const { offset } = this.ground.uniforms as { offset: Cartesian3 };
    offset.x = Cartesian3.dot(this.moved, this.east);
    offset.y = Cartesian3.dot(this.moved, this.north);
  }
}
