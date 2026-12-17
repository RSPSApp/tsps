import { mat4, vec3 } from "gl-matrix";
import PicoGL, { type DrawCall, type Framebuffer, type Program, type Texture } from "picogl";
import type { ConfigChanged } from "@runelite/api/events";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { inject } from "@runelite/client/plugins/PluginInjector";
import type { WebGLOsrsRenderer } from "../../../render/WebGLOsrsRenderer";
import type { ProgramSource } from "../../../render/shaders/ShaderUtil";
import { environmentAt, environmentViewPlane } from "../../../render/render/environment";
import { isOutdoorEnvironment } from "../realweather/WeatherAtmosphere";
import { weatherFogColor, weatherOwnsSurfaceFog } from "../realweather/WeatherFogOptics";
import { WeatherSceneLighting } from "../realweather/WeatherSceneLighting";
import { HdConfig, migrateHdConfig, readHdOptions, type HdOptions } from "./HdConfig";
import type { HdColorGradeOptions } from "./HdColorGrade";
import { hdModelShadingSettings } from "./HdModelShading";
import { createHdProgram } from "./HdShader";
import { HdLights, hdLightSourceMask, writeHdPlayerLight } from "./HdLights";
import { HdLightGrid, hdLightBudgets, hdLightGridEnabled, HD_FALLBACK_LIGHTS, HD_LIGHT_GRID_HEIGHT,
    HD_LIGHT_GRID_RADIUS, HD_LIGHT_GRID_WIDTH, HD_MAX_SCENE_LIGHTS } from "./HdLightGrid";
import lighting from "./hd-lighting.glsl";
import { HdMaterials } from "./HdMaterials";
import { HdMist } from "./HdMist";
import { HdSceneInputs } from "./HdSceneInputs";
import { HdSky, HD_SKY_FLOATS, shouldReplaceHdScriptedSky } from "./HdSky";
import { writeWeatherSkyReflections } from "./HdWeatherSky";
import { resolveHdSkyArea } from "./HdSkyAreas";
import { HD_VOID_TEXTURE } from "./HdVoidMaterial";
import { resolveHdSceneCausticsLayer } from "./HdSurfaceEnvironment";
import { HdSurfaceEnvironmentTransition } from "./HdSurfaceEnvironmentTransition";
import { HdWind, hdWindMode } from "./HdWind";
import type { HdWindProfile } from "./HdWindProfiles";
import { HdSceneAreaMask } from "./HdSceneArea";
import { HdWebGLSky } from "./HdWebGLSky";
import { resolveHdLightingEnvironment, resolveHdSeason } from "./HdSeasons";
import { ProjectionType } from "../../Camera";
import { Frustum } from "../../Frustum";
import { fogSettings, hdFogBounds, resolveFogRange, resolveHdFogDensity } from "../../../render/RenderDistancePolicy";
import type {
    WebGPUSceneExtension,
    WebGPUSceneExtensionContext,
} from "../../../render/webgpu/sceneExtension";
import { createHdWebGPUExtension } from "./webgpu/HdWebGPU";

// PicoGL exposes these at runtime but omits them from its declarations.
type SceneProgram = Program & { bind(): void; uniform(name: string, value: unknown): void; samplers: Record<string, number> };
/** hd-lighting.glsl's samplers. */
const HD_SAMPLERS = ["u_hdShadowMap", "u_hdMaterials", "u_hdTextures", "u_hdDetailTextures", "u_hdLightGrid"];
const NO_LIGHT_GRID = new Float32Array(4);
const SHADOW_INTERVAL_MS = 1000 / 15;
const LIGHT_INTERVAL_MS = 1000 / 30;

