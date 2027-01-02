# Studio Engines — Type-Exact Primitive Reference (`v4.0`)

Every scene exports `globalThis.STUDIO_SCENE = { mount }` returning `{ setFocus(ids, accents), setReveal(ids), setCamera(preset, zoom), resetCamera(), setTheme(theme), resize(), getCalloutPos(id), update(dt, sim, params, step) }`.

## Color Lock Tokens

| Structural (`MONOCHROME_TOKENS`) | Hex | Active Focus / Forces (`ACCENT_TOKENS`) | Hex |
| :--- | :--- | :--- | :--- |
| `clayLight` (outer housings, plates, ceramic tiles) | `#f1f0ea` | `orange` (drive, energy, primary focus) | `#e05a1e` |
| `clayMid` (secondary casings, inner baffles) | `#d6d4cc` | `cobalt` (cool flow, reads, data) | `#2563eb` |
| `clayDark` (structural frames, collars) | `#9b9991` | `ember` (heat, pressure, combustion, evictions) | `#ef4444` |
| `graphite` (shafts, fasteners, machined metal) | `#4b4e54` | `teal` (verified state, clean signal/mist) | `#0d9488` |
| Light backdrop `#f6f5f0` · Dark obsidian `#111317` | — | `gold` (compression, torque, wireless charge) | `#d69624` |

---

## Engine A — 3D Physical CAD Studio (`src/studio/engine-a.ts`)

Route **every** physical object, machine, fluid/thermal/optical device, instrument, vehicle, astronomical body, or organ here. Pair with `studioPage({ hint: "Drag to orbit · Scroll to zoom" })`.

**Craft Rules:**
1. **No floating parts:** connect sub-assemblies with `strut()`/`strutBatch()`, collars, or flanges.
2. **Clear bottom chrome:** aim camera `target[1]` slightly negative (e.g. `-0.20`) so subjects clear the subtitle pill and `Tune` drawer.
3. **Local anchors:** `registerPart(id, obj, { anchor, accent })` uses coordinates in `obj`'s local space.
4. **Sim-driven hiding & visual honesty:** set `obj.userData.hiddenBySim = true` (or toggle a child group) so `stage.render()` reveal glides never override it; pass `{ inferred: true }` on `registerPart()` or `createSurfaceMaterial()` for undisclosed internal reconstructions (renders translucent frosted styling + auto-shows the quiet `"Translucent parts inferred"` pill).
5. **Sculpted CAD + Volumetric GLSL:** use `loftedShell`/`airfoilWing`/`curvedRim`/`tunedStrings` for compound-curved subjects (never stacked rectangular boxes), `createSurfaceMaterial({ lockColor: true })` for natural wood/bronze/felt/rubber/copper/tissue, `InstancedMesh` helpers (`forgedWheel`, `fastenerRing`, `finArray`, `strutBatch`) for 1-draw-call density, and GLSL shaders (`airVolume`, `jetPlume`, `combustorRing`, `mistCone`, `flowRibbon`) for invisible forces.

### All 26 Primitives (Type-Exact)

