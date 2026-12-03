import PicoGL, { type DrawCall, type Texture, type VertexArray, type VertexBuffer } from "picogl";
import { bindActorVertexBuffer } from "../ActorVertexArray";
import { ACTOR_VERTEX_STRIDE } from "../buffer/ActorNormals";
import type { WebGLOsrsRendererHost } from "../render/hostInterface";
import type { DynamicNpcAnimLoader, DynamicNpcFrameGeometry, NpcFrameRequest } from "./DynamicNpcAnimLoader";
import { NpcVertexPoses, type NpcVertexPose } from "./NpcVertexPoses";

interface RestPass {
    vao: VertexArray;
    vertices: VertexBuffer;
    indices: VertexBuffer;
    labels: VertexBuffer;
    vertexIds?: VertexBuffer;
    draw: DrawCall;
    count: number;
    bytes: number;
}

const ROWS = 128;
const MAX_REST_BYTES = 16 * 1024 * 1024;

/** Resident NPC rest meshes, with shared immutable matrix/coordinate rows across both passes. */
export class WebGLNpcPoses {
    readonly stats = { resolves: 0, matrixPoses: 0, integerPoses: 0, fallbacks: 0, poseUploads: 0, meshUploads: 0 };
    private readonly data: NpcVertexPoses;
    private readonly descriptors = new WeakMap<DynamicNpcFrameGeometry, NpcVertexPose>();
    private readonly rest = new Map<string, RestPass>();
    private readonly poseDraws = new WeakSet<DrawCall>();
    private restBytes = 0;
    private context?: string;
    private readonly rows = new Map<string, { row: number; matrices: Float32Array; positions?: Float32Array }>();
    private poseTexture?: Texture;
    private vertexTexture?: Texture;
    private readonly vertexWidth: number;

    constructor(private readonly host: WebGLOsrsRendererHost, private readonly loader: DynamicNpcAnimLoader) {
        this.vertexWidth = Math.min(4096, host.gl.getParameter(host.gl.MAX_TEXTURE_SIZE));
        this.data = new NpcVertexPoses(host.osrsClient, loader, host.textureIdIndexMap, this.vertexWidth);
    }

    resolve(request: NpcFrameRequest): DynamicNpcFrameGeometry | undefined {
        this.stats.resolves++;
        if (this.context !== this.loader.getContextKey()) {
            this.clear(); this.context = this.loader.getContextKey();
        }
        const pose = this.data.resolve(request);
        if (!pose) { this.stats.fallbacks++; return undefined; }
        if (pose.positions) this.stats.integerPoses++; else this.stats.matrixPoses++;
        this.descriptors.set(pose.geometry, pose);
        return pose.geometry;
    }

    /** Every NPC program also draws baked models/effects, whose disabled label attributes are zero. */
    bindTextures(draw: DrawCall): void {
        if ((draw as any).currentProgram?.samplers?.u_npcVertexPoses === undefined) return;
        this.ensureTextures();
        draw.texture("u_poseTexture", this.poseTexture!).texture("u_npcVertexPoses", this.vertexTexture!);
        if (!this.poseDraws.has(draw)) draw.uniform("u_npcVertexPose", false).uniform("u_poseRow", 0);
    }

    upload(geometry: DynamicNpcFrameGeometry, alpha: boolean): number | undefined {
        const pose = this.descriptors.get(geometry);
        if (!pose) return undefined;
        const indices = alpha ? pose.rest.alphaIndices : pose.rest.opaqueIndices;
        if (!indices.length) return 0;
        this.ensureTextures();
        const pass = this.restPass(pose, alpha);
        if (!pass) return 0;
        let row = this.rows.get(geometry.key);
        if (row) this.rows.delete(geometry.key);
        else {
            let index = this.rows.size;
            if (index === ROWS) {
                const oldest = this.rows.keys().next().value!;
                index = this.rows.get(oldest)!.row; this.rows.delete(oldest);
            }
            row = { row: index, matrices: pose.matrices, positions: pose.positions };
            this.uploadRow(this.poseTexture!, index, pose.matrices);
            if (pose.positions) this.uploadRow(this.vertexTexture!, index, pose.positions);
            this.stats.poseUploads++;
        }
        this.rows.set(geometry.key, row);
        pass.draw.uniform("u_poseRow", row.row).uniform("u_npcVertexPose", !!pose.positions);
        this.host.dynamicNpcDrawCall = pass.draw;
        return pass.count;
    }

