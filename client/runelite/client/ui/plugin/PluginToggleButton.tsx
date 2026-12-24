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

export function WorldLock({ world }: { world: string }): JSX.Element {
    const label = "Required by " + world;
    return <span className="rl-world-lock" role="img" aria-label={label} title={label}>
        <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true">
            <path d="M3 7V5a4 4 0 0 1 8 0v2" stroke="currentColor" strokeWidth="2" fill="none" />
            <rect x="1" y="6" width="12" height="9" rx="2" fill="currentColor" />
            <path d="M7 9v3" stroke="var(--rl-darker-gray)" strokeWidth="2" />
        </svg>
    </span>;
}
