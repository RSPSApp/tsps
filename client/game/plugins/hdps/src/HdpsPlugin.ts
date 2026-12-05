import type { Program, Texture, DrawCall } from "picogl";
import type { ConfigChanged, WidgetLoaded } from "../../../../runelite/api/events";
import { Plugin, type PluginDescriptor } from "../../../../runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "../../../../runelite/client/plugins/PluginInjector";
import { openConfiguration } from "../../../../runelite/client/plugins/config/configurationRequests";
import type { OsrsClient } from "../../../OsrsClient";
import type { CosmeticNpc, ScenerySettings, ScenerySettingsPolicy } from "../../ScenePresentation";
import { HdpsLoginScreen } from "./HdpsLoginScreen";
import { selectHdpsLoginNpcPoses, type HdpsLoginNpcAssets } from "./HdpsLoginNpcPoses";
import { parseHdpsLoginScenes, type HdpsLoginTrack } from "./HdpsLoginCamera";
import { ConfigManager } from "../../../../runelite/client/config/ConfigManager";
import type { WebGLOsrsRenderer } from "../../../../render/WebGLOsrsRenderer";
import type { ProgramSource } from "../../../../render/shaders/ShaderUtil";
import type { WebGPUSceneExtensionContext } from "../../../../render/webgpu/sceneExtension";
import { EXCLUDED_NPC_IDLES, EXCLUDED_SEQUENCES } from "../../animationsmoothing/exclusions";
import { HDPS_RENDER_DISTANCE_RANGE, HdpsConfig, migrateHdpsInterfaceChoice, migrateHdpsModelChoices, percent, type HdpsOptions } from "./HdpsConfig";
import { bindHdpsConfigAvailability, notifyHdpsConfigAvailability } from "./HdpsConfigAvailability";
import { HDPS_UNIFORM_FLOATS, writeHdpsFrame } from "./HdpsFrame";
import { createHdpsProgram } from "./HdpsShader";
import { HdpsWebGPUExtension } from "./HdpsWebGPU";
import type { LoadedCache } from "../../../Caches";
import type { VisualAssetBundle } from "../../../../common/cache/VisualAssetBundle";
import { selectHdpsAssets } from "./HdpsAssets";
import { HdpsUiTheme, selectHdpsUiTheme } from "./HdpsUiTheme";
import { hdpsCacheOffer, hdpsCacheReady } from "./HdpsCacheOffer";
import { HdpsWelcomeScreen } from "./HdpsWelcomeScreen";
import type { HdpsUiAssets } from "./HdpsUiThemeData";
import { hdpsMaterialColor, hdpsMaterialColors, HDPS_MATERIAL_LAYERS, HDPS_MATERIAL_ROWS, type HdpsMaterialColor } from "./HdpsMaterials";
import { hdpsSkyColor, setHdpsEnvironmentSource } from "./HdpsEnvironment";
import { resolveHdpsWater, type HdpsWaterData } from "./HdpsWaterData";
import { HdpsGlWaterResources } from "./HdpsWaterResources";
import { pluginAssetStore, type ResolvedPluginAssets } from "../../assets/PluginAssetStore";
import { mountPluginCache } from "../../assets/mountPluginCache";
import { openPluginCaches, type PluginCacheMount } from "../../../../rs/cache/PluginCacheMount";
import type { WebGPURenderer } from "../../../../render/webgpu/WebGPURenderer";
import { HdpsSkyResources } from "./HdpsSkyResources";
import { HdpsSkyFrameState, type HdpsSkyRenderFrame } from "./HdpsSkyFrame";
import { HdpsSkyWebGL } from "./HdpsSkyWebGL";
import { getWaterColumnTexture } from "../../../../render/water/WaterColumnTextures";
import { getTerrainShadowTexture } from "../../../../render/TerrainShadowTextures";
import { HdpsNativeMapSource } from "./HdpsPointLights";
import { HdpsGlPointLights } from "./HdpsPointLightResources";
import type { TextureLoader } from "../../../../rs/texture/TextureLoader";
import { createTextureArray } from "../../../../picogl/PicoTexture";
import { buildHdpsTextureAtlas, HDPS_TEXTURE_SIZE } from "./HdpsTextureAtlas";

