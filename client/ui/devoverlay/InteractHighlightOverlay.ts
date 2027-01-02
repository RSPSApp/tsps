import {
    DrawCall,
    Framebuffer,
    App as PicoApp,
    PicoGL,
    Texture,
    UniformBuffer,
    VertexArray,
    VertexBuffer,
} from "picogl";

import { Overlay, OverlayInitArgs, OverlayUpdateArgs, RenderPhase } from "./Overlay";

export interface InteractHighlightDrawTarget {
    trianglePoints?: ReadonlyArray<readonly [number, number, number]>;
    /** Texture U, V and id of each point (-1 without one): with these, what shows through the model is filled too. */
    cutouts?: Float32Array;
    /** 0xRRGGBB */
    color: number;
    alpha?: number;
    /** World entity bobbing transform (view-space). Identity when not on a world entity. */
    worldEntityTransform?: Float32Array;
    /** Outline radius in mask texels; the Interact Highlight default when unset. */
    outlineRadius?: number;
    /**
     * RuneLite's outline instead of the soft glow: `outlineRadius` texels wide, 0 for a hard edge to
     * 4 for one that all fades.
     */
    feather?: number;
    /** The part of the canvas the outline can reach, in pixels from the top left; all of it when unset. */
    bounds?: OutlineBounds;
}

export type OutlineBounds = { x: number; y: number; width: number; height: number };

export interface InteractHighlightOverlayContext {
    getTargets: () => ReadonlyArray<InteractHighlightDrawTarget>;
    /** The scene's textures, for `cutouts`; nothing is filled without them. */
    getTextures?: () => { array?: Texture; materials?: Texture; layers: ReadonlyMap<number, number> };
}

const TRI_POINTS_PER_UPLOAD = 131070; // Complete triangles per batch.
const DEFAULT_ALPHA = 0.95;
const DEFAULT_OUTLINE_RADIUS = 1.9;
/** The shader's `u_feather` for the soft glow. */
const GLOW = -1;

const MASK_VERT_SRC = `#version 300 es
layout(std140, column_major) uniform;
precision highp float;

uniform SceneUniforms {
    mat4 u_viewProjMatrix;
    mat4 u_viewMatrix;
    mat4 u_projectionMatrix;
    vec4 u_skyColor;
    vec4 u_sceneHslOverride;
    vec2 u_cameraPos;
    vec2 u_playerPos;
    float u_renderDistance;
    float u_fogDepth;
    float u_currentTime;
    float u_brightness;
    float u_colorBanding;
    float u_isNewTextureAnim;
};

uniform mat4 u_worldEntityTransform;

layout(location=0) in vec3 a_position;
layout(location=1) in vec3 a_cutout;
out vec2 v_texCoord;
flat out int v_layer;

void main() {
    v_texCoord = a_cutout.xy;
    v_layer = int(a_cutout.z);
    vec4 pos = u_worldEntityTransform * (u_viewMatrix * vec4(a_position, 1.0));
    gl_Position = u_projectionMatrix * pos;
}
`;

/** What a mask draw marks: the whole model as covered, its shape only, or only what its textures cover. */
const MASK_PART = { all: 0, shape: 1, covered: 2 };

const MASK_FRAG_SRC = `#version 300 es
#define PART_SHAPE 1
#define PART_COVERED 2
precision highp float;
precision highp int;
uniform highp sampler2DArray u_textures;
uniform highp isampler2D u_textureMaterials;
uniform int u_part;
in vec2 v_texCoord;
flat in int v_layer;
out vec4 fragColor;
// Alpha: inside the model's shape. Red: the model covers the pixel, as main.frag.glsl draws it.
void main() {
    if (u_part == PART_SHAPE) {
        fragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
    }
    if (u_part == PART_COVERED) {
        if (!gl_FrontFacing) discard;
        if (v_layer > 0) {
            float halfTexel = 0.5 / float(textureSize(u_textures, 0).x);
            vec2 uv = vec2(clamp(v_texCoord.x, halfTexel, 1.0 - halfTexel), v_texCoord.y);
            float cutOff = float(texelFetch(u_textureMaterials, ivec2(v_layer, 0), 0).b & 0xFF) / 255.0;
            if (texture(u_textures, vec3(uv, float(v_layer)), -2.0).a < cutOff) discard;
        }
    }
    fragColor = vec4(1.0);
}
`;

const COMPOSE_VERT_SRC = `#version 300 es
layout(location=0) in vec2 a_position;
out vec2 v_uv;
void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    v_uv = a_position * 0.5 + 0.5;
}
`;

