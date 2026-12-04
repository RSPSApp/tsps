// 117HD/RLHD output_transform.glsl, color_filters.glsl and color_blindness.glsl.
// BSD-2-Clause, see client/game/plugins/hd/textures/LICENSE-117HD.txt.
uniform vec4 u_hdColorAdjustments; // saturation, contrast, gamma, color blindness intensity
uniform vec4 u_hdColorFilters;     // current filter, previous filter, fade, color blindness mode
uniform vec4 u_hdColorViewport;    // scene edges in framebuffer coordinates

vec3 hdSrgbToLinear(vec3 color) {
    return mix(color / 12.92, pow((color + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), color));
}

vec3 hdLinearToSrgb(vec3 color) {
    return mix(color * 12.92, pow(color, vec3(1.0 / 2.4)) * 1.055 - 0.055, step(vec3(0.0031308), color));
}

float hdColorLuminance(vec3 color) {
    return hdLinearToSrgb(vec3(dot(hdSrgbToLinear(color), vec3(0.2126, 0.7152, 0.0722)))).r;
}

vec3 hdSingleColorFilter(int mode, vec3 color) {
    switch (mode) {
        case 1: return vec3(hdColorLuminance(color));
        case 2: return color * mat3(0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131);
        case 3: {
            float luma = hdColorLuminance(color);
            return clamp(luma + (color - luma) * 2.2, 0.0, 1.0);
        }
        case 4: return floor(color * 7.0) / 7.0;
        case 5: return 1.0 - color;
        case 6: return vec3(float(hdColorLuminance(color) > 0.4));
        case 7: {
            float luma = hdColorLuminance(color);
            return clamp(color + floor(luma * 8.0 + 0.5) / 8.0 - luma, 0.0, 1.0);
        }
        default: return color;
    }
}

vec3 hdCompensateColorBlindness(vec3 color, int mode, float intensity) {
    // Collapse upstream's RGB-to-LMS, deficiency, LMS-to-RGB and error redistribution matrices.
    if (intensity == 0.0) return color;
    vec3 correction = vec3(0.0);
    if (mode == 1) {
        correction = color * mat3(0.0, 0.0, 0.0, 0.508949410, -0.508946107, 0.000000688, 0.617326653, -0.617322645, 0.000000835);
    } else if (mode == 2) {
        correction = color * mat3(0.0, 0.0, 0.0, 0.202324755, -0.202325509, -0.000000148, 0.517410934, -0.517412862, -0.000000378);
    } else if (mode == 3) {
        correction = color * mat3(0.0, 0.0, 0.0, -0.138536426, 0.138538268, 0.000000206, 3.365584580, -3.365629320, -0.000004994);
    }
    return color + correction * intensity;
}

vec3 hdColorGrade(vec3 color) {
    if (any(lessThan(gl_FragCoord.xy, u_hdColorViewport.xy)) ||
        any(greaterThanEqual(gl_FragCoord.xy, u_hdColorViewport.zw))) return color;
    vec4 adjustments = u_hdColorAdjustments;
    if (adjustments.x != 1.0 || adjustments.y != 1.0) {
        // Change HSV saturation and value while holding hue constant.
        float value = max(color.r, max(color.g, color.b));
        float adjustedValue = 0.5 + (value - 0.5) * adjustments.y;
        color = vec3(adjustedValue) + (color - value) * (adjustments.x * adjustedValue / max(value, 0.000001));
    }
    color = clamp(hdCompensateColorBlindness(color, int(u_hdColorFilters.w), adjustments.w), 0.0, 1.0);
    int current = int(u_hdColorFilters.x);
    int previous = int(u_hdColorFilters.y);
    if (current == previous) {
        color = hdSingleColorFilter(current, color);
    } else {
        float fade = smoothstep(0.0, 1.0, u_hdColorFilters.z);
        color = hdLinearToSrgb(mix(hdSrgbToLinear(hdSingleColorFilter(previous, color)),
            hdSrgbToLinear(hdSingleColorFilter(current, color)), fade));
    }
    return clamp(pow(color, vec3(adjustments.z)), 0.0, 1.0);
}
