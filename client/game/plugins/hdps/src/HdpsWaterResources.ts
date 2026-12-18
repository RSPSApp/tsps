import type { App, Texture } from "picogl";
import type { HdpsWaterData } from "./HdpsWaterData";
import { GPU_SHADER_STAGE, GPU_TEXTURE_USAGE } from "../../../../render/webgpu/bindings";

/** Complete placeholders keep inactive water sampler types valid, including before a pack loads. */
export class HdpsGlWaterResources {
    readonly waves: Texture;
    readonly waterfall: Texture;
    readonly noise: Texture;
    private disposed = false;
    private source?: HdpsWaterData;

    constructor(app: App, gl: WebGL2RenderingContext, water?: HdpsWaterData) {
        this.source = water;
        const volumeSize = water ? 128 : 1;
        const options = { internalFormat: gl.RG8, type: gl.UNSIGNED_BYTE, minFilter: gl.LINEAR, magFilter: gl.LINEAR,
            wrapS: gl.REPEAT, wrapT: gl.REPEAT, wrapR: gl.REPEAT };
        this.waves = app.createTexture3D(water ? water.waves : new Uint8Array(2),
            volumeSize, volumeSize, volumeSize, options);
        try {
            this.waterfall = app.createTexture3D(water ? water.waterfall : new Uint8Array(2),
                volumeSize, volumeSize, volumeSize, options);
            try {
                const data = water ? water.fluidNoise : new Float32Array(2);
                this.noise = app.createTexture2D(data, water ? 256 : 1, water ? 256 : 1,
                    { internalFormat: gl.RG32F, type: gl.FLOAT, minFilter: gl.NEAREST, magFilter: gl.NEAREST });
            } catch (error) { this.waterfall.delete(); throw error; }
        } catch (error) { this.waves.delete(); throw error; }
    }

    /** Keep Texture identities stable because existing PicoGL draw calls retain them. */
    update(water?: HdpsWaterData): void {
        if (this.disposed || this.source === water) return;
        const waves = water ? water.waves : new Uint8Array(2);
        const waterfall = water ? water.waterfall : new Uint8Array(2);
        const noise = water ? water.fluidNoise : new Float32Array(2);
        const size = water ? 128 : 1, noiseSize = water ? 256 : 1;
        this.waves.resize(size, size, size).data(waves);
        this.waterfall.resize(size, size, size).data(waterfall);
        this.noise.resize(noiseSize, noiseSize).data(noise);
        this.source = water;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.waves.delete(); this.waterfall.delete(); this.noise.delete();
    }
}

export const HDPS_WATER_LAYOUT: GPUBindGroupLayoutEntry[] = [
    { binding: 8, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { viewDimension: "3d", sampleType: "float" } },
    { binding: 9, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { viewDimension: "3d", sampleType: "float" } },
    { binding: 10, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "unfilterable-float" } },
    { binding: 11, visibility: GPU_SHADER_STAGE.FRAGMENT, sampler: { type: "filtering" } },
];

export class HdpsGpuWaterResources {
    readonly entries: GPUBindGroupEntry[];
    private readonly textures: GPUTexture[] = [];
    private disposed = false;
    private source?: HdpsWaterData;

    constructor(private readonly device: GPUDevice, water?: HdpsWaterData) {
        // Allocate native dimensions once. Later pack loads can update the existing bind group.
        const volume = (label: string): GPUTexture => {
            const texture = device.createTexture({ label, dimension: "3d", size: [128, 128, 128],
                format: "rg8unorm", usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST });
            this.textures.push(texture);
            return texture;
        };
        try {
            const waves = volume("HDPS native water waves");
            const waterfall = volume("HDPS native waterfall");
            const noise = device.createTexture({ label: "HDPS native fluid noise", size: [256, 256], format: "rg32float",
                usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST });
            this.textures.push(noise);
            const sampler = device.createSampler({ minFilter: "linear", magFilter: "linear",
                addressModeU: "repeat", addressModeV: "repeat", addressModeW: "repeat" });
            this.entries = [{ binding: 8, resource: waves.createView() }, { binding: 9, resource: waterfall.createView() },
                { binding: 10, resource: noise.createView() }, { binding: 11, resource: sampler }];
            this.update(water);
        } catch (error) { this.dispose(); throw error; }
    }

    update(water?: HdpsWaterData): void {
        if (this.disposed || this.source === water) return;
        const waves = water ? water.waves : new Uint8Array(128 ** 3 * 2);
        const waterfall = water ? water.waterfall : new Uint8Array(128 ** 3 * 2);
        const noise = water ? water.fluidNoise : new Uint8Array(256 * 256 * 8);
        for (const [index, data] of [waves, waterfall].entries()) {
            this.device.queue.writeTexture({ texture: this.textures[index] }, data,
                { bytesPerRow: 256, rowsPerImage: 128 }, [128, 128, 128]);
        }
        this.device.queue.writeTexture({ texture: this.textures[2] }, noise, { bytesPerRow: 2048 }, [256, 256]);
        this.source = water;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const texture of this.textures) texture.destroy();
    }
}
