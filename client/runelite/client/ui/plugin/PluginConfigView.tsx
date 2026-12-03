import { useEffect, useState } from "react";
import type { ConfigGroupDescriptor } from "@runelite/client/config/ConfigItem";
import type { ConfigManager } from "@runelite/client/config/ConfigManager";
import { ConfigPanel } from "../config/ConfigPanel";
import type { PluginAssetOffer } from "../../../../common/plugins/PluginAssets";
import { pluginAssetStore } from "../../../../game/plugins/assets/PluginAssetStore";
import { PluginAssetsPanel } from "./PluginAssetsPanel";

/**
 * One plugin's settings, opened from the hub as its own view (RuneLite's ConfigPanel):
 * a back arrow to the list, the name, and "Reset" to put every setting back to its default.
 * A group may word these itself (`viewLabels`), as a translation plugin does for its language.
 */
export function PluginConfigView({
    name,
    descriptor,
    configManager,
    onBack,
    onReset,
    assetPackId,
    assetPack,
    requiresAssets,
    checkAssetsReady,
    onAssetsDownloaded,
    onAssetsRemoved,
}: {
    name: string;
    descriptor: ConfigGroupDescriptor;
    configManager: ConfigManager;
    onBack: () => void;
    onReset?: () => void;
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
                <span className="rl-plugin-config-title">{name}</span>
                <button type="button" className="rl-sidebar-text-button" disabled={locked} onClick={reset}>
                    {labels.reset ?? "Reset"}
                </button>
            </div>
            <div className="rl-sidebar-scrollable rl-plugin-config-body">
                {assetPackId && <PluginAssetsPanel pluginId={assetPackId} offer={assetPack}
                    appliesLive={descriptor.assetsApplyLive}
                    onDownloaded={onAssetsDownloaded || descriptor.resetOnAssetImport ? imported : undefined} onRemoved={onAssetsRemoved} />}
                {locked && <div className="rl-plugin-cache-locked-notice" role="status">
                    All settings are locked. {name} doesn't work until the cache is imported.
                </div>}
                <ConfigPanel descriptor={descriptor} configManager={configManager} locked={locked} />
            </div>
        </div>
    );
}
