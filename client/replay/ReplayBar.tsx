import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { OsrsClient } from "../game/OsrsClient";
import { fetchEvents } from "./ReplayApi";
import { EventLabel, EventsMenu, InterfaceOutlines, NewEvent } from "./ReplayEvents";
import type { ReplayEvent } from "./ReplayFile";
import { npcName } from "./ReplayHighlights";
import { ReplayMap } from "./ReplayMap";
import { clock } from "./ReplayParts";
import type { ReplayPlayer, ReplayTarget } from "./ReplayPlayer";

const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
const JUMP_SECONDS = 10;
/** A step button held this long repeats, this often. */
const STEP_HOLD_MS = 400;
const STEP_REPEAT_MS = 150;
/** Full screen, the bar goes when the mouse has been still this long. */
const IDLE_MS = 2500;
/** The agent can add events to a saved replay that is being watched. */
const EVENTS_MS = 2000;
/** This close to an event, the timeline means the event. */
const EVENT_PX = 7;
/** Turn the camera, and fly it (GameRenderer.handleKeyInput): kept from the chat box, which would type them. */
const TURN_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
const FLY_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD"]);
/** Of two arrows that undo each other, the last one pressed counts. */
const OPPOSITE: Readonly<Record<string, string>> = { ArrowUp: "ArrowDown", ArrowDown: "ArrowUp", ArrowLeft: "ArrowRight", ArrowRight: "ArrowLeft" };
/** Only once the camera flies. */
const HEIGHT_KEYS = new Set(["KeyQ", "KeyE"]);

const ICONS = {
    back: "M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z",
    play: "M8 5v14l11-7z",
    pause: "M6 5h4v14H6zM14 5h4v14h-4z",
    again: "M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z",
    sound: "M4 9v6h4l5 4V5L8 9zM16 8.500a5 5 0 0 1 0 7v-2a3 3 0 0 0 0-3zM16 4.500a8.500 8.500 0 0 1 0 15v-2a6.500 6.500 0 0 0 0-11z",
    earlier: "M15.4 6 14 4.6 6.6 12l7.4 7.4 1.4-1.4-6-6z",
    later: "M8.6 6 10 4.6 17.4 12 10 19.4 8.6 18l6-6z",
    silent: "M4 9v6h4l5 4V5L8 9zM15.700 8.300l2.300 2.300 2.300-2.300 1.400 1.400-2.300 2.300 2.300 2.300-1.400 1.400-2.300-2.300-2.300 2.300-1.400-1.400 2.300-2.300-2.300-2.300z",
    map: "M15 5.1 9 3 3 5.02V21l6-2.3 6 2.2 6-2.02V3zM15 18.6l-6-2.2V5.4l6 2.2z",
    person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-3.3 0-8 1.7-8 5v1h16v-1c0-3.3-4.7-5-8-5z",
    center: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM11 1h2v4h-2zM11 19h2v4h-2zM1 11h4v2H1zM19 11h4v2h-4z",
    flag: "M6 3v18h2v-7h11l-3-4.500 3-4.500H8V3z",
    open: "M7 10l5 5 5-5z",
    fullscreen: "M5 14H3v7h7v-2H5zM3 10h2V5h5V3H3zM19 19h-5v2h7v-7h-2zM14 3v2h5v5h2V3z",
    window: "M3 16h5v5h2v-7H3zM8 8H3v2h7V3H8zM14 21h2v-5h5v-2h-7zM16 8V3h-2v7h7V8z",
};

function Icon({ name }: { name: keyof typeof ICONS }) {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>;
}

const keyOf = (target: ReplayTarget): string =>
    "place" in target ? `recorded:${target.place}` : "playerServerId" in target ? `player:${target.playerServerId}` : `npc:${target.npcServerId}`;

