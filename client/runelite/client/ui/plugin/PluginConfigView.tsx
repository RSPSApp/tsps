import { useEffect, useState, type ReactNode } from "react";
import type { ConfigGroupDescriptor } from "@runelite/client/config/ConfigItem";
import type { ConfigManager } from "@runelite/client/config/ConfigManager";
import { ConfigPanel } from "../config/ConfigPanel";
import { PluginToggleButton, WorldLock } from "./PluginToggleButton";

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
    requiredBy,
    onToggle,
    descriptor,
    configManager,
    onBack,
    onReset,
    children,
}: {
    name: string;
    description?: string;
    /** Absent for views without a switch (the client's own settings, plugins that can't be turned off). */
    enabled?: boolean;
    requiredBy?: string;
    onToggle?: (enabled: boolean) => void;
    descriptor: ConfigGroupDescriptor;
    configManager: ConfigManager;
    onBack: () => void;
    onReset?: () => void;
    children?: ReactNode;
}): JSX.Element {
    // Redraw on the group's changes only when its labels may depend on them.
    const [, setVersion] = useState(0);
    useEffect(() => {
        if (!descriptor.viewLabels) return undefined;
        return configManager.addListener((event) => {
            if (event.getGroup() === descriptor.group) setVersion((version) => version + 1);
        });
    }, [configManager, descriptor]);

    const labels = descriptor.viewLabels?.() ?? {};
    const reset = (): void => {
        const question = labels.resetConfirm?.(name) ?? `Reset every ${name} setting to its default?`;
        if (!window.confirm(question)) return;
        configManager.setDefaultConfiguration(descriptor, true);
        onReset?.();
    };
    const footer = (
        <div className="rl-plugin-config-buttons">
            <button type="button" className="rl-sidebar-text-button" onClick={reset}>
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
                {requiredBy ? <WorldLock world={requiredBy} /> : onToggle ? <PluginToggleButton name={name} enabled={enabled !== false} onToggle={onToggle} /> : null}
            </div>
            <div className="rl-sidebar-scrollable rl-plugin-config-body">
                {children != null ? (
                    <div className="rl-config-panel">
                        {children}
                        {footer}
                    </div>
                ) : (
                    <ConfigPanel descriptor={descriptor} configManager={configManager} footer={footer} />
                )}
            </div>
        </div>
    );
}
