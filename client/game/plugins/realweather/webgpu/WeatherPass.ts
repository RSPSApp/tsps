import { mat4 } from "gl-matrix";
import { environmentAt } from "../../../../render/render/environment";
import { GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GPU_TEXTURE_USAGE } from "../../../../render/webgpu/bindings";
import { resolveWebGPURenderDistance } from "../../../../render/webgpu/frameConfig";
import type { WebGPURenderer } from "../../../../render/webgpu/WebGPURenderer";
import { ambientMotesActive } from "../WeatherAmbientMotes";
import { weatherFogDensity } from "../WeatherAtmosphere";
import { WEATHER_CLIMATE_CHANNELS, WEATHER_CLIMATE_SIZE } from "../WeatherClimateMask";
import type { WeatherOptions } from "../WeatherConfig";
import { writeWeatherDistortion } from "../WeatherDistortion";
import { weatherFogColor } from "../WeatherFogOptics";
import { weatherIceGlaze } from "../WeatherIceGlaze";
import { sampleWeatherFrame, weatherUsesSceneLighting } from "../WeatherSceneLighting";
import { writeWeatherSkyEffects } from "../WeatherSkyEffects";
import { WEATHER_GROUND_HEIGHT, WEATHER_GROUND_SIZE, WEATHER_OBJECT_SIZE, WEATHER_SURFACE_SIZE, WEATHER_TRACK_CHANNELS, WEATHER_TRACK_SIZE, WeatherGround, weatherGroundRunoff } from "../WeatherGround";
import { WEATHER_COLOR_SHADER } from "./WeatherColorShader";
import { WeatherFog } from "./WeatherFog";
import type { WeatherFrameTargets } from "./WeatherFrame";
import { WeatherPrecipitation } from "./WeatherPrecipitation";
import { windTrailsActive } from "../WeatherWindTrails";

interface WeatherPipelines {
    format: GPUTextureFormat;
    color: GPURenderPipeline;
    fog?: WeatherFog;
    particles?: WeatherPrecipitation;
}

/** Adds weather to the completed scene before its active renderer presents it and draws the HUD. */
export class WeatherPass {
    private readonly ground = new WeatherGround();
    private readonly uniformData = new Float32Array(108);
    private readonly inverseProjection = mat4.create();
    private readonly uniform: GPUBuffer;
    private readonly groundMap: GPUTexture;
    private readonly climateMap: GPUTexture;
    private readonly coverageMap: GPUTexture;
    private readonly shelterMap: GPUTexture;
    private readonly trackMap: GPUTexture;
    private readonly sceneryMap: GPUTexture;
    private readonly coverageSampler: GPUSampler;
    private readonly layout: GPUBindGroupLayout;
    private readonly shader: GPUShaderModule;
    private pipelines?: WeatherPipelines;
    private source?: GPUTexture;
    private sourceView?: GPUTextureView;
    private depth?: GPUTexture;
    private layoutGroup?: GPUBindGroup;
    private instance: WebGPURenderer["instanceTemplateChunks"] = null;
    private sceneryRevision = -1;
    private climateRevision = 0;
    private shelterRevision = 0;
    private trackRevision = 0;

