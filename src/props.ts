import {
  AdditiveBlending, BufferGeometry, Color, DataTexture, DoubleSide, Float32BufferAttribute,
  Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  RepeatWrapping, ShaderMaterial, Vector3, type Material,
} from "three";
import type { Kind } from "./land";

type Height = (x: number, z: number) => number;
const tau = Math.PI * 2;
const point = (x: number, y: number, z: number) => new Vector3(x, y, z);
const white = new Color(0xffffff);

function randomStream(seed: number) {
  return (min = 0, max = 1) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return min + (max - min) * seed / 4294967296;
  };
}

// World-space vertices keep dissimilar objects together in a single draw per material.
class Batch {
  positions: number[] = [];
  colors: number[] = [];
  indices: number[] = [];

  vertex(p: Vector3, c: Color, light = 1, alpha = 1) {
    this.colors.push(c.r * light, c.g * light, c.b * light, alpha);
    return this.positions.push(p.x, p.y, p.z) / 3 - 1;
  }

  quad(a: number, b: number, c: number, d: number) {
    this.indices.push(a, b, c, a, c, d);
  }

  bridge(lower: number[], upper: number[]) {
    for (let i = 0; i < lower.length; i++) {
      const j = (i + 1) % lower.length;
      this.quad(lower[i], upper[i], upper[j], lower[j]);
    }
  }

  tube(a: Vector3, b: Vector3, radius: number, end: number, color: Color, sides = 7) {
    const axis = b.clone().sub(a).normalize();
    const u = (Math.abs(axis.x) > .9 ? point(0, 1, 0) : point(1, 0, 0)).cross(axis).normalize();
    const v = u.clone().cross(axis);
    const ring = (p: Vector3, r: number, light: number) => Array.from({ length: sides }, (_, i) => {
      const angle = tau * i / sides;
      return this.vertex(p.clone().addScaledVector(u, r * Math.cos(angle))
        .addScaledVector(v, r * Math.sin(angle)), color, light);
    });
    const lower = ring(a, radius, .65);
    const upper = ring(b, end, 1);
    this.bridge(lower, upper);
    for (let i = 2; i < sides; i++) this.indices.push(upper[0], upper[i], upper[i - 1]);
  }

  build(group: Group, name: string, material: Material) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 4));
    geometry.setIndex(this.indices);
    if (material instanceof MeshStandardMaterial) geometry.computeVertexNormals();
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    group.add(mesh);
    return geometry;
  }
}

