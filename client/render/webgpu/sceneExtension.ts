/**
 * Plugin extension point for the WebGPU scene: the WebGPU counterpart of the WebGL
 * transformSceneProgram / sceneProgramsReady / beforeSceneRender / configureSceneDrawCall hooks.
 *
 * A plugin returns one from `ClientPlugin.createWebGPUSceneExtension`. The core then compiles a
 * second set of world and actor pipelines with the extension's WGSL in the slots below and its
 * resources appended to group(1), and draws with that set on frames where `isActive()` is true.
 * Chrome caps maxBindGroups at 4, so extensions extend group(1) instead of adding a group; their
 * bindings start at SCENE_EXTENSION_FIRST_BINDING.
 *
 * With a `depth` shader the core also builds depth-only pipelines. They place geometry exactly
 * like the scene entries and call the extension's `sceneDepthPosition(viewPos)` for the clip
 * position; `beforeScene` records its own passes through `drawWorldDepth` and `drawActorDepth`.
 */
import type { Frustum } from "../../game/Frustum";
import type { WebGPURenderer } from "./WebGPURenderer";

export const SCENE_EXTENSION_FIRST_BINDING = 6;
/** First free @location in the world VertexOutput / actor ActorVertexOutput structs. */
export const WORLD_EXTENSION_FIRST_LOCATION = 8;
export const ACTOR_EXTENSION_FIRST_LOCATION = 5;

/**
 * WGSL for one shader family. Vertex slot scope: world `vertex`, `modelInfo`, `localPos`,
 * `viewPos`, `out`; actor `vertex`, `localPos`, `viewPos`, `out`, `actorRotation`,
 * `actorHslOverride`, `extraWord` (the 4th u32 of actor vertices) and
 * `poseLinear` (the GPU pose's rotation, identity when posed on the CPU). Actor projection
 * overrides receive `unlayeredViewPos`, `unlayeredDepthViewPos` (including the floor clamp),
 * and `a_positionFraction` with the packed depth-priority mode. Fragment slot scope:
 * `input`, `front_facing`, `textureColor`, `alpha`, `material`, `paletteColor`, `surface`, `fog`,
 * `fogColor` (and, in the world shader, `isFloorWater`).
 */
export interface WgslSceneSlots {
    /** Module-scope WGSL: bindings, structs, helpers. */
    declarations: string;
    /** Extra output struct fields, from the family's *_EXTENSION_FIRST_LOCATION. */
    varyings: string;
    /** Include the indexed vertex ID in the color entry for its vertex slot. */
    vertexIndex?: boolean;
    /** Include a packed authored material and UV attribute in the color and depth entries. */
    materialAttribute?: boolean;
    /** Statements at the end of the vertex entry. */
    vertex: string;
    /** Optional extra varyings and statements shared by the depth-only draw. */
    depthVaryings?: string;
    depthVertex?: string;
    /** Statements that fill `textureColor` (initially white), including the cache fallback. */
    textureSample: string;
    /** Optional expressions for the effective cache texture, UV and alpha after replacement. */
    textureId?: string;
    textureUv?: string;
    textureAlpha?: string;
    /** Discard predicate for blended faces when a scene extension customizes opacity. */
    transparentAlphaTest?: string;
    /** Discard predicate for replacement cutouts introduced into otherwise opaque geometry. */
    opaqueAlphaTest?: string;
    /** WGSL bool: whether the cache's animated texture frames apply. */
    animateTexture: string;
    /** Statements after `paletteColor` is computed. */
    palette: string;
    /** Statements before fog is applied; may change `surface`, `fog` and `fogColor`. */
    shade: string;
}

