import { test } from "node:test";
import assert from "node:assert/strict";
import { bindCamera } from "./camera.ts";

test("camera uses the resized viewport and stops receiving gestures after disposal", (t) => {
  const events = new EventTarget();
  const canvas = new EventTarget() as HTMLCanvasElement;
  const win = globalThis.window;
  Object.defineProperty(globalThis, "window", { value: events, configurable: true });
  t.after(() => {
    if (win === undefined) Reflect.deleteProperty(globalThis, "window");
    else Object.defineProperty(globalThis, "window", { value: win, configurable: true });
  });
  const logical = { width: 600, height: 400 };
  let viewport = logical;
  const camera = bindCamera(canvas, logical, {}, () => viewport);
  const pointer = (type: string, clientX: number) =>
    Object.assign(new Event(type), { button: 0, clientX, clientY: 0, pointerId: 1 });
  viewport = { width: 300, height: 200 };
  canvas.dispatchEvent(pointer("pointerdown", 0));
  events.dispatchEvent(pointer("pointermove", 20));
  assert.deepEqual(camera.current(), { x: 260, y: 200, zoom: 1 });
  events.dispatchEvent(pointer("pointerup", 20));
  camera.resetCamera();
  for (let i = 0; i < 100; i++) camera.advance(0.016);
  assert.ok(Math.abs(camera.current().x - 300) < 0.05);
  const before = camera.current();
  camera.destroy();
  canvas.dispatchEvent(pointer("pointerdown", 0));
  events.dispatchEvent(pointer("pointermove", 50));
  assert.deepEqual(camera.current(), before);
});
