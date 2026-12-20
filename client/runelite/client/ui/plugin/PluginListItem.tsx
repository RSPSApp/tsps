import { runeliteImage } from "@runelite/client/ui/runeliteImages";
import { PluginToggleButton, WorldLock } from "./PluginToggleButton";

/**
 * One row of the plugin hub, as RuneLite's `PluginListItem` draws it: a pin star, the name (its
 * description only in the tooltip), a settings cog and an on/off switch.
 */
export interface PluginListItemProps {
    name: string;
    description?: string;
    failure?: string;
    status?: string;
    /** Absent for rows that can't be pinned (the client's own settings, always first). */
    pinned?: boolean;
    onPin?: (pinned: boolean) => void;
    /** Absent for rows that can't be turned off (the client's own settings). */
    enabled?: boolean;
    requiredBy?: string;
    onToggle?: (enabled: boolean) => void;
    /** Absent when there are no settings: no cog, and the name isn't a button. */
    onOpenConfig?: () => void;
}

/** RuneLite's tooltip: "<html>Name:<br>Description</html>". */
function tooltip(name: string, description?: string): string {
    return description ? `${name}:\n${description}` : name;
}

export function PluginListItem({
    name,
    description,
    failure,
    status,
    pinned,
    onPin,
    enabled,
    requiredBy,
    onToggle,
    onOpenConfig,
}: PluginListItemProps): JSX.Element {
    const off = enabled === false;
    const title = tooltip(name, description);
    return (
        <div className="rl-plugin-item">
            <div className="rl-plugin-item-row">
                {onPin ? (
                    <button
                        type="button"
                        className={`rl-plugin-item-pin${pinned ? " on" : ""}`}
                        aria-pressed={pinned === true}
                        aria-label={`${pinned ? "Unpin" : "Pin"} ${name}`}
                        title={pinned ? "Unpin plugin" : "Pin plugin"}
                        onClick={() => onPin(!pinned)}
                    >
                        <img src={runeliteImage("star_on.png")} alt="" width={18} height={18} />
                    </button>
                ) : (
                    <span className="rl-plugin-item-pin" aria-hidden="true" />
                )}
                {onOpenConfig ? (
                    <button
                        type="button"
                        className="rl-plugin-item-name"
                        onClick={onOpenConfig}
                        title={title}
                    >
                        {name}
                    </button>
                ) : (
                    <span className="rl-plugin-item-name" title={title}>
                        {name}
                    </span>
                )}
                <span className="rl-plugin-item-buttons">
                    {onOpenConfig ? (
                        <button
                            type="button"
                            className="rl-plugin-item-cog"
                            onClick={onOpenConfig}
                            aria-label={`${name} settings`}
                            title="Edit plugin configuration"
                        >
                            <img
                                src={runeliteImage("config_edit_icon.png")}
                                alt=""
                                width={18}
                                height={18}
                            />
                        </button>
                    ) : (
                        <span aria-hidden="true" />
                    )}
                    {requiredBy ? <WorldLock world={requiredBy} /> : onToggle ? (
                        <PluginToggleButton name={name} enabled={!off} onToggle={onToggle} />
                    ) : (
                        <span aria-hidden="true" />
                    )}
                </span>
            </div>
            {status ? <span className="rl-plugin-item-status" role="status">{status}</span> : null}
            {failure ? (
                <span className="rl-plugin-item-failure" role="alert">
                    Failed: {failure}{" "}
                    {onToggle ? <button type="button" onClick={() => onToggle(true)}>Retry</button> : null}
                </span>
            ) : null}
        </div>
    );
}
