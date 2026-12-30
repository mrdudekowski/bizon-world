import {it,expect} from "vitest";
import {worlds,groundGeometry,groundHeight,PITCH} from "./land";
it.each(worlds)("keeps the DSR158 planted on %s with an unbroken horizon", kind => {
  const mesh = groundGeometry(kind,true);
  mesh.computeBoundingBox();
  expect(mesh.boundingBox!.min.x).toBeLessThan(-60);
  const y = groundHeight(kind,0,0);
  expect(y).toBeGreaterThan(-.5625);
  expect(y).toBeLessThan(-.54);
  expect(mesh.getAttribute("position").array.every(Number.isFinite)).toBe(true);
  expect(mesh.getAttribute("normal").getY(0)).toBeGreaterThan(0);
  mesh.dispose();
});
it("fits exactly 48 pitches to the unrolled casing",()=>expect(PITCH*48).toBeCloseTo(Math.PI*1.125));
