import { PlaneGeometry, CanvasTexture, RepeatWrapping, type BufferGeometry } from "three";

export const worlds = ["snow", "mud", "sand", "road"] as const;
export type Kind = (typeof worlds)[number];
export const PITCH = Math.PI * 1.125 / 48;
const { abs, sin, cos, hypot, exp } = Math;
function ramp(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x-a)/(b-a)));
  return t*t*(3-2*t);
}

export function groundHeight(kind: Kind, x: number, z: number) {
  if (kind === "road") return -.561;
  const r = hypot(x,z);
  const edge = ramp(.2,1.6,r);
  const far = ramp(2,18,r);
  const wave = sin(1.21*x+1.34*z) * cos(2.1*z-.42*x) + .48*sin(3*x+2*z) + .3*sin(5.4*z-4.7*x);
  const side = abs(z);
  const run = ramp(-.28,0,x) * (1-ramp(3,8,x));
  const rut = run * (exp(-(((side-.163)/.045)**2))*.03 - .012*(1-ramp(.12,.17,side)));
  if (kind === "mud") return -.526 + .068*wave*edge + .06*far + rut*2 + .01*edge*sin(23*z)*sin(13*x);
  if (kind === "sand") {
    const u = x*.36 + .76*z + 1.24*sin(.34*x+.22*z) + .45*sin(1.1*x);
    const dune = .5+.5*cos(.78*u + .56*cos(.78*u));
    return -.54 + rut + .005*sin(u*39)*edge + .032*wave*edge + far*(1.65*dune+.51*sin(.26*x-.34*z));
  }
  return -.54 + rut + .061*wave*edge + .012*edge*sin(12*z+2*x)*cos(10*x) +
    far*(.78+.47*sin(.6*x+.87*z)+.38*cos(.6*z-.24*x));
}

// The grid is dense at the contact patch. Outer cells cover the horizon.
export function groundGeometry(kind: Kind, compact: boolean) {
  const n = kind === "road" ? 2 : compact ? 174 : 240;
  const geo = new PlaneGeometry(2,2,n,n);
  const pos = geo.getAttribute("position");
  function spread(v: number) { return 1.45*v + 5.3*v**3 + 14*v**5 + 65*v**17; }
  for (let i=0; i<pos.count; i++) {
    const x = spread(pos.getX(i)), z = -spread(pos.getY(i));
    pos.setXYZ(i,x,groundHeight(kind,x,z),z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Unroll the shared Drive blocks mesh. Only the faces touching the road leave marks.
// Input dimensions are the actual 12.00R20 crown profile, in millimetres.
export function footprint(geo: BufferGeometry) {
  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 640;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "black";
  ctx.fillRect(0,0,160,640);
  ctx.fillStyle = "white";
  const pos = geo.getAttribute("position");
  const uv = geo.getAttribute("uv");
  const indices = geo.index!;
  const top = Array.from({length: pos.count}, (_,i) => {
    const w = abs(pos.getZ(i))*1000;
    const radius = 562.5 - 5*(w/142)**2 - Math.max(0,w-125)**2*.019;
    return abs(hypot(pos.getX(i),pos.getY(i))*1000-radius) < .05;
  });
  // GLTF exports V = 1 - travel / pitch. Centre the repeat before wrapping.
  const u = (i:number) => (uv.getY(i) - 1)*160;
  ctx.beginPath();
  for(let i=0; i<indices.count; i+=3) {
    const a = indices.getX(i), b = indices.getX(i+1), c = indices.getX(i+2);
    if(!top[a] || !top[b] || !top[c]) continue;
    for(const offset of [-160,0,160]){
      ctx.moveTo(offset + u(a),320 + pos.getZ(a)*2000);
      ctx.lineTo(offset + u(b),320 + pos.getZ(b)*2000);
      ctx.lineTo(offset + u(c),320 + pos.getZ(c)*2000);
      ctx.closePath();
    }
  }
  ctx.fill();
  const tile = new CanvasTexture(canvas);
  tile.flipY = false;
  tile.wrapS = RepeatWrapping;
  tile.anisotropy = 4;
  return tile;
}
