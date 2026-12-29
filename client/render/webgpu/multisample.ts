/**
 * World-pass pipelines: compiled off the frame, and multisampled on demand.
 *
 * Compiling. `device.createRenderPipeline` returns at once but compiles the shaders on the
 * browser's GPU thread, and nothing is presented until that is done: on a cold shader cache the
 * world and actor pipelines held the page for about eight seconds. `createScenePipeline`
 * therefore returns a handle and starts `createRenderPipelineAsync`, which compiles on worker
 * threads. `withSampleCount` turns the handle into the pipeline at draw time. A handle drawn
 * before its compile has finished is created synchronously, as before, so a draw never waits
 * on a promise; `scenePipelinesCompiled` lets the renderer hold the world back until the
 * handles made so far are ready, so that this does not happen at startup.
 *
 * Multisampling. A pipeline's sample count must match the pass it draws in, and MSAA is a
 * runtime setting (the GPU plugin), so every pipeline that draws in the world pass is created
 * through `createScenePipeline` and swapped for its twin with `withSampleCount` at draw time.
 * Twins are built on first use and kept; their shaders are compiled by then. A handle made with
 * `warmTwin` (117 HD's, which is drawn multisampled by default) also gets its twin compiled in the
 * background, so switching the setting on in play does not build them all in one frame.
 */

/** WebGPU core only has 1 and 4 samples. */
export const WEBGPU_MSAA_SAMPLES = 4;

declare const scenePipelineBrand: unique symbol;
/** A world-pass pipeline that is not compiled yet; `withSampleCount` gives the pipeline. */
export type ScenePipeline = { readonly label: string; readonly [scenePipelineBrand]: true };

interface Entry {
    device: GPUDevice;
    descriptor: GPURenderPipelineDescriptor;
    /** The single-sampled pipeline, once compiled or first drawn. Never replaced. */
    single?: GPURenderPipeline;
    twin?: GPURenderPipeline;
}

const entries = new WeakMap<object, Entry>();
const compiling = new Set<Promise<void>>();
const warned = new WeakSet<GPUDevice>();
/**
 * The compile in flight for each shader (module and entry points). Pipelines that differ only
 * in state (blend, depth test, write mask) share the compiled shader, so they queue behind
 * the first one and then take it from the browser's cache instead of each compiling it again.
 */
const shaderCompiles = new WeakMap<GPUShaderModule, Map<string, Promise<void>>>();

function afterSameShader(descriptor: GPURenderPipelineDescriptor, compile: () => Promise<void>): Promise<void> {
    const module = descriptor.vertex.module;
    if (!module || typeof module !== "object") return Promise.resolve().then(compile);
    const key = `${descriptor.vertex.entryPoint}|${descriptor.fragment?.module === module ? "" : "other:"}${descriptor.fragment?.entryPoint}`;
    let byEntry = shaderCompiles.get(module);
    if (!byEntry) shaderCompiles.set(module, (byEntry = new Map()));
    // Always a turn later, so a handle that is made and drawn in one go (the skybox) can skip it.
    const queued = (byEntry.get(key) ?? Promise.resolve()).then(compile);
    byEntry.set(key, queued);
    return queued;
}

function twinDescriptor(descriptor: GPURenderPipelineDescriptor): GPURenderPipelineDescriptor {
    return {
        ...descriptor,
        label: `${descriptor.label ?? "scene pipeline"} msaa`,
        multisample: { count: WEBGPU_MSAA_SAMPLES },
    };
}

/** Not waited for by `scenePipelinesCompiled`: the world does not need the twin to be drawn. */
function compileTwin(entry: Entry): void {
    void entry.device.createRenderPipelineAsync(twinDescriptor(entry.descriptor)).then(
        (pipeline) => {
            entry.twin ??= pipeline;
        },
        // `withSampleCount` still builds it on draw.
        () => undefined,
    );
}

/** A single-sampled world-pass pipeline that can later be drawn multisampled. */
export function createScenePipeline(
    device: GPUDevice,
    descriptor: GPURenderPipelineDescriptor,
    warmTwin = false,
): ScenePipeline {
    const handle = { label: descriptor.label ?? "scene pipeline" } as ScenePipeline;
    const entry: Entry = { device, descriptor };
    entries.set(handle, entry);
    if (typeof device.createRenderPipelineAsync === "function") {
        const compile: Promise<void> = afterSameShader(descriptor, () => {
            // Drawn while it waited its turn: the pipeline built for that draw is in use.
            if (entry.single || entry.twin) return Promise.resolve();
            return device.createRenderPipelineAsync({ ...descriptor, multisample: { count: 1 } }).then(
                (pipeline) => {
                    // A draw may have built it synchronously meanwhile; that one is in use.
                    entry.single ??= pipeline;
                    if (warmTwin && !entry.twin) compileTwin(entry);
                },
                (error) => {
                    // The synchronous path still builds it on draw. One line per device: a lost
                    // device fails every pending compile.
                    if (warned.has(device)) return;
                    warned.add(device);
                    console.warn(`[webgpu] background compile of "${handle.label}" failed`, error);
                },
            );
        }).finally(() => compiling.delete(compile));
        compiling.add(compile);
    }
    return handle;
}

/** Resolves once every scene pipeline created so far has compiled (or failed to). */
export function scenePipelinesCompiled(): Promise<void> {
    return Promise.all(compiling).then(() => undefined);
}

/**
 * The pipeline of a `createScenePipeline` handle, or its multisampled twin when the pass has
 * more than one sample. Any other pipeline is returned as it is.
 */
export function withSampleCount(pipeline: ScenePipeline | GPURenderPipeline, sampleCount: number): GPURenderPipeline {
    const entry = entries.get(pipeline);
    if (!entry) return pipeline as GPURenderPipeline;
    if (sampleCount <= 1) {
        return (entry.single ??= entry.device.createRenderPipeline({
            ...entry.descriptor,
            multisample: { count: 1 },
        }));
    }
    return (entry.twin ??= entry.device.createRenderPipeline(twinDescriptor(entry.descriptor)));
}