// A tile of mineral flecks is shared by all stones. UVs are projected in metres.
function stoneTexture() {
  const random = randomStream(462);
  const pixels = new Uint8Array(128 * 128 * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    const value = random(112, 255);
    pixels.set([value, value, value, 255], i);
  }
  const texture = new DataTexture(pixels, 128, 128);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

type Contact = (x: number, z: number, rx: number, rz: number, strength: number) => void;

function stones(kind: Kind, compact: boolean, height: Height, contact: Contact, group: Group) {
  const random = randomStream(49372);
  const rock = new Batch();
  const powder = new Batch();
  const snow = kind === "snow";
  const colors = kind === "sand" ? [0x8f6145, 0xc4966b, 0xb68961, 0x875e4b]
    : snow ? [0x3b434c, 0x635c59, 0x535a62] : [0x564839, 0x635b50, 0x3f3c34];
  const ice = new Color(0xdce7ef);

  function pebble(x: number, z: number, size: number) {
    const y = height(x, z) - (snow ? .008 + size * .21 : 0);
    const c = new Color(colors[Math.floor(random(0, colors.length))]);
    const rz = size * random(.58, 1.24);
    const h = size * random(.4, .96);
    const sides = size > .08 ? 12 : 7;
    const phase = random(0, tau);
    const slope = random(-.25, .25);
    const edge = Array.from({ length: sides }, (_, i) => {
      const a = i * tau / sides + phase;
      const r = random(.83, 1.1) * (1 + .13 * Math.cos(a * 3 + phase));
      return point(size * r * Math.cos(a), h * (random(-.13, .13) + slope * Math.sin(a)), rz * r * Math.sin(a));
    });
    function layer(batch: Batch, color: Color, levels: number[][]) {
      let previous: number[] = [];
      for (const [level, radius, shade] of levels) {
        const ring = edge.map(v => {
          const r = radius * random(.94, 1.06);
          return batch.vertex(point(x + v.x * r, y + level * h + v.y * r, z + v.z * r),
            color, shade * random(.83, 1.1));
        });
        if (previous.length) batch.bridge(previous, ring);
        previous = ring;
      }
      const peak = batch.vertex(point(x, y + h * (batch === rock ? 1 : 1.22), z), color);
      previous.forEach((id, i) => batch.indices.push(id, peak, previous[(i + 1) % sides]));
    }
    layer(rock, c, [[-.42, .84, .25], [.21, 1, .64], [.85, .69, 1.1]]);
    if (snow && size > .05) {
      layer(powder, ice, [[.41, .74, .42], [.57, .98, .76], [1.04, .77, 1]]);
    }
    contact(x, z, size * 1.8, rz * 1.8, .61);
  }

  for (let i = 0; i < (compact ? 16 : 24); i++) {
    const near = i < 9;
    const angle = [ -1.48, -.39, 2.7 ][i] ?? random(0, tau);
    const distance = near ? random(1.36, 3.8) : random(6.9, 12);
    const x = Math.cos(angle) * distance;
    const z = Math.sin(angle) * distance;
    const scale = near ? random(.045, .14) : random(.13, snow ? .69 : .37);
    for (let j = 0; j < (compact ? 6 : 9); j++) {
      const size = scale * (j === 0 ? 1 : random(.08, .68) ** 1.25);
      const px = x + random(-2, 2) * scale;
      const pz = z + random(-1.5, 1.5) * scale;
      if (Math.hypot(px, pz) < .81 + size * 2.4 || Math.abs(pz) < .44 + size * 1.7) continue;
      pebble(px, pz, size);
    }
  }
  const map = stoneTexture();
  const geometry = rock.build(group, "Weathered stone", new MeshStandardMaterial({
    vertexColors: true, roughness: kind === "mud" ? .33 : .89, map, bumpMap: map, bumpScale: .32,
  }));
  const uv = [];
  for (let i = 0; i < rock.positions.length; i += 3) {
    const y = rock.positions[i + 1];
    uv.push((rock.positions[i] + .5 * y) * 3.8, (rock.positions[i + 2] - .7 * y) * 3.8);
  }
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  if (snow) powder.build(group, "Snowcaps", new MeshStandardMaterial({ vertexColors: true, roughness: .94 }));
  return map;
}

// A shared cutout of fine, forward-swept sprigs. The branch geometry carries the bend
// and snow load. The texture preserves small gaps between needles at grazing angles.
function firTexture() {
  const random = randomStream(875);
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size * 2 - 1;
      const side = Math.abs(v);
      const branch = u - .33 * side + .025 * Math.sin(19 * u + v * 4) + .012 * Math.cos(33 * v - 8 * u);
      const sprig = Math.sin(73 * branch + v * 4) + .34 * Math.sin(29 * branch + 1.3);
      const edge = Math.sqrt(1 - u) * (.82 + .19 * sprig) - side;
      if (edge + random(-.12, .12) < 0 || branch < -.06) continue;
      const frost = Math.min(1, Math.max(0, 4 * (edge - .26 + .04 * sprig + random(-.22, .22))));
      const value = random(.68, 1) * (8 + 205 * frost);
      pixels.set([value, value + 10, value + 15, 255], (x + y * size) * 4);
    }
  }
  const map = new DataTexture(pixels, size, size);
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

