// Gradient, haze and celestial formulas adapted from 117HD/RLHD's sky.glsl,
// sky_fog.glsl, sky_sampling.glsl and starfield.glsl at 828a758e (BSD 2-Clause).
// See public/images/water/LICENSE-117HD.txt. The palette is linear RGB throughout.
export const HD_SKY_GLSL = /* glsl */ `
    uniform vec4 u_hdSky[12];

    float hdSkyHash(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += vec3(dot(p, p.yxz + vec3(33.33)));
        return fract((p.x + p.y) * p.z);
    }

    float hdSkyNoise(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * f * (f * (f * 6.0 - vec3(15.0)) + vec3(10.0));
        return mix(
            mix(mix(hdSkyHash(i), hdSkyHash(i + vec3(1.0, 0.0, 0.0)), f.x),
                mix(hdSkyHash(i + vec3(0.0, 1.0, 0.0)), hdSkyHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
            mix(mix(hdSkyHash(i + vec3(0.0, 0.0, 1.0)), hdSkyHash(i + vec3(1.0, 0.0, 1.0)), f.x),
                mix(hdSkyHash(i + vec3(0.0, 1.0, 1.0)), hdSkyHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
    }

    vec3 hdStarDirection(vec3 direction, vec4 pole, vec4 flags) {
        if (flags.y == 1.0) {
            float c = cos(pole.w);
            float s = sin(pole.w);
            return direction * c + cross(pole.xyz, direction) * s + pole.xyz * dot(pole.xyz, direction) * (1.0 - c);
        }
        if (flags.y == 2.0) {
            float y = flags.x * 0.0017453293;
            float x = flags.x * 0.0005817764;
            vec3 v = vec3(cos(y) * direction.x + sin(y) * direction.z, direction.y,
                -sin(y) * direction.x + cos(y) * direction.z);
            return vec3(v.x, cos(x) * v.y - sin(x) * v.z, sin(x) * v.y + cos(x) * v.z);
        }
        return direction;
    }

    vec3 hdNebula(vec3 dir) {
        vec3 warp = vec3(hdSkyNoise(dir * 2.0 + vec3(11.3)), hdSkyNoise(dir * 2.0 + vec3(47.1)),
            hdSkyNoise(dir * 2.0 + vec3(83.7)));
        vec3 warped = dir + (warp - vec3(0.5)) * 0.9;
        float region = hdSkyNoise(warped * 2.5 + vec3(50.0)) * 0.67 + hdSkyNoise(warped * 5.05) * 0.33;
        region = smoothstep(0.55, 0.78, region);
        if (region < 0.001) return vec3(0.0);
        float filaments = hdSkyNoise(warped * 9.0 + vec3(100.0)) * 0.6 + hdSkyNoise(warped * 18.18) * 0.4;
        float hue = hdSkyNoise(warped * 3.0 + vec3(140.0));
        vec3 color = mix(vec3(0.003, 0.009, 0.027), vec3(0.038, 0.007, 0.023), hue);
        return color * region * smoothstep(0.25, 0.8, filaments);
    }

    vec3 hdStars(vec3 dir, float time) {
        vec3 result = vec3(0.0);
        // Two shells with fixed world directions. Keep each star within its hash cell.
        for (int layer = 0; layer < 2; layer++) {
            float scale = 70.0 + float(layer) * 67.0;
            vec3 p = dir * scale + vec3(float(layer) * 278.71);
            vec3 cell = floor(p);
            float seed = hdSkyHash(cell);
            if (seed < 0.83) continue;
            vec3 offset = vec3(hdSkyHash(cell + vec3(11.0)), hdSkyHash(cell + vec3(37.0)), hdSkyHash(cell + vec3(73.0)));
            offset = vec3(0.25) + 0.5 * offset;
            float size = mix(0.095, 0.24, seed * seed);
            float distance = length(fract(p) - offset);
            float brightness = (1.0 - smoothstep(0.025, size, distance)) * (0.8 + 0.2 * sin(time * 3.0 + seed * 521.0));
            float tint = hdSkyHash(cell + vec3(189.0));
            result += mix(vec3(0.49, 0.62, 1.0), vec3(1.0, 0.78, 0.52), tint) * brightness * 0.65;
        }
        return result;
    }

    vec3 hdAurora(vec3 viewDir, float time) {
        float azimuth = atan(viewDir.x, max(0.01, viewDir.z));
        float up = -viewDir.y;
        float wave = 0.19 + sin(azimuth * 6.0 + time * 0.08) * 0.062 + sin(azimuth * 13.0 - time * 0.11) * 0.022;
        float h = up - wave;
        float curtain = smoothstep(-0.025, 0.015, h) * (1.0 - smoothstep(0.015, 0.23, h));
        float rays = mix(0.3, 1.0, hdSkyNoise(vec3(azimuth * 35.0, h * 2.0, time * 0.035)));
        vec3 color = mix(vec3(0.01, 0.22, 0.10), vec3(0.16, 0.02, 0.22), smoothstep(0.02, 0.22, h));
        return color * (curtain * rays * smoothstep(0.0, 0.4, viewDir.z));
    }

    vec3 hdMeteor(vec3 dir, float time) {
        float slot = floor(time / 13.0);
        float age = mod(time, 13.0);
        vec3 seed = vec3(slot, 42.0, 7.0);
        if (age > 1.0 || hdSkyHash(seed) > 0.31) return vec3(0.0);
        float azimuth = hdSkyHash(seed + vec3(27.0)) * 6.2831853;
        float elevation = mix(0.2, 0.75, hdSkyHash(seed + vec3(51.0)));
        vec3 start = vec3(cos(azimuth) * cos(elevation), -sin(elevation), sin(azimuth) * cos(elevation));
        vec3 motion = vec3(-sin(azimuth) * 0.2, 0.12, cos(azimuth) * 0.2);
        vec3 head = normalize(start + age * motion);
        vec3 tail = normalize(start + max(0.0, age - 0.22) * motion);
        vec3 segment = head - tail;
        float t = clamp(dot(dir - tail, segment) / max(1e-8, dot(segment, segment)), 0.0, 1.0);
        float streak = 1.0 - smoothstep(0.0005, 0.0018, length(dir - normalize(tail + segment * t)));
        float brightness = streak * t * smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.45, 1.0, age));
        return vec3(1.0, 0.89, 0.60) * brightness;
    }

    float hdBodyHorizon(float up, float celestialY) {
        return smoothstep(-0.09, 0.04, up + 0.08) * smoothstep(-0.06975647, -0.00872654, celestialY);
    }

    vec3 hdSkyColor(vec3 viewDir, float bodyVisibility) {
        vec4 sun = u_hdSky[0];
        vec4 moon = u_hdSky[1];
        vec4 horizon = u_hdSky[2];
        vec4 zenith = u_hdSky[3];
        vec4 glow = u_hdSky[4];
        vec4 moonDisk = u_hdSky[5];
        vec4 moonLight = u_hdSky[6];
        vec4 pole = u_hdSky[7];
        vec4 flags = u_hdSky[8];
        vec4 haze = u_hdSky[9];
        vec4 details = u_hdSky[10];
        vec4 settings = u_hdSky[11];
        vec3 sunDir = normalize(vec3(sun.x, -sun.y + 0.05, sun.z));
        vec3 moonDir = normalize(vec3(moon.x, -moon.y + 0.05, moon.z));
        float up = -viewDir.y;
        float sunSide = dot(viewDir.xz, sunDir.xz) / max(0.0001, length(viewDir.xz) * length(sunDir.xz));
        sunSide = smoothstep(0.0, 1.0, 0.5 + 0.5 * sunSide * smoothstep(0.0, 0.35, length(viewDir.xz)));
        float zenithMix = smoothstep(-0.1, 0.7, up);
        float day = smoothstep(-0.30901699, 0.0, sun.y) * (1.0 - settings.x);
        vec3 away = mix(zenith.rgb * mix(0.7, 1.0, smoothstep(0.0, 0.34, sun.y)), horizon.rgb, smoothstep(0.0, 0.64, sun.y));
        vec3 horizonColor = mix(zenith.rgb, mix(away, horizon.rgb, sunSide), day);
        vec3 color = mix(horizonColor, zenith.rgb, zenithMix);
        color = mix(color, mix(horizon.rgb, zenith.rgb, smoothstep(0.0, settings.y, abs(up))), settings.x);
        vec3 glowDir = normalize(vec3(sun.x, -max(0.0, sun.y) + 0.05, sun.z));
        float scattering = max(0.0, dot(viewDir, glowDir));
        color += glow.rgb * glow.w * (pow(scattering, 128.0) * 0.4 + pow(scattering, 32.0) * 0.25 +
            pow(scattering, 8.0) * 0.15 + pow(scattering, 3.5) * 0.08);
        float night = pow(1.0 - day, mix(0.4, 0.9, sunSide * (1.0 - zenithMix)));
        float starsVisible = night * smoothstep(-0.1 + details.w, 0.07 + details.w, up);
        if (starsVisible > 0.001) {
            vec3 nightColor = vec3(0.000235294, 0.000235294, 0.000403251) + color * settings.x;
            vec3 starRay = hdStarDirection(viewDir, pole, flags);
            if (flags.z > 0.001) nightColor += hdNebula(starRay) * flags.z;
            color = mix(color, nightColor, starsVisible);
            if (bodyVisibility > 0.0 && flags.y > 0.5) color += hdStars(starRay, flags.x) * (starsVisible * details.z * bodyVisibility);
        }
        float elevation = max(0.0, up - haze.w) / 0.16;
        float transmittance = zenith.w * mix(1.0, exp(-horizon.w / (1.0 + elevation * elevation)),
            smoothstep(-0.42261826, 0.0, sun.y));
        color = mix(haze.rgb, color, transmittance);
        if (bodyVisibility <= 0.0) return color;

        float sunDot = dot(viewDir, sunDir);
        float sunDisc = smoothstep(0.99933, 0.99955, sunDot) * hdBodyHorizon(up, sun.y);
        color += glow.rgb * (sunDisc * transmittance * 5.0 * bodyVisibility);
        float moonDot = dot(viewDir, moonDir);
        float moonRadius = 0.03317 * moonLight.w;
        float coverage = smoothstep(cos(moonRadius * 1.06), cos(moonRadius * 0.92), moonDot) *
            hdBodyHorizon(up, moon.y) * moonDisk.w;
        float overlap = 1.0 - smoothstep(cos(moonRadius + 0.032) - 0.0007, cos(moonRadius + 0.018), dot(sunDir, moonDir));
        if (coverage > 0.001 && overlap > 0.001) {
            vec3 upRef = abs(moonDir.y) < 0.999 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
            vec3 right = normalize(cross(upRef, moonDir));
            vec3 moonUp = cross(moonDir, right);
            vec2 local = vec2(dot(viewDir, right), dot(viewDir, moonUp)) / sin(moonRadius);
            float localZ = sqrt(max(0.0, 1.0 - dot(local, local)));
            vec3 illuminant = vec3(moonLight.x, -moonLight.y, moonLight.z);
            vec2 tangent = vec2(dot(illuminant, right), dot(illuminant, moonUp));
            if (length(tangent) < 0.0001) tangent = vec2(1.0, 0.0);
            float phaseCos = 2.0 * moon.w - 1.0;
            vec3 phaseLight = vec3(normalize(tangent) * sqrt(max(0.0, 1.0 - phaseCos * phaseCos)), phaseCos);
            float lambert = max(0.0, dot(vec3(local, localZ), phaseLight));
            float lunarDiffuse = moon.w < 0.0001 ? 0.0 : lambert / max(0.10, lambert + localZ * 0.85);
            vec3 detailCoord = vec3((local + details.xy) * 3.0, localZ * 3.0);
            float maria = hdSkyNoise(detailCoord * 2.1);
            float textureDetail = mix(0.28, 1.0, smoothstep(0.2, 0.85, 0.65 * maria + 0.35 * hdSkyNoise(detailCoord * 8.3)));
            vec3 darkSide = mix(haze.rgb, vec3(0.000235294, 0.000235294, 0.000403251), transmittance);
            vec3 visibleMoon = darkSide + moonDisk.rgb * (textureDetail * (lunarDiffuse + 0.003) * transmittance);
            color = mix(color, visibleMoon, coverage * overlap * bodyVisibility);
        }
        if (flags.w > 0.001) color += hdAurora(viewDir, flags.x) * (flags.w * transmittance * bodyVisibility);
        if (flags.y > 0.5 && starsVisible > 0.001) color += hdMeteor(viewDir, flags.x) * (starsVisible * transmittance * bodyVisibility);
        return color;
    }
`;
