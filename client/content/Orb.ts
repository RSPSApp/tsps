import { Color } from "@runelite/awt/Color";
import { GLGraphics2D } from "@runelite/client/ui/overlay/GLGraphics2D";
import { OverlayPosition } from "@runelite/client/ui/overlay/OverlayPosition";
import { buttons } from "./Buttons";
import type { Area, ScreenButton } from "./Buttons";
import { client, sendChat } from "./Game";
import type { OverlayMenuEntry, ClientPlugin, WidgetOverlay, WidgetOverlayDrawContext } from "./Game";
import { rowsOf, type OrbRow } from "./PluginContent";
import { isInTab } from "./Windows";

/** The frame of the game's own orbs, and the one with the mouse on it. */
const FRAME = 1071, FRAME_OVER = 1072;
/** An orb as interface 160 draws it: its frame, its ball, the icon on it and the middle and baseline of its number. */
const WIDTH = 57, HEIGHT = 34, BALL_X = 27, BALL_Y = 4, BALL_SIZE = 26, ICON_SIZE = 20, TEXT_X = 14.5, TEXT_Y = 29;
/** The font of the numbers of the other orbs. */
const FONT = { id: 494, scale: 1 };
/** The special attack orb, the last in the row around the minimap, and the place of the next one: against that orb and the map. More orbs go below it. */
const SPECIAL_ORB = (160 << 16) | 34, NEXT_X = 36, NEXT_Y = 22;
/** The orbs of so many rows can be there. */
export const ORBS = 3;

type Level = { currentLevel: number; baseLevel: number };

/** The colours of the number: above 75 percent green, above 50 yellow, above 25 orange, and red. */
const COLOURS: [number, Color][] = [[0.75, new Color(0, 255, 0)], [0.5, new Color(255, 255, 0)], [0.25, new Color(255, 152, 31)], [-1, new Color(255, 0, 0)]];
const colourOf = (part: number) => COLOURS.find(([above]) => part > above)![1];
/** Over the ball while nothing is out, and while it is pressed. */
const ASLEEP = new Color(0, 0, 0, 95), PRESSED = new Color(0, 0, 0, 70);

/** What something else does with an orb: a click on it (true when it did something) and its right-click options. */
export type OrbUse = { press(orb: Area): boolean; menu(): OverlayMenuEntry[] | undefined };

/** How much is left of a plugin's skill, as an orb at the minimap (a row of the kind orb). A click says the row's command; Alt-drag moves the orb. */
export class Orb implements ClientPlugin {
    private images = 0;
    private drawn: Area | undefined;

    /** `use`: who has the orb of this name now, before the row itself. */
    constructor(private readonly index: number, private readonly use: (name: string) => OrbUse | undefined) {}

    private row = (): OrbRow | undefined => rowsOf("orb")[this.index];
    private level = (): Level | undefined => { const row = this.row(); return row && client()?.skillsMap?.get(row.skill); };
    private awake = (): boolean => { const groups = this.row()?.awake; return !groups || isInTab(groups); };

    /** Its own place, in device pixels. Nothing while the orbs around the minimap are hidden. */
    private beside() {
        const manager = client()?.widgetManager, orb = manager?.getWidgetByUid(SPECIAL_ORB);
        if (!orb || manager.isEffectivelyHidden(SPECIAL_ORB) || !(orb._absWidth > 0) || !orb.width || !orb.height) return undefined;
        const scaleX = orb._absWidth / orb.width, scaleY = orb._absHeight / orb.height;
        return { x: Math.round(orb._absX + NEXT_X * scaleX), y: Math.round(orb._absY + (NEXT_Y + this.index * HEIGHT) * scaleY), scaleX, scaleY };
    }

    readonly button: ScreenButton = {
        area: () => (this.level() && !client()?.widgetManager?.isEffectivelyHidden?.(SPECIAL_ORB) ? this.drawn : undefined),
        press: () => { const row = this.row()!; if (!this.use(row.name)?.press(this.drawn!)) sendChat(row.press); },
    };

    readonly widgetOverlay: WidgetOverlay = {
        movable: { name: `PluginOrb${this.index || ""}`, position: OverlayPosition.BELOW_MINIMAP, place: () => this.beside() },
        signature: () => {
            const now = this.level(), at = this.beside();
            return now ? `${now.currentLevel}/${now.baseLevel}/${this.images}/${this.awake() ? 1 : 0}${buttons.look(this.button)}/${at?.x},${at?.y},${at?.scaleX}` : "";
        },
        draw: (context) => this.draw(context),
        menuEntries: () => {
            const row = this.row();
            if (!row) return [];
            return this.use(row.name)?.menu() ?? row.options.map(([option, says]) => ({ option, target: row.target, onClick: () => sendChat(says) }));
        },
    };

    private draw(context: WidgetOverlayDrawContext) {
        const now = this.level(), row = this.row();
        if (!now || !row) return [];
        const look = buttons.look(this.button), frame = context.sprite(look ? FRAME_OVER : FRAME), full = context.sprite(row.ball), icon = context.sprite(row.icon), empty = context.sprite(row.empty);
        // An image that is still loading makes the next check draw again.
        this.images = [frame, full, icon, empty].filter(Boolean).length;
        const at = context.place(this.widgetOverlay, WIDTH, HEIGHT);
        this.drawn = at && { x: at.x, y: at.y, w: WIDTH * at.scaleX, h: HEIGHT * at.scaleY };
        if (!at) return [];
        const { renderer } = context, x = (value: number) => at.x + value * at.scaleX, y = (value: number) => at.y + value * at.scaleY;
        const part = Math.max(0, Math.min(1, now.currentLevel / now.baseLevel));
        if (frame) renderer.drawTexture(frame, at.x, at.y, WIDTH * at.scaleX, HEIGHT * at.scaleY);
        const ball = (image: typeof full, share: number) => image && renderer.drawTexture(image, x(BALL_X), y(BALL_Y), BALL_SIZE * at.scaleX, BALL_SIZE * share * at.scaleY, 1, share);
        ball(full, 1);
        ball(empty, 1 - part);
        const graphics = new GLGraphics2D(context, at, FONT), shade = look === "down" ? PRESSED : this.awake() ? null : ASLEEP;
        const middle = (BALL_SIZE - ICON_SIZE) / 2;
        if (icon) renderer.drawTexture(icon, x(BALL_X + middle), y(BALL_Y + middle), ICON_SIZE * at.scaleX, ICON_SIZE * at.scaleY);
        if (shade) {
            graphics.setColor(shade);
            graphics.fillOval(BALL_X, BALL_Y, BALL_SIZE, BALL_SIZE);
        }
        const text = String(now.currentLevel);
        const left = Math.round(TEXT_X - graphics.getFontMetrics().stringWidth(text) / 2);
        graphics.setColor(Color.BLACK);
        graphics.drawString(text, left + 1, TEXT_Y + 1);
        graphics.setColor(colourOf(part));
        graphics.drawString(text, left, TEXT_Y);
        return [{ x: at.x, y: at.y, w: WIDTH * at.scaleX, h: HEIGHT * at.scaleY }];
    }
}
