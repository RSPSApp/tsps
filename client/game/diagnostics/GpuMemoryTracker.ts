/**
 * Estimates GPU-resident bytes at allocation time (never by querying GL per frame).
 * Every byte is a labelled estimate from the resource descriptor; counts add on create and
 * subtract on delete/resize so the snapshot tracks what is currently retained.
 */

export type GpuMemoryCategory = "tex" | "fb" | "buf";

export type GpuMemorySnapshot = {
    textureBytes: number;
    framebufferBytes: number;
    bufferBytes: number;
    textureCount: number;
    framebufferCount: number;
    bufferCount: number;
    stale: boolean;
};

type TrackedResource = {
    category: GpuMemoryCategory;
    bytes: number;
};

type LifecycleMethod = "delete" | "destroy" | "resize" | "restore";

function bytesPerTextureFormat(format: string | number | undefined): number {
    if (typeof format === "number") {
        // Common WebGL formats: RGBA16F/RGBA32F variants are larger; most are 4 bytes.
        if (format === 0x8814) return 16; // RGBA32F
        return format === 0x881a || format === 0x823c ? 8 : 4; // RGBA16F / RG32F
    }
    const f = String(format ?? "rgba8unorm").toLowerCase();
    if (f.startsWith("rgba32")) return 16;
    if (f.startsWith("rgba16")) return 8;
    if (f.startsWith("rgba8") || f.startsWith("bgra8") || f.startsWith("rgb10a2") || f.startsWith("rg11b10")) {
        return 4;
    }
    if (f.startsWith("rg32")) return 8;
    if (f.startsWith("rg16") || f.startsWith("rg8")) return 2;
    if (f.startsWith("depth16")) return 2;
    if (f.startsWith("r32") || f.startsWith("depth32") || f.startsWith("depth24")) return 4;
    if (f.startsWith("r16")) return 2;
    if (f.startsWith("r8")) return 1;
    if (f.startsWith("stencil")) return 4;
    return 4;
}

function bytesPerRenderbufferFormat(format: number): number {
    // RGBA8 (0x8058) / RGBA16F / DEPTH24 etc. use at least 4 bytes in WebGL renderbuffers.
    if (format === 0x881a || format === 0x8814 || format === 0x8d70) return 8;
    return 4;
}

function textureEstimate(texture: {
    width?: number;
    height?: number;
    depth?: number;
    is3D?: boolean;
    mipmaps?: boolean;
    faces?: unknown[];
}): number {
    const width = Math.max(0, Number(texture.width) || 0);
    const height = Math.max(0, Number(texture.height) || 0);
    const depth = Math.max(1, Number(texture.depth) || 1);
    const layers = Math.max(depth, texture.faces?.length ?? 1);
    let bytes = width * height * layers * 4;
    if (texture.mipmaps) bytes = Math.ceil(bytes * (4 / 3));
    return bytes;
}

function renderbufferEstimate(renderbuffer: {
    width?: number;
    height?: number;
    samples?: number;
    internalFormat?: number;
}): number {
    const width = Math.max(0, Number(renderbuffer.width) || 0);
    const height = Math.max(0, Number(renderbuffer.height) || 0);
    const samples = Math.max(1, Number(renderbuffer.samples) || 0);
    const bpp = bytesPerRenderbufferFormat(Number(renderbuffer.internalFormat) || 0);
    return width * height * bpp * samples;
}

export function estimateGpuTextureBytes(desc: GPUTextureDescriptor): number {
    const size = Array.isArray(desc.size)
        ? desc.size
        : [desc.size.width, desc.size.height, desc.size.depthOrArrayLayers ?? 1];
    const width = Math.max(1, Number(size[0]) || 1);
    const height = Math.max(1, Number(size[1]) || 1);
    const depth = Math.max(1, Number(size[2] ?? 1) || 1);
    let bytes = width * height * depth * bytesPerTextureFormat(desc.format);
    const mipLevels = Math.max(1, Number(desc.mipLevelCount ?? 1) || 1);
    if (mipLevels > 1) bytes = Math.ceil(bytes * (4 / 3));
    const samples = Math.max(1, Number(desc.sampleCount ?? 1) || 1);
    if (samples > 1) bytes *= samples;
    return Math.ceil(bytes);
}

export class GpuMemoryTracker {
    private entries = new WeakMap<object, TrackedResource>();
    private totals: Record<GpuMemoryCategory, number> = { tex: 0, fb: 0, buf: 0 };
    private counts: Record<GpuMemoryCategory, number> = { tex: 0, fb: 0, buf: 0 };
    private stale = false;

