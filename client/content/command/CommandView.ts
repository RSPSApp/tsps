import { Color } from "@runelite/awt/Color";
import { Perspective } from "@runelite/api/Perspective";
import { GLGraphics2D } from "@runelite/client/ui/overlay/GLGraphics2D";
import type { Summon, Summons } from "./SummonList";
import { buttons } from "../Buttons";
import type { Area, ScreenButton } from "../Buttons";
import { rowsOf } from "../PluginContent";
import { showOnMinimap, viewFrom, viewFromHigh, type MapMark } from "../Views";
import { put } from "../widgets";
import { client, ClientState, lookAt, MenuTargetType, npcSpot, onScreen, playerSpot, sendChat, showCross } from "../Game";
import type { CameraInputContext, ClientPlugin, MenuTransformContext, SimpleMenuEntry, Spot, WidgetActionEvent, WidgetOverlay, WidgetOverlayDrawContext } from "../Game";
import { drawMist } from "../Mist";

// The interface of the row has a hidden text that says who is out:
//   1|open|selected|mine|page|rows
// `open`: 1 while the player looks from above. `selected` and `mine`: the NPC numbers of who gets the next order and of all of them, with commas.
// `page`: the key that the interface shows, and after a # whatever makes it new. `rows`, with ; between them:
//   key~item~name~health~does~x,y,level~hears~about^about

const row = () => rowsOf("commandView")[0];
/** How far a member sees, in tiles: that of RemoteView on the server. */
const SIGHT = 15;
/** Almost straight down, in the numbers of a camera that may go further than the game's own (512 is as high as the game's). */
const PITCH = 660;
/** Tiles per second that the arrow keys move the view: slowly at first, and faster while they are held (milliseconds). */
const SPEED = 14, FAST = 40, FASTER_IN = 2500;
/** The view gets going and stops within about this many milliseconds, and below this many tiles per second it stands still. */
const GLIDE = 90, STILL = 0.3;
/** The land is loaded round the place where the view is after so many seconds, so it is there in time. */
const AHEAD = 0.5;
/** The server hears where the camera is when it moved so many tiles, and no more often than this. */
const TELL_TILES = 3, TELL_MS = 600;
/** The pictures of who is out, in a row on the chatbox, away from what the game says in the top corner about the thing under the mouse: a click picks one, and
 *  brings the camera there when it can't be seen. In layout units; the row starts so far from the left and stays so far above the chatbox. */
const CELL = 38, CELL_HIGH = 36, STRIP = { x: 6, above: 5 }, CHATBOX = 162 << 16;
/** The box in the corner of a picture that ticks one more. A click a bit beside it counts too. */
const TICK = 11, TICK_REACH = 15;
const PANEL = new Color(20, 24, 32, 150), PANEL_OVER = new Color(70, 80, 100, 190), BLACK = new Color(0, 0, 0), WHITE = new Color(255, 255, 255), SHADE = new Color(20, 24, 32, 110);
/** Gold is who gets the next order, and pale blue is yours too. */
const LISTENS = new Color(255, 210, 74, 230), LISTENS_FILL = new Color(255, 210, 74, 14), OTHERS = new Color(176, 204, 232, 130), HEALTH = new Color(96, 176, 90, 220);
const GOLD_DOT: MapMark["colour"] = [1, 0.82, 0.2, 1], PALE_DOT: MapMark["colour"] = [0.55, 0.8, 1, 1];
/** Only the corners of the tiles under somebody are drawn: this part of each side. */
const CORNER = 0.18;
/** They stay this far inside their tiles, so two that stand side by side don't touch. */
const INSET = 0.08;
/** A place this near the edge of the screen, as a part of it, counts as out of view. At the bottom the chat and the tab are in front of it. */
const EDGE = 0.08, BOTTOM = 0.28;
const NAME = "<col=ffff00>";
/** An order that waits for a click in the world. */
type Aim = "move" | "attack" | "gather" | "bring" | "special";
const AIMS: Aim[] = ["move", "attack", "gather", "bring", "special"];
/** An option that is done at once and isn't aimed. */
const NOW = / now$/;
/** What the text in the corner says, as with an item that you use: "Summon attack -> Goblin". */
const says = (order: string) => `Summon ${order}`, ON = "<col=ffffff>-></col> ", HERE = `${NAME}here`;


