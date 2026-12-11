import { checkMobile, hasCoarsePointer, isHandheldDevice, isIos } from "../../common/utils/DeviceUtil";

/**
 * What the browser can allocate. This is deliberately the *capability* side of the profile;
 * the performance tier is decided by PerformancePolicy from these limits plus the probe and
 * saved history.
 */
export interface RenderCapabilities {
    webgl2: boolean;
    maxTextureSize: number;
    maxArrayTextureLayers: number;
    maxSamples: number;
    maxRenderbufferSize: number;
    maxAnisotropy: number;
    compressedFormats: readonly string[];
    /** navigator.gpu exists. The actual adapter limits are probed separately. */
    webgpu: boolean;
    /** Adapter limits when the async WebGPU probe has run. */
    webgpuLimits?: WebGPULimits;
    /** Stable key for the capability set, used in the Auto cache and device history. */
    signature: string;
}

export interface WebGPULimits {
    maxTextureDimension2D: number;
    maxTextureArrayLayers: number;
    maxBufferSize: number;
    maxBindGroups: number;
    maxSampledTexturesPerShaderStage: number;
}

export interface DeviceProfileFacts {
    handheld: boolean;
    ios: boolean;
    phone: boolean;
    coarsePointer: boolean;
    cores: number;
    coresKnown: boolean;
    deviceMemoryGb?: number;
}

export interface DeviceProfile {
    facts: DeviceProfileFacts;
    capabilities: RenderCapabilities;
    /** Stable enough to cache a tier, without the full user agent. */
    signature: string;
    platform: "ios" | "android" | "desktop";
}

const EMPTY_CAPABILITIES: RenderCapabilities = {
    webgl2: false,
    maxTextureSize: 0,
    maxArrayTextureLayers: 0,
    maxSamples: 0,
    maxRenderbufferSize: 0,
    maxAnisotropy: 0,
    compressedFormats: [],
    webgpu: false,
    signature: "none",
};

let cachedCapabilities: RenderCapabilities | undefined;

function readNumber(value: unknown): number {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number | 0 : 0;
}

/**
 * Read the WebGL2 limits from a throwaway context. WebGPU adapter limits are asynchronous, so
 * the sync profile only records whether navigator.gpu exists; the async probe adds the adapter
 * limits later when it needs them.
 */
export function detectRenderCapabilities(force = false): RenderCapabilities {
    if (!force && cachedCapabilities) return cachedCapabilities;
    if (typeof document === "undefined") {
        cachedCapabilities = EMPTY_CAPABILITIES;
        return cachedCapabilities;
    }

    let gl: WebGL2RenderingContext | null = null;
    try {
        // Do not resize the element: a host page or a test can share its canvas factory, and the
        // limits do not depend on the drawing-buffer size. The context is released below.
        const canvas = document.createElement("canvas");
        gl = canvas.getContext("webgl2", {
            alpha: false,
            antialias: false,
            depth: false,
            stencil: false,
            failIfMajorPerformanceCaveat: false,
        });
        if (!gl) {
            cachedCapabilities = { ...EMPTY_CAPABILITIES, webgpu: hasWebGPU() };
            return cachedCapabilities;
        }
        const anisotropyExtension = gl.getExtension("EXT_texture_filter_anisotropic")
            ?? gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic");
        const compressedFormats: string[] = [];
        for (const name of [
            "WEBGL_compressed_texture_astc",
            "WEBGL_compressed_texture_etc",
            "WEBGL_compressed_texture_etc1",
            "WEBGL_compressed_texture_s3tc",
        ]) {
            if (gl.getExtension(name)) compressedFormats.push(name);
        }
        const maxTextureSize = readNumber(gl.getParameter(gl.MAX_TEXTURE_SIZE));
        const maxArrayTextureLayers = readNumber(gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS));
        const maxSamples = readNumber(gl.getParameter(gl.MAX_SAMPLES));
        const maxRenderbufferSize = readNumber(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
        const maxAnisotropy = anisotropyExtension
            ? readNumber(gl.getParameter(anisotropyExtension.MAX_TEXTURE_MAX_ANISOTROPY_EXT))
            : 0;
        const webgpu = hasWebGPU();
        cachedCapabilities = {
            webgl2: true,
            maxTextureSize,
            maxArrayTextureLayers,
            maxSamples,
            maxRenderbufferSize,
            maxAnisotropy,
            compressedFormats,
            webgpu,
            signature: [
                "gl2",
                maxTextureSize,
                maxArrayTextureLayers,
                maxSamples,
                maxRenderbufferSize,
                maxAnisotropy,
                compressedFormats.join("+") || "none",
                webgpu ? "gpu" : "nogpu",
            ].join(":"),
        };
    } catch {
        cachedCapabilities = { ...EMPTY_CAPABILITIES, webgpu: hasWebGPU() };
    } finally {
        try {
            gl?.getExtension("WEBGL_lose_context")?.loseContext();
        } catch {}
    }
    return cachedCapabilities;
}