function firs(compact: boolean, height: Height, contact: Contact, group: Group) {
  const random = randomStream(724);
  const trees = new Batch(), trunks = new Batch();
  const uv: number[] = [];
  const bark = new Color(0x453a35);
  const snow = new Color(0xd3e2f2);
  // Broken tree line, with openings onto the pass from both sides of the wheel.
  for (const angle of [-1.24, -.56, .35, 1, 1.86, 2.56, 3.5, 4.15]) {
    for (let n = 0; n < (compact ? 2 : 3); n++) {
      const a = angle + (n - .5) * .115 + random(-.036, .036);
      const r = n === 0 ? random(10.5, 12) : random(12, 19);
      const x = r * Math.cos(a), z = r * Math.sin(a);
      const y = height(x, z) - .08;
      const h = n === 0 ? random(1.35, 2.42) : random(2.25, 4.5);
      const spread = random(.18, .28) * h;
      contact(x, z, spread * 1.4, spread * 1.4, .46);
      trunks.tube(point(x, y - .18, z), point(x + .03, y + h * .95, z), h * .011, .006, bark);
      const tiers = n === 0 ? 10 : 12;
      const branches = compact ? 6 : 8;
      for (let level = 0; level < tiers; level++) {
        const t = level / tiers;
        for (let j = 0; j < branches; j++) {
          const theta = j * tau / branches + level * 2.4 + random(-.24, .24);
          const dx = Math.cos(theta), dz = Math.sin(theta);
          const length = (1 - t * .86) * spread * random(.67, 1.24);
          const base = y + h * (.18 + .82 * t + random(-.034, .034));
          const drop = length * random(.13, .64);
          const width = length * random(.32, .53);
          const light = random(.45, 1.1);
          const lift = level === tiers - 1 ? h * .038 : 0;
          const steps = compact ? 3 : 4;
          for (let row = 0; row <= steps; row++) {
            const u = row / steps;
            for (const v of [-1, 0, 1]) {
              const lateral = width * v;
              const arch = (.11 * Math.sin(Math.PI * u) - Math.abs(v) * random(.13, .41)) * length;
              const id = trees.vertex(point(x + .03 * t + dx * length * u - dz * lateral,
                base - drop * u + arch + lift * (1 - u), z + dz * length * u + dx * lateral),
                snow, light * (v ? .48 : .48 + .72 * u));
              uv.push(u, .5 * (1 + v));
              if (row && v > -1) trees.quad(id-4, id-3, id, id-1);
            }
          }
        }
      }
    }
  }
  trunks.build(group, "Fir trunks", new MeshStandardMaterial({ vertexColors: true, roughness: .96 }));
  const map = firTexture();
  const foliage = trees.build(group, "Firs", new MeshStandardMaterial({
    vertexColors: true, side: DoubleSide, roughness: .96, map, alphaTest: .47, alphaToCoverage: true,
  }));
  foliage.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  return map;
}

function vegetation(marsh: boolean, compact: boolean, height: Height, contact: Contact, group: Group) {
  const random = randomStream(marsh ? 832 : 564);
  const leaves = new Batch();
  const stem = new Color(0x7f753a);
  const velvet = new Color(0x57321e);
  const hues = marsh ? [0x60672d, 0x838045, 0x54612d, 0x987742, 0x64723a]
    : [0xc49f5d, 0xcca472, 0x9d7847, 0xe5c393];
  const colors = hues.map(hex => new Color(hex));
  const patches = marsh ? 27 : 18;
  for (let i = 0; i < patches; i++) {
    const near = i % 3 === 0;
    const a = [-1.46, -1.2, -.6, -.48][i] ?? random(0, tau);
    const r = near ? random(1.55, 4.1) : random(7, 12.5);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const scale = near ? random(.09, .24) : random(.45, .85) * (marsh ? 1 : .58);
    const tufts = (marsh ? 9 : 5) - (compact ? 3 : 0);
    for (let j = 0; j < tufts; j++) {
      const px = x + scale * random(-1.6, 1.6), pz = z + scale * random(-.84, .84);
      const h = scale * random(.55, 1.08) * (near && marsh ? .69 : 1);
      if (Math.abs(pz) < .52 + h || Math.hypot(px, pz) < (near ? .82 + h : 6.4)) continue;
      const py = height(px, pz) - .013;
      contact(px, pz, h * .53, h * .45, .39);
      for (let blade = 0; blade < (compact ? 20 : 29); blade++) {
        const angle = random(0, tau);
        const dx = Math.cos(angle), dz = Math.sin(angle);
        const l = h * random(.45, 1.13);
        const w = (marsh ? .014 : .008) * random(.42, 1.04) * Math.min(1, h * 3);
        const bend = random(.06, .94);
        const color = colors[Math.floor(random(0, colors.length))];
        const root = random(0, .23) * h;
        const leaf = (t: number, side: number) => {
          const spread = root + l * bend * t * t;
          return leaves.vertex(point(px + dx * spread + .09 * l * t * t - dz * side * w,
            py + l * t * (1 - bend * .82 * t * t), pz + dz * spread + dx * side * w),
            color, .26 + t * (.94 + side * .14));
        };
        const a = leaf(0, -1), b = leaf(0, 1);
        const c = leaf(.46, -.88), d = leaf(.46, .88);
        const e = leaf(.78, -.58), f = leaf(.78, .58);
        leaves.quad(a, b, d, c);
        leaves.quad(c, d, f, e);
        leaves.indices.push(e, f, leaf(1, 0));
      }
      if (marsh && !near && random() < .63) {
        const bottom = point(px, py, pz);
        const axis = point(random(-.2, .2), 1, random(-.18, .18));
        const head = bottom.clone().addScaledVector(axis, h * random(1.1, 1.55));
        const tip = head.clone().addScaledVector(axis, random(.095, .18));
        leaves.tube(bottom, head, .007, .004, stem, 5);
        leaves.tube(head, tip, .017, .014, velvet);
        leaves.tube(tip, tip.clone().addScaledVector(axis, .05), .003, .001, stem, 4);
      }
    }
  }
  leaves.build(group, marsh ? "Marsh reeds" : "Marram", new MeshStandardMaterial({
    vertexColors: true, side: DoubleSide, roughness: .89,
  }));
}


