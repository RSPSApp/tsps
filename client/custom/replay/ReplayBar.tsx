import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { OsrsClient } from "../../game/OsrsClient";
import type { ReplayPlayer, ReplayView } from "./ReplayPlayer";

const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
const JUMP_SECONDS = 10;
/** Full screen, the bar goes when the mouse has been still this long. */
const IDLE_MS = 2500;
/** Lists longer than this can be searched. */
const SEARCHED_FROM = 12;
/** The free camera's keys (GameRenderer.handleKeyInput): kept from the chat box, which would type them. */
const CAMERA_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "KeyR", "KeyF", "KeyC"]);

const ICONS = {
    back: "M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z",
    play: "M8 5v14l11-7z",
    pause: "M6 5h4v14H6zM14 5h4v14h-4z",
    again: "M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z",
    rewind: "M11 18V6l-8.5 6zM20 18V6l-8.5 6z",
    forward: "M4 18l8.5-6L4 6zM13 6v12l8.5-6z",
    person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-3.3 0-8 1.7-8 5v1h16v-1c0-3.3-4.7-5-8-5z",
    camera: "M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.500l4 4v-11z",
    settings: "M19.400 13a7.500 7.500 0 0 0 0-2l2.100-1.600-2-3.500-2.500 1a7.400 7.400 0 0 0-1.700-1L15 3.300h-4l-.4 2.600a7.400 7.400 0 0 0-1.700 1l-2.500-1-2 3.500L6.600 11a7.500 7.500 0 0 0 0 2l-2.200 1.600 2 3.500 2.500-1a7.400 7.400 0 0 0 1.700 1l.4 2.600h4l.4-2.600a7.400 7.400 0 0 0 1.700-1l2.500 1 2-3.500zM13 15.500a3.500 3.500 0 1 1 0-7 3.500 3.500 0 0 1 0 7z",
    fullscreen: "M5 14H3v7h7v-2H5zM3 10h2V5h5V3H3zM19 19h-5v2h7v-7h-2zM14 3v2h5v5h2V3z",
    window: "M3 16h5v5h2v-7H3zM8 8H3v2h7V3H8zM14 21h2v-5h5v-2h-7zM16 8V3h-2v7h7V8z",
};

function Icon({ name }: { name: keyof typeof ICONS }) {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>;
}

