/** The visible sky integrates a world-space density volume along the camera ray. */
export const WEATHER_SKY_WGSL = /* wgsl */ `
fn skyHorizon(night: f32, twilight: f32) -> vec3<f32> {
    let day = mix(vec3<f32>(0.66, 0.78, 0.88), vec3<f32>(0.88, 0.56, 0.39), twilight * 0.68);
    return mix(day, vec3<f32>(0.15, 0.24, 0.41), night);
}

fn cloudCellValue(cell: vec2<i32>) -> f32 {
    // Both sides of a lattice boundary must hash the identical integer corner.
    let key = bitcast<vec2<u32>>(cell);
    var h = (key.x * 1597334677u) ^ (key.y * 3812015801u);
    h = (h ^ (h >> 16u)) * 0x7feb352du;
    h = (h ^ (h >> 15u)) * 0x846ca68bu;
    return f32((h ^ (h >> 16u)) >> 8u) / 16777216.0;
}

fn cloudNoise(position: vec2<f32>) -> f32 {
    let cell = vec2<i32>(floor(position));
    let f = fract(position);
    let w = f * f * (3.0 - 2.0 * f);
    let nearRow = mix(cloudCellValue(cell), cloudCellValue(cell + vec2<i32>(1, 0)), w.x);
    let farRow = mix(cloudCellValue(cell + vec2<i32>(0, 1)), cloudCellValue(cell + vec2<i32>(1, 1)), w.x);
    return mix(nearRow, farRow, w.y);
}

fn cloudShape(p: vec3<f32>) -> f32 {
    // Slice offsets decorrelate successive heights while keeping the density continuous.
    let height = p.y * 2.2;
    let seed = vec2<f32>(47.17, 31.31);
    let lattice = p.xz + floor(height) * seed;
    let blend = fract(height);
    return mix(cloudNoise(lattice), cloudNoise(lattice + seed), blend * blend * (3.0 - 2.0 * blend));
}

fn cloudEnvelope(height: f32) -> f32 {
    return smoothstep(0.0, 0.24, height) * (1.0 - smoothstep(0.53, 1.0, height));
}

fn cloudDensity(p: vec3<f32>, threshold: f32) -> f32 {
    let body = cloudShape(p);
    // Even the highest detail value is clear below this bound. Skipping it cannot cut a cloud edge.
    if (body <= threshold - 0.19) { return 0.0; }
    let detail = cloudNoise(p.xz * 3.65 + vec2<f32>(p.y * 4.6, -p.y * 3.1));
    return smoothstep(threshold - 0.05, threshold + 0.24, body + (detail - 0.55) * 0.30) * cloudEnvelope(p.y);
}

fn cloudVolume(eye: vec3<f32>, direction: vec3<f32>, cover: f32, night: f32, twilight: f32,
               sunAngle: f32, moonAngle: f32, flash: f32) -> vec4<f32> {
    let up = -direction.y;
    if (cover < 0.025 || up <= 0.024) { return vec4<f32>(0.0); }

    // Rain fronts thicken and lower the cloud deck. Broken cloud fields stay high.
    let rain = weather.atmosphere.w;
    let storm = smoothstep(0.53, 0.99, cover) * mix(0.62, 1.0, smoothstep(0.22, 0.88, rain));
    let base = mix(75.0, 46.0, storm);
    let thickness = mix(28.0, 73.0, smoothstep(0.18, 0.98, cover));
    let near = max(0.0, (eye.y + base) / up);
    let far = min(1300.0, (eye.y + base + thickness) / up);
    if (far <= near) { return vec4<f32>(0.0); }

    let steps = select(4, 8, weather.scenery.w > 0.5);
    let stepLength = (far - near) / f32(steps);
    let scale = 0.018;
    let drift = weather.wind.xy * 0.23;
    let threshold = mix(0.74, 0.16, smoothstep(0.01, 1.0, cover));
    let emitter = mix(weather.sun.xyz, weather.moon.xyz, night);
    let lightRay = normalize(vec3<f32>(emitter.x, min(-0.12, emitter.y), emitter.z));
    let lightOffset = vec3<f32>(lightRay.x * scale, -lightRay.y / thickness, lightRay.z * scale) * 18.0;
    let noonShadow = mix(vec3<f32>(0.60, 0.69, 0.79), vec3<f32>(0.19, 0.24, 0.33), storm);
    let noonLight = mix(vec3<f32>(0.99, 0.97, 0.92), vec3<f32>(0.56, 0.62, 0.73), storm);
    let nightShadow = mix(vec3<f32>(0.11, 0.15, 0.23), vec3<f32>(0.036, 0.052, 0.094), storm);
    let nightLight = mix(vec3<f32>(0.25, 0.37, 0.59), vec3<f32>(0.13, 0.20, 0.36), storm);
    let shadow = mix(noonShadow, nightShadow, night);
    let daylight = mix(noonLight, vec3<f32>(0.99, 0.70, 0.51), twilight * (1.0 - storm * 0.58));
    let light = mix(daylight, nightLight, night);
    let forward = pow(sunAngle, 16.0) * (1.0 - night) * weather.sun.w * vec3<f32>(0.30, 0.22, 0.12)
        + pow(moonAngle, 21.0) * night * vec3<f32>(0.14, 0.22, 0.38);
    let flashLight = vec3<f32>(0.55, 0.69, 1.0) * flash;
    let extinction = stepLength * mix(0.051, 0.104, cover) * smoothstep(0.025, 0.11, up);
    var throughput = 1.0;
    var cloud = vec3<f32>(0.0);
    for (var stepIndex = 0; stepIndex < steps; stepIndex++) {
        let distance = near + (f32(stepIndex) + 0.5) * stepLength;
        let world = eye + direction * distance;
        let height = (-world.y - base) / thickness;
        let horizontal = (world.xz - drift) * scale + vec2<f32>(0.22, -0.16) * height;
        let p = vec3<f32>(horizontal.x, height, horizontal.y);
        let density = cloudDensity(p, threshold);
        if (density > 0.0) {
            // A short probe toward the active light shades thick interiors and leaves thin edges luminous.
            let towardLight = p + lightOffset;
            let shade = smoothstep(threshold - 0.03, threshold + 0.27, cloudShape(towardLight)) * cloudEnvelope(towardLight.y);
            let transmission = exp(-density * extinction);
            let illumination = mix(shadow, light, exp(-1.8 * shade));
            let silver = forward * exp(-2.2 * density - shade);
            cloud += (illumination + silver + flashLight * (0.58 + shade * 0.7)) * (throughput * (1.0 - transmission));
            throughput *= transmission;
            if (throughput < 0.003) { break; }
        }
    }
    return vec4<f32>(cloud, 1.0 - throughput);
}

fn rainbowOptics(direction: vec3<f32>, up: f32, cloudOpacity: f32) -> vec4<f32> {
    if (weather.skyEffects.x <= 0.0 || up <= 0.012) { return vec4<f32>(0.0); }
    // The dot product between the ray and the antisolar direction is the cosine
    // of the bow radius: about 42 degrees for red and 40 degrees for violet.
    let spectrum = (dot(direction, -weather.sun.xyz) - 0.7408) / 0.0235;
    if (spectrum <= -0.36 || spectrum >= 1.34) { return vec4<f32>(0.0); }
    let edge = smoothstep(-0.36, 0.06, spectrum) * (1.0 - smoothstep(0.93, 1.34, spectrum));
    let bands = 1.0 - smoothstep(vec3<f32>(0.08), vec3<f32>(0.53),
        abs(vec3<f32>(spectrum) - vec3<f32>(0.10, 0.49, 0.89)));
    let tint = vec3<f32>(0.43, 0.40, 0.46) + vec3<f32>(0.55, 0.56, 0.48) * bands
        + vec3<f32>(0.22 * bands.b, 0.0, 0.0);
    let spray = 0.80 + 0.20 * noise(direction.xz * 18.0);
    let visibility = smoothstep(0.012, 0.12, up) * (1.0 - 0.87 * cloudOpacity);
    return vec4<f32>(tint, edge * visibility * spray * weather.skyEffects.x * 0.67);
}

fn auroraCurtain(bearing: vec2<f32>, facing: vec2<f32>, up: f32, altitude: f32, phase: f32) -> vec3<f32> {
    let width = smoothstep(-0.04, 0.74, dot(bearing, facing));
    if (width <= 0.0) { return vec3<f32>(0.0); }
    let along = dot(bearing, vec2<f32>(facing.y, -facing.x));
    let hemHeight = altitude + 0.065 * (1.0 - along * along)
        + 0.049 * sin(along * 5.5 + phase) + 0.022 * sin(along * 13.0 - phase * 0.62);
    let rise = (up - hemHeight) / (0.25 + 0.055 * sin(along * 6.1 + phase * 0.8));
    if (rise <= -0.24 || rise >= 1.0) { return vec3<f32>(0.0); }
    let taper = smoothstep(-0.24, 0.075, rise) * (1.0 - smoothstep(0.10, 1.0, rise));
    let thread = 0.5 + 0.5 * sin(along * 63.0 + 3.0 * sin(along * 14.0 - phase) + rise * 0.72 + phase * 0.8);
    let folds = mix(0.54, 1.0, thread * thread)
        * mix(0.70, 1.0, smoothstep(-0.77, 0.60, sin(along * 9.4 + phase * 0.6)));
    let green = mix(vec3<f32>(0.32, 1.0, 0.52), vec3<f32>(0.20, 0.92, 0.71), weather.skyEffects.w);
    let violet = mix(vec3<f32>(0.81, 0.30, 0.68), vec3<f32>(0.57, 0.30, 0.98), weather.skyEffects.w);
    let color = mix(green, violet, smoothstep(0.12, 0.69, rise));
    let hem = 1.0 - smoothstep(0.01, 0.17, abs(rise - 0.075));
    return width * folds * (color * taper * 0.39 + green * hem * 0.13);
}

fn auroraOptics(direction: vec3<f32>, up: f32, cloudOpacity: f32) -> vec3<f32> {
    if (weather.skyEffects.y <= 0.0 || up <= 0.022 || up >= 0.65) { return vec3<f32>(0.0); }
    let bearing = direction.xz * inverseSqrt(max(0.0001, 1.0 - up * up));
    let curtains = auroraCurtain(bearing, vec2<f32>(0.0, 1.0), up, 0.095, weather.skyEffects.z)
        + auroraCurtain(bearing, vec2<f32>(-0.94, 0.342), up, 0.17, weather.skyEffects.z + 2.1) * 0.62;
    let opening = 1.0 - cloudOpacity;
    return curtains * opening * opening * smoothstep(0.022, 0.14, up) * weather.skyEffects.y;
}

fn skyOpticsDither(pixel: vec2<f32>, amount: f32) -> f32 {
    let grain = fract(52.9829189 * fract(dot(pixel, vec2<f32>(0.06711056, 0.00583715)))) - 0.5;
    return grain * smoothstep(0.0, 0.024, amount) / 255.0;
}

fn skyColor(direction: vec3<f32>, original: vec3<f32>, pixel: vec2<f32>, showOptics: bool) -> vec3<f32> {
    let night = weather.atmosphere.y;
    let twilight = weather.atmosphere.z;
    let cover = weather.atmosphere.x;
    let up = max(0.0, -direction.y);
    let haze = smoothstep(0.55, 0.98, cover) * mix(0.30, 0.66, weather.atmosphere.w);
    let horizon = mix(skyHorizon(night, twilight),
        mix(vec3<f32>(0.46, 0.54, 0.66), vec3<f32>(0.082, 0.13, 0.22), night), haze);
    let zenith = mix(vec3<f32>(0.20, 0.43, 0.71), vec3<f32>(0.033, 0.069, 0.16), night);
    let sunAngle = max(dot(direction, weather.sun.xyz), 0.0);
    let moonAngle = max(dot(direction, weather.moon.xyz), 0.0);
    let warmHalo = vec3<f32>(1.0, 0.62 + 0.22 * (1.0 - twilight), 0.35 + 0.4 * (1.0 - twilight));
    var sky = mix(horizon, zenith, pow(up, 0.58));
    sky += warmHalo * pow(sunAngle, 14.0) * weather.sun.w * (0.16 + 0.28 * twilight);
    sky += vec3<f32>(0.32, 0.49, 0.83) * pow(moonAngle, 48.0) * night * 0.34;

    let moonRight = normalize(cross(weather.moon.xyz, vec3<f32>(0.0, -1.0, 0.0)));
    let shiftedMoon = normalize(weather.moon.xyz - moonRight * (0.012 + weather.moon.w * 0.018));
    let moonDisk = smoothstep(0.99954, 0.99970, moonAngle);
    let moonShade = smoothstep(0.99952, 0.99971, dot(direction, shiftedMoon));
    if (moonDisk > 0.0 && night > 0.0) {
        let moonDetail = 0.78 + 0.22 * noise((direction.xz - weather.moon.xz) * 107.0);
        sky += vec3<f32>(0.72, 0.86, 1.0) * moonDisk * (1.0 - moonShade * 0.91) * moonDetail * night;
    }
    sky += warmHalo * smoothstep(0.99966, 0.99982, sunAngle) * weather.sun.w * 0.87;

    if (night > 0.12 && up > 0.08 && cover < 0.76) {
        let starGrid = vec2<f32>(atan2(direction.x, direction.z) * 73.0, up * 177.0);
        let id = floor(starGrid);
        let starId = hash(id);
        let point = vec2<f32>(hash(id + 11.7), hash(id - 21.1)) * 0.56 + 0.22;
        let star = (1.0 - smoothstep(0.027, 0.148, distance(fract(starGrid), point))) * step(0.935, starId);
        sky += vec3<f32>(0.63, 0.77, 1.0) * star * night * (1.0 - moonDisk) * smoothstep(0.08, 0.45, up)
            * (0.62 + 0.38 * sin(weather.wind.w * 0.7 + starId * 73.0));
    }

    let thunderLight = pow(max(dot(direction, weather.strike.xyz), 0.0), 17.0)
        * max(weather.output.z, weather.output.w * 0.24);
    let volume = cloudVolume(weather.cameraToWorld[3].xyz, direction, cover, night, twilight, sunAngle, moonAngle, thunderLight);
    let flash = vec3<f32>(0.052, 0.068, 0.10) * thunderLight * (1.0 - volume.a);
    var rainbow = vec4<f32>(0.0);
    var aurora = vec3<f32>(0.0);
    if (showOptics) {
        rainbow = rainbowOptics(direction, up, volume.a);
        aurora = auroraOptics(direction, up, volume.a);
    }
    let auroraPeak = max(aurora.r, max(aurora.g, aurora.b));
    if (weather.sun.w < 0.5) {
        let skyPeak = max(0.0, max(original.r, max(original.g, original.b)));
        let displayPeak = select(skyPeak, pow(skyPeak, 1.0 / 2.2), weather.output.x > 0.5);
        let skyLight = clamp(displayPeak * 1.55, 0.14, 1.0);
        let cloud = atmosphereColor(volume.rgb * skyLight / max(0.0001, volume.a)) * volume.a;
        var backdrop = original * (1.0 - volume.a) + cloud + atmosphereColor(flash);
        if (rainbow.a > 0.0) { backdrop = mix(backdrop, atmosphereColor(rainbow.rgb), rainbow.a); }
        if (auroraPeak > 0.0) { backdrop += atmosphereColor(aurora); }
        return backdrop;
    }
    sky = (sky * (1.0 - volume.a) + volume.rgb + flash)
        * mix(1.0, 0.56, weather.airRange.y * (1.0 - weather.output.z * 0.58));
    let optics = max(rainbow.a, auroraPeak);
    if (optics > 0.0) {
        sky = mix(sky, rainbow.rgb, rainbow.a) + aurora + skyOpticsDither(pixel, optics);
    }
    return mix(weather.fog.rgb, atmosphereColor(sky), smoothstep(0.0, 0.28, up));
}
`;