    constructor(private readonly device: GPUDevice) {
        this.uniform = device.createBuffer({
            size: this.uniformData.byteLength,
            usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
            label: "Real Weather color uniforms",
        });
        this.groundMap = device.createTexture({
            size: [WEATHER_GROUND_SIZE, WEATHER_GROUND_HEIGHT],
            format: "rgba32float",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
            label: "Real Weather terrain heights",
        });
        this.climateMap = device.createTexture({
            size: [WEATHER_CLIMATE_SIZE, WEATHER_CLIMATE_SIZE],
            format: "rg8unorm",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
            label: "Real Weather climate boundaries",
        });
        this.coverageMap = device.createTexture({
            size: [WEATHER_SURFACE_SIZE, WEATHER_SURFACE_SIZE],
            format: "rgba8unorm",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
            label: "Real Weather ground coverage",
        });
        this.shelterMap = device.createTexture({
            size: [WEATHER_SURFACE_SIZE, WEATHER_SURFACE_SIZE],
            format: "rgba8unorm",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
            label: "Real Weather shelter distance",
        });
        this.trackMap = device.createTexture({
            size: [WEATHER_TRACK_SIZE, WEATHER_TRACK_SIZE],
            format: "rg8unorm",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
            label: "Real Weather snow tracks",
        });
        this.sceneryMap = device.createTexture({
            size: [WEATHER_OBJECT_SIZE, WEATHER_OBJECT_SIZE],
            format: "rgba32float",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
            label: "Real Weather exposed scenery",
        });
        this.coverageSampler = device.createSampler({ minFilter: "linear", magFilter: "linear" });
        this.layout = device.createBindGroupLayout({ entries: [
            { binding: 0, visibility: GPU_SHADER_STAGE.FRAGMENT, buffer: { type: "uniform" } },
            { binding: 1, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "unfilterable-float" } },
            { binding: 2, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "depth" } },
            { binding: 3, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "unfilterable-float" } },
            { binding: 4, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "float" } },
            { binding: 5, visibility: GPU_SHADER_STAGE.FRAGMENT, sampler: { type: "filtering" } },
            { binding: 6, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "unfilterable-float" } },
            { binding: 7, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "float" } },
            { binding: 8, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "float" } },
            { binding: 9, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "float" } },
        ] });
        this.shader = device.createShaderModule({ code: WEATHER_COLOR_SHADER, label: "Real Weather scene color" });
    }

    ensureSource(width: number, height: number, format: GPUTextureFormat): GPUTextureView {
        const current = this.source;
        if (current?.width === width && current.height === height && current.format === format) return this.sourceView!;
        current?.destroy();
        this.source = this.device.createTexture({
            size: [width, height],
            format,
            usage: GPU_TEXTURE_USAGE.RENDER_ATTACHMENT | GPU_TEXTURE_USAGE.TEXTURE_BINDING,
            label: "Real Weather scene source",
        });
        this.sourceView = this.source.createView();
        this.layoutGroup = undefined;
        return this.sourceView;
    }

    encode(renderer: WebGPURenderer, encoder: GPUCommandEncoder, frame: WeatherFrameTargets, options: WeatherOptions): void {
        const format = this.source!.format;
        if (this.pipelines?.format !== format) {
            this.pipelines?.fog?.dispose();
            this.pipelines?.particles?.dispose();
            this.pipelines = {
                format,
                color: this.device.createRenderPipeline({
                    label: "Real Weather scene color",
                    layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.layout] }),
                    vertex: { module: this.shader, entryPoint: "vs_weather" },
                    fragment: { module: this.shader, entryPoint: "fs_weather", targets: [{ format }] },
                }),
            };
        }
        if (this.depth !== frame.depthTexture || !this.layoutGroup) {
            this.depth = frame.depthTexture;
            this.layoutGroup = this.device.createBindGroup({ layout: this.layout, entries: [
                { binding: 0, resource: { buffer: this.uniform } },
                { binding: 1, resource: this.sourceView! },
                { binding: 2, resource: frame.depthView },
                { binding: 3, resource: this.groundMap.createView() },
                { binding: 4, resource: this.coverageMap.createView() },
                { binding: 5, resource: this.coverageSampler },
                { binding: 6, resource: this.sceneryMap.createView() },
                { binding: 7, resource: this.trackMap.createView() },
                { binding: 8, resource: this.climateMap.createView() },
                { binding: 9, resource: this.shelterMap.createView() },
            ] });
        }
        const [x, z] = renderer.playerPosUni;
        const weather = sampleWeatherFrame(renderer, environmentAt(renderer, x, z), options, frame.now);
        const instance = renderer.instanceActive ? renderer.instanceTemplateChunks : null;
        if (this.instance !== instance) {
            this.ground.reset();
            this.instance = instance;
        }
        if (this.ground.update(renderer, weather, frame.now)) {
            this.device.queue.writeTexture({ texture: this.groundMap }, this.ground.data,
                { bytesPerRow: WEATHER_GROUND_SIZE * 16 }, [WEATHER_GROUND_SIZE, WEATHER_GROUND_HEIGHT]);
            this.device.queue.writeTexture({ texture: this.coverageMap }, this.ground.coverage,
                { bytesPerRow: WEATHER_SURFACE_SIZE * 4 }, [WEATHER_SURFACE_SIZE, WEATHER_SURFACE_SIZE]);
        }
        if (this.climateRevision !== this.ground.climate.revision) {
            this.device.queue.writeTexture({ texture: this.climateMap }, this.ground.climate.data,
                { bytesPerRow: WEATHER_CLIMATE_SIZE * WEATHER_CLIMATE_CHANNELS }, [WEATHER_CLIMATE_SIZE, WEATHER_CLIMATE_SIZE]);
            this.climateRevision = this.ground.climate.revision;
        }
        if (this.shelterRevision !== this.ground.shelter.revision) {
            this.device.queue.writeTexture({ texture: this.shelterMap }, this.ground.shelter.data,
                { bytesPerRow: WEATHER_SURFACE_SIZE * 4 }, [WEATHER_SURFACE_SIZE, WEATHER_SURFACE_SIZE]);
            this.shelterRevision = this.ground.shelter.revision;
        }
        if (this.trackRevision !== this.ground.trackRevision) {
            const { x, y, width, height } = this.ground.trackUpload;
            this.device.queue.writeTexture({ texture: this.trackMap, origin: [x, y] }, this.ground.trackMask, {
                offset: (y * WEATHER_TRACK_SIZE + x) * WEATHER_TRACK_CHANNELS,
                bytesPerRow: WEATHER_TRACK_SIZE * WEATHER_TRACK_CHANNELS,
            }, [width, height]);
            this.trackRevision = this.ground.trackRevision;
        }
        if (this.ground.objectTopsActive && this.sceneryRevision !== this.ground.objectRevision) {
            this.device.queue.writeTexture({ texture: this.sceneryMap }, this.ground.objectTops,
                { bytesPerRow: WEATHER_OBJECT_SIZE * 16 }, [WEATHER_OBJECT_SIZE, WEATHER_OBJECT_SIZE]);
            this.sceneryRevision = this.ground.objectRevision;
        }

        const camera = renderer.osrsClient.camera;
        mat4.invert(this.inverseProjection, camera.projectionMatrix);
        this.uniformData.set(this.inverseProjection, 0);
        this.uniformData.set(camera.cameraMatrix, 16);
        const alreadyLit = weatherUsesSceneLighting(weather);
        if (alreadyLit) this.uniformData.fill(1, 32, 36);
        else {
            this.uniformData.set(weather.lightTint, 32);
            this.uniformData[35] = weather.brightness;
        }
        const { filmicExposure } = frame;
        const fogColor = weatherFogColor(weather, options, frame.linearColor, filmicExposure);
        this.uniformData.set(fogColor, 36);
        this.uniformData[39] = weatherFogDensity(weather, options);
        const glaze = weatherIceGlaze(weather, options);
        this.uniformData.set([
            this.ground.originX,
            this.ground.originZ,
            Number(weather.surface && options.weather && this.ground.active &&
                (options.wetSurfaces || options.snowAccumulation || this.ground.sandActive || glaze > 0.001)),
            Number(options.snowAccumulation),
        ], 40);
        this.uniformData.set([frame.linearColor ? 1 + filmicExposure : 0, Number(options.wetSurfaces), weather.flash, weather.lightningGlow], 44);
        const { clip } = frame;
        this.uniformData.set([clip.x, clip.y, clip.x + clip.width, clip.y + clip.height], 48);
        this.uniformData.set([...weather.sunDirection, options.lighting ? 1 : 0], 52);
        this.uniformData.set([...weather.moonDirection, weather.moonPhase], 56);
        this.uniformData.set([weather.cloud, options.lighting ? weather.night : 0, options.lighting ? weather.twilight : 0, weather.rain], 60);
        this.uniformData.set([...weather.windOffset, weather.gust, frame.now / 1000], 64);
        this.uniformData.set([...weather.lightningDirection, Number(weather.surface && (options.weather || options.lighting))], 68);
        this.uniformData.set([this.ground.objectSnow, this.ground.objectWetness, Number(this.ground.objectTopsActive),
            Number(options.quality !== "Low" && !options.reducedEffects)], 72);
        this.uniformData.set(camera.projectionMatrix, 76);
        this.uniformData[92] = resolveWebGPURenderDistance(renderer);
        this.uniformData[93] = weather.stormShade;
        this.uniformData[94] = weatherGroundRunoff(weather);
        this.uniformData[95] = Number(alreadyLit);
        this.uniformData[96] = this.ground.objectSand;
        this.uniformData[97] = glaze;
        this.uniformData[98] = this.ground.climate.mode;
        writeWeatherSkyEffects(this.uniformData, 100, weather, options, frame.now);
        writeWeatherDistortion(this.uniformData, 104, weather, options, camera.cameraMatrix);
        this.device.queue.writeBuffer(this.uniform, 0, this.uniformData);

        const pass = encoder.beginRenderPass({
            label: "Real Weather scene color",
            colorAttachments: [{ view: frame.colorView, loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
        });
        pass.setPipeline(this.pipelines.color);
        pass.setBindGroup(0, this.layoutGroup);
        // Copy outside the scene too. The renderer has already cleared it to its original color.
        pass.draw(3);
        pass.end();

        if (clip.width === 0 || clip.height === 0) return;
        if (weather.groundFogWeight > 0.001 || this.pipelines.fog) {
            (this.pipelines.fog ??= new WeatherFog(this.device, format)).encode(renderer, encoder, frame, weather, options, fogColor);
        }
        if (weather.rain + weather.snow + weather.dust + (weather.hail ?? 0) >= 0.01 || weather.lightningGlow > 0 ||
            windTrailsActive(weather, options) || ambientMotesActive(weather, options)) {
            (this.pipelines.particles ??= new WeatherPrecipitation(this.device, format))
                .encode(renderer, encoder, frame, weather, options);
        }
        renderer.osrsClient.clientPlugins.reportRealWeatherFrame(weather, renderer.type);
    }

    dispose(): void {
        this.pipelines?.fog?.dispose();
        this.pipelines?.particles?.dispose();
        this.source?.destroy();
        this.groundMap.destroy();
        this.climateMap.destroy();
        this.coverageMap.destroy();
        this.shelterMap.destroy();
        this.trackMap.destroy();
        this.sceneryMap.destroy();
        this.uniform.destroy();
    }
}