export interface WebGPUSceneShaders {
    world: WgslSceneSlots & {
        /** Statements applied to localPos after world placement, in both color and depth entries. */
        deformPosition?: string;
        /** WGSL bool: whether floor water takes the water shading. */
        floorWater: string;
        /** WGSL bool: whether underwater sunlight patterns are drawn. */
        waterCaustics?: string;
        /** WGSL vec3: caustic channel gains. */
        waterCausticsGain?: string;
        /** WGSL function name. Receives the default color and the linear value of each reflection band. */
        waterReflectionColor?: string;
        /** WGSL vec3: tint the scene sky contributes to water lighting. */
        waterSkyColor?: string;
        /** WGSL vec3: additional light reflected by water. */
        waterLightning?: string;
        /** WGSL vec3: ambient light from below the water surface. */
        waterUnderglow?: string;
        /** WGSL vec3: directional highlights in shadeWater; receives viewDir, normals, material and dirLightColor. */
        waterSpecular?: string;
    };
    actor: WgslSceneSlots;
    /** WGSL tile plane limit for the world depth pass. */
    shadowRoofLimit?: string;
    /**
     * Depth-pipeline WGSL, added to both families. Must define
     * `fn sceneDepthPosition(viewPos: vec4<f32>) -> vec4<f32>` (a WebGPU clip position) and
     * `@fragment fn fs_depth(input: DepthVertexOutput)`, which discards cutouts (`alpha` is the
     * alpha-pass variant).
     */
    depth?: (alpha: boolean) => string;
}

/**
 * Offscreen targets of an active extension frame. With `sceneColorFormat` set, the world pass
 * renders into `colorTexture` (e.g. rgba16float HDR, unclamped by the extended shaders) with
 * `depthTexture` attached; `afterScene` must then composite the frame into `canvasView`.
 */
export interface WebGPUSceneFrameTargets {
    colorTexture: GPUTexture;
    colorView: GPUTextureView;
    /** depth32float, sampleable by post passes (SSAO). */
    depthTexture: GPUTexture;
    depthView: GPUTextureView;
    /** The frame's swapchain view; write the composited image here exactly once. */
    canvasView: GPUTextureView;
    /**
     * Whether this frame's world pass drew the world. False at the title screen, and in game
     * while the scene pipelines still compile (../multisample.ts): `beforeScene` has not run
     * then and the targets hold only the clear colour, so nothing may be drawn onto the world.
     */
    worldDrawn: boolean;
}

export interface WebGPUSceneExtension {
    shaders: WebGPUSceneShaders;
    /** Translucent world colour pipeline depth writes. Defaults to true; opaque, actor and depth-only pipelines keep their own policy. */
    transparentWorldDepthWrite?: boolean;
    layoutEntries: GPUBindGroupLayoutEntry[];
    bindGroupEntries: GPUBindGroupEntry[];
    /** group(1) entries while drawing depth: a pass cannot sample its own depth attachment. */
    depthBindGroupEntries?: GPUBindGroupEntry[];
    depthFormat?: GPUTextureFormat;
    /**
     * When set, the world pass renders into a texture of this format and `afterScene` runs
     * afterwards to composite it to the canvas (e.g. "rgba16float" + HDR tonemapping). The
     * extension's extended pipelines are compiled against it.
     */
    sceneColorFormat?: GPUTextureFormat;
    /** Defaults to linear light. An extension can use a floating-point display-color target. */
    sceneColorEncoding?: "linear" | "display";
    /** Checked once per frame; the base pipelines draw while false. */
    isActive(): boolean;
    authoredAlphaReady?(slot: number): boolean;
    /** Refresh settings-dependent resources before drawing. Return true when binding entries changed. */
    updateBindings?(): boolean;
    /** Optional native underworld/background geometry drawn before the ordinary world. */
    underwaterEnabled?(): boolean;
    /** Prepare the current shadow volume before actor poses; absent volumes disable actor culling. */
    prepareActorVisibility?(renderer: WebGPURenderer): Frustum | undefined;
    /** Runs on active, logged-in frames before the scene pass, in the frame's encoder. */
    beforeScene?(renderer: WebGPURenderer, encoder: GPUCommandEncoder): void;
    /** Draws the background. Returns true when the extension owns the sky for this frame. */
    drawBackground?(renderer: WebGPURenderer, pass: GPURenderPassEncoder, sampleCount: number): boolean;
    /** Whether afterScene reads or depth-tests against world depth. Defaults to retaining it. */
    needsSceneDepth?(renderer: WebGPURenderer, worldDrawn: boolean): boolean;
    /**
     * Runs on active frames after the world pass ended and before the screen/HUD pass, in the
     * frame's encoder. With `sceneColorFormat` set, `frame` carries the HDR scene and depth.
     */
    afterScene?(renderer: WebGPURenderer, encoder: GPUCommandEncoder, frame: WebGPUSceneFrameTargets): void;
    dispose(): void;
}

export interface WebGPUSceneExtensionContext {
    device: GPUDevice;
    /** Cache texture id -> world atlas layer. */
    textureIdIndexMap: Map<number, number>;
}