type State = { open: boolean; selected: number[]; mine: number[]; summons: Summons };
const NOTHING: State = { open: false, selected: [], mine: [], summons: { rows: [] } };
const numbers = (text = "") => text.split(",").filter(Boolean).map(Number);
/** An entry of the menu counts its tile from the edge of the loaded map, or from that of the world. */
const LOADED = 104;
const inWorld = (tile: number, base: number) => (tile < LOADED ? base + tile : tile);
const placeOf = (x: number, y: number) => `${inWorld(x, ClientState.baseX | 0)} ${inWorld(y, ClientState.baseY | 0)}`;
const rowOf = (row: string): Summon => { const [key, icon, name, health, does, at = "", hears, about = ""] = row.split("~"), [x, y, level] = numbers(at); return { key, icon: Number(icon), name, health: Number(health), does, at: at ? { x, y, level } : undefined, hears: hears === "1", about: about.split("^") }; };
const order = (text: string) => sendChat(`${row()?.says} ${text}`);

/** Orders for a place, which get the yellow cross of a walk. All others get the red one. */
const PLACE = /^(move|guard) /;

/** The orders that are aimed, and everyone seen from above while their owner looks there. */
export class CommandView implements ClientPlugin {
    private text = "";
    private page = "";
    private state = NOTHING;
    /** What the next click in the world means for who listens. Nothing: the click is the player's own, also from above. */
    private aim: Aim | undefined;
    /** The tile that the camera looks at. Nothing: the player, wherever they go. */
    private at: Spot | undefined;
    private held = 0;
    /** Whether Esc was down in the picture before: one press does one thing. */
    private escaped = false;
    /** How the view moves now, in tiles per second. */
    private drift = { x: 0, y: 0 };
    private told = { x: 0, y: 0, level: 0, when: 0 };
    private strip: Area | undefined;
    private cell = { w: CELL, h: CELL_HIGH };
    private before: { pitch: number; relaxed: boolean } | undefined;

    /** The markers under the feet: gold for who gets the next order. */
    readonly widgetOverlay: WidgetOverlay = {
        drawBelowWidgets: true,
        signature: () => (this.showAim(), this.read().open ? `${performance.now()}` : ""),
        draw: (context) => this.draw(context),
    };

    /** The icon of the order that waits has a white border. */
    private showAim() {
        const widgets = client()?.widgetManager, of = row();
        if (widgets && of) of.images.forEach(([plain, chosen], i) => put(widgets, widgets.getWidgetByUid((of.group << 16) | (of.icons + i)), { spriteId: this.aim === AIMS[i] ? chosen : plain }));
    }

    /** A press on one of the icons: the next click in the world is its target. A second press, or Esc, ends it. */
    handleWidgetAction({ widget, option }: WidgetActionEvent): boolean {
        const of = row(), aim = of && AIMS[(widget?.uid ?? 0) - ((of.group << 16) | of.buttons)];
        if (!aim || NOW.test(option ?? "")) return false;
        this.aim = this.aim === aim ? undefined : aim;
        return true;
    }
    /** What a row or a button of the interface is, in a box while the mouse is on it. */
    hint = ({ uid }: { uid: number }): string[] | undefined => {
        const of = row();
        if (!of || uid >>> 16 !== of.group) return undefined;
        const component = uid & 0xffff, at = component - of.list.first;
        return at >= 0 && of.list.clicks.includes(at % of.list.each) ? this.summons().rows[Math.floor(at / of.list.each)]?.about : of.hints[component - of.buttons];
    };
    /** Everything that is out, for the list under the orb. */
    summons = (): Summons => this.read().summons;

    private read(): State {
        const of = row(), text = String((of && client()?.widgetManager?.getWidgetByUid((of.group << 16) | of.state)?.text) ?? "");
        if (text !== this.text) {
            this.text = text;
            const [, open, selected, mine, page = "", rows = ""] = text.split("|");
            const was = this.state.open;
            this.state = text ? { open: open === "1", selected: numbers(selected), mine: numbers(mine), summons: { rows: rows.split(";").filter(Boolean).map(rowOf) } } : NOTHING;
            // Who picks a company, also in the tab, wants to see it.
            if (was && this.state.open && page !== this.page) this.show(this.state.summons.rows.find(({ key }) => key === page.split("#")[0]));
            this.page = page;
            if (was !== this.state.open || !this.state.mine.length) this.aim = undefined;
        }
        return this.state;
    }