function hasWebGPU(): boolean {
    return typeof navigator !== "undefined" && !!(navigator as Navigator & { gpu?: unknown }).gpu;
}

/**
 * WebGPU adapter limits are asynchronous. This is separate from the sync capability snapshot
 * so startup does not wait for an adapter; callers that build WebGPU resources can merge it in.
 */
export async function probeWebGPUCapabilities(): Promise<RenderCapabilities | undefined> {
    if (!hasWebGPU()) return undefined;
    try {
        const gpu = (navigator as Navigator & {
            gpu?: { requestAdapter(options?: { powerPreference?: string }): Promise<any> };
        }).gpu;
        const adapter = await gpu?.requestAdapter({ powerPreference: "high-performance" });
        const limits = adapter?.limits;
        if (!limits) return undefined;
        const base = detectRenderCapabilities();
        const webgpuLimits: WebGPULimits = {
            maxTextureDimension2D: readNumber(limits.maxTextureDimension2D),
            maxTextureArrayLayers: readNumber(limits.maxTextureArrayLayers),
            maxBufferSize: readNumber(limits.maxBufferSize),
            maxBindGroups: readNumber(limits.maxBindGroups),
            maxSampledTexturesPerShaderStage: readNumber(limits.maxSampledTexturesPerShaderStage),
        };
        const signature = [
            base.signature,
            "gpu",
            webgpuLimits.maxTextureDimension2D,
            webgpuLimits.maxTextureArrayLayers,
            webgpuLimits.maxBufferSize,
            webgpuLimits.maxBindGroups,
            webgpuLimits.maxSampledTexturesPerShaderStage,
        ].join(":");
        cachedCapabilities = { ...base, webgpuLimits, signature };
        return cachedCapabilities;
    } catch {
        return undefined;
    }
}

function coresBucket(coresKnown: boolean, cores: number): string {
    if (!coresKnown) return "?";
    if (cores <= 2) return "1-2";
    if (cores <= 4) return "3-4";
    if (cores <= 8) return "5-8";
    return "9+";
}

function memoryBucket(memoryGb: number | undefined): string {
    // deviceMemory is rounded and absent in Safari/Firefox. Treat it as a bucket, never a
    // precise number, so a 6 GB device does not become a class nobody tests.
    if (memoryGb === undefined) return "?";
    if (memoryGb <= 2) return "<=2";
    if (memoryGb <= 4) return "<=4";
    if (memoryGb < 8) return "<8";
    return "8+";
}

export function buildDeviceSignature(
    facts: DeviceProfileFacts,
    capabilities: RenderCapabilities = EMPTY_CAPABILITIES,
): string {
    const platform = facts.ios ? "ios" : facts.handheld ? "mobile" : "desktop";
    return [
        "v4",
        platform,
        facts.coarsePointer ? "coarse" : "fine",
        coresBucket(facts.coresKnown, facts.cores),
        memoryBucket(facts.deviceMemoryGb),
        capabilities.signature,
    ].join(":");
}

export function getDeviceProfile(
    facts: DeviceProfileFacts = {
        handheld: isHandheldDevice,
        ios: isIos,
        phone: checkMobile(),
        coarsePointer: hasCoarsePointer,
        cores: 4,
        coresKnown: false,
    },
    capabilities: RenderCapabilities = detectRenderCapabilities(),
): DeviceProfile {
    return {
        facts,
        capabilities,
        signature: buildDeviceSignature(facts, capabilities),
        platform: facts.ios ? "ios" : facts.phone ? "android" : "desktop",
    };
}

export function resetRenderCapabilitiesForTests(): void {
    cachedCapabilities = undefined;
}
