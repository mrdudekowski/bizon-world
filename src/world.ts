import { BackSide, Fog, Group, Mesh, RepeatWrapping, Scene, ShaderMaterial,
  SphereGeometry, Texture, Vector3, type DirectionalLight } from "three";
import { studioTexture } from "./tireStudio";
import { createProps } from "./props";
import { groundGeometry, groundHeight, PITCH, type Kind } from "./land";
import { weather } from "./weather";
import { floorFragment, floorVertex, skyFns } from "./terrainShader";

const moods = {
  snow: { fog:0xc0d3e3, range:32, key:0xfff5e9, fill:0xecf1ff, rim:0xcfe3ff },
  mud: { fog:0x66705e, range:20, key:0xffe6bd, fill:0xbcdfd3, rim:0xfff9d5 },
  sand: { fog:0xffdfa8, range:44, key:0xffddac, fill:0xffd699, rim:0xffe5bc },
  road: { fog:0x444f67, range:46, key:0xd6e7ff, fill:0xb5d6ff, rim:0xff9852 },
};

export async function loadLandscape(kind:Kind, compact:boolean, signal:AbortSignal) {
  const loaded: Texture[]=[];
  async function map(suffix:string) {
    const response=await fetch("./worlds/"+kind+suffix+".webp",{signal});
    if(!response.ok) throw Error("Не загружено окружение "+kind);
    const tex=await studioTexture(await response.blob());
    loaded.push(tex);
    tex.wrapS=RepeatWrapping;
    if(suffix) {
      tex.wrapT=RepeatWrapping;
      tex.anisotropy=compact?2:4;
    }
    return tex;
  }
  const result = await Promise.allSettled([map(""),map("-base"),...(kind==="snow"?[]:[map("-detail")])]);
  const error = result.find(r=>r.status==="rejected");
  if(error || signal.aborted){
    loaded.forEach(t=>t.dispose());
    signal.throwIfAborted();
    throw error?.reason;
  }
  const [panorama,baseMap,details]=result.map(r=>(r as PromiseFulfilledResult<Texture>).value);
  return {kind,panorama,baseMap,details,dispose(){loaded.forEach(t=>t.dispose());}};
}

export function landscape(maps:Awaited<ReturnType<typeof loadLandscape>>, compact:boolean,
  track:Texture, contactMap:Texture, snowNormal:Texture, snowRough:Texture) {
  const {kind,panorama,baseMap,details}=maps;
  const mood=moods[kind];
  const group=new Group();
  const mist=new Vector3((mood.fog>>16)/255, ((mood.fog>>8)&255)/255, (mood.fog&255)/255);
  const uniforms={
    panorama:{value:panorama},baseMap:{value:baseMap},details:{value:details ?? snowNormal},snowRough:{value:snowRough},
    time:{value:0},mist:{value:mist},track:{value:track},pitch:{value:PITCH},contactMap:{value:contactMap},
  };
  const defines={[kind.toUpperCase()]:1};
  const sky=new Mesh(new SphereGeometry(105,48,32),new ShaderMaterial({
    uniforms,defines,side:BackSide,depthWrite:false,
    vertexShader:`varying vec3 d;
      void main(){
        d=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);
      }`,
    fragmentShader:skyFns+`
      varying vec3 d;
      void main(){
        vec3 ray=normalize(d);
        vec3 col=horizon(ray,.22);
        gl_FragColor=vec4(mix(mist,col,smoothstep(-.013,.016,ray.y)),1.);
      }`,
  }));
  sky.renderOrder=-10;
  sky.frustumCulled=false;
  const ground=new Mesh(groundGeometry(kind,compact),new ShaderMaterial({
    uniforms,defines,vertexShader:floorVertex,fragmentShader:floorFragment,
  }));
  const props=createProps(kind,compact,(x,z)=>groundHeight(kind,x,z));
  const air=weather(kind,compact);
  group.add(sky,ground,props.group,air.points);
  return {
    kind,
    attach(scene:Scene,key:DirectionalLight,fill:DirectionalLight,rim:DirectionalLight) {
      scene.add(group);
      scene.fog=new Fog(mood.fog,5.4,mood.range);
      key.color.setHex(mood.key);
      rim.color.setHex(mood.rim);
      fill.color.setHex(mood.fill);
      rim.intensity=kind==="road"?2.65:1.85;
      key.intensity=kind==="sand"?2.88:2.35;
    },
    update(dt:number,zoom:number,pixels:number){
      uniforms.time.value+=dt;
      air.uniforms.time.value=uniforms.time.value;
      air.uniforms.strength.value=Math.max(0,1-zoom/.92);
      air.uniforms.pixel.value=pixels;
      air.points.visible=zoom<.92;
    },
    dispose() {
      group.removeFromParent();
      props.dispose();
      air.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
      sky.geometry.dispose();
      sky.material.dispose();
      maps.dispose();
    },
  };
}