const COMPOSE_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_mask;
uniform vec2 u_texelSize;
uniform vec4 u_color;
uniform float u_outlineRadius;
uniform float u_feather; // Below 0: the soft glow.
out vec4 fragColor;

// RuneLite's outline: solid, then fading over the outer part that u_feather quarters make up.
float outlineEdge() {
    float width = u_outlineRadius;
    float faded = u_feather * 0.25 * (width - 0.5);
    float steps = min(ceil(width), 12.0);
    // A wide one needs more directions to go round a thin part. Past about 20 pixels some gaps stay.
    float directions = clamp(width * 4.0, 16.0, 32.0);
    float angle = 6.28318531 / directions;
    mat2 turn = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
    for (float i = 1.0; i <= steps; i += 1.0) {
        float distance = width * i / steps;
        vec2 direction = vec2(distance, 0.0);
        for (float k = 0.0; k < directions; k += 1.0) {
            if (texture(u_mask, v_uv + direction * u_texelSize).a > 0.51) {
                float outer = width - distance + 0.5;
                return outer < faded ? outer / faded : 1.0;
            }
            direction = turn * direction;
        }
    }
    return 0.0;
}

float ringAverage(vec2 stepPx) {
    float sum = 0.0;
    sum += texture(u_mask, v_uv + vec2(-stepPx.x, -stepPx.y)).a;
    sum += texture(u_mask, v_uv + vec2(0.0, -stepPx.y)).a;
    sum += texture(u_mask, v_uv + vec2(stepPx.x, -stepPx.y)).a;
    sum += texture(u_mask, v_uv + vec2(-stepPx.x, 0.0)).a;
    sum += texture(u_mask, v_uv + vec2(stepPx.x, 0.0)).a;
    sum += texture(u_mask, v_uv + vec2(-stepPx.x, stepPx.y)).a;
    sum += texture(u_mask, v_uv + vec2(0.0, stepPx.y)).a;
    sum += texture(u_mask, v_uv + vec2(stepPx.x, stepPx.y)).a;
    return sum * 0.125;
}

