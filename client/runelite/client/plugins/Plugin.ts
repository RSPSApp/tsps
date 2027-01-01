import type { Schedule } from "../task/Schedule";
import type { ClientPlugin } from "../../../game/plugins/ClientPluginManager";
import type { ReactNode } from "react";
import type { MenuActionData } from "../../../ui/menu/menuEvents";
import type { MenuOptionClicked, ScriptPreFired } from "@runelite/api/events";
import type { ConfigGroupDescriptor } from "../config/ConfigItem";
import { inject } from "./PluginInjector";
import { PluginManager } from "./PluginManager";

export interface PluginDescriptor {
    name: string;
    description?: string;
    tags?: string[];
    enabledByDefault?: boolean;
    /** False for always-on settings plugins: the hub hides the switch and ignores stored false. */
    toggleable?: boolean;
    hidden?: boolean;
    developerPlugin?: boolean;
    conflicts?: string[];
    loadWhenOutdated?: boolean;
    /**
     * Stable storage key (RuneLite stores `runelite.<classname-lowercase>`).
     * Defaults to a slug of `name`; minified class names are not stable, so
     * ported plugins set this explicitly.
     */
    configKey?: string;
}

/** The plugin's storage key: its `configKey`, else its name's letters and digits. */
export function pluginKey(plugin: Plugin | PluginClass): string {
    const { configKey, name } = (typeof plugin === "function" ? plugin : plugin.constructor as PluginClass).descriptor;
    return configKey ?? name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export type PluginClass<T extends Plugin = Plugin> = (new () => T) & {
    descriptor: PluginDescriptor;
    /** Config group this plugin owns, for the generated settings panel. */
    config?: ConfigGroupDescriptor;
    /** A saved, enabled plugin can be ready before the renderer starts. */
    implementation?: PluginClass<T>;
    hubId?: string;
    installedByDefault?: boolean;
    hasConfig?: boolean;
    /** The renderer must see this implementation when it creates graphics pipelines. */
    requiresRendererInit?: boolean;
    load?: () => Promise<PluginClass<T>>;
};

/**
 * RuneLite-shaped plugin base. Subclasses override `startUp`/`shutDown` and
 * declare `static descriptor`. A plugin may also implement any of our engine's
 * `ClientPlugin` hooks; enabled plugins are handed to `ClientPluginManager`.
 */
export abstract class Plugin {
    static descriptor: PluginDescriptor = { name: "" };
    static config?: ConfigGroupDescriptor;
    /** Methods to run at an interval while the plugin is on, by name. */
    static schedule?: Record<string, Schedule>;

    private started = false;
    private pluginEnabled: boolean;

    constructor() {
        this.pluginEnabled = (this.constructor as PluginClass).descriptor.enabledByDefault ?? true;
    }

    async start(): Promise<void> {
        if (this.started) return;
        this.started = true;
        await this.startUp();
    }

    async stop(): Promise<void> {
        if (!this.started) return;
        this.started = false;
        await this.shutDown();
    }

    isStarted(): boolean {
        return this.started;
    }

    /** Hub enabled state (a stopped plugin can still be "enabled"). */
    isEnabled(): boolean {
        return this.pluginEnabled;
    }

    setEnabledState(enabled: boolean): void {
        this.pluginEnabled = enabled;
    }

    /** Routes a runtime enable/disable through the manager when one exists. */
    protected async setPluginEnabled(enabled: boolean): Promise<void> {
        try {
            await inject(PluginManager).setPluginEnabled(this, enabled);
        } catch {
            this.setEnabledState(enabled);
        }
    }

    getName(): string {
        return (this.constructor as PluginClass).descriptor.name;
    }

    resetConfiguration(): void {}

    /** Optional controls inside the plugin hub's standard settings view. */
    renderConfigurationPanel(): ReactNode { return undefined; }

    protected async startUp(): Promise<void> {}

    protected async shutDown(): Promise<void> {}
}

// Merge the engine hook interface into Plugin so hooks can be called on the
// base type, while subclasses only declare the ones they implement.
export interface Plugin extends ClientPlugin {
    /** The hook, or the ScriptPreFired event when `static subscribe` lists it: the class declares the one it wants. */
    onScriptPreFired?(script: number | ScriptPreFired, ...hookOnly: any[]): void;
    /** The hook, which returns true to consume the click, or the event. */
    onMenuOptionClicked?(click: MenuActionData | MenuOptionClicked): any;
}