| Export | Options / Return | Purpose |
| :--- | :--- | :--- |
| `createStudioStage` | `(canvas, { theme?, frustumSize?, cameraMode?: "ortho"\|"telephoto", fov?: 26, gtao?: true, gtaoIntensity?: 0.54, gtaoRadius?: 0.30, cameraPresets?, initialCamera?, pixelRatioCap? })` | 4× MSAA `EffectComposer` + `GTAOPass` + `OutputPass`, softbox PMREM, damped `OrbitControls`, Director bridge (`registerPart`, `setFocus`, `setReveal`, `goToCamera`, `resetCamera`, `setCameraPreset`, `projectAnchor`, `setTheme`, `render`, `resize`, `dispose`). |
| `loftedShell` | `{ stations: [{ x, points: [y, z][] }], subdivisions?: 4, closed?: false, wallThickness?: 0.04, capEnds?: true, tone?, finish?, repeat?, roughness?, metalness?, clearcoat?, glass?, tintHex?, opacity?, edgeThresholdDeg?: 22, material? }` | Multi-station Catmull-Rom compound-curved CAD shells (bodies, fuselages, cowlings, hulls). |
| `airfoilWing` | `{ span, rootChord, tipChord?, naca?: "2412", sweep?, dihedral?, twistDeg?, centered?: true, chordSegments?: 12, tone?, finish?, clearcoat?, roughness?, metalness?, edgeThresholdDeg?: 24 }` | Analytical NACA 4-digit swept/tapered/twisted wing, spoiler, or fin (chord `+X`, span `Z`). |
| `curvedRim` | `{ contour: [x, z][], height, wallThickness?: 0.08, y0?: 0, closed?: true, subdivisions?: 6, tone?, finish?: "lacquer", clearcoat?: 0.92, tintHex?, lockColor?, edgeThresholdDeg?: 28 }` | Thick-walled vertically extruded smooth 2D contour (grand piano rims, cabinets, cowls). |
| `tunedStrings` | `{ strings: [{ from, to, radius?, copper? }], showPins?: true, pinHeight?: 0.085 }` → `{ group, update(dt, { activeIndices?, amplitude?, freqHz? }) }` | Steel & copper-wound acoustic strings + instanced brass pins + live standing-wave vibration. |
| `createSurfaceMaterial` | `(tone?, { finish?: "carbon"\|"brushed"\|"hexMesh"\|"panelSeams"\|"tread"\|"woodGrain"\|"lacquer"\|"felt"\|"castBronze", repeat?, bumpScale?, roughness?, metalness?, clearcoat?, clearcoatRoughness?, glass?, tintHex?, darkTintHex?, opacity?, lockColor?: false, side? })` | Cached procedural PBR `DataTexture` material + optional clearcoat/glass (`lockColor: true` keeps natural hue under `focus[]`). |
| `forgedWheel` | `{ radius?: 0.38, width?: 0.28, spokes?: 5, faceSign?: 1\|-1, caliperAngleRad?, caliperAccent? }` → `{ group, spinGroup }` | Lathe tire + tread, concave rim, Y-spokes, lug bolts, drilled rotor, 6-piston caliper. |
| `fastenerRing` | `{ radius, count?: 8, boltRadius?: 0.014, boltHeight?: 0.016, axis?: "x"\|"y"\|"z", tone? }` | `N` hex bolts/rivets in 1 draw call. |
| `finArray` | `{ count, spacing, w, h, d, axis?: "x"\|"y"\|"z", tiltRad?, tone?, finish? }` | `N` cooling fins, louvers, ribs, or strakes in 1 draw call. |
| `strut` / `strutBatch` | `strut({ from, to, r?, tone?, finish?, segments? })` · `strutBatch({ segments: [{ from, to, r? }], r?, tone?, finish? })` | Brushed cylindrical rods, wishbones, pylons, pins, or trusses (`strutBatch` = 1 draw call). |
| `cutawayCylinder` | `{ length, rOuter, rInner, rOuterEnd?, rInnerEnd?, openDeg?, startDeg?, x0?, axis?: "x"\|"y"\|"z", tone?, metalness?, roughness?, segments?: 84, edgeThresholdDeg?: 26 }` | Watertight thick-walled revolved shell/cone with closed end caps and cutaway faces. |
| `bladeRing` | `{ rHub, rTip, blades, chord?, thick?, twistDeg?, pitchDeg?, noseLen?, x?, hubLength?, tone?, hubTone? }` | Hub + optional spinner nose + `N` twisted airfoil blades along `X` (spin `.rotation.x`). |
| `combustorRing` | `{ rInner, rOuter, length, cans?, x?, tone?, openDeg? }` | Annular burner liner + fuel nozzles + GLSL flames (`group.userData.flameMeshes`). |
| `shaft` | `{ length, r, x0?, tone?, collars?, metalness?, roughness? }` | Coaxial turned shaft along `X` with beveled collars. |
| `pipe` | `{ points: [x,y,z][], r, tone?, tubularSegments?, radialSegments?, metalness?, roughness?, flanges? }` | Smooth Catmull-Rom `TubeGeometry` conduit with end flanges. |
| `spring` | `{ r, length, turns, wireR?, axis?: "x"\|"y"\|"z", tone?, tubularSegments?, radialSegments? }` | 3D helical spring with capped wire ends. |
| `gear` | `{ teeth, module, thickness, boreR?, axis?: "x"\|"y"\|"z", tone?, bevel? }` | Extruded involute-style spur gear with bore and bevel. |
| `glassVessel` | `{ height, rOuter, rInner, rOuterTop?, rInnerTop?, y0?, openDeg?, startDeg?, neckHeight?, neckROuter?, neckRInner?, shoulderHeight?, baseThick?, opacity?, segments?, axis?: "y"\|"x", color?, edgeThresholdDeg? }` | Watertight frosted-glass cutaway bottle, flask, syringe barrel, or chamber. |
| `liquidVolume` | `{ height, radius, y0?, openDeg?, startDeg?, color?, opacity?, segments? }` | Cutaway liquid column along `Y` with luminous top meniscus rim. |
| `gasVolume` | `{ height, radius, y0?, openDeg?, startDeg?, color?, opacity?, segments? }` → `{ group, setHeight(h), setColor(c), setOpacity(o) }` | Compressible cutaway gas/vapor cylinder along `Y` with live setters. |
| `boxPlate` | `{ w, h, d, tone?, finish?, repeat?, roughness?, metalness?, clearcoat?, tintHex?, lockColor?, bevel?, bevelSegments?, edgeThresholdDeg? }` | Auto-beveled (`RoundedBoxGeometry`) structural plate/block (`bevel: 0` for sharp box). |
| `pistonPlunger` | `{ r, headLength?, rodLength?, springTurns?, withSpring?: boolean, axis?: "x"\|"y", tone?, rodTone? }` → `{ group, setStroke(offset) }` | Piston head + O-rings + rod + cap + optional return spring. |
| `mistCone` | `{ origin, length, startRadius?, endRadius?, count?, color?, speed?, dropletRadius?, opacity?, direction? }` → `{ group, update(dt, opts) }` | Volumetric spray veil + instanced micro-droplet cone. |
| `baseMount` | `{ y, radius? }` | Radial Gaussian contact shadow + architectural ground ring (Light & Dark). |
| `airVolume` | `{ x0, length, rInner, rOuter, rInnerEnd?, rOuterEnd?, intakeFlare?, color?, secondaryColor?, opacity?, speed?, puffCount?, swirl? }` → `{ group, update(dt, opts) }` | Seamless 360° GLSL fBM mist shells + soft vapor puffs for wide diffused airflow/cooling. |
| `jetPlume` | `{ x0, length, rStart, rEnd?, speed?, intensity?, opacity?, sparkCount?, machDiamonds? }` → `{ group, update(dt, opts) }` | Supersonic core + Mach shock diamonds + crimson shear sheath + ember streaks. |
| `flowRibbon` | `{ curves: [x,y,z][][], radius?, color, colorStops?: { start, mid?, end?, midAt? }, speed?, particleCount?, opacity?, swirlAmp?, swirlFreq? }` → `{ group, update(dt, opts) }` | Feathered crossed aerodynamic ribbon + speed motes for narrow channeled conduits. |
| `createClayMaterial` / `addArchitecturalEdges` | `(tone?, { roughness?, metalness?, side? })` · `(mesh, thresholdDeg?, { color?, opacity? })` | Color-locked matte-clay material & hairline `EdgesGeometry` helper for custom meshes. |

