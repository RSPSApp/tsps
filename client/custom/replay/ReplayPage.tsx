import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { fetchContent } from "../../network/serverConnection/contentApi";
import { GameState } from "../../game/login/GameState";
import type { OsrsClient } from "../../game/OsrsClient";
import { fromBase64, Replay, type ReplayInfo } from "./ReplayFile";
import { ReplayPlayer, type ReplayView } from "./ReplayPlayer";
import { replayUrl, requestedReplay } from "./ReplayUrl";
import "./ReplayPage.css";

const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
const JUMP_SECONDS = 10;
/** The free camera's keys (GameRenderer.handleKeyInput): kept from the chat box, which would type them. */
const CAMERA_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "KeyR", "KeyF", "KeyC"]);

function clock(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(total / 3600);
    const rest = `${String(Math.floor((total % 3600) / 60)).padStart(hours ? 2 : 1, "0")}:${String(total % 60).padStart(2, "0")}`;
    return hours ? `${hours}:${rest}` : rest;
}

function size(bytes: number | undefined): string {
    if (!bytes) return "";
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function playersText({ world, area, players }: ReplayInfo): string {
    if (world) return `Whole world (${players.length})`;
    if (area) return `Area ${area.fromX}, ${area.fromY} to ${area.toX}, ${area.toY} (${players.length})`;
    return players.length > 3 ? `${players.slice(0, 3).join(", ")} and ${players.length - 3} more` : players.join(", ");
}

const viewKey = (view: ReplayView): string =>
    typeof view === "string" ? view : "playerServerId" in view ? `player:${view.playerServerId}` : `npc:${view.npcServerId}`;

type Actor = { key: string; label: string; view: ReplayView };

/** Everyone in the scene besides the recorded player, players first. */
function actorsOf(client: OsrsClient): { players: Actor[]; npcs: Actor[] } {
    const players: Actor[] = [];
    for (const id of client.playerEcs.getAllServerIds()) {
        const index = client.playerEcs.getIndexForServerId(id);
        if (id === client.controlledPlayerServerId || index === undefined) continue;
        const view = { playerServerId: id };
        players.push({ key: viewKey(view), label: client.playerEcs.getName(index) || `Player ${id}`, view });
    }
    const npcs: Actor[] = [];
    for (const ecsId of client.npcEcs.getAllActiveIds()) {
        const id = client.npcEcs.getServerId(ecsId);
        if (!(id > 0)) continue;
        const name = client.npcTypeLoader.load(client.npcEcs.getNpcTypeId(ecsId))?.name;
        if (!name || name === "null") continue;
        const view = { npcServerId: id };
        npcs.push({ key: viewKey(view), label: name.replace(/<[^>]*>/g, ""), view });
    }
    const named = (a: Actor, b: Actor) => a.label.localeCompare(b.label);
    return { players: players.sort(named), npcs: npcs.sort(named) };
}

function useClientReady(client: OsrsClient | undefined): boolean {
    const [ready, setReady] = useState(false);
    useEffect(() => {
        setReady(false);
        if (!client) return;
        const timer = setInterval(() => {
            if (client.gameState !== GameState.LOGIN_SCREEN || !client.loadedCache) return;
            clearInterval(timer);
            setReady(true);
        }, 100);
        return () => clearInterval(timer);
    }, [client]);
    return ready;
}

/** The replay page (`?replay`): the saved recordings, and the bar that plays one in the game client under it. */
export function ReplayPage({ client }: { client: OsrsClient | undefined }) {
    const ready = useClientReady(client);
    const [player, setPlayer] = useState<ReplayPlayer>();
    const [, redraw] = useState(0);
    const [replays, setReplays] = useState<ReplayInfo[]>();
    const [listError, setListError] = useState<string>();
    const [error, setError] = useState<string>();
    const [busy, setBusy] = useState(false);
    const [dropping, setDropping] = useState(false);
    const [uiHidden, setUiHidden] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!client || !ready) return;
        const created = new ReplayPlayer(client);
        created.onChange = () => redraw((count) => count + 1);
        setPlayer(created);
        return () => { created.unload(); client.onClientCycle = undefined; };
    }, [client, ready]);

    const refresh = useCallback(() => {
        fetchContent("/api/replays").then((result) => {
            setReplays(result.replays);
            setListError(undefined);
        }).catch(() => {
            setReplays([]);
            setListError("The game server gives no replays: it has to run with AGENT_MCP=1, on this computer. A replay file still opens from here.");
        });
    }, []);
    useEffect(refresh, [refresh]);

    const open = useCallback(async (read: () => Promise<ArrayBuffer>, name?: string) => {
        if (!player) return;
        setBusy(true);
        setError(undefined);
        try {
            await player.load(await Replay.read(await read()));
            window.history.replaceState(null, "", replayUrl(name));
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        }
        setBusy(false);
    }, [player]);

    const openSaved = useCallback((name: string) => open(async () => {
        const saved = await fetchContent(`/api/replays/${encodeURIComponent(name)}`)
            .catch(() => { throw new Error(`There is no replay "${name}" on this server.`); });
        return fromBase64(saved.data);
    }, name), [open]);

    useEffect(() => {
        const name = requestedReplay();
        if (player && name) void openSaved(name);
    }, [player, openSaved]);

    const replay = player?.replay;
    const seconds = (ticks: number) => (ticks * (replay?.info.tickMs ?? 600)) / 1000;

    useEffect(() => {
        if (!player || !replay || !client) return;
        const jump = (by: number) => void player.seek(player.position - 1 + Math.round((by * 1000) / replay.info.tickMs));
        const onKey = (event: KeyboardEvent) => {
            const inForm = event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement;
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (CAMERA_KEYS.has(event.code) && player.view === "free" && !inForm) {
                if (event.type === "keydown") client.inputManager.keys.set(event.code, false);
                else client.inputManager.keys.delete(event.code);
            } else if (event.type === "keydown" && event.code === "Space" && !(event.target instanceof HTMLButtonElement)) {
                if (!event.repeat) player.setPlaying(!player.playing);
            } else if (event.type === "keydown" && event.code === "Comma") jump(-JUMP_SECONDS);
            else if (event.type === "keydown" && event.code === "Period") jump(JUMP_SECONDS);
            else if (event.type === "keydown" && (event.code === "BracketLeft" || event.code === "BracketRight")) {
                const count = replay.info.players.length;
                void player.watch((player.watched + (event.code === "BracketLeft" ? count - 1 : 1)) % count);
            } else return;
            event.preventDefault();
            event.stopPropagation();
        };
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("keyup", onKey, true);
        return () => {
            window.removeEventListener("keydown", onKey, true);
            window.removeEventListener("keyup", onKey, true);
        };
    }, [player, replay, client]);

    useEffect(() => { client?.renderer?.setUiHidden(uiHidden); }, [client, uiHidden, replay]);

    const importFile = (file: File | undefined) => {
        if (file) void open(() => file.arrayBuffer());
    };
    const onDrop = (event: DragEvent) => {
        event.preventDefault();
        setDropping(false);
        importFile(event.dataTransfer.files[0]);
    };

    if (!replay || !player || !client) {
        return (
            <div className={`replay-list${dropping ? " dropping" : ""}`} onDrop={onDrop}
                onDragOver={(event) => { event.preventDefault(); setDropping(true); }} onDragLeave={() => setDropping(false)}>
                <div className="replay-list-inner">
                    <div className="replay-head">
                        <h1>Replays</h1>
                        <button type="button" disabled={!player || busy} onClick={() => fileInput.current?.click()}>Open a file…</button>
                    </div>
                    <input ref={fileInput} type="file" accept=".tsreplay" hidden
                        onChange={(event) => { importFile(event.target.files?.[0]); event.target.value = ""; }} />
                    {error ? <p className="replay-error" role="alert">{error}</p> : null}
                    <p role="status">{busy ? "Opening the replay…" : !player ? "Loading the game…" : "Pick a recording, or drop a replay file on this page."}</p>
                    {listError ? <p>{listError}</p> : null}
                    {replays?.length === 0 && !listError
                        ? <p>Nothing is recorded yet. The agent MCP records with <code>replay_start</code> and <code>replay_stop</code>.</p> : null}
                    {replays?.length ? (
                        <table>
                            <thead><tr><th>Name</th><th>Players</th><th>Length</th><th>Recorded</th><th>Size</th></tr></thead>
                            <tbody>{replays.map((saved) => (
                                <tr key={saved.name}>
                                    <td><button type="button" className="replay-link" disabled={!player || busy}
                                        onClick={() => void openSaved(saved.name)}>{saved.name}</button></td>
                                    <td>{playersText(saved)}</td>
                                    <td>{clock((saved.ticks * saved.tickMs) / 1000)}</td>
                                    <td>{new Date(saved.recordedAt).toLocaleString()}</td>
                                    <td>{size(saved.bytes)}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    ) : null}
                </div>
            </div>
        );
    }

    const { players, npcs } = actorsOf(client);
    const selected = viewKey(player.view);
    const known = selected === "recorded" || selected === "free" || [...players, ...npcs].some((actor) => actor.key === selected);
    const last = replay.info.ticks;
    const toList = () => {
        player.unload();
        setUiHidden(false);
        window.history.replaceState(null, "", replayUrl());
        refresh();
    };
    const follow = (key: string) => player.setView(key === "recorded" || key === "free" ? key
        : [...players, ...npcs].find((actor) => actor.key === key)?.view ?? "recorded");
    const options = (actors: Actor[]) => actors.map((actor) => <option key={actor.key} value={actor.key}>{actor.label}</option>);

    return (
        <div className="replay-bar" role="toolbar" aria-label="Replay">
            <button type="button" onClick={toList}>All replays</button>
            <span className="replay-name" title={replay.info.name}>{replay.info.name}</span>
            {player.error ? <span className="replay-error" role="alert">{player.error}</span> : <>
                <button type="button" onClick={() => player.setPlaying(!player.playing)} title="Space">{player.playing ? "Pause" : "Play"}</button>
                <button type="button" title="10 seconds back (,)" aria-label="10 seconds back"
                    onClick={() => void player.seek(player.position - 1 - (JUMP_SECONDS * 1000) / replay.info.tickMs)}>−10s</button>
                <button type="button" title="10 seconds on (.)" aria-label="10 seconds on"
                    onClick={() => void player.seek(player.position - 1 + (JUMP_SECONDS * 1000) / replay.info.tickMs)}>+10s</button>
                <Timeline key={replay.info.recordedAt} position={player.position} last={last} seconds={seconds} seek={(tick) => void player.seek(tick)} />
                <TickField label="Tick" title="Ticks since the replay began: type one to jump to it" first={1} last={last}
                    value={player.position} jump={(tick) => void player.seek(tick - 1)} />
                <TickField label="World tick" title="The server's own tick number: type one to jump to it" first={replay.info.worldTick}
                    last={replay.info.worldTick + last - 1} value={replay.info.worldTick + player.position - 1}
                    jump={(tick) => void player.seek(tick - replay.info.worldTick)} />
                <select aria-label="Speed" value={player.speed} onChange={(event) => { player.setSpeed(Number(event.target.value)); event.target.blur(); }}>
                    {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}×</option>)}
                </select>
                {replay.info.players.length > 1 ? (
                    <select aria-label="Watch player" title="Recorded player to watch ([ and ])" value={player.watched}
                        onChange={(event) => { void player.watch(Number(event.target.value)); event.target.blur(); }}>
                        {replay.info.players.map((name, index) => <option key={name} value={index}>{name}</option>)}
                    </select>
                ) : null}
                {player.away ? <span className="replay-name" role="status">Not there now</span> : null}
                <select aria-label="Camera" value={selected} onChange={(event) => { follow(event.target.value); event.target.blur(); }}
                    title="Free camera: W A S D to fly, E and Q for up and down, drag to look">
                    <option value="recorded">Follow {replay.info.players[player.watched]}</option>
                    <option value="free">Free camera</option>
                    {known ? null : <option value={selected}>Out of view</option>}
                    {players.length ? <optgroup label="Players">{options(players)}</optgroup> : null}
                    {npcs.length ? <optgroup label="NPCs">{options(npcs)}</optgroup> : null}
                </select>
                <button type="button" aria-pressed={uiHidden} onClick={() => setUiHidden(!uiHidden)}>Hide interface</button>
            </>}
        </div>
    );
}

