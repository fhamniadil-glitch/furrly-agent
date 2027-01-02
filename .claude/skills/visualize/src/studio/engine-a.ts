// Stable v4 entry point. Implementations import their siblings directly.
export {
  MONOCHROME_TOKENS,
  ACCENT_TOKENS,
  type MonochromeKey,
  type AccentKey,
  type StudioTheme,
  ARCHITECTURAL_EDGE_COLOR,
  ARCHITECTURAL_EDGE_OPACITY,
  ARCHITECTURAL_EDGE_DIM_OPACITY,
  ARCHITECTURAL_EDGE_FOCUS_OPACITY,
  type ClayMaterialOptions,
  createClayMaterial,
  addArchitecturalEdges,
} from "../engines/spatial/materials.ts";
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
export {
  type CutawayCylinderOptions,
  buildCutawayCylinderGeometry,
  cutawayCylinder,
  type BladeRingOptions,
  bladeRing,
} from "../engines/spatial/rotors.ts";
export {
  type ShaftOptions,
  shaft,
  type PipeOptions,
  pipe,
  type SpringOptions,
  spring,
  type GearOptions,
  gear,
  type BaseMountOptions,
  baseMount,
  type BoxPlateOptions,
  boxPlate,
} from "../engines/spatial/mechanics.ts";
export {
  type CombustorRingOptions,
  combustorRing,
} from "../engines/spatial/combustor.ts";
export {
  type FlowRibbonColorStops,
  type FlowRibbonOptions,
  type FlowRibbonUpdateOptions,
  type FlowRibbonHandle,
  flowRibbon,
} from "../engines/spatial/ribbons.ts";
export {
  type GlassVesselOptions,
  buildGlassVesselGeometry,
  glassVessel,
  type LiquidVolumeOptions,
  buildLiquidVolumeGeometry,
  liquidVolume,
} from "../engines/spatial/vessels.ts";
export {
  type PistonPlungerOptions,
  type PistonPlungerHandle,
  pistonPlunger,
} from "../engines/spatial/piston.ts";
export {
  type MistConeOptions,
  type MistConeUpdateOptions,
  type MistConeHandle,
  mistCone,
} from "../engines/spatial/mist.ts";
export {
  type AirVolumeOptions,
  type AirVolumeUpdateOptions,
  type AirVolumeHandle,
  airVolume,
} from "../engines/spatial/air.ts";
export {
  type JetPlumeOptions,
  type JetPlumeUpdateOptions,
  type JetPlumeHandle,
  jetPlume,
} from "../engines/spatial/plume.ts";
export {
  type GasVolumeOptions,
  type GasVolumeHandle,
  gasVolume,
} from "../engines/spatial/gas.ts";
export {
  type CameraPresetConfig,
  type StudioCameraMode,
  type StudioStageOptions,
  type RegisterPartOptions,
  type ScreenBounds,
  type ProjectedAnchor,
  type StudioStage,
} from "../engines/spatial/types.ts";
export {
  projectObjectAnchor,
} from "../engines/spatial/projection.ts";
export {
  createStudioStage,
} from "../engines/spatial/stage.ts";
export {
  type Field,
  type Displace,
  type TissueOptions,
  type TissuePiece,
  ellipsoidField,
  tubeField,
  blendFields,
  grown,
  without,
  squeezeAround,
  weightForVolume,
  buildTissue,
  rideTissue,
} from "../engines/spatial/tissue.ts";
export {
  type CellStreamOptions,
  type CellStream,
  bloodCellGeometry,
  cellStream,
} from "../engines/spatial/cells.ts";
export {
  type WaveSource,
  waveSource,
  type MediumOptions,
  type Medium,
  medium,
  liveCurve,
} from "../engines/spatial/waves.ts";
export {
  blackHole, CATCH, lightBeam, lightPath, traceLight,
  type BlackHole, type BlackHoleState,
} from "../engines/spatial/lensing.ts";
export {
  chargeFlow, conductor, wirePath,
  type ChargeFlow, type Conductor,
} from "../engines/spatial/currents.ts";
export { cloth, type Cloth, type ClothOptions } from "../engines/spatial/cloth.ts";
export {
  along, EARTH_KM, globe, groundKm, isLand, route, toward,
  type GlobeOptions, type Place,
} from "../engines/spatial/globe.ts";
export {
  cutRevolve,
} from "../engines/spatial/shells.ts";
export { tile, lettering, linkArc, type Tile, type TileOptions, type LinkArc } from "../engines/spatial/links.ts";
