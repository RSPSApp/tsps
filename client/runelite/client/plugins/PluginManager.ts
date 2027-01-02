import type { WorldClientProfile } from "../../../network/serverConnection/contentApi";
import { PluginChanged, ProfileChanged } from "../../api/events";
import type { ConfigGroupDescriptor } from "../config/ConfigItem";
import { ConfigManager, HUB_STATE_GROUP } from "../config/ConfigManager";
import { EventBus } from "../eventbus/EventBus";
import { Scheduler } from "../task/Scheduler";
import { ClientToolbar } from "../ui/ClientToolbar";
import { TooltipManager, tooltipManager } from "../ui/overlay/tooltip/TooltipManager";
import { type Plugin, type PluginClass, type PluginDescriptor, pluginKey } from "./Plugin";
import { PluginInjector } from "./PluginInjector";

export type PluginState = "enabled" | "disabled" | "loading" | "failed";

function enabledGroup(pluginClass: PluginClass): string {
    return pluginClass.load ? HUB_STATE_GROUP : "runelite";
}

/**
 * Start means startUp() then event registration. Stop reverses it.
 */
export class PluginManager {
    private readonly byKey = new Map<string, PluginClass>();
    private readonly plugins = new Map<PluginClass, Plugin>();
    private readonly pluginClasses = new Map<Plugin, PluginClass>();
    private readonly enabled = new Map<PluginClass, boolean>();
    private readonly failures = new Map<PluginClass, string>();
    private readonly lifecycleVersions = new Map<PluginClass, number>();
    private readonly downloads = new Map<PluginClass, Promise<PluginClass>>();
    private readonly loading = new Set<PluginClass>();
    private readonly implementations = new Map<PluginClass, PluginClass>();
    private readonly loaded = new Set<PluginClass>();
    private readonly listeners = new Set<() => void>();
    private readonly injector: PluginInjector;
    readonly scheduler = new Scheduler();

    constructor(
        private readonly eventBus: EventBus,
        private readonly configManager: ConfigManager,
    ) {
        this.injector = new PluginInjector(configManager);
        this.injector
            .provide(PluginManager, this)
            .provide(ConfigManager, configManager)
            .provide(EventBus, eventBus)
            .provide(ClientToolbar, new ClientToolbar())
            .provide(TooltipManager, tooltipManager);
    }

    getInjector(): PluginInjector {
        return this.injector;
    }

    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** Constructs every core plugin; enabled ones are started. */
    loadCorePlugins(classes: ReadonlyArray<PluginClass>): void {
        for (const pluginClass of classes) {
            if (this.plugins.has(pluginClass)) continue;
            const plugin = this.injector.runWith(() => new pluginClass());
            this.plugins.set(pluginClass, plugin);
            this.pluginClasses.set(plugin, pluginClass);
            this.byKey.set(this.keyOf(pluginClass), pluginClass);
            const enabled = this.readEnabled(pluginClass);
            this.enabled.set(pluginClass, enabled);
            plugin.setEnabledState(enabled);
        }
        for (const pluginClass of classes) {
            if (this.enabled.get(pluginClass)) {
                void this.startClass(pluginClass);
            }
        }
    }

    private world?: WorldClientProfile;
    private worldActive = false;

    get worldProfile(): WorldClientProfile | undefined { return this.world; }

    requiredBy(entry: PluginClass): string | undefined {
        const listing = this.implementations.get(entry) ?? entry;
        return this.worldActive && listing.hubId && this.world?.required.includes(listing.hubId) ? this.world.name : undefined;
    }

    setWorldProfile(profile: WorldClientProfile | undefined): void {
        if (!profile && !this.world) return;
        const previous = this.world;
        this.world = profile;
        if (!this.worldActive && profile) {
            for (const entry of this.getPluginClasses()) {
                if (entry.hubId && profile.required.includes(entry.hubId) && entry.load && !entry.implementation) {
                    // Login reuses this promise or retries a failed prefetch.
                    void this.download(entry).catch(() => {});
                }
            }
        }
        if (this.worldActive) this.syncWorldPlugins(previous);
        else this.notify();
    }

    setWorldActive(active: boolean): void {
        if (this.worldActive === active) return;
        this.worldActive = active;
        if (this.world) this.syncWorldPlugins(this.world);
    }

