import { mat4 } from "gl-matrix";
import { PicoGL, type DrawCall, type Framebuffer, type Program, type Texture } from "picogl";

import { withSkyboxState, type SkyboxStateApp } from "../../../../render/SkyboxState";
import { environmentAt } from "../../../../render/render/environment";
import { getCameraViewportRect } from "../../../../render/render/viewportRect";
import type { WebGLOsrsRenderer } from "../../../../render/WebGLOsrsRenderer";
import { ambientMotesActive } from "../WeatherAmbientMotes";
import { weatherFogDensity, type AtmosphereFrame } from "../WeatherAtmosphere";
import { WEATHER_CLIMATE_SIZE } from "../WeatherClimateMask";
import type { WeatherOptions } from "../WeatherConfig";
import { writeWeatherDistortion } from "../WeatherDistortion";
import { weatherFogColor } from "../WeatherFogOptics";
import { weatherIceGlaze } from "../WeatherIceGlaze";
import { sampleWeatherFrame, weatherUsesSceneLighting } from "../WeatherSceneLighting";
import { writeWeatherSkyEffects } from "../WeatherSkyEffects";
import { WEATHER_GROUND_HEIGHT, WEATHER_GROUND_SIZE, WEATHER_OBJECT_SIZE, WEATHER_SURFACE_SIZE, WEATHER_TRACK_CHANNELS, WEATHER_TRACK_SIZE, WeatherGround, weatherGroundRunoff } from "../WeatherGround";
import { WeatherGroundMist } from "./WeatherGroundMist";
import { windTrailsActive } from "../WeatherWindTrails";
import { WeatherParticles } from "./WeatherParticles";
import {
    WEATHER_COLOR_FRAGMENT,
    WEATHER_PARTICLE_FRAGMENT,
    WEATHER_PARTICLE_VERTEX,
    WEATHER_VERTEX,
} from "./WeatherShaders";

interface SceneCopy {
    framebuffer: Framebuffer;
    color: Texture;
    depth: Texture;
    width: number;
    height: number;
}

/** Adds Real Weather to the active WebGL world framebuffer before the HUD and frame postprocessing. */
export class WeatherWebGL {
    private readonly ground = new WeatherGround();
    private readonly mist: WeatherGroundMist;
    private readonly inverseProjection = mat4.create();
    private readonly light = new Float32Array(4);
    private readonly fog = new Float32Array(4);
    private readonly groundSettings = new Float32Array(4);
    private readonly effects = new Float32Array(4);
    private readonly objectSettings = new Float32Array(4);
    private readonly sun = new Float32Array(4);
    private readonly moon = new Float32Array(4);
    private readonly air = new Float32Array(4);
    private readonly skyEffects = new Float32Array(4);
    private readonly distortion = new Float32Array(4);
    private readonly wind = new Float32Array(4);
    private readonly strike = new Float32Array(4);
    private readonly airRange = new Float32Array(4);
    private readonly viewport = new Float32Array(4);
    private programs?: Program[];
    private colorDraw?: DrawCall;
    private groundMap?: Texture;
    private climateMap?: Texture;
    private coverageMap?: Texture;
    private shelterMap?: Texture;
    private trackMap?: Texture;
    private objectMap?: Texture;
    private objectRevision = -1;
    private climateRevision = 0;
    private shelterRevision = 0;
    private trackRevision = 0;
    private particles?: WeatherParticles;
    private sceneCopy?: SceneCopy;
    private instance: WebGLOsrsRenderer["instanceTemplateChunks"] = null;
    private disposed = false;

    constructor(private readonly renderer: WebGLOsrsRenderer) {
        this.mist = new WeatherGroundMist(renderer);
        renderer.app.createPrograms(
            [WEATHER_VERTEX, WEATHER_COLOR_FRAGMENT],
            [WEATHER_PARTICLE_VERTEX, WEATHER_PARTICLE_FRAGMENT],
        ).then(programs => {
            if (this.disposed) {
                for (const program of programs) program.delete();
            } else {
                this.programs = programs;
            }
        }).catch(error => console.warn("Real Weather: WebGL weather unavailable", error));
    }

