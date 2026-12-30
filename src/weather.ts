import { BufferGeometry, Float32BufferAttribute, Points, ShaderMaterial } from "three";
import type {Kind} from "./land";

export function weather(kind: Kind,compact:boolean) {
  const geo = new BufferGeometry();
  const count = kind==="road" ? 2400 : kind==="mud" ? 180 : 1050;
  const p = [];
  let i=0;
  for (; i<(compact?count*.58:count); i++){
    const a=i*2.39996323, r=.63+4.8*Math.random();
    p.push(r*Math.cos(a),Math.random(),r*Math.sin(a));
  }
  geo.setAttribute("position",new Float32BufferAttribute(p,3));
  const uniforms={time:{value:0},pixel:{value:1},strength:{value:1}};
  const material = new ShaderMaterial({
    uniforms, transparent:true, depthWrite:false, defines:{[kind.toUpperCase()]:1},
    vertexShader:`
      uniform float time, pixel, strength;
      varying float alpha;
      void main() {
        vec3 p=position;
        float seed=fract(p.x*32.28+p.z*13.74);
        float cycle=fract(position.y+time*(.23+seed*.13));
        float size=.008;
        #ifdef ROAD
          cycle=fract(position.y-time*(1.55+seed*.52));
          p.y=cycle*4.-.56;
          p.x+=.18*cycle;
          size=.036+.058*seed;
          alpha=.31;
        #elif defined(SAND)
          p.y=-.48+.82*pow(seed,3.)+.07*sin(time*4.+seed*47.);
          p.x+=cycle*2.5-1.25;
          size=.003+.012*seed;
          alpha=.69;
        #elif defined(SNOW)
          cycle=fract(position.y-time*(.08+seed*.054));
          p.y=cycle*3.8-.55;
          p.x+=.15*sin(time*.8+p.z);
          size=.004+.009*seed;
          alpha=.85;
        #else
          p.y=-.35+.97*position.y+.18*sin(time*1.04+seed*35.);
          p.x+=.13*cos(time*.68+p.z);
          size=.005+.008*seed;
          alpha=.38;
        #endif
        vec4 view=viewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*view;
        gl_PointSize=clamp(pixel*size/max(.6,-view.z),1.45,52.);
        alpha*=strength*smoothstep(.52,2.1,-view.z)*smoothstep(0.,.09,cycle)*(1.-smoothstep(.86,1.,cycle));
      }`,
    fragmentShader:`
      varying float alpha;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        #ifdef ROAD
          p.x=(p.x+.062*p.y)*14.;
          vec3 tint=vec3(.86,.94,1.);
        #elif defined(SNOW)
          vec3 tint=vec3(.95,.99,1.);
        #else
          vec3 tint=vec3(1.,.86,.55);
        #endif
        gl_FragColor=vec4(tint,alpha*(1.-smoothstep(.04,1.,dot(p,p))));
      }`,
  });
  const points=new Points(geo,material);
  points.frustumCulled=false;
  points.renderOrder=2;
  return {points,uniforms,dispose(){geo.dispose();material.dispose();}};
}