export function clock(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(total / 3600);
    const rest = `${String(Math.floor((total % 3600) / 60)).padStart(hours ? 2 : 1, "0")}:${String(total % 60).padStart(2, "0")}`;
    return hours ? `${hours}:${rest}` : rest;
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

type MenuName = "watch" | "camera" | "settings";
type Choice = { key: string; label: string; chosen: boolean; choose: () => void };

/** The bar under a replay, as a video player's. */
export function ReplayBar({ player, client, uiHidden, setUiHidden, toList }: {
    player: ReplayPlayer; client: OsrsClient; uiHidden: boolean; setUiHidden: (hidden: boolean) => void; toList: () => void;
}) {
    const replay = player.replay!;
    const { info, overview } = replay;
    const last = info.ticks;
    const ended = !player.playing && player.position >= last;
    const [menu, setMenu] = useState<MenuName>();
    const [full, setFull] = useState(false);
    const [idle, setIdle] = useState(false);
    const bar = useRef<HTMLDivElement>(null);
    const seconds = (ticks: number) => (ticks * info.tickMs) / 1000;
    const jump = (by: number) => void player.seek(player.position - 1 + Math.round((by * 1000) / info.tickMs));
    const toggleFull = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});

    useEffect(() => {
        const changed = () => setFull(document.fullscreenElement !== null);
        document.addEventListener("fullscreenchange", changed);
        return () => document.removeEventListener("fullscreenchange", changed);
    }, []);

    useEffect(() => {
        document.documentElement.classList.toggle("replay-full", full);
        window.dispatchEvent(new Event("resize"));
        if (!full) return;
        let timer: ReturnType<typeof setTimeout>;
        const moved = () => {
            setIdle(false);
            clearTimeout(timer);
            timer = setTimeout(() => setIdle(true), IDLE_MS);
        };
        moved();
        window.addEventListener("pointermove", moved, true);
        window.addEventListener("keydown", moved, true);
        return () => {
            clearTimeout(timer);
            setIdle(false);
            document.documentElement.classList.remove("replay-full");
            window.removeEventListener("pointermove", moved, true);
            window.removeEventListener("keydown", moved, true);
        };
    }, [full]);

    useEffect(() => {
        if (!menu) return;
        const outside = (event: PointerEvent) => { if (!bar.current?.contains(event.target as Node)) setMenu(undefined); };
        window.addEventListener("pointerdown", outside, true);
        return () => window.removeEventListener("pointerdown", outside, true);
    }, [menu]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            const { code } = event;
            const down = event.type === "keydown";
            if (menu && code === "Escape") {
                if (down) setMenu(undefined);
            } else if (event.target instanceof HTMLInputElement && event.target.type !== "range") return;
            else if (CAMERA_KEYS.has(code) && player.view === "free") {
                if (down) client.inputManager.keys.set(code, false);
                else client.inputManager.keys.delete(code);
            } else if (!down) return;
            else if ((code === "Space" && !(event.target instanceof HTMLButtonElement)) || code === "KeyK") {
                if (!event.repeat) player.setPlaying(!player.playing);
            } else if ((code === "Comma" || code === "Period") && event.shiftKey) {
                const speed = SPEEDS[SPEEDS.indexOf(player.speed) + (code === "Comma" ? -1 : 1)];
                if (speed) player.setSpeed(speed);
            } else if (code === "Comma" || code === "KeyJ") jump(-JUMP_SECONDS);
            else if (code === "Period" || code === "KeyL") jump(JUMP_SECONDS);
            else if (code === "KeyF") {
                if (!event.repeat) toggleFull();
            } else if (code === "BracketLeft" || code === "BracketRight") {
                const count = info.players.length + (overview === undefined ? 0 : 1);
                void player.watch((player.watched + (code === "BracketLeft" ? count - 1 : 1)) % count);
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
    });

    if (player.error) {
        return (
            <div className="replay-bar" role="toolbar" aria-label="Replay">
                <div className="replay-controls">
                    <button type="button" title="All replays" aria-label="All replays" onClick={toList}><Icon name="back" /></button>
                    <span className="replay-error" role="alert">{player.error}</span>
                </div>
            </div>
        );
    }

    const watched = player.inOverview ? "Area" : info.players[player.watched];
    const watchChoices: Choice[] = [
        ...(overview === undefined ? [] : [{ key: "area", label: "Area", chosen: player.inOverview, choose: () => void player.watch(overview) }]),
        ...info.players.map((name, index) => ({ key: name, label: name, chosen: index === player.watched, choose: () => void player.watch(index) })),
    ];
    const { players, npcs } = actorsOf(client);
    const selected = viewKey(player.view);
    const camera = (key: string, label: string, view: ReplayView): Choice =>
        ({ key, label, chosen: key === selected, choose: () => player.setView(view) });
    const home = player.inOverview ? "Middle of the area" : `Follow ${watched}`;
    const cameraLabel = selected === "recorded" ? home : selected === "free" ? "Free camera"
        : [...players, ...npcs].find((actor) => actor.key === selected)?.label ?? "Out of view";
    const speedLabel = (speed: number) => speed === 1 ? "Normal" : `${speed}×`;

    const menuButton = (name: MenuName, title: string, className: string, content: ReactNode) => (
        <button type="button" className={className} title={title} aria-label={title} aria-expanded={menu === name}
            onClick={() => setMenu(menu === name ? undefined : name)}>{content}</button>
    );

    return (
        <div ref={bar} className={`replay-bar${full && idle && player.playing && !menu ? " idle" : ""}`} role="toolbar" aria-label="Replay">
            <Timeline key={info.recordedAt} position={player.position} last={last} worldTick={info.worldTick} seconds={seconds} seek={(tick) => void player.seek(tick)} />
            <div className="replay-controls">
                <button type="button" title="All replays" aria-label="All replays" onClick={toList}><Icon name="back" /></button>
                <button type="button" title={`${player.playing ? "Pause" : ended ? "Play again" : "Play"} (space)`}
                    aria-label={player.playing ? "Pause" : ended ? "Play again" : "Play"}
                    onClick={() => player.setPlaying(!player.playing)}><Icon name={player.playing ? "pause" : ended ? "again" : "play"} /></button>
                <button type="button" title="10 seconds back (J)" aria-label="10 seconds back" onClick={() => jump(-JUMP_SECONDS)}><Icon name="rewind" /></button>
                <button type="button" title="10 seconds on (L)" aria-label="10 seconds on" onClick={() => jump(JUMP_SECONDS)}><Icon name="forward" /></button>
                <span className="replay-time">{clock(seconds(player.position))} / {clock(seconds(last))}</span>
                <TickField label="World tick" title="The server's own tick number: type one to jump to it, or step with the up and down keys"
                    first={info.worldTick} last={info.worldTick + last - 1} value={info.worldTick + player.position - 1}
                    jump={(tick) => void player.seek(tick - info.worldTick)} />
                <span className="replay-name" title={info.name}>{info.name}</span>
                {player.away ? <span className="replay-away" role="status">Not there now</span> : null}
                {overview !== undefined && !player.inOverview
                    ? <button type="button" className="replay-pill" onClick={() => void player.watch(overview)}>Back to area</button> : null}
                {watchChoices.length > 1 ? (
                    <div className="replay-anchor">
                        {menuButton("watch", "Who to watch ([ and ])", "replay-pick", <><Icon name="person" /><span>{watched}</span></>)}
                        {menu === "watch" ? <Choices label="Watch" groups={[{ title: "Watch", choices: watchChoices }]} close={() => setMenu(undefined)} /> : null}
                    </div>
                ) : null}
                <div className="replay-anchor">
                    {menuButton("camera", "Camera", "replay-pick", <><Icon name="camera" /><span>{cameraLabel}</span></>)}
                    {menu === "camera" ? <Choices label="Camera" close={() => setMenu(undefined)} hint="Free camera: W A S D to fly, E and Q for up and down, arrow keys to turn"
                        groups={[
                            { title: "Camera", choices: [camera("recorded", home, "recorded"), camera("free", "Free camera", "free")] },
                            { title: "Players", choices: players.map(({ key, label, view }) => camera(key, label, view)) },
                            { title: "NPCs", choices: npcs.map(({ key, label, view }) => camera(key, label, view)) },
                        ]} /> : null}
                </div>
                <div className="replay-anchor">
                    {menuButton("settings", "Settings", "", <><Icon name="settings" />{player.speed === 1 ? null : <b className="replay-speed">{player.speed}×</b>}</>)}
                    {menu === "settings" ? (
                        <div className="replay-menu" role="dialog" aria-label="Settings">
                            <h2>Speed</h2>
                            <div className="replay-speeds" role="group" aria-label="Speed">{SPEEDS.map((speed) => (
                                <button key={speed} type="button" aria-pressed={speed === player.speed} onClick={() => player.setSpeed(speed)}>{speedLabel(speed)}</button>
                            ))}</div>
                            <TickField label="Replay tick" title="Ticks since the replay began" first={1} last={last}
                                value={player.position} jump={(tick) => void player.seek(tick - 1)} />
                            {player.inOverview ? null : (
                                <button type="button" role="switch" aria-checked={!uiHidden} className="replay-switch" onClick={() => setUiHidden(!uiHidden)}>
                                    Game interface<i /></button>
                            )}
                        </div>
                    ) : null}
                </div>
                <button type="button" title={`${full ? "Exit full screen" : "Full screen"} (F)`} aria-label={full ? "Exit full screen" : "Full screen"}
                    onClick={toggleFull}><Icon name={full ? "window" : "fullscreen"} /></button>
            </div>
        </div>
    );
}

