import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { fetchContent } from "../../network/serverConnection/contentApi";
import { GameState } from "../../game/login/GameState";
import type { OsrsClient } from "../../game/OsrsClient";
import { fromBase64, Replay, type ReplayInfo } from "./ReplayFile";
import { clock, ReplayBar } from "./ReplayBar";
import { ReplayPlayer } from "./ReplayPlayer";
import { replayUrl, requestedReplay } from "./ReplayUrl";
import "./ReplayPage.css";

/** The client looks what is under the mouse once a frame. */
const POINTED_MS = 80;
const DRAG_PX = 5;

function size(bytes: number | undefined): string {
    if (!bytes) return "";
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function playersText({ world, area, players }: ReplayInfo): string {
    if (world) return `Whole world (${players.length})`;
    if (area) return `Area ${area.fromX}, ${area.fromY} to ${area.toX}, ${area.toY} (${players.length})`;
    return players.length > 3 ? `${players.slice(0, 3).join(", ")} and ${players.length - 3} more` : players.join(", ");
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
    /** Without a player followed there is no interface. The area's own stream has none to hide, and its players are clicked. */
    const uiHidden = !!player && !!replay && !player.showsInterface && !player.inOverview;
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

    const toList = () => {
        player.unload();
        if (document.fullscreenElement) void document.exitFullscreen();
        window.history.replaceState(null, "", replayUrl());
        refresh();
    };
    return <>
        {!player.following ? <PointedPlayer player={player} /> : null}
        <ReplayBar player={player} client={client} toList={toList} />
    </>;
}

/** With the free camera, without the game's own click menu: the player under the mouse is named over their head, and followed on a click. */
function PointedPlayer({ player }: { player: ReplayPlayer }) {
    const [name, setName] = useState<string>();
    const label = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let frame = 0;
        let timer: ReturnType<typeof setTimeout>;
        let pressed: { x: number; y: number } | undefined;
        const place = () => {
            frame = requestAnimationFrame(place);
            const pointed = player.pointedAt;
            const point = pointed && player.labelPoint(pointed.serverId);
            setName(point ? player.replay?.info.players[pointed.place] : undefined);
            if (point && label.current) label.current.style.transform = `translate(${point.x}px, ${point.y}px) translate(-50%, -100%)`;
        };
        place();
        const onGame = (event: PointerEvent) => event.target instanceof HTMLCanvasElement;
        const moved = (event: PointerEvent) => { if (!onGame(event)) player.pointedAt = undefined; };
        const down = (event: PointerEvent) => { pressed = event.button === 0 && onGame(event) ? { x: event.clientX, y: event.clientY } : undefined; };
        const up = (event: PointerEvent) => {
            // A drag is not a click.
            const clicked = pressed && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < DRAG_PX;
            pressed = undefined;
            clearTimeout(timer);
            if (clicked) timer = setTimeout(() => { if (player.pointedAt) void player.follow({ place: player.pointedAt.place }); }, POINTED_MS);
        };
        window.addEventListener("pointermove", moved, true);
        window.addEventListener("pointerdown", down, true);
        window.addEventListener("pointerup", up, true);
        return () => {
            cancelAnimationFrame(frame);
            clearTimeout(timer);
            window.removeEventListener("pointermove", moved, true);
            window.removeEventListener("pointerdown", down, true);
            window.removeEventListener("pointerup", up, true);
        };
    }, [player]);
    return name ? <div ref={label} className="replay-pointed">Follow {name}</div> : null;
}
