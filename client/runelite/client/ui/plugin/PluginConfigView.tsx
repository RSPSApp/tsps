import { useEffect, useState, type ReactNode } from "react";
import type { ConfigGroupDescriptor } from "@runelite/client/config/ConfigItem";
import type { ConfigManager } from "@runelite/client/config/ConfigManager";
import { ConfigPanel } from "../config/ConfigPanel";
import type { PluginAssetOffer } from "../../../../common/plugins/PluginAssets";
import { pluginAssetStore } from "../../../../game/plugins/assets/PluginAssetStore";
import { PluginAssetsPanel } from "./PluginAssetsPanel";
import { PluginToggleButton } from "./PluginToggleButton";

/**
 * One plugin's settings, opened from the hub as its own view (RuneLite's ConfigPanel):
 * a back arrow to the list, the name and the plugin's on/off switch on top; below every
 * setting, "Reset" to put them back to their defaults and "Back". The two buttons scroll with
 * the settings.
 * A group may word these itself (`viewLabels`), as a translation plugin does for its language.
 */
export function PluginConfigView({
    name,
    description,
    enabled,
    onToggle,
    descriptor,
    configManager,
    onBack,
    onReset,
    children,
    assetPackId,
    assetPack,
    requiresAssets,
    checkAssetsReady,
    onAssetsDownloaded,
    onAssetsRemoved,
}: {
    name: string;
    description?: string;
    /** Absent for views without a switch (the client's own settings, plugins that can't be turned off). */
    enabled?: boolean;
    onToggle?: (enabled: boolean) => void;
    descriptor: ConfigGroupDescriptor;
    configManager: ConfigManager;
    onBack: () => void;
    onReset?: () => void;
    children?: ReactNode;
    assetPackId?: string;
    assetPack?: PluginAssetOffer;
    requiresAssets?: boolean;
    checkAssetsReady?: () => boolean;
    onAssetsDownloaded?: () => Promise<void>;
    onAssetsRemoved?: () => Promise<void>;
}): JSX.Element {
    // Redraw on the group's changes only when its labels may depend on them.
    const [, setVersion] = useState(0);
    useEffect(() => {
        if (!descriptor.viewLabels) return undefined;
        return configManager.addListener((event) => {
            if (event.getGroup() === descriptor.group) setVersion((version) => version + 1);
        });
    }, [configManager, descriptor]);

    const [assetsReady, setAssetsReady] = useState(false);
    useEffect(() => {
        if (!requiresAssets || !assetPackId) return;
        let active = true, revision = 0;
        setAssetsReady(false);
        const stop = pluginAssetStore.subscribe(assetPackId, installed => {
            revision++;
            if (active) setAssetsReady(checkAssetsReady?.() ?? installed);
        });
        void pluginAssetStore.current(assetPackId).then(pack => {
            if (active && revision === 0) setAssetsReady(checkAssetsReady?.() ?? !!pack);
        }).catch(() => { if (active && revision === 0) setAssetsReady(false); });
        return () => { active = false; stop(); };
    }, [assetPackId, requiresAssets, checkAssetsReady]);
    const locked = !!requiresAssets && !assetsReady;
    const imported = async (): Promise<void> => {
        if (descriptor.resetOnAssetImport) configManager.setDefaultConfiguration(descriptor, true);
        await onAssetsDownloaded?.();
    };
    const labels = descriptor.viewLabels?.() ?? {};
    const reset = (): void => {
        const question = labels.resetConfirm?.(name) ?? `Reset every ${name} setting to its default?`;
        if (!window.confirm(question)) return;
        configManager.setDefaultConfiguration(descriptor, true);
        onReset?.();
    };
    const footer = (
        <div className="rl-plugin-config-buttons">
            <button type="button" className="rl-sidebar-text-button" disabled={locked} onClick={reset}>
                {labels.reset ?? "Reset"}
            </button>
            <button type="button" className="rl-sidebar-text-button" onClick={onBack}>
                {labels.back ?? "Back"}
            </button>
        </div>
    );
    return (
        <div className="rl-plugin-config">
            <div className="rl-plugin-config-header">
                <button
                    type="button"
                    className="rl-plugin-config-back"
                    onClick={onBack}
                    aria-label={labels.back ?? "Back to plugins"}
                    title={labels.back ?? "Back"}
                >
                    <svg viewBox="0 0 12 20" aria-hidden="true">
                        <path d="M8.4 3.1 3.9 10l4.5 6.9" />
                    </svg>
                </button>
                <span className="rl-plugin-config-title" title={description ? `${name}:\n${description}` : name}>
                    {name}
                </span>
                {onToggle && !locked ? <PluginToggleButton name={name} enabled={enabled !== false} onToggle={onToggle} /> : null}
            </div>
            <div className="rl-sidebar-scrollable rl-plugin-config-body">
                {assetPackId && <PluginAssetsPanel pluginId={assetPackId} offer={assetPack}
                    appliesLive={descriptor.assetsApplyLive && !requiresAssets}
                    onDownloaded={onAssetsDownloaded || descriptor.resetOnAssetImport ? imported : undefined} onRemoved={onAssetsRemoved} />}
                {locked && <div className="rl-plugin-cache-locked-notice" role="status">
                    All settings are locked. {name} doesn't work until the cache is imported.
                </div>}
                {children != null ? (
                    <div className="rl-config-panel">
                        {children}
                        {footer}
                    </div>
                ) : (
                    <ConfigPanel locked={locked} descriptor={descriptor} configManager={configManager} footer={footer} />
                )}
            </div>
        </div>
    );
}