function Choices({ label, groups, hint, close }: { label: string; groups: { title: string; choices: Choice[] }[]; hint?: string; close: () => void }) {
    const [search, setSearch] = useState("");
    const wanted = search.trim().toLowerCase();
    const searched = groups.reduce((sum, group) => sum + group.choices.length, 0) > SEARCHED_FROM;
    const shown = groups.map((group) => ({ ...group, choices: group.choices.filter((choice) => choice.label.toLowerCase().includes(wanted)) }))
        .filter((group) => group.choices.length > 0);
    return (
        <div className="replay-menu" role="dialog" aria-label={label}>
            {searched ? <input type="search" autoFocus placeholder="Search" aria-label={`Search: ${label}`} value={search}
                onChange={(event) => setSearch(event.target.value)} /> : null}
            <div className="replay-choices">
                {shown.map(({ title, choices }) => (
                    <div key={title} role="group" aria-label={title}>
                        <h2>{title}</h2>
                        {choices.map((choice) => <button key={choice.key} type="button" aria-pressed={choice.chosen}
                            onClick={() => { choice.choose(); close(); }}>{choice.label}</button>)}
                    </div>
                ))}
                {shown.length === 0 ? <p>Nobody by that name is here now.</p> : null}
            </div>
            {hint ? <p>{hint}</p> : null}
        </div>
    );
}

