/**
 * WGSL for hd-clutter.ts: the 117 HD WebGPU grass layer. group(0) is the scene uniforms;
 * group(1) carries the HD sun, ambient and fog so blades are lit and fogged like the ground.
 *
 * Every blade vertex carries its root, its offset from the root, a wind phase, a tip factor
 * (0 base, 1 tip) and a density rank. Blades thin out with distance (a blade shows while its rank
 * is under the density there) and shrink into the ground at the edge of the band, so the far edge
 * never pops and no transparency sorting is needed. World Y points down.
 */

import { HD_ATMOSPHERIC_FOG_WGSL, hdMistWgsl } from "./hd-lighting.wgsl";
import { SCENE_UNIFORMS_WGSL } from "../../../../render/webgpu/shaders/sceneUniforms.wgsl";
import { SCENE_FOG_WGSL } from "../../../../render/webgpu/shaders/sceneFog.wgsl";

export const HD_CLUTTER_WGSL = `
${SCENE_UNIFORMS_WGSL}
const FOG_CORNER_ROUNDING: f32 = 0.0;
${SCENE_FOG_WGSL}

struct ClutterLight {
    ambient: vec4<f32>, // linear color and winter theme flag
    directional: vec4<f32>,
    lightDirection: vec4<f32>,
    fogColor: vec4<f32>,
    fog: vec4<f32>, // start, end (tiles), atmospheric density, camera height
    mist: vec4<f32>, // HdMist.ts u_hdMist
    fogBounds: vec4<f32>,
};

@group(1) @binding(0) var<uniform> light: ClutterLight;
${hdMistWgsl("light.mist")}
${HD_ATMOSPHERIC_FOG_WGSL}
// Density is full up to DENSE_DISTANCE and falls to FAR_DENSITY by THIN_DISTANCE; blades then
// shrink away between SHRINK_START and SHRINK_END. Mirrored in hd-clutter.ts.
const DENSE_DISTANCE: f32 = 10.0;
const THIN_DISTANCE: f32 = 30.0;
const FAR_DENSITY: f32 = 0.2;
const SHRINK_START: f32 = 28.0;
const SHRINK_END: f32 = 36.0;
const SWAY: f32 = 0.025;

struct ClutterOut {
    @builtin(position) position: vec4<f32>,
    @location(0) v_color: vec3<f32>,
    @location(1) v_edgeFog: f32,
};

@vertex
fn vs_clutter(
    @location(0) a_root: vec3<f32>,
    @location(1) a_offset: vec3<f32>,
    @location(2) a_blade: vec3<f32>, // wind phase, tip factor, density rank
    @location(3) a_color: vec3<f32>,
) -> ClutterOut {
    let phase = a_blade.x;
    let tip = a_blade.y;
    let rank = a_blade.z;
    let delta = abs(a_root.xz - scene.u_playerPos);
    let dist = length(a_root.xz - scene.u_playerPos);
    let density = mix(1.0, FAR_DENSITY, smoothstep(DENSE_DISTANCE, THIN_DISTANCE, dist));
    let size = select(0.0, 1.0 - smoothstep(SHRINK_START, SHRINK_END, dist), rank < density);

    // Gusts travel across the field; each blade adds its own flutter.
    let gust = sin(scene.u_currentTime * 0.9 + a_root.x * 0.35 + a_root.z * 0.2) * 0.6 + 0.4;
    let flutter = sin(scene.u_currentTime * 2.3 + phase);
    var world = a_root + a_offset * size;
    world.x += (gust + flutter * 0.35) * tip * SWAY * size;
    world.z += (gust * 0.5 + cos(scene.u_currentTime * 1.9 + phase) * 0.3) * tip * SWAY * size;

    let clip = scene.u_projectionMatrix * (scene.u_viewMatrix * vec4<f32>(world, 1.0));

    // Lit like the ground under it (normal straight up), plus a little light through the blade.
    let up = vec3<f32>(0.0, -1.0, 0.0);
    let sun = max(dot(up, light.lightDirection.xyz), 0.0);
    let winter = light.ambient.w > 0.5 && a_root.x >= 960.0 && a_root.x < 4032.0 && a_root.z >= 2048.0 && a_root.z < 4224.0;
    let underlaySnow = vec3<f32>(min(70.0 / 127.0, max(a_color.r, max(a_color.g, a_color.b)) + 40.0 / 127.0));
    let blade = select(a_color, underlaySnow, winter);
    var color = blade * (light.ambient.rgb + light.directional.rgb * (sun * 0.85 + 0.15 * tip));
    let squareDist = max(delta.x, delta.y);
    var fog: f32;
    var edgeFog = 0.0;
    if (scene.u_fogHeight > 0.0) {
        let offset = world.xz - scene.u_playerPos;
        let heightFactor = sceneFogHeight(world.y);
        if (light.fog.z > 0.0) {
            edgeFog = hdSceneEdgeFog(world.xz, light.fogBounds.xy, light.fogBounds.zw) * heightFactor;
        }
        let ring = hdAtmosphericFog(vec3<f32>(offset.x, 0.0, offset.y), light.fog.y, light.fog.z) * heightFactor;
        fog = max(smoothstep(0.0, 1.0, sceneFogFactor(world)), max(ring, edgeFog));
    } else {
        let rangeFog = select(0.0, smoothstep(light.fog.x, max(light.fog.x + 0.001, light.fog.y), squareDist), light.fog.y > 0.0);
        let camera = vec3<f32>(scene.u_cameraPos.x, light.fog.w, scene.u_cameraPos.y);
        fog = max(rangeFog, hdAtmosphericFog(world - camera, light.fog.y, light.fog.z));
    }
    // The blades stand in the same low-lying mist as the ground, then the distance fog.
    color = mix(color, light.fogColor.rgb, hdMistAmount(world));
    color = mix(color, light.fogColor.rgb, fog);

    var out: ClutterOut;
    // gl-matrix clip coords are GL-style (z in [-w, w]); WebGPU wants [0, w].
    out.position = vec4<f32>(clip.x, clip.y, (clip.z + clip.w) * 0.5, clip.w);
    out.v_color = color;
    out.v_edgeFog = edgeFog;
    return out;
}

@fragment
fn fs_clutter(in: ClutterOut) -> @location(0) vec4<f32> {
    if (in.v_edgeFog >= 1.0) { discard; }
    return vec4<f32>(in.v_color, 1.0);
}
`;
