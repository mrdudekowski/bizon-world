import {
  Data3DTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RedFormat,
  RepeatWrapping, type Mesh,
} from "three";

const modes = { snow: 0, mud: 1, sand: 2, road: 3 } as const;
const rubber = new Set(["Tread", "Carcass", "Sidewall", "Emboss"]);

// One repeatable scalar field for the whole wheel. 3D sampling crosses the
// sidewall/shoulder boundary and all 48 pitch seams without a UV unwrap.
function createNoise() {
  const size = 32;
  const data = new Uint8Array(size ** 3);
  let seed = 0x158120;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const noise = new Data3DTexture(data, size, size, size);
  noise.format = RedFormat;
  noise.wrapS = noise.wrapT = noise.wrapR = RepeatWrapping;
  noise.magFilter = LinearFilter;
  noise.minFilter = LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.needsUpdate = true;
  return noise;
}

const position = /* glsl */ `
  #ifdef USE_INSTANCING
    vCoatPosition = ( instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
  #else
    vCoatPosition = transformed;
  #endif
  #include <project_vertex>
`;

const declarations = /* glsl */ `
  varying vec3 vCoatPosition;
  uniform int uCoating;
  uniform highp sampler3D uCoatNoise;

  // Intersect the rubber with jittered spheres. Each sphere fits in its
  // own cell. A smaller second population breaks up the gaps in the spray.
  vec4 coatDrop(vec3 p) {
    vec3 h = fract(floor(p) * vec3(.1031, .11369, .13787));
    h += dot(h, h.yxz + 33.33);
    h = fract((h.xxy + h.yxx) * h.zyx);
    float radius = .12 + .24 * fract(dot(h, vec3(5.3, 3.9, 6.7)));
    vec3 d = (fract(p) - .5 - (h - .5) * (1. - 2. * radius)) / radius;
    float height = max(0., 1. - dot(d, d));
    return vec4(-d * smoothstep(.0, .26, height), height);
  }

  // Surface gradient in metres, so zooming in doesn't flatten the relief.
  vec3 coatNormal(vec3 n, vec3 point, vec2 lift) {
    vec3 dx = dFdx(point), dy = dFdy(point);
    vec3 a = cross(dy, n), b = cross(n, dx);
    float area = dot(dx, a);
    vec3 slope = (lift.x * a + lift.y * b) * sign(area);
    return normalize(n - slope / max(abs(area), 1e-10));
  }
`;

