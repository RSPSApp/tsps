import { Color } from "./Color";
import { Polygon, Rectangle, type Shape, shapeOutlines, Shapes } from "./Shapes";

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
    /** What is drawn from here on shows only inside the shape's bounds; null for everywhere. */
    setClip(clip: Shape | null): void;
    setClip(x: number, y: number, width: number, height: number): void;
    /** Narrows the clip to what it shares with the shape's bounds. */
    clip(shape: Shape): void;
    clipRect(x: number, y: number, width: number, height: number): void;
    /** Null until a clip is set. */
    getClip(): Shape | null;
    getClipBounds(): Rectangle | null;
}

/** The clip of a Graphics2D, always a rectangle here. */
export abstract class Clipped {
    private clipArea: Rectangle | null = null;

    setClip(x: Shape | number | null, y = 0, width = 0, height = 0): void {
        this.clipArea = typeof x === "number" ? new Rectangle(x, y, width, height) : x?.getBounds() ?? null;
        this.clipChanged(this.clipArea);
    }

    clip(shape: Shape): void {
        const bounds = shape.getBounds();
        this.setClip(this.clipArea ? intersection(this.clipArea, bounds) : bounds);
    }

    clipRect(x: number, y: number, width: number, height: number): void {
        this.clip(new Rectangle(x, y, width, height));
    }

    getClip(): Shape | null {
        return this.getClipBounds();
    }

    getClipBounds(): Rectangle | null {
        return this.clipArea?.getBounds() ?? null;
    }

    protected abstract clipChanged(clip: Rectangle | null): void;
}

/** What two rectangles share; without any size when that is nothing. */
function intersection(a: Rectangle, b: Rectangle): Rectangle {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    return new Rectangle(x, y, Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x), Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y));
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
    if (shape instanceof Shapes) return new Shapes(shape.getShapes().map(copyOf));
    return shape instanceof Polygon ? new Polygon(shape.points.map(([x, y]) => [x, y] as const)) : shape.getBounds();
}

/**
 * A Graphics2D that records what was drawn instead of drawing it: the measuring pass before a
 * panel is placed, overlay signatures, and tests. Colours are recorded as 0xAARRGGBB (unsigned).
 */
export class RecordingGraphics2D extends Clipped implements Graphics2D {
    readonly rects: RecordedRect[] = [];
    readonly strings: RecordedString[] = [];
    readonly shapes: RecordedShape[] = [];
    readonly ovals: RecordedRect[] = [];
    readonly images: RecordedImage[] = [];
    private color: Color = Color.WHITE;
    private stroke = 1;
    private font: FontHandle = null;

    constructor(private readonly metrics: FontMetrics, private readonly metricsFor?: (font: FontHandle) => FontMetrics) {
        super();
    }

    /** Whether anything was drawn; a clip alone is nothing. */
    private empty = true;
    /** The clip the last thing was drawn with. */
    private usedClip: Rectangle | null = null;
    /** The clip each thing was drawn with, if any. */
    private readonly clips = new Map<object, Rectangle>();

    /** Nothing until something is drawn with it. */
    protected clipChanged(): void {}