void main() {
    vec4 mask = texture(u_mask, v_uv);
    float center = mask.a;
    if (u_feather >= 0.0) {
        float line = mask.r > 0.5 ? 0.0 : center > 0.5 ? 1.0 : outlineEdge();
        if (line <= 0.0) discard;
        fragColor = vec4(u_color.rgb, u_color.a * line);
        return;
    }
    vec2 stepA = u_texelSize * u_outlineRadius;
    vec2 stepB = u_texelSize * (u_outlineRadius * 2.0);
    vec2 stepC = u_texelSize * (u_outlineRadius * 3.0);

    // Weighted multi-ring blur around the model mask.
    float ringA = ringAverage(stepA);
    float ringB = ringAverage(stepB);
    float ringC = ringAverage(stepC);
    float blur = ringA * 0.42 + ringB * 0.36 + ringC * 0.22;

    // Outside-only halo: interior mask area should not be tinted.
    float outside = max(1.0 - center, 0.0);
    float edge = blur * outside;
    edge = smoothstep(0.005, 0.34, edge);
    if (edge <= 0.001) {
        discard;
    }
    fragColor = vec4(u_color.rgb, u_color.a * edge);
}
`;

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    if (value <= 0) return 0;
    if (value >= 1) return 1;
    return value;
}

export class InteractHighlightOverlay implements Overlay {
    private static readonly IDENTITY_MAT4 = new Float32Array([
        1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
    ]);

    constructor(private readonly ctx: InteractHighlightOverlayContext) {}

    private app!: PicoApp;
    private sceneUniforms!: UniformBuffer;

    private maskTexture?: Texture;
    private maskFramebuffer?: Framebuffer;
    private maskWidth = 0;
    private maskHeight = 0;

    private triPositions?: VertexBuffer;
    private triCutouts?: VertexBuffer;
    private triArray?: VertexArray;
    private triDrawCall?: DrawCall;

    private quadPositions?: VertexBuffer;
    private quadArray?: VertexArray;
    private quadDrawCall?: DrawCall;

    private readonly triVerts = new Float32Array(TRI_POINTS_PER_UPLOAD * 3);
    private readonly triCutoutValues = new Float32Array(TRI_POINTS_PER_UPLOAD * 3);
    private readonly color = new Float32Array(4);
    private readonly texelSize = new Float32Array(2);

    init(args: OverlayInitArgs): void {
        this.app = args.app;
        this.sceneUniforms = args.sceneUniforms;

        const maskProgram = this.app.createProgram(MASK_VERT_SRC, MASK_FRAG_SRC);
        const composeProgram = this.app.createProgram(COMPOSE_VERT_SRC, COMPOSE_FRAG_SRC);

        this.triPositions = this.app.createVertexBuffer(PicoGL.FLOAT, 3, this.triVerts);
        this.triCutouts = this.app.createVertexBuffer(PicoGL.FLOAT, 3, this.triCutoutValues);
        this.triArray = this.app.createVertexArray()
            .vertexAttributeBuffer(0, this.triPositions)
            .vertexAttributeBuffer(1, this.triCutouts);
        this.triArray.numElements = 0;
        this.triDrawCall = this.app
            .createDrawCall(maskProgram, this.triArray)
            .uniformBlock("SceneUniforms", this.sceneUniforms)
            .primitive(PicoGL.TRIANGLES);

        const quadVerts = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
        this.quadPositions = this.app.createVertexBuffer(PicoGL.FLOAT, 2, quadVerts);
        this.quadArray = this.app.createVertexArray().vertexAttributeBuffer(0, this.quadPositions);
        this.quadArray.numElements = 6;
        this.quadDrawCall = this.app
            .createDrawCall(composeProgram, this.quadArray)
            .uniform("u_texelSize", this.texelSize)
            .uniform("u_color", this.color)
            .uniform("u_outlineRadius", DEFAULT_OUTLINE_RADIUS)
            .uniform("u_feather", GLOW);
    }

    update(_args: OverlayUpdateArgs): void {}

    /** `clip` is the scissor box it is drawn in, measured from the bottom left. */
    draw(phase: RenderPhase, clip?: readonly number[]): void {
        if (phase !== RenderPhase.PostPresent) return;
        if (
            !this.triPositions ||
            !this.triArray ||
            !this.triDrawCall ||
            !this.quadDrawCall ||
            !this.quadArray
        ) {
            return;
        }

        const targets = this.ctx.getTargets?.() ?? [];
        if (targets.length === 0) {
            this.triPositions.numItems = 0;
            this.triArray.numElements = 0;
            return;
        }

        this.ensureMaskTarget();
        if (
            !this.maskTexture ||
            !this.maskFramebuffer ||
            this.maskWidth <= 0 ||
            this.maskHeight <= 0
        ) {
            return;
        }

        this.texelSize[0] = 1.0 / this.maskWidth;
        this.texelSize[1] = 1.0 / this.maskHeight;

        this.app.disable(PicoGL.DEPTH_TEST);
        this.app.disable(PicoGL.CULL_FACE);

        for (const target of targets) {
            const triPoints = target.trianglePoints;
            if (!triPoints || triPoints.length < 3) {
                continue;
            }

            // Apply world entity bobbing transform (identity for non-overlay entities)
            this.triDrawCall.uniform(
                "u_worldEntityTransform",
                target.worldEntityTransform ?? InteractHighlightOverlay.IDENTITY_MAT4,
            );

            this.app.drawFramebuffer(this.maskFramebuffer);
            this.app.viewport(0, 0, this.maskWidth, this.maskHeight);
            this.app.disable(PicoGL.BLEND);
            this.app.clearColor(0.0, 0.0, 0.0, 0.0);
            this.app.clear();
            // Bound for every model: WebGL refuses a draw whose integer sampler finds another kind of texture.
            const textures = this.ctx.getTextures?.();
            const cutouts = textures?.array && textures.materials ? target.cutouts : undefined;
            if (textures?.array && textures.materials) {
                this.triDrawCall.texture("u_textures", textures.array).texture("u_textureMaterials", textures.materials);
            }
            for (const part of cutouts ? [MASK_PART.shape, MASK_PART.covered] : [MASK_PART.all]) {
                this.triDrawCall.uniform("u_part", part);
                for (let start = 0; start + 2 < triPoints.length; start += TRI_POINTS_PER_UPLOAD) {
                    const triCount = this.writeTriangleVerts(triPoints, start);
                    this.triPositions.data(this.triVerts.subarray(0, triCount * 3));
                    if (cutouts) {
                        const values = this.triCutoutValues;
                        values.set(cutouts.subarray(start * 3, (start + triCount) * 3));
                        for (let i = 2; i < triCount * 3; i += 3) values[i] = textures!.layers.get(values[i]) ?? 0;
                        this.triCutouts!.data(values.subarray(0, triCount * 3));
                    }
                    this.triPositions.numItems = triCount;
                    this.triArray.numElements = triCount;
                    this.triDrawCall.draw();
                }
            }

            const color = target.color >>> 0;
            this.color[0] = ((color >> 16) & 0xff) / 255.0;
            this.color[1] = ((color >> 8) & 0xff) / 255.0;
            this.color[2] = (color & 0xff) / 255.0;
            this.color[3] = clamp01(
                Number.isFinite(target.alpha) ? (target.alpha as number) : DEFAULT_ALPHA,
            );

            this.quadDrawCall.uniform("u_outlineRadius", target.outlineRadius ?? DEFAULT_OUTLINE_RADIUS);
            this.quadDrawCall.uniform("u_feather", target.feather ?? GLOW);
            this.app.defaultDrawFramebuffer();
            this.app.viewport(0, 0, this.maskWidth, this.maskHeight);
            this.app.enable(PicoGL.BLEND);
            this.app.blendFunc(PicoGL.SRC_ALPHA, PicoGL.ONE_MINUS_SRC_ALPHA);
            const all = clip ?? [0, 0, this.maskWidth, this.maskHeight];
            const { bounds } = target;
            if (bounds) {
                const left = Math.max(all[0], bounds.x);
                const bottom = Math.max(all[1], this.maskHeight - bounds.y - bounds.height);
                this.app.enable(PicoGL.SCISSOR_TEST);
                this.app.scissor(
                    left,
                    bottom,
                    Math.max(0, Math.min(all[0] + all[2], bounds.x + bounds.width) - left),
                    Math.max(0, Math.min(all[1] + all[3], this.maskHeight - bounds.y) - bottom),
                );
            }
            this.quadDrawCall
                .texture("u_mask", this.maskTexture)
                .uniform("u_texelSize", this.texelSize)
                .uniform("u_color", this.color)
                .draw();
            if (bounds) {
                this.app.scissor(all[0], all[1], all[2], all[3]);
                if (!clip) this.app.disable(PicoGL.SCISSOR_TEST);
            }
        }

        this.app.disable(PicoGL.BLEND);
    }

    dispose(): void {
        try {
            this.triPositions?.delete?.();
            this.triCutouts?.delete?.();
            this.triArray?.delete?.();
            this.quadPositions?.delete?.();
            this.quadArray?.delete?.();
            this.maskFramebuffer?.delete?.();
            this.maskTexture?.delete?.();
        } catch {}
        this.triPositions = undefined;
        this.triCutouts = undefined;
        this.triArray = undefined;
        this.triDrawCall = undefined;
        this.quadPositions = undefined;
        this.quadArray = undefined;
        this.quadDrawCall = undefined;
        this.maskFramebuffer = undefined;
        this.maskTexture = undefined;
        this.maskWidth = 0;
        this.maskHeight = 0;
    }

    private ensureMaskTarget(): void {
        const w = this.app.width | 0;
        const h = this.app.height | 0;
        if (w <= 0 || h <= 0) return;
        if (
            this.maskTexture &&
            this.maskFramebuffer &&
            this.maskWidth === w &&
            this.maskHeight === h
        ) {
            return;
        }

        try {
            this.maskFramebuffer?.delete?.();
            this.maskTexture?.delete?.();
        } catch {}

        this.maskTexture = this.app.createTexture2D(w, h, {
            internalFormat: PicoGL.RGBA8,
            minFilter: PicoGL.LINEAR,
            magFilter: PicoGL.LINEAR,
            wrapS: PicoGL.CLAMP_TO_EDGE,
            wrapT: PicoGL.CLAMP_TO_EDGE,
        });
        this.maskFramebuffer = this.app.createFramebuffer().colorTarget(0, this.maskTexture);
        this.maskWidth = w;
        this.maskHeight = h;
    }

    private writeTriangleVerts(
        triPoints: ReadonlyArray<readonly [number, number, number]>,
        start: number,
    ): number {
        const maxCount = Math.min(Math.floor((triPoints.length - start) / 3) * 3, TRI_POINTS_PER_UPLOAD);
        let vi = 0;
        for (let i = 0; i < maxCount; i++) {
            const p = triPoints[start + i];
            this.triVerts[vi++] = p[0];
            this.triVerts[vi++] = p[1];
            this.triVerts[vi++] = p[2];
        }
        return maxCount;
    }
}
