export const SCENE_UNIFORMS_WGSL = `
struct SceneUniforms {
    u_viewProjMatrix: mat4x4<f32>,
    u_viewMatrix: mat4x4<f32>,
    u_projectionMatrix: mat4x4<f32>,
    u_skyColor: vec4<f32>,
    u_sceneHslOverride: vec4<f32>,
    u_cameraPos: vec2<f32>,
    u_playerPos: vec2<f32>,
    u_renderDistance: f32,
    u_fogDepth: f32,
    u_currentTime: f32,
    u_brightness: f32,
    u_colorBanding: f32,
    u_isNewTextureAnim: f32,
    u_fogHeight: f32,
    u_fogBaseHeight: f32,
    // 0 = per-pixel palette lookup from the interpolated HSL (native, RuneLite GPU);
    // 1 = interpolate the vertices' RGB ("Smooth banding", and 117 HD).
    u_smoothBanding: f32,
    u_cameraHeight: f32,
    u_weatherWind: vec4<f32>, // horizontal force, travel, gust
};

@group(0) @binding(0) var<uniform> scene: SceneUniforms;
`;