/** Who else is in the scene: players who were not recorded, and NPCs. */
function actorsOf(client: OsrsClient, recorded: string[]): { players: ReplayTarget[]; npcs: ReplayTarget[] } {
    const named = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    const players: { playerServerId: number; name: string }[] = [];
    for (const playerServerId of client.playerEcs.getAllServerIds()) {
        const index = client.playerEcs.getIndexForServerId(playerServerId);
        const name = index === undefined ? undefined : client.playerEcs.getName(index);
        if (name && playerServerId !== client.controlledPlayerServerId && !recorded.includes(name)) players.push({ playerServerId, name });
    }
    const npcs: { npcServerId: number; name: string }[] = [];
    for (const ecsId of client.npcEcs.getAllActiveIds()) {
        const npcServerId = client.npcEcs.getServerId(ecsId);
        const name = npcName(client, ecsId);
        if (npcServerId > 0 && name) npcs.push({ npcServerId, name });
    }
    return { players: players.sort(named), npcs: npcs.sort(named) };
}

type MenuName = "who" | "speed" | "events";
type Choice = { key: string; label: string; chosen: boolean; choose: () => void };

/** The bar under a replay, as a video player's. */
export function ReplayBar({ player, client, toList }: {
    player: ReplayPlayer; client: OsrsClient; toList: () => void;
}) {
    const replay = player.replay!;
    const { info } = replay;
    const last = info.ticks;
    // At 1x behind a recording under way, the time between its end and here stays the same, but the end comes in and the position
    // moves at different moments: the timeline holds that distance, or its knob would shake.
    const held = useRef(0);
    const behind = last - player.position;
    const steady = replay.live && !player.atLive && player.playing && !player.seeking && player.speed === 1;
    if (!steady || Math.abs(behind - held.current) > 2) held.current = behind;
    const end = player.position + held.current;
    const ended = !player.playing && !replay.live && player.position >= last;
    const [menu, setMenu] = useState<MenuName>();
    /** A new event is being placed at this moment. */
    const [adding, setAdding] = useState(false);
    const [full, setFull] = useState(false);
    const [map, setMap] = useState(false);
    const [idle, setIdle] = useState(false);
    const bar = useRef<HTMLDivElement>(null);
    const seconds = (ticks: number) => (ticks * info.tickMs) / 1000;
    const jump = (by: number) => void player.seek(player.position - 1 + Math.round((by * 1000) / info.tickMs));
    const { following } = player;
    const placeOf = (target: ReplayTarget | undefined) => target && "place" in target ? target.place : -1;
    /** Back to who was followed last, or the list to choose from. */
    const follow = () => {
        if (following) return;
        if (player.lastFollowed) void player.follow(player.lastFollowed);
        else setMenu("who");
    };
    const toggleFull = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});

    const add = () => {
        if (!replay.onServer || player.seeking) return;
        setMenu(undefined);
        setAdding(true);
    };

    // A recording under way brings its events along.
    useEffect(() => {
        if (!replay.onServer || replay.live) return;
        const timer = setInterval(() => void fetchEvents(info.name).then((events) => {
            if (player.replay === replay && JSON.stringify(events) !== JSON.stringify(replay.info.events ?? [])) player.setEvents(events);
        }, () => {}), EVENTS_MS);
        return () => clearInterval(timer);
    }, [player, replay, replay.live, info.name]);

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
        const { keys } = client.inputManager;
        const onKey = (event: KeyboardEvent) => {
            const { code } = event;
            const down = event.type === "keydown";
            // Let go is let go, whatever else is held or has the focus: a key that seems held keeps the others from working.
            if (!down) keys.delete(code);
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (menu && code === "Escape") {
                if (down) setMenu(undefined);
            } else if (map && code === "Escape") {
                if (down) setMap(false);
            } else if (adding && code === "Escape") {
                if (down) setAdding(false);
            } else if (event.target instanceof HTMLInputElement && event.target.type !== "range") return;
            else if (TURN_KEYS.has(code) || FLY_KEYS.has(code) || HEIGHT_KEYS.has(code)) {
                if (down && FLY_KEYS.has(code)) player.fly();
                const flying = !player.following || player.flown;
                if (down && (flying || !HEIGHT_KEYS.has(code))) {
                    if (!event.repeat) keys.delete(OPPOSITE[code]);
                    keys.set(code, false);
                }
            } else if (!down) return;
            // Text typed without the field in focus is not meant for the replay, which waits.
            else if (adding) return;
            else if ((code === "Space" && !(event.target instanceof HTMLButtonElement)) || code === "KeyK") {
                if (!event.repeat) player.setPlaying(!player.playing);
            } else if ((code === "Comma" || code === "Period") && event.shiftKey) {
                const speed = SPEEDS[SPEEDS.indexOf(player.speed) + (code === "Comma" ? -1 : 1)];
                if (speed) player.setSpeed(speed);
            } else if (code === "Comma") void player.step(-1);
            else if (code === "Period") void player.step(1);
            else if (code === "KeyJ") jump(-JUMP_SECONDS);
            else if (code === "KeyL") jump(JUMP_SECONDS);
            else if (code === "KeyF") {
                if (!event.repeat) toggleFull();
            } else if (code === "KeyM") {
                if (!event.repeat) add();
            } else if (code === "KeyB" || code === "KeyN") void player.stepEvent(code === "KeyN" ? 1 : -1);
            else if (code === "BracketLeft" || code === "BracketRight") {
                const count = info.players.length;
                const from = placeOf(following ?? player.lastFollowed);
                if (count) void player.follow({ place: code === "BracketRight" ? (from + 1) % count : (Math.max(from, 0) + count - 1) % count });
            } else return;
            event.preventDefault();
            event.stopPropagation();
        };
        // Elsewhere, letting go is not seen. A Mac says nothing of keys let go while Command is held.
        const letGo = (event: Event) => { if (!(event instanceof KeyboardEvent) || event.key === "Meta") keys.clear(); };
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("keyup", onKey, true);
        window.addEventListener("keyup", letGo);
        window.addEventListener("blur", letGo);
        return () => {
            window.removeEventListener("keyup", letGo);
            window.removeEventListener("blur", letGo);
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

    const { players, npcs } = actorsOf(client, info.players);
    const choice = (target: ReplayTarget, label: string): Choice => ({
        key: keyOf(target), label, chosen: following !== undefined && keyOf(target) === keyOf(following), choose: () => void player.follow(target),
    });
    const others = (targets: ReplayTarget[]) => targets.map((target) => choice(target, "name" in target ? target.name : ""));
    const followedName = !following ? "" : "place" in following ? info.players[following.place] : following.name;

    const menuButton = (name: MenuName, title: string, className: string, content: ReactNode, disabled = false) => (
        <button type="button" className={className} title={title} aria-label={title} aria-expanded={menu === name} disabled={disabled}
            onClick={() => setMenu(menu === name ? undefined : name)}>{content}</button>
    );

    const { shownEvent } = player;
    const silent = info.sound === false;
    const soundTitle = silent ? "Recorded without sound" : player.muted ? "Sound on" : "Sound off";
    return <>
        <InterfaceOutlines player={player} />
        {shownEvent && !adding ? (
            <div className="replay-caption"><i className={shownEvent.by} /><small>{shownEvent.id}</small><span>{shownEvent.text}</span></div>
        ) : null}
        <div className="replay-onscreen">
            {player.notice ? <span className="replay-notice" role="status">{player.notice}</span> : null}
            {following && player.flown ? (
                <button type="button" title={`Back to ${followedName}`} onClick={() => player.center()}><Icon name="center" />Center</button>
            ) : null}
        </div>
        {map ? <ReplayMap player={player} client={client} close={() => setMap(false)} /> : null}
        {adding ? <NewEvent player={player} close={() => setAdding(false)} /> : null}
        <div ref={bar} className={`replay-bar${full && idle && player.playing && !menu && !adding && !map ? " idle" : ""}`} role="toolbar" aria-label="Replay">
            <Timeline key={info.recordedAt} position={player.atLive ? end : player.position} last={end} worldTick={info.worldTick} seconds={seconds}
                events={info.events ?? []} show={(event) => void player.showEvent(event)} seek={(tick) => void player.seek(tick)} />
            <div className="replay-controls">
                <button type="button" title="All replays" aria-label="All replays" onClick={toList}><Icon name="back" /></button>
                <button type="button" title={`${player.playing ? "Pause" : ended ? "Play again" : "Play"} (space)`}
                    aria-label={player.playing ? "Pause" : ended ? "Play again" : "Play"}
                    onClick={() => player.setPlaying(!player.playing)}><Icon name={player.playing ? "pause" : ended ? "again" : "play"} /></button>
                <button type="button" title={soundTitle} aria-label={soundTitle} disabled={silent}
                    onClick={() => player.setMuted(!player.muted)}><Icon name={silent || player.muted ? "silent" : "sound"} /></button>
                <div className="replay-anchor">
                    {menuButton("speed", player.atLive ? "Live plays at 1x" : "Speed (< and >)", "replay-pill", <span>{player.speed}x</span>, player.atLive)}
                    {menu === "speed" && !player.atLive ? <Choices label="Speed" side="left" close={() => setMenu(undefined)} groups={[{ title: "Speed", choices: [...SPEEDS].reverse().map((speed) => ({
                        key: String(speed), label: speed === 1 ? "1x (normal)" : `${speed}x`, chosen: speed === player.speed, choose: () => player.setSpeed(speed),
                    })) }]} /> : null}
                </div>
                <span className="replay-time">{clock(seconds(player.position))}{player.atLive ? "" : ` / ${clock(seconds(last))}`}</span>
                {replay.live ? <button type="button" className={`replay-live${player.atLive ? "" : " behind"}`} title={player.atLive ? "You see what happens now" : "Back to what happens now"}
                    onClick={() => void player.goLive()}>{player.atLive ? "LIVE" : "GO LIVE"}</button> : null}
                <div className="replay-step" role="group" aria-label="World tick">
                    <StepButton title="One tick back (,)" icon="earlier" disabled={player.position <= 1} step={() => void player.step(-1)} />
                    <TickField label="tick" title="The server's own tick number: type one to jump to it"
                        first={info.worldTick} last={info.worldTick + last - 1} value={info.worldTick + player.position - 1}
                        jump={(tick) => void player.seek(tick - info.worldTick)} />
                    <StepButton title="One tick on (.)" icon="later" disabled={player.position >= last} step={() => void player.step(1)} />
                </div>
                <span className="replay-name" title={info.name}>{info.name}</span>
                <div className="replay-anchor replay-first">
                    {menuButton("events", "Events", "replay-pill replay-flag", <><Icon name="flag" /><span>Events</span>{info.events?.length || null}</>)}
                    {menu === "events" ? <EventsMenu player={player} add={add} close={() => setMenu(undefined)} /> : null}
                </div>
                <div className="replay-anchor">
                    <button type="button" className={`replay-pill replay-mapbutton${following ? " joined" : ""}`} title="World map" aria-label="World map" aria-pressed={map}
                        onClick={() => { setMenu(undefined); setMap(!map); }}><Icon name="map" /></button>
                    {following ? menuButton("who", "Who to follow ([ and ])", "replay-pill replay-who", <><Icon name="person" /><span>{followedName}</span><Icon name="open" /></>) : null}
                    <div className="replay-switch" role="group" aria-label="Camera">
                        <button type="button" aria-pressed={following !== undefined} title="Follow a player or NPC" onClick={follow}>Follow</button>
                        <button type="button" aria-pressed={following === undefined} title="Fly around: W A S D, E and Q for up and down, arrow keys to turn"
                            onClick={() => { setMenu(undefined); void player.free(); }}>Free</button>
                    </div>
                    {menu === "who" ? <Choices label="Follow" side="right" searched close={() => setMenu(undefined)} groups={[
                        { title: "Players", choices: info.players.map((name, place) => choice({ place }, name)) },
                        { title: "Players nearby, without their interface", choices: others(players) },
                        { title: "NPCs", choices: others(npcs) },
                    ]} /> : null}
                </div>
                <button type="button" title={`${full ? "Exit full screen" : "Full screen"} (F)`} aria-label={full ? "Exit full screen" : "Full screen"}
                    onClick={toggleFull}><Icon name={full ? "window" : "fullscreen"} /></button>
            </div>
        </div>
    </>;
}

