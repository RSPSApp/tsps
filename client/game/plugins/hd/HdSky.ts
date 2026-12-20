import type { HdEnvironment } from "./HdEnvironment";
import { HD_LIGHTNING_TINT, HdLegacyLightning } from "./HdLegacyLightning";
import { resolveHdLightingEnvironment, type HdSeason } from "./HdSeasons";
import { HD_DAY_MS, HD_DEGREES, hdSkyDirection, sampleHdCelestialPositions, type HdSkyVector } from "./hdSkyAstronomy";
import upstreamPresets from "./skyPresets.json";

// 117HD SkyManager, SkyConfiguration, SkyRenderer and sky_presets.json at 828a758e.
// See public/images/water/LICENSE-117HD.txt.
const TAU = Math.PI * 2;
const DEFAULT_LATITUDE = 40.7128;
const DEFAULT_LONGITUDE = -74.006;
const OPTICAL_DEPTH = [0.026, 0.053, 0.136].map(channel => Math.log(1 + 2 * channel) + 0.08);
const SKY_PRESETS = new Map((upstreamPresets as HdSkyProfile[]).map(preset => [preset.name, preset]));
const GIELINOR = SKY_PRESETS.get("GIELINOR")!;
const STAR_MODES = { off: 0, realistic: 1, artistic: 2, static: 3 } as const;
const MOON_PHASES = {
    dynamic: -1, full_moon: 0.99, waning_gibbous: 0.75, third_quarter: 0.5, waning_crescent: 0.25,
    new_moon: 0, waxing_crescent: 0.25, first_quarter: 0.5, waxing_gibbous: 0.75,
} as const;

export interface HdSkySettings {
    daylightCycle: "off" | "default" | "real_time" | "custom" | "dawn" | "sunrise" | "day" | "sunset" | "dusk" | "night";
    nightBrightness: number;
    darkAreaBrightness?: number;
    ambientBrightness?: number;
    minimumAmbientLight?: number;
    directionalBrightness?: number;
    stars: keyof typeof STAR_MODES;
    nebulae: boolean;
    moonBehavior: "disabled" | "realistic" | "mirrored" | "static";
    moonPhase: keyof typeof MOON_PHASES;
    customCycleDurationMinutes: number;
    latitudeDegrees: number;
    longitudeDegrees: number;
    replaceVanillaSkyboxes?: boolean;
    glareIntensity?: number;
    waterSpecularReflections?: boolean;
    nightAdaptationEverywhere?: boolean;
    useLegacyBrightness?: boolean;
    legacyBrightness?: number;
    disableEnvironmentalLighting?: boolean;
    legacyLightning?: boolean;
}

interface SkyKeyframe {
    altitude: number;
    color: string;
}

interface SkyGradient {
    zenith?: SkyKeyframe[];
    horizon?: SkyKeyframe[];
    sunGlow?: SkyKeyframe[];
}

export interface HdSkyProfile {
    name?: string;
    parent?: string;
    profile?: SkyGradient;
    sunAngles?: [number, number];
    moonAngles?: [number, number];
    hideMoon?: boolean;
    forceMoonPhase?: string;
    moonSizeMult?: number;
    moonVisibility?: number;
    moonDiskColor?: string;
    moonDiskStrength?: number;
    moonDirectionalColor?: string;
    moonDirectionalStrength?: number;
    nightHorizonColor?: string;
    nightHorizonStrength?: number;
    nightAmbientColor?: string;
    nightAmbientStrength?: number;
    skyVisibility?: number;
    skyFogDensity?: number;
    skyFogHorizonAltitude?: number;
    skyFogColor?: string;
    skyColorTakeoverAngle?: number;
    starVisibility?: number;
    starHorizonHeight?: number;
    nebulaVisibility?: number;
    auroraVisibility?: number;
    sunStrength?: number;
    sunriseSunsetStrength?: number;
    customGradient?: boolean;
    horizonWidth?: number;
}

