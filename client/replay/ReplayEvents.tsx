import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { addEvent, changeEventText, deleteEvent } from "./ReplayApi";
import type { ReplayEvent, ReplayInfo } from "./ReplayFile";
import { highlightKey, highlightName } from "./ReplayHighlights";
import { clock, LineIcon } from "./ReplayParts";
import type { ReplayPlayer } from "./ReplayPlayer";
import { replayUrl } from "./ReplayUrl";

const MAX_TEXT = 200;
const COPIED_MS = 2000;
const POINTER_MS = 50;
/** The game opens a tab in the frame after the click. */
const TAB_MS = 200;

/** As the bar shows it once that tick has played. */
const timeOf = ({ tickMs }: ReplayInfo, at: number) => clock(((at + 1) * tickMs) / 1000);
const placedBy = (event: ReplayEvent) => event.by === "agent" ? "placed by the agent" : "placed by you";

/** What the label over the timeline says of an event. */
export function EventLabel({ event, time, worldTick }: { event: ReplayEvent; time: string; worldTick: number }) {
    return <><b>{event.id} · {event.text}</b>{time} · world tick {worldTick} · {placedBy(event)}</>;
}

/** To paste to an agent: which moment of which replay, and what it can look up of it. */
function reference(player: ReplayPlayer, { id, at, text, player: name, x, y, highlights }: ReplayEvent): string {
    const { info, onServer } = player.replay!;
    return [
        `Replay ${info.name}, event ${id}: "${text}"`,
        `at ${timeOf(info, at)}, world tick ${info.worldTick + at}`,
        ...(name ? [`following ${name}${x === undefined ? "" : ` at ${x}, ${y}`}`] : []),
        ...(highlights?.length ? [`highlighted: ${highlights.map((highlight) => `${highlight.kind} ${highlightName(highlight)}`).join("; ")}`] : []),
        ...(onServer ? [`${window.location.origin}${replayUrl(info.name, id)}`] : []),
    ].join(", ");
}

/** The events of a replay, to jump to, copy, rename and delete. */
export function EventsMenu({ player, add, close }: { player: ReplayPlayer; add: () => void; close: () => void }) {
    const { info, onServer } = player.replay!;
    const events = info.events ?? [];
    const [renamed, setRenamed] = useState<{ id: number; text: string }>();
    const [doomed, setDoomed] = useState<number>();
    const [copied, setCopied] = useState<number>();

    const run = (work: Promise<ReplayEvent[]>) => work.then((changed) => player.setEvents(changed), (cause: Error) => player.setNotice(cause.message));
    const rename = (event: FormEvent) => {
        event.preventDefault();
        if (renamed?.text.trim()) void run(changeEventText(info.name, renamed.id, renamed.text));
        setRenamed(undefined);
    };
    const copy = async (event: ReplayEvent) => {
        try {
            await navigator.clipboard.writeText(reference(player, event));
            setCopied(event.id);
            setTimeout(() => setCopied(undefined), COPIED_MS);
        } catch {
            player.setNotice("The browser does not allow copying here");
        }
    };
    const tool = (icon: Parameters<typeof LineIcon>[0]["name"], title: string, id: number, click: () => void) => (
        <button type="button" className="replay-event-tool" title={title} aria-label={`${title} event ${id}`} onClick={click}><LineIcon name={icon} /></button>
    );

    return (
        <div className="replay-menu right replay-events" role="dialog" aria-label="Events">
            {events.length ? <p><i className="agent" />Agent<i className="person" />You</p>
                : <p>{onServer ? "No events yet. Mark a moment to find it back, or to show the agent a bug." : "This replay has no events."}</p>}
            <ul>{events.map((event) => (
                <li key={event.id} className={event.at === player.position - 1 ? "here" : undefined}>
                    {renamed?.id === event.id ? (
                        <form onSubmit={rename}>
                            <input autoFocus aria-label={`New text for event ${event.id}`} maxLength={MAX_TEXT} value={renamed.text} onFocus={({ target }) => target.select()}
                                onChange={({ target }) => setRenamed({ id: event.id, text: target.value })} />
                            <button type="submit">Save</button>
                        </form>
                    ) : <>
                        <button type="button" className="replay-event-text" title={event.text} onClick={() => { close(); void player.showEvent(event); }}>
                            <small>{event.id}</small><i className={event.by} /><span>{event.text}</span></button>
                        {doomed === event.id ? (
                            <button type="button" className="replay-event-delete" autoFocus onBlur={() => setDoomed(undefined)}
                                onClick={() => { setDoomed(undefined); void run(deleteEvent(info.name, event.id)); }}>Delete</button>
                        ) : <span className="replay-event-tools">
                            {tool(copied === event.id ? "done" : "copy", copied === event.id ? "Copied" : "Copy for the agent", event.id, () => void copy(event))}
                            {onServer ? <>
                                {tool("rename", "Rename", event.id, () => setRenamed({ id: event.id, text: event.text }))}
                                {tool("delete", "Delete", event.id, () => setDoomed(event.id))}
                            </> : null}
                        </span>}
                        <time>{timeOf(info, event.at)}</time>
                    </>}
                </li>
            ))}</ul>
            {onServer ? <button type="button" className="replay-event-add" onClick={add}>+ Add event here<kbd>M</kbd></button> : null}
            {events.length ? <p>Previous and next event: <b>B</b> and <b>N</b></p> : null}
        </div>
    );
}