function Choices({ label, side, searched = false, groups, close }: { label: string; searched?: boolean; side: "left" | "right"; groups: { title: string; choices: Choice[] }[]; close: () => void }) {
    const [search, setSearch] = useState("");
    const wanted = search.trim().toLowerCase();
    const shown = groups.map((group) => ({ ...group, choices: group.choices.filter((choice) => choice.label.toLowerCase().includes(wanted)) }))
        .filter((group) => group.choices.length > 0);
    return (
        <div className={`replay-menu ${side}`} role="dialog" aria-label={label}>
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
        </div>
    );
}

/** Empty while typing, with the running number as its placeholder: a number that counts on cannot stay selected to type over. */
/** Held down, it goes on stepping. */
function StepButton({ title, icon, disabled, step }: { title: string; icon: "earlier" | "later"; disabled: boolean; step: () => void }) {
    const timer = useRef<number | undefined>(undefined);
    // The step of the latest render: the repeat goes on from where the replay is by then.
    const latest = useRef(step);
    latest.current = step;
    const stop = () => { window.clearTimeout(timer.current); timer.current = undefined; };
    useEffect(() => stop, []);
    useEffect(() => { if (disabled) stop(); }, [disabled]);
    const repeat = (wait: number) => {
        timer.current = window.setTimeout(() => { latest.current(); repeat(STEP_REPEAT_MS); }, wait);
    };
    return (
        <button type="button" title={title} aria-label={title} disabled={disabled}
            onPointerDown={(event) => { if (event.button !== 0) return; step(); stop(); repeat(STEP_HOLD_MS); }}
            onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
            // From the keyboard: a pointer has stepped on the way down.
            onClick={(event) => { if (event.detail === 0) step(); }}><Icon name={icon} /></button>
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
function Timeline({ position, last, worldTick, seconds, events, show, seek }: {
    position: number; last: number; worldTick: number; seconds: (ticks: number) => number; events: ReplayEvent[];
    show: (event: ReplayEvent) => void; seek: (tick: number) => void;
}) {
    const [dragged, setDragged] = useState<number>();
    const [pointed, setPointed] = useState<number>();
    const [over, setOver] = useState<number>();
    /** As `dragged`, for the handlers: letting go also takes the focus away, which lets go too. */
    const held = useRef<number | undefined>(undefined);
    const fraction = (tick: number) => last > 1 ? (Math.min(last, Math.max(1, tick)) - 1) / (last - 1) : 1;
    const share = (tick: number) => `${fraction(tick) * 100}%`;
    const hold = (tick: number | undefined) => {
        held.current = tick;
        setDragged(tick);
    };
    const release = () => {
        const tick = held.current;
        if (tick === undefined) return;
        hold(undefined);
        seek(tick - 1);
    };
    const point = (event: ReactPointerEvent) => {
        const { left, width } = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - left;
        setPointed(Math.max(1, Math.min(last, Math.round(1 + (x / width) * (last - 1)))));
        const away = (other: ReplayEvent) => Math.abs(fraction(other.at + 1) * width - x);
        const near = events.filter((other) => away(other) <= EVENT_PX).sort((a, b) => away(a) - away(b))[0];
        setOver(near?.id);
        return near;
    };
    const letGo = (event: ReactPointerEvent<HTMLDivElement>) => {
        const near = point(event);
        if (near) {
            hold(undefined);
            show(near);
        } else release();
        if (document.activeElement instanceof HTMLInputElement && event.currentTarget.contains(document.activeElement)) document.activeElement.blur();
    };
    const shown = dragged ?? position;
    const event = events.find(({ id }) => id === over);
    const preview = event ? event.at + 1 : dragged ?? pointed;
    return (
        <div className="replay-timeline" onPointerMove={point} onPointerUp={letGo} onPointerLeave={() => { setPointed(undefined); setOver(undefined); }}>
            <div className="replay-track">
                {preview === undefined ? null : <i className="pointed" style={{ width: share(preview) }} />}
                <i className="played" style={{ width: share(shown) }} />
            </div>
            {events.map(({ id, at, by }) => <i key={id} className={`replay-mark ${by}${id === over ? " over" : ""}`} style={{ left: share(at + 1) }} />)}
            <i className="replay-knob" style={{ left: share(shown) }} />
            {preview === undefined ? null
                : <span className={`replay-preview${event ? " event" : ""}`} style={{ left: `clamp(140px, ${share(preview)}, calc(100% - 140px))` }}>
                    {event ? <EventLabel event={event} time={clock(seconds(preview))} worldTick={worldTick + event.at} />
                        : <>{clock(seconds(preview))} · world tick {worldTick + preview - 1} · replay tick {preview}</>}</span>}
            <input type="range" aria-label="Time" aria-valuetext={clock(seconds(shown))} min={1} max={last} value={Math.max(1, shown)}
                onChange={({ target }) => hold(Number(target.value))} onKeyUp={release} onBlur={release} />
        </div>
    );
}