export class HdPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "117 HD",
        description: "HD lighting, environments and shadows.",
        tags: ["render"],
        enabledByDefault: false,
        configKey: "hdplugin",
    };

    static config = HdConfig;

    private readonly config = inject(HdConfig);
    private readonly configManager = inject(ConfigManager);
    /** Read on config change, not per frame: the accessors go to storage. */
    private options = readHdOptions(this.config);

    private readonly renderers = new Map<WebGLOsrsRenderer, {
        programs: SceneProgram[];
        /** Whether the programs have the HD code compiled in. */
        hd: boolean;
        rebuilding: boolean;
        placeholder: Texture;
        placeholderArray: Texture;
        /** Created the first frame HD is on: nothing of HD's is allocated while it is off. */
        materials?: HdMaterials;
        shadow?: Texture;
        shadowSize?: number;
        framebuffer?: Framebuffer;
        worldShadow?: Texture;
        worldFramebuffer?: Framebuffer;
        shadowPass: boolean;
        shadowFrustum: Frustum;
        lightPositions: Float32Array;
        lightColors: Float32Array;
        playerLight: Float32Array;
        surfaceEnvironment: HdSurfaceEnvironmentTransition;
        lightCount: number;
        lightGrid?: { data: HdLightGrid; texture: Texture };
        lightGridMaxTexture: number;
        lights: HdLights;
        inputs: HdSceneInputs;
        mist: HdMist;
        sky: HdSky;
        wind: HdWind;
        areaMask: HdSceneAreaMask;
        replaceScriptedSky?: boolean;
        background: HdWebGLSky;
        weatherLighting: WeatherSceneLighting;
        weatherReflections: Float32Array;
        lastLights?: { time: number; x: number; z: number; plane: number; revision: number; limit: number; sources: number; options: Readonly<HdOptions> };
        lastShadow?: { time: number; x: number; z: number; plane: number; environment: unknown; distance: number;
            roof: number | undefined; cutawayRevision: number; mode: HdOptions["shadowMode"]; windMode: number; windProfile?: HdWindProfile;
            weatherLight?: WeatherSceneLighting["source"] };
    }>();
    private readonly shadowMatrix = mat4.create();
    private readonly inverseView = mat4.create();
    private compilingHd = false;

    // Config events only reach a started plugin: pick up changes made while HD was off.
    hdEnabled(): boolean {
        return this.isEnabled();
    }

    hdSettings(): Readonly<HdOptions> | undefined {
        return this.hdEnabled() ? this.options : undefined;
    }

    hdColorGrade(): Readonly<HdColorGradeOptions> | undefined {
        return this.hdSettings();
    }

    protected override async startUp(): Promise<void> {
        migrateHdConfig(this.configManager);
        this.options = readHdOptions(this.config);
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() === HdConfig.group) this.options = readHdOptions(this.config);
    }

    // HD code is compiled in only while HD is on: a GPU pays for it even behind u_hdEnabled
    // (through ANGLE's Direct3D 11 the branches compile flat: an Xbox fell to single-digit FPS,
    // then a GPU reset). beforeSceneRender recompiles the programs when the toggle changes.
    transformSceneProgram(source: ProgramSource): ProgramSource {
        this.compilingHd = this.hdEnabled();
        return this.compilingHd ? createHdProgram(source, lighting) : source;
    }

    sceneProgramsReady(renderer: WebGLOsrsRenderer, programs: Program[]): void {
        const mist = this.renderers.get(renderer)?.mist ?? new HdMist();
        const sky = this.renderers.get(renderer)?.sky ?? new HdSky();
        this.disposeRenderer(renderer);
        // A complete sampler is required even when its shader branch is disabled; one of each
        // kind, so a draw call holds the right texture type in every HD slot before HD is on.
        const placeholder = renderer.app.createTexture2D(new Uint8Array([255, 255, 255, 255]), 1, 1, {
            minFilter: PicoGL.NEAREST, magFilter: PicoGL.NEAREST,
        });
        const placeholderArray = renderer.app.createTextureArray(new Uint8Array([255, 255, 255, 255]), 1, 1, 1, {
            minFilter: PicoGL.NEAREST, magFilter: PicoGL.NEAREST,
        });
        // Draw calls built on the plain programs get the HD textures too, on units kept free for
        // them, so they draw once the HD programs are swapped in (see rebuildScenePrograms).
        for (const program of programs as SceneProgram[]) {
            for (const name of HD_SAMPLERS) program.samplers[name] ??= Math.max(-1, ...Object.values(program.samplers)) + 1;
        }
        this.renderers.set(renderer, {
            programs: programs as SceneProgram[], hd: this.compilingHd, rebuilding: false, placeholder, placeholderArray, shadowPass: false, shadowFrustum: new Frustum(),
            lightPositions: new Float32Array(HD_MAX_SCENE_LIGHTS * 4), lightColors: new Float32Array(HD_MAX_SCENE_LIGHTS * 4), playerLight: new Float32Array(8), lightCount: 0,
            surfaceEnvironment: new HdSurfaceEnvironmentTransition(),
            lightGridMaxTexture: renderer.gl.getParameter(PicoGL.MAX_TEXTURE_SIZE) as number,
            lights: new HdLights(), inputs: new HdSceneInputs(), mist, sky, wind: new HdWind(),
            areaMask: new HdSceneAreaMask(), background: new HdWebGLSky(), weatherLighting: new WeatherSceneLighting(),
            weatherReflections: new Float32Array(HD_SKY_FLOATS),
        });
    }

    hdAuthoredAlphaReady(renderer: WebGLOsrsRenderer, slot: number): boolean {
        const state = this.renderers.get(renderer);
        return !!(state?.hd && this.hdEnabled() &&
            state.materials?.authoredAlphaReady(slot, this.options.modelTextures));
    }

    configureSceneDrawCall(renderer: WebGLOsrsRenderer, drawCall: DrawCall): void {
        const state = this.renderers.get(renderer);
        if (!state || !state.programs.includes(drawCall.currentProgram as SceneProgram)) return;
        drawCall.texture("u_hdShadowMap", state.shadowPass ? state.placeholder : state.shadow ?? state.placeholder);
        drawCall.texture("u_hdMaterials", state.materials?.lookup ?? state.placeholder);
        drawCall.texture("u_hdTextures", state.materials?.textures ?? state.placeholderArray);
        drawCall.texture("u_hdDetailTextures", state.materials?.detailTextures ?? state.placeholderArray);
        drawCall.texture("u_hdLightGrid", state.lightGrid?.texture ?? state.placeholder);
    }

    beforeSceneRender(renderer: WebGLOsrsRenderer, drawActors: () => void): void {
        const state = this.renderers.get(renderer);
        if (!state) return;
        if (state.hd !== this.hdEnabled()) this.rebuildPrograms(renderer, state);
        // Plain programs: no HD uniforms to feed until the HD ones are swapped in.
        if (!state.hd) return;
        const uniforms = new Map<string, unknown>();
        const set = (name: string, value: unknown) => uniforms.set(name, value);
        const flush = () => {
            for (const program of state.programs) {
                program.bind();
                for (const [name, value] of uniforms) program.uniform(name, value);
            }
            uniforms.clear();
        };
        set("u_hdEnabled", this.hdEnabled());
        set("u_hdShadowPass", false);
        if (!this.hdEnabled()) {
            if (state.materials) this.releaseHdResources(state);
            flush();
            return;
        }
        state.materials ??= new HdMaterials(renderer.app, this.options.textureResolution);
        const season = resolveHdSeason(this.options);
        state.materials.update(renderer.textureIdIndexMap, this.options.anisotropicFilteringLevel, this.options.infernalCape,
            season, this.options.seasonalFoliage, this.options.textureResolution);
        set("u_hdWinterTheme", season === "WINTER");
        set("u_hdGroundOptions", [Number(this.options.groundBlending !== "OFF"),
            Number(this.options.groundBlending === "ON"), Number(this.options.recolorGroundObjects),
            Number(this.options.legacyTzHaarReskin)]);
        mat4.invert(this.inverseView, renderer.osrsClient.camera.viewMatrix);
        set("u_hdInverseView", this.inverseView);

        const [x, z] = renderer.playerPosUni;
        const plane = environmentViewPlane(renderer);
        if (state.areaMask.update(renderer, this.options.hideUnrelatedAreas, x, z, plane)) state.lastShadow = undefined;
        set("u_hdArea[0]", state.areaMask.uniforms);
        const environment = environmentAt(renderer, x, z);
        set("u_hdVoid", [Number(environment.voidShader === true), renderer.textureIdIndexMap.get(HD_VOID_TEXTURE) ?? 0, 0, 0]);
        const area = resolveHdSkyArea(renderer, x, z, plane, this.options);
        const scriptedSkybox = renderer.skyboxModel >= 0;
        const now = performance.now();
        const weatherOptions = renderer.osrsClient.isLoggedIn() ? renderer.osrsClient.clientPlugins.realWeather() : undefined;
        const weather = state.weatherLighting.update(renderer, environment, weatherOptions, now);
        state.replaceScriptedSky = scriptedSkybox && (!!weather || shouldReplaceHdScriptedSky(this.options, area));
        const drawDistance = Math.max(1, renderer.getFrameRenderDistanceTiles());
        const fogOptions = { renderDistance: drawDistance, ...fogSettings(renderer, environment.fogDepth,
            scriptedSkybox && !state.replaceScriptedSky), hd: true };
        const fog = resolveFogRange(fogOptions);
        const skyColor = renderer.skyColor ?? environment.fogColor;
        if (weather) writeWeatherSkyReflections(state.weatherReflections, weather,
            state.sky.updateLegacyLightning(this.options, Date.now(), area));
        else state.sky.update(this.options, environment, {
            now: Date.now(), perspective: renderer.osrsClient.camera.projectionType !== ProjectionType.ORTHO,
            scriptedSkybox, fogEnabled: fog.fogEnd > 0, fogHeight: fogOptions.fogHeight, fogColor: skyColor, area, position: [x, z], season,
        });
        state.surfaceEnvironment.update(environment, { now, x, z, useLighting: !this.options.disableEnvironmentalLighting ||
            area.forceLighting === true, instantTransition: area.instantTransition,
            fixedSun: weather ? false : this.options.daylightCycle === "off" ? undefined : state.sky.fixedSun });
        const direction = (weather ? state.weatherLighting.lightDirection : state.sky.lightDirection) as vec3;
        set("u_hdSky[0]", weather ? state.weatherReflections : state.sky.uniforms);
        set("u_hdLightDirection", direction);
        set("u_hdAmbient", weather ? state.weatherLighting.ambient : state.sky.ambient);
        set("u_hdDirectional", weather ? state.weatherLighting.directional : state.sky.directional);
        set("u_hdWeatherLighting", !!weather);
        writeHdPlayerLight(renderer, this.options, plane,
            this.options.playerLight && renderer.osrsClient.isLoggedIn(), state.playerLight);
        set("u_hdPlayerLight", state.playerLight.subarray(0, 4));
        set("u_hdPlayerLightParams", state.playerLight.subarray(4, 8));
        set("u_hdFogColor", weather && weatherOptions ? weatherFogColor(weather, weatherOptions, false)
            : skyColor.length === 3 ? skyColor : [skyColor[0], skyColor[1], skyColor[2]]);
        set("u_hdFog", [fog.fogDepth, fog.fogEnd, resolveHdFogDensity(fogOptions)]);
        set("u_hdFogBounds", hdFogBounds(renderer.mapManager.getGridTileBounds?.()));
        const weatherMist = isOutdoorEnvironment(environment.name, z, area) && weatherOwnsSurfaceFog(weatherOptions);
        const surfaceFog = this.options.surfaceFog && fogOptions.sceneryFog?.mode !== "off" && !weatherMist;
        const [groundFogStart, groundFogEnd, authoredGroundFogOpacity] = state.surfaceEnvironment.groundFog;
        const groundFogOpacity = surfaceFog ? authoredGroundFogOpacity : 0;
        set("u_hdGroundFog", [groundFogStart, groundFogEnd, groundFogOpacity]);
        set("u_hdGrading", [1, 1, 0.6, 0]);
        set("u_hdSpecular", 1);
        set("u_hdFastShadows", this.options.shadowMode === "FAST");
        const roofShadows = this.options.roofShadows && environment.allowRoofShadows !== false;
        set("u_hdShadowFeatures", [this.options.shadowFiltering, Number(this.options.shadowTransparency),
            Number(this.options.terrainShadows), Number(roofShadows)]);
        set("u_hdVanillaColorBanding", this.options.vanillaColorBanding);
        set("u_hdFlatShading", this.options.flatShading);
        set("u_hdShadingMode", hdModelShadingSettings(this.options));
        set("u_hdMaterialFeatures", [Number(this.options.modelTextures), Number(this.options.groundTextures),
            Number(this.options.normalMapping), Number(this.options.parallaxOcclusionMapping)]);
        set("u_hdSurfaceEnvironment[0]", state.surfaceEnvironment.surface);
        set("u_hdSceneCausticsLayer", resolveHdSceneCausticsLayer(environment,
            this.options.underwaterCaustics, state.materials.sceneCausticsLayer));
        set("u_hdWaterFeatures", [Number(this.options.underwaterCaustics), Number(this.options.waterSpecularReflections),
            Number(this.options.decoupleSkyAndWaterColor)]);
        const revision = state.inputs.update(renderer, plane, environment, this.options);
        const budget = hdLightBudgets(this.options.dynamicLights);
        const gridEnabled = budget.tile > 0 && hdLightGridEnabled(this.options.tiledLighting, state.lightGridMaxTexture);
        if (gridEnabled && !state.lightGrid) {
            const data = new HdLightGrid();
            const texture = renderer.app.createTexture2D(HD_LIGHT_GRID_WIDTH, HD_LIGHT_GRID_HEIGHT, {
                internalFormat: PicoGL.RGBA32F, type: PicoGL.FLOAT, minFilter: PicoGL.NEAREST, magFilter: PicoGL.NEAREST,
            });
            state.lightGrid = { data, texture };
            state.lastLights = undefined;
        } else if (!gridEnabled && state.lightGrid) {
            state.lightGrid.texture.delete();
            state.lightGrid = undefined;
            state.lastLights = undefined;
        }
        const lightLimit = gridEnabled ? budget.scene : budget.tile;
        const sources = hdLightSourceMask(this.options);
        const lastLights = state.lastLights;
        if (!lastLights || now - lastLights.time >= LIGHT_INTERVAL_MS ||
            Math.abs(x - lastLights.x) >= 1 || Math.abs(z - lastLights.z) >= 1 || plane !== lastLights.plane ||
            revision !== lastLights.revision || lightLimit !== lastLights.limit || sources !== lastLights.sources || this.options !== lastLights.options) {
            state.lightCount = lightLimit === 0 || sources === 0 ? 0 : state.lights.collect(renderer, state.lightPositions,
                state.lightColors, Date.now(), revision, this.options, now, lightLimit, gridEnabled ? HD_LIGHT_GRID_RADIUS : 16, plane);
            if (state.lightGrid) {
                const { data, texture } = state.lightGrid;
                data.update(x, z, budget.tile, state.lightCount, state.lightPositions, state.lightColors);
                if (state.lightCount > 0) texture.data(data.pixels);
            }
            state.lastLights = { time: now, x, z, plane, revision, limit: lightLimit, sources, options: this.options };
        }
        set("u_hdMist", state.mist.uniform(x, z, state.inputs.groundAt, now, groundFogOpacity, revision));
        set("u_hdLightGridInfo", state.lightGrid?.data.info ?? NO_LIGHT_GRID);
        set("u_hdLightCount", Math.min(state.lightCount, HD_FALLBACK_LIGHTS));
        set("u_hdLightPositions[0]", state.lightPositions.subarray(0, HD_FALLBACK_LIGHTS * 4));
        set("u_hdLightColors[0]", state.lightColors.subarray(0, HD_FALLBACK_LIGHTS * 4));
        const shadowMode = this.options.shadowMode;
        const shadowSize = shadowMode === "OFF" ? 0 : Math.min(this.options.shadowResolution,
            Number(renderer.gl.getParameter(renderer.gl.MAX_TEXTURE_SIZE)) || this.options.shadowResolution);
        if (state.shadowSize !== shadowSize) {
            this.freeShadowMaps(state);
            state.shadowSize = shadowSize;
        }
        set("u_hdShadowStrength", shadowSize ? 0.5 : 0);
        const shadowDistance = Math.min(this.options.shadowDistance, drawDistance);
        const roof = roofShadows ? 3 : renderer.roofPlaneLimit;
        const cutawayRevision = roofShadows ? 0 : renderer.roofCutaway.revision;
        const previous = state.lastShadow;
        const windMode = hdWindMode(this.options);
        const windProfile = resolveHdLightingEnvironment(environment, season,
            this.options.disableEnvironmentalLighting, area.forceLighting).wind;
        // Cache the expensive world pass, but never cache moving actor shadows.
        // Keep the previous projection with its world depth between updates.
        const reuseWorldShadow = previous && now - previous.time < SHADOW_INTERVAL_MS &&
            Math.abs(x - previous.x) < 2 && Math.abs(z - previous.z) < 2 &&
            plane === previous.plane && environment === previous.environment &&
            shadowDistance === previous.distance && roof === previous.roof && shadowMode === previous.mode &&
            cutawayRevision === previous.cutawayRevision && windMode === previous.windMode && windProfile === previous.windProfile &&
            state.weatherLighting.source === previous.weatherLight;
        if (!shadowSize || !reuseWorldShadow) state.wind.update(renderer, this.options, now, windProfile, area.instantTransition, plane);
        set("u_hdWind", state.wind.params);
        set("u_hdWindActors[0]", state.wind.actors);
        if (!shadowSize) {
            flush();
            return;
        }

        if (!state.shadow) {
            state.shadow = renderer.app.createTexture2D(shadowSize, shadowSize, {
                internalFormat: PicoGL.DEPTH_COMPONENT24, type: PicoGL.UNSIGNED_INT,
                minFilter: PicoGL.NEAREST, magFilter: PicoGL.NEAREST,
                wrapS: PicoGL.CLAMP_TO_EDGE, wrapT: PicoGL.CLAMP_TO_EDGE,
            });
            state.framebuffer = renderer.app.createFramebuffer().depthTarget(state.shadow);
            state.worldShadow = renderer.app.createTexture2D(shadowSize, shadowSize, {
                internalFormat: PicoGL.DEPTH_COMPONENT24, type: PicoGL.UNSIGNED_INT,
                minFilter: PicoGL.NEAREST, magFilter: PicoGL.NEAREST,
                wrapS: PicoGL.CLAMP_TO_EDGE, wrapT: PicoGL.CLAMP_TO_EDGE,
            });
            state.worldFramebuffer = renderer.app.createFramebuffer().depthTarget(state.worldShadow);
        }
        if (!reuseWorldShadow) {
            const target = vec3.fromValues(x, renderer.sampleHeightAtExactPlane(x, z, plane), z);
            const eye = vec3.scaleAndAdd(vec3.create(), target, direction, 100);
            const view = mat4.lookAt(mat4.create(), eye, target, Math.abs(direction[1]) > 0.99 ? [0, 0, 1] : [0, -1, 0]);
            const extent = shadowDistance;
            mat4.multiply(this.shadowMatrix, mat4.ortho(mat4.create(), -extent, extent, -extent, extent, 1, 220), view);
            // Snap the light projection to texels to keep stationary surfaces stable.
            for (const component of [12, 13]) {
                this.shadowMatrix[component] = Math.round(this.shadowMatrix[component] * shadowSize / 2) * 2 / shadowSize;
            }
            set("u_hdShadowMatrix", this.shadowMatrix);
            state.shadowFrustum.setPlanes(this.shadowMatrix);
        }

        const viewport = renderer.gl.getParameter(PicoGL.VIEWPORT) as Int32Array;
        const scissor = renderer.gl.isEnabled(PicoGL.SCISSOR_TEST);
        const blend = renderer.gl.isEnabled(PicoGL.BLEND);
        const framebuffer = renderer.shouldUseDirectTextureScenePass() ? renderer.textureFramebuffer! : renderer.framebuffer!;
        state.shadowPass = true;
        const previousShadowFrustum = renderer.hdShadowFrustum;
        renderer.hdShadowFrustum = state.shadowFrustum;
        set("u_hdShadowPass", true);
        try {
            flush();
            renderer.app.viewport(0, 0, shadowSize, shadowSize).disable(PicoGL.SCISSOR_TEST).disable(PicoGL.BLEND).depthMask(true);
            if (!reuseWorldShadow) {
                renderer.app.drawFramebuffer(state.worldFramebuffer!);
                renderer.gl.drawBuffers([PicoGL.NONE]);
                renderer.gl.clear(PicoGL.DEPTH_BUFFER_BIT);
                renderer.renderOpaquePass();
                renderer.renderTransparentPass();
                state.lastShadow = { time: now, x, z, plane, environment, distance: shadowDistance,
                    roof, cutawayRevision, mode: shadowMode, windMode, windProfile, weatherLight: state.weatherLighting.source };
            }
            // Reset actor depth every frame so an old pose cannot shadow the
            // current pose. A native depth blit keeps world geometry cached.
            renderer.app.readFramebuffer(state.worldFramebuffer!).drawFramebuffer(state.framebuffer!);
            renderer.gl.drawBuffers([PicoGL.NONE]);
            renderer.app.blitFramebuffer(PicoGL.DEPTH_BUFFER_BIT, { filter: PicoGL.NEAREST });
            renderer.app.defaultReadFramebuffer();
            drawActors();
        } finally {
            state.shadowPass = false;
            renderer.hdShadowFrustum = previousShadowFrustum;
            set("u_hdShadowPass", false);
            flush();
            renderer.app.defaultReadFramebuffer();
            renderer.app.drawFramebuffer(framebuffer);
            renderer.app.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
            if (scissor) renderer.app.enable(PicoGL.SCISSOR_TEST);
            if (blend) renderer.app.enable(PicoGL.BLEND);
        }
    }

    private rebuildPrograms(renderer: WebGLOsrsRenderer, state: { hd: boolean; rebuilding: boolean }): void {
        if (state.rebuilding) return;
        state.rebuilding = true;
        const hd = this.hdEnabled();
        renderer.rebuildScenePrograms().then(() => {
            state.hd = hd;
            state.rebuilding = false;
        // A failed compile stays rebuilding: retrying each frame would only fail again.
        }, (error) => console.error("117 HD: scene shader rebuild failed", error));
    }

    /** The WebGPU backend's equivalent of the hooks above: see ./webgpu/HdWebGPU.ts. */
    createWebGPUSceneExtension(context: WebGPUSceneExtensionContext): WebGPUSceneExtension | undefined {
        return createHdWebGPUExtension(() => this.hdEnabled(), () => this.options, context);
    }

    drawSceneBackground(renderer: WebGLOsrsRenderer): boolean {
        const state = this.renderers.get(renderer);
        if (!this.hdEnabled() || !state?.hd) return false;
        if (state.weatherLighting.source) return true;
        if (state.sky.enabled && state.background.draw(renderer, this.inverseView, state.sky.uniforms)) return true;
        return !!state.replaceScriptedSky;
    }

    private freeShadowMaps(state: NonNullable<ReturnType<HdPlugin["renderers"]["get"]>>): void {
        state.framebuffer?.delete();
        state.shadow?.delete();
        state.worldFramebuffer?.delete();
        state.worldShadow?.delete();
        state.framebuffer = state.shadow = state.worldFramebuffer = state.worldShadow = undefined;
        state.lastShadow = undefined;
    }

    private releaseHdResources(state: NonNullable<ReturnType<HdPlugin["renderers"]["get"]>>): void {
        this.freeShadowMaps(state);
        state.materials?.dispose();
        state.materials = undefined;
        state.lightGrid?.texture.delete();
        state.lightGrid = undefined;
        state.lastLights = undefined;
        state.inputs.dispose();
        state.lights.dispose();
        state.background.dispose();
        state.surfaceEnvironment.reset();
    }

    disposeRenderer(renderer: WebGLOsrsRenderer): void {
        const state = this.renderers.get(renderer);
        if (!state) return;
        this.releaseHdResources(state);
        state.placeholder.delete();
        state.placeholderArray.delete();
        this.renderers.delete(renderer);
    }
}
