// The panorama and albedo textures carry display-referred colour. The two
// landscape shaders use this same space for fog, then output directly to WebGL.
export const skyFns = /* glsl */ `
  uniform sampler2D panorama;
  uniform vec3 mist;
  uniform float time;
  float hash(vec2 p){
    vec3 p3=fract(vec3(p.xyx)*.1031);
    p3+=dot(p3,p3.yzx+33.33);
    return fract((p3.x+p3.y)*p3.z);
  }
  float noise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
      mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
  }
  vec3 horizon(vec3 d, float blur) {
    // Wider field of view in the distance keeps the telephoto product shot
    // while allowing mountains and trees to occupy the horizon.
    float u=atan(d.x,-d.z)*.159155-.10504;
    float v=asin(clamp(d.y,-1.,1.))*.31831;
    #if defined(SNOW)
      vec3 c=texture2D(panorama,vec2(.68+u, .502+v*1.68),blur).rgb;
      c=mix(c*vec3(.77,.91,1.07),vec3(.77,.86,.92),.23);
      return mix(c,mist,.57*exp(-abs(v)*41.));
    #elif defined(MUD)
      vec3 c=texture2D(panorama,vec2(.535+u, .529+v*1.65),blur+.9).rgb;
      c=pow(c,vec3(1.14,1.04,1.33))*vec3(.81,.86,.74);
      return mix(c,mist,.15+.48*exp(-abs(v)*32.));
    #elif defined(SAND)
      float wave=noise(vec2(u*480.,v*480.-time*2.5))-.5;
      v+=.0065*wave*exp(-abs(v-.025)*36.);
      vec3 c=texture2D(panorama,vec2(.37+u, .495+v*1.28),blur+.45).rgb;
      c=mix(c,vec3(.83,.91,1.),.43);
      return mix(c,mist,.89*exp(-abs(v)*23.));
    #else
      vec3 c=texture2D(panorama,vec2(.60+u, .504+v*1.35),blur+.55).rgb;
      c=c*c*vec3(.43,.56,.75);
      c+=vec3(.30,.085,.025)*exp(-abs(v)*106.);
      return mix(c,mist,.12+.45*exp(-abs(v)*54.));
    #endif
  }
`;

export const floorVertex = /* glsl */ `
  varying vec3 p,n;
  uniform float time;
  void main(){
    p=position;
    n=normal;
    #ifdef SAND
      float shimmer=smoothstep(3.,22.,length(p.xz));
      p.y+=shimmer*.043*sin(p.x*19.+3.*time)*cos(8.*p.z-4.8*time);
    #endif
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }
`;

