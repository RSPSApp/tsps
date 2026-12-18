import type { App, Program, VertexBuffer, VertexArray, DrawCall, Texture } from "picogl";
import type { VisualEnvironment } from "../../../../common/cache/VisualEnvironment";
import type { VisualSkyMesh } from "../../../../common/cache/VisualSky";
import { withSkyboxState, type SkyboxStateApp } from "../../../../render/SkyboxState";
import { HdpsSkyResources, type HdpsSkyOptions } from "./HdpsSkyResources";
import { buildHdpsSkyGeometry, writeHdpsSkyUniforms, HDPS_SKY_DRAW_FLOATS, HDPS_SKY_VERTEX_GLSL,
    HDPS_SKY_FRAGMENT_GLSL, type HdpsSkyBatch, type HdpsSkyCamera } from "./HdpsSkyDraw";

/** Native sky pass drawn after the scene clear and before all world/actor geometry. */
export class HdpsSkyWebGL {
    private source?: HdpsSkyResources;
    private program?: Program;
    private buffer?: VertexBuffer;
    private array?: VertexArray;
    private call?: DrawCall;
    private mesh?: VisualSkyMesh;
    private batches: HdpsSkyBatch[] = [];
    private readonly textures = new Map<number, Texture>();

    constructor(private readonly app: App, private readonly gl: WebGL2RenderingContext) {}

    draw(source: HdpsSkyResources | undefined, camera: HdpsSkyCamera, environment: VisualEnvironment,
        options: HdpsSkyOptions, seconds: number): boolean {
        if (options.enabled === false || !source) return false;
        if (environment.skybox?.id === -1) return true;
        const selection = source.select(environment, options);
        if (!selection) return false;
        if (!selection.mesh) return true;
        if (this.source !== source) { this.releaseGeometry(); this.releaseTextures(); this.source = source; }
        const { gl, app } = this;
        if (this.mesh !== selection.mesh) {
            const geometry = buildHdpsSkyGeometry(source, selection.mesh);
            this.releaseGeometry();
            this.program ??= app.createProgram(HDPS_SKY_VERTEX_GLSL, HDPS_SKY_FRAGMENT_GLSL);
            this.buffer = app.createVertexBuffer(gl.FLOAT, 3, geometry.vertices);
            try {
                this.array = app.createVertexArray();
                this.array.vertexAttributeBuffer(0, this.buffer, { size: 3, stride: HDPS_SKY_DRAW_FLOATS * 4 })
                    .vertexAttributeBuffer(1, this.buffer, { size: 2, stride: HDPS_SKY_DRAW_FLOATS * 4, offset: 12 })
                    .vertexAttributeBuffer(2, this.buffer, { size: 4, stride: HDPS_SKY_DRAW_FLOATS * 4, offset: 20 });
                this.call = app.createDrawCall(this.program, this.array).primitive(gl.TRIANGLES);
                this.batches = geometry.batches; this.mesh = selection.mesh;
            } catch (error) { this.releaseGeometry(); throw error; }
        }
        const blend = [gl.getParameter(gl.BLEND_SRC_RGB), gl.getParameter(gl.BLEND_DST_RGB),
            gl.getParameter(gl.BLEND_SRC_ALPHA), gl.getParameter(gl.BLEND_DST_ALPHA)];
        try {
            withSkyboxState(app as unknown as SkyboxStateApp, () => {
                app.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
                for (const batch of this.batches) {
                    const row = source.texture(batch.textureId);
                    let texture = this.textures.get(batch.textureId);
                    if (!texture) {
                        const size = row?.size ?? 1;
                        texture = app.createTexture2D(row ? source.texturePixels(row) : new Uint8Array([255, 255, 255, 255]), size, size,
                            { internalFormat: gl.RGBA8, type: gl.UNSIGNED_BYTE, minFilter: gl.LINEAR, magFilter: gl.LINEAR,
                                wrapS: row?.color?.clampU ? gl.CLAMP_TO_EDGE : gl.REPEAT,
                                wrapT: row?.color?.clampV ? gl.CLAMP_TO_EDGE : gl.REPEAT });
                        this.textures.set(batch.textureId, texture);
                    }
                    const uniform = writeHdpsSkyUniforms(camera, selection, environment, seconds, false, row);
                    this.call!.uniform("u_skyMatrix", uniform.subarray(0, 16)).uniform("u_skyFog", uniform.subarray(16, 20))
                        .uniform("u_skyLight", uniform.subarray(20, 24)).uniform("u_skyUv", uniform.subarray(24, 28))
                        .uniform("u_skyControls", uniform.subarray(28, 32)).texture("u_skyTexture", texture)
                        .drawRanges([batch.first, batch.count]).draw();
                }
            });
        } finally { app.blendFuncSeparate(blend[0], blend[1], blend[2], blend[3]); }
        return true;
    }

    private releaseGeometry(): void {
        this.array?.delete(); this.buffer?.delete();
        this.array = undefined; this.buffer = undefined; this.call = undefined; this.mesh = undefined; this.batches = [];
    }
    private releaseTextures(): void { for (const texture of this.textures.values()) texture.delete(); this.textures.clear(); }
    dispose(): void { this.releaseGeometry(); this.releaseTextures(); this.program?.delete(); this.program = undefined; this.source = undefined; }
}
