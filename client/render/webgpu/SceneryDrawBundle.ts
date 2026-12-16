/** Re-record only after a draw list repeats; continuously changing lists stay direct. */
export class SceneryDrawBundle {
    /**
     * Four numbers per draw (uniform offset, index count, instances, first index); only the first
     * count are this frame's. The array keeps its storage between frames: truncating it and pushing
     * the draws again reallocated it, for every visible block, on every frame.
     */
    readonly commands: number[] = [];
    count = 0;
    private previous: number[] = [];
    private previousCount = 0;
    private pipeline?: GPURenderPipeline;
    private readonly bindings: GPUBindGroup[] = [];
    private bundle?: GPURenderBundle;

    /** Starts this frame's draws. */
    reset(): void {
        this.count = 0;
    }

    /** Adds one draw. */
    add(uniformOffset: number, elements: number, instances: number, firstIndex: number): void {
        const commands = this.commands;
        const at = this.count;
        commands[at] = uniformOffset;
        commands[at + 1] = elements;
        commands[at + 2] = instances;
        commands[at + 3] = firstIndex;
        this.count = at + 4;
    }

    /**
     * Draws this frame's commands. bindings and descriptor are read now and not kept, so a caller
     * may reuse them; encode is called with the commands while count still holds.
     */
    draw(
        device: GPUDevice,
        pass: GPURenderPassEncoder,
        pipeline: GPURenderPipeline,
        bindings: readonly GPUBindGroup[],
        descriptor: GPURenderBundleEncoderDescriptor,
        encode: (encoder: GPURenderPassEncoder | GPURenderBundleEncoder, bundle: SceneryDrawBundle) => void,
    ): void {
        const commands = this.commands;
        const count = this.count;
        let same = pipeline === this.pipeline && bindings.length === this.bindings.length &&
            count === this.previousCount;
        for (let i = 0; same && i < bindings.length; i++) same = bindings[i] === this.bindings[i];
        for (let i = 0; same && i < count; i++) same = commands[i] === this.previous[i];
        if (!same) {
            this.bundle = undefined;
            this.pipeline = pipeline;
            this.bindings.length = bindings.length;
            for (let i = 0; i < bindings.length; i++) this.bindings[i] = bindings[i];
            const previous = this.previous;
            for (let i = 0; i < count; i++) previous[i] = commands[i];
            this.previousCount = count;
        }
        if (same && count > 4 && device.createRenderBundleEncoder) {
            if (!this.bundle) {
                const encoder = device.createRenderBundleEncoder(descriptor);
                encode(encoder, this);
                this.bundle = encoder.finish();
            }
            pass.executeBundles([this.bundle]);
        } else encode(pass, this);
    }
}
