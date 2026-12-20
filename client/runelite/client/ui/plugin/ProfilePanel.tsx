import { useReducer, useRef, useState } from "react";
import type { ConfigManager } from "../../config/ConfigManager";
import type { PluginManager } from "../../plugins/PluginManager";
import { WorldLock } from "./PluginToggleButton";
import { runeliteImage } from "../runeliteImages";

export function ProfilePanel({ configManager, pluginManager }: {
    configManager: ConfigManager;
    pluginManager: PluginManager;
}): JSX.Element {
    const { profiles } = configManager;
    const world = pluginManager.worldProfile;
    const file = useRef<HTMLInputElement>(null);
    const [expanded, expand] = useState("");
    const [mode, setMode] = useState<"rename" | "delete" | "actions">("actions");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [, refresh] = useReducer(n => n + 1, 0);
    const list = profiles.list;

    function open(id: string, rename = false) {
        expand(id);
        setMode(rename ? "rename" : "actions");
        setError("");
    }

    async function run(action: () => void | Promise<void>) {
        setBusy(true);
        setError("");
        try {
            await action();
            refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not save profile.");
        } finally {
            setBusy(false);
        }
    }

    function activate(id: string) {
        void run(async () => {
            await pluginManager.switchProfile(id);
            open(id);
        });
    }

    function download(id: string, name: string) {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([profiles.exportProperties(id)], { type: "text/plain" }));
        link.download = name + ".properties";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }

    return <div className="rl-sidebar-panel-content rl-sidebar-scrollable rl-profiles">
        {world && <>
            <h3>Server profile</h3>
            <section className="rl-world-profile">
                <header><WorldLock world={world.name} />{world.name}</header>
                {world.required.map(id => {
                    const entry = pluginManager.getPluginClasses().find(p => p.hubId === id);
                    const problem = !entry ? "Unavailable" : pluginManager.getFailure(entry)
                        || (pluginManager.needsReload(entry) ? "Needs renderer setup" : undefined);
                    return <div key={id}>{entry?.descriptor.name ?? id}
                        {problem ? <span role="alert"> · {problem}</span>
                            : entry && pluginManager.getState(entry) === "loading" ? " · Loading…" : null}
                    </div>;
                })}
            </section>
            <h3>Personal profiles</h3>
        </>}
        {list.map(({ id, name }, index) => {
            const active = profiles.active === id;
            const editing = expanded === id && mode === "rename";
            function action(label: string, icon: string, click: () => void, disabled = false) {
                return <button type="button" title={label} aria-label={label + " " + name}
                    disabled={busy || disabled} onClick={click}>
                    <img src={runeliteImage(icon + ".png")} alt="" draggable={false} />
                </button>;
            }
            return <section key={id} aria-current={active} draggable={!editing && !busy}
                onDragStart={e => e.dataTransfer.setData("application/x-profile", id)}
                onDragOver={e => e.preventDefault()}
                onDrop={e => {
                    e.preventDefault();
                    const source = e.dataTransfer.getData("application/x-profile");
                    void run(() => profiles.move(source, index));
                }}>
                {editing ? <form onSubmit={e => {
                    e.preventDefault();
                    const value = new FormData(e.currentTarget).get("name");
                    void run(() => { profiles.rename(id, String(value)); open(id); });
                }}>
                    <input autoFocus name="name" aria-label="Profile name" defaultValue={name}
                        onFocus={e => e.target.select()} onKeyDown={e => {
                            e.stopPropagation();
                            if (e.key === "Escape") open(id);
                        }} />
                    <button>Save</button>
                    <button type="button" onClick={() => open(id)}>Cancel</button>
                </form> : <header>
                    <button type="button" className="rl-profile-name" aria-expanded={expanded === id}
                        title={active ? "Active profile" : "Double-click to activate"} disabled={busy}
                        onClick={() => open(expanded === id ? "" : id)}
                        onDoubleClick={() => activate(id)}>{name}</button>
                    {expanded === id && !active && action("Activate", "arrow_right", () => activate(id))}
                </header>}
                {expanded === id && mode === "actions" && <footer>
                    {action("Rename", "mdi_rename", () => open(id, true))}
                    {action("Duplicate", "mdi_content-duplicate", () => void run(() => open(profiles.create(name, profiles.settings(id)), true)))}
                    {action("Export", "mdi_export", () => download(id, name))}
                    {action("Delete", "mdi_delete", () => setMode("delete"), active)}
                    {list.length > 1 && <>
                        <button disabled={busy || !index} aria-label={"Move up " + name} title="Move up"
                            onClick={() => void run(() => profiles.move(id, index - 1))}>▲</button>
                        <button disabled={busy || index === list.length - 1} aria-label={"Move down " + name} title="Move down"
                            onClick={() => void run(() => profiles.move(id, index + 1))}>▼</button>
                    </>}
                </footer>}
                {expanded === id && mode === "delete" && <footer>
                    Delete profile?
                    <button onClick={() => void run(() => { profiles.remove(id); open(""); })}>Delete</button>
                    <button onClick={() => open(id)}>Cancel</button>
                </footer>}
            </section>;
        })}
        <div className="rl-profile-controls">
            <button disabled={busy} onClick={() => void run(() => open(profiles.create(), true))}>
                <img src={runeliteImage("add_icon.png")} alt="" />New Profile
            </button>
            <button disabled={busy} onClick={() => file.current?.click()}>Import Profile</button>
            <input type="file" hidden ref={file} accept=".properties" onChange={e => {
                const selected = e.target.files?.[0];
                e.target.value = "";
                if (selected) void run(async () => {
                    if (selected.size > 5 * 1024 * 1024) throw new Error("Profile exceeds 5 MB.");
                    open(profiles.importProperties(selected.name.replace(/\.properties$/i, ""), await selected.text()));
                });
            }} />
        </div>
        {error && <div role="alert">{error}</div>}
        {pluginManager.getPluginClasses().some(p => pluginManager.needsReload(p)) &&
            <div role="status">Reload the client to apply renderer changes.</div>}
        <p>{world ? "Required plugins start when you log in. Your personal profile stays selected."
            : "Profiles are separate sets of plugins and settings saved in this browser. Select a profile and use the arrow to switch."}</p>
    </div>;
}