    /** Brings the camera to this one, or back to the player. */
    private goTo(at: { x: number; y: number; level: number } | undefined) { this.drift = { x: 0, y: 0 }; this.at = at && { x: at.x + 0.5, y: at.y + 0.5, level: at.level }; }

    /** Brings the camera to this one when it can't be seen now. */
    private show(one: Summon | undefined) {
        const game = client(), at = one?.at && { x: one.at.x + 0.5, y: one.at.y + 0.5, level: one.at.level };
        if (!one || !at || !game) return;
        const { width, height } = game.renderer.canvas, point = onScreen(game, at), inside = (value: number, size: number, end = EDGE) => value > size * EDGE && value < size * (1 - end);
        if (!point || !inside(point.x, width) || !inside(point.y, height, BOTTOM)) this.goTo(one.at);
    }

    /** The minimap goes with the view: a click on it goes there, and it has a dot for everyone that is out. */
    private showMap(level: number) {
        const marks = this.state.summons.rows.flatMap(({ at, hears }): MapMark[] => (at ? [{ x: at.x + 0.5, y: at.y + 0.5, colour: hears ? GOLD_DOT : PALE_DOT }] : []));
        // Gold on top.
        marks.sort((a, b) => Number(a.colour === GOLD_DOT) - Number(b.colour === GOLD_DOT));
        showOnMinimap({ at: this.at, marks, press: (x, y) => this.goTo({ x, y, level }) });
    }

    // ---- The row of pictures: you first, then everyone that is out, and with more than one of them a last one for all ----

    private rows = (): Summon[] => this.state.summons.rows.filter(({ at }) => at);
    private strips = (): { icon: number; name: string; row?: Summon; press(more: boolean): void }[] => {
        const rows = this.rows(), all = { icon: 0, name: "All of them", press: () => order("pick all") };
        return [
            { icon: row()?.item ?? 0, name: "You", press: () => this.goTo(undefined) },
            ...rows.map((row) => ({ icon: row.icon, name: row.name, row, press: (more: boolean) => {
                if (more) return order(`tick ${row.key}`);
                // Picked again it comes to the middle.
                if (row.hears && rows.filter(({ hears }) => hears).length === 1) return this.goTo(row.at);
                this.show(row);
                return order(`pick ${row.key}`);
            } })),
            ...rows.length > 1 ? [all] : [],
        ];
    };
    private cellAt = (x: number): number => (this.strip ? Math.floor((x - this.strip.x) / this.cell.w) : -1);
    /** Whether the mouse is on the box in the corner of a picture. */
    private onTick = ({ x, y }: { x: number; y: number }): boolean => {
        if (!this.strip) return false;
        const right = this.cell.w - (x - this.strip.x) % this.cell.w, down = y - this.strip.y;
        return right / this.cell.w * CELL - 2 < TICK_REACH && down / this.cell.h * CELL_HIGH < TICK_REACH;
    };
    readonly button: ScreenButton = {
        area: () => (this.state.open ? this.strip : undefined),
        press: (at, more) => this.strips()[this.cellAt(at.x)]?.press(more || this.onTick(at)),
    };
    private drawStrip(context: WidgetOverlayDrawContext) {
        const cells = this.strips(), size = context.inputScale?.() ?? { x: 1, y: 1 }, mouse = buttons.pointer(), over = buttons.look(this.button) ? this.cellAt(mouse.x) : -1;
        this.cell = { w: CELL * size.x, h: CELL_HIGH * size.y };
        const chat = client()?.widgetManager?.getWidgetByUid(CHATBOX), left = chat?._absX ?? 0, bottom = chat?._absY ?? client()!.renderer.canvas.height;
        this.strip = { x: left + STRIP.x * size.x, y: bottom - (CELL_HIGH + STRIP.above) * size.y, w: cells.length * this.cell.w, h: this.cell.h };
        const graphics = new GLGraphics2D(context, { x: this.strip.x, y: this.strip.y, scaleX: size.x, scaleY: size.y });
        const fill = (colour: Color, x: number, y: number, w: number, h: number) => { graphics.setColor(colour); graphics.fillRect(x, y, w, h); };
        const text = (words: string, x: number, y: number) => { for (const [colour, by] of [[BLACK, 1], [WHITE, 0]] as [Color, number][]) { graphics.setColor(colour); graphics.drawString(words, x + by, y + by); } };
        cells.forEach(({ icon, name, row }, i) => {
            const left = i * CELL, wide = CELL - 2, image = icon ? context.itemImage?.(icon, 1, 1) : undefined;
            fill(i === over ? PANEL_OVER : PANEL, left, 0, wide, CELL_HIGH);
            if (image) graphics.drawImage(image, left, 1);
            else text("All", left + 11, 23);
            if (row) {
                // Who doesn't listen is a bit darker, and who does has a gold line and tick.
                if (!row.hears && i !== over) fill(SHADE, left, 0, wide, CELL_HIGH);
                fill(HEALTH, left, CELL_HIGH - 3, Math.ceil(wide * row.health / 100), 1);
                if (row.hears) fill(LISTENS, left, CELL_HIGH - 2, wide, 2);
                const x = left + wide - TICK - 2;
                fill(row.hears ? LISTENS : i === over ? WHITE : OTHERS, x, 2, TICK, TICK);
                fill(BLACK, x + 1, 3, TICK - 2, TICK - 2);
                if (row.hears) fill(LISTENS, x + 3, 5, TICK - 6, TICK - 6);
            }
            if (i === over) text(row && this.onTick(mouse) ? `${row.hears ? "Leave out" : "Add"} ${name}` : name, 0, -5);
        });
        return graphics.drawn;
    }

