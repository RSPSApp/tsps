# HDPS porting notes

HDPS implements HDOS-style rendering in TypeScript and TSPS shader code. Its
WebGL and WebGPU shaders use ambient, sun and reverse lighting, contrast-scaled
corner normals, actor face priorities and projection-depth remapping. Stock
actor models use the same lighting
inputs when HDPS is active. Ordinary NPCs write depth. Actors that request a
painter pass use it. Complete kit and equipment definitions retain native
component offsets so hands, arms and shoulders use matching meshes.

Native materials use the original texture values, vertex tint and authored
emission. Native scenery keeps the full HSL lightness range, including black.
Material effects include specular, emissive, wave, waterfall and fluid effects.
WebGPU also uses a Gaussian bloom pass. Native sky meshes and textures draw before
world geometry on both backends, with regional suppression and server sky precedence.
Custom sky defaults off. Native underwater regions include scenery, riverbeds,
water-column depth colour, diagonal placements and corner walls. Non-interactive
geometry uses the shared picking sentinel without changing its packed height or
roof plane, and underwater geometry follows the ordinary scene fog.

RSPS supplies gameplay definitions, collision and interaction menus. Translated
NPC models carry the idle and walk sequences from their authored animation sets.
Scenery carries its authored default animation. Both renderers give explicit
server animations priority. The importer isolates unsupported records and
retains vanilla definitions when a complete translation cannot be resolved.
The asset settings refresh their definitions, worker geometry and renderer
caches during the session. Animation smoothing follows its own setting for
both native and OSRS models. Installed optional cache versions mount during play.
Distant World previews use the visible model's authored idle and walk sequences.

The login toggle has native scroll pieces, 13 cache-derived camera tracks and
native transition fades on both backends. The scroll owns title controls and its
music volume. Optional camera and NPC placement JSON adds 34 paths on the
tested OSRS cache, with Varrock and Falador as the opening scenes.
The title uses the measured v761 field of view and reads cosmetic NPC placements
from the mounted cache. Title NPCs idle and walk using their cached animation
sets and collision-aware wander routes. Compatible merged archives supply the
title's authored layouts and floor heights, including decorative objects.
Gameplay reconciles compatible native structural additions, removals, rotations
and plane changes while retaining stock collision and source interaction tags.
Authored heights keep rigid model seams aligned. Eligible blocked floor surfaces
use native coverage; walkable floors, bridges, custom maps and server overrides
retain their gameplay rules. Native-only static ground decorations can fill
empty slots. Seasonal scenes and scripted movement still need work.

Both renderers read fog and animated point lights from standard and merged map
archives, including instance-chunk rotation. The terrain builder reads compatible
authored paint, floor texture scale and native tint. It blends neighbouring
underlays and overlay edges on the original floor geometry. The shaders use
native mip filtering, palette gamma and the authored ambient haze density by
default. They apply the authored terrain light edges at diagonal walls and
project shadows from static scenery onto the ground. Animated caster updates,
object-level light selection, particles, environment transitions and additional
UI behavior still need work.

The plugin tests can export the production WebGL/WGSL shader sources for actual
browser compilation. Source tests verify translation boundaries and actor packing;
visual checks are still required against HDOS from multiple camera angles.
