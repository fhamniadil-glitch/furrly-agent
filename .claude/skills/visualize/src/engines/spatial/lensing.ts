// A black hole that bends the light around it. Every pixel follows one light ray
// backwards from the viewer, through the space around a still, uncharged black
// hole, to the gas or the sky it came from. Distances are in horizon radii.
import * as THREE from "three";

type Vec3 = [number, number, number];

/** Rays aimed closer than this to the centre fall in: half the square root of 27. */
export const CATCH = Math.sqrt(27) / 2;
const COLUMNS = 1024, ROWS = 512, FARTHEST = 20, SWEEP = 3 * Math.PI;
const LOW = Math.cbrt(-CATCH), SPAN = Math.cbrt(FARTHEST - CATCH) - LOW;

/** Follow one ray that would pass `aim` from the centre if it flew straight.
 *  `take` gets the angle swept so far and one over the distance. */
export function traceLight(aim: number, take: (angle: number, inverse: number) => void, step = 0.004, sweep = 6 * Math.PI): { caught: boolean; turned: number } {
  const pull = (u: number): number => u * (1.5 * u - 1);
  let u = 0, v = 1 / Math.max(aim, 1e-3), angle = 0;
  take(0, 0);
  while (angle < sweep) {
    // Shorter steps where the ray falls steeply, so none jumps past the edge.
    const h = Math.min(step, 0.02 / Math.abs(v || 1));
    const a = pull(u), v2 = v + (h * a) / 2, a2 = pull(u + (h * v) / 2), v3 = v + (h * a2) / 2, a3 = pull(u + (h * v2) / 2), v4 = v + h * a3, a4 = pull(u + h * v3);
    const next = u + (h * (v + 2 * v2 + 2 * v3 + v4)) / 6;
    v += (h * (a + 2 * a2 + 2 * a3 + a4)) / 6;
    if (next <= 0) return { caught: false, turned: angle + (h * u) / (u - next) - Math.PI };
    angle += h; u = next;
    take(angle, Math.min(1, u));
    if (u >= 1) return { caught: true, turned: Infinity };
  }
  return { caught: false, turned: Infinity };
}

/** The path as points in a plane. The ray arrives from the left, `aim` above the centre. */
export function lightPath(aim: number, reach: number, bend = true): { points: [number, number][]; caught: boolean } {
  const points: [number, number][] = [];
  if (!bend) {
    const caught = Math.abs(aim) < 1, end = caught ? -Math.sqrt(1 - aim * aim) : reach;
    return { points: [[-reach, aim], [end, aim]], caught };
  }
  const side = Math.sign(aim) || 1;
  const { caught } = traceLight(Math.abs(aim), (angle, u) => {
    if (u * reach >= 1) points.push([-Math.cos(angle) / u, (side * Math.sin(angle)) / u]);
  });
  return { points, caught };
}

let table: THREE.DataTexture | null = null;
function pathTable(): THREE.DataTexture {
  if (table) return table;
  const data = new Uint16Array(COLUMNS * ROWS), one = THREE.DataUtils.toHalfFloat(1);
  for (let i = 0; i < COLUMNS; i++) {
    const c = LOW + (SPAN * i) / (COLUMNS - 1), aim = Math.max(0.002, CATCH + c * c * c);
    let row = 0, lastAngle = 0, lastU = 0;
    const { caught } = traceLight(aim, (angle, u) => {
      for (; row < ROWS && (row * SWEEP) / (ROWS - 1) <= angle; row++) {
        const t = angle > lastAngle ? ((row * SWEEP) / (ROWS - 1) - lastAngle) / (angle - lastAngle) : 0;
        data[row * COLUMNS + i] = THREE.DataUtils.toHalfFloat(lastU + (u - lastU) * t);
      }
      lastAngle = angle; lastU = u;
    }, 0.012, SWEEP);
    if (caught) for (; row < ROWS; row++) data[row * COLUMNS + i] = one;
  }
  table = new THREE.DataTexture(data, COLUMNS, ROWS, THREE.RedFormat, THREE.HalfFloatType);
  table.minFilter = table.magFilter = THREE.LinearFilter;
  table.needsUpdate = true;
  return table;
}