function highway(height: Height, contact: Contact, group: Group) {
  const steel = new Batch();
  const lights = new Batch();
  const halos = new Batch();
  const offsets: number[] = [];
  const zinc = new Color(0x999fa7), iron = new Color(0x424850);
  const amber = new Color(0xff8619), bulb = new Color(0xffdc98);

  function glow(at: Vector3, radius: number, color: Color, opacity: number) {
    const i = halos.positions.length / 3;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      halos.vertex(at, color, 1, opacity);
      offsets.push(x, y, radius);
    }
    halos.quad(i, i + 1, i + 2, i + 3);
  }

  for (const side of [-1, 1]) {
    // Keep the inner edge outside the 4.28 m camera orbit, even at ground level.
    // The folded profile gives the beam two continuous, narrow highlights.
    const profile = [[.47, 0], [.49, .035], [.53, .089], [.57, .089], [.62, .035],
      [.66, .035], [.7, .089], [.74, .089], [.79, .026], [.8, 0]];
    let last: number[] = [];
    for (let x = -42; x <= 42; x += 2) {
      const z = side * 4.57;
      const y = height(x, z);
      const here = profile.map(([h, d]) => steel.vertex(point(x, y + h, z - side * d), zinc, .42 + d * 5));
      if (last.length) {
        for (let j = 1; j < here.length; j++) steel.quad(last[j-1], last[j], here[j], here[j-1]);
      }
      last = here;
      steel.tube(point(x, y - .1, z + side * .05), point(x, y + .76, z + side * .05), .082, .082, iron, 4);
      contact(x, z, .24, .23, .52);
      const mrk = (u: number, v: number) => lights.vertex(point(x + u, y + .69 + v, side * 4.45), amber, 1.8);
      lights.quad(mrk(-.046, -.022), mrk(.046, -.022), mrk(.046, .022), mrk(-.046, .022));
      glow(point(x, y + .69, side * 4.45), .21, amber, .72);
    }

    for (const direction of [-1, 1]) {
      for (let pole = 6; pole <= 42; pole += 12) {
        const x = direction * pole;
        const y = height(x, side * 4.65);
        const p = (z: number, h: number) => point(x, y + h, side * z);
        steel.tube(p(4.65, -.05), p(4.65, .38), .14, .11, iron);
        steel.tube(p(4.65, .38), p(4.65, 4.2), .087, .048, zinc);
        steel.tube(p(4.65, 4.16), p(4.55, 4.54), .049, .047, zinc);
        steel.tube(p(4.56, 4.5), p(4.24, 4.79), .047, .042, zinc);
        steel.tube(p(4.27, 4.77), p(3.25, 4.91), .043, .04, zinc);
        steel.tube(p(3.25, 4.83), p(3.25, 4.96), .285, .15, iron, 12);
        lights.tube(p(3.25, 4.77), p(3.25, 4.84), .17, .24, bulb, 12);
        glow(p(3.25, 4.8), 1.86, bulb, .93);
        contact(x, side * 4.65, .48, .45, .54);
      }

      for (let sign = 7; sign <= 39; sign += 16) {
        const x = direction * sign;
        const z = side * 4.82;
        const y = height(x, z);
        steel.tube(point(x, y, z), point(x, y + 1.31, z), .033, .033, zinc);
        const face = z - side * .04;
        const board = (u: number, h: number) => steel.vertex(point(x + u, y + h, face), iron, .36);
        steel.quad(board(-.38, .83), board(.38, .83), board(.38, 1.25), board(-.38, 1.25));
        for (const u of [-.23, .01, .25]) {
          const mark = (dx: number, h: number) =>
            lights.vertex(point(x + u + side * dx, y + h, face - side * .009), amber, 1.26);
          for (const edge of [.86, 1.22]) {
            lights.quad(mark(-.11, edge), mark(-.017, edge), mark(.11, 1.04), mark(.017, 1.04));
          }
        }
        lights.tube(point(x, y + 1.27, z), point(x, y + 1.37, z), .062, .049, amber);
        glow(point(x, y + 1.32, z), .49, amber, .97);
      }
    }
  }
  steel.build(group, "Galvanised highway furniture", new MeshStandardMaterial({
    vertexColors: true, side: DoubleSide, metalness: .61, roughness: .32,
  }));
  lights.build(group, "Lamps and reflectors", new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }));
  // Expand each luminous centre in view space, avoiding a post-processing pass.
  const halosGeometry = halos.build(group, "Mist around lights", new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, vertexColors: true,
    vertexShader: `
      attribute vec3 offset;
      varying vec2 radial;
      varying vec4 tint;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        p.xy += offset.xy * offset.z;
        p.z += min(.2, offset.z * .25);
        gl_Position = projectionMatrix * p;
        radial = offset.xy;
        tint = color;
      }
    `,
    fragmentShader: `
      varying vec2 radial;
      varying vec4 tint;
      void main() {
        float d = length(radial);
        float intensity = (exp(-6. * d) + .18 * exp(-4. * d * d)) * (1. - smoothstep(.6, 1., d));
        gl_FragColor = vec4(tint.rgb, tint.a * intensity);
        #include <colorspace_fragment>
      }
    `,
  }));
  halosGeometry.setAttribute("offset", new Float32BufferAttribute(offsets, 3));
}

