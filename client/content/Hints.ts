import { Color } from "@runelite/awt/Color";
import { GLGraphics2D } from "@runelite/client/ui/overlay/GLGraphics2D";
import { attempt } from "./Hooks";
import { buttons } from "./Buttons";
import { client, collectInputWidgetsAtPoint } from "./Game";
import type { ClientPlugin, WidgetNode, WidgetOverlay, WidgetOverlayDrawContext } from "./Game";
import { contentRevision } from "./PluginContent";
import { extrasOf, type WidgetExtras } from "./Windows";

/** More hints than those in the interfaces themselves. Nothing: it isn't yours, or there is nothing to say. */
export type Hint = (widget: WidgetNode) => string[] | undefined;
type Needs = NonNullable<WidgetExtras["needs"]>;
type Box = { widget: any; lines?: string[]; needs?: Needs };

/** The look of the box that the game shows over a skill. */
const FACE = new Color(255, 255, 160), BLACK = new Color(0, 0, 0), FONT = { id: 494, scale: 1 };
const LINE = 13, EDGE = 4, LETTER = 5.6, BELOW = 20;
/** And of the one with what something needs: up to four items in a row. */
const NEEDS = { wide: 180, row: 4, step: 43, high: 48, line: 14, face: new Color(0x2e, 0x2b, 0x23), edge: new Color(0x0e, 0x0e, 0x0c), inner: new Color(0x72, 0x64, 0x51), title: new Color(255, 152, 31), text: new Color(255, 152, 31), enough: new Color(0, 255, 0), short: new Color(255, 0, 0) };
const TITLE_FONT = { id: 495, scale: 1 };

function carried(item: number): number {
    let count = 0;
    for (const slot of client().inventory?.getSlots?.() ?? []) if (slot?.itemId === item) count += slot.quantity;
    return count;
}

/** The boxes at the mouse for the windows of plugins. */
class Hints implements ClientPlugin {
    private readonly rows: Hint[] = [];
    /** Asks this too from now on, until the function that this gives is called. */
    add(hint: Hint): () => void {
        this.rows.push(hint);
        return () => { this.rows.splice(this.rows.indexOf(hint) >>> 0, 1); };
    }

    private box(): Box | undefined {
        const game = client(), mouse = buttons.pointer();
        if (!contentRevision() || !game?.widgetManager || game.menuOpen || !(mouse.x >= 0)) return undefined;
        for (const widget of collectInputWidgetsAtPoint(game.widgetManager, mouse.x, mouse.y)) {
            const extras = extrasOf(widget);
            if (extras?.needs) return { widget, needs: extras.needs };
            const lines = extras?.hint ?? this.rows.map((ask) => attempt(() => ask(widget))).find((said) => said?.length);
            if (!lines) continue;
            // The box says it already: not also the name of its option at the mouse.
            (widget as any).suppressHoverText = true;
            return { widget, lines };
        }
        return undefined;
    }

    readonly widgetOverlay: WidgetOverlay = {
        signature: () => {
            const box = this.box(), { x, y } = buttons.pointer();
            if (!box) return "";
            return box.lines ? `${box.lines.join()}${x},${y}` : `${box.widget.uid}/${box.widget._absY}/${box.needs!.items.map(([item]) => carried(item))}/${this.images}`;
        },
        draw: (context) => {
            const box = this.box();
            if (!box) return [];
            return box.lines ? this.drawLines(context, box.lines) : this.drawNeeds(context, box.widget, box.needs!);
        },
    };