const vertexShader = `
varying vec3 vPoint;
varying vec2 vPage;
void main() {
  vPage = position.xy;
  vec4 p = projectionMatrixInverse * vec4(position.xy, 0., 1.);
  vPoint = (cameraWorld * vec4(p.xyz / p.w, 1.)).xyz;
  gl_Position = vec4(position.xy, .999, 1.);
}`.replace("varying", "uniform mat4 projectionMatrixInverse, cameraWorld;\nvarying");

const fragmentShader = `
uniform sampler2D paths;
uniform vec3 center, axis, right, up, forward, rival, farColor, markColor, inkColor;
uniform float size, bend, gas, clock, night, inner, outer, farSide, edgeMark, shadowMark, hasRival, zoom;
varying vec3 vPoint;
varying vec2 vPage;
const float PI = 3.14159265, CATCH = ${CATCH.toFixed(7)};
float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + 1.), f.x), f.y), f.z);
}
float inverseDistance(float aim, float angle) {
  float t = aim - CATCH, c = sign(t) * pow(abs(t), 1. / 3.);
  vec2 at = vec2((c - (${LOW.toFixed(7)})) / ${SPAN.toFixed(7)}, angle / ${SWEEP.toFixed(7)});
  return texture2D(paths, (at * vec2(${COLUMNS - 1}., ${ROWS - 1}.) + .5) / vec2(${COLUMNS}., ${ROWS}.)).r;
}
// How far a passing ray turns, in radians.
float turned(float aim) {
  float x = CATCH / max(aim, CATCH * 1.0005);
  return -log(1. - x) + x * (-.2302 + x * (-.1795 + x * (.3673 - .35 * x)));
}
float streaks(float r, float a, float seed) {
  vec2 z = vec2(cos(a), sin(a));
  float w = noise(vec3(z * 2.2, r * .8 + seed)), x = r + .22 * w;
  return .34 * noise(vec3(z * 1.6, x * 3.1 + seed)) + .3 * noise(vec3(z * 2.6 + 7., x * 8.)) + .22 * noise(vec3(z * 4.5, x * 19. + seed)) + .14 * noise(vec3(z * 9., x * 41.));
}
// Gas crossed at this angle along the ray. Near side first, then the far images.
vec4 disk(vec3 e, float aim, float angle, float passed) {
  float curved = inverseDistance(aim, angle);
  // A ray that has fallen in never comes round again, however little the light bends.
  if (passed > .5 && curved > .99) return vec4(0.);
  float u = mix(passed > .5 ? 0. : max(0., sin(angle)) / aim, curved, bend);
  if (u < 1. / outer || u > 1. / (inner * .97)) return vec4(0.);
  float r = 1. / u;
  vec3 toward = cos(angle) * -forward + sin(angle) * e;
  vec3 a0 = normalize(cross(axis, abs(axis.x) < .8 ? vec3(1,0,0) : vec3(0,0,1))), a1 = cross(axis, a0);
  float a = atan(dot(toward, a1), dot(toward, a0)), rate = pow(inner / r, 1.5);
  // Gas closer in circles faster. Two copies fade in turn, so it never winds up.
  float t1 = fract(clock / 9.), t2 = fract(clock / 9. + .5), k = abs(1. - 2. * t1);
  float s = mix(streaks(r, a - t1 * 9. * rate, 3.), streaks(r, a - t2 * 9. * rate, 11.), k);
  // Light from gas moving towards the viewer is brighter and bluer.
  float spin = sqrt(.5 / (r * r * r)) * dot(cross(e, forward), axis) * aim * bend;
  float shift = sqrt(max(.05, 1. - 1.5 / r)) / (1. + spin);
  float heat = pow(inner / r, .9) * shift * 1.32, body = smoothstep(.22, .78, s);
  float power = pow(shift * 1.25, 3.) * pow(inner / r, 1.7) * (.25 + 1.9 * body * body);
  vec3 tint = mix(vec3(1., .16, .025), vec3(1., .47, .13), smoothstep(.3, .75, heat));
  tint = mix(tint, vec3(1., .83, .6), smoothstep(.7, 1.25, heat));
  float back = smoothstep(.02, .3, -cos(angle)) * (1. - passed) * farSide;
  tint = mix(tint, farColor, back * .88);
  power = mix(power, power * 1.2 + .35 * body, back);
  float edge = smoothstep(inner * .97, inner * 1.06, r) * (1. - smoothstep(outer * .68, outer, r));
  if (night < .5) {
    // On paper, bright gas reads as deep colour instead of white light.
    vec3 ink = mix(vec3(.3, .035, .01), mix(vec3(.86, .2, .02), vec3(1., .5, .1), smoothstep(.55, 1.3, heat)), clamp(power * .55, 0., 1.));
    return vec4(mix(ink, farColor * .55, back * .85), clamp(edge * (.55 + .6 * body), 0., 1.) * gas);
  }
  return vec4(tint * power * 2.7, clamp(edge * (.35 + .75 * body), 0., 1.) * gas);
}
float ring(float d, float w) { float px = fwidth(d); return 1. - smoothstep(w * px, (w + 1.) * px, abs(d)); }
vec4 over(vec4 front, vec4 behind) { return front + (1. - front.a) * behind; }
vec4 flat_(vec4 c) { return vec4(c.rgb * c.a, c.a); }
void main() {
  if (hasRival > .5 && distance(vPoint - forward * dot(vPoint, forward), rival - forward * dot(rival, forward)) < distance(vPoint - forward * dot(vPoint, forward), center - forward * dot(center, forward))) discard;
  vec3 rel = (vPoint - center) / size;
  vec2 q = vec2(dot(rel, right), dot(rel, up));
  float aim = max(length(q), 1e-3), px = fwidth(aim), hole = mix(1., CATCH, bend);
  vec3 e = (right * q.x + up * q.y) / aim;
  // Sky: points of light and thin cloud on a far wall, seen along the bent ray.
  float turn = turned(aim) * bend;
  vec2 at = q * size * zoom - q / aim * 5. * turn, home = vec2(dot(center, right), dot(center, up));
  if (hasRival > .5) {
    // Both holes bend the same sky, so the two halves of the picture meet without a seam.
    vec2 other = vec2(dot(vPoint - rival, right), dot(vPoint - rival, up));
    at += home * zoom - normalize(other) * 5. * turned(length(other) / size);
  }
  at += vec2(atan(forward.x, -forward.z), asin(clamp(forward.y, -1., 1.))) * 9.;
  vec4 sky = vec4(0.);
  for (int i = 0; i < 3; i++) {
    float cell = i == 0 ? .62 : i == 1 ? .34 : .2;
    vec2 g = at / cell, id = floor(g), f = fract(g) - .5;
    float h = hash(vec3(id, float(i) * 17. + 3.)), h2 = hash(vec3(id, float(i) * 17. + 9.));
    vec2 spot = vec2(h2, fract(h2 * 57.)) - .5;
    float d = length(f - spot * .7) * cell, big = mix(.006, .017, pow(fract(h * 91.), 6.));
    float star = step(.8, h) * exp(-d * d / (big * big)) * mix(.35, 1., fract(h * 33.));
    vec3 hue = mix(vec3(.65, .78, 1.), vec3(1., .85, .68), fract(h * 71.));
    sky += night > .5 ? vec4(hue * star * 1.5, star) : vec4(inkColor * star * .75, star * .75);
  }
  if (night > .5) {
    float cloud = noise(vec3(at * .55, 2.)) * .6 + noise(vec3(at * 1.3, 5.)) * .3 + noise(vec3(at * 3.1, 8.)) * .14;
    sky.rgb += (vec3(.035, .05, .13) * smoothstep(.3, .95, cloud) + vec3(.05, .02, .05) * smoothstep(.35, 1., noise(vec3(at * .5 + 9., 1.)) * .7 + .3 * noise(vec3(at * 1.7, 4.)))) * .4;
  }
  // Words sit over the left side and along the top and bottom, so the sky is quieter there.
  sky *= mix(.3, 1., smoothstep(-.98, -.4, vPage.x)) * mix(.45, 1., smoothstep(1., .74, vPage.y)) * mix(.4, 1., smoothstep(-1., -.6, vPage.y));
  float inside = 1. - smoothstep(hole - px, hole + px, aim);
  vec4 color = mix(sky, vec4(0., 0., 0., 1.), inside);
  float look = dot(forward, axis), angle = atan(look, dot(e, axis));
  if (angle < 0.) angle += PI;
  if (gas > .001) {
    // The thin bright ring is light that circled the hole before it left.
    float halo = exp(-abs(aim - CATCH) * 34.) * bend * gas;
    color = over((night > .5 ? vec4(vec3(1., .62, .3) * halo * 1.5, halo * .8) : vec4(.9, .35, .06, 1.) * halo), color);
    if (bend > .01) {
      vec4 third = flat_(disk(e, aim, angle + 2. * PI, 1.)); third *= bend; color = over(third, color);
      vec4 second = flat_(disk(e, aim, angle + PI, 1.)); second *= bend; color = over(second, color);
    }
    color = over(flat_(disk(e, aim, angle, 0.)), color);
    float glow = gas * bend * (.05 * exp(-abs(aim - CATCH) * .9) + .05 * exp(-abs(dot(e, axis) * aim) * 1.3) * exp(-aim * .22));
    color.rgb += vec3(1., .42, .14) * glow * (night > .5 ? 1. - inside : 0.);
  }
  float rim = ring(aim - 1., 1.1) * edgeMark, brim = ring(aim - CATCH, 1.1) * shadowMark * step(.42, fract(atan(q.y, q.x) * 9.));
  color = over(vec4(vec3(1.4) * rim, rim), color);
  color = over(vec4(markColor * brim * 1.6, brim), color);
  gl_FragColor = color;
}`;

