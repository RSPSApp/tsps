// WebGPU counterpart to ../hdSkyShader.ts. Palette and output are linear RGB.
export const HD_SKY_WGSL = /* wgsl */ `
fn hdSkyHash(inputPoint: vec3<f32>) -> f32 {
    var p: vec3<f32> = inputPoint;
    p = fract(p * vec3<f32>(0.1031, 0.1030, 0.0973));
    p += vec3<f32>(dot(p, p.yxz + vec3<f32>(33.33)));
    return fract((p.x + p.y) * p.z);
}

fn hdSkyNoise(p: vec3<f32>) -> f32 {
    let i = floor(p);
    var f: vec3<f32> = fract(p);
    f = f * f * f * (f * (f * 6.0 - vec3<f32>(15.0)) + vec3<f32>(10.0));
    return mix(
        mix(mix(hdSkyHash(i), hdSkyHash(i + vec3<f32>(1.0, 0.0, 0.0)), f.x),
            mix(hdSkyHash(i + vec3<f32>(0.0, 1.0, 0.0)), hdSkyHash(i + vec3<f32>(1.0, 1.0, 0.0)), f.x), f.y),
        mix(mix(hdSkyHash(i + vec3<f32>(0.0, 0.0, 1.0)), hdSkyHash(i + vec3<f32>(1.0, 0.0, 1.0)), f.x),
            mix(hdSkyHash(i + vec3<f32>(0.0, 1.0, 1.0)), hdSkyHash(i + vec3<f32>(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}

fn hdStarDirection(direction: vec3<f32>, pole: vec4<f32>, flags: vec4<f32>) -> vec3<f32> {
    if (flags.y == 1.0) {
        let c = cos(pole.w);
        let s = sin(pole.w);
        return direction * c + cross(pole.xyz, direction) * s + pole.xyz * dot(pole.xyz, direction) * (1.0 - c);
    }
    if (flags.y == 2.0) {
        let y = flags.x * 0.0017453293;
        let x = flags.x * 0.0005817764;
        let v = vec3<f32>(cos(y) * direction.x + sin(y) * direction.z, direction.y,
            -sin(y) * direction.x + cos(y) * direction.z);
        return vec3<f32>(v.x, cos(x) * v.y - sin(x) * v.z, sin(x) * v.y + cos(x) * v.z);
    }
    return direction;
}

fn hdNebula(dir: vec3<f32>) -> vec3<f32> {
    let warp = vec3<f32>(hdSkyNoise(dir * 2.0 + vec3<f32>(11.3)), hdSkyNoise(dir * 2.0 + vec3<f32>(47.1)),
        hdSkyNoise(dir * 2.0 + vec3<f32>(83.7)));
    let warped = dir + (warp - vec3<f32>(0.5)) * 0.9;
    var region: f32 = hdSkyNoise(warped * 2.5 + vec3<f32>(50.0)) * 0.67 + hdSkyNoise(warped * 5.05) * 0.33;
    region = smoothstep(0.55, 0.78, region);
    if (region < 0.001) {
        return vec3<f32>(0.0);
    }
    let filaments = hdSkyNoise(warped * 9.0 + vec3<f32>(100.0)) * 0.6 + hdSkyNoise(warped * 18.18) * 0.4;
    let hue = hdSkyNoise(warped * 3.0 + vec3<f32>(140.0));
    var color: vec3<f32> = mix(vec3<f32>(0.003, 0.009, 0.027), vec3<f32>(0.038, 0.007, 0.023), hue);
    return color * region * smoothstep(0.25, 0.8, filaments);
}

fn hdStars(dir: vec3<f32>, time: f32) -> vec3<f32> {
    var result: vec3<f32> = vec3<f32>(0.0);
    // Two shells with fixed world directions. Keep each star within its hash cell.
    for (var layer: i32 = 0; layer < 2; layer++) {
        let scale = 70.0 + f32(layer) * 67.0;
        var p: vec3<f32> = dir * scale + vec3<f32>(f32(layer) * 278.71);
        let cell = floor(p);
        let seed = hdSkyHash(cell);
        if (seed < 0.83) {
            continue;
        }
        var offset: vec3<f32> = vec3<f32>(hdSkyHash(cell + vec3<f32>(11.0)), hdSkyHash(cell + vec3<f32>(37.0)), hdSkyHash(cell + vec3<f32>(73.0)));
        offset = vec3<f32>(0.25) + 0.5 * offset;
        let size = mix(0.095, 0.24, seed * seed);
        let distance = length(fract(p) - offset);
        let brightness = (1.0 - smoothstep(0.025, size, distance)) * (0.8 + 0.2 * sin(time * 3.0 + seed * 521.0));
        let tint = hdSkyHash(cell + vec3<f32>(189.0));
        result += mix(vec3<f32>(0.49, 0.62, 1.0), vec3<f32>(1.0, 0.78, 0.52), tint) * brightness * 0.65;
    }
    return result;
}

fn hdAurora(viewDir: vec3<f32>, time: f32) -> vec3<f32> {
    let azimuth = atan2(viewDir.x, max(0.01, viewDir.z));
    let up = -viewDir.y;
    let wave = 0.19 + sin(azimuth * 6.0 + time * 0.08) * 0.062 + sin(azimuth * 13.0 - time * 0.11) * 0.022;
    let h = up - wave;
    let curtain = smoothstep(-0.025, 0.015, h) * (1.0 - smoothstep(0.015, 0.23, h));
    let rays = mix(0.3, 1.0, hdSkyNoise(vec3<f32>(azimuth * 35.0, h * 2.0, time * 0.035)));
    var color: vec3<f32> = mix(vec3<f32>(0.01, 0.22, 0.10), vec3<f32>(0.16, 0.02, 0.22), smoothstep(0.02, 0.22, h));
    return color * (curtain * rays * smoothstep(0.0, 0.4, viewDir.z));
}

fn hdMeteor(dir: vec3<f32>, time: f32) -> vec3<f32> {
    let slot = floor(time / 13.0);
    let age = time % 13.0;
    let seed = vec3<f32>(slot, 42.0, 7.0);
    if (age > 1.0 || hdSkyHash(seed) > 0.31) {
        return vec3<f32>(0.0);
    }
    let azimuth = hdSkyHash(seed + vec3<f32>(27.0)) * 6.2831853;
    let elevation = mix(0.2, 0.75, hdSkyHash(seed + vec3<f32>(51.0)));
    let start = vec3<f32>(cos(azimuth) * cos(elevation), -sin(elevation), sin(azimuth) * cos(elevation));
    let motion = vec3<f32>(-sin(azimuth) * 0.2, 0.12, cos(azimuth) * 0.2);
    let head = normalize(start + age * motion);
    let tail = normalize(start + max(0.0, age - 0.22) * motion);
    let segment = head - tail;
    let t = clamp(dot(dir - tail, segment) / max(1e-8, dot(segment, segment)), 0.0, 1.0);
    let streak = 1.0 - smoothstep(0.0005, 0.0018, length(dir - normalize(tail + segment * t)));
    let brightness = streak * t * smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.45, 1.0, age));
    return vec3<f32>(1.0, 0.89, 0.60) * brightness;
}

fn hdBodyHorizon(up: f32, celestialY: f32) -> f32 {
    return smoothstep(-0.09, 0.04, up + 0.08) * smoothstep(-0.06975647, -0.00872654, celestialY);
}

fn hdSkyColor(u_hdSky: array<vec4<f32>, 12>, viewDir: vec3<f32>, bodyVisibility: f32) -> vec3<f32> {
    let sun = u_hdSky[0];
    let moon = u_hdSky[1];
    let horizon = u_hdSky[2];
    let zenith = u_hdSky[3];
    let glow = u_hdSky[4];
    let moonDisk = u_hdSky[5];
    let moonLight = u_hdSky[6];
    let pole = u_hdSky[7];
    let flags = u_hdSky[8];
    let haze = u_hdSky[9];
    let details = u_hdSky[10];
    let settings = u_hdSky[11];
    let sunDir = normalize(vec3<f32>(sun.x, -sun.y + 0.05, sun.z));
    let moonDir = normalize(vec3<f32>(moon.x, -moon.y + 0.05, moon.z));
    let up = -viewDir.y;
    var sunSide: f32 = dot(viewDir.xz, sunDir.xz) / max(0.0001, length(viewDir.xz) * length(sunDir.xz));
    sunSide = smoothstep(0.0, 1.0, 0.5 + 0.5 * sunSide * smoothstep(0.0, 0.35, length(viewDir.xz)));
    let zenithMix = smoothstep(-0.1, 0.7, up);
    let day = smoothstep(-0.30901699, 0.0, sun.y) * (1.0 - settings.x);
    let away = mix(zenith.rgb * mix(0.7, 1.0, smoothstep(0.0, 0.34, sun.y)), horizon.rgb, smoothstep(0.0, 0.64, sun.y));
    let horizonColor = mix(zenith.rgb, mix(away, horizon.rgb, sunSide), day);
    var color: vec3<f32> = mix(horizonColor, zenith.rgb, zenithMix);
    color = mix(color, mix(horizon.rgb, zenith.rgb, smoothstep(0.0, settings.y, abs(up))), settings.x);
    let glowDir = normalize(vec3<f32>(sun.x, -max(0.0, sun.y) + 0.05, sun.z));
    let scattering = max(0.0, dot(viewDir, glowDir));
    color += glow.rgb * glow.w * (pow(scattering, 128.0) * 0.4 + pow(scattering, 32.0) * 0.25 +
        pow(scattering, 8.0) * 0.15 + pow(scattering, 3.5) * 0.08);
    let night = pow(1.0 - day, mix(0.4, 0.9, sunSide * (1.0 - zenithMix)));
    let starsVisible = night * smoothstep(-0.1 + details.w, 0.07 + details.w, up);
    if (starsVisible > 0.001) {
        var nightColor: vec3<f32> = vec3<f32>(0.000235294, 0.000235294, 0.000403251) + color * settings.x;
        let starRay = hdStarDirection(viewDir, pole, flags);
        if (flags.z > 0.001) {
            nightColor += hdNebula(starRay) * flags.z;
        }
        color = mix(color, nightColor, starsVisible);
        if (bodyVisibility > 0.0 && flags.y > 0.5) {
            color += hdStars(starRay, flags.x) * (starsVisible * details.z * bodyVisibility);
        }
    }
    let elevation = max(0.0, up - haze.w) / 0.16;
    let transmittance = zenith.w * mix(1.0, exp(-horizon.w / (1.0 + elevation * elevation)),
        smoothstep(-0.42261826, 0.0, sun.y));
    color = mix(haze.rgb, color, transmittance);
    if (bodyVisibility <= 0.0) {
        return color;
    }

    let sunDot = dot(viewDir, sunDir);
    let sunDisc = smoothstep(0.99933, 0.99955, sunDot) * hdBodyHorizon(up, sun.y);
    color += glow.rgb * (sunDisc * transmittance * 5.0 * bodyVisibility);
    let moonDot = dot(viewDir, moonDir);
    let moonRadius = 0.03317 * moonLight.w;
    let coverage = smoothstep(cos(moonRadius * 1.06), cos(moonRadius * 0.92), moonDot) *
        hdBodyHorizon(up, moon.y) * moonDisk.w;
    let overlap = 1.0 - smoothstep(cos(moonRadius + 0.032) - 0.0007, cos(moonRadius + 0.018), dot(sunDir, moonDir));
    if (coverage > 0.001 && overlap > 0.001) {
        let upRef = select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(0.0, 1.0, 0.0), abs(moonDir.y) < 0.999);
        let right = normalize(cross(upRef, moonDir));
        let moonUp = cross(moonDir, right);
        let local = vec2<f32>(dot(viewDir, right), dot(viewDir, moonUp)) / sin(moonRadius);
        let localZ = sqrt(max(0.0, 1.0 - dot(local, local)));
        let illuminant = vec3<f32>(moonLight.x, -moonLight.y, moonLight.z);
        var tangent: vec2<f32> = vec2<f32>(dot(illuminant, right), dot(illuminant, moonUp));
        if (length(tangent) < 0.0001) {
            tangent = vec2<f32>(1.0, 0.0);
        }
        let phaseCos = 2.0 * moon.w - 1.0;
        let phaseLight = vec3<f32>(normalize(tangent) * sqrt(max(0.0, 1.0 - phaseCos * phaseCos)), phaseCos);
        let lambert = max(0.0, dot(vec3<f32>(local, localZ), phaseLight));
        let lunarDiffuse = select(lambert / max(0.10, lambert + localZ * 0.85), 0.0, moon.w < 0.0001);
        let detailCoord = vec3<f32>((local + details.xy) * 3.0, localZ * 3.0);
        let maria = hdSkyNoise(detailCoord * 2.1);
        let textureDetail = mix(0.28, 1.0, smoothstep(0.2, 0.85, 0.65 * maria + 0.35 * hdSkyNoise(detailCoord * 8.3)));
        let darkSide = mix(haze.rgb, vec3<f32>(0.000235294, 0.000235294, 0.000403251), transmittance);
        let visibleMoon = darkSide + moonDisk.rgb * (textureDetail * (lunarDiffuse + 0.003) * transmittance);
        color = mix(color, visibleMoon, coverage * overlap * bodyVisibility);
    }
    if (flags.w > 0.001) {
        color += hdAurora(viewDir, flags.x) * (flags.w * transmittance * bodyVisibility);
    }
    if (flags.y > 0.5 && starsVisible > 0.001) {
        color += hdMeteor(viewDir, flags.x) * (starsVisible * transmittance * bodyVisibility);
    }
    return color;
}
`;
