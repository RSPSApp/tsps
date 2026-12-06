/** WebGL implementation of the world-space cloud volume. */
export const WEATHER_SKY_GLSL = /* glsl */ `
vec3 skyHorizon(float night, float twilight) {
    vec3 day = mix(vec3(0.66, 0.78, 0.88), vec3(0.88, 0.56, 0.39), twilight * 0.68);
    return mix(day, vec3(0.15, 0.24, 0.41), night);
}

float cloudCellValue(ivec2 cell) {
    uvec2 key = uvec2(cell);
    uint h = (key.x * 1597334677u) ^ (key.y * 3812015801u);
    h = (h ^ (h >> 16u)) * 0x7feb352du;
    h = (h ^ (h >> 15u)) * 0x846ca68bu;
    return float((h ^ (h >> 16u)) >> 8u) / 16777216.0;
}

float cloudNoise(vec2 position) {
    ivec2 cell = ivec2(floor(position));
    vec2 f = fract(position);
    vec2 w = f * f * (3.0 - 2.0 * f);
    float nearRow = mix(cloudCellValue(cell), cloudCellValue(cell + ivec2(1, 0)), w.x);
    float farRow = mix(cloudCellValue(cell + ivec2(0, 1)), cloudCellValue(cell + ivec2(1, 1)), w.x);
    return mix(nearRow, farRow, w.y);
}

float cloudShape(vec3 p) {
    float height = p.y * 2.2;
    vec2 seed = vec2(47.17, 31.31);
    vec2 lattice = p.xz + floor(height) * seed;
    float blend = fract(height);
    return mix(cloudNoise(lattice), cloudNoise(lattice + seed), blend * blend * (3.0 - 2.0 * blend));
}

float cloudEnvelope(float height) {
    return smoothstep(0.0, 0.24, height) * (1.0 - smoothstep(0.53, 1.0, height));
}

float cloudDensity(vec3 p, float threshold) {
    float body = cloudShape(p);
    if (body <= threshold - 0.19) return 0.0;
    float detail = cloudNoise(p.xz * 3.65 + vec2(p.y * 4.6, -p.y * 3.1));
    return smoothstep(threshold - 0.05, threshold + 0.24, body + (detail - 0.55) * 0.30) * cloudEnvelope(p.y);
}

vec4 cloudVolume(vec3 eye, vec3 direction, float cover, float night, float twilight,
                 float sunAngle, float moonAngle, float flash) {
    float up = -direction.y;
    if (cover < 0.025 || up <= 0.024) return vec4(0.0);

    float rain = u_atmosphere.w;
    float storm = smoothstep(0.53, 0.99, cover) * mix(0.62, 1.0, smoothstep(0.22, 0.88, rain));
    float base = mix(75.0, 46.0, storm);
    float thickness = mix(28.0, 73.0, smoothstep(0.18, 0.98, cover));
    float nearDistance = max(0.0, (eye.y + base) / up);
    float farDistance = min(1300.0, (eye.y + base + thickness) / up);
    if (farDistance <= nearDistance) return vec4(0.0);

    int steps = u_objectSettings.w > 0.5 ? 8 : 4;
    float stepLength = (farDistance - nearDistance) / float(steps);
    float scale = 0.018;
    vec2 drift = u_wind.xy * 0.23;
    float threshold = mix(0.74, 0.16, smoothstep(0.01, 1.0, cover));
    vec3 emitter = mix(u_sun.xyz, u_moon.xyz, night);
    vec3 lightRay = normalize(vec3(emitter.x, min(-0.12, emitter.y), emitter.z));
    vec3 lightOffset = vec3(lightRay.x * scale, -lightRay.y / thickness, lightRay.z * scale) * 18.0;
    vec3 noonShadow = mix(vec3(0.60, 0.69, 0.79), vec3(0.19, 0.24, 0.33), storm);
    vec3 noonLight = mix(vec3(0.99, 0.97, 0.92), vec3(0.56, 0.62, 0.73), storm);
    vec3 nightShadow = mix(vec3(0.11, 0.15, 0.23), vec3(0.036, 0.052, 0.094), storm);
    vec3 nightLight = mix(vec3(0.25, 0.37, 0.59), vec3(0.13, 0.20, 0.36), storm);
    vec3 shadow = mix(noonShadow, nightShadow, night);
    vec3 daylight = mix(noonLight, vec3(0.99, 0.70, 0.51), twilight * (1.0 - storm * 0.58));
    vec3 light = mix(daylight, nightLight, night);
    vec3 forward = pow(sunAngle, 16.0) * (1.0 - night) * u_sun.w * vec3(0.30, 0.22, 0.12)
        + pow(moonAngle, 21.0) * night * vec3(0.14, 0.22, 0.38);
    vec3 flashLight = vec3(0.55, 0.69, 1.0) * flash;
    float extinction = stepLength * mix(0.051, 0.104, cover) * smoothstep(0.025, 0.11, up);
    float throughput = 1.0;
    vec3 cloud = vec3(0.0);
    for (int stepIndex = 0; stepIndex < steps; ++stepIndex) {
        float distance = nearDistance + (float(stepIndex) + 0.5) * stepLength;
        vec3 world = eye + direction * distance;
        float height = (-world.y - base) / thickness;
        vec2 horizontal = (world.xz - drift) * scale + vec2(0.22, -0.16) * height;
        vec3 p = vec3(horizontal.x, height, horizontal.y);
        float density = cloudDensity(p, threshold);
        if (density > 0.0) {
            vec3 towardLight = p + lightOffset;
            float shade = smoothstep(threshold - 0.03, threshold + 0.27, cloudShape(towardLight)) * cloudEnvelope(towardLight.y);
            float transmission = exp(-density * extinction);
            vec3 illumination = mix(shadow, light, exp(-1.8 * shade));
            vec3 silver = forward * exp(-2.2 * density - shade);
            cloud += (illumination + silver + flashLight * (0.58 + shade * 0.7)) * (throughput * (1.0 - transmission));
            throughput *= transmission;
            if (throughput < 0.003) break;
        }
    }
    return vec4(cloud, 1.0 - throughput);
}

vec4 rainbowOptics(vec3 direction, float up, float cloudOpacity) {
    if (u_skyEffects.x <= 0.0 || up <= 0.012) return vec4(0.0);
    // The dot product between the ray and the antisolar direction is the cosine
    // of the bow radius: about 42 degrees for red and 40 degrees for violet.
    float spectrum = (dot(direction, -u_sun.xyz) - 0.7408) / 0.0235;
    if (spectrum <= -0.36 || spectrum >= 1.34) return vec4(0.0);
    float edge = smoothstep(-0.36, 0.06, spectrum) * (1.0 - smoothstep(0.93, 1.34, spectrum));
    vec3 bands = 1.0 - smoothstep(vec3(0.08), vec3(0.53),
        abs(vec3(spectrum) - vec3(0.10, 0.49, 0.89)));
    vec3 tint = vec3(0.43, 0.40, 0.46) + vec3(0.55, 0.56, 0.48) * bands;
    tint.r += 0.22 * bands.b;
    float spray = 0.80 + 0.20 * noise(direction.xz * 18.0);
    float visibility = smoothstep(0.012, 0.12, up) * (1.0 - 0.87 * cloudOpacity);
    return vec4(tint, edge * visibility * spray * u_skyEffects.x * 0.67);
}

vec3 auroraCurtain(vec2 bearing, vec2 facing, float up, float altitude, float phase) {
    float width = smoothstep(-0.04, 0.74, dot(bearing, facing));
    if (width <= 0.0) return vec3(0.0);
    float along = dot(bearing, vec2(facing.y, -facing.x));
    float hemHeight = altitude + 0.065 * (1.0 - along * along)
        + 0.049 * sin(along * 5.5 + phase) + 0.022 * sin(along * 13.0 - phase * 0.62);
    float rise = (up - hemHeight) / (0.25 + 0.055 * sin(along * 6.1 + phase * 0.8));
    if (rise <= -0.24 || rise >= 1.0) return vec3(0.0);
    float taper = smoothstep(-0.24, 0.075, rise) * (1.0 - smoothstep(0.10, 1.0, rise));
    float thread = 0.5 + 0.5 * sin(along * 63.0 + 3.0 * sin(along * 14.0 - phase) + rise * 0.72 + phase * 0.8);
    float folds = mix(0.54, 1.0, thread * thread)
        * mix(0.70, 1.0, smoothstep(-0.77, 0.60, sin(along * 9.4 + phase * 0.6)));
    vec3 green = mix(vec3(0.32, 1.0, 0.52), vec3(0.20, 0.92, 0.71), u_skyEffects.w);
    vec3 violet = mix(vec3(0.81, 0.30, 0.68), vec3(0.57, 0.30, 0.98), u_skyEffects.w);
    vec3 color = mix(green, violet, smoothstep(0.12, 0.69, rise));
    float hem = 1.0 - smoothstep(0.01, 0.17, abs(rise - 0.075));
    return width * folds * (color * taper * 0.39 + green * hem * 0.13);
}

vec3 auroraOptics(vec3 direction, float up, float cloudOpacity) {
    if (u_skyEffects.y <= 0.0 || up <= 0.022 || up >= 0.65) return vec3(0.0);
    vec2 bearing = direction.xz * inversesqrt(max(0.0001, 1.0 - up * up));
    vec3 curtains = auroraCurtain(bearing, vec2(0.0, 1.0), up, 0.095, u_skyEffects.z);
    curtains += auroraCurtain(bearing, vec2(-0.94, 0.342), up, 0.17, u_skyEffects.z + 2.1) * 0.62;
    float opening = 1.0 - cloudOpacity;
    return curtains * opening * opening * smoothstep(0.022, 0.14, up) * u_skyEffects.y;
}

float skyOpticsDither(vec2 pixel, float amount) {
    float grain = fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715)))) - 0.5;
    return grain * smoothstep(0.0, 0.024, amount) / 255.0;
}

vec3 skyColor(vec3 direction, vec3 original) {
    float night = u_atmosphere.y, twilight = u_atmosphere.z, cover = u_atmosphere.x;
    float up = max(0.0, -direction.y);
    float haze = smoothstep(0.55, 0.98, cover) * mix(0.30, 0.66, u_atmosphere.w);
    vec3 horizon = mix(skyHorizon(night, twilight),
        mix(vec3(0.46, 0.54, 0.66), vec3(0.082, 0.13, 0.22), night), haze);
    vec3 zenith = mix(vec3(0.20, 0.43, 0.71), vec3(0.033, 0.069, 0.16), night);
    float sunAngle = max(dot(direction, u_sun.xyz), 0.0);
    float moonAngle = max(dot(direction, u_moon.xyz), 0.0);
    vec3 warmHalo = vec3(1.0, 0.62 + 0.22 * (1.0 - twilight), 0.35 + 0.4 * (1.0 - twilight));
    vec3 sky = mix(horizon, zenith, pow(up, 0.58));
    sky += warmHalo * pow(sunAngle, 14.0) * u_sun.w * (0.16 + 0.28 * twilight);
    sky += vec3(0.32, 0.49, 0.83) * pow(moonAngle, 48.0) * night * 0.34;

    vec3 moonRight = normalize(cross(u_moon.xyz, vec3(0.0, -1.0, 0.0)));
    vec3 shiftedMoon = normalize(u_moon.xyz - moonRight * (0.012 + u_moon.w * 0.018));
    float moonDisk = smoothstep(0.99954, 0.99970, moonAngle);
    float moonShade = smoothstep(0.99952, 0.99971, dot(direction, shiftedMoon));
    if (moonDisk > 0.0 && night > 0.0) {
        float moonDetail = 0.78 + 0.22 * noise((direction.xz - u_moon.xz) * 107.0);
        sky += vec3(0.72, 0.86, 1.0) * moonDisk * (1.0 - moonShade * 0.91) * moonDetail * night;
    }
    sky += warmHalo * smoothstep(0.99966, 0.99982, sunAngle) * u_sun.w * 0.87;

    if (night > 0.12 && up > 0.08 && cover < 0.76) {
        vec2 starGrid = vec2(atan(direction.x, direction.z) * 73.0, up * 177.0);
        vec2 id = floor(starGrid);
        float starId = hash(id);
        vec2 point = vec2(hash(id + 11.7), hash(id - 21.1)) * 0.56 + 0.22;
        float star = (1.0 - smoothstep(0.027, 0.148, distance(fract(starGrid), point))) * step(0.935, starId);
        sky += vec3(0.63, 0.77, 1.0) * star * night * (1.0 - moonDisk) * smoothstep(0.08, 0.45, up)
            * (0.62 + 0.38 * sin(u_wind.w * 0.7 + starId * 73.0));
    }

    float thunderLight = pow(max(dot(direction, u_strike.xyz), 0.0), 17.0) * max(u_effects.y, u_effects.z * 0.24);
    vec4 volume = cloudVolume(u_cameraToWorld[3].xyz, direction, cover, night, twilight, sunAngle, moonAngle, thunderLight);
    vec3 flash = vec3(0.052, 0.068, 0.10) * thunderLight * (1.0 - volume.a);
    vec4 rainbow = rainbowOptics(direction, up, volume.a);
    vec3 aurora = auroraOptics(direction, up, volume.a);
    if (u_sun.w < 0.5) {
        float skyLight = clamp(max(original.r, max(original.g, original.b)) * 1.55, 0.14, 1.0);
        vec3 backdrop = original * (1.0 - volume.a) + volume.rgb * skyLight + flash;
        return mix(backdrop, rainbow.rgb, rainbow.a) + aurora;
    }
    sky = (sky * (1.0 - volume.a) + volume.rgb + flash)
        * mix(1.0, 0.56, u_airRange.y * (1.0 - u_effects.y * 0.58));
    float optics = max(rainbow.a, max(aurora.r, max(aurora.g, aurora.b)));
    if (optics > 0.0) {
        sky = mix(sky, rainbow.rgb, rainbow.a) + aurora + skyOpticsDither(gl_FragCoord.xy, optics);
    }
    return mix(u_fog.rgb, sky, smoothstep(0.0, 0.28, up));
}
`;