export interface HdSkyArea {
    profile?: string | HdSkyProfile;
    nightExposure?: number;
    hiddenVanillaSkybox?: boolean;
    allowSkyOverride?: boolean;
    instantTransition?: boolean;
    forceLighting?: boolean;
    lightningEffects?: boolean;
    hasSky: boolean;
}

export interface HdSkyFrame {
    now: number;
    perspective: boolean;
    scriptedSkybox: boolean;
    fogEnabled: boolean;
    fogHeight?: number;
    /** Display-referred regional fog or explicit sky override. */
    fogColor: ArrayLike<number>;
    area?: HdSkyArea;
    position?: readonly [x: number, z: number];
    season?: HdSeason;
}

/** Upstream only replaces models in environments marked to hide them. */
export function shouldReplaceHdScriptedSky(options: Pick<HdSkySettings, "replaceVanillaSkyboxes">, area?: HdSkyArea): boolean {
    return options.replaceVanillaSkyboxes === true && area?.hiddenVanillaSkybox === true;
}

export const HD_SKY_VECTORS = 12;
export const HD_SKY_FLOATS = HD_SKY_VECTORS * 4;

function saturate(value: number): number {
    return Math.max(0, Math.min(1, value));
}

function smooth(from: number, to: number, value: number): number {
    const t = saturate((value - from) / (to - from));
    return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

function mixColor(a: HdSkyVector, b: HdSkyVector, t: number): HdSkyVector {
    return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

function mul(color: ArrayLike<number>, strength: number): HdSkyVector {
    return [color[0] * strength, color[1] * strength, color[2] * strength];
}

function luminance(color: HdSkyVector): number {
    return dot(color, [0.2126, 0.7152, 0.0722]);
}

function dot(a: HdSkyVector, b: HdSkyVector): number {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize(v: HdSkyVector): HdSkyVector {
    return mul(v, 1 / Math.max(1e-8, Math.hypot(...v)));
}

function yDown(v: HdSkyVector): HdSkyVector {
    return [v[0], -v[1], v[2]];
}

export function srgbChannelToLinear(channel: number): number {
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

const colorCache = new Map<string, HdSkyVector>();
function linearHex(hex: string): HdSkyVector {
    let color = colorCache.get(hex);
    if (!color) {
        const packed = Number.parseInt(hex.slice(1), 16);
        color = [srgbChannelToLinear((packed >> 16) / 255), srgbChannelToLinear(((packed >> 8) & 255) / 255),
            srgbChannelToLinear((packed & 255) / 255)];
        colorCache.set(hex, color);
    }
    return color;
}

function gradient(keyframes: SkyKeyframe[], altitude: number): HdSkyVector {
    const next = keyframes.findIndex(frame => altitude < frame.altitude);
    if (next === 0) return linearHex(keyframes[0].color);
    if (next === -1) return linearHex(keyframes[keyframes.length - 1].color);
    const a = keyframes[next - 1], b = keyframes[next];
    return mixColor(linearHex(a.color), linearHex(b.color), smooth(a.altitude, b.altitude, altitude));
}

function mergedProfile(area?: string | HdSkyProfile): HdSkyProfile {
    const child = typeof area === "string" ? SKY_PRESETS.get(area) : area;
    if (!child || child === GIELINOR) return GIELINOR;
    const parent = mergedProfile(child.parent);
    return { ...parent, ...child, profile: { ...parent.profile, ...child.profile } };
}

function phaseKey(phase: string | undefined, fallback: HdSkySettings["moonPhase"]): HdSkySettings["moonPhase"] {
    const key = phase?.toLowerCase();
    return key && Object.hasOwn(MOON_PHASES, key) ? key as HdSkySettings["moonPhase"] : fallback;
}

function atmosphericLighting(directional: HdSkyVector, ambient: HdSkyVector, altitude: number): void {
    const elevation = Math.sin(Math.max(0, altitude) * HD_DEGREES);
    const curvature = 1 / 38;
    const airMass = Math.hypot(1, curvature) / Math.hypot(elevation, curvature);
    const directVisibility = smooth(0, 0.5, altitude);
    const twilight = smooth(-18, -12, altitude);
    for (let i = 0; i < 3; i++) {
        const depth = OPTICAL_DEPTH[i];
        directional[i] *= Math.exp(-depth * (airMass - 1)) * directVisibility;
        const scattering = (1 - Math.exp(-depth * airMass)) / (1 - Math.exp(-depth)) / airMass;
        ambient[i] *= scattering * Math.exp(Math.min(0, altitude) * (0.65 - 0.1 * i)) * twilight;
    }
}

function adaptedExposure(luma: number, target: number, brightness: number): number {
    const softFloor = 0.006;
    return mix(1, Math.max(1, (target * Math.max(brightness, 1) + softFloor) / (Math.max(0, luma) + softFloor)),
        saturate(brightness));
}

function randomDay(day: number, salt: number): number {
    let n = Math.imul(day ^ salt, 0x85ebca6b);
    n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
    return ((n ^ (n >>> 16)) >>> 0) / 0x1_0000_0000;
}

function auroraEvent(localSolarDays: number): number {
    const day = Math.floor(localSolarDays);
    let strength = 0;
    for (let event = day - 1; event <= day + 1; event++) {
        if (randomDay(event, 2741) >= 1 / 24) continue;
        const onset = (randomDay(event, 19583) - 0.5) * 4;
        const duration = (40 + randomDay(event, 43711) * 80) / 60;
        const elapsed = (localSolarDays - event) * 24 - onset;
        const envelope = smooth(0, duration * 0.2, elapsed) * smooth(duration, duration * 0.8, elapsed);
        strength += (1 - strength) * envelope;
    }
    return strength;
}

export class HdSky {
    readonly uniforms = new Float32Array(HD_SKY_FLOATS);
    readonly ambient = new Float32Array(3);
    readonly directional = new Float32Array(3);
    private readonly unscaledAmbient = new Float32Array(3);
    private readonly unscaledDirectional = new Float32Array(3);
    private readonly lightning = new HdLegacyLightning();
    readonly lightDirection = new Float32Array(3);
    private customEpoch?: number;
    private customDays = 0;
    private lastCustomUpdate?: number;
    private previousArea: HdSkyArea | undefined;
    private previousNightBrightness?: number;
    private previousNightAdaptation = false;
    private previousPosition: HdSkyFrame["position"];
    private transition?: { start: number; sky: Float32Array; ambient: Float32Array;
        directional: Float32Array; lightDirection: Float32Array; blendLighting: boolean };
    private cachedProfile = GIELINOR;

    get enabled(): boolean { return this.uniforms[3] > 0.5; }
    get fixedSun(): boolean { return this.cachedProfile.sunAngles !== undefined; }

    updateLegacyLightning(options: HdSkySettings, now: number, area?: HdSkyArea): number {
        return this.lightning.update(now, options.legacyLightning === true && area?.lightningEffects === true);
    }

    update(options: HdSkySettings, environment: HdEnvironment, frame: HdSkyFrame): void {
        const { now, perspective, scriptedSkybox, fogEnabled, fogColor, area, position } = frame;
        const previous = this.previousPosition;
        const teleported = position && previous && Math.max(Math.abs(position[0] - previous[0]), Math.abs(position[1] - previous[1])) >= 41;
        this.previousPosition = position;
        const adaptEverywhere = options.nightAdaptationEverywhere === true;
        const adaptationChanged = this.previousNightBrightness !== undefined &&
            (this.previousNightBrightness !== options.nightBrightness || this.previousNightAdaptation !== adaptEverywhere);
        this.previousNightBrightness = options.nightBrightness;
        this.previousNightAdaptation = adaptEverywhere;
        const mode = options.daylightCycle;
        const useLocation = mode === "real_time" || mode === "custom";
        const latitude = useLocation ? options.latitudeDegrees : DEFAULT_LATITUDE;
        const longitude = useLocation ? options.longitudeDegrees : DEFAULT_LONGITUDE;
        let utc = mode === "real_time" ? now : now * 24;
        if (mode === "custom") {
            if (this.customEpoch === undefined) {
                this.customEpoch = Math.floor(now / HD_DAY_MS) * HD_DAY_MS;
                this.customDays = 11 / 24 - longitude / 360;
            }
            if (this.lastCustomUpdate !== undefined) {
                this.customDays += Math.max(0, now - this.lastCustomUpdate) /
                    (Math.max(1, options.customCycleDurationMinutes) * 60_000);
            }
            this.lastCustomUpdate = now;
            utc = this.customEpoch + this.customDays * HD_DAY_MS;
        } else {
            this.lastCustomUpdate = undefined;
        }
        const hasSky = area?.hasSky ?? environment.name !== "interior";
        const active = mode !== "off" && hasSky;
        const lightning = this.updateLegacyLightning(options, now, area);
        this.uniforms[47] = lightning;
        const visible = active && perspective && (!scriptedSkybox || shouldReplaceHdScriptedSky(options, area));
        const previouslyVisible = this.enabled;
        this.uniforms[3] = Number(visible);
        const lighting = resolveHdLightingEnvironment(environment, frame.season ?? "SUMMER",
            options.disableEnvironmentalLighting, area?.forceLighting);
        const ambient = mul(lighting.ambientColor, lighting.ambient * 0.74);
        const directional = mul(lighting.directionalColor, lighting.lightStrength * 0.9);
        let lightDirection = hdSkyDirection([environment.lightPitch * HD_DEGREES, environment.lightYaw * HD_DEGREES]);
        if (!active) {
            this.transition = undefined;
            if (this.previousArea !== area) {
                this.previousArea = area;
                this.cachedProfile = mergedProfile(area?.profile);
            }
            if (options.nightAdaptationEverywhere) {
                const luma = luminance(ambient) + luminance(directional) * Math.max(0, -lightDirection[1]);
                const exposure = adaptedExposure(luma, (area?.nightExposure ?? 1) * 1.5, options.nightBrightness / 100);
                this.unscaledAmbient.set(mul(ambient, exposure));
                this.unscaledDirectional.set(mul(directional, exposure));
            } else {
                this.unscaledAmbient.set(ambient);
                this.unscaledDirectional.set(directional);
            }
            this.lightDirection.set(lightDirection);
            this.updateLightingOutput(options, !hasSky);
            return;
        }

        if (this.previousArea !== area) {
            const nextProfile = mergedProfile(area?.profile);
            const fixedModeChanged = Boolean(this.cachedProfile.sunAngles) !== Boolean(nextProfile.sunAngles);
            const skip = teleported || area?.instantTransition || this.previousArea?.instantTransition || fixedModeChanged;
            this.transition = visible && previouslyVisible && !skip ? {
                start: now, sky: this.uniforms.slice(), ambient: this.unscaledAmbient.slice(),
                directional: this.unscaledDirectional.slice(), lightDirection: this.lightDirection.slice(), blendLighting: true,
            } : undefined;
            this.previousArea = area;
            this.cachedProfile = nextProfile;
        }
        const profile = this.cachedProfile;
        const celestial = sampleHdCelestialPositions(utc, latitude, longitude);
        const fixed = profile.sunAngles ?? SKY_PRESETS.get(mode.toUpperCase())?.sunAngles;
        const sunAngles: [number, number] = fixed ? [fixed[0] * HD_DEGREES, fixed[1] * HD_DEGREES] : celestial.sun;
        const sun = hdSkyDirection(sunAngles);
        const mirrored = options.moonBehavior === "mirrored";
        const hidden = options.moonBehavior === "disabled";
        const staticMoon = profile.moonAngles ?? (options.moonBehavior === "static" ? [25, 73] : undefined);
        const moonAngles: [number, number] = staticMoon ? [staticMoon[0] * HD_DEGREES, staticMoon[1] * HD_DEGREES] :
            mirrored ? [-sunAngles[0], sunAngles[1] + Math.PI] : celestial.moon;
        const moon = hdSkyDirection(moonAngles);
        const orbit = mirrored ? (utc / HD_DAY_MS / 29.53059) % 1 : celestial.phase;
        const phase = phaseKey(profile.forceMoonPhase, hidden ? "first_quarter" : options.moonPhase);
        const naturalIllumination = mirrored ? 0.5 - 0.5 * Math.cos(orbit * TAU) :
            fixed && mode !== "night" ? saturate((1 - dot(sun, moon)) * 0.5) : celestial.illumination;
        const illumination = phase === "dynamic" ? naturalIllumination : MOON_PHASES[phase];
        let moonLighting = sun;
        if (mirrored || mode === "night") {
            const axis = normalize([Math.cos(moonAngles[1]), 0, -Math.sin(moonAngles[1])]);
            const side = orbit > 0.5 ? -1 : 1;
            moonLighting = normalize([axis[0] * side, -0.35, axis[2] * side]);
        }
        if (phase.startsWith("waning") || phase === "third_quarter") {
            const radial = dot(moonLighting, moon);
            moonLighting = moon.map((component, index) => component * 2 * radial - moonLighting[index]) as HdSkyVector;
        }

        const altitude = sunAngles[0] / HD_DEGREES;
        const moonAltitude = moonAngles[0] / HD_DEGREES;
        const nightColor = mul(linearHex(profile.nightHorizonColor ?? "#548DFF"), profile.nightHorizonStrength ?? 0.004);
        const flashMix = saturate(lightning);
        const asLinear: HdSkyVector = [
            mix(srgbChannelToLinear(fogColor[0]), HD_LIGHTNING_TINT, flashMix),
            mix(srgbChannelToLinear(fogColor[1]), HD_LIGHTNING_TINT, flashMix),
            mix(srgbChannelToLinear(fogColor[2]), HD_LIGHTNING_TINT, flashMix),
        ];
        const gradients = profile.profile!;
        let horizon = gradient(gradients.horizon!, altitude);
        let zenith = gradient(gradients.zenith!, altitude);
        let sunGlow = gradient(gradients.sunGlow!, altitude);
        if (!profile.customGradient) {
            const suppression = (1 - (profile.sunStrength ?? 1)) * smooth(-25, 0, altitude);
            const sunTarget = mixColor(asLinear, nightColor, smooth(5, -5, altitude));
            horizon = mixColor(horizon, sunTarget, suppression);
            zenith = mixColor(zenith, sunTarget, suppression);
            const takeoverAngle = Math.max(0, profile.skyColorTakeoverAngle ?? 40);
            const twilight = altitude < 0 ? smooth(-15, 0, altitude) :
                takeoverAngle === 0 ? 0 : smooth(takeoverAngle, 0, altitude);
            const sunsetSuppression = (1 - (profile.sunriseSunsetStrength ?? 1)) * twilight;
            const takeover = altitude < 0 ? 0 : takeoverAngle === 0 ? 1 : smooth(0, takeoverAngle, altitude);
            const blendFog = 1 - (1 - sunsetSuppression) * (1 - takeover);
            const blendNight = smooth(-6, -18, altitude);
            // Keep the sky gradient above the horizon, including with unlimited fog height.
            const horizonFog = fogEnabled ? blendFog : blendFog * 0.35;
            const zenithFog = fogEnabled && (frame.fogHeight ?? 0) <= 0 ? blendFog * 0.75 : 0;
            horizon = mixColor(mixColor(horizon, asLinear, horizonFog), nightColor, blendNight);
            zenith = mixColor(mixColor(zenith, asLinear, zenithFog), nightColor, blendNight);
            sunGlow = mul(sunGlow, (1 - suppression) * (1 - sunsetSuppression));
        }
        const haze = profile.skyFogColor ?
            mixColor(linearHex(profile.skyFogColor), profile.customGradient ? horizon : nightColor, smooth(5, -5, altitude)) : horizon;
        const moonSize = profile.moonSizeMult ?? 1;
        const moonBaseColor = linearHex(profile.moonDiskColor ?? "#7F92FF");
        const moonDiskStrength = profile.moonDiskStrength ?? 6.2;
        const moonVis = profile.hideMoon || (hidden && !profile.forceMoonPhase) ? 0 : profile.moonVisibility ?? 1;
        const moonStrength = (profile.moonDirectionalStrength ?? 0.0008 * moonDiskStrength * moonSize ** 2) *
            (profile.hideMoon ? 0 : illumination);
        const moonDirectional = mul(profile.moonDirectionalColor ? linearHex(profile.moonDirectionalColor) : moonBaseColor, moonStrength);
        const moonAmbient = moonDirectional.map((c, index) => c * 0.5 * (Math.exp(OPTICAL_DEPTH[index]) - 1)) as HdSkyVector;
        atmosphericLighting(directional, ambient, altitude);
        atmosphericLighting(moonDirectional, moonAmbient, moonAltitude);
        const nightAmbient = mul(linearHex(profile.nightAmbientColor ?? "#94B8FF"), profile.nightAmbientStrength ?? 0.005);
        for (let i = 0; i < 3; i++) moonAmbient[i] += nightAmbient[i];
        const dayLuma = luminance(ambient) + luminance(directional) * Math.max(0, sun[1]);
        const nightLuma = luminance(moonAmbient) + luminance(moonDirectional) * Math.max(0, moon[1]);
        const brightness = options.nightBrightness / 100;
        const target = (area?.nightExposure ?? 1) * 1.5;
        let exposure = adaptedExposure(dayLuma + nightLuma, target, brightness);
        const handoff = Math.min(nightLuma * exposure / Math.max(1e-8, dayLuma + nightLuma * exposure),
            1 - smooth(-8, 0, altitude));
        if (options.nightAdaptationEverywhere) {
            for (let i = 0; i < 3; i++) {
                ambient[i] *= exposure;
                directional[i] *= exposure;
            }
        } else {
            exposure = mix(1, adaptedExposure(nightLuma, target - dayLuma / Math.max(1, brightness), brightness),
                smooth(3.8, -6, altitude));
        }
        for (let i = 0; i < 3; i++) {
            ambient[i] += moonAmbient[i] * exposure;
            moonDirectional[i] *= exposure;
        }
        const moonShadows = altitude < -4 && moonAltitude > 0 && handoff >= 0.5;
        const key = moonShadows ? mul(moonDirectional, smooth(0.5, 0.8, handoff)) : mul(directional, 1 - smooth(0.2, 0.5, handoff));
        for (let i = 0; i < 3; i++) ambient[i] += 0.25 * (directional[i] + moonDirectional[i] - key[i]);
        lightDirection = yDown(moonShadows ? moon : sun);
        this.unscaledAmbient.set(ambient);
        this.unscaledDirectional.set(key);
        this.lightDirection.set(lightDirection);

        const days = utc / HD_DAY_MS;
        const aurora = auroraEvent(days + longitude / 360) * smooth(-6, -18, celestial.sun[0] / HD_DEGREES);
        const pole = yDown(hdSkyDirection([latitude * HD_DEGREES, 0]));
        const libration = staticMoon || mirrored ? [0, 0] : [
            Math.sin(days / 27.55455 * TAU) * 7.9 * HD_DEGREES,
            Math.sin(days / 27.21222 * TAU) * 6.7 * HD_DEGREES,
        ];
        this.uniforms.set([
            ...sun, Number(visible),
            ...moon, illumination,
            ...horizon, fogEnabled ? Math.max(0, profile.skyFogDensity ?? environment.fogDepth / 10) : 0,
            ...zenith, saturate(profile.skyVisibility ?? 1),
            ...sunGlow, saturate((options.glareIntensity ?? 100) / 100),
            ...mul(moonBaseColor, moonDiskStrength), moonVis,
            ...moonLighting, moonSize,
            ...pole, (days % 1) * TAU,
            (now % (HD_DAY_MS * 7)) / 1000, STAR_MODES[options.stars],
            options.nebulae ? profile.nebulaVisibility ?? 1 : 0, aurora * (profile.auroraVisibility ?? 1),
            ...haze, Math.sin((profile.skyFogHorizonAltitude ?? 0) * HD_DEGREES),
            ...libration, profile.starVisibility ?? 1, ((profile.starHorizonHeight ?? 1) - 1) * 1.2,
            Number(profile.customGradient ?? false), Math.sin((profile.horizonWidth ?? 16) * HD_DEGREES),
            Number(options.waterSpecularReflections !== false), lightning,
        ]);
        // A previous area's light contribution may have been captured at a different user
        // exposure. Keep the atmospheric fade, but apply the new illumination immediately.
        if (this.transition && adaptationChanged) this.transition.blendLighting = false;
        this.applyAreaTransition(now, fogEnabled, options.nebulae);
        this.updateLightingOutput(options, !hasSky);
    }

    private updateLightingOutput(options: HdSkySettings, indoors: boolean): void {
        const legacy = options.useLegacyBrightness ? (options.legacyBrightness ?? 20) / 20 : 1;
        const indoor = indoors ? (options.darkAreaBrightness ?? 100) / 100 : 1;
        const ambientScale = legacy * indoor * (options.ambientBrightness ?? 100) / 100;
        const directionalScale = legacy * indoor * (options.directionalBrightness ?? 100) / 100;
        const floor = (options.minimumAmbientLight ?? 0) / 100;
        const ambient = mul(this.unscaledAmbient, ambientScale);
        const fill = Math.max(0, floor - luminance(ambient));
        for (let i = 0; i < 3; i++) {
            this.ambient[i] = ambient[i] + fill;
            this.directional[i] = this.unscaledDirectional[i] * directionalScale;
        }
    }

    private applyAreaTransition(now: number, fogEnabled: boolean, nebulae: boolean): void {
        const transition = this.transition;
        if (!transition) return;
        const t = smooth(0, 3000, now - transition.start);
        if (t >= 1) {
            this.transition = undefined;
            return;
        }
        // Interpolate authored atmosphere, visibility and lighting. Clock, toggles and star
        // rotation stay live. Interruptions start from the currently displayed blend.
        for (const [start, end] of [[0, 3], [4, 19], [20, 28], [35, 40], [42, 46]]) {
            for (let i = start; i < end; i++) this.uniforms[i] = mix(transition.sky[i], this.uniforms[i], t);
        }
        if (!fogEnabled) this.uniforms[11] = 0;
        if (nebulae) this.uniforms[34] = mix(transition.sky[34], this.uniforms[34], t);
        if (!transition.blendLighting) return;
        for (const [current, from] of [[this.unscaledAmbient, transition.ambient], [this.unscaledDirectional, transition.directional],
            [this.lightDirection, transition.lightDirection]]) {
            for (let i = 0; i < 3; i++) current[i] = mix(from[i], current[i], t);
        }
        const directionLength = Math.hypot(...this.lightDirection);
        if (directionLength > 1e-6) {
            for (let i = 0; i < 3; i++) this.lightDirection[i] /= directionLength;
        } else {
            this.lightDirection.set(transition.lightDirection);
        }
    }
}
