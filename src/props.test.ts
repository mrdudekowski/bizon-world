import { BufferGeometry, Material, Mesh, Texture } from "three";
import { describe, expect, it, vi } from "vitest";
import { createProps } from "./props";
import { groundHeight, worlds } from "./land";

describe.each(worlds)("%s scenery", (kind) => {
  const height = (x: number, z: number) => groundHeight(kind, x, z);

  it.each([false, true])("keeps valid terrain batches outside the wheel and inside budget (compact %s)", (compact) => {
    const { group, dispose } = createProps(kind, compact, height);
    let triangles = 0;
    let nearest = Infinity;
    let minClearance = Infinity;
    let calls = 0;
    group.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const geometry: BufferGeometry = object.geometry;
      const position = geometry.getAttribute("position");
      const indices = geometry.getIndex();
      for (const attribute of Object.values(geometry.attributes)) {
        expect(attribute.count).toBe(position.count);
        expect(attribute.array.every(Number.isFinite)).toBe(true);
      }
      if (indices) expect(indices.array.every(i => i < position.count)).toBe(true);
      triangles += (indices?.count ?? position.count) / 3;
      calls++;
      for (let i = 0; i < position.count; i++) {
        const distance = Math.hypot(position.getX(i), position.getZ(i));
        nearest = Math.min(nearest, distance);
        if (distance < 4.28) {
          // Lower orbit sightline from the camera at y=0 to the bottom of the tire.
          const line = -.5625 * (1 - distance / 4.28);
          minClearance = Math.min(minClearance, line - position.getY(i));
        }
      }
    });
    expect(triangles).toBeGreaterThan(0);
    expect(triangles).toBeLessThanOrEqual(55_000);
    expect(calls).toBeLessThanOrEqual(16);
    expect(nearest).toBeGreaterThanOrEqual(kind === "road" ? 4.28 : .8);
    expect(minClearance).toBeGreaterThan(0);
    dispose();
  });

  it("releases owned geometry, materials and maps exactly once on world switch", () => {
    const { group, dispose } = createProps(kind, false, height);
    const resources = new Set<BufferGeometry | Material | Texture>();
    group.traverse(object => {
      if (!(object instanceof Mesh)) return;
      resources.add(object.geometry);
      resources.add(object.material);
      for (const value of Object.values(object.material)) {
        if (value instanceof Texture) resources.add(value);
      }
    });
    const spies = [...resources].map(resource => vi.spyOn(resource, "dispose"));
    dispose();
    dispose();
    expect(group.children).toHaveLength(0);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
  });
});
