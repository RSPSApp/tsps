# 117 HD

Opt in through **xRSPS → 117 HD**. Disabled on fresh installs; explicit choices
persist in browser storage. Turning 117 HD on or off takes effect during play.
117 HD targets 60 FPS by default. Turn off **Unlock FPS** to use the legacy
50 FPS cap. The **Wireframe** setting takes effect after reloading the client.

Lamp glass and torch flames use emissive source faces while their frames retain normal
lighting. Source glow and nearby light spill are 25% dimmer than the initial preview.
WebGPU bloom picks up the bright source faces; WebGL keeps the same glowing cores
and warm light spill. `SMOKE_HD_LIGHTS=1` checks live lantern uniforms and screenshots.
Set the test account to `3092 3502 0` via the worktree's MCP to view Edgeville's lamps.

The RSPS port follows [117HD/RLHD at `828a758e`](https://github.com/117HD/RLHD/tree/828a758e2f3bf16fcb73b8e4d7e62f8451004288).
The settings follow the upstream section order. Both browser renderers support its
day and night settings, authored skies, seasonal themes, color grading, point lights,
directional shadows, and the port's mapped materials. Source and asset notices are
in the [117 HD license](../../../public/images/water/LICENSE-117HD.txt).

In areas where Distant World controls the scene, it sets terrain distance, NPC
previews, and distance fog. 117 HD sets render detail, shaders, lighting, and sky.
Distant World's fog ring applies to the scene in front of either sky renderer.
Fog Off clears distance and ground fog. The Skybox replacement option preserves
scripted models unless the area permits 117 HD to replace them.

The plugin bundles upstream colour, normal and displacement maps at a default
resolution of 256px. The atlas covers 30 cache material entries, 19 ground
recipes and 355 authored material slots, including seasonal foliage variants.
Stone patterns, Falador paving, jagged tiles and roof styles use distinct
upstream assets. Cache textures keep their original UVs by default. Authored
scenery can replace individual face materials and use box, model-axis, world-axis
or custom UVs. Authored translucent materials blend after their images load.
Before then, the original face draws in its usual pass.

Natural ground retains the continuous, world-anchored UV warp; paved patterns
retain straight courses.

Ground recipes cover grass, dirt, sand, gravel, rock, snow, wood, carpets, brick,
marble, tiles and paving. Untextured terrain carries the recipe in its unused U
coordinate; its original colour, geometry and face priorities are preserved.
Terrain normals interpolate neighbouring height-map normals. Player and NPC
normals blend across shared body vertices and are rebuilt from each animated
pose. Rest-pose vertex groups and normal storage are reused; opaque and alpha
geometry share one normal calculation per pose. Actor vertices carry normals and
the original unshaded colours. An additional four-byte word holds the authored
material and UV data. The HD toggle replaces baked shading with smooth lighting.
The local player reuses the existing pose cache across shadow and scene passes.
Architecture uses geometric normals, with detail from material normal maps.
In WebGPU, **Technical → Multithreaded model processing** uses web workers for
animated NPC meshes that need CPU processing. Turning it off builds those meshes
on the main thread. The change takes effect during play.
The upstream texture array uses trilinear mipmaps and up to 8x anisotropic filtering.
Dry grass, soil, sand, gravel and roofs are matte, including the wood-grain
material used by wooden roofs. Rough planks and masonry use subtle highlights.
Reflections use upstream's Phong gloss and the sun's colour
and intensity. HD model textures replace baked directional shading with neutral
brightness, avoiding double shading on brick walls.

Floor water (normal maps, foam, caustics, seabed and shorelines) is 117 HD's
and follows this toggle; with HD off, water uses the vanilla cache texture. HD replacements use a separate texture
array, leaving the original textures available immediately on disable.

Point lights cover the nearest 16 on the active plane. The 2048px shadow map uses
3x3 filtering and a texel-snapped projection. World depth updates at 15 Hz, with immediate
refreshes on teleports, plane changes, environment changes and roof/draw-distance
changes. Missing/loading replacement images retain the cache texture, and layer
zero remains the shared white fallback. Each frame copies cached world depth and
adds current actor shadows, so moving bodies cannot receive shadows from their
previous positions or poses. Smooth normals use triangle facing rather than a
camera-facing flip, keeping silhouette lighting continuous. Shadow bias uses the
geometric face normal. Opaque shadow draws skip material sampling
and normal calculations; cutout shadows retain texture alpha. Point-light searches
refresh at 30 Hz, or immediately after moving a tile or changing planes. Integer terrain corners
fetch only their own height-map normal instead of all four neighbouring normals.
Fragments outside a point light's radius skip its lighting calculation, and matte
materials skip specular calculations.

Seasonal environments, foliage and selected ground materials use the upstream
seasonal options. Ground blending interpolates dominant untextured tile materials
and colors. Color-matched scenery looks up its authored anchor tile. Known
vegetation receives wind and character displacement in the nearby scenery meshes.
Authored baked shadows and water ripples can be hidden on both backends.
Wind follows the active seasonal and quest-dependent environment. Regional water
tint, ground fog, caustics, and underglow blend during ordinary area changes.
The Underwater caustics setting also lights terrain and models in the six
upstream underwater areas.
The Ocellus and reward rooms use animated void materials on their authored geometry.

Architecture uses per-face lighting normals. Authored face rules for scenery
use the placement's area and the copied source tile in instances. Normal and
distant map builds use the same rules. Both HD renderers apply authored material
projections and visibility to static, instanced and animated scenery in scene
and shadow draws. Authored material projection also applies to NPCs, spot
graphics and projectiles. NPCs and spot graphics resolve scoped materials using
their current tile, including the original source tile in copied map regions.
The browser owns display synchronization and validates GPU programs through
WebGL or WebGPU.

**117 HD → General → Draw distance** supports up to 184 tiles. Distant World can extend the horizon when it controls the scene.
Static map loading expands to cover that view without widening the server's
simulation window. Static scenery is grouped into 8×8-tile chunks, with cached
bounds and separate full/far geometry selected per chunk. Visible ranges retain
multi-draw batching; single-draw devices coalesce contiguous terrain ranges.
The full-detail radius follows **Detail distance**. Material normal maps, local
lights and detailed shadows fade between 24 and 48 tiles; distant surfaces use
albedo, geometric/terrain normals and ambient/sun lighting.
Dynamic fog uses the region's density and the current view distance. Static fog
uses your depth setting. Fog height limits the ring around the player in tiles
above ground and defaults to 16 tiles. Fog fades toward the top of the ring, and
the sky draws behind it.
A height of 0 applies fog at any elevation. The renderer keeps tall scenery
within draw distance even beyond the ring's full density distance.
Roof pieces include reverse-facing indices that reuse their original vertices
and UVs, so looking up through the eaves sees the roof underside instead of
sky. This also applies with HD disabled and to far/animated roof geometry.

Map workers build simplified distant terrain and merge the remaining static
scenery once per load or loc rebuild. Smooth untextured 2×2 floor patches use a
coarser mesh with exact edges against detailed patches and neighbouring chunks.
Water, bridges, material transitions, ground beneath scenery and abrupt height
changes retain their original triangles. Only closed props without ground contouring
cluster interior vertices in quarter-tile cells and discard collapsed faces;
open meshes, floor meshes, ground-conforming meshes (including baked ModelData
contours) and outer planes retain their exact geometry
so adjoining ditch, wall and roof pieces stay joined. Distant batches omit the
existing low-detail decoration/interior categories. Nearby models are never
mutated. Ground items remain in the full-detail tier. Larger distances require
more loaded maps and extra cached mesh memory; actual FPS gains depend on the scene.

Shadow passes cull against the light's frustum and retain full geometry. **Remove
shadow pop-in** also includes loaded off-screen casters. The shadow distance and
quality settings control the projection and map size, with cached world depth and
current actor poses.

Both renderers expose HD texture resolution, anisotropic filtering, scene resolution,
and anti-aliasing. The device limits MSAA and filtering levels. WebGPU's **Depth-aware AO** filters and upsamples
half-resolution ambient occlusion using scene depth to preserve object edges; turning it off
restores the original half-resolution box blur. It requires **Ambient occlusion** to be on.
These settings apply immediately and persist with the other plugin settings.

WebGPU also uses the same 8-tile chunk bounds, fog/camera culling, full/far scenery meshes,
terrain draw coalescing and distant-lighting fade as WebGL. Full and far draws share the
baked vertex/index buffers; animated objects update both tiers. Shadows cull full-detail
loaded scenery against the light frustum, including off-screen casters. World depth refreshes
at 15 Hz (or immediately after moving two tiles, changing plane/environment/distance/roofs),
then copies to a target with current actor shadows each frame. Unchanged actor data skips
the texture upload. Boat decks retain full geometry in their moving coordinate space.

Run `yarn test:hd` in `client`. To generate the optional WebGL browser check:
`yarn test:hd /tmp/elvarg-hd-shader-check.html`.
The focused distance/mesh checks can be run with
`node --import tsx tests/scenery-distance.test.ts` in `client`.

The existing browser smoke test also checks these WebGPU paths, including GPU pixel fixtures,
live toggle changes, camera motion and resize:
`CLIENT_URL='http://localhost:<worktree-port>/?username=<name>&password=<pass>&mobile=1' SMOKE_ENABLE_HD=1 SMOKE_EXPECT_HD=1 SMOKE_EXPECT_WORLD=1 SMOKE_HD_QUALITY=1 node client/tests/webgpu-smoke.browser.cjs`.
Screenshots are saved in `client/tests/artifacts/`.
Add `SMOKE_HD_OPTIMISATIONS=1` on a desktop URL (omit `mobile=1`) to check default-detail
scenery draw savings at 25/90/160 tiles and shadow-cache refreshes. Mobile profiles keep
their existing distance caps.

117HD-derived data and assets use the license at `textures/LICENSE-117HD.txt`.
Texture credits are in `textures/000_licenses.txt`. Refresh the material atlas
and face profiles together from the same RLHD checkout so their slot IDs agree.
Run both commands from the repo root.

```sh
python3 client/scripts/hd/import-materials.py /path/to/RLHD
python3 client/scripts/hd/import-face-overrides.py /path/to/RLHD
```

The material importer reads RLHD's material definitions, model overrides and
textures. The face importer also reads the upstream game-value IDs and area
bounds to match models to their rules and locations. Bump `CACHE_FORMAT` in
`MapSquareCache.ts` when regenerated face profiles change packed materials or
UVs so the client rebuilds stored map squares.

## Default world-geometry cost (review measurement, 3 December 2026)

This branch changes the world vertex layout even when the graphics plugin is off.
This cost needs maintainer acceptance before merge; the measurements below do not
establish that it is acceptable on handhelds or fix the default-path regression.

Measured with the same local latest cache, against main `b2270159d1`, using
`SceneBuilder.buildScene(x - 6, y - 6, 76, 76, true, LocLoadType.MODELS)`,
`getSceneLocs(..., 6, 3)` and `addSceneModels(..., minimizeDrawCalls=true)`.
No graphics plugin was instantiated: these are the default/off scenery builds,
excluding terrain, actors, texture storage and GPU driver overhead. The used
vertex bytes are `vertexBuf.offset * vertexBuf.stride`; draw commands include
opaque, alpha and both LOD lists. MB below means decimal bytes / 1,000,000.

| Scene origin | Main vertex MB | Branch vertex MB | Increase | Main / branch draw commands |
| --- | ---: | ---: | ---: | ---: |
| Lumbridge | 4.87 | 8.34 | 71.1% | 689 / 1323 |
| Varrock | 14.69 | 24.45 | 66.4% | 1031 / 1674 |
| Falador | 15.63 | 25.94 | 65.9% | 783 / 1550 |

The same fixed world layout is used when the plugin is enabled; enabling it does
not remove this allocation. An enabled full-scene rendering comparison was not
measured. The default/off figures above include any changed vertex sharing and
batching, rather than assuming that the stride ratio alone predicts scene cost.
Transferred/cache vertex payloads and uploaded GPU vertex data carry these bytes;
this is not a measurement of total browser RAM or total GPU memory.

The isolated packing runs took Lumbridge: 533 / 881 ms, Varrock: 1021 / 1890 ms, Falador: 912 / 1466 ms (main / branch). These were single runs in
concurrent processes, including scene construction, so their timing is noisy and
cannot establish a frame-rate or latency regression. No browser frame time was
measured. A production acceptance decision still needs target-device profiling,
or a separate change that keeps the 12-byte layout while this plugin is off.
