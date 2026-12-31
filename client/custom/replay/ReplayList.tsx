import { saveAs } from "file-saver";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { deleteReplay, fetchReplay, listReplays, renameReplay, stopRecording } from "./ReplayApi";
import { clock } from "./ReplayBar";
import type { ReplayInfo } from "./ReplayFile";

const REFRESH_MS = 2000;

const ICONS = {
    rename: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
    download: "M12 4v11M7 11l5 5 5-5M5 20h14",
    delete: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
};

function size(bytes: number): string {
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function playersText({ world, area, players }: ReplayInfo): string {
    if (world) return `Whole world (${players.length})`;
    if (area) return `Area ${area.fromX}, ${area.fromY} to ${area.toX}, ${area.toY} (${players.length})`;
    return players.length > 3 ? `${players.slice(0, 3).join(", ")} and ${players.length - 3} more` : players.join(", ");
}

const length = ({ ticks, tickMs }: ReplayInfo) => clock((ticks * tickMs) / 1000);
const count = (replays: number) => `${replays} ${replays === 1 ? "replay" : "replays"}`;

/** The recordings on the server: those under way, to watch live, and the saved ones. */
export function ReplayList({ disabled, open }: { disabled: boolean; open: (name: string) => void }) {
    const [lists, setLists] = useState<{ replays: ReplayInfo[]; recording: ReplayInfo[] }>();
    const [unavailable, setUnavailable] = useState(false);
    const [error, setError] = useState<string>();
    const [renamed, setRenamed] = useState<{ name: string; to: string }>();
    /** To delete, once confirmed. */
    const [doomed, setDoomed] = useState<ReplayInfo[]>([]);

    const refresh = useCallback(() => listReplays().then((found) => {
        setLists(found);
        setUnavailable(false);
    }, () => setUnavailable(true)), []);
    useEffect(() => {
        void refresh();
        const timer = setInterval(() => void refresh(), REFRESH_MS);
        return () => clearInterval(timer);
    }, [refresh]);

    /** Does something to the server's replays, and shows what became of them. */
    const run = async (work: () => Promise<unknown>) => {
        setError(undefined);
        try {
            await work();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        }
        await refresh();
    };
    const rename = (event: FormEvent) => {
        event.preventDefault();
        if (renamed) void run(() => renameReplay(renamed.name, renamed.to));
        setRenamed(undefined);
    };

    if (unavailable) {
        return <p>The game server gives no replays: it has to run with AGENT_MCP=1, on this computer. A replay file still opens from here.</p>;
    }
    if (!lists) return null;
    const { replays, recording } = lists;
    const icon = (name: keyof typeof ICONS, replay: string, click: () => void) => (
        <button type="button" className="replay-icon" title={name[0].toUpperCase() + name.slice(1)} aria-label={`${name[0].toUpperCase()}${name.slice(1)} ${replay}`}
            onClick={click}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg></button>
    );
    return <>
        {error ? <p className="replay-error" role="alert">{error}</p> : null}
        {recording.length ? <>
            <h2>Recording now</h2>
            <table className="replay-recording">
                <tbody>{recording.map((live) => (
                    <tr key={live.name}>
                        <td><span className="replay-live">LIVE</span></td>
                        <td>{live.name}</td>
                        <td>{playersText(live)}</td>
                        <td>{length(live)}</td>
                        <td className="replay-tools">
                            <button type="button" className="replay-watch" disabled={disabled || live.ticks === 0} onClick={() => open(live.name)}>Watch live</button>
                            <button type="button" onClick={() => void run(() => stopRecording(live.name))}>Stop and save</button>
                        </td>
                    </tr>
                ))}</tbody>
            </table>
        </> : null}
        {replays.length ? <>
            <h2>Saved</h2>
            <table>
                <thead><tr><th>Name</th><th>Players</th><th>Length</th><th>Recorded</th><th>Size</th><th /></tr></thead>
                <tbody>{replays.map((saved) => (
                    <tr key={saved.name}>
                        <td>{renamed?.name === saved.name ? (
                            <form onSubmit={rename}>
                                <input autoFocus aria-label={`New name for ${saved.name}`} maxLength={50} value={renamed.to}
                                    onFocus={(event) => event.target.select()}
                                    onChange={(event) => setRenamed({ name: saved.name, to: event.target.value })}
                                    onKeyDown={(event) => { if (event.key === "Escape") setRenamed(undefined); }} />
                                <button type="submit">Save</button>
                            </form>
                        ) : <button type="button" className="replay-link" disabled={disabled} onClick={() => open(saved.name)}>{saved.name}</button>}</td>
                        <td>{playersText(saved)}</td>
                        <td>{length(saved)}</td>
                        <td>{new Date(saved.recordedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</td>
                        <td>{size(saved.bytes ?? 0)}</td>
                        <td className="replay-tools">
                            {icon("rename", saved.name, () => setRenamed(renamed?.name === saved.name ? undefined : { name: saved.name, to: saved.name }))}
                            {icon("download", saved.name, () => void run(async () => saveAs(new Blob([await fetchReplay(saved.name)]), `${saved.name}.tsreplay`)))}
                            {icon("delete", saved.name, () => setDoomed([saved]))}
                        </td>
                    </tr>
                ))}</tbody>
            </table>
            <div className="replay-foot">
                <span>{count(replays.length)}, {size(replays.reduce((sum, { bytes }) => sum + (bytes ?? 0), 0))}</span>
                <button type="button" onClick={() => setDoomed(replays)}>Delete all…</button>
            </div>
        </> : recording.length ? null : <p>Nothing is recorded yet. The agent MCP records with <code>replay_start</code> and <code>replay_stop</code>.</p>}
        {doomed.length ? <ConfirmDelete replays={doomed} recording={recording.length} close={(confirmed) => {
            setDoomed([]);
            // Those that were on screen: one saved meanwhile stays.
            if (confirmed) void run(async () => { for (const { name } of doomed) await deleteReplay(name); });
        }} /> : null}
    </>;
}

function ConfirmDelete({ replays, recording, close }: { replays: ReplayInfo[]; recording: number; close: (confirmed: boolean) => void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => { dialog.current?.showModal(); }, []);
    const all = replays.length > 1;
    return (
        <dialog ref={dialog} aria-labelledby="replay-delete" onCancel={(event) => { event.preventDefault(); close(false); }}>
            <h2 id="replay-delete">{all ? `Delete all ${count(replays.length).replace(" ", " saved ")}?` : `Delete ${replays[0].name}?`}</h2>
            <p>{all ? "They are" : "It is"} deleted from this computer and cannot be brought back.
                {!all || !recording ? "" : recording === 1 ? " The recording that is live now goes on." : ` The ${recording} recordings that are live now go on.`}</p>
            <div>
                <button type="button" autoFocus onClick={() => close(false)}>Cancel</button>
                <button type="button" className="replay-delete" onClick={() => close(true)}>Delete{all ? ` ${count(replays.length)}` : ""}</button>
            </div>
        </dialog>
    );
}