    private syncWorldPlugins(previous?: WorldClientProfile): void {
        for (const entry of this.getPluginClasses()) {
            if (!entry.hubId || !(previous?.required.includes(entry.hubId) || this.requiredBy(entry))) continue;
            // Recompute against the current personal profile, including a saved removal.
            if (this.switching) continue;
            void this.applyEnabled(entry, this.readEnabled(entry), false);
            // One another plugin stopped is still switched on, so that did nothing for it.
            const plugin = this.plugins.get(entry);
            if (plugin && !this.loading.has(entry) && this.requiredBy(entry)) void this.startPlugin(plugin);
        }
        this.notify();
    }

    // An explicit off preference keeps an installed plugin in the list across sessions.
    isInstalled(pluginClass: PluginClass): boolean {
        if (this.requiredBy(pluginClass)) return true;
        const saved = this.configManager.getHubState(this.keyOf(pluginClass));
        return saved === undefined ? pluginClass.installedByDefault === true : saved !== "removed";
    }

    private download(pluginClass: PluginClass): Promise<PluginClass> {
        let download = this.downloads.get(pluginClass);
        if (!download) {
            download = pluginClass.load!().then(implementation => {
                pluginClass.config = implementation.config;
                return implementation;
            }).catch(error => {
                this.downloads.delete(pluginClass);
                throw error;
            });
            this.downloads.set(pluginClass, download);
        }
        return download;
    }

    async loadSettings(pluginClass: PluginClass): Promise<boolean> {
        if (!pluginClass.config && pluginClass.load && pluginClass.hasConfig) {
            try {
                await this.download(pluginClass);
                this.failures.delete(pluginClass);
            } catch {
                this.failures.set(pluginClass, "Settings could not load. Try again.");
                this.notify();
            }
        }
        return !!pluginClass.config;
    }

    async install(pluginClass: PluginClass): Promise<void> {
        if (!pluginClass.load || this.isInstalled(pluginClass) || this.loading.has(pluginClass)) return;
        this.loading.add(pluginClass);
        this.failures.delete(pluginClass);
        this.notify();
        try {
            await this.download(pluginClass);
            this.configManager.setConfiguration(enabledGroup(pluginClass), this.keyOf(pluginClass), false);
        } catch (error) {
            this.failures.set(pluginClass, "Download failed. Try again or reload the client.");
            console.error("Plugin download failed", error);
        } finally {
            this.loading.delete(pluginClass);
            this.notify();
        }
    }

    async remove(pluginClass: PluginClass): Promise<void> {
        if (!pluginClass.load || this.requiredBy(pluginClass) || !this.isInstalled(pluginClass)) return;
        await this.setPluginEnabled(pluginClass, false);
        // Clearing the key would restore the old switch or starter default.
        this.configManager.setConfiguration(HUB_STATE_GROUP, this.keyOf(pluginClass), "removed");
        this.notify();
    }

    needsReload(pluginClass: PluginClass): boolean {
        return !!pluginClass.requiresRendererInit && this.isEnabled(pluginClass) &&
            !this.loaded.has(pluginClass) && !this.loading.has(pluginClass) && !this.failures.has(pluginClass);
    }

    private switching = false;

    async switchProfile(id: string): Promise<void> {
        if (id === this.configManager.profiles.active) return;
        if (this.switching || this.loading.size) throw new Error("Wait for plugins to finish loading.");
        this.switching = true;
        const plugins = this.getPluginClasses().filter(p => p.load || (!p.descriptor.hidden && p.descriptor.toggleable !== false));
        try {
            // Let plugins flush pending edits to the old profile before changing the storage prefix.
            await Promise.all(plugins.map(p => this.applyEnabled(p, false, false)));
            this.failures.clear();
            this.configManager.switchProfile(id);
        } finally {
            this.switching = false;
            await Promise.all(plugins.map(p => this.applyEnabled(p, this.readEnabled(p), false)));
            this.notify();
        }
        // Now that they run again, so that they receive it.
        this.eventBus.post(new ProfileChanged());
    }

    async setPluginEnabled(pluginOrClass: Plugin | PluginClass, enabled: boolean): Promise<void> {
        const pluginClass = this.toClass(pluginOrClass);
        if (!pluginClass) return;
        if (this.requiredBy(pluginClass) || (!enabled && pluginClass.descriptor.toggleable === false)) return;
        await this.applyEnabled(pluginClass, enabled, true);
    }