    /** Where an NPC stands, and the tiles under it on the screen. */
    private feetOf(game: any, index: number) {
        const spot = npcSpot(game, index);
        return spot && { spot, tiles: Perspective.getCanvasTileAreaPoly(game, spot.x - spot.size / 2, spot.y - spot.size / 2, spot.level, spot.size) };
    }

    private draw(context: WidgetOverlayDrawContext) {
        const game = client(), { open, selected, mine } = this.read();
        if (!open || !game) { this.strip = undefined; return []; }
        const me = playerSpot(game), feet = mine.map((index) => ({ index, at: this.feetOf(game, index) }));
        drawMist(context, game, [...me ? [me] : [], ...feet.flatMap(({ at }) => (at ? [at.spot] : []))].filter(({ level }) => level === (this.at ?? me)?.level), SIGHT);
        const graphics = new GLGraphics2D(context);
        for (const { index, at } of feet) if (at?.tiles) this.drawCorners(context, graphics, at.tiles, selected.includes(index));
        return [{ x: 0, y: 0, w: game.renderer.canvas.width, h: game.renderer.canvas.height }, ...this.drawStrip(context)];
    }
    /** The corners of the tiles under somebody of yours: thin and pale, or gold with a glow for who listens. */
    private drawCorners(context: WidgetOverlayDrawContext, graphics: GLGraphics2D, tiles: { points: ReadonlyArray<readonly [number, number]> }, listens: boolean) {
        const middle = [0, 1].map((axis) => tiles.points.reduce((sum, point) => sum + point[axis], 0) / tiles.points.length);
        const points = tiles.points.map((point) => point.map((value, axis) => value + (middle[axis] - value) * INSET) as [number, number]), colour = (listens ? LISTENS : OTHERS).toRgba(), way = (from: readonly number[], to: readonly number[]) => [from[0] + (to[0] - from[0]) * CORNER, from[1] + (to[1] - from[1]) * CORNER];
        if (listens) { graphics.setColor(LISTENS_FILL); graphics.fill(tiles as any); }
        points.forEach((corner, i) => (context.renderer as any).drawPolyline([way(corner, points[(i + 3) % 4]), corner, way(corner, points[(i + 1) % 4])], listens ? 1.5 : 1, colour, false));
    }

