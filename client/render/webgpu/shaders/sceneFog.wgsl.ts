export const SCENE_FOG_WGSL = `
// World Y points down. Fade the top 40% of a finite fog layer above the player ground.
fn sceneFogHeight(worldY: f32) -> f32 {
    if (scene.u_fogHeight <= 0.0) { return 1.0; }
    let aboveGround = scene.u_fogBaseHeight - worldY;
    return 1.0 - smoothstep(scene.u_fogHeight * 0.6, scene.u_fogHeight, aboveGround);
}

fn sceneFogFactor(worldPosition: vec3<f32>) -> f32 {
    if (scene.u_renderDistance < 0.0) { return 0.0; }
    let fogStart = min(scene.u_fogDepth, scene.u_renderDistance);
    let fogEnd = max(scene.u_renderDistance, fogStart + 0.0001);
    let playerOffset = worldPosition.xz - scene.u_playerPos;
    if (scene.u_fogHeight > 0.0) {
        return clamp((length(playerOffset) - fogStart) / (fogEnd - fogStart), 0.0, 1.0) * sceneFogHeight(worldPosition.y);
    }
    let rounding = min(FOG_CORNER_ROUNDING, fogEnd);
    let q = abs(playerOffset) - vec2<f32>(fogEnd) + rounding;
    let signedDistance = min(max(q.x, q.y), 0.0) + length(max(q, vec2<f32>(0.0))) - rounding;
    return clamp(signedDistance / (fogEnd - fogStart) + 1.0, 0.0, 1.0);
}
`;