/** Empty while typing, with the running number as its placeholder: a number that counts on cannot stay selected to type over. */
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
            <input inputMode="numeric" value={typed ?? value} placeholder={String(value)} onFocus={() => setTyped("")}
                onChange={(event) => setTyped(event.target.value.replace(/\D/g, ""))} onBlur={done}
                onKeyDown={(event) => {
                    const step = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (!step) return;
                    event.preventDefault();
                    setTyped("");
                    jump(Math.max(first, Math.min(last, value + step)));
                }} />
        </label>
    );
}

/** Jumps when let go: every jump back plays the recording again from its start. */
function Timeline({ position, last, worldTick, seconds, seek }: {
    position: number; last: number; worldTick: number; seconds: (ticks: number) => number; seek: (tick: number) => void;
}) {
    const [dragged, setDragged] = useState<number>();
    const [pointed, setPointed] = useState<number>();
    const share = (tick: number) => last > 1 ? `${((Math.max(1, tick) - 1) / (last - 1)) * 100}%` : "100%";
    const release = () => {
        if (dragged === undefined) return;
        seek(dragged - 1);
        setDragged(undefined);
    };
    const point = (event: ReactPointerEvent) => {
        const { left, width } = event.currentTarget.getBoundingClientRect();
        setPointed(Math.max(1, Math.min(last, Math.round(1 + ((event.clientX - left) / width) * (last - 1)))));
    };
    const shown = dragged ?? position;
    const preview = dragged ?? pointed;
    return (
        <div className="replay-timeline" onPointerMove={point} onPointerLeave={() => setPointed(undefined)}>
            <div className="replay-track">
                {preview === undefined ? null : <i className="pointed" style={{ width: share(preview) }} />}
                <i className="played" style={{ width: share(shown) }} />
            </div>
            <i className="replay-knob" style={{ left: share(shown) }} />
            {preview === undefined ? null
                : <span className="replay-preview" style={{ left: `clamp(84px, ${share(preview)}, calc(100% - 84px))` }}>{clock(seconds(preview))} · world tick {worldTick + preview - 1}</span>}
            <input type="range" aria-label="Time" aria-valuetext={clock(seconds(shown))} min={1} max={last} value={Math.max(1, shown)}
                onChange={(event) => setDragged(Number(event.target.value))} onPointerUp={(event) => { release(); event.currentTarget.blur(); }} onKeyUp={release} onBlur={release} />
        </div>
    );
}