function TickField({ label, title, value, first, last, jump }: {
    label: string; title: string; value: number; first: number; last: number; jump: (tick: number) => void;
}) {
    const [typed, setTyped] = useState<string>();
    const done = () => {
        if (typed) jump(Math.max(first, Math.min(last, Number(typed))));
        setTyped(undefined);
    };
    return (
        <label className="replay-tick" title={title}>{label}
            <input inputMode="numeric" value={typed ?? value} style={{ width: `${String(last).length + 2.5}ch` }} onFocus={(event) => event.target.select()}
                onChange={(event) => setTyped(event.target.value.replace(/\D/g, ""))} onBlur={done}
                onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
        </label>
    );
}

/** Jumps when let go: every jump back plays the recording again from its start. */
function Timeline({ position, last, seconds, seek }: { position: number; last: number; seconds: (ticks: number) => number; seek: (tick: number) => void }) {
    const [dragged, setDragged] = useState<number>();
    const shown = dragged ?? position;
    const release = () => {
        if (dragged === undefined) return;
        seek(dragged - 1);
        setDragged(undefined);
    };
    return <>
        <input type="range" aria-label="Time" min={1} max={last} value={Math.max(1, shown)}
            onChange={(event) => setDragged(Number(event.target.value))} onPointerUp={release} onKeyUp={release} onBlur={release} />
        <span className="replay-time">{clock(seconds(shown))} / {clock(seconds(last))}</span>
    </>;
}
