// Stable v4 entry point. Implementations import their siblings directly.
export {
  type SurfaceFinish,
  getSurfaceTextures,
  type SurfaceMaterialOptions,
  createSurfaceMaterial,
} from "../engines/spatial/surfaces.ts";
export {
  createStudioSoftboxScene,
} from "../engines/spatial/lighting.ts";
export {
  type LoftStation,
  type LoftedShellOptions,
  buildLoftedShellGeometry,
  loftedShell,
  type AirfoilWingOptions,
  airfoilWing,
} from "../engines/spatial/shells.ts";
export {
  type FastenerRingOptions,
  fastenerRing,
  type FinArrayOptions,
  finArray,
  type ForgedWheelOptions,
  type ForgedWheelHandle,
  forgedWheel,
  type StrutOptions,
  strut,
  type StrutSegment,
  type StrutBatchOptions,
  strutBatch,
} from "../engines/spatial/hardware.ts";
export {
  type CurvedRimOptions,
  curvedRim,
  type StringSpec,
  type TunedStringsOptions,
  type TunedStringsHandle,
  tunedStrings,
} from "../engines/spatial/instruments.ts";
