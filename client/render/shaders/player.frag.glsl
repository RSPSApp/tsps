#version 300 es

precision highp float;
// Packed HSL needs all 16 unsigned bits, including blue hues above 32767.
precision highp int;

layout(std140, column_major) uniform;

#include "./includes/scene-uniforms.glsl";
#include "./includes/brightness.glsl";
#include "./includes/branchless-logic.glsl";
#include "./includes/hsl-to-rgb.glsl";

uniform highp sampler2DArray u_textures;
uniform highp isampler2D u_textureMaterials;

#include "./includes/material.glsl";
#include "./includes/native-texture-uv.glsl";

in vec4 v_color;
centroid in vec2 v_hslScreen;
in vec2 v_texCoord;
flat in uint v_texId;
flat in float v_alphaCutOff;
in float v_fogAmount;
flat in float v_plane;
flat in uint v_priority;

layout(location = 0) out vec4 fragColor;

void main() {
    // Sample base texture first for early alpha discard
    vec2 texCoord = nativeTextureUv(v_texId, v_texCoord);
    vec4 textureColor = texture(u_textures, vec3(texCoord, v_texId), -2.0).bgra;
    float alpha = textureColor.a * v_color.a;

#ifdef DISCARD_ALPHA
    // Early discard before expensive operations
    if ((v_texId == 0u && alpha < 0.01) || (textureColor.a < v_alphaCutOff)) {
        discard;
    }
#endif

    // Only fetch material and do animation if texture is animated
    Material mat = getMaterial(v_texId);
    int frameCount = max(mat.frameCount, 1);
    if (frameCount > 1) {
        float frameSpeed = float(max(mat.animSpeed, 1));
        float frameT = mod(u_currentTime * frameSpeed, float(frameCount));
        float frame0 = floor(frameT);
        float frame1 = mod(frame0 + 1.0, float(frameCount));
        float tMix = fract(frameT);
        vec4 tex0 = texture(u_textures, vec3(texCoord, float(v_texId) + frame0), -2.0).bgra;
        vec4 tex1 = texture(u_textures, vec3(texCoord, float(v_texId) + frame1), -2.0).bgra;
        textureColor = mix(tex0, tex1, tMix);
        alpha = textureColor.a * v_color.a;
    }

    float banding = max(u_colorBanding, 1.0);
    vec3 vertexRgb = v_color.rgb;
    if (v_texId == 0u && u_smoothBanding < 0.5) {
        // Native interpolates the packed HSL across the face and reads the palette per pixel.
        vertexRgb = hslToRgb(int(v_hslScreen.x / v_hslScreen.y + 0.02), u_brightness);
    }
    vec3 paletteColor = round(vertexRgb * banding) / banding;
    vec3 surface = applyBrightness(textureColor.rgb, paletteColor);

    float fog = clamp(v_fogAmount, 0.0, 1.0);
    fog = smoothstep(0.0, 1.0, fog);

    vec3 finalRgb = mix(surface, u_skyColor.rgb, fog);

    fragColor = vec4(clamp(finalRgb, 0.0, 1.0), alpha);
}