type SceneProgram = Program & { bind(): void; uniform(name: string, value: unknown): void; samplers: Record<string, number> };
type FilteredTexture = Texture & { bind(unit: number): void };
type HdpsBundle = VisualAssetBundle & HdpsLoginNpcAssets & HdpsUiAssets;
type HdpsPack = { identity: string; bundle: HdpsBundle; mount: PluginCacheMount; tracks?: HdpsLoginTrack[] };
type RendererState = { programs: SceneProgram[]; compiled: boolean; rebuilding: boolean; failed: boolean; colors: Texture;
    water: HdpsGlWaterResources; emptyPointLightTiles: Texture; pointLights?: HdpsGlPointLights; materialKey?: number;
    sky?: HdpsSkyWebGL; skyFailed?: boolean; filteredTextures: FilteredTexture;
    filteredTextureLayers?: ReadonlyMap<number, number>; materialLoader?: TextureLoader; materialRevision?: number };

/** Browser rendering port. Native HDOS replacement models/animations require a separate mapping. */
export class HdpsPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "HDPS",
        assetPackId: "hdps",
        get assetPack() { return hdpsCacheOffer(); },
        assetsReady: hdpsCacheReady,
        requiresAssets: true,
        description: "HDPS graphics, animations and interface styles in the browser.",
        tags: ["render", "animation", "hdps"],
        enabledByDefault: false,
        configKey: "hdpsplugin",
        conflicts: ["117 HD"],
    };
    static config = HdpsConfig;
    private readonly config = inject(HdpsConfig);
    private readonly loginClient = inject<OsrsClient>(CLIENT_TOKEN);
    private readonly loginScreen = new HdpsLoginScreen(this.loginClient, () => openConfiguration(HdpsPlugin));
    private readonly welcomeScreen = new HdpsWelcomeScreen(this.loginClient, () => this.isEnabled() && this.config.appearance() === "2010");
    private readonly configManager = inject(ConfigManager);
    private options = this.readOptions();
    private readonly renderers = new Map<WebGLOsrsRenderer, RendererState>();
    private readonly frame = new Float32Array(HDPS_UNIFORM_FLOATS);
    private compiling = false;
    private readonly ui = new HdpsUiTheme(id => this.loginClient.varManager?.getVarbit(id));
    private readonly widgetByUid = (uid: number) => this.loginClient.widgetManager?.getWidgetByUid(uid);
    private assetPack?: HdpsPack;
    private readonly themeIds = new Set<string>(["osrs"]);
    private stopAssetSubscription?: () => void;
    private assetCache?: LoadedCache;
    private assetSignal?: AbortSignal;
    private assetGeneration = 0;
    private selectedAssets?: VisualAssetBundle;
    private assetRefreshRequested = false;
    private assetRefreshTask?: Promise<void>;
    private materialColors: HdpsMaterialColor[] = [];
    private materialRevision = 0;
    private water?: HdpsWaterData;
    private pointLightSource?: HdpsNativeMapSource;
    private pointLightIdentity?: string;
    private skyResources?: HdpsSkyResources;
    private readonly skyFrameState = new HdpsSkyFrameState();
    private readonly gpuExtensions = new Set<HdpsWebGPUExtension>();

    protected override async startUp(): Promise<void> {
        migrateHdpsModelChoices(this.configManager);
        migrateHdpsInterfaceChoice(this.configManager);
        bindHdpsConfigAvailability(() => ({
            webgpu: this.loginClient.renderer?.type === "webgpu",
            externalFog: !!this.loginClient.clientPlugins?.scenerySettings()?.fog && this.loginClient.editorRenderDistance === undefined,
            assets: !!this.assetPack,
            themes: this.themeIds,
        }));
        this.stopAssetSubscription = pluginAssetStore.subscribe("hdps", () => { void this.requestAssetRefresh(); });
        this.options = this.readOptions(); void this.updateInterface(); this.updateLoginScreen();
        const cache = this.loginClient.loadedCache;
        if (cache && (!this.assetCache || !this.assetSignal || this.assetSignal.aborted)) {
            this.assetCache = cache;
            this.assetSignal = new AbortController().signal;
        }
        await this.requestAssetRefresh();
    }
    protected override async shutDown(): Promise<void> {
        this.assetGeneration++;
        this.stopAssetSubscription?.();
        this.stopAssetSubscription = undefined;
        bindHdpsConfigAvailability();
        for (const state of this.renderers.values()) { state.sky?.dispose(); state.sky = undefined; state.skyFailed = false; }
        for (const extension of this.gpuExtensions) {
            extension.releaseSky();
            extension.releasePostProcessing();
        }
        this.skyFrameState.reset();
        this.clearCacheAssets(this.assetCache);
        await this.requestAssetRefresh();
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() === HdpsConfig.group) {
            const key = event.getKey();
            this.options = this.readOptions();
            if (key.startsWith("sky")) {
                for (const state of this.renderers.values()) { state.sky?.dispose(); state.sky = undefined; state.skyFailed = false; }
                for (const extension of this.gpuExtensions) extension.releaseSky();
            }
            if (key === "appearance") void this.updateInterface();
            if (key === "loginScreen") this.updateLoginScreen();
            if (["npcModels", "playerModels", "worldModels", "itemIcons", "textures", "terrain", "replacementAnimations"].includes(key)) {
                void this.requestAssetRefresh();
            }
        } else if (event.getGroup() === "distantworld" || event.getGroup() === "gpu") notifyHdpsConfigAvailability();
    }

    /** Coalesce fast setting changes and never let an older rebuild finish last. */
    private requestAssetRefresh(): Promise<void> {
        if (!this.assetCache || !this.assetSignal || this.assetSignal.aborted) return Promise.resolve();
        this.assetRefreshRequested = true;
        if (this.assetRefreshTask) return this.assetRefreshTask;
        const task = Promise.resolve().then(async () => {
            try {
                while (this.assetRefreshRequested && this.assetCache && this.assetSignal && !this.assetSignal.aborted) {
                    this.assetRefreshRequested = false;
                    try {
                        await this.prepareCache(this.assetCache, this.assetSignal);
                        await this.loginClient.refreshVisualAssets();
                    } catch (error) {
                        console.error("HDPS: could not apply the selected visual styles", error);
                    }
                }
            } finally {
                this.assetRefreshTask = undefined;
            }
        });
        this.assetRefreshTask = task;
        return task;
    }

    private readOptions(): HdpsOptions {
        const c = this.config;
        return { sky: c.sky(), skyOverride: c.skyOverride(), skyId: c.skyId(), skyForceDark: c.skyForceDark(),
            water: c.water(), lighting: c.lighting(), fog: c.fog(), ambient: percent(c.ambient(), 200),
            diffuse: percent(c.diffuse(), 200), reverseDiffuse: percent(c.reverseDiffuse(), 100),
            fogDensity: percent(c.fogDensity(), 100), bloom: c.bloom(),
            smoothAnimations: c.smoothAnimations(), smoothScenery: c.smoothScenery() };
    }

    onGameStateChanged(): void {
        if (this.loginClient.isLoggedIn()) this.loginScreen.restoreCamera();
        this.welcomeScreen.sync();
    }

    onWidgetLoaded(event: WidgetLoaded): void {
        if (event.getGroupId() === this.loginClient.widgetManager?.rootInterface) this.welcomeScreen.sync();
    }
    cosmeticNpcs(): readonly CosmeticNpc[] { return this.isEnabled() ? this.loginScreen.cosmeticNpcs() : []; }

    hdEnabled(): boolean { return this.isEnabled(); }
    scenerySettingsPolicy(): ScenerySettingsPolicy | undefined {
        return this.isEnabled() ? { owner: "HDPS", mode: "shared", renderer: true } : undefined;
    }
    scenerySettings(): ScenerySettings | undefined {
        if (!this.isEnabled() || !this.config.customRenderDistance() ||
            !this.loginClient.isLoggedIn() || this.loginClient.editorRenderDistance !== undefined) return undefined;
        const requested = this.config.renderDistance();
        if (!Number.isFinite(requested)) return undefined;
        const { min, max } = HDPS_RENDER_DISTANCE_RANGE;
        const drawDistance = Math.max(min, Math.min(max, Math.round(requested)));
        return { drawDistance, detailDistance: Math.min(drawDistance, 48), fallback: true };
    }
    underwaterEnabled(): boolean { return this.isEnabled() && this.options.water !== false && !!this.water; }
    sceneSkyColor(): readonly [number, number, number] | undefined { return this.isEnabled() ? hdpsSkyColor(this.assetCache) : undefined; }

    async prepareCache(cache: LoadedCache, signal: AbortSignal): Promise<void> {
        if (signal.aborted) return;
        this.assetCache = cache;
        this.assetSignal = signal;
        if (!this.isEnabled()) return;
        const generation = this.assetGeneration;
        const isCurrent = () => !signal.aborted && this.assetCache === cache && this.assetSignal === signal &&
            this.assetGeneration === generation && this.isEnabled();
        try {
            const assets = await pluginAssetStore.current("hdps");
            if (!isCurrent()) return;
            if (!assets) {
                this.clearCacheAssets(cache);
                return;
            }
            if (this.assetPack?.identity !== assets.sha256) {
                const pack = await this.loadAssetPack(cache, assets, signal);
                if (!isCurrent()) return;
                this.assetPack = pack;
                this.themeIds.clear();
                this.themeIds.add("osrs"); // The host's OSRS appearance needs no replacement sprites.
                for (const theme of pack.bundle.uiThemes ?? []) this.themeIds.add(theme.id);
            }
            const { bundle, mount, tracks } = this.assetPack;
            this.checkAssetTarget(cache, bundle);
            (cache.pluginCaches ??= new Map()).set("hdps", mount);
            const selected: VisualAssetBundle & HdpsUiAssets = selectHdpsAssets(bundle, { npcModels: this.config.npcModels(), playerModels: this.config.playerModels(),
                worldModels: this.config.worldModels(), itemIcons: this.config.itemIcons(), textures: this.config.textures(),
                animations: this.config.replacementAnimations(), terrain: this.config.terrain() });
            delete selected.sprites;
            delete selected.uiThemes;
            const nativeCaches = openPluginCaches(cache.pluginCaches);
            cache.visualAssets = selected.models.length || selected.textures.length || selected.sequences.length ||
                selected.underlays?.length || selected.overlays?.length || selected.objects?.length || selected.kits?.length ||
                selected.npcs?.length || selected.items?.length || selected.environments?.length || selected.sky ? selected : undefined;
            this.selectedAssets = cache.visualAssets;
            this.materialColors = selected.textures.map(texture => hdpsMaterialColor(texture, bundle.source.sha256));
            const readNativeFile = nativeCaches?.readFile;
            if (nativeCaches && this.pointLightIdentity !== assets.sha256) {
                this.pointLightSource = new HdpsNativeMapSource(nativeCaches);
                this.pointLightIdentity = assets.sha256;
            }
            const mapSource = this.pointLightSource;
            setHdpsEnvironmentSource(cache, mapSource && (region => mapSource.environment(region)));
            try { this.water = selected.water ? resolveHdpsWater(selected.water, readNativeFile) : undefined; }
            catch (error) { this.water = undefined; console.error("HDPS: native water resources could not be loaded", error); }
            this.skyResources = selected.sky ? new HdpsSkyResources(selected.sky, readNativeFile) : undefined;
            this.loginScreen.setSource(readNativeFile, signal, assets.sha256, tracks,
                nativeCaches && (() => nativeCaches.readNamedFile("hdps", 10, "npc_spawns", 0)),
                selectHdpsLoginNpcPoses(bundle.titleNpcPoses, selected));
            const titleReady = this.updateLoginScreen();
            const welcomeReady = this.welcomeScreen.setSource(readNativeFile, assets.sha256, signal, bundle.textures);
            this.skyFrameState.reset();
            for (const state of this.renderers.values()) { state.sky?.dispose(); state.sky = undefined; state.skyFailed = false; }
            for (const extension of this.gpuExtensions) extension.releaseSky();
            this.materialRevision++;
            this.updateInterface();
            notifyHdpsConfigAvailability();
            await Promise.all([titleReady, welcomeReady]);
            console.info(`HDPS: loaded ${selected.models.length} models, ${selected.sequences.length} animations and ${selected.textures.length} textures from ${bundle.source.name}`);
        } catch (error) {
            if (isCurrent()) console.error("HDPS: local assets could not be loaded", error);
        }
    }

    private async loadAssetPack(cache: LoadedCache, assets: ResolvedPluginAssets, signal: AbortSignal): Promise<HdpsPack> {
        const translations = assets.manifest.files.find(file => file.path === "translations.json.gz");
        if (!translations) throw new Error("This HDPS asset release has no translation manifest");
        const bytes = await pluginAssetStore.readRange(assets, translations.path, 0, translations.size);
        const stream = new Response(bytes as Uint8Array<ArrayBuffer>).body!.pipeThrough(new DecompressionStream("gzip"));
        const bundle: HdpsBundle = await new Response(stream).json();
        this.checkAssetTarget(cache, bundle);
        const loginScenes = assets.manifest.files.find(file => file.path === "login-scenes.json");
        let tracks: HdpsLoginTrack[] | undefined;
        if (loginScenes) {
            try {
                if (loginScenes.size > 1024 * 1024) throw new Error("Desktop login scene data exceeds 1 MiB");
                const bytes = await pluginAssetStore.readRange(assets, loginScenes.path, 0, loginScenes.size);
                tracks = parseHdpsLoginScenes(new TextDecoder().decode(bytes));
            } catch (error) {
                if (!signal.aborted) console.warn("HDPS: using cache login tracks", error);
            }
        }
        const mount = await mountPluginCache(pluginAssetStore, assets, { signal });
        return { identity: assets.sha256, bundle, mount, tracks };
    }

    private checkAssetTarget(cache: LoadedCache, bundle: HdpsBundle): void {
        if (bundle.format !== 1 || bundle.target.game !== cache.info.game ||
            bundle.target.revision !== cache.info.revision || bundle.target.cacheName !== cache.info.name) {
            throw new Error("The HDPS asset pack targets a different OSRS cache");
        }
    }

    private clearCacheAssets(cache?: LoadedCache): void {
        this.loginScreen.dispose();
        this.welcomeScreen.clear();
        this.clearInterface();
        if (!this.assetPack && !cache?.pluginCaches?.has("hdps")) return;
        if (cache && cache.visualAssets === this.selectedAssets) cache.visualAssets = undefined;
        cache?.pluginCaches?.delete("hdps");
        this.selectedAssets = this.assetPack = this.pointLightSource = this.pointLightIdentity = undefined;
        this.themeIds.clear();
        this.water = this.skyResources = undefined;
        if (cache) setHdpsEnvironmentSource(cache);
        this.materialColors = [];
        this.materialRevision++;
        this.skyFrameState.reset();
        notifyHdpsConfigAvailability();
    }

    private updateLoginScreen(): Promise<void> | undefined {
        return this.loginScreen.update(this.isEnabled() && this.config.loginScreen());
    }

    private clearInterface(): void {
        if (!this.ui.appearance) return;
        this.ui.clear();
        this.loginClient.widgetManager?.invalidateAll();
    }

    private updateInterface(): void {
        this.welcomeScreen.sync();
        if (!this.isEnabled() || this.config.appearance() !== "2010") {
            this.clearInterface();
            return;
        }
        if (!this.assetPack) return;
        this.ui.apply(selectHdpsUiTheme(this.assetPack.bundle, "2010"));
        this.loginClient.widgetManager?.invalidateAll();
    }

    widgetAppearance() { return this.isEnabled() ? this.ui.appearance : undefined; }

    onScriptFinished(script: number): void {
        this.welcomeScreen.sync();
        const widgets = this.loginClient.widgetManager;
        if (this.isEnabled() && widgets && this.ui.appearance?.onScriptFinished(
            script, this.widgetByUid, this.loginClient.cs2Vm?.activeWidget,
        )) widgets.invalidateAll();
    }

    transformSceneProgram(source: ProgramSource): ProgramSource {
        this.compiling = this.isEnabled();
        return this.compiling ? createHdpsProgram(source) : source;
    }

    transparentWorldDepthWrite(): boolean | undefined {
        return this.isEnabled() ? false : undefined;
    }

    sceneProgramsReady(renderer: WebGLOsrsRenderer, programs: Program[]): void {
        this.disposeRenderer(renderer);
        const gl = renderer.gl;
        const colors = renderer.app.createTexture2D(hdpsMaterialColors(this.materialColors, renderer.textureIdIndexMap), HDPS_MATERIAL_LAYERS, HDPS_MATERIAL_ROWS, {
            internalFormat: gl.RGBA32F, type: gl.FLOAT, minFilter: gl.NEAREST, magFilter: gl.NEAREST,
        });
        let water: HdpsGlWaterResources;
        try { water = new HdpsGlWaterResources(renderer.app, gl, this.water); }
        catch (error) { colors.delete(); throw error; }
        // Shader rebuilds preserve sampler units. Bind complete textures even before HDPS
        // is enabled or its asset pack supplies the native materials and point lights.
        let emptyPointLightTiles: Texture;
        try {
            emptyPointLightTiles = renderer.app.createTexture2D(new Uint16Array(4), 1, 1, {
                internalFormat: gl.RGBA16UI, type: gl.UNSIGNED_SHORT, minFilter: gl.NEAREST, magFilter: gl.NEAREST,
            });
        } catch (error) { colors.delete(); water.dispose(); throw error; }
        let filteredTextures: FilteredTexture;
        try {
            filteredTextures = createTextureArray(renderer.app, new Uint8Array(4), 1, 1, 1, {
                internalFormat: gl.RGBA8, minFilter: gl.LINEAR_MIPMAP_LINEAR, magFilter: gl.LINEAR,
            }) as FilteredTexture;
        } catch (error) { emptyPointLightTiles.delete(); colors.delete(); water.dispose(); throw error; }
        for (const program of programs as SceneProgram[]) {
            for (const name of ["u_hdpsMaterialColors", "u_hdpsWaterColumns", "u_hdpsWaterWaves", "u_hdpsWaterfall",
                "u_hdpsFluidNoise", "u_hdpsPointLightTiles", "u_hdpsPointLightData", "u_hdpsFilteredTextures"]) {
                program.samplers[name] ??= Math.max(-1, ...Object.values(program.samplers)) + 1;
            }
        }
        this.renderers.set(renderer, { programs: programs as SceneProgram[], compiled: this.compiling, rebuilding: false,
            failed: false, colors, water, emptyPointLightTiles, filteredTextures });
    }

    configureSceneDrawCall(renderer: WebGLOsrsRenderer, drawCall: DrawCall): void {
        const state = this.renderers.get(renderer);
        if (state?.programs.includes(drawCall.currentProgram as SceneProgram)) {
            drawCall.texture("u_hdpsMaterialColors", state.colors);
            drawCall.texture("u_hdpsWaterColumns", getWaterColumnTexture(drawCall) ?? state.colors);
            if ((drawCall.currentProgram as SceneProgram).samplers.u_hdpsTerrainShadow !== undefined) {
                const shadow = getTerrainShadowTexture(drawCall);
                drawCall.texture("u_hdpsTerrainShadow", shadow ?? state.colors);
                drawCall.uniform("u_hdpsTerrainShadowEnabled", !!shadow && this.options.lighting);
            }
            drawCall.texture("u_hdpsWaterWaves", state.water.waves);
            drawCall.texture("u_hdpsWaterfall", state.water.waterfall);
            drawCall.texture("u_hdpsFluidNoise", state.water.noise);
            drawCall.texture("u_hdpsFilteredTextures", state.filteredTextures);
            drawCall.texture("u_hdpsPointLightTiles", state.pointLights?.tiles ?? state.emptyPointLightTiles);
            drawCall.texture("u_hdpsPointLightData", state.pointLights?.data ?? state.colors);
        }
    }

    beforeSceneRender(renderer: WebGLOsrsRenderer): void {
        const state = this.renderers.get(renderer);
        if (!state) return;
        if (state.compiled !== this.isEnabled() && !state.rebuilding && !state.failed) {
            state.rebuilding = true;
            const compiled = this.isEnabled();
            renderer.rebuildScenePrograms().then(() => {
                state.compiled = compiled;
                state.rebuilding = false;
            }, error => {
                state.rebuilding = false;
                state.failed = true;
                console.error("HDPS: scene shader rebuild failed", error);
            });
        }
        if (!state.compiled) return;
        state.water.update(this.water);
        let lightsEnabled = false;
        if (this.isEnabled() && this.options.lighting && this.pointLightSource) {
            state.pointLights ??= new HdpsGlPointLights(renderer.app, renderer.gl);
            lightsEnabled = state.pointLights.update(this.pointLightSource, renderer);
        }
        let materialKey = this.materialRevision;
        for (const row of this.materialColors) materialKey = (Math.imul(materialKey, 31) + (renderer.textureIdIndexMap.get(row.id) ?? 0)) | 0;
        const loader = renderer.osrsClient.textureLoader;
        const materialsChanged = state.materialRevision !== this.materialRevision || state.materialLoader !== loader ||
            state.materialKey !== materialKey;
        if (materialsChanged) {
            const gl = renderer.gl;
            const capacity = gl.getParameter?.(gl.MAX_ARRAY_TEXTURE_LAYERS) ?? HDPS_MATERIAL_LAYERS;
            const rows = this.materialColors.filter(row => renderer.textureIdIndexMap.has(row.id));
            const atlas = buildHdpsTextureAtlas(rows, loader, capacity);
            const size = atlas.layers.size ? HDPS_TEXTURE_SIZE : 1;
            state.filteredTextures.resize(size, size, Math.max(1, atlas.layers.size));
            state.filteredTextures.bind(0);
            atlas.levels.forEach((level, mipLevel) => {
                const width = size >> mipLevel;
                // Array layer count stays constant at every level. PicoGL's 3D uploader halves it.
                gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, mipLevel, 0, 0, 0, width, width, atlas.layers.size,
                    gl.RGBA, gl.UNSIGNED_BYTE, level);
            });
            state.filteredTextureLayers = atlas.layers;
            state.materialRevision = this.materialRevision;
            state.materialLoader = loader;
            state.colors.data(hdpsMaterialColors(this.materialColors, renderer.textureIdIndexMap, state.filteredTextureLayers));
            state.materialKey = materialKey;
        }
        writeHdpsFrame(renderer, this.options, renderer.getFrameRenderDistanceTiles(), this.frame);
        for (const program of state.programs) {
            program.bind();
            program.uniform("u_hdEnabled", this.isEnabled());
            program.uniform("u_hdpsWaterEnabled", this.options.water !== false && !!this.water);
            program.uniform("u_hdpsPointLightsEnabled", lightsEnabled);
            if (state.pointLights) program.uniform("u_hdpsPointLightOrigin", state.pointLights.grid.origin);
            program.uniform("u_hdInverseView", this.frame.subarray(0, 16));
            program.uniform("u_hdpsCamera", this.frame.subarray(16, 19));
            program.uniform("u_hdpsSun", this.frame.subarray(20, 23));
            program.uniform("u_hdpsAmbient", this.frame.subarray(24, 27));
            program.uniform("u_hdpsDiffuse", this.frame.subarray(28, 31));
            program.uniform("u_hdpsNegative", this.frame.subarray(32, 35));
            program.uniform("u_hdFogColor", this.frame.subarray(36, 39));
            program.uniform("u_hdpsControls", this.frame.subarray(40, 44));
            program.uniform("u_hdpsFogRange", this.frame.subarray(44, 46));
        }
    }

    disposeRenderer(renderer: WebGLOsrsRenderer): void {
        const state = this.renderers.get(renderer);
        state?.colors.delete(); state?.water.dispose(); state?.pointLights?.dispose(); state?.sky?.dispose();
        state?.emptyPointLightTiles.delete(); state?.filteredTextures.delete();
        this.renderers.delete(renderer);
    }

    private skyFrame(renderer: WebGLOsrsRenderer | WebGPURenderer): HdpsSkyRenderFrame {
        return this.skyFrameState.get(renderer, this.skyResources, { enabled: this.options.sky !== false,
            override: this.options.skyOverride === true, overrideId: this.options.skyId ?? 51, forceInDark: this.options.skyForceDark === true });
    }

    drawSceneBackground(renderer: WebGLOsrsRenderer): boolean {
        if (!this.isEnabled()) return false;
        const state = this.renderers.get(renderer);
        if (!state || state.skyFailed) return false;
        const frame = this.skyFrame(renderer);
        if (!frame.handled || !frame.resources || frame.environment.skybox?.id === -1) {
            state.sky?.dispose(); state.sky = undefined;
            return frame.handled;
        }
        try {
            state.sky ??= new HdpsSkyWebGL(renderer.app, renderer.gl);
            return state.sky.draw(frame.resources, renderer.osrsClient.camera, frame.environment, frame.options, performance.now() / 1000);
        } catch (error) {
            state.sky?.dispose(); state.sky = undefined; state.skyFailed = true;
            console.error("HDPS: native sky draw failed", error);
            return false;
        }
    }

    createWebGPUSceneExtension(context: WebGPUSceneExtensionContext): HdpsWebGPUExtension {
        const extension = new HdpsWebGPUExtension(() => this.isEnabled() && !!this.assetPack, () => this.options, context, () => this.materialColors,
            () => this.water, renderer => this.skyFrame(renderer), () => this.gpuExtensions.delete(extension), () => this.pointLightSource);
        this.gpuExtensions.add(extension);
        return extension;
    }

    objectSettings(): { smoothLocAnimations: boolean; smoothLocAnimationSteps: number } | undefined {
        return this.isEnabled() ? { smoothLocAnimations: this.options.smoothScenery, smoothLocAnimationSteps: 4 } : undefined;
    }
    smoothsPlayer(seqId: number): boolean {
        return this.isEnabled() && this.options.smoothAnimations && !EXCLUDED_SEQUENCES.has(seqId);
    }
    smoothsNpcs(): boolean { return this.isEnabled() && this.options.smoothAnimations; }
    smoothsNpc(npcTypeId: number, seqId: number, action: boolean): boolean {
        return this.isEnabled() && this.options.smoothAnimations && !EXCLUDED_SEQUENCES.has(seqId) &&
            (action || !EXCLUDED_NPC_IDLES.has(npcTypeId));
    }
    smoothsGraphics(): boolean { return this.isEnabled() && this.options.smoothAnimations; }
}
