// Hd.m uploads -facePriority/8 for dynamic meshes. Native main.vert changes
// only projection Z coefficients, using 6144 model units and a 1.5 scale.
// Browser view coordinates use tiles, so both distances divide by 128.
export const HDPS_DEPTH_GLSL = `
float hdpsProjectionDepth(float clipZ, float viewZ, float priority, float projectionTranslation) {
    float depthScale = -priority * (1.5 / 8.0 / 128.0);
    if (depthScale == 0.0) return clipZ;
    float depthOffset = 6144.0 / 128.0;
    float scaledOffset = depthOffset / (depthScale + depthOffset);
    float delta = 1.0 - scaledOffset;
    float offset = (-delta * delta * projectionTranslation) / depthScale;
    return clipZ + offset * viewZ + projectionTranslation * (scaledOffset * scaledOffset - 1.0);
}
vec4 hdpsPriorityProjection(vec4 viewPos, mat4 projection, uint priority) {
    vec4 clip = projection * viewPos;
    clip.z = hdpsProjectionDepth(clip.z, viewPos.z, float(priority), projection[3].z);
    return clip;
}
// Ml.g places overlay fades 0.5 source shift units ahead of the underlay.
// Change depth alone: moving view Z also moves the fade's screen-space edges.
float hdpsTerrainBlendDepth(float clipZ, float viewZ, float clipW, float projectionTranslation) {
    float nativeDepth = hdpsProjectionDepth(clipZ, viewZ, 4.0, projectionTranslation);
    // The source remap converges, then reverses beyond its native depth range.
    // Reserve two D24 steps against roundoff at extended browser distances.
    return min(nativeDepth, clipZ - clipW * (4.0 / 16777215.0));
}
// Give authored scenery precedence over coplanar opaque fallback faces. Offset
// depth only, keeping the fallback visible wherever authored geometry ends.
// Limit the offset to six D24 steps and a quarter of a model unit.
float hdpsFallbackSceneryOffset(float clipW, mat4 projection) {
    if (clipW <= 0.0) return 0.0;
    const float recess = 0.25 / 128.0;
    float delta = projection[2].w != 0.0
        ? abs(projection[3].z) * recess / (clipW + recess)
        : abs(projection[2].z) * recess;
    return min(delta, clipW * (12.0 / 16777215.0));
}`;

export const HDPS_DEPTH_WGSL = `
fn hdpsProjectionDepth(clipZ: f32, viewZ: f32, priority: f32, projectionTranslation: f32) -> f32 {
    let depthScale = -priority * (1.5 / 8.0 / 128.0);
    if (depthScale == 0.0) { return clipZ; }
    let depthOffset = 6144.0 / 128.0;
    let scaledOffset = depthOffset / (depthScale + depthOffset);
    let delta = 1.0 - scaledOffset;
    let offset = (-delta * delta * projectionTranslation) / depthScale;
    return clipZ + offset * viewZ + projectionTranslation * (scaledOffset * scaledOffset - 1.0);
}
fn hdpsPriorityProjection(viewPos: vec4<f32>, projection: mat4x4<f32>, priority: u32) -> vec4<f32> {
    let clip = projection * viewPos;
    return vec4<f32>(clip.xy, hdpsProjectionDepth(clip.z, viewPos.z, f32(priority), projection[3].z), clip.w);
}
fn hdpsTerrainBlendDepth(clipZ: f32, viewZ: f32, clipW: f32, projectionTranslation: f32) -> f32 {
    let nativeDepth = hdpsProjectionDepth(clipZ, viewZ, 4.0, projectionTranslation);
    return min(nativeDepth, clipZ - clipW * (4.0 / 16777215.0));
}
fn hdpsFallbackSceneryOffset(clipW: f32, projection: mat4x4<f32>) -> f32 {
    if (clipW <= 0.0) { return 0.0; }
    let recess = 0.25 / 128.0;
    let delta = select(abs(projection[2].z) * recess,
        abs(projection[3].z) * recess / (clipW + recess), projection[2].w != 0.0);
    return min(delta, clipW * (12.0 / 16777215.0));
}`;