export const floorFragment = skyFns + /* glsl */ `
  uniform sampler2D baseMap,details,track,contactMap;
  uniform float pitch;
  uniform sampler2D snowRough;
  varying vec3 p,n;
  float sq(float x){return x*x;}
  float glow(float x,float w){return w*w/(x*x+w*w);}
  float ripple(vec2 st){
    vec2 id=floor(st);
    float age=fract(time*1.32+hash(id));
    vec2 centre=.26+.48*vec2(hash(id+.25),hash(id+8.));
    float dist=length(fract(st)-centre);
    return sin((dist-age*.29)*132.)*exp(-sq((dist-age*.29)*23.))*(1.-age);
  }
  float shade(vec2 q) {
    float touch=exp(-sq(q.x/.187)-sq(sq(q.y/.156)));
    vec2 shadowAxis=vec2(q.x*.73-q.y*.68, q.y*.73+q.x*.68);
    float shade=exp(-sq((shadowAxis.x-.31)/.61)-sq(shadowAxis.y/.265));
    float occlusion=exp(-sq(q.x/.45)-sq(q.y/.32));
    return (1.-.45*shade)*(1.-.94*touch)*(1.-.65*occlusion);
  }
  // Reflection proxy for the casing, evaluated along the disturbed water ray.
  float casing(vec3 ray) {
    float t=clamp(-dot(p.xy,ray.xy)/max(.0001,dot(ray.xy,ray.xy)),0.,3.);
    vec3 h=p+ray*t;
    float reach=sqrt(max(0.,.3164-dot(h.xy,h.xy)))/max(.15,length(ray.xy));
    return (1.-smoothstep(.535,.595,length(h.xy)))*
      (1.-smoothstep(.12,.20,abs(h.z)-min(t,reach)*abs(ray.z)));
  }
  void main(){
    vec2 q=p.xz;
    float dist=length(p-cameraPosition);
    vec3 v=normalize(cameraPosition-p);
    vec2 uv=vec2(p.x,-p.z)*.63;
    vec3 base=texture2D(baseMap,uv).rgb;
    #ifdef SNOW
      vec3 info=vec3(texture2D(details,uv*1.8).xy,texture2D(snowRough,uv*1.8).r);
    #else
      vec3 info=texture2D(details,uv).rgb;
    #endif
    vec2 grain=(info.xy-.5)*2.;
    float rough=info.b;
    float variation=noise(q*1.7)+.46*noise(q*5.2)+.19*noise(q*14.);
    vec3 N=normalize(n+vec3(grain.x,0.,-grain.y)*.69);
    vec3 light=normalize(vec3(-2.6,3.25,2.45));
    float key=max(0.,dot(N,light));
    float visibility=shade(q);
    vec3 colour;
    #ifndef ROAD
      float len=smoothstep(-.2,.01,q.x)*(1.-smoothstep(3.,7.5,q.x));
      vec2 displaced=q+.0035*(info.xy-.5)+.003*(variation-.83);
      vec2 t=vec2(displaced.x/pitch,.5+displaced.y/.32);
      float lane=len*(1.-smoothstep(.145,.162,abs(displaced.y)));
      float pressed=texture2D(track,t,1.4).r;
      float bevel=texture2D(track,t+vec2(.046,.009),1.5).r-pressed;
      float bank=exp(-sq((abs(displaced.y)-.161)/.012))*len;
      float printLight=1.+.1*bank+lane*(.34*bevel-.21*pressed-.055);
    #endif
    #if defined(SNOW)
      vec2 local=(vec2(p.x-.096,-p.z)/vec2(1.728,1.44))+.5;
      vec4 powder=texture2D(contactMap,clamp(local,0.,1.));
      colour=mix(vec3(.48,.61,.79),vec3(1.,.99,.96),key*.91);
      colour*=.66+.26*base.r+.12*rough+.065*variation;
      colour*=printLight*visibility;
      colour=mix(colour,max(colour*.64, sqrt(powder.rgb)*vec3(.85,.94,1.)),.28*powder.a);
      colour+=.29*pow(max(dot(normalize(v+light),N),0.),220.)*visibility;
    #elif defined(SAND)
      float crests=sin(75.*(q.y+.36*q.x)+12.*noise(q*.9)+.52*variation);
      colour=vec3(.96,.647,.355)*(.43+.50*key+.093*variation+.055*crests*(1.-smoothstep(3.,8.,dist)));
      colour*=(.62+.87*base.r+.12*rough)*printLight*visibility;
      colour+=vec3(.053,.023,.012)*smoothstep(1.,7.,dist);
      // Heated layers drift above the slopes and refract the cooler sky.
      float gust=noise(vec2(q.x*.9-time*1.8,q.y*4.7+time*.17));
      float mirage=(1.-smoothstep(.015,.18,abs(v.y+.039))) * smoothstep(4.,10.,dist);
      colour=mix(colour,vec3(.98,.89,.71),(.05+.22*gust)*mirage);
      colour+=.027*smoothstep(.66,.88,gust)*smoothstep(.45,1.25,length(q));
    #else
      float wet;
      float waterLine;
      #ifdef MUD
        waterLine=-.541-p.y+.019*(.5-rough)+.013*(variation-.7);
        wet=smoothstep(-.008,.004,waterLine);
        colour=base*vec3(1.34,1.09,.87)*(.36+key*.78)*printLight;
        colour+=.24*pow(max(dot(normalize(v+light),N),0.),46.);
        vec2 waves=grain*.036+vec2(sin(70.*q.x+2.*time+3.*variation),cos(83.*q.y+time))*.009;
      #else
        waterLine=variation-.57-.33*rough;
        wet=.37+.58*smoothstep(-.08,.15,waterLine);
        colour=base*vec3(.43,.51,.64)*(.42+key*.6);
        float stripe=1.-smoothstep(.055,.064,abs(abs(q.y)-3.86));
        stripe+= (1.-smoothstep(.05,.06,abs(q.y+1.18)))*step(.42,fract(q.x/4.8+.70));
        colour+=stripe*vec3(.61,.61,.54)*(.61+.49*rough);
        float rings=ripple(q*2.9)+ripple(q*4.4+vec2(5.,.5));
        vec2 waves=grain*mix(.27,.041,wet)+vec2(.9,.33)*rings*.078;
      #endif
      vec3 waterNormal=normalize(vec3(waves.x,1.,waves.y));
      vec3 R=reflect(-v,waterNormal);
      vec3 reflection=horizon(R,1.7);
      float fresnel=pow(clamp(1.-v.y,0.,1.),3.);
      #ifdef ROAD
        // Spacing matches the 12 m lamp array and two-metre reflectors.
        float slot=abs(q.x+R.x*(4.8/max(.015,R.y)));
        float lineZ=q.y+R.z*(4.8/max(.015,R.y));
        float lamp=glow(mod(slot,12.)-6.,.46)*glow(abs(lineZ)-3.25,.68);
        float railT=(sign(R.z)*4.45-q.y)/max(.05,abs(R.z))*sign(R.z);
        float studs=glow(mod(q.x+R.x*railT+1.,2.)-1.,.105)*glow(R.y*railT-.69,.26);
        reflection+=vec3(1.,.55,.22)*(.98*lamp+1.32*studs);
        reflection+=vec3(.14,.21,.3)*exp(-sq((rough-.62)*3.));
      #endif
      reflection=mix(reflection,vec3(.04,.045,.052),.74*casing(R));
      colour=mix(colour,reflection,wet*(.42+.52*fresnel))*visibility;
    #endif
    #ifdef ROAD
      float haze=smoothstep(7.,56.,dist);
    #elif defined(MUD)
      float haze=smoothstep(4.,19.,dist);
    #else
      float haze=smoothstep(7.,41.,dist);
    #endif
    gl_FragColor=vec4(mix(colour,mist,haze),1.);
  }
`;
