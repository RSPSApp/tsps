import { runeliteImage } from "@runelite/client/ui/runeliteImages";

/** RuneLite's PluginToggleButton: the on/off switch of a plugin, in the list and in its settings. */
export function PluginToggleButton({
    name,
    enabled,
    onToggle,
}: {
    name: string;
    enabled: boolean;
    onToggle: (enabled: boolean) => void;
}): JSX.Element {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={`${enabled ? "Disable" : "Enable"} ${name}`}
            title={enabled ? "Disable plugin" : "Enable plugin"}
            className={`rl-switch${enabled ? " on" : ""}`}
            onClick={() => onToggle(!enabled)}
        >
            <img src={runeliteImage("switcher_on.png")} alt="" width={25} height={15} />
        </button>
    );
}