---

## Engine C — 2D Tactile Conceptual Studio (`src/studio/engine-c.ts`)

Route **every** conceptual/abstract topic (algorithms, data structures, protocols, distributed systems, ML/transformers, math, finance, circuits) here. Pair with `studioPage({ hint: "" })` and **max 1 outer-margin callout** (`place: "top"` or `"bottom"`).

**Design Rules:** Braun/Rams hardware instrument on `#f6f5f0` paper (matte-ivory `#eceae2` ceramic tiles on `#111317` dark obsidian is an intentional high-contrast token). Zero nested dashed SaaS boxes, zero top banners, zero badge soup. Map sequences/queues/registers to `strip`, active pools/windows/recency rails to `track`, bidirectional channels to `flowPipe` (`±laneOffset`), and endpoints/states/trees to `stageNode`. Always call `stage.removeMissing(activeIds)` at the end of dynamic sync.

| Method on `stage` (`createEditorialStage(canvas, { width, height, theme })`) | Options | Purpose |
| :--- | :--- | :--- |
| `stage.strip(id, spec)` | `{ x, y, eyebrow?, items: [{ id, key, active?, occupied?, dimmed?, accent? }], itemW?, itemH?, gap?, group?, visible? }` | Mechanical switchboard / index strip with depressing keycaps. |
| `stage.track(id, spec)` | `{ x, y, eyebrow?, slots, tiles: [{ id, key, sublabel?, state?: "idle"\|"active"\|"promoted"\|"evicting", accent? }], evictedTiles?, slotW?, slotH?, gap?, evictEdge?, leftTick?, rightTick?, evictLabel?, showLinks?, group?, visible? }` | Milled rail with numbered cavities, parabolic lift-arc spring reorder, and drop-off eviction. |
| `stage.arcLink(id, spec)` | `{ from, to, active?, pulse?, accent?, curveDip?, pulseSpeed?, group?, visible? }` | Whisper-thin inactive Bézier pointer; illuminates with single gliding pulse dot when active. |
| `stage.stageNode(id, spec)` | `{ x, y, w?, h?, r?, shape?: "tile"\|"circle", value, sublabel?, state?: "idle"\|"active"\|"muted", accent?, group?, visible? }` | Minimal ceramic tile or instrument dial circle for endpoints, states, or graph nodes. |
| `stage.flowPipe(id, spec)` | `{ from, to, rate?, active?, accent?, label?, laneOffset?, arrowhead?, group?, visible? }` | Hairline conduit with animated packet beads (`±laneOffset` for opposing lanes). |
| `stage.removeMissing(activeIds)` | `(activeIds: Set<string> \| string[])` | Prunes stale dynamic elements no longer present on the current step or variant. |