    track(
        resource: object,
        category: GpuMemoryCategory,
        bytes: number,
        lifecycle: readonly LifecycleMethod[] = ["delete"],
        measure?: () => number,
    ): void {
        if (!resource || typeof resource !== "object") return;
        const nextBytes = Math.max(0, Math.ceil(Number.isFinite(bytes) ? bytes : 0));
        const existing = this.entries.get(resource);
        if (existing) {
            this.update(resource, nextBytes, category);
            return;
        }
        this.entries.set(resource, { category, bytes: nextBytes });
        this.totals[category] += nextBytes;
        this.counts[category]++;
        const self = this;
        for (const method of lifecycle) {
            try {
                const target = resource as unknown as Record<string, unknown>;
                const original = target[method];
                if (typeof original !== "function") continue;
                target[method] = function (this: unknown, ...args: unknown[]) {
                    if (method === "delete" || method === "destroy") self.untrack(resource);
                    const result = (original as (...a: unknown[]) => unknown).apply(this, args);
                    if (method === "resize" || method === "restore") {
                        const updated = measure ? measure() : nextBytes;
                        self.update(resource, updated);
                    }
                    return result;
                };
            } catch {}
        }
    }

    update(resource: object, bytes: number, category?: GpuMemoryCategory): void {
        const entry = this.entries.get(resource);
        if (!entry) return;
        const nextBytes = Math.max(0, Math.ceil(Number.isFinite(bytes) ? bytes : 0));
        if (category && category !== entry.category) {
            this.totals[entry.category] -= entry.bytes;
            this.counts[entry.category]--;
            entry.category = category;
            this.totals[category] += nextBytes;
            this.counts[category]++;
        } else {
            this.totals[entry.category] += nextBytes - entry.bytes;
        }
        entry.bytes = nextBytes;
    }

    reclassify(resource: unknown, category: GpuMemoryCategory): void {
        if (!resource || typeof resource !== "object") return;
        const entry = this.entries.get(resource);
        if (!entry || entry.category === category) return;
        this.totals[entry.category] -= entry.bytes;
        this.counts[entry.category]--;
        entry.category = category;
        this.totals[category] += entry.bytes;
        this.counts[category]++;
    }

    untrack(resource: object): void {
        const entry = this.entries.get(resource);
        if (!entry) return;
        this.entries.delete(resource);
        this.totals[entry.category] = Math.max(0, this.totals[entry.category] - entry.bytes);
        this.counts[entry.category] = Math.max(0, this.counts[entry.category] - 1);
    }

    isTracked(resource: object): boolean {
        return this.entries.has(resource);
    }

    markContextLost(): void {
        this.stale = true;
    }

    markContextRestored(): void {
        this.stale = false;
    }

    reset(): void {
        this.entries = new WeakMap();
        this.totals = { tex: 0, fb: 0, buf: 0 };
        this.counts = { tex: 0, fb: 0, buf: 0 };
        this.stale = false;
    }

    snapshot(): GpuMemorySnapshot {
        return {
            textureBytes: this.totals.tex,
            framebufferBytes: this.totals.fb,
            bufferBytes: this.totals.buf,
            textureCount: this.counts.tex,
            framebufferCount: this.counts.fb,
            bufferCount: this.counts.buf,
            stale: this.stale,
        };
    }
}

export const gpuMemoryTracker = new GpuMemoryTracker();

/** Tracks one PicoGL texture resource (including the custom texture-array wrapper). */
export function trackPicoTextureResource(
    resource: unknown,
    tracker: GpuMemoryTracker = gpuMemoryTracker,
): void {
    if (!resource || typeof resource !== "object") return;
    const texture = resource as Parameters<typeof textureEstimate>[0];
    tracker.track(
        resource,
        "tex",
        textureEstimate(texture),
        ["delete", "resize", "restore"],
        () => textureEstimate(texture),
    );
}