export interface BlackHole {
  mesh: THREE.Mesh;
  /** An unseen sheet as big as the picture of the hole. Add it to a registered part, so the page
   *  can keep the hole clear of its panels. The picture itself fills the whole screen. */
  extent: THREE.Mesh;
  /** Everything eases, except the first call. Leave a value out to keep it. */
  update(dt: number, state: BlackHoleState): void;
  /** Where a point `up` radii above the centre, on the viewer's screen, lies in space. */
  onScreen(across: number, up: number, camera: THREE.Camera): THREE.Vector3;
}
export interface BlackHoleState {
  /** Drawn length of one horizon radius. */
  size?: number; center?: Vec3;
  /** 1 bends light as in life. 0 lets it fly straight. */
  bend?: number;
  /** How much of the glowing gas is there, 0 to 1. */
  gas?: number;
  /** Tint the far half of the disk, draw the true edge, draw the edge of the shadow. */
  farSide?: number; edgeMark?: number; shadowMark?: number;
  night?: boolean;
  /** Pass it so `extent` is right even on a frame that is not drawn. */
  camera?: THREE.Camera;
  /** Share the screen with another black hole: each takes the half nearest to it. */
  rival?: Vec3 | null;
}

/** Fills the background of a stage with parallel view lines, the default. Other parts draw over it. */
export function blackHole(opts: { axis?: Vec3; inner?: number; outer?: number; mark?: number; far?: number } = {}): BlackHole {
  const color = (hex: number): THREE.Color => new THREE.Color(hex);
  const value = {
    paths: pathTable(), center: new THREE.Vector3(), axis: new THREE.Vector3(...(opts.axis ?? [0, 1, 0])).normalize(), right: new THREE.Vector3(), up: new THREE.Vector3(), forward: new THREE.Vector3(), rival: new THREE.Vector3(),
    farColor: color(opts.far ?? 0x4f8dff), markColor: color(opts.mark ?? 0xff5a3c), inkColor: color(0x3a4152), cameraWorld: new THREE.Matrix4(), projectionMatrixInverse: new THREE.Matrix4(),
    size: 1, bend: 1, gas: 1, clock: 0, night: 1, inner: opts.inner ?? 3, outer: opts.outer ?? 7.5, farSide: 0, edgeMark: 0, shadowMark: 0, hasRival: 0, zoom: 1,
  };
  const uniforms = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, { value: v }])) as { [K in keyof typeof value]: { value: (typeof value)[K] } };
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false,
    // Colours already carry their own cover. Not "transparent", so it is drawn first, behind solid parts.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false; mesh.renderOrder = -100;
  const extent = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ visible: false }));
  const face = (camera: THREE.Camera): void => {
    camera.matrixWorld.extractBasis(value.right, value.up, value.forward);
    value.forward.negate();
    // Dimmed gas is still as wide as bright gas.
    const wide = Math.max(2 * CATCH, 2.06 * value.outer * Math.min(1, uniforms.gas.value * 2)), tall = Math.min(wide, 9.2), s = uniforms.size.value;
    extent.quaternion.copy(camera.quaternion);
    extent.scale.set(wide * s, tall * s, 1);
    // The arch reaches higher than the loop below.
    extent.position.copy(value.center).addScaledVector(value.up, tall < wide ? 0.42 * s : 0);
    extent.parent?.worldToLocal(extent.position);
    // Stars keep their size and spacing on the page when the camera zooms.
    uniforms.zoom.value = (camera as THREE.OrthographicCamera).zoom || 1;
    value.cameraWorld.copy(camera.matrixWorld); value.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  };
  mesh.onBeforeRender = (_r, _s, camera) => face(camera);
  let begun = false;
  const eased = ["size", "bend", "gas", "farSide", "edgeMark", "shadowMark"] as const;
  return {
    mesh, extent,
    update(dt, state) {
      const k = begun ? 1 - Math.exp(-Math.max(0, dt) * 4.5) : 1;
      for (const id of eased) if (state[id] !== undefined) uniforms[id].value += (state[id] - uniforms[id].value) * k;
      if (state.center) value.center.set(...state.center);
      if (state.night !== undefined) uniforms.night.value = state.night ? 1 : 0;
      if (state.rival !== undefined) { uniforms.hasRival.value = state.rival ? 1 : 0; if (state.rival) value.rival.set(...state.rival); }
      uniforms.clock.value += Math.max(0, dt);
      if (state.camera) face(state.camera);
      begun = true;
    },
    onScreen(across, up, camera) {
      const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3();
      camera.matrixWorld.extractBasis(x, y, z);
      const s = uniforms.size.value;
      return value.center.clone().addScaledVector(x, across * s).addScaledVector(y, up * s);
    },
  };
}