    /** Called with everything drawn: puts a changed clip before it. */
    private drew(what: object): void {
        this.empty = false;
        const clip = this.getClipBounds(), used = this.usedClip;
        if (clip) this.clips.set(what, clip);
        if (clip === used || (clip && used && clip.x === used.x && clip.y === used.y && clip.width === used.width && clip.height === used.height)) return;
        this.order.push(["clip", clip && [clip.x, clip.y, clip.width, clip.height]]);
        this.commands.push((target) => target.setClip(clip));
        this.usedClip = clip;
    }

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
        const drawn = { text, x, y, color: this.argb(), font: this.font };
        this.strings.push(drawn);
        this.drew(drawn);
        this.order.push(["text", text, x, y, this.argb(), this.font]);
        const { color, font } = this;
        this.commands.push((target) => {
            target.setFont(font);
            target.setColor(color);
            target.drawString(text, x, y);
        });
    }

    fillRect(x: number, y: number, width: number, height: number): void {
        const drawn = { x, y, width, height, color: this.argb() };
        this.rects.push(drawn);
        this.drew(drawn);
        this.order.push(["fillRect", x, y, width, height, this.argb()]);
        const { color } = this;
        this.commands.push((target) => {
            target.setColor(color);
            target.fillRect(x, y, width, height);
        });
    }

    drawRect(x: number, y: number, width: number, height: number): void {
        const drawn = { x, y, width, height, color: this.argb() };
        this.rects.push(drawn);
        this.drew(drawn);
        this.order.push(["drawRect", x, y, width, height, this.argb(), this.stroke]);
        const { color, stroke } = this;
        this.commands.push((target) => {
            target.setColor(color);
            target.setStroke(stroke);
            target.drawRect(x, y, width, height);
        });
    }

    fillOval(x: number, y: number, width: number, height: number): void {
        const drawn = { x, y, width, height, color: this.argb() };
        this.ovals.push(drawn);
        this.drew(drawn);
        this.order.push(["fillOval", x, y, width, height, this.argb()]);
        const { color } = this;
        this.commands.push((target) => {
            target.setColor(color);
            target.fillOval(x, y, width, height);
        });
    }

    draw(outline: Shape): void {
        const shape = copyOf(outline);
        const drawn = { kind: "draw" as const, shape, color: this.argb(), strokeWidth: this.stroke };
        this.shapes.push(drawn);
        this.drew(drawn);
        this.order.push(["draw", this.argb(), this.stroke, shapeOutlines(shape)]);
        const { color, stroke } = this;
        this.commands.push((target) => {
            target.setColor(color);
            target.setStroke(stroke);
            target.draw(shape);
        });
    }

    fill(area: Shape): void {
        const shape = copyOf(area);
        const drawn = { kind: "fill" as const, shape, color: this.argb(), strokeWidth: this.stroke };
        this.shapes.push(drawn);
        this.drew(drawn);
        this.order.push(["fill", this.argb(), shapeOutlines(shape)]);
        const { color } = this;
        this.commands.push((target) => {
            target.setColor(color);
            target.fill(shape);
        });
    }

    /** Like Java's, no image draws nothing. */
    drawImage(image: HTMLCanvasElement | null | undefined, x: number, y: number): void {
        if (!image) return;
        const drawn = { image, x, y };
        this.images.push(drawn);
        this.drew(drawn);
        this.order.push(["image", imageId(image), image.width, image.height, x, y]);
        this.commands.push((target) => target.drawImage(image, x, y));
    }

    /** Draws everything recorded onto another Graphics2D, in order. */
    replay(target: Graphics2D): void {
        try {
            for (const command of this.commands) command(target);
        } finally {
            if (this.usedClip) target.setClip(null);
        }
    }

    isEmpty(): boolean {
        return this.empty;
    }

    /** A stable description of everything recorded, for overlay signatures. */
    signature(): string {
        return JSON.stringify(this.order);
    }

    /** The rects everything recorded lies in, overlapping ones joined. */
    coverage(): { x: number; y: number; w: number; h: number }[] {
        const covered: Rectangle[] = [];
        const add = (drawn: object, x: number, y: number, width: number, height: number) => {
            let area = new Rectangle(x, y, width, height);
            const clip = this.clips.get(drawn);
            if (clip) {
                area = intersection(area, clip);
                if (!area.width || !area.height) return;
            }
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
        for (const r of this.rects) add(r, r.x - 1, r.y - 1, r.width + 2, r.height + 2);
        for (const o of this.ovals) add(o, o.x - 1, o.y - 1, o.width + 2, o.height + 2);
        for (const i of this.images) add(i, i.x, i.y, i.image.width, i.image.height);
        for (const drawn of this.shapes) {
            const { shape, strokeWidth } = drawn;
            const b = shape.getBounds();
            add(drawn, b.x - strokeWidth, b.y - strokeWidth, b.width + 2 * strokeWidth, b.height + 2 * strokeWidth);
        }
        for (const s of this.strings) {
            const metrics = this.getFontMetrics(s.font);
            const height = metrics.getHeight();
            // From a line above the baseline to below the deepest descender, with room for the glyph box.
            add(s, s.x - 2, s.y - height, metrics.stringWidth(s.text) + 6, height * 1.5);
        }
        return covered.map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }));
    }
}