    private drawLines(context: WidgetOverlayDrawContext, lines: string[]) {
        const { x, y } = buttons.pointer(), { width, height } = client()?.renderer?.canvas ?? { width: 0, height: 0 };
        const size = context.inputScale?.() ?? { x: 1, y: 1 }, wide = Math.ceil(Math.max(...lines.map(({ length }) => length)) * LETTER) + 2 * EDGE, high = lines.length * LINE + 2 * EDGE - 2;
        const w = wide * size.x, h = high * size.y, below = y + BELOW * size.y;
        const area = { x: Math.max(0, Math.min(x - w / 2, width - w)), y: below + h > height ? y - h - 4 : below, w, h };
        const graphics = new GLGraphics2D(context, { x: area.x, y: area.y, scaleX: size.x, scaleY: size.y }, FONT);
        graphics.setColor(BLACK);
        graphics.fillRect(0, 0, wide, high);
        graphics.setColor(FACE);
        graphics.fillRect(1, 1, wide - 2, high - 2);
        graphics.setColor(BLACK);
        lines.forEach((line, i) => graphics.drawString(line, EDGE, EDGE + 11 + i * LINE));
        return [area];
    }

    /** Pictures that are there: one that is still loading draws the box again. */
    private images = 0;
    private drawNeeds(context: WidgetOverlayDrawContext, widget: any, { product, level, items }: Needs) {
        const { width, height } = client().renderer.canvas, scaleX = widget._absWidth / widget.width || 1, scaleY = widget._absHeight / widget.height || 1;
        const measure = new GLGraphics2D(context, { x: 0, y: 0, scaleX, scaleY }, TITLE_FONT).getFontMetrics();
        const title: string[] = [""];
        for (const word of `Level ${level}: ${client().objTypeLoader?.load(product)?.name ?? ""}`.split(" ")) {
            const longer = `${title[title.length - 1]} ${word}`.trim();
            if (measure.stringWidth(longer) <= NEEDS.wide - 12) title[title.length - 1] = longer;
            else title.push(word);
        }
        const rows = Math.ceil(items.length / NEEDS.row), head = 6 + title.length * NEEDS.line, high = head + (rows ? NEEDS.line + 2 + rows * NEEDS.high : 6);
        const w = NEEDS.wide * scaleX, h = high * scaleY, middle = widget._absX + widget._absWidth / 2, below = widget._absY + (widget.height + 34) * scaleY;
        const area = { x: Math.max(0, Math.min(Math.round(middle - w / 2), width - w)), y: Math.round(below + h > height ? widget._absY - h - 4 * scaleY : below), w, h };
        const graphics = new GLGraphics2D(context, { x: area.x, y: area.y, scaleX, scaleY }, TITLE_FONT);
        [NEEDS.edge, NEEDS.inner, NEEDS.face].forEach((colour, i) => { graphics.setColor(colour); graphics.fillRect(i, i, NEEDS.wide - 2 * i, high - 2 * i); });
        const text = (words: string, base: number, colour: Color, centre = NEEDS.wide / 2) => {
            const left = Math.round(centre - graphics.getFontMetrics().stringWidth(words) / 2);
            graphics.setColor(BLACK);
            graphics.drawString(words, left + 1, base + 1);
            graphics.setColor(colour);
            graphics.drawString(words, left, base);
        };
        title.forEach((line, i) => text(line, 16 + i * NEEDS.line, NEEDS.title));
        graphics.setFont(FONT);
        if (rows) text("This item requires", head + 11, NEEDS.text);
        this.images = 0;
        items.forEach(([item, amount], i) => {
            const line = Math.floor(i / NEEDS.row), inLine = Math.min(NEEDS.row, items.length - line * NEEDS.row);
            const x = Math.round((NEEDS.wide - inLine * NEEDS.step) / 2) + (i % NEEDS.row) * NEEDS.step, y = head + NEEDS.line + line * NEEDS.high;
            const image = context.itemImage?.(item, 1, 1), have = carried(item);
            if (image) { this.images++; graphics.drawImage(image, x + 4, y); }
            text(`${have > 99999 ? `${Math.floor(have / 1000)}K` : have}/${amount}`, y + 43, have >= amount ? NEEDS.enough : NEEDS.short, x + 22);
        });
        return [area];
    }
}
export const hints = new Hints();
