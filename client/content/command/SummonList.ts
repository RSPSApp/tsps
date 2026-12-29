import { Color } from "@runelite/awt/Color";
import { GLGraphics2D } from "@runelite/client/ui/overlay/GLGraphics2D";
import { buttons } from "../Buttons";
import type { Area, ScreenButton } from "../Buttons";
import type { ClientPlugin, OverlayMenuEntry, WidgetOverlay, WidgetOverlayDrawContext } from "../Game";
import type { OrbUse } from "../Orb";
import { rowsOf } from "../PluginContent";
import { sendChat } from "../Game";

/** One line of the list, as the server says it (CommandView.ts): its key, the item on its picture, its name, its health from 0 to 100, what it does, whether
 *  it is ticked, what to know about it, and where it is while its owner looks into the Orb of command. */
export type Summon = { key: string; icon: number; name: string; health: number; does: string; at?: { x: number; y: number; level: number }; hears?: boolean; about?: string[] };
export type Summons = { rows: Summon[] };

const ALL = "all";
const row = () => rowsOf("commandView")[0];
/** The one that is left to the orb itself, and what that says. */
const own = () => row()?.own;
/** The look of the game's own right-click menu. */
const FACE = new Color(93, 84, 71), BLACK = new Color(0, 0, 0), WHITE = new Color(255, 255, 255), GOLD = new Color(255, 210, 74), OVER = new Color(255, 255, 0), QUIET = new Color(200, 192, 168);
const GREEN = new Color(57, 125, 59), RED = new Color(115, 6, 6), SHADE = new Color(0, 0, 0, 60);
const FONT = { id: 494, scale: 1 }, BOLD = { id: 496, scale: 1 };
const WIDTH = 176, HEAD = 18, ROW = 28, PICTURE = 0.72;

/** Who is out, as a list under an orb: a click on the orb opens it, a click on a line picks that one and opens the tab. */
export class SummonList implements ClientPlugin, OrbUse {
    /** Where the orb was when it was pressed. Nothing: the list is closed. */
    private orb: Area | undefined;
    private drawn: Area | undefined;
    private scale = { x: 1, y: 1 };

    constructor(private readonly read: () => Summons) {}

    /** The first line is for all of them together. */
    private lines(): Summon[] {
        const { rows } = this.read();
        return rows.length > 1 ? [{ key: ALL, icon: -1, name: "All summons", health: -1, does: `${rows.length} are out` }, ...rows] : rows;
    }

    // ---- What the orb does (Orb.ts) ----

    press(orb: Area): boolean {
        const { rows } = this.read();
        // With only its own one the orb works as it always did.
        if (!rows.length || rows.length === 1 && rows[0].key === own()?.key) return false;
        this.orb = this.orb ? undefined : orb;
        return true;
    }

    /** The options of the orb are for who is ticked. */
    menu(): OverlayMenuEntry[] | undefined {
        const { rows } = this.read(), ticked = rows.filter(({ hears }) => hears), one = ticked.length === 1 ? ticked[0] : undefined;
        if (!rows.length || one && one.key === own()?.key) return undefined;
        const target = one?.name ?? (ticked.length === rows.length ? "All summons" : `${ticked.length} summons`);
        const say = (option: string, text: string) => ({ option, target, onClick: () => sendChat(`${row()?.says} ${text}`) });
        return [say("Details", "open"), say("Call", "call"), say("Follow", "follow"), say("Stay", "hold"), say("Cast special", "special"), say("Dismiss", "dismiss")];
    }

    // ---- The list ----

    readonly button: ScreenButton = {
        area: () => (this.orb ? this.drawn : undefined),
        press: ({ y }) => {
            const line = this.lines()[this.lineAt(y)];
            if (!line) return;
            this.orb = undefined;
            sendChat(line.key === own()?.key ? own()!.says : `${row()?.says} open ${line.key}`);
        },
        pressElsewhere: () => { this.orb = undefined; },
    };

    private lineAt = (y: number): number => (this.drawn ? Math.floor(((y - this.drawn.y) / this.scale.y - HEAD) / ROW) : -1);

    readonly widgetOverlay: WidgetOverlay = {
        signature: () => {
            const { rows } = this.read();
            if (!rows.length) this.orb = undefined;
            return this.orb ? `${JSON.stringify(rows)}${buttons.look(this.button) && this.lineAt(buttons.pointer().y)}` : "";
        },
        draw: (context) => this.draw(context),
    };

    private draw(context: WidgetOverlayDrawContext) {
        const { orb } = this;
        if (!orb) { this.drawn = undefined; return []; }
        const lines = this.lines(), all = lines.every(({ key, hears }) => key === ALL || hears), height = HEAD + lines.length * ROW + 3;
        const scale = this.scale = { x: orb.w / 57, y: orb.h / 34 };
        const w = WIDTH * scale.x, h = height * scale.y;
        const x = Math.max(0, Math.round(orb.x + orb.w - w)), y = Math.round(orb.y + orb.h + 2 * scale.y);
        this.drawn = { x, y, w, h };
        const graphics = new GLGraphics2D(context, { x, y, scaleX: scale.x, scaleY: scale.y }, FONT), over = buttons.look(this.button) ? this.lineAt(buttons.pointer().y) : -1;
        const fill = (colour: Color, left: number, top: number, wide: number, high: number) => { graphics.setColor(colour); graphics.fillRect(left, top, wide, high); };
        const text = (words: string, left: number, base: number, colour: Color) => {
            graphics.setColor(BLACK);
            graphics.drawString(words, left + 1, base + 1);
            graphics.setColor(colour);
            graphics.drawString(words, left, base);
        };
        fill(BLACK, 0, 0, WIDTH, height);
        fill(FACE, 1, HEAD, WIDTH - 2, height - HEAD - 1);
        graphics.setFont(BOLD);
        graphics.setColor(FACE);
        graphics.drawString("Choose a summon", 5, 14);
        graphics.setFont(FONT);
        lines.forEach(({ key, icon, name, health, does, hears }, i) => {
            const top = HEAD + 1 + i * ROW;
            if (i === over) fill(SHADE, 1, top, WIDTH - 2, ROW);
            const image = icon > 0 ? context.itemImage?.(icon, 1, 1) : undefined;
            if (image) new GLGraphics2D(context, { x: x + 4 * scale.x, y: y + (top + 2) * scale.y, scaleX: scale.x * PICTURE, scaleY: scale.y * PICTURE }).drawImage(image, 0, 0);
            text(name, 34, top + 12, i === over ? OVER : (key === ALL ? all : hears && !all) ? GOLD : WHITE);
            text(does, 34, top + 23, QUIET);
            if (health < 0) return;
            fill(BLACK, WIDTH - 45, top + 5, 40, 6);
            fill(RED, WIDTH - 44, top + 6, 38, 4);
            fill(GREEN, WIDTH - 44, top + 6, Math.ceil(38 * health / 100), 4);
        });
        return [this.drawn];
    }
}
