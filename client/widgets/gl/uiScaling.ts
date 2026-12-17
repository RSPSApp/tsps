// Bicubic weights and anti-ringing adapted from 117HD/RLHD scaling/bicubic.glsl.
/*!
 * @license BSD-2-Clause
 * Copyright (c) 2019 logarrhythmic <https://github.com/logarrhythmic>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

export type WidgetUiScalingMode = "HYBRID" | "NEAREST" | "LINEAR" | "MITCHELL" | "CATMULL_ROM" | "XBR";
export const WIDGET_UI_SCALING = {
    HYBRID: 0, NEAREST: 1, LINEAR: 2, MITCHELL: 3, CATMULL_ROM: 4, XBR: 5,
} as const satisfies Record<WidgetUiScalingMode, number>;

export const WIDGET_CUBIC_SCALING = `
float widgetCubicWeight(float x, bool catmullRom) {
    float t2 = x * x;
    float t3 = t2 * x;
    if (x >= 2.0) return 0.0;
    if (catmullRom) {
        return x < 1.0 ? 1.5 * t3 - 2.5 * t2 + 1.0 : -0.5 * t3 + 2.5 * t2 - 4.0 * x + 2.0;
    }
    return x < 1.0 ? 7.0 / 6.0 * t3 - 2.0 * t2 + 8.0 / 9.0
        : -7.0 / 18.0 * t3 + 2.0 * t2 - 10.0 / 3.0 * x + 16.0 / 9.0;
}
vec4 widgetCubicSample(int slot, vec2 uv, vec2 size, bool catmullRom) {
    vec2 texel = uv * size - 0.5;
    vec2 fraction = fract(texel);
    vec2 center = floor(texel) + 0.5;
    vec4 sum = vec4(0.0);
    vec4 minSample = vec4(1.0);
    vec4 maxSample = vec4(0.0);
    float weightSum = 0.0;
    for (int x = -1; x <= 2; x++) {
        for (int y = -1; y <= 2; y++) {
            vec2 offset = vec2(x, y);
            vec4 sampleColor = sampleTexture(slot, (center + offset) / size);
            float weight = widgetCubicWeight(length(offset - fraction), catmullRom);
            sum += sampleColor * weight;
            weightSum += weight;
            minSample = min(sampleColor, minSample);
            maxSample = max(sampleColor, maxSample);
        }
    }
    vec4 color = sum / max(weightSum, 0.00001);
    if (catmullRom) color = mix(color, clamp(color, minSample, maxSample), 0.9);
    color.a = clamp(color.a, 0.0, 1.0);
    color.rgb = clamp(color.rgb, vec3(0.0), vec3(color.a));
    return color;
}
`;