export function createProps(kind: Kind, compact: boolean, height: Height) {
  const group = new Group();
  const shadows = new Batch();
  const contact: Contact = (x, z, rx, rz, strength) => {
    const at = (u: number, v: number, alpha: number) => {
      const px = x + u * rx, pz = z + v * rz;
      return shadows.vertex(point(px, height(px, pz) + .004, pz), white, 1, alpha);
    };
    const centre = at(0, 0, strength);
    const sides = compact ? 7 : 10;
    for (let i = 0; i < sides; i++) {
      const angle = tau * i / sides;
      const rim = at(Math.cos(angle), Math.sin(angle), 0);
      shadows.indices.push(centre, i === sides - 1 ? centre + 1 : rim + 1, rim);
    }
  };
  const texture = kind === "road" ? undefined : stones(kind, compact, height, contact, group);
  let needles: DataTexture | undefined;
  if (kind === "road") highway(height, contact, group);
  else if (kind === "snow") needles = firs(compact, height, contact, group);
  else vegetation(kind === "mud", compact, height, contact, group);
  shadows.build(group, "Ground contact", new MeshBasicMaterial({
    vertexColors: true, color: 0x11161e, transparent: true, depthWrite: false, polygonOffset: true,
    polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  let disposed = false;
  return {
    group,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const child of group.children) {
        if (!(child instanceof Mesh)) continue;
        child.geometry.dispose();
        child.material.dispose();
      }
      texture?.dispose();
      needles?.dispose();
      group.clear();
      group.removeFromParent();
    },
  };
}