/** A beam that can take a new path every frame, with pulses that run along it. */
export function lightBeam(opts: { color: number; width: number; points?: number; glow?: number; pulses?: number }): { mesh: THREE.Group; draw(points: readonly [number, number][], dt?: number): void } {
  const n = opts.points ?? 160, sides = 8, mesh = new THREE.Group();
  const geometry = new THREE.BufferGeometry(), position = new THREE.BufferAttribute(new Float32Array(n * sides * 3), 3), normal = new THREE.BufferAttribute(new Float32Array(n * sides * 3), 3), index: number[] = [];
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < sides; j++) { const a = i * sides + j, b = i * sides + ((j + 1) % sides); index.push(a, b, a + sides, b, b + sides, a + sides); }
  geometry.setAttribute("position", position); geometry.setAttribute("normal", normal); geometry.setIndex(index);
  const material = new THREE.MeshStandardMaterial({ color: opts.color, emissive: opts.color, emissiveIntensity: opts.glow ?? 0.8, roughness: 0.6 });
  const tube = new THREE.Mesh(geometry, material);
  tube.frustumCulled = false; mesh.add(tube);
  const beads = Array.from({ length: opts.pulses ?? 0 }, () => { const b = new THREE.Mesh(new THREE.SphereGeometry(opts.width * 2.1, 14, 10), material); mesh.add(b); return b; });
  let run = 0;
  return {
    mesh,
    draw(points, dt = 0) {
      const along = [0];
      for (let i = 1; i < points.length; i++) along.push(along[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]));
      const total = along.at(-1) ?? 0;
      let k = 0;
      const at = (d: number): [number, number, number, number] => {
        while (k > 0 && along[k]! > d) k--;
        while (k < points.length - 2 && along[k + 1]! < d) k++;
        const p = points[k]!, q = points[k + 1] ?? p, span = (along[k + 1] ?? 0) - along[k]! || 1, t = (d - along[k]!) / span, len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, (q[0] - p[0]) / len, (q[1] - p[1]) / len];
      };
      for (let i = 0; i < n; i++) {
        const [x, y, tx, ty] = at((total * i) / (n - 1));
        for (let j = 0; j < sides; j++) {
          const a = (j / sides) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a);
          normal.setXYZ(i * sides + j, -ty * c, tx * c, s);
          position.setXYZ(i * sides + j, x - ty * c * opts.width, y + tx * c * opts.width, s * opts.width);
        }
      }
      position.needsUpdate = normal.needsUpdate = true;
      run += dt * 2.2;
      beads.forEach((bead, i) => { const [x, y] = at((run + (i * total) / beads.length) % Math.max(total, 1e-6)); bead.position.set(x, y, 0); });
    },
  };
}
