import { describe, expect, it, vi } from "vitest";
import {
  BoxGeometry, Data3DTexture, InstancedMesh, Mesh, MeshStandardMaterial, ShaderLib,
  type WebGLProgramParametersWithUniforms, type WebGLRenderer,
} from "three";

import { createCoating } from "./coating";

// Exercise the hooks against this release's real, unexpanded standard shaders.
function prepare(material: MeshStandardMaterial) {
  const shader = { ...ShaderLib.standard, uniforms: {} } as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  return shader;
}

describe("DSR158 rubber coating", () => {
  it("keeps the original vertex and fragment edits on instanced blocks and applies the coating before lighting", () => {
    const tread = new MeshStandardMaterial({ name: "Tread", vertexColors: true });
    const original = vi.fn((shader: WebGLProgramParametersWithUniforms) => {
      shader.vertexShader = shader.vertexShader.replace("#include <uv_vertex>", "$&\n// original grain phase");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <roughnessmap_fragment>", "$&\n// original contact polish")
        .replace("#include <aomap_fragment>", "$&\n// original cavity AO");
    });
    tread.onBeforeCompile = original;
    tread.customProgramCacheKey = () => "studio-tread";
    const blocks = new InstancedMesh(new BoxGeometry(), tread, 48);
    const coating = createCoating([blocks, blocks]);
    const shader = prepare(tread);
    expect(original).toHaveBeenCalledOnce();
    expect(tread.customProgramCacheKey()).toContain("studio-tread");
    expect(shader.vertexShader).toContain("// original grain phase");
    expect(shader.vertexShader).toContain("instanceMatrix * vec4( transformed");
    expect(shader.fragmentShader).toMatch(/original contact polish[\s\S]*if \( uCoating[\s\S]*#include <lights_physical_fragment>[\s\S]*original cavity AO/);
    expect(shader.fragmentShader).toContain("vColor.r");
    coating.dispose();
    expect(tread.onBeforeCompile).toBe(original);
    expect(tread.customProgramCacheKey()).toBe("studio-tread");
  });

  it("switches all existing and later programs together and returns to unchanged snow without recompiling", () => {
    const side = new MeshStandardMaterial({ name: "Sidewall", vertexColors: true, roughness: .635 });
    const bed = new MeshStandardMaterial({ name: "Carcass" });
    const wheel = new MeshStandardMaterial({ name: "Spun steel" });
    const key = wheel.customProgramCacheKey();
    const coating = createCoating([new Mesh(new BoxGeometry(), [side, bed, wheel])]);
    const shader = prepare(side);
    const { uCoating, uCoatNoise } = shader.uniforms;
    const version = side.version;
    expect(uCoating.value).toBe(0);
    expect(uCoatNoise.value).toBeInstanceOf(Data3DTexture);
    expect(wheel.customProgramCacheKey()).toBe(key);
    expect(prepare(wheel).fragmentShader).toBe(ShaderLib.standard.fragmentShader);
    expect(side.customProgramCacheKey()).not.toBe(bed.customProgramCacheKey());
    coating.set("mud");
    const second = prepare(bed);
    expect(second.uniforms.uCoating).toBe(uCoating);
    expect(second.uniforms.uCoatNoise.value).toBe(uCoatNoise.value);
    const modes = new Set([uCoating.value]);
    for (const kind of ["sand", "road", "snow"] as const) {
      coating.set(kind);
      modes.add(uCoating.value);
    }
    expect(modes.size).toBe(4);
    expect(uCoating.value).toBe(0);
    expect(side.roughness).toBe(.635);
    expect(side.version).toBe(version);
    const release = vi.fn();
    uCoatNoise.value.addEventListener("dispose", release);
    const disposeRubber = vi.spyOn(side, "dispose");
    coating.dispose();
    coating.dispose();
    expect(release).toHaveBeenCalledOnce();
    expect(disposeRubber).not.toHaveBeenCalled();
    expect(prepare(side).fragmentShader).toBe(ShaderLib.standard.fragmentShader);
  });
});