/** Wraps a PicoGL App's resource factories with zero per-frame work. */
export function instrumentPicoApp(app: object, tracker: GpuMemoryTracker = gpuMemoryTracker): void {
    const target = app as Record<string, unknown>;
    if (target.__osrsGpuInstrumented) return;
    try {
        target.__osrsGpuInstrumented = true;
    } catch {
        return;
    }
    const wrapFactory = (name: string, after: (resource: any) => void): void => {
        const original = target[name];
        if (typeof original !== "function") return;
        target[name] = function (this: unknown, ...args: unknown[]) {
            const resource = (original as (...a: unknown[]) => any).apply(this, args);
            try {
                after(resource);
            } catch {}
            return resource;
        };
    };
    for (const name of ["createTexture2D", "createTextureArray", "createTexture3D", "createCubemap"]) {
        wrapFactory(name, (resource) => trackPicoTextureResource(resource, tracker));
    }
    wrapFactory("createRenderbuffer", (resource) => {
        if (!resource) return;
        tracker.track(
            resource,
            "fb",
            renderbufferEstimate(resource),
            ["delete", "resize", "restore"],
            () => renderbufferEstimate(resource),
        );
    });
    const bufferEstimate = (resource: any): number =>
        typeof resource?.byteLength === "number"
            ? resource.byteLength
            : Math.max(0, Number(resource?.size) || 0) * 4;
    for (const name of [
        "createVertexBuffer",
        "createIndexBuffer",
        "createMatrixBuffer",
        "createInterleavedBuffer",
        "createUniformBuffer",
    ]) {
        wrapFactory(name, (resource) => {
            if (!resource) return;
            tracker.track(resource, "buf", bufferEstimate(resource), ["delete"], () => bufferEstimate(resource));
        });
    }
    wrapFactory("createFramebuffer", (framebuffer) => {
        if (!framebuffer || framebuffer.__osrsFramebufferWrapped) return;
        framebuffer.__osrsFramebufferWrapped = true;
        for (const method of ["colorTarget", "depthTarget"] as const) {
            const original = framebuffer[method];
            if (typeof original !== "function") continue;
            framebuffer[method] = function (...args: any[]) {
                if (method === "colorTarget") tracker.reclassify(args[1], "fb");
                else tracker.reclassify(args[0], "fb");
                return original.apply(this, args);
            };
        }
    });
}

/** Tracks a raw WebGL texture allocated outside PicoGL (e.g. the widget renderer). */
export function trackRawGlTexture(
    texture: unknown,
    width: number,
    height: number,
    tracker: GpuMemoryTracker = gpuMemoryTracker,
): void {
    if (!texture || typeof texture !== "object") return;
    tracker.track(
        texture,
        "tex",
        Math.max(0, width | 0) * Math.max(0, height | 0) * 4,
        [],
    );
}

/** Updates a raw WebGL texture's estimated bytes when its canvas is resized. */
export function updateRawGlTexture(
    texture: unknown,
    width: number,
    height: number,
    tracker: GpuMemoryTracker = gpuMemoryTracker,
): void {
    if (!texture || typeof texture !== "object") return;
    tracker.update(texture, Math.max(0, width | 0) * Math.max(0, height | 0) * 4);
}

/** Removes a raw WebGL texture from the GPU estimate when it is deleted. */
export function untrackRawGlTexture(
    texture: unknown,
    tracker: GpuMemoryTracker = gpuMemoryTracker,
): void {
    if (!texture || typeof texture !== "object") return;
    tracker.untrack(texture);
}

/** Wraps a WebGPU device's createTexture/createBuffer factories, returning the same objects. */
export function instrumentGpuDevice(
    device: GPUDevice,
    tracker: GpuMemoryTracker = gpuMemoryTracker,
): GPUDevice {
    const raw = device as unknown as Record<string, unknown>;
    if (raw.__osrsGpuInstrumented) return device;
    try {
        raw.__osrsGpuInstrumented = true;
    } catch {
        return device;
    }
    const bound = new Map<PropertyKey, unknown>();
    const createTexture = (desc: GPUTextureDescriptor): GPUTexture => {
        const texture = device.createTexture(desc);
        const usage = Number(desc.usage ?? 0);
        const label = String(desc.label ?? "").toLowerCase();
        // RENDER_ATTACHMENT textures are framebuffer/render-target storage unless they are atlases.
        const isAttachment = (usage & 0x10) !== 0 && !label.includes("atlas") && !label.includes("material");
        tracker.track(
            texture,
            isAttachment ? "fb" : "tex",
            estimateGpuTextureBytes(desc),
            ["destroy"],
        );
        return texture;
    };
    const createBuffer = (desc: GPUBufferDescriptor): GPUBuffer => {
        const buffer = device.createBuffer(desc);
        tracker.track(buffer, "buf", Math.max(0, Number(desc.size) || 0), ["destroy"]);
        return buffer;
    };
    return new Proxy(device, {
        get(target, prop) {
            if (prop === "createTexture") return createTexture;
            if (prop === "createBuffer") return createBuffer;
            if (bound.has(prop)) return bound.get(prop);
            const value = Reflect.get(target, prop, target);
            const result = typeof value === "function" ? value.bind(target) : value;
            bound.set(prop, result);
            return result;
        },
    });
}

export function gpuMemorySnapshot(): GpuMemorySnapshot {
    return gpuMemoryTracker.snapshot();
}

export function markGpuContextLost(): void {
    gpuMemoryTracker.markContextLost();
}

export function markGpuContextRestored(): void {
    gpuMemoryTracker.markContextRestored();
}