    private async applyEnabled(pluginClass: PluginClass, enabled: boolean, persist: boolean): Promise<void> {
        const current = this.enabled.get(pluginClass) ?? false;
        if (current === enabled && !(enabled && this.failures.has(pluginClass))) return;
        this.enabled.set(pluginClass, enabled);
        if (persist) this.configManager.setConfiguration(enabledGroup(pluginClass), this.keyOf(pluginClass), String(enabled));
        const plugin = this.plugins.get(pluginClass);
        if (plugin) plugin.setEnabledState(enabled);
        this.notify();
        if (this.needsReload(pluginClass)) return;
        const operation = enabled ? this.startClass(pluginClass) : this.stopClass(pluginClass);
        const version = this.lifecycleVersions.get(pluginClass);
        await operation;
        if (this.lifecycleVersions.get(pluginClass) !== version || this.enabled.get(pluginClass) !== enabled) return;
        this.eventBus.post(new PluginChanged(this.plugins.get(pluginClass) as Plugin, enabled));
        this.notify();
    }

    isEnabled(pluginOrClass: Plugin | PluginClass): boolean {
        const pluginClass = this.toClass(pluginOrClass);
        return pluginClass ? (this.enabled.get(pluginClass) ?? false) : false;
    }

    /** Whether it is switched on in the plugin list. */
    isPluginEnabled(plugin: Plugin): boolean {
        return this.isEnabled(plugin);
    }

    /** Whether it has started. */
    isPluginActive(plugin: Plugin): boolean {
        return plugin.isStarted();
    }

    getState(pluginOrClass: Plugin | PluginClass): PluginState {
        const pluginClass = this.toClass(pluginOrClass);
        if (!pluginClass) return "disabled";
        if (this.failures.has(pluginClass)) return "failed";
        if (this.loading.has(pluginClass)) return "loading";
        return this.isEnabled(pluginClass) ? "enabled" : "disabled";
    }

    getFailure(pluginClass: PluginClass): string | undefined {
        return this.failures.get(pluginClass);
    }

    getPlugin<T extends Plugin>(pluginClass: PluginClass<T>): T | undefined {
        return this.plugins.get(this.implementations.get(pluginClass) ?? pluginClass) as T | undefined;
    }

    getPluginByKey<T extends Plugin>(key: string): T | undefined {
        const entry = this.byKey.get(key);
        return entry && this.loaded.has(entry) ? this.plugins.get(entry) as T : undefined;
    }

    getPluginClass(plugin: Plugin): PluginClass | undefined {
        return this.pluginClasses.get(plugin);
    }

    getDescriptor(pluginOrClass: Plugin | PluginClass): PluginDescriptor {
        const pluginClass = this.toClass(pluginOrClass);
        return pluginClass ? pluginClass.descriptor : { name: "" };
    }

    getConfigDescriptor(pluginOrClass: Plugin | PluginClass): ConfigGroupDescriptor | undefined {
        return this.toClass(pluginOrClass)?.config;
    }

    getPlugins(): ReadonlyArray<Plugin> {
        return [...this.plugins.values()];
    }

    getPluginClasses(): ReadonlyArray<PluginClass> {
        return [...this.plugins.keys()];
    }

    getEnabledPlugins(): ReadonlyArray<Plugin> {
        return this.getPluginClasses()
            .filter((pluginClass) => this.enabled.get(pluginClass))
            .map((pluginClass) => this.plugins.get(pluginClass) as Plugin);
    }

    /** Starts one that is switched on but isn't running. Resolves to whether it did, and unlike RuneLite's not before it has. */
    async startPlugin(plugin: Plugin): Promise<boolean> {
        const pluginClass = this.toClass(plugin);
        if (!pluginClass || plugin.isStarted() || !this.isEnabled(pluginClass) || this.needsReload(pluginClass)) return false;
        const operation = this.startClass(pluginClass);
        const version = this.lifecycleVersions.get(pluginClass);
        await operation;
        // A download replaces the plugin.
        const running = this.plugins.get(pluginClass);
        if (!running?.isStarted()) return false;
        if (this.lifecycleVersions.get(pluginClass) === version) this.eventBus.post(new PluginChanged(running, true));
        return true;
    }

