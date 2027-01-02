import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { GameState } from "../game/login/GameState";
import type { OsrsClient } from "../game/OsrsClient";
import { openReplay } from "./ReplayApi";
import { ReplayBar } from "./ReplayBar";
import { Replay } from "./ReplayFile";
import { ReplayList } from "./ReplayList";
import { ReplayPlayer } from "./ReplayPlayer";
import { ownReplays, replayUrl, requestedEvent, requestedReplay } from "./ReplayUrl";
import "./ReplayPage.css";

/** The client looks what is under the mouse once a frame. */
const POINTED_MS = 80;
const DRAG_PX = 5;
/** The game opens a tab in the frame after the click. */
const TAB_MS = 100;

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

    useEffect(() => {
        if (!player) return;
        let timer: ReturnType<typeof setTimeout>;
        const used = () => {
            clearTimeout(timer);
            timer = setTimeout(() => player.refreshInterface(), TAB_MS);
        };
        window.addEventListener("pointerup", used, true);
        window.addEventListener("keyup", used, true);
        return () => {
            clearTimeout(timer);
            window.removeEventListener("pointerup", used, true);
            window.removeEventListener("keyup", used, true);
        };
    }, [player]);

    const open = useCallback(async (read: () => Promise<Replay>, name?: string, eventId?: number) => {
        if (!player) return;
        setBusy(true);
        setError(undefined);
        try {
            await player.load(await read());
            window.history.replaceState(null, "", replayUrl(name));
            const event = player.replay?.info.events?.find(({ id }) => id === eventId);
            if (event) void player.showEvent(event, true);
            else if (eventId) player.setNotice(`Event ${eventId} is not in this replay any more`);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        }
        setBusy(false);
    }, [player]);

    const openSaved = useCallback((name: string, event?: number) => open(() => openReplay(name), name, event), [open]);

    useEffect(() => {
        const name = requestedReplay();
        if (player && name) void openSaved(name, requestedEvent());
    }, [player, openSaved]);

    const replay = player?.replay;
    /** Without a player followed there is no interface. The area's own stream has none to hide, and its players are clicked. */
    const uiHidden = !!player && !!replay && !player.showsInterface && !player.inOverview;
    useEffect(() => { client?.renderer?.setUiHidden(uiHidden); }, [client, uiHidden, replay]);

    const importFile = (file: File | undefined) => {
        if (file) void open(async () => Replay.read(await file.arrayBuffer()));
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
                    {busy || !player || !ownReplays() ? <p role="status">{busy ? "Opening the replay…" : !player ? "Loading the game…" : "Pick a recording, or drop a replay file on this page."}</p> : null}
                    <ReplayList disabled={!player || busy} open={(name) => void openSaved(name)} />
                </div>
            </div>
        );
    }

    const toList = () => {
        player.unload();
        if (document.fullscreenElement) void document.exitFullscreen();
        window.history.replaceState(null, "", replayUrl());
    };
    return <>
        {!player.following && !player.picks ? <PointedPlayer player={player} /> : null}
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