const finish = /* glsl */ `
  #include <normal_fragment_maps>
  if ( uCoating != 0 ) {
    float radial = length(vCoatPosition.xy);
    float edge = smoothstep(.44, .52, radial);
    float groove = 0.;
    float imprint = 0.;
    #ifdef COAT_Carcass
      groove = smoothstep(.51, .54, radial);
    #endif
    #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
      #ifdef COAT_Tread
        groove = 1. - smoothstep(.24, .94, vColor.r);
      #endif
      #ifdef COAT_Sidewall
        // Imprint in this GLB is .58 on the recessed lettering, 1 elsewhere.
        imprint = 1. - smoothstep(.59, .98, vColor.r);
      #endif
    #endif

    // Rotate the sampling axes away from the horizontal mould lines.
    vec3 p = mat3(.8, .6, 0., -.48, .64, .6, .36, -.48, .8) * vCoatPosition;
    float patchiness = texture(uCoatNoise, p * .62).r;
    float lump = texture(uCoatNoise, p.zxy * 2.3).r;
    float grit = texture(uCoatNoise, p.yzx * 10.7).r;
    float relief = 0.;
    vec3 gradient = vec3(0.);
    if (uCoating == 1) {
      float low = 1. - smoothstep(-.49, -.04, vCoatPosition.y + .21 * (patchiness - .5));
      float fine = texture(uCoatNoise, p * 38.).r;
      float deposit = .47 * patchiness + .31 * lump + .16 * grit + .06 * fine;
      float thick = smoothstep(.745, .84, deposit + .23 * low + .19 * groove + .055 * edge);
      vec3 splash = p + .005 * (vec3(grit, lump, .6 * grit + .4 * fine) - .5);
      float spray = max(coatDrop(splash * 59. + .45).w, coatDrop(p.zxy * 146. + .7).w);
      float flecks = smoothstep(.05, .4, spray + .15 * (grit - .5))
                   * smoothstep(.38, .75, patchiness + .34 * low + .14 * edge);
      float cover = max(thick, flecks) * (1. - .91 * imprint);
      float clay = smoothstep(.28, .77, .57 * lump + .43 * grit);
      vec3 earth = mix(vec3(.036, .015, .006), vec3(.18, .085, .035), clay);
      diffuseColor.rgb = mix(diffuseColor.rgb, earth * (1. - .52 * groove), cover);
      roughnessFactor = mix(roughnessFactor, .22 + .23 * clay, cover);
      relief = cover * (.00019 + .0019 * thick * lump + .00048 * grit + .00093 * spray);
    } else if (uCoating == 2) {
      float drift = smoothstep(.24, .77, .43 * patchiness + .35 * lump + .22 * grit);
      float powder = (.031 + .043 * edge + .59 * groove) * (.22 + .78 * drift);
      powder *= (1. - .88 * imprint);
      vec3 dune = mix(vec3(.22, .115, .043), vec3(.56, .355, .146), grit);
      diffuseColor.rgb = mix(diffuseColor.rgb, dune * (1. - .52 * groove), powder);
      roughnessFactor = mix(roughnessFactor, .91, min(1., 2. * powder));
      relief = powder * grit * .00062;
    } else {
      // The analytic cap slope avoids blocky 2x2 pixel derivatives on beads.
      vec4 large = coatDrop(p * 125.);
      vec4 small = coatDrop(p.yzx * 294. + .4).zxyw;
      float pixel = max(length(dFdx(p)), length(dFdy(p)));
      small *= .76 * (1. - smoothstep(.00038, .00175, pixel));
      vec4 bead = (large.w > small.w ? large : small) * (1. - .61 * imprint);
      float beads = bead.w;
      float wet = smoothstep(.18, .78, .7 * patchiness + .3 * lump);
      float water = smoothstep(.015, .31, beads);
      // Thin film on the broad moulded band. Keep the original rubber
      // visible there, even when the studio panels reflect off the shoulder.
      float band = smoothstep(.29, .375, radial) * (1. - smoothstep(.42, .495, radial));
      diffuseColor.rgb *= 1. - .27 * wet * (1. - band) - .24 * water;
      float film = mix(.35 - .14 * wet + .08 * grit, roughnessFactor, .66 * band);
      roughnessFactor = mix(film - .09 * imprint, .14, water);
      normal = normalize(mix(normal, nonPerturbedNormal, .62 * water));
      gradient = 1.65 * bead.xyz;
    }
    vec2 lift = vec2(dFdx(relief), dFdy(relief)) + vec2(dot(gradient, dFdx(p)), dot(gradient, dFdy(p)));
    normal = coatNormal(normal, -vViewPosition, lift);
  }
`;

/** Install after the studio grain and colour hooks, before the first render. */
export function createCoating(meshes: Iterable<Mesh>) {
  const mode = { value: 0 };
  const noise = { value: createNoise() };
  const materials = new Set<MeshStandardMaterial>();
  for (const mesh of meshes) {
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (mat instanceof MeshStandardMaterial && rubber.has(mat.name)) materials.add(mat);
    }
  }
  const restorers = Array.from(materials, mat => {
    const original = mat.onBeforeCompile;
    const originalKey = mat.customProgramCacheKey;
    // Three's default key reads onBeforeCompile.toString(), so capture it
    // before wrapping. Different studio hooks must not alias each other.
    const key = `${mat.customProgramCacheKey()}:coating:${mat.name}`;
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader, renderer) => {
      original.call(mat, shader, renderer);
      shader.uniforms.uCoating = mode;
      shader.uniforms.uCoatNoise = noise;
      shader.vertexShader = "varying vec3 vCoatPosition;\n"
        + shader.vertexShader.replace("#include <project_vertex>", position);
      shader.fragmentShader = `#define COAT_${mat.name}\n` + declarations
        + shader.fragmentShader.replace("#include <normal_fragment_maps>", finish);
    };
    mat.needsUpdate = true;
    return () => {
      mat.onBeforeCompile = original;
      mat.customProgramCacheKey = originalKey;
      mat.needsUpdate = true;
    };
  });
  let disposed = false;
  return {
    set(kind: keyof typeof modes) { mode.value = modes[kind]; },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const restore of restorers) restore();
      noise.value.dispose();
    },
  };
}