/**
 * A new event at this moment; the replay waits meanwhile, and a click in the world highlights what is there (`ReplayPlayer.pick`).
 */
export function NewEvent({ player, close }: { player: ReplayPlayer; close: () => void }) {
    const { info } = player.replay!;
    const [text, setText] = useState("");
    const [moment] = useState(() => player.moment());
    const [error, setError] = useState<string>();
    const [saving, setSaving] = useState(false);
    const wasPlaying = useRef(player.playing);
    const picks = player.picks ?? [];
    const { form, handle } = useDraggable();

    useEffect(() => {
        const playing = wasPlaying.current;
        player.setPlaying(false);
        player.startPicking(moment.player);
        return () => {
            player.stopPicking();
            // From this tick on, also from live: what came in meanwhile is still to be seen.
            if (playing) player.setPlaying(true);
        };
    }, [player, moment]);

    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (!text.trim() || saving) return;
        setSaving(true);
        try {
            const known = new Set(info.events?.map(({ id }) => id));
            const events = await addEvent(info.name, text, picks.length ? { ...moment, highlights: picks } : moment);
            player.setEvents(events);
            player.pointOut(events.find(({ id, by }) => by === "person" && !known.has(id))?.id);
            close();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
            setSaving(false);
        }
    };
    return <>
        {player.showsInterface ? null : <Pointer player={player} />}
        <form ref={form} className="replay-new-event" onSubmit={(event) => void save(event)} onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
            <header title="Drag to move" {...handle}><b>New event here</b>
                <svg viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1h2v2H1zM5 1h2v2H5zM1 6h2v2H1zM5 6h2v2H5zM1 11h2v2H1zM5 11h2v2H5z" /></svg></header>
            <p>{timeOf(info, moment.at)} · world tick {info.worldTick + moment.at}{moment.player ? ` · ${moment.player}` : ""}</p>
            <input autoFocus aria-label="What happens here" placeholder="What happens here?" maxLength={MAX_TEXT} value={text} onChange={({ target }) => setText(target.value)} />
            {picks.length ? <>
                <h2>Highlighted</h2>
                <ul>{picks.map((highlight) => (
                    <li key={highlightKey(highlight)}><LineIcon name={highlight.kind} /><span>{highlightName(highlight)}</span>
                        <button type="button" title="Undo" aria-label={`Undo ${highlightName(highlight)}`} onClick={() => player.pick(highlight)}>×</button></li>
                ))}</ul>
            </> : null}
            {player.picksInterface ? <p>Click anything in the world or in the interface to highlight it, again to undo. What you highlight in the interface
                belongs to <b>{moment.player}</b> and shows while following them.</p>
                : <p>Click an NPC, player, object or tile in the world to highlight it. Click again to undo.</p>}
            {error ? <p className="replay-error" role="alert">{error}</p> : null}
            <div>
                <button type="button" onClick={close}>Cancel</button>
                <button type="submit" disabled={!text.trim() || saving}>Save</button>
            </div>
        </form>
    </>;
}