    clear(): void {
        this.data.clear(); this.rows.clear();
        for (const pass of this.rest.values()) this.deletePass(pass);
        this.rest.clear(); this.restBytes = 0;
    }

    dispose(): void {
        this.clear(); this.poseTexture?.delete(); this.vertexTexture?.delete();
        this.poseTexture = this.vertexTexture = undefined;
    }

    private ensureTextures(): void {
        if (this.poseTexture) return;
        const options = { internalFormat: PicoGL.RGBA32F, minFilter: PicoGL.NEAREST, magFilter: PicoGL.NEAREST,
            wrapS: PicoGL.CLAMP_TO_EDGE, wrapT: PicoGL.CLAMP_TO_EDGE };
        this.poseTexture = this.host.app.createTexture2D(255 * 3, ROWS, options);
        this.vertexTexture = this.host.app.createTexture2D(this.vertexWidth, ROWS, options);
    }

    private uploadRow(texture: Texture, row: number, values: Float32Array): void {
        const gl = this.host.gl;
        texture.bind(Math.max(0, texture.currentUnit | 0));
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, values.length / 4, 1, gl.RGBA, gl.FLOAT, values);
    }

    private restPass(pose: NpcVertexPose, alpha: boolean): RestPass | undefined {
        const key = `${pose.rest.key}:${alpha ? "alpha" : "opaque"}`;
        const hit = this.rest.get(key);
        if (hit) { this.rest.delete(key); this.rest.set(key, hit); return hit; }
        const host = this.host, app = host.app;
        if (!host.npcProgram || !host.sceneUniformBuffer || !host.textureArray || !host.textureMaterials) return undefined;
        const vertices = alpha ? pose.rest.alphaVertices : pose.rest.opaqueVertices;
        const indices = alpha ? pose.rest.alphaIndices : pose.rest.opaqueIndices;
        const labels = alpha ? pose.rest.alphaLabels! : pose.rest.opaqueLabels!;
        const vertexIds = alpha ? pose.alphaVertexIds : pose.opaqueVertexIds;
        const vb = app.createInterleavedBuffer(ACTOR_VERTEX_STRIDE, vertices, PicoGL.STATIC_DRAW);
        const ib = app.createIndexBuffer(PicoGL.UNSIGNED_INT, indices, PicoGL.STATIC_DRAW);
        const lb = app.createVertexBuffer(PicoGL.UNSIGNED_INT, 1, labels, PicoGL.STATIC_DRAW);
        const vao = bindActorVertexBuffer(app.createVertexArray(), vb).indexBuffer(ib)
            .vertexAttributeBuffer(2, lb, { type: PicoGL.UNSIGNED_INT, size: 1, integer: false as any });
        const ids = vertexIds ? app.createVertexBuffer(PicoGL.UNSIGNED_INT, 1, vertexIds, PicoGL.STATIC_DRAW) : undefined;
        if (ids) vao.vertexAttributeBuffer(6, ids, { type: PicoGL.UNSIGNED_INT, size: 1, integer: false as any });
        const draw = app.createDrawCall(host.npcProgram, vao)
            .uniformBlock("SceneUniforms", host.sceneUniformBuffer)
            .uniform("u_worldEntityOpacity", 1.0)
            .texture("u_textures", host.textureArray).texture("u_textureMaterials", host.textureMaterials)
            .drawRanges(host.dynamicNpcSingleDrawRange);
        this.poseDraws.add(draw);
        host.configureDrawCall(draw);
        if (host.waterTextures) draw.texture("u_waterTextures", host.waterTextures);
        this.bindTextures(draw);
        const pass = { vao, vertices: vb, indices: ib, labels: lb, vertexIds: ids, draw, count: indices.length,
            bytes: vertices.byteLength + indices.byteLength + labels.byteLength + (vertexIds?.byteLength ?? 0) };
        this.rest.set(key, pass); this.restBytes += pass.bytes; this.stats.meshUploads++;
        while (this.restBytes > MAX_REST_BYTES && this.rest.size > 1) {
            const oldest = this.rest.keys().next().value!;
            this.deletePass(this.rest.get(oldest)!); this.rest.delete(oldest);
        }
        return pass;
    }

    private deletePass(pass: RestPass): void {
        this.restBytes -= pass.bytes;
        pass.vao.delete(); pass.vertices.delete(); pass.indices.delete(); pass.labels.delete(); pass.vertexIds?.delete();
    }
}