    /** Stops it until it is started or switched on again; it stays switched on in the plugin list. Resolves to whether it did: not when it wasn't running, or has to. */
    async stopPlugin(plugin: Plugin): Promise<boolean> {
        const pluginClass = this.toClass(plugin);
        if (!pluginClass || !plugin.isStarted() || this.requiredBy(pluginClass) || pluginClass.descriptor.toggleable === false) return false;
        const operation = this.stopClass(pluginClass);
        const version = this.lifecycleVersions.get(pluginClass);
        await operation;
        this.notify();
        if (this.lifecycleVersions.get(pluginClass) === version) this.eventBus.post(new PluginChanged(plugin, false));
        return true;
    }

    keyOf(pluginOrClass: Plugin | PluginClass): string {
        const pluginClass = this.toClass(pluginOrClass);
        if (!pluginClass) return "";
        return pluginKey(pluginClass);
    }

    private async startClass(pluginClass: PluginClass): Promise<void> {
        let plugin = this.plugins.get(pluginClass);
        if (!plugin || plugin.isStarted()) return;
        const version = (this.lifecycleVersions.get(pluginClass) ?? 0) + 1;
        this.lifecycleVersions.set(pluginClass, version);
        try {
            if (pluginClass.load && !this.loaded.has(pluginClass)) {
                this.loading.add(pluginClass);
                this.failures.delete(pluginClass);
                this.notify();
                const implementation = pluginClass.implementation ?? await this.download(pluginClass);
                if (this.lifecycleVersions.get(pluginClass) !== version || !this.isEnabled(pluginClass)) return;
                const previous = plugin;
                plugin = this.injector.runWith(() => new implementation());
                plugin.setEnabledState(true);
                this.plugins.set(pluginClass, plugin);
                this.implementations.set(implementation, pluginClass);
                this.pluginClasses.delete(previous);
                this.pluginClasses.set(plugin, pluginClass);
                this.loaded.add(pluginClass);
            }
            await plugin.start();
            if (this.lifecycleVersions.get(pluginClass) !== version || !plugin.isStarted() || !this.isEnabled(pluginClass)) return;
            this.scheduler.register(plugin);
            this.eventBus.register(plugin);
            this.failures.delete(pluginClass);
        } catch (error) {
            if (this.lifecycleVersions.get(pluginClass) !== version) return;
            try {
                await plugin.stop();
            } catch (stopError) {
                console.error(`[PluginManager] ${pluginClass.descriptor.name} cleanup failed`, stopError);
            }
            if (this.lifecycleVersions.get(pluginClass) !== version) return;
            this.failures.set(
                pluginClass,
                error instanceof Error ? error.message : String(error),
            );
            console.error(`[PluginManager] ${pluginClass.descriptor.name} failed to start`, error);
        } finally {
            if (this.lifecycleVersions.get(pluginClass) === version) {
                this.loading.delete(pluginClass);
            }
        }
        this.notify();
    }

    private async stopClass(pluginClass: PluginClass): Promise<void> {
        this.lifecycleVersions.set(pluginClass, (this.lifecycleVersions.get(pluginClass) ?? 0) + 1);
        this.loading.delete(pluginClass);
        this.failures.delete(pluginClass);
        const plugin = this.plugins.get(pluginClass);
        if (!plugin || !plugin.isStarted()) return;
        this.scheduler.unregister(plugin);
        this.eventBus.unregister(plugin);
        try {
            await plugin.stop();
        } catch (error) {
            console.error(`[PluginManager] ${pluginClass.descriptor.name} failed to stop`, error);
        }
    }

    private readEnabled(pluginClass: PluginClass): boolean {
        if (this.requiredBy(pluginClass) || pluginClass.descriptor.toggleable === false) return true;
        const key = this.keyOf(pluginClass);
        const stored = pluginClass.load ? this.configManager.getHubState(key) : this.configManager.getConfiguration("runelite", key);
        if (stored === undefined) return pluginClass.descriptor.enabledByDefault ?? true;
        return stored === "true";
    }

    private toClass(pluginOrClass: Plugin | PluginClass): PluginClass | undefined {
        return typeof pluginOrClass === "function"
            ? this.implementations.get(pluginOrClass) ?? pluginOrClass
            : this.pluginClasses.get(pluginOrClass);
    }

    private notify(): void {
        for (const listener of this.listeners) {
            try {
                listener();
            } catch (error) {
                console.error("[PluginManager] listener failed", error);
            }
        }
    }
}