    /** Every frame, before the camera is placed. */
    handleCameraKeys({ camera, input, deltaTime }: CameraInputContext): boolean {
        const game = client(), open = this.read().open, escape = input.isKeyDown("Escape"), pressed = escape && !this.escaped && !game?.menuOpen;
        this.escaped = escape;
        // The first Esc drops the order that waits, the next one ends the view.
        if (pressed && this.aim) this.aim = undefined;
        else if (pressed && open) order("orb");
        if (!open) {
            if (this.before) {
                lookAt(game, undefined);
                viewFrom(undefined);
                viewFromHigh(false);
                showOnMinimap(undefined);
                camera.setPitchRelaxed(this.before.relaxed);
                camera.snapToPitch(this.before.pitch);
                this.before = undefined;
            }
            return false;
        }
        const index = game.playerEcs.getIndexForServerId(game.controlledPlayerServerId);
        if (index === undefined) return false;
        if (!this.before) {
            this.before = { pitch: camera.pitch, relaxed: camera.isPitchRelaxed };
            this.goTo(undefined);
            this.told = { x: 0, y: 0, level: 0, when: 0 };
        }
        camera.setPitchRelaxed(true);
        viewFromHigh(true);
        camera.snapToPitch(PITCH, PITCH);
        const me = playerSpot(game);
        if (!me) return false;
        const held = (key: string) => input.isKeyDown(key), time = Math.min(deltaTime, 100);
        const right = Number(held("ArrowRight")) - Number(held("ArrowLeft")), up = Number(held("ArrowUp")) - Number(held("ArrowDown"));
        this.held = right || up ? this.held + time : 0;
        // Up on the screen is where the camera looks, however it is turned.
        const angle = camera.yaw * Math.PI / 1024, speed = SPEED + (FAST - SPEED) * Math.min(1, this.held / FASTER_IN), { drift } = this, part = 1 - Math.exp(-time / GLIDE);
        drift.x += ((right * Math.cos(angle) - up * Math.sin(angle)) * speed - drift.x) * part;
        drift.y += ((up * Math.cos(angle) + right * Math.sin(angle)) * speed - drift.y) * part;
        if (right || up || Math.hypot(drift.x, drift.y) > STILL) {
            const from = this.at ?? me, inWorldOnly = (value: number) => Math.max(1, Math.min(16382, value));
            this.at = { x: inWorldOnly(from.x + drift.x * time / 1000), y: inWorldOnly(from.y + drift.y * time / 1000), level: from.level };
        } else drift.x = drift.y = 0;
        const at = this.at ?? me;
        lookAt(game, at);
        viewFrom(this.at && { x: Math.floor(at.x + this.drift.x * AHEAD), y: Math.floor(at.y + this.drift.y * AHEAD) });
        this.showMap(at.level);
        this.tell(at);
        return true;
    }

    /** The server sends the NPCs and players of the place where the camera is. */
    private tell({ x, y, level }: Spot) {
        const { told } = this, now = performance.now();
        if (now - told.when < TELL_MS || level === told.level && Math.max(Math.abs(x - told.x), Math.abs(y - told.y)) < TELL_TILES) return;
        this.told = { x, y, level, when: now };
        order(`look ${Math.floor(x)} ${Math.floor(y)} ${level}`);
    }

    /**
     * A click on a member picks its company at once, wherever it stands. When there is something else to click there, a monster,
     * a tree or an item, that comes first: the members often stand in front of it.
     */
    private membersFirst(entries: SimpleMenuEntry[], mine: number[]): SimpleMenuEntry[] {
        const member = ({ npcServerId }: SimpleMenuEntry) => npcServerId !== undefined && mine.includes(npcServerId);
        if (!entries.some(member)) return entries;
        const plain = ({ option }: SimpleMenuEntry) => option === "Walk here" || option === "Examine", last = entries.filter(({ option }) => option === "Cancel");
        const others = entries.filter((entry) => !member(entry) && !last.includes(entry));
        const members = entries.filter(member).map((entry) => (entry.option === "Command" ? { ...entry, onClick: () => order(`select ${entry.npcServerId}`) } : entry));
        members.sort((a, b) => Number(b.option === "Command") - Number(a.option === "Command"));
        return [...others.filter((entry) => !plain(entry)), ...members, ...others.filter(plain), ...last];
    }

