import type { App, Texture } from "picogl";
import type { WebGLOsrsRenderer } from "../../../../render/WebGLOsrsRenderer";
import type { WebGPURenderer } from "../../../../render/webgpu/WebGPURenderer";
import { GPU_SHADER_STAGE, GPU_TEXTURE_USAGE } from "../../../../render/webgpu/bindings";
import { HdpsPointLightGrid, type HdpsNativeMapSource, POINT_LIGHT_DATA_ROWS, POINT_LIGHT_DATA_WIDTH,
    POINT_LIGHT_TILE_ROWS, POINT_LIGHT_TILE_SIZE } from "./HdpsPointLights";

export const POINT_LIGHT_TILE_BINDING = 12;
export const POINT_LIGHT_DATA_BINDING = 13;
export const HDPS_POINT_LIGHT_LAYOUT: GPUBindGroupLayoutEntry[] = [
    { binding: POINT_LIGHT_TILE_BINDING, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "uint" } },
    { binding: POINT_LIGHT_DATA_BINDING, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "unfilterable-float" } },
];

export class HdpsGlPointLights {
    readonly tiles: Texture;
    readonly data: Texture;
    readonly grid = new HdpsPointLightGrid();
    private uploadedRevision = 0;
    private uploadedDataRevision = 0;

    constructor(app: App, private readonly gl: WebGL2RenderingContext) {
        this.tiles = app.createTexture2D(POINT_LIGHT_TILE_SIZE, POINT_LIGHT_TILE_ROWS,
            { internalFormat: gl.RGBA16UI, type: gl.UNSIGNED_SHORT, minFilter: gl.NEAREST, magFilter: gl.NEAREST });
        try {
            this.data = app.createTexture2D(POINT_LIGHT_DATA_WIDTH, POINT_LIGHT_DATA_ROWS,
                { internalFormat: gl.RGBA32F, type: gl.FLOAT, minFilter: gl.NEAREST, magFilter: gl.NEAREST });
        } catch (error) {
            this.tiles.delete();
            throw error;
        }
    }

    update(source: HdpsNativeMapSource | undefined, renderer: WebGLOsrsRenderer): boolean {
        if (!this.grid.update(source, renderer, performance.now())) return false;
        if (this.uploadedRevision !== this.grid.revision) {
            this.tiles.data(this.grid.tiles);
            this.uploadedRevision = this.grid.revision;
        }
        if (this.uploadedDataRevision !== this.grid.dataRevision) {
            const { gl } = this;
            // PicoGL's whole-texture uploader always transfers all 8,192 light slots.
            (this.data as Texture & { bind(unit: number): void }).bind(0);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, POINT_LIGHT_DATA_WIDTH, this.grid.dataRows,
                gl.RGBA, gl.FLOAT, this.grid.data);
            this.uploadedDataRevision = this.grid.dataRevision;
        }
        return true;
    }

    dispose(): void { this.tiles.delete(); this.data.delete(); }
}

export class HdpsGpuPointLights {
    readonly entries: GPUBindGroupEntry[];
    readonly grid = new HdpsPointLightGrid();
    private readonly tiles: GPUTexture;
    private readonly data: GPUTexture;
    private uploadedRevision = 0;
    private uploadedDataRevision = 0;

    constructor(private readonly device: GPUDevice) {
        const usage = GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST;
        this.tiles = device.createTexture({ label: "HDPS point-light tile slots",
            size: [POINT_LIGHT_TILE_SIZE, POINT_LIGHT_TILE_ROWS], format: "rgba16uint", usage });
        try {
            this.data = device.createTexture({ label: "HDPS point-light position and color",
                size: [POINT_LIGHT_DATA_WIDTH, POINT_LIGHT_DATA_ROWS], format: "rgba32float", usage });
        } catch (error) {
            this.tiles.destroy();
            throw error;
        }
        this.entries = [
            { binding: POINT_LIGHT_TILE_BINDING, resource: this.tiles.createView() },
            { binding: POINT_LIGHT_DATA_BINDING, resource: this.data.createView() },
        ];
    }

    update(source: HdpsNativeMapSource | undefined, renderer: WebGPURenderer): boolean {
        if (!this.grid.update(source, renderer, performance.now())) return false;
        if (this.uploadedRevision !== this.grid.revision) {
            this.device.queue.writeTexture({ texture: this.tiles }, this.grid.tiles,
                { bytesPerRow: POINT_LIGHT_TILE_SIZE * 8 }, [POINT_LIGHT_TILE_SIZE, POINT_LIGHT_TILE_ROWS]);
            this.uploadedRevision = this.grid.revision;
        }
        if (this.uploadedDataRevision !== this.grid.dataRevision) {
            this.device.queue.writeTexture({ texture: this.data }, this.grid.data,
                { bytesPerRow: POINT_LIGHT_DATA_WIDTH * 16 }, [POINT_LIGHT_DATA_WIDTH, this.grid.dataRows]);
            this.uploadedDataRevision = this.grid.dataRevision;
        }
        return true;
    }

    dispose(): void { this.tiles.destroy(); this.data.destroy(); }
}
