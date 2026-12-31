import { Color } from "./Color";
import { Polygon, Rectangle, type Shape, shapePoints } from "./Shapes";

/** The measurements ported components ask a font for (java.awt.FontMetrics). */
export interface FontMetrics {
    stringWidth(text: string): number;
    /** Ascent + descent + leading: the distance between baselines of consecutive lines. */
    getHeight(): number;
}

/** A font handle an overlay can set; what it is depends on the Graphics2D (an overlay font slot here). */
export type FontHandle = unknown;

/**
 * java.awt.Graphics2D as ported overlays draw with it. Coordinates are the pixels of whatever the
 * implementation draws into; `drawString` places the text's baseline at y, as Java does.
 */
export interface Graphics2D {
    getFontMetrics(font?: FontHandle): FontMetrics;
    getFont(): FontHandle;
    setFont(font: FontHandle): void;
    getColor(): Color;
    setColor(color: Color): void;
    /** The stroke width for `draw` (java.awt.BasicStroke). */
    getStroke(): number;
    setStroke(width: number): void;
    drawString(text: string, x: number, y: number): void;
    fillRect(x: number, y: number, width: number, height: number): void;
    drawRect(x: number, y: number, width: number, height: number): void;
    fillOval(x: number, y: number, width: number, height: number): void;
    draw(shape: Shape): void;
    fill(shape: Shape): void;
    drawImage(image: HTMLCanvasElement | null | undefined, x: number, y: number): void;
}

export type RecordedRect = { x: number; y: number; width: number; height: number; color: number };
export type RecordedString = { text: string; x: number; y: number; color: number; font: FontHandle };
export type RecordedShape = { kind: "draw" | "fill"; shape: Shape; color: number; strokeWidth: number };
export type RecordedImage = { image: HTMLCanvasElement; x: number; y: number };

/** Rects `coverage` returns at most. */
const MAX_COVERAGE = 24;

/** Numbers what canvases show, so a signature tells two images of the same size apart. */
const imageIds = new WeakMap<object, number>();
let nextImageId = 1;
export function imageId(image: HTMLCanvasElement): number {
    let id = imageIds.get(image);
    if (id === undefined) imageIds.set(image, (id = nextImageId++));
    return id;
}

/** Call after drawing into an image that may have been drawn itself: overlays then draw it again. */
export function imageChanged(image: HTMLCanvasElement): void {
    imageIds.delete(image);
}

/** The shape as it is now: a plugin may move the one it drew before the frame is replayed. */
function copyOf(shape: Shape): Shape {
    return shape instanceof Polygon ? new Polygon(shape.points.map(([x, y]) => [x, y] as const)) : shape.getBounds();
}

/**
 * A Graphics2D that records what was drawn instead of drawing it: the measuring pass before a
 * panel is placed, overlay signatures, and tests. Colours are recorded as 0xAARRGGBB (unsigned).
 */
export class RecordingGraphics2D implements Graphics2D {
    readonly rects: RecordedRect[] = [];
    readonly strings: RecordedString[] = [];
    readonly shapes: RecordedShape[] = [];
    readonly ovals: RecordedRect[] = [];
    readonly images: RecordedImage[] = [];
    private color: Color = Color.WHITE;
    private stroke = 1;
    private font: FontHandle = null;

    constructor(private readonly metrics: FontMetrics, private readonly metricsFor?: (font: FontHandle) => FontMetrics) {}

    getFontMetrics(font?: FontHandle): FontMetrics {
        const handle = font ?? this.font;
        return handle !== null && handle !== undefined && this.metricsFor ? this.metricsFor(handle) : this.metrics;
    }

    getFont(): FontHandle {
        return this.font;
    }

    setFont(font: FontHandle): void {
        this.font = font;
    }

    getColor(): Color {
        return this.color;
    }

    setColor(color: Color): void {
        this.color = color;
    }

    getStroke(): number {
        return this.stroke;
    }

    setStroke(width: number): void {
        this.stroke = width;
    }

    private argb(): number {
        return this.color.getRGB() >>> 0;
    }

    /** Everything drawn, in order, so a frame can be replayed onto another Graphics2D. */
    private readonly commands: Array<(target: Graphics2D) => void> = [];
    /** The same, for `signature`. */
    private readonly order: unknown[] = [];

    drawString(text: string, x: number, y: number): void {
        if (text === null || text === undefined) throw new TypeError("drawString: no text");
        this.strings.push({ text, x, y, color: this.argb(), font: this.font });
        this.order.push(["text", text, x, y, this.argb(), this.font]);
        const { color, font } = this;
        this.commands.push((target) => {
            target.setFont(font);
            target.setColor(color);
            target.drawString(text, x, y);
        });
    }