    /** What an entry of the menu is a target for, as the text of the order, or nothing. */
    private targetOf(aim: Aim, { option, targetType, npcServerId, playerServerId, targetId, target, mapX, mapY }: SimpleMenuEntry): string | undefined {
        const place = mapX === undefined || mapY === undefined ? undefined : placeOf(mapX, mapY);
        if (aim === "move") return option === "Walk here" && place ? `move ${place}` : undefined;
        if (aim === "attack" || aim === "special") return targetType === MenuTargetType.NPC && option === "Attack" ? `${aim} ${npcServerId}` : undefined;
        if (targetType === MenuTargetType.NPC && npcServerId !== undefined) {
            return (aim === "gather" ? /fishing spot/i.test(target ?? "") : option === "Bank") ? `${aim} npc ${npcServerId}` : undefined;
        }
        if (aim === "bring" && targetType === MenuTargetType.PLAYER && playerServerId !== undefined) return `bring player ${playerServerId}`;
        if (targetType !== MenuTargetType.LOC || !place) return undefined;
        return (aim === "gather" ? /^(chop|mine|cut|pick)/i.test(option) : option === "Bank" || /deposit/i.test(option) || /bank (booth|chest)|deposit box/i.test(target ?? "")) ? `${aim} ${targetId} ${place}` : undefined;
    }

    /** While an order waits, a click is its target. Else it is the player's own; from above, what a company can do there is under that in the right-click menu. */
    transformMenuEntries(entries: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[] {
        if (context.surface !== "world") return entries;
        const { open, mine } = this.read(), aim = this.aim;
        if (!open && !aim) return this.membersFirst(entries, mine);
        const orders: SimpleMenuEntry[] = [], seen = new Set<string>();
        const add = (option: string, target: string | undefined, text: string, cross: "red" | "yellow" | undefined = PLACE.test(text) ? "yellow" : "red") => {
            if (seen.has(text)) return;
            seen.add(text);
            orders.push({ option, target: target && ON + target, deprioritized: !waits, onClick: () => { this.aim = undefined; if (cross) showCross(cross); order(text); } });
        };
        const addPlain = (option: string, target: string | undefined, text: string) => { orders.push({ option, target, onClick: () => order(text) }); };
        const others = entries.filter(({ npcServerId }) => npcServerId === undefined || !mine.includes(npcServerId));
        const offer = (kind: Aim) => { for (const entry of others) { const text = this.targetOf(kind, entry); if (text) add(says(kind), kind === "move" ? HERE : entry.target, text); } };
        const waits = aim, rest = entries.filter(({ option }) => option === "Cancel");
        if (waits) offer(waits);
        if (waits === "bring") add(says("bring"), `${NAME}yourself`, "bring me");
        // A special move also works without a target, such as one that heals: then it is round themselves.
        if (waits === "special" && !orders.length) add(says("special"), HERE, "special");
        // Nothing there for it: the click does nothing, and the order goes on waiting.
        if (waits && !orders.length) orders.push({ option: says(waits), target: ON, onClick: () => undefined });
        if (!open) return [...orders, ...rest.map((entry) => ({ ...entry, onClick: () => { this.aim = undefined; } }))];
        // The player's own clicks come first, as always. A member is there to be picked.
        const pick = (entry: SimpleMenuEntry): SimpleMenuEntry => ({ option: "Select", target: entry.target, onClick: () => order(`pick npc ${entry.npcServerId}`) }), isMine = ({ npcServerId }: SimpleMenuEntry) => npcServerId !== undefined && mine.includes(npcServerId);
        if (waits) orders.push(...entries.filter((entry) => isMine(entry) && entry.option === "Command").map(pick));
        else for (const entry of this.membersFirst(entries, mine)) {
            if (isMine(entry)) { if (entry.option === "Command") orders.push(pick(entry)); }
            else if (entry.option !== "Cancel" && entry.option !== "Examine") orders.push(entry);
        }
        for (const { npcServerId, target, option } of entries) if (option === "Command" && npcServerId !== undefined && mine.includes(npcServerId)) addPlain(this.state.selected.includes(npcServerId) ? "Leave out" : "Add", target, `tick npc ${npcServerId}`);
        for (const kind of ["move", "attack", "gather", "bring", "special"] as Aim[]) offer(kind);
        const ground = others.find(({ option }) => option === "Walk here");
        if (ground?.mapX !== undefined && ground.mapY !== undefined) add(says("guard"), HERE, `guard ${placeOf(ground.mapX, ground.mapY)}`);
        add(says("follow"), `${NAME}you`, "follow");
        add(says("bring"), `${NAME}yourself`, "bring me");
        add("Stop looking", undefined, "orb", undefined);
        return [...orders, ...entries.filter(({ option }) => option === "Examine"), ...rest];
    }
}
