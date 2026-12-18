import { useEffect, useReducer, useRef, useState } from "react";

import type { PluginClass } from "@runelite/client/plugins/Plugin";
import type { PluginManager } from "@runelite/client/plugins/PluginManager";
import type { ConfigManager } from "@runelite/client/config/ConfigManager";
import { RuneLiteConfig } from "@runelite/client/config/RuneLiteConfig";
import revision from "../../../../game/plugins/hub-revision.json";
import catalogue from "../../../../game/plugins/hub-catalogue.json";
import { PluginConfigView } from "./PluginConfigView";
import { PluginListItem } from "./PluginListItem";
import { comparePlugins, getPinnedPlugins, setPluginPinned } from "./pinnedPlugins";
import { runeliteImage } from "@runelite/client/ui/runeliteImages";
import { onConfigurationRequest, takePendingConfiguration } from "@runelite/client/plugins/config/configurationRequests";

/** The client's own settings row, pinned above the plugins (RuneLite's "RuneLite" entry). */
const CLIENT_NAME = "RSPS.app";
const HUB_URL = `https://raw.githubusercontent.com/RSPSApp/tsps-client-plugins/${revision}`;
const MISSING_ICON = `${HUB_URL}/missingicon.png`;

const hubDetails = new Map(catalogue.plugins.map(plugin => [plugin.configKey, plugin]));
const hubTags = [...new Set(catalogue.plugins.flatMap(plugin => plugin.tags))].sort();

type View = { kind: "list" } | { kind: "client" } | { kind: "plugin"; pluginClass: PluginClass };

function matches(pluginClass: PluginClass, needle: string): boolean {
    if (!needle) return true;
    const { name, description, tags, configKey } = pluginClass.descriptor;
    const details = configKey ? hubDetails.get(configKey) : undefined;
    return [name, description, details?.author, ...(tags ?? []), ...(details?.keywords ?? [])]
        .join(" ").toLowerCase().includes(needle);
}

/**
 * The plugin hub (RuneLite's PluginListPanel): a search field, then every listed plugin with a
 * pin star, an on/off switch and, where it has settings, a cog that opens them as their own
 * view. Pinned plugins come first.
 */
