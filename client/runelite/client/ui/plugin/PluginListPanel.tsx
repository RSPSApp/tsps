import { useEffect, useReducer, useState } from "react";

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
const tabs = [
    { name: "All plugins", icon: "config_icon_lg.png" },
    { name: "Plugin hub", icon: "plugin_hub_icon.png" },
] as const;
const repo = "https://github.com/RSPSApp/tsps-client-plugins";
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
    const [listSearch, setListSearch] = useState("");
    const [hubSearch, setHubSearch] = useState("");
    const [hubTag, setHubTag] = useState("");
    const [tab, setTab] = useState(0);
    const inHub = tab === 1;
    const openSettings = async (pluginClass: PluginClass) => {
        if (await pluginManager.loadSettings(pluginClass)) setView({ kind: "plugin", pluginClass });
    };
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

    const search = inHub ? hubSearch : listSearch;
    const setSearch = inHub ? setHubSearch : setListSearch;
    const needle = listSearch.trim().toLowerCase();
    const pinned = getPinnedPlugins(configManager);
    const classes = pluginManager.getPluginClasses();
    const installed = new Set(classes.filter(entry => entry.load && pluginManager.isInstalled(entry)));
    const pluginClasses = inHub ? [] : classes
        .filter((pluginClass) => !pluginClass.descriptor.hidden && matches(pluginClass, needle)
            && (!pluginClass.load || installed.has(pluginClass)))
        .sort((a, b) =>
            comparePlugins(
                { name: a.descriptor.name, pinned: pinned.has(a.descriptor.name) },
                { name: b.descriptor.name, pinned: pinned.has(b.descriptor.name) },
                needle,
            ),
        );
    const hubNeedle = hubSearch.trim().toLowerCase();
    const listings = !inHub ? [] : classes.filter(entry => entry.load && !entry.descriptor.hidden
        && (!hubTag || entry.descriptor.tags?.includes(hubTag))
        && matches(entry, hubNeedle))
        .sort((a, b) => Number(installed.has(b)) - Number(installed.has(a))
            || a.descriptor.name.localeCompare(b.descriptor.name));
    const showClientRow = !needle || CLIENT_NAME.toLowerCase().includes(needle);

    return (
        <div className="rl-plugin-list">
            <div role="tablist" aria-label="Plugin views" className="rl-plugin-tabs">
                {tabs.map(({ name, icon }, index) => (
                    <button key={name} type="button" role="tab" title={name} aria-label={name}
                        id={`rl-plugin-tab-${index}`} aria-controls="rl-plugin-panel"
                        aria-selected={tab === index} tabIndex={tab === index ? 0 : -1}
                        onClick={() => setTab(index)}
                        onKeyDown={event => {
                            const next = event.key === "ArrowRight" ? (index + 1) % tabs.length
                                : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
                                : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : undefined;
                            if (next === undefined) return;
                            event.preventDefault();
                            event.stopPropagation();
                            setTab(next);
                            event.currentTarget.parentElement?.querySelectorAll("button")[next].focus();
                        }}>
                        <img src={runeliteImage(icon)} alt="" draggable={false} />
                    </button>
                ))}
            </div>
            <div role="tabpanel" id="rl-plugin-panel" aria-labelledby={`rl-plugin-tab-${tab}`} className="rl-plugin-panel">
                {inHub && <p className="rl-hub-intro">
                    Install plugins here, then enable them in All plugins.{" "}
                    <a href={repo} target="_blank" rel="noreferrer">Learn more</a>
                </p>}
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
                            aria-label={inHub ? "Search plugin hub" : "Search plugins"}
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
                    {inHub && <select aria-label="Plugin tag" title={hubTag || "All tags"} value={hubTag}
                        onChange={event => setHubTag(event.target.value)}>
                        <option value="">All tags</option>
                        {hubTags.map(tag => <option key={tag}>{tag}</option>)}
                    </select>}
                </div>
                {inHub ? (
                    <div className="rl-hub rl-sidebar-scrollable">
                        {!listings.length && <p>No matching plugins.</p>}
                        {listings.map(entry => {
                            const key = pluginManager.keyOf(entry);
                            const { name, description } = entry.descriptor;
                            const details = hubDetails.get(key);
                            const isInstalled = installed.has(entry);
                            const loading = pluginManager.getState(entry) === "loading";
                            const failure = pluginManager.getFailure(entry);
                            const action = isInstalled ? "Remove" : loading ? "Installing…" : failure ? "Retry" : "Install";
                            return (
                                <article key={key}>
                                    <img alt="" loading="lazy" referrerPolicy="no-referrer"
                                        src={details?.icon ? `${HUB_URL}/plugins/${details.directory}/icon.png` : MISSING_ICON}
                                        onError={({ currentTarget }) => {
                                            if (currentTarget.src !== MISSING_ICON) currentTarget.src = MISSING_ICON;
                                            else currentTarget.style.visibility = "hidden";
                                        }} />
                                    <header>
                                        <h3 title={name}>{name}</h3>
                                        {details && <small title={details.author}>{details.author}</small>}
                                    </header>
                                    <p title={details?.description ?? description}>{details?.description ?? description}</p>
                                    {failure && <span role="alert">{failure}</span>}
                                    <footer>
                                        {details && <>
                                            <small title={details.tags.join(" · ")}>{details.version}</small>
                                            <a href={`${repo}/tree/${revision}/plugins/${details.directory}`}
                                                aria-label={name + " help"} title="Open help" target="_blank" rel="noreferrer">
                                                <img src={runeliteImage("pluginhub_help.png")} alt="" />
                                            </a>
                                        </>}
                                        {isInstalled && (entry.hasConfig || entry.config) && (
                                            <button type="button" title="Configure" aria-label={name + " settings"}
                                                disabled={loading} onClick={() => void openSettings(entry)}>
                                                <img src={runeliteImage("pluginhub_configure.png")} alt="" />
                                            </button>
                                        )}
                                        <button type="button" className="rl-hub-action" disabled={loading}
                                            aria-label={action + " " + name} data-installed={isInstalled}
                                            onClick={() => void (isInstalled ? pluginManager.remove(entry) : pluginManager.install(entry))}>
                                            {action}
                                        </button>
                                    </footer>
                                </article>
                            );
                        })}
                    </div>
                ) : (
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
                                        ? () => void openSettings(pluginClass)
                                        : undefined
                                }
                            />
                        ))}
                        {pluginClasses.length === 0 && !showClientRow ? (
                            <p className="rl-sidebar-panel-copy">{needle ? `No plugins match “${search}”.` : "Find plugins to install in the Plugin hub."}</p>
                        ) : null}
                    </div>
                )}
            </div>
        </div>
    );
}
