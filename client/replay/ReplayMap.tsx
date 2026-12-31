import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { OsrsClient } from "../game/OsrsClient";
import type { ReplayPosition } from "./ReplayFile";
import type { ReplayPlayer, ReplayTarget } from "./ReplayPlayer";

/** Pixels per tile. */
const ZOOM_START = 4;
const ZOOM_MIN = 1;
const ZOOM_MAX = 12;
const ZOOM_STEP = 1.3;
/** A click this close to a dot means it, in pixels; a press that moved further than this is a drag. */
const DOT_PX = 9;
const DRAG_PX = 4;

type Dot = { name: string; x: number; y: number; target: ReplayTarget; followed: boolean };

/** The recorded players, wherever they are, and whoever else is in the scene. */
function dotsOf(player: ReplayPlayer, client: OsrsClient, saved: ReplayPosition[]): Dot[] {
    const names = player.replay!.info.players;
    const { following } = player;
    const { playerEcs, controlledPlayerServerId } = client;
    const dots = new Map<string, Dot>();
    const add = (name: string, x: number, y: number, target: ReplayTarget) => dots.set(name, {
        name, x, y, target,
        followed: following !== undefined && ("place" in following ? names[following.place] === name : "playerServerId" in following && following.name === name),
    });
    for (const id of playerEcs.getAllServerIds()) {
        // Nobody: the eyes of an area.
        if (player.inOverview && id === controlledPlayerServerId) continue;
        const index = playerEcs.getIndexForServerId(id);
        const name = index === undefined ? undefined : playerEcs.getName(index);
        if (index === undefined || !name) continue;
        const place = names.indexOf(name);
        add(name, playerEcs.getX(index) / 128, playerEcs.getY(index) / 128, place < 0 ? { playerServerId: id, name } : { place });
    }
    for (const { place, x, y } of saved) {
        const name = names[place];
        if (name && !dots.has(name)) add(name, x + 0.5, y + 0.5, { place });
    }
    return [...dots.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The game's world map with a dot for every player, over the replay. */
export function ReplayMap({ player, client, close }: { player: ReplayPlayer; client: OsrsClient; close: () => void }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    /** The tile in the middle, and pixels per tile. */
    const view = useRef<{ x: number; y: number; zoom: number }>(undefined);
    const dots = useRef<Dot[]>([]);
    const press = useRef<{ x: number; y: number; moved: boolean }>(undefined);
    const [shown, setShown] = useState<Dot[]>([]);
    const [open, setOpen] = useState(false);
    const [selected, setSelected] = useState<string>();
    const selectedNow = useRef(selected);
    selectedNow.current = selected;
    const [search, setSearch] = useState("");

    useEffect(() => {
        let frame = 0;
        let saved: ReplayPosition[] = [];
        let savedAt = -1;
        let listed = "";
        const draw = () => {
            frame = requestAnimationFrame(draw);
            const element = canvas.current;
            const { replay } = player;
            if (!element || !replay) return;
            const tick = Math.max(0, player.position - 1);
            if (tick !== savedAt) {
                savedAt = tick;
                void replay.positions(tick).then((found) => { if (savedAt === tick) saved = found; }, () => {});
            }
            dots.current = dotsOf(player, client, saved);
            const key = dots.current.map(({ name, followed }) => `${name}${followed ? "*" : ""}`).join("\n");
            if (key !== listed) {
                listed = key;
                setShown(dots.current);
            }
            const { width, height } = element.getBoundingClientRect();
            if (element.width !== Math.round(width) || element.height !== Math.round(height)) {
                element.width = Math.round(width);
                element.height = Math.round(height);
            }
            const first = dots.current.find(({ followed }) => followed) ?? dots.current[0];
            if (!view.current && first) view.current = { x: first.x, y: first.y, zoom: ZOOM_START };
            const context = element.getContext("2d");
            if (!context || !view.current) return;
            const { x, y, zoom } = view.current;
            const left = (tileX: number) => element.width / 2 + (tileX - x) * zoom;
            const top = (tileY: number) => element.height / 2 - (tileY - y) * zoom;
            context.fillStyle = "#000";
            context.fillRect(0, 0, element.width, element.height);
            // Shrunk they are smoothed, enlarged their tiles stay sharp.
            context.imageSmoothingEnabled = zoom < 4;
            // The squares of the world in view, 64 tiles each, those in the middle first.
            const halfX = element.width / 2 / zoom;
            const halfY = element.height / 2 / zoom;
            const squares: Array<{ mapX: number; mapY: number }> = [];
            for (let mapX = Math.floor((x - halfX) / 64); mapX <= Math.floor((x + halfX) / 64); mapX++) {
                for (let mapY = Math.floor((y - halfY) / 64); mapY <= Math.floor((y + halfY) / 64); mapY++) squares.push({ mapX, mapY });
            }
            const away = ({ mapX, mapY }: { mapX: number; mapY: number }) => Math.hypot(mapX * 64 + 32 - x, mapY * 64 + 32 - y);
            squares.sort((a, b) => away(a) - away(b));
            client.showWorldMapSquares(squares, zoom);
            for (const { mapX, mapY } of squares) {
                const image = squareImage(client, mapX, mapY);
                if (!image) continue;
                const fromX = Math.floor(left(mapX * 64));
                const fromY = Math.floor(top((mapY + 1) * 64));
                context.drawImage(image, fromX, fromY, Math.ceil(left((mapX + 1) * 64)) - fromX, Math.ceil(top(mapY * 64)) - fromY);
            }
            for (const dot of dots.current) {
                const marked = dot.followed || dot.name === selectedNow.current;
                context.beginPath();
                context.arc(left(dot.x), top(dot.y), marked ? 6 : 4.5, 0, Math.PI * 2);
                context.fillStyle = dot.followed ? "#fff" : "#4db8ff";
                context.fill();
                context.lineWidth = marked ? 2 : 1;
                context.strokeStyle = dot.followed ? "#4db8ff" : marked ? "#fff" : "#06263d";
                context.stroke();
            }
            context.font = "600 12px 'IBM Plex Sans', 'Segoe UI', sans-serif";
            context.textBaseline = "middle";
            for (const dot of dots.current) {
                if (!dot.followed && dot.name !== selectedNow.current) continue;
                const labelX = left(dot.x) + 10;
                const labelY = top(dot.y) - 14;
                context.fillStyle = "#1c1d21";
                context.fillRect(labelX, labelY - 10, context.measureText(dot.name).width + 14, 20);
                context.fillStyle = "#fff";
                context.fillText(dot.name, labelX + 7, labelY);
            }
        };
        draw();
        return () => {
            cancelAnimationFrame(frame);
            client.showWorldMapSquares([]);
        };
    }, [player, client]);

    const zoom = (by: number) => {
        if (view.current) view.current.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, view.current.zoom * by));
    };

    const dotAt = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const at = view.current;
        if (!at) return undefined;
        const box = event.currentTarget.getBoundingClientRect();
        const away = (dot: Dot) => Math.hypot(box.width / 2 + (dot.x - at.x) * at.zoom - (event.clientX - box.left),
            box.height / 2 - (dot.y - at.y) * at.zoom - (event.clientY - box.top));
        return dots.current.filter((dot) => away(dot) <= DOT_PX).sort((a, b) => away(a) - away(b))[0];
    };

    const down = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        press.current = { x: event.clientX, y: event.clientY, moved: false };
    };
    const move = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const held = press.current;
        const at = view.current;
        if (!held || !at) {
            event.currentTarget.style.cursor = dotAt(event) ? "pointer" : "grab";
            return;
        }
        const [byX, byY] = [event.clientX - held.x, event.clientY - held.y];
        if (!held.moved && Math.hypot(byX, byY) < DRAG_PX) return;
        at.x -= byX / at.zoom;
        at.y += byY / at.zoom;
        press.current = { x: event.clientX, y: event.clientY, moved: true };
        event.currentTarget.style.cursor = "grabbing";
    };
    const up = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const held = press.current;
        press.current = undefined;
        if (!held || held.moved) return;
        const dot = dotAt(event);
        if (!dot) return;
        setSelected(dot.name);
        setSearch("");
        setOpen(true);
    };

    const wanted = search.trim().toLowerCase();
    const listed = shown.filter(({ name }) => name.toLowerCase().includes(wanted))
        // Who was clicked stands on top.
        .sort((a, b) => Number(b.name === selected) - Number(a.name === selected));
    const show = (dot: Dot) => {
        setSelected(dot.name);
        const at = dots.current.find(({ name }) => name === dot.name);
        if (at && view.current) view.current = { ...view.current, x: at.x, y: at.y };
    };

    return (
        <div className="replay-map" role="dialog" aria-label="World map">
            <div className="replay-map-view">
                <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { press.current = undefined; }}
                    onWheel={(event) => zoom(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP)} />
                <div className="replay-map-top">
                    {open ? null : <button type="button" onClick={() => setOpen(true)}>Players {shown.length} ‹</button>}
                    <button type="button" title="Close (Esc)" aria-label="Close the map" onClick={close}>✕</button>
                </div>
                <div className="replay-map-zoom">
                    <button type="button" aria-label="Zoom in" onClick={() => zoom(ZOOM_STEP)}>+</button>
                    <button type="button" aria-label="Zoom out" onClick={() => zoom(1 / ZOOM_STEP)}>−</button>
                </div>
            </div>
            {open ? (
                <div className="replay-map-list">
                    <header><b>Players <small>{shown.length}</small></b><button type="button" aria-label="Hide the list" onClick={() => setOpen(false)}>›</button></header>
                    <input type="search" placeholder="Search players" aria-label="Search players" value={search} onChange={(event) => setSearch(event.target.value)} />
                    <ul>
                        {listed.map((dot) => (
                            <li key={dot.name} className={dot.name === selected ? "selected" : ""}>
                                <button type="button" onClick={() => show(dot)}><i className={dot.followed ? "followed" : ""} />{dot.name}</button>
                                {dot.followed ? <em>FOLLOWING</em> : dot.name === selected ? (
                                    <button type="button" className="replay-map-follow" onClick={() => { void player.follow(dot.target); close(); }}>Follow</button>
                                ) : null}
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}
        </div>
    );
}

/** The picture of each square that the game holds, ready to draw; gone when the game drops it. */
const pictures = new WeakMap<object, HTMLCanvasElement>();

/** A map square's picture as the game's world map makes it; undefined while it is made. */
function squareImage(client: OsrsClient, mapX: number, mapY: number): HTMLCanvasElement | undefined {
    const tile = client.getWorldMapSquare(mapX, mapY);
    if (!tile) return undefined;
    let image = pictures.get(tile);
    if (!image && tile.pixels) {
        image = document.createElement("canvas");
        image.width = tile.width;
        image.height = tile.height;
        const pixels = new Uint8ClampedArray(tile.pixels.slice(0, tile.width * tile.height * 4));
        image.getContext("2d")?.putImageData(new ImageData(pixels, tile.width, tile.height), 0, 0);
        pictures.set(tile, image);
    }
    return image;
}