### Short keys on phones and tablets

The Engine C starter uses `withShortKeys` from `src/studio/short-keys.ts` for one strip over one rail. It fits single-symbol keys with short numeric values. Keep the heading and any direction label specific to the lesson. Use an empty string for unused ticks. The generic track defaults describe cache eviction.

```js
const stage = withShortKeys(createEditorialStage(canvas, options), options.cameraPresets, {
  heading: "ACTIVE", direction: "",
});
// Inside update(dt, sim, params, step), before strip() and track()
stage.setStep(step);
```

Use `engine: "C"`, `shortKeys: true` and a presentation mode in `studioPage`. The adapter uses the authored camera and the first top or bottom annotation. Below 960 pixels wide and on short landscape screens, it allocates space for captions and Tune, then positions the rows in stage coordinates so links and gestures still follow the tiles. Larger windows use the original geometry. For free-form diagrams, long labels and multiple rails, use `createEditorialStage` directly and omit `shortKeys`.

Run full `check-studio.mjs` to measure projected labels on the first and last steps. Also inspect the busiest step with the maximum number of tiles, a dropped tile if applicable, and both panels open. Switch orientation and confirm that captions can scroll when space is tight. See [the cache example](../examples/lru-studio/phone-layout.mjs) for a builder that preserves historical exports.