    draw(options: WeatherOptions, now = performance.now()): void {
        const { renderer, programs } = this;
        const { app, gl, quadArray } = renderer;
        if (this.disposed || !programs || !quadArray || gl.isContextLost()) return;

        const [x, z] = renderer.playerPosUni;
        const weather = sampleWeatherFrame(renderer, environmentAt(renderer, x, z), options, now);
        const instance = renderer.instanceActive ? renderer.instanceTemplateChunks : null;
        if (this.instance !== instance) {
            this.ground.reset();
            this.mist.reset();
            this.particles?.reset();
            this.instance = instance;
        }
        const glaze = weatherIceGlaze(weather, options);
        const groundEnabled = options.weather && (options.wetSurfaces || options.snowAccumulation || glaze > 0.001 ||
            weather.kind === "Sandstorm" || options.previewWeather === "Sandstorm" || this.ground.hasSandHistory(now));
        if (groundEnabled && this.ground.update(renderer, weather, now)) {
            this.groundMap ??= app.createTexture2D(WEATHER_GROUND_SIZE, WEATHER_GROUND_HEIGHT, {
                internalFormat: PicoGL.RGBA32F,
                type: PicoGL.FLOAT,
                minFilter: PicoGL.NEAREST,
                magFilter: PicoGL.NEAREST,
            });
            this.coverageMap ??= app.createTexture2D(WEATHER_SURFACE_SIZE, WEATHER_SURFACE_SIZE, {
                internalFormat: PicoGL.RGBA8,
                type: PicoGL.UNSIGNED_BYTE,
                minFilter: PicoGL.LINEAR,
                magFilter: PicoGL.LINEAR,
            });
            this.trackMap ??= app.createTexture2D(WEATHER_TRACK_SIZE, WEATHER_TRACK_SIZE, {
                internalFormat: PicoGL.RG8,
                type: PicoGL.UNSIGNED_BYTE,
                minFilter: PicoGL.LINEAR,
                magFilter: PicoGL.LINEAR,
                wrapS: PicoGL.CLAMP_TO_EDGE,
                wrapT: PicoGL.CLAMP_TO_EDGE,
            });
            this.groundMap.data(this.ground.data);
            this.coverageMap.data(this.ground.coverage);
        }
        if (this.climateRevision !== this.ground.climate.revision) {
            this.climateMap ??= app.createTexture2D(WEATHER_CLIMATE_SIZE, WEATHER_CLIMATE_SIZE, {
                internalFormat: PicoGL.RG8,
                type: PicoGL.UNSIGNED_BYTE,
                minFilter: PicoGL.LINEAR,
                magFilter: PicoGL.LINEAR,
                wrapS: PicoGL.CLAMP_TO_EDGE,
                wrapT: PicoGL.CLAMP_TO_EDGE,
            });
            this.climateMap.data(this.ground.climate.data);
            this.climateRevision = this.ground.climate.revision;
        }
        if (this.shelterRevision !== this.ground.shelter.revision) {
            this.shelterMap ??= app.createTexture2D(WEATHER_SURFACE_SIZE, WEATHER_SURFACE_SIZE, {
                internalFormat: PicoGL.RGBA8,
                type: PicoGL.UNSIGNED_BYTE,
                minFilter: PicoGL.LINEAR,
                magFilter: PicoGL.LINEAR,
                wrapS: PicoGL.CLAMP_TO_EDGE,
                wrapT: PicoGL.CLAMP_TO_EDGE,
            });
            this.shelterMap.data(this.ground.shelter.data);
            this.shelterRevision = this.ground.shelter.revision;
        }
        if (this.trackMap && this.trackRevision !== this.ground.trackRevision) {
            const { x, y, width, height } = this.ground.trackUpload;
            this.trackMap.bind(Math.max(0, this.trackMap.currentUnit | 0));
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, WEATHER_TRACK_SIZE);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, width, height, gl.RG, gl.UNSIGNED_BYTE,
                this.ground.trackMask, (y * WEATHER_TRACK_SIZE + x) * WEATHER_TRACK_CHANNELS);
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
            this.trackRevision = this.ground.trackRevision;
        }
        if (groundEnabled && this.ground.objectTopsActive && this.objectRevision !== this.ground.objectRevision) {
            this.objectMap ??= app.createTexture2D(WEATHER_OBJECT_SIZE, WEATHER_OBJECT_SIZE, {
                internalFormat: PicoGL.RGBA32F,
                type: PicoGL.FLOAT,
                minFilter: PicoGL.NEAREST,
                magFilter: PicoGL.NEAREST,
            });
            this.objectMap.data(this.ground.objectTops);
            this.objectRevision = this.ground.objectRevision;
        }
        const groundActive = groundEnabled && weather.surface && this.ground.active;
        const fog = weatherFogDensity(weather, options);
        const mistActive = this.mist.update(weather, options, now);
        const skyActive = weather.surface && (options.weather || options.lighting);
        const colorActive = groundActive || mistActive || skyActive || fog > 0.0001 || weather.flash > 0.001
            || Math.abs(weather.brightness - 1) > 0.001 || weather.lightTint.some(value => Math.abs(value - 1) > 0.001);
        const particlesActive = weather.rain + weather.snow + weather.dust + (weather.hail ?? 0) >= 0.01 ||
            weather.lightningGlow > 0.018 || windTrailsActive(weather, options) || ambientMotesActive(weather, options);
        if (colorActive || particlesActive) {
            withSkyboxState(app as unknown as SkyboxStateApp, () => {
                if (colorActive) {
                    app.disable(PicoGL.BLEND);
                    this.colorDraw ??= app.createDrawCall(programs[0], quadArray);
                    this.drawColor(this.colorDraw, weather, options, now, fog, groundActive, skyActive, glaze);
                }
                if (particlesActive) {
                    app.enable(PicoGL.DEPTH_TEST).enable(PicoGL.BLEND);
                    this.particles ??= new WeatherParticles(renderer, programs[1]);
                    this.particles.draw(weather, options, now);
                }
            });
        }
        renderer.osrsClient.clientPlugins.reportRealWeatherFrame(weather, renderer.type);
    }

    private drawColor(draw: DrawCall, weather: AtmosphereFrame, options: WeatherOptions, now: number,
        fog: number, ground: boolean, sky: boolean, glaze: number): void {
        const { renderer } = this;
        const camera = renderer.osrsClient.camera;
        if (!mat4.invert(this.inverseProjection, camera.projectionMatrix)) return;
        const source = renderer.shouldUseDirectTextureScenePass() ? renderer.textureFramebuffer : renderer.framebuffer;
        if (!source) return;
        const copy = this.ensureSceneCopy(renderer.sceneRenderWidth, renderer.sceneRenderHeight);
        this.copyScene(source, copy);
        const { x, y, width, height } = renderer.scaleViewportRectToSceneBuffer(getCameraViewportRect(camera));
        const top = copy.height - y;
        this.viewport.set([x, top - height, x + width, top]);

        const alreadyLit = weatherUsesSceneLighting(weather);
        if (alreadyLit) this.light.fill(1);
        else {
            this.light.set(weather.lightTint, 0);
            this.light[3] = weather.brightness;
        }
        this.fog.set(weatherFogColor(weather, options, false), 0);
        this.fog[3] = fog;
        this.groundSettings.set([this.ground.originX, this.ground.originZ, Number(ground), Number(options.snowAccumulation)]);
        this.effects.set([Number(options.wetSurfaces), weather.flash, weather.lightningGlow, weatherGroundRunoff(weather)]);
        this.objectSettings.set([
            options.snowAccumulation ? this.ground.objectSnow : 0,
            this.ground.objectWetness,
            Number(ground && this.ground.objectTopsActive && !!this.objectMap),
            Number(options.quality !== "Low" && !options.reducedEffects),
        ]);
        this.sun.set([...weather.sunDirection, Number(options.lighting)]);
        this.moon.set([...weather.moonDirection, weather.moonPhase]);
        this.air.set([weather.cloud, options.lighting ? weather.night : 0, options.lighting ? weather.twilight : 0, weather.rain]);
        writeWeatherSkyEffects(this.skyEffects, 0, weather, options, now);
        writeWeatherDistortion(this.distortion, 0, weather, options, camera.cameraMatrix);
        this.wind.set([...weather.windOffset, weather.gust, now / 1000]);
        this.strike.set([...weather.lightningDirection, Number(sky)]);
        this.airRange[0] = renderer.getFrameRenderDistanceTiles();
        this.airRange[1] = weather.stormShade;
        this.airRange[3] = Number(alreadyLit);
        this.mist.bind(draw, copy.depth);
        draw.uniform("u_inverseProjection", this.inverseProjection)
            .uniform("u_projection", camera.projectionMatrix)
            .uniform("u_cameraToWorld", camera.cameraMatrix)
            .uniform("u_light", this.light)
            .uniform("u_fog", this.fog)
            .uniform("u_ground", this.groundSettings)
            .uniform("u_climateMode", this.ground.climate.mode)
            .uniform("u_effects", this.effects)
            .uniform("u_objectSettings", this.objectSettings)
            .uniform("u_objectSand", this.ground.objectSand)
            .uniform("u_iceGlaze", glaze)
            .uniform("u_sun", this.sun)
            .uniform("u_moon", this.moon)
            .uniform("u_atmosphere", this.air)
            .uniform("u_skyEffects", this.skyEffects)
            .uniform("u_distortion", this.distortion)
            .uniform("u_wind", this.wind)
            .uniform("u_strike", this.strike)
            .uniform("u_airRange", this.airRange)
            .uniform("u_viewport", this.viewport)
            .texture("u_color", copy.color)
            .texture("u_depth", copy.depth)
            .texture("u_groundMap", this.groundMap ?? copy.color)
            .texture("u_climateMap", this.climateMap ?? copy.color)
            .texture("u_coverage", this.coverageMap ?? copy.color)
            .texture("u_shelter", this.shelterMap ?? copy.color)
            .texture("u_trackMap", this.trackMap ?? copy.color)
            .texture("u_objectMap", this.objectMap ?? copy.color)
            .draw();
    }

    private ensureSceneCopy(width: number, height: number): SceneCopy {
        if (this.sceneCopy?.width === width && this.sceneCopy.height === height) return this.sceneCopy;
        this.deleteSceneCopy();
        const { app } = this.renderer;
        const color = app.createTexture2D(width, height, {
            internalFormat: PicoGL.RGBA8,
            minFilter: PicoGL.NEAREST,
            magFilter: PicoGL.NEAREST,
        });
        const depth = app.createTexture2D(width, height, {
            internalFormat: PicoGL.DEPTH_COMPONENT24,
            type: PicoGL.UNSIGNED_INT,
            minFilter: PicoGL.NEAREST,
            magFilter: PicoGL.NEAREST,
        });
        const framebuffer = app.createFramebuffer().colorTarget(0, color).depthTarget(depth);
        return this.sceneCopy = { framebuffer, color, depth, width, height };
    }

    private copyScene(source: Framebuffer, target: SceneCopy): void {
        const { gl } = this.renderer;
        // The scene buffer may be multisampled. Equal dimensions and formats allow a single WebGL 2 resolve.
        // Restore both raw bindings before returning to PicoGL so its framebuffer cache stays valid.
        const previousRead = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
        const previousDraw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source.framebuffer);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.framebuffer.framebuffer);
        const previousReadBuffer = gl.getParameter(gl.READ_BUFFER) as number;
        try {
            gl.readBuffer(gl.COLOR_ATTACHMENT0);
            gl.blitFramebuffer(0, 0, target.width, target.height, 0, 0, target.width, target.height,
                gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
        } finally {
            gl.readBuffer(previousReadBuffer);
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, previousDraw);
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previousRead);
        }
    }

    private deleteSceneCopy(): void {
        this.sceneCopy?.framebuffer.delete();
        this.sceneCopy?.color.delete();
        this.sceneCopy?.depth.delete();
        this.sceneCopy = undefined;
    }

    dispose(): void {
        this.disposed = true;
        this.deleteSceneCopy();
        this.groundMap?.delete();
        this.climateMap?.delete();
        this.coverageMap?.delete();
        this.shelterMap?.delete();
        this.trackMap?.delete();
        this.objectMap?.delete();
        this.mist.dispose();
        this.particles?.dispose();
        for (const program of this.programs ?? []) program.delete();
        this.programs = undefined;
    }
}
