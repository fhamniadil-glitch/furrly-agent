import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { along, EARTH_KM, globe, groundKm, isLand, route, toward } from "./globe.ts";

const sydney = { lat: -33.87, lon: 151.21 }, newYork = { lat: 40.71, lon: -74.01 }, london = { lat: 51.51, lon: -0.13 };

test("distances on the ground are the real ones", () => {
  // Great-circle distances published for these pairs: about 15,990 km and 5,570 km.
  assert.ok(Math.abs(groundKm(sydney, newYork) - 15990) < 40, String(groundKm(sydney, newYork)));
  assert.ok(Math.abs(groundKm(london, newYork) - 5570) < 20, String(groundKm(london, newYork)));
  assert.ok(Math.abs(groundKm({ lat: 90, lon: 0 }, { lat: 0, lon: 77 }) - EARTH_KM * Math.PI / 2) < 1);
});

test("a route starts at the first place, heads for the second and has the length it is given", () => {
  const whole = groundKm(sydney, newYork), cable = route({ radius: 2 });
  assert.ok(along(sydney, newYork, 0).distanceTo(toward(sydney)) < 1e-9);
  assert.ok(along(sydney, newYork, whole).distanceTo(toward(newYork)) < 1e-6);
  for (const km of [500, 6000, 16000]) {
    cable.set(sydney, newYork, km);
    assert.ok(Math.abs(cable.at(0).angleTo(cable.at(1)) * EARTH_KM - km) < 1, `${km} km`);
  }
});

test("land is where it should be", () => {
  const land: Record<string, [number, number]> = { sahara: [23, 10], brazil: [-10, -52], australia: [-25, 134], siberia: [62, 100], kansas: [38, -98], antarctica: [-85, 40] };
  const sea: Record<string, [number, number]> = { pacific: [0, -150], atlantic: [30, -40], indian: [-25, 80], southern: [-60, 0], arctic: [89, 0] };
  for (const [name, [lat, lon]] of Object.entries(land)) assert.equal(isLand({ lat, lon }), true, name);
  for (const [name, [lat, lon]] of Object.entries(sea)) assert.equal(isLand({ lat, lon }), false, name);
  assert.equal(isLand({ lat: -25, lon: 134 + 360 }), true, "a full turn is the same place");
});

test("the globe turns so that a chosen direction faces the front", () => {
  const earth = globe({ radius: 2, spacing: 6 }), front = toward(london), side = toward({ lat: 51.51, lon: 40 });
  earth.face(front, side);
  assert.ok(front.clone().applyQuaternion(earth.group.quaternion).distanceTo(new THREE.Vector3(0, 0, 1)) < 1e-6);
  assert.ok(side.clone().applyQuaternion(earth.group.quaternion).x > 0, "and the second one lies to the right");
  assert.ok(earth.dots > 100);
});

test("a spacing that would never end is refused", () => {
  for (const spacing of [0, -2, NaN]) assert.throws(() => globe({ spacing }), RangeError);
});
