import type { HdEnvironment } from "../hd/HdEnvironment";
import { WeatherAtmosphere, type AtmosphereFrame, type AtmosphereHost } from "./WeatherAtmosphere";
import type { WeatherOptions } from "./WeatherConfig";

type WeatherFrameHost = AtmosphereHost & { stats: { frameCount: number } };
type LightSource = "sun" | "moon" | "lightning" | "ambient";

const clocks = new WeakMap<object, {
    atmosphere: WeatherAtmosphere;
    frame?: AtmosphereFrame;
    frameCount: number;
    options?: WeatherOptions;
}>();
const sceneLitFrames = new WeakSet<AtmosphereFrame>();

/** The shadow pass and the weather compositor sample the same world state for this frame. */
export function sampleWeatherFrame(
    host: WeatherFrameHost, environment: HdEnvironment, options: WeatherOptions,
    now = performance.now(), wallTime = Date.now(),
): AtmosphereFrame {
    let clock = clocks.get(host);
    const { frameCount } = host.stats;
    if (!clock || clock.frameCount > frameCount) {
        clock = { atmosphere: new WeatherAtmosphere(), frameCount };
        clocks.set(host, clock);
    }
    if (!clock.frame || clock.frameCount !== frameCount || clock.options !== options) {
        clock.frame = clock.atmosphere.update(host, environment, options, now, wallTime);
        clock.frameCount = frameCount;
        clock.options = options;
    }
    return clock.frame;
}

/** Lighting owns the outdoor background and its fog only while the weather clock is active. */
export function sampleWeatherSceneSky(
    host: WeatherFrameHost, environment: HdEnvironment, options: WeatherOptions | undefined,
    now = performance.now(), wallTime = Date.now(),
): AtmosphereFrame | undefined {
    if (!options?.lighting) return undefined;
    const frame = sampleWeatherFrame(host, environment, options, now, wallTime);
    return frame.surface ? frame : undefined;
}

export function clearWeatherFrame(host: object): void {
    clocks.delete(host);
}

export function weatherUsesSceneLighting(frame: AtmosphereFrame): boolean {
    return sceneLitFrames.has(frame);
}

/** Render-time override for 117 HD. Settings and authored indoor lighting stay intact. */
export class WeatherSceneLighting {
    readonly lightDirection = new Float32Array(3);
    readonly ambient = new Float32Array(3);
    readonly directional = new Float32Array(3);
    source?: LightSource;

    update(host: WeatherFrameHost, environment: HdEnvironment, options: WeatherOptions | undefined, now: number) {
        this.source = undefined;
        const frame = sampleWeatherSceneSky(host, environment, options, now);
        if (!frame) return undefined;

        const sunVisible = frame.sunDirection[1] < -0.01;
        const moonVisible = frame.moonDirection[1] < -0.01;
        const moonlight = moonVisible && (!sunVisible || frame.night >= 0.60);
        const direction = moonlight ? frame.moonDirection : frame.sunDirection;
        const flash = Math.min(1, Math.max(0, frame.flash));
        const flashStrength = Math.max(0, (flash - 0.07) / 0.93);
        this.source = flashStrength > 0 ? "lightning" : moonlight ? "moon" : sunVisible ? "sun" : "ambient";
        this.lightDirection.set(this.source === "lightning" ? frame.lightningDirection
            : this.source === "ambient" ? [0, -1, 0] : direction);
        const altitude = Math.min(1, Math.max(0, -direction[1] * 8));
        const direct = (sunVisible || moonlight) ? altitude * (moonlight ? 0.60 : 1) : 0;
        const strikeTint = [0.59, 0.75, 1.00];
        for (let i = 0; i < 3; i++) {
            this.ambient[i] = frame.environment.ambientColor[i] * environment.ambient * frame.brightness * 0.74
                + strikeTint[i] * flash * 0.16;
            this.directional[i] = this.source === "lightning"
                ? strikeTint[i] * flashStrength * 1.20
                : frame.environment.directionalColor[i] * frame.environment.lightStrength * direct * 0.9;
        }
        sceneLitFrames.add(frame);
        return frame;
    }
}