/** Lets a window be dragged by its handle, and keeps it on the screen. It starts where the style puts it. */
function useDraggable() {
    const form = useRef<HTMLFormElement>(null);
    /** Where in the window it is held. */
    const grip = useRef<{ x: number; y: number } | undefined>(undefined);
    const place = (left: number, top: number) => {
        const { current } = form;
        if (!current) return;
        const { width, height } = current.getBoundingClientRect();
        const clamp = (value: number, size: number, screen: number) => `${Math.max(0, Math.min(value, screen - size))}px`;
        Object.assign(current.style, { left: clamp(left, width, window.innerWidth), top: clamp(top, height, window.innerHeight), bottom: "auto" });
    };
    useEffect(() => {
        const resized = () => {
            const { current } = form;
            if (!current?.style.top) return;
            const { left, top } = current.getBoundingClientRect();
            place(left, top);
        };
        window.addEventListener("resize", resized);
        // Highlights make it taller.
        const grown = new ResizeObserver(resized);
        grown.observe(form.current!);
        return () => {
            window.removeEventListener("resize", resized);
            grown.disconnect();
        };
    }, []);
    const handle = {
        onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
            if (event.button !== 0 || !form.current) return;
            // The text field keeps the focus.
            event.preventDefault();
            const { left, top } = form.current.getBoundingClientRect();
            grip.current = { x: event.clientX - left, y: event.clientY - top };
            event.currentTarget.setPointerCapture(event.pointerId);
        },
        onPointerMove: ({ clientX, clientY }: ReactPointerEvent) => {
            if (grip.current) place(clientX - grip.current.x, clientY - grip.current.y);
        },
        onLostPointerCapture: () => { grip.current = undefined; },
    };
    return { form, handle };
}

/** The outlines in the interface. While an event is placed also around what is under the mouse, and a click highlights that. */
export function InterfaceOutlines({ player }: { player: ReplayPlayer }) {
    const layer = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let frame = 0;
        let timer: ReturnType<typeof setTimeout>;
        let mouse: { x: number; y: number } | undefined;
        /** The click under way is ours: the game does not get the rest of it. */
        let taken = false;
        const draw = () => {
            frame = requestAnimationFrame(draw);
            const boxes = player.interfaceHighlights.flatMap((highlight) => player.interface.boxes(highlight).map((box) => ({ ...box, over: false })));
            const over = mouse && player.picksInterface ? player.interface.at(mouse.x, mouse.y) : undefined;
            if (over) boxes.push(...player.interface.boxes(over).map((box) => ({ ...box, over: true })));
            const { children } = layer.current!;
            while (children.length > boxes.length) children[children.length - 1].remove();
            while (children.length < boxes.length) layer.current!.append(document.createElement("i"));
            boxes.forEach(({ left, top, width, height, over: hovered }, index) => {
                const outline = children[index] as HTMLElement;
                outline.className = hovered ? "over" : "";
                Object.assign(outline.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
            });
        };
        draw();
        const onGame = (event: MouseEvent) => event.target instanceof HTMLCanvasElement;
        const moved = (event: MouseEvent) => { mouse = onGame(event) ? { x: event.clientX, y: event.clientY } : undefined; };
        const down = (event: MouseEvent) => {
            taken = false;
            const thing = event.button === 0 && onGame(event) && player.picksInterface ? player.interface.at(event.clientX, event.clientY) : undefined;
            if (!thing) return;
            if (player.interface.isFrame(thing)) {
                // A tab opens first; the open one is highlighted.
                const { openTab } = player.interface;
                clearTimeout(timer);
                timer = setTimeout(() => { if (player.interface.openTab === openTab) player.pick(thing); }, TAB_MS);
                return;
            }
            taken = true;
            event.preventDefault();
            event.stopPropagation();
            player.pick(thing);
        };
        const rest = (event: MouseEvent) => {
            if (taken && event.button === 0) event.stopPropagation();
        };
        window.addEventListener("mousemove", moved, true);
        window.addEventListener("mousedown", down, true);
        window.addEventListener("mouseup", rest, true);
        window.addEventListener("click", rest, true);
        return () => {
            cancelAnimationFrame(frame);
            clearTimeout(timer);
            window.removeEventListener("mousemove", moved, true);
            window.removeEventListener("mousedown", down, true);
            window.removeEventListener("mouseup", rest, true);
            window.removeEventListener("click", rest, true);
        };
    }, [player]);
    return <div ref={layer} className="replay-outlines" aria-hidden="true" />;
}

/** Without the game's own text and menu: names what a click highlights. */
function Pointer({ player }: { player: ReplayPlayer }) {
    const [name, setName] = useState<string>();
    const label = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const place = () => setName(player.pointed && highlightName(player.pointed));
        const timer = setInterval(place, POINTER_MS);
        const moved = (event: PointerEvent) => {
            if (!(event.target instanceof HTMLCanvasElement)) player.pointed = undefined;
            if (label.current) label.current.style.transform = `translate(${event.clientX}px, ${event.clientY}px) translate(-50%, -170%)`;
        };
        window.addEventListener("pointermove", moved, true);
        return () => {
            clearInterval(timer);
            window.removeEventListener("pointermove", moved, true);
        };
    }, [player]);
    return <div ref={label} className="replay-pointed" hidden={!name}>Highlight {name}</div>;
}