export function PluginListPanel({
    pluginManager,
    configManager,
}: {
    pluginManager: PluginManager;
    configManager: ConfigManager;
}): JSX.Element {
    const [, forceUpdate] = useReducer((version: number) => version + 1, 0);
    useEffect(() => pluginManager.subscribe(forceUpdate), [pluginManager]);
    useEffect(
        () =>
            configManager.addListener((event) => {
                if (event.getGroup() === RuneLiteConfig.group) forceUpdate();
            }),
        [configManager],
    );
    const [search, setSearch] = useState("");
    const [hubSearch, setHubSearch] = useState("");
    const [hubTag, setHubTag] = useState("");
    const [installedOnly, setInstalledOnly] = useState(false);
    const hub = useRef<HTMLDialogElement>(null);
    const [view, setView] = useState<View>(() => {
        const requested = takePendingConfiguration();
        return requested ? { kind: "plugin", pluginClass: requested } : { kind: "list" };
    });
    useEffect(() => onConfigurationRequest((pluginClass) => {
        takePendingConfiguration();
        setView({ kind: "plugin", pluginClass });
    }), []);
    const back = (): void => setView({ kind: "list" });

    if (view.kind === "client") {
        return (
            <PluginConfigView
                name={CLIENT_NAME}
                descriptor={RuneLiteConfig}
                configManager={configManager}
                onBack={back}
            />
        );
    }
    if (view.kind === "plugin" && view.pluginClass.config) {
        const { pluginClass } = view;
        const plugin = pluginManager.getPlugin(pluginClass);
        return (
            <PluginConfigView
                name={pluginClass.descriptor.name}
                description={pluginClass.descriptor.description}
                enabled={pluginManager.isEnabled(pluginClass)}
                onToggle={
                    pluginClass.descriptor.toggleable === false
                        ? undefined
                        : (enabled) => void pluginManager.setPluginEnabled(pluginClass, enabled)
                }
                descriptor={pluginClass.config!}
                configManager={configManager}
                onBack={back}
                onReset={() => plugin?.resetConfiguration()}
            >
                {plugin?.renderConfigurationPanel()}
            </PluginConfigView>
        );
    }

    const needle = search.trim().toLowerCase();
    const pinned = getPinnedPlugins(configManager);
    const classes = pluginManager.getPluginClasses();
    const pluginClasses = classes
        .filter((pluginClass) => !pluginClass.descriptor.hidden && matches(pluginClass, needle)
            && (pluginClass.load ? pluginManager.isInstalled(pluginClass) : !installedOnly))
        .sort((a, b) =>
            comparePlugins(
                { name: a.descriptor.name, pinned: pinned.has(a.descriptor.name) },
                { name: b.descriptor.name, pinned: pinned.has(b.descriptor.name) },
                needle,
            ),
        );
    const hubNeedle = hubSearch.trim().toLowerCase();
    const listings = classes.filter(entry => entry.load && !entry.descriptor.hidden
        && (!hubTag || entry.descriptor.tags?.includes(hubTag))
        && matches(entry, hubNeedle))
        .sort((a, b) => a.descriptor.name.localeCompare(b.descriptor.name));
    const showClientRow = !installedOnly && (!needle || CLIENT_NAME.toLowerCase().includes(needle));

    return (
        <div className="rl-plugin-list">
            {/* RuneLite's IconTextField: a search icon, the text, and a clear button. */}
            <div className="rl-plugin-search-bar">
                <label className="rl-plugin-search">
                    <img
                        className="rl-plugin-search-icon"
                        src={runeliteImage("search.png")}
                        alt=""
                        width={24}
                        height={24}
                    />
                    <input
                        type="search"
                        value={search}
                        aria-label="Search plugins"
                        onChange={(event) => setSearch(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Escape" && search) {
                                event.stopPropagation();
                                setSearch("");
                            }
                        }}
                    />
                    {search ? (
                        <button
                            type="button"
                            className="rl-plugin-search-clear"
                            aria-label="Clear search"
                            onClick={() => setSearch("")}
                        >
                            ×
                        </button>
                    ) : null}
                </label>
            </div>
            <div className="rl-plugin-filters">
                <select aria-label="Filter plugins" value={installedOnly ? "installed" : "all"}
                    onChange={event => setInstalledOnly(event.target.value === "installed")}>
                    <option value="all">All plugins</option>
                    <option value="installed">Installed</option>
                </select>
                <button type="button" className="rl-sidebar-text-button" aria-haspopup="dialog"
                    onClick={() => { setHubSearch(""); setHubTag(""); hub.current?.showModal(); }}>Plugin hub</button>
            </div>
            <dialog ref={hub} className="rl-hub" aria-labelledby="rl-hub-title"
                onKeyDown={event => event.stopPropagation()}>
                <header>
                    <h2 id="rl-hub-title">Plugin hub</h2>
                    <button type="button" aria-label="Close plugin hub" onClick={() => hub.current?.close()}>×</button>
                </header>
                <p>Install plugins here, then turn them on in Configuration.</p>
                <div className="rl-hub-filters">
                    <input type="search" aria-label="Search plugin hub" placeholder="Search plugin hub"
                        value={hubSearch} onChange={event => setHubSearch(event.target.value)} />
                    <select aria-label="Plugin tag" value={hubTag}
                        onChange={event => setHubTag(event.target.value)}>
                        <option value="">All tags</option>
                        {hubTags.map(tag => <option key={tag}>{tag}</option>)}
                    </select>
                </div>
                <div className="rl-hub-grid rl-sidebar-scrollable">
                    {!listings.length && <p>No matching plugins.</p>}
                    {listings.map(entry => {
                        const key = pluginManager.keyOf(entry);
                        const { name, description } = entry.descriptor;
                        const details = hubDetails.get(key);
                        const installed = pluginManager.isInstalled(entry);
                        const loading = pluginManager.getState(entry) === "loading";
                        const failure = pluginManager.getFailure(entry);
                        const action = installed ? "Remove" : loading ? "Installing…" : failure ? "Retry" : "Install";
                        return (
                            <article key={key}>
                                <div>
                                    <img alt="" loading="lazy" referrerPolicy="no-referrer"
                                        src={details?.icon ? `${HUB_URL}/plugins/${details.directory}/icon.png` : MISSING_ICON}
                                        onError={({ currentTarget }) => {
                                            if (currentTarget.src !== MISSING_ICON) currentTarget.src = MISSING_ICON;
                                            else currentTarget.style.visibility = "hidden";
                                        }} />
                                    <h3>{name}</h3>
                                    {details && <small title={[`v${details.version}`, ...details.tags].join(" · ")}>{details.author}</small>}
                                    <p>{details?.description ?? description}</p>
                                    {failure && <span role="alert">{failure}</span>}
                                </div>
                                <button type="button" disabled={loading}
                                    aria-label={action + " " + name} data-installed={installed}
                                    onClick={() => void (installed ? pluginManager.remove(entry) : pluginManager.install(entry))}>
                                    {action}
                                </button>
                            </article>
                        );
                    })}
                </div>
            </dialog>
            <div className="rl-sidebar-scrollable rl-plugin-list-items">
                {showClientRow ? (
                    <PluginListItem
                        name={CLIENT_NAME}
                        description="Client settings"
                        onOpenConfig={() => setView({ kind: "client" })}
                    />
                ) : null}
                {pluginClasses.map((pluginClass) => (
                    <PluginListItem
                        key={pluginManager.keyOf(pluginClass)}
                        name={pluginClass.descriptor.name}
                        description={pluginClass.descriptor.description}
                        failure={pluginManager.getFailure(pluginClass)}
                        status={pluginManager.needsReload(pluginClass) ? "Refresh the client to activate."
                            : pluginManager.getState(pluginClass) === "loading" ? "Loading…" : undefined}
                        pinned={pinned.has(pluginClass.descriptor.name)}
                        onPin={(pin) =>
                            setPluginPinned(configManager, pluginClass.descriptor.name, pin)
                        }
                        enabled={pluginManager.isEnabled(pluginClass)}
                        onToggle={pluginClass.descriptor.toggleable === false ? undefined : (enabled) =>
                            void pluginManager.setPluginEnabled(pluginClass, enabled)
                        }
                        onOpenConfig={
                            pluginClass.config || pluginClass.hasConfig
                                ? async () => {
                                    if (await pluginManager.loadSettings(pluginClass)) setView({ kind: "plugin", pluginClass });
                                }
                                : undefined
                        }
                    />
                ))}
                {pluginClasses.length === 0 && !showClientRow ? (
                    <p className="rl-sidebar-panel-copy">{needle ? `No plugins match “${search}”.` : "Find plugins to install in the Plugin hub."}</p>
                ) : null}
            </div>
        </div>
    );
}