    fillRect(x: number, y: number, width: number, height: number): void {
        this.rects.push({ x, y, width, height, color: this.argb() });
        this.order.push(["fillRect", x, y, width, height, this.argb()]);
        const { color } = this;
        this.commands.push((target) => {
            target.setColor(color);
            target.fillRect(x, y, width, height);
        });
    }

    drawRect(x: number, y: number, width: number, height: number): void {
        this.rects.push({ x, y, width, height, color: this.argb() });
        this.order.push(["drawRect", x, y, width, height, this.argb(), this.stroke]);
        const { color, stroke } = this;
        this.commands.push((target) => {
            target.setColor(color);
            target.setStroke(stroke);
            target.drawRect(x, y, width, height);
        });
    }

    fillOval(x: number, y: number, width: number, height: number): void {
        this.ovals.push({ x, y, width, height, color: this.argb() });
        this.order.push(["fillOval", x, y, width, height, this.argb()]);
        const { color } = this;
        this.commands.push((target) => {
            target.setColor(color);
            target.fillOval(x, y, width, height);
        });
    }

    draw(outline: Shape): void {
        const shape = copyOf(outline);
        this.shapes.push({ kind: "draw", shape, color: this.argb(), strokeWidth: this.stroke });
        this.order.push(["draw", this.argb(), this.stroke, shapePoints(shape)]);
        const { color, stroke } = this;
        this.commands.push((target) => {
            target.setColor(color);
            target.setStroke(stroke);
            target.draw(shape);
        });
    }

    fill(area: Shape): void {
        const shape = copyOf(area);
        this.shapes.push({ kind: "fill", shape, color: this.argb(), strokeWidth: this.stroke });
        this.order.push(["fill", this.argb(), shapePoints(shape)]);
        const { color } = this;
        this.commands.push((target) => {
            target.setColor(color);
            target.fill(shape);
        });
    }

    /** Like Java's, no image draws nothing. */
    drawImage(image: HTMLCanvasElement | null | undefined, x: number, y: number): void {
        if (!image) return;
        this.images.push({ image, x, y });
        this.order.push(["image", imageId(image), image.width, image.height, x, y]);
        this.commands.push((target) => target.drawImage(image, x, y));
    }

    /** Draws everything recorded onto another Graphics2D, in order. */
    replay(target: Graphics2D): void {
        for (const command of this.commands) command(target);
    }

    isEmpty(): boolean {
        return this.commands.length === 0;
    }

    /** A stable description of everything recorded, for overlay signatures. */
    signature(): string {
        return JSON.stringify(this.order);
    }

    /** The rects everything recorded lies in, overlapping ones joined. */
    coverage(): { x: number; y: number; w: number; h: number }[] {
        const covered: Rectangle[] = [];
        const add = (x: number, y: number, width: number, height: number) => {
            let area = new Rectangle(x, y, width, height);
            for (let i = covered.length - 1; i >= 0; i--) {
                const other = covered[i];
                // The last slot takes whatever is left, so scattered drawing stays cheap to repaint.
                if (!area.intersects(other) && !(i === 0 && covered.length >= MAX_COVERAGE)) continue;
                const left = Math.min(area.x, other.x), top = Math.min(area.y, other.y);
                area = new Rectangle(left, top, Math.max(area.x + area.width, other.x + other.width) - left,
                    Math.max(area.y + area.height, other.y + other.height) - top);
                covered.splice(i, 1);
            }
            covered.push(area);
        };
        for (const r of this.rects) add(r.x - 1, r.y - 1, r.width + 2, r.height + 2);
        for (const o of this.ovals) add(o.x - 1, o.y - 1, o.width + 2, o.height + 2);
        for (const i of this.images) add(i.x, i.y, i.image.width, i.image.height);
        for (const { shape, strokeWidth } of this.shapes) {
            const b = shape.getBounds();
            add(b.x - strokeWidth, b.y - strokeWidth, b.width + 2 * strokeWidth, b.height + 2 * strokeWidth);
        }
        for (const s of this.strings) {
            const metrics = this.getFontMetrics(s.font);
            const height = metrics.getHeight();
            // From a line above the baseline to below the deepest descender, with room for the glyph box.
            add(s.x - 2, s.y - height, metrics.stringWidth(s.text) + 6, height * 1.5);
        }
        return covered.map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }));
    }
}
