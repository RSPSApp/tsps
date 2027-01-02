import { saveAs } from "file-saver";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { deleteReplay, fetchReplay, listReplays, renameReplay, stopRecording, type ReplayLists } from "./ReplayApi";
import type { ReplayInfo } from "./ReplayFile";
import { clock, LineIcon } from "./ReplayParts";
import { ownReplays } from "./ReplayUrl";

const REFRESH_MS = 2000;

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

/** The recordings on the server, or a player's own: those under way, to watch live, and the saved ones. */
export function ReplayList({ disabled, open }: { disabled: boolean; open: (name: string) => void }) {
    const own = ownReplays();
    const [lists, setLists] = useState<ReplayLists>();
    const [unavailable, setUnavailable] = useState(false);
    const [error, setError] = useState<string>();
    const [renamed, setRenamed] = useState<{ name: string; to: string }>();
    /** To delete, once confirmed. */
    const [doomed, setDoomed] = useState<ReplayInfo[]>([]);
    /** To download, once its warning is read. */
    const [wanted, setWanted] = useState<string>();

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
        return own ? <p>Type <code>::replays</code> in the game to see your own replays here. A replay file opens from here without it.</p>
            : <p>The local agent replay service is unavailable. For your own replays, type <code>::replays</code> in the game. A replay file opens from here without it.</p>;
    }
    if (!lists) return null;
    const { replays, recording } = lists;
    const icon = (name: "rename" | "download" | "delete", replay: string, click: () => void) => (
        <button type="button" className="replay-icon" title={name[0].toUpperCase() + name.slice(1)} aria-label={`${name[0].toUpperCase()}${name.slice(1)} ${replay}`}
            onClick={click}><LineIcon name={name} /></button>
    );
    return <>
        {own ? <p>{lists.player}. Download your recordings within 24 hours. Drop a replay file here to watch it.</p> : null}
        {error ? <p className="replay-error" role="alert">{error}</p> : null}
        {recording.length ? <>
            <h2>Recording now</h2>
            <table className="replay-recording">
                <tbody>{recording.map((live) => (
                    <tr key={live.name}>
                        <td><span className="replay-live">LIVE</span></td>
                        <td>{live.name}</td>
                        {own ? null : <td>{playersText(live)}</td>}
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
                <thead><tr><th>Name</th>{own ? null : <th>Players</th>}<th>Length</th><th>Recorded</th><th>Size</th><th /></tr></thead>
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
                        {own ? null : <td>{playersText(saved)}</td>}
                        <td>{length(saved)}</td>
                        <td>{new Date(saved.recordedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</td>
                        <td>{size(saved.bytes ?? 0)}</td>
                        <td className="replay-tools">
                            {icon("rename", saved.name, () => setRenamed(renamed?.name === saved.name ? undefined : { name: saved.name, to: saved.name }))}
                            {icon("download", saved.name, () => setWanted(saved.name))}
                            {icon("delete", saved.name, () => setDoomed([saved]))}
                        </td>
                    </tr>
                ))}</tbody>
            </table>
            <div className="replay-foot">
                <span>{count(replays.length)}, {size(replays.reduce((sum, { bytes }) => sum + (bytes ?? 0), 0))}</span>
                <button type="button" onClick={() => setDoomed(replays)}>Delete all…</button>
            </div>
        </> : recording.length ? null : <p>Nothing is recorded yet. Type <code>::record start</code> in the game{own ? "" : <>, or let the agent MCP record with <code>replay_start</code></>}.</p>}
        {doomed.length ? <ConfirmDelete replays={doomed} recording={recording.length} close={(confirmed) => {
            setDoomed([]);
            // Those that were on screen: one saved meanwhile stays.
            if (confirmed) void run(async () => { for (const { name } of doomed) await deleteReplay(name); });
        }} /> : null}
        {wanted ? <Dialog title={`Download ${wanted}?`} action="Download" close={(confirmed) => {
            setWanted(undefined);
            if (confirmed) void run(async () => saveAs(new Blob([await fetchReplay(wanted)]), `${wanted}.tsreplay`));
        }}>Whoever gets this file sees what {own ? "you" : "its players"} saw while recording, including {own ? "your" : "their"} <b>private chat and bank</b>.</Dialog> : null}
    </>;
}

function ConfirmDelete({ replays, recording, close }: { replays: ReplayInfo[]; recording: number; close: (confirmed: boolean) => void }) {
    const all = replays.length > 1;
    return (
        <Dialog title={all ? `Delete all ${count(replays.length).replace(" ", " saved ")}?` : `Delete ${replays[0].name}?`}
            action={`Delete${all ? ` ${count(replays.length)}` : ""}`} danger close={close}>
            {all ? "They are" : "It is"} deleted from the server and cannot be brought back.
            {!all || !recording ? "" : recording === 1 ? " The recording that is live now goes on." : ` The ${recording} recordings that are live now go on.`}
        </Dialog>
    );
}

function Dialog({ title, action, danger, close, children }: {
    title: string; action: string; danger?: boolean; close: (confirmed: boolean) => void; children: ReactNode;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => { dialog.current?.showModal(); }, []);
    return (
        <dialog ref={dialog} aria-labelledby="replay-dialog" onCancel={(event) => { event.preventDefault(); close(false); }}>
            <h2 id="replay-dialog">{title}</h2>
            <p>{children}</p>
            <div>
                <button type="button" autoFocus onClick={() => close(false)}>Cancel</button>
                <button type="button" className={danger ? "replay-delete" : "replay-confirm"} onClick={() => close(true)}>{action}</button>
            </div>
        </dialog>
    );
}
