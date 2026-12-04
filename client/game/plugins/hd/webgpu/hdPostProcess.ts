/**
 * 117 HD's WebGPU HDR post chain, run from HdWebGPU.afterScene once the world pass has rendered
 * the scene into the rgba16float target:
 *
 *   world (linear HDR, unclamped) -> SSAO (half-res, blurred) -> bloom mip chain -> depth of
 *   field (when the follow camera is zoomed in) -> tonemap (AO, bloom, ACES, grade, gamma
 *   encode) -> optional FXAA -> canvas
 *
 * The screen/HUD pass runs after this and composites on top of the tonemapped canvas.
 */
import { mat4 } from "gl-matrix";

import { FxaaPass } from "../../../../render/webgpu/fxaa";
import type { WebGPUSceneFrameTargets } from "../../../../render/webgpu/sceneExtension";
import type { WebGPURenderer } from "../../../../render/webgpu/WebGPURenderer";
import type { HdOptions } from "../HdConfig";
import { HdBloomPass } from "./hd-bloom";
import { HdDepthOfFieldPass, HD_DOF_STRENGTH_EPSILON } from "./hd-dof";
import { ShaderFxPass } from "../../../../render/webgpu/shaderFxPass";
import { HdSsaoPass } from "./hd-ssao";
import { HdTonemapPass } from "./hd-tonemap";

/** Focus distance (tiles) until the follow camera has measured itself. */
const DOF_FALLBACK_FOCUS_TILES = 12;
/** Follow-zoom multiplier at or above which DOF is fully off (the default camera distance). */
const DOF_ZOOM_OFF = 1.0;
/** Strength gain per unit of zoom-in: px of blur radius per tile of defocus. */
const DOF_STRENGTH_PER_ZOOM = 3.0;
/** Cap: past this the 12px gather radius already dominates. */
const DOF_MAX_STRENGTH = 0.9;

export class HdPostProcess {
    private ssao?: HdSsaoPass;
    private bloom?: HdBloomPass;
    private dof?: HdDepthOfFieldPass;
    /** The Shader Effects plugin's pass: made when the plugin turns on, freed when it turns off. */
    private shaderFx?: ShaderFxPass;
    private readonly tonemap: HdTonemapPass;
    private fxaa?: FxaaPass;
    private readonly inverseProjection = mat4.create() as Float32Array;
    private disposed = false;

    constructor(private readonly device: GPUDevice, private readonly canvasFormat: GPUTextureFormat) {
        this.tonemap = new HdTonemapPass(device, canvasFormat);
    }

    /** Records the whole chain on the frame's encoder and leaves the result on the canvas. */
    encode(renderer: WebGPURenderer, encoder: GPUCommandEncoder, frame: WebGPUSceneFrameTargets,
        options: HdOptions, fxaaEnabled: boolean): void {
        if (this.disposed) return;
        const width = frame.colorTexture.width;
        const height = frame.colorTexture.height;
        // Shader Effects: nothing is allocated while the plugin is off.
        const fxRuntime = renderer.osrsClient.clientPlugins.shaderFx();
        if (fxRuntime) {
            this.shaderFx ??= new ShaderFxPass(this.device, "rgba16float", false);
            this.shaderFx.ensure(width, height);
        } else if (this.shaderFx) {
            this.shaderFx.dispose();
            this.shaderFx = undefined;
        }

        // Strength ramps in only once the wheel zoomed the follow camera closer than its default
        // distance multiplier: 0 at DOF_ZOOM_OFF, capped at DOF_MAX_STRENGTH by zoom ~0.7.
        const strength = options.depthOfField && renderer.osrsClient.followPlayerCamera
            ? Math.max(
                  0,
                  Math.min(
                      DOF_MAX_STRENGTH,
                      (DOF_ZOOM_OFF - renderer.followCamZoom) * DOF_STRENGTH_PER_ZOOM,
                  ),
              )
            : 0;
        const dofActive = strength > HD_DOF_STRENGTH_EPSILON;
        // Depth is non-reverse [0,1] NDC z; the GL-style inverse projection turns it into view space.
        if (options.ambientOcclusion || dofActive) {
            mat4.invert(this.inverseProjection, renderer.osrsClient.camera.projectionMatrix);
        }
        let aoView: GPUTextureView | undefined;
        if (options.ambientOcclusion) {
            const ssao = this.ssao ??= new HdSsaoPass(this.device);
            ssao.ensure(width, height, options.depthAwareAo);
            aoView = ssao.encode(encoder, frame.depthView, this.inverseProjection);
        } else if (this.ssao) {
            this.ssao.dispose();
            this.ssao = undefined;
        }
        let bloomView: GPUTextureView | undefined;
        if (options.bloom) {
            const bloom = this.bloom ??= new HdBloomPass(this.device);
            bloom.ensure(width, height);
            bloomView = bloom.encode(encoder, frame.colorView);
        } else if (this.bloom) {
            this.bloom.dispose();
            this.bloom = undefined;
        }
        let dofView = frame.colorView;
        if (dofActive) {
            const dof = this.dof ??= new HdDepthOfFieldPass(this.device);
            const focusDistance = renderer.followCamDistance > 0.5 ? renderer.followCamDistance : DOF_FALLBACK_FOCUS_TILES;
            dof.ensure(width, height);
            dofView = dof.encode(encoder, frame.colorView, frame.depthView, this.inverseProjection, focusDistance, strength);
        } else if (options.depthOfField) {
            this.dof?.releaseTarget();
        } else if (this.dof) {
            this.dof.dispose();
            this.dof = undefined;
        }
        // The Shader Effects plugin's screen shaders; hands the DOF/scene view straight back when off or idle.
        // The player's silhouette for the prayer aura is only drawn while an aura is showing.
        const playerMask = this.shaderFx && fxRuntime?.wantsPlayerMask?.() === true
            ? renderer.encodePlayerMask(encoder, width, height) : undefined;
        const sceneView = this.shaderFx?.encode(encoder, dofView, fxRuntime, playerMask) ?? dofView;
        if (fxaaEnabled) this.fxaa ??= new FxaaPass(this.device, this.canvasFormat);
        else if (this.fxaa) {
            this.fxaa.dispose();
            this.fxaa = undefined;
        }
        const outputWidth = renderer.canvas.width;
        const outputHeight = renderer.canvas.height;
        const scaling = width === outputWidth && height === outputHeight ? "LINEAR" : options.sceneScalingMode;
        this.tonemap.encode(encoder, this.fxaa?.ensure(outputWidth, outputHeight) ?? frame.canvasView,
            sceneView, bloomView, aoView, outputWidth, outputHeight, options.hdr, options, renderer.getSceneViewportClipRect(), scaling);
        this.fxaa?.encode(encoder, frame.canvasView);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.ssao?.dispose();
        this.bloom?.dispose();
        this.dof?.dispose();
        this.shaderFx?.dispose();
        this.tonemap.dispose();
        this.fxaa?.dispose();
    }
}
