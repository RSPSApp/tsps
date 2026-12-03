import type { ConfigChanged, GameStateChanged } from "@runelite/api/events";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { openConfiguration } from "@runelite/client/plugins/config/configurationRequests";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { ClientToolbar } from "@runelite/client/ui/ClientToolbar";
import { NavigationButton } from "@runelite/client/ui/NavigationButton";
import { imageIcon } from "@runelite/client/ui/runeliteImages";
import { createElement, type ReactNode } from "react";
import type { OsrsRendererType } from "../../GameRenderers";
import type { OsrsClient } from "../../OsrsClient";
import type { WebGLOsrsRenderer } from "../../../render/WebGLOsrsRenderer";

import { WeatherAudio } from "./WeatherAudio";
import type { AtmosphereFrame } from "./WeatherAtmosphere";
import { readWeatherOptions, WeatherConfig, type WeatherOptions } from "./WeatherConfig";
import { WeatherPanel } from "./WeatherPanel";
import { clearWeatherFrame } from "./WeatherSceneLighting";
import { WeatherWebGL } from "./webgl/WeatherWebGL";

type WeatherSetting = keyof typeof WeatherConfig.items;
const STALE_FRAME_MS = 2500;

export class RealWeatherPlugin extends Plugin {
    static override descriptor: PluginDescriptor = {
        name: "Real Weather",
        description: "Regional weather, changing daylight, wet terrain, snow cover and interactive ground mist.",
        tags: ["weather", "rain", "snow", "fog", "day", "night"],
        enabledByDefault: false,
        configKey: "realweatherplugin",
    };
    static override config = WeatherConfig;

    private readonly configManager = inject(ConfigManager);
    private readonly pluginManager = inject(PluginManager);
    private readonly toolbar = inject(ClientToolbar);
    private readonly client = inject<OsrsClient>(CLIENT_TOKEN);
    private readonly config = this.configManager.getConfig(WeatherConfig);
    private readonly audio = new WeatherAudio();
    private options = readWeatherOptions(this.config);
    private webgl?: { renderer: WebGLOsrsRenderer; weather: WeatherWebGL };
    private frame?: AtmosphereFrame;
    private frameRenderer?: OsrsRendererType;
    private frameTime = -Infinity;
    private navigation?: NavigationButton;

    protected override async startUp(): Promise<void> {
        this.options = readWeatherOptions(this.config);
        this.navigation ??= NavigationButton.builder()
            .tooltip("Real Weather")
            .icon(imageIcon(`${process.env.PUBLIC_URL || ""}/gameframe317/compass.png`))
            .priority(6)
            .onClick(() => openConfiguration(RealWeatherPlugin))
            .build();
        this.toolbar.addNavigation(this.navigation);
    }

    protected override async shutDown(): Promise<void> {
        this.audio.stop();
        if (this.client.renderer) clearWeatherFrame(this.client.renderer);
        this.webgl?.weather.dispose();
        this.webgl = undefined;
        this.frame = undefined;
        if (this.navigation) this.toolbar.removeNavigation(this.navigation);
    }

    onGameStateChanged(_event: GameStateChanged): void {
        // The world still renders while map loading or reconnecting.
        if (this.client.isLoggedIn()) return;
        this.audio.stop();
        if (this.client.renderer) clearWeatherFrame(this.client.renderer);
        this.frame = undefined;
        if (this.webgl) this.disposeRenderer(this.webgl.renderer);
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() !== WeatherConfig.group) return;
        this.options = readWeatherOptions(this.config);
        if (!this.options.weather || !this.options.weatherAudio) this.audio.stop();
    }

    realWeather(): WeatherOptions | undefined {
        return this.isStarted() ? this.options : undefined;
    }

    reportRealWeatherFrame(frame: AtmosphereFrame, renderer: OsrsRendererType): void {
        if (!this.isStarted()) return;
        this.frame = frame;
        this.frameRenderer = renderer;
        this.frameTime = performance.now();
        if (this.options.weather && this.options.weatherAudio) {
            this.audio.update(this.client.soundEffectSystem, frame, this.frameTime);
        }
    }

    writeWeatherWind(data: Float32Array, offset: number, renderer: OsrsRendererType): void {
        const frame = this.frame;
        if (!this.isStarted() || !this.options.weather || !frame?.surface ||
            this.frameRenderer !== renderer || performance.now() - this.frameTime >= STALE_FRAME_MS) return;
        const force = Math.min(1.25, frame.windSpeed / 14) * (this.options.reducedEffects ? 0.5 : 1);
        data[offset] = frame.windDirection[0] * force;
        data[offset + 1] = frame.windDirection[1] * force;
        data[offset + 2] = frame.windTravel;
        data[offset + 3] = frame.gust;
    }

    override renderConfigurationPanel(): ReactNode {
        return createElement(WeatherPanel, { plugin: this });
    }

    subscribePanel(listener: () => void): () => void {
        const unsubscribeConfig = this.configManager.addListener(event => {
            if (event.getGroup() === WeatherConfig.group) listener();
        });
        const unsubscribeManager = this.pluginManager.subscribe(listener);
        const interval = window.setInterval(listener, 500);
        return () => {
            unsubscribeConfig();
            unsubscribeManager();
            window.clearInterval(interval);
        };
    }

    getPanelState() {
        const enabled = this.isEnabled();
        const renderer = this.client.renderer?.type;
        const loggedIn = this.client.isLoggedIn();
        const recent = renderer === this.frameRenderer && performance.now() - this.frameTime < STALE_FRAME_MS;
        const frame = enabled && loggedIn && recent ? this.frame : undefined;
        return {
            enabled,
            loggedIn,
            renderer,
            frame,
            options: this.isStarted() ? this.options : readWeatherOptions(this.config),
            failed: this.pluginManager.getState(this) === "failed",
        };
    }

    async toggleWeather(enabled: boolean): Promise<void> {
        await this.pluginManager.setPluginEnabled(this, enabled);
    }

    setWeatherSetting<K extends WeatherSetting>(key: K, value: WeatherOptions[K]): void {
        this.configManager.setConfigValue(WeatherConfig, key, value);
    }

    afterSceneRender(renderer: WebGLOsrsRenderer): void {
        const options = this.realWeather();
        if (!options || !renderer.osrsClient.isLoggedIn()) return;
        if (this.webgl?.renderer !== renderer) {
            this.webgl?.weather.dispose();
            this.webgl = { renderer, weather: new WeatherWebGL(renderer) };
        }
        this.webgl.weather.draw(options);
    }

    disposeRenderer(renderer: WebGLOsrsRenderer): void {
        if (this.webgl?.renderer !== renderer) return;
        this.webgl.weather.dispose();
        this.webgl = undefined;
        clearWeatherFrame(renderer);
        if (this.client.renderer === renderer) this.frame = undefined;
    }
}
