import { useEffect, useReducer, useState } from "react";

import type { PluginClass } from "@runelite/client/plugins/Plugin";
import type { PluginManager } from "@runelite/client/plugins/PluginManager";
import type { ConfigManager } from "@runelite/client/config/ConfigManager";
import { RuneLiteConfig } from "@runelite/client/config/RuneLiteConfig";
import { hubDetails, isStandalone, packageBase, pluginSource } from "@runelite/client/plugins/hub";
import { PluginConfigView } from "./PluginConfigView";
import { ProfilePanel } from "./ProfilePanel";
import { PluginSearch } from "./PluginSearch";
import { PluginListItem } from "./PluginListItem";
import { comparePlugins, getPinnedPlugins, setPluginPinned } from "./pinnedPlugins";
import { runeliteImage } from "@runelite/client/ui/runeliteImages";
import { onConfigurationRequest, takePendingConfiguration } from "@runelite/client/plugins/config/configurationRequests";

/** The client's own settings row, pinned above the plugins (RuneLite's "RuneLite" entry). */
const CLIENT_NAME = "LucidPS";
const tabs = [
    { name: "All plugins", icon: "config_icon_lg.png" },
    { name: "Profiles", icon: "profile_icon.png" },
    { name: "Plugin hub", icon: "plugin_hub_icon.png" },
] as const;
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
    const [tab, setTab] = useState(0);
    const inHub = tab === 2;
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
                requiredBy={pluginManager.requiredBy(pluginClass)}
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
    const needle = search.trim().toLowerCase();
    const pinned = getPinnedPlugins(configManager);
    const classes = pluginManager.getPluginClasses();
    const installed = new Set(classes.filter(entry => entry.load && pluginManager.isInstalled(entry)));
    const visible = classes.filter(entry => !entry.descriptor.hidden &&
        (inHub ? entry.load && (installed.has(entry) || isStandalone(hubDetails.get(pluginManager.keyOf(entry))))
            : !entry.load || installed.has(entry)));
    const missingIcon = packageBase + "/missingicon.png";
    const hubTags = [...new Set(Array.from(hubDetails.values()).flatMap(plugin => plugin.tags))].sort();
    const categories = new Set(visible.flatMap(entry => entry.descriptor.tags ?? []).map(tag => tag.toLowerCase()));
    const results = visible.filter(entry => matches(entry, needle));
    const pluginClasses = inHub ? [] : results
        .sort((a, b) =>
            comparePlugins(
                { name: a.descriptor.name, pinned: pinned.has(a.descriptor.name) },
                { name: b.descriptor.name, pinned: pinned.has(b.descriptor.name) },
                needle,
            ),
        );
    const listings = inHub ? results
        .sort((a, b) => Number(installed.has(b)) - Number(installed.has(a))
            || a.descriptor.name.localeCompare(b.descriptor.name)) : [];
    const showClientRow = CLIENT_NAME.toLowerCase().includes(needle);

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
                {tab === 1 ? <ProfilePanel configManager={configManager} pluginManager={pluginManager} /> : <>
                {inHub && <p className="rl-hub-intro">
                    Install plugins here, then enable them in All plugins.{" "}
                    <a href="https://github.com/RSPSApp/tsps-plugins" target="_blank" rel="noreferrer">Learn more</a>
                </p>}
                <PluginSearch key={tab} label={inHub ? "Search plugin hub" : "Search plugins"}
                    text={search} setText={setSearch}
                    categories={hubTags.filter(tag => categories.has(tag.toLowerCase()))} />
                {inHub ? (
                    <div className="rl-hub rl-sidebar-scrollable">
                        {!listings.length && <p>{packageBase ? "No matching plugins." : "Plugin hub unavailable. Reload the client to try again."}</p>}
                        {listings.map(entry => {
                            const key = pluginManager.keyOf(entry);
                            const { name, description } = entry.descriptor;
                            const details = hubDetails.get(key);
                            const isInstalled = installed.has(entry);
                            const loading = pluginManager.getState(entry) === "loading";
                            const failure = pluginManager.getFailure(entry);
                            const world = pluginManager.requiredBy(entry);
                            const action = world ? "Required" : isInstalled ? "Remove" : loading ? "Installing…" : failure ? "Retry" : "Install";
                            return (
                                <article key={key}>
                                    <img alt="" loading="lazy" referrerPolicy="no-referrer"
                                        src={details?.icon ? `${packageBase}/icons/${details.id}.png` : missingIcon}
                                        onError={({ currentTarget }) => {
                                            if (currentTarget.src !== missingIcon) currentTarget.src = missingIcon;
                                            else currentTarget.style.visibility = "hidden";
                                        }} />
                                    <header>
                                        <h3 title={name}>{name}</h3>
                                        {details && <small title={`Original author: ${details.author}`}>{details.author.trim().toLowerCase() === "tsps" ? "LucidPS Hub" : details.author}</small>}
                                    </header>
                                    <p title={details?.description ?? description}>{details?.description ?? description}</p>
                                    {failure && <span role="alert">{failure}</span>}
                                    <footer>
                                        {details && <>
                                            <small title={details.tags.join(" · ")}>{details.version}</small>
                                            <a href={pluginSource(details)}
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
                                        <button type="button" className="rl-hub-action" disabled={loading || !!world} title={world && "Required by " + world} data-required={!!world}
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
                                requiredBy={pluginManager.requiredBy(pluginClass)}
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
                            <p className="rl-sidebar-panel-copy">{search ? `No plugins match “${search}”.` : "Find plugins to install in the Plugin hub."}</p>
                        ) : null}
                    </div>
                )}
                </>}
            </div>
        </div>
    );
}
