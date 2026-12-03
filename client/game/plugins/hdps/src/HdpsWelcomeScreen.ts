import type { VisualTexture } from "../../../../common/cache/VisualAssetBundle";
import type { VisualFileReader } from "../../../../common/cache/VisualFile";
import type { OsrsClient } from "../../../OsrsClient";
import type { BitmapFont } from "../../../../rs/font/BitmapFont";
import { drawHdpsWelcomeModels } from "./HdpsWelcomeModels";
import { decodeNativeUiSprite, readNativeUiFont, type HdpsLoginSprite } from "./HdpsLoginAssets";

const GROUP = 378;
const WELCOME_UID = GROUP << 16;
const PLAY_UID = WELCOME_UID | 72;
const WIDGETS = {
    message: WELCOME_UID | 6,
    lastLogin: WELCOME_UID | 61,
    credit: WELCOME_UID | 66,
    inbox: WELCOME_UID | 71,
} as const;
const WIDTH = 765;
const HEIGHT = 503;
const PLAY = { x: 196, y: 321, w: 379, h: 58 };
const DARK = "#2b2519";
const GOLD = "#ebb723";
const WHITE = "#ffffff";

// The component order in the native root draws the parchment first. The
// following components belong to the header, account cards and Play button.
const COMPONENTS = [
    104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 97, 98, 99, 100, 101, 102,
    15, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
    72, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 95,
    49, 50, 51, 52, 53, 54, 55, 57, 58, 63, 64, 65, 66, 67, 68, 69, 70, 71,
    1, 4, 5, 6, 8, 11, 12, 13, 42, 43, 44,
] as const;

type Rect = { x: number; y: number; w: number; h: number };
type Piece = Rect & { sprite: HdpsLoginSprite; tiled: boolean; flipX: boolean; flipY: boolean; alpha: number; angle: number };
type WelcomeText = Record<keyof typeof WIDGETS, string>;
type Artwork = { backing: HTMLCanvasElement; read: VisualFileReader; textures: readonly VisualTexture[]; figures?: HTMLCanvasElement; heading: BitmapFont; bold: BitmapFont; small: BitmapFont; normal: BitmapFont };

function drawPiece(ctx: CanvasRenderingContext2D, { sprite, x, y, w, h, tiled, flipX, flipY, angle, alpha }: Piece): void {
    ctx.save();
    ctx.translate(x + (flipX ? w : 0), y + (flipY ? h : 0));
    ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    if (angle) {
        ctx.translate(w / 2, h / 2);
        ctx.rotate(angle);
        ctx.drawImage(sprite.image, -sprite.width / 2, -sprite.height / 2, sprite.width, sprite.height);
    } else if (tiled) {
        for (let dy = 0; dy < h; dy += sprite.height) {
            for (let dx = 0; dx < w; dx += sprite.width) ctx.drawImage(sprite.image, dx, dy, sprite.width, sprite.height);
        }
    } else ctx.drawImage(sprite.image, 0, 0, w, h);
    ctx.restore();
}

async function loadArtwork(read: VisualFileReader, textures: readonly VisualTexture[], signal: AbortSignal): Promise<Artwork> {
    const spriteCache = new Map<number, HdpsLoginSprite>();
    const backing = document.createElement("canvas");
    backing.width = WIDTH;
    backing.height = HEIGHT;
    const ctx = backing.getContext("2d")!;
    const readComponent = (file: number) => {
        const bytes = read({ cache: "hdps", index: 3, archive: GROUP, file });
        return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    };
    const rect = (data: DataView): Rect => ({
        x: data.getInt16(4), y: data.getInt16(6), w: data.getUint16(8), h: data.getUint16(10),
    });
    try {
        for (const component of COMPONENTS) {
            signal.throwIfAborted();
            const data = readComponent(component);
            const type = data.getUint8(1);
            if (data.getUint8(0) !== 255 || (type !== 5 && type !== 3)) throw new Error("Unsupported native welcome component");
            const parent = data.getUint16(16);
            const box = rect(data);
            const container = parent === 65535 ? { x: 0, y: 0, w: WIDTH } : rect(readComponent(parent));
            const align = data.getUint8(14);
            if (align === 1) box.x += Math.floor((container.w - box.w) / 2);
            else if (align === 2) box.x = container.w - box.w - box.x;
            box.x += container.x;
            box.y += container.y;
            // Add the frame fills before the first piece of each account card.
            if (component === 15 || component === 72) {
                ctx.fillStyle = "#d7cabc";
                ctx.fillRect(box.x - 7, 116, 204, 194);
                ctx.fillStyle = "#7a4b2d";
                ctx.fillRect(box.x - 1, 122, 192, 182);
            } else if (component === 49 || component === 63) {
                ctx.fillStyle = "#ac9679";
                ctx.fillRect(485, component === 49 ? 212 : 116, 206, 96);
                ctx.fillStyle = "#181411";
                ctx.fillRect(491, component === 49 ? 218 : 122, 194, 84);
            }
            if (type === 3) {
                ctx.fillStyle = `#${(data.getUint32(19) & 0xffffff).toString(16).padStart(6, "0")}`;
                ctx.globalAlpha = (256 - data.getUint8(24)) / 256;
                ctx.fillRect(box.x, box.y, box.w, box.h);
                ctx.globalAlpha = 1;
                continue;
            }
            const id = data.getUint32(19);
            let sprite = spriteCache.get(id);
            if (!sprite) {
                sprite = await decodeNativeUiSprite(read({ cache: "hdps", index: 8, archive: id, file: 0 }));
                spriteCache.set(id, sprite);
            }
            drawPiece(ctx, { sprite, ...box, tiled: (data.getUint8(25) & 1) !== 0,
                alpha: (256 - data.getUint8(26)) / 256, angle: data.getUint16(23) * Math.PI / 32768,
                flipY: data.getUint8(32) === 1, flipX: data.getUint8(33) === 1 });
        }
        signal.throwIfAborted();
        // These are the font archives used by the original heading, button and account cards.
        return { backing, read, textures, heading: readNativeUiFont(read, 468), bold: readNativeUiFont(read, 473),
            small: readNativeUiFont(read, 494), normal: readNativeUiFont(read, 495) };
    } finally {
        for (const sprite of spriteCache.values()) sprite.close?.();
    }
}

function text(ctx: CanvasRenderingContext2D, font: BitmapFont, value: string, x: number, y: number, color: string): void {
    font.draw(ctx, value, Math.round(x - font.measure(value) / 2), y, color);
}

function lines(value: string, font: BitmapFont, width: number): string[] {
    return value.split(/<br\s*\/?\s*>/i).flatMap(paragraph => {
        const result: string[] = [];
        let line = "";
        for (const word of paragraph.replace(/<[^>]*>/g, "").trim().split(/\s+/)) {
            const candidate = line ? `${line} ${word}` : word;
            if (line && font.measure(candidate) > width) {
                result.push(line);
                line = word;
            } else line = candidate;
        }
        result.push(line);
        return result;
    });
}

export class HdpsWelcomeScreen {
    private identity?: string;
    private signal?: AbortSignal;
    private artwork?: Artwork;
    private loading?: Promise<void>;
    private overlay?: HTMLElement;
    private canvas?: HTMLCanvasElement;
    private previousText?: WelcomeText;

    constructor(private readonly client: OsrsClient, private readonly active: () => boolean) {}

    setSource(read: VisualFileReader | undefined, identity: string, signal: AbortSignal, textures: readonly VisualTexture[]): Promise<void> | undefined {
        if (signal.aborted || typeof document === "undefined") return;
        if (!read) {
            this.clear();
            return;
        }
        if (this.identity === identity && (this.artwork || this.signal === signal && this.loading)) return this.loading;
        this.clear();
        this.identity = identity;
        this.signal = signal;
        const request = loadArtwork(read, textures, signal).then(artwork => {
            if (this.loading !== request || signal.aborted) return;
            this.artwork = artwork;
            this.sync();
        }).catch(error => {
            if (!signal.aborted && this.loading === request) console.warn("HDPS: welcome artwork could not be loaded", error);
        }).finally(() => {
            if (this.loading === request) this.loading = undefined;
        });
        this.loading = request;
        return request;
    }

    clear(): void {
        this.detach();
        this.artwork = this.loading = this.identity = this.signal = undefined;
    }

    private detach(): void {
        this.overlay?.remove();
        this.overlay = this.canvas = this.previousText = undefined;
    }

    private play(): void {
        const manager = this.client.widgetManager;
        if (manager?.rootInterface !== GROUP) return;
        const widget = manager.getWidgetByUid(PLAY_UID);
        if (!widget) return;
        this.client.renderer.canvas.focus();
        this.client.handleWidgetAction({ widget, source: "primary", option: "Play", opIndex: 1 });
    }

    sync(): void {
        const manager = this.client.widgetManager;
        const host = this.client.renderer?.canvas?.parentElement;
        const artwork = this.artwork;
        if (!this.active() || !artwork || !host || !this.client.isLoggedIn() || manager?.rootInterface !== GROUP) {
            this.detach();
            return;
        }

        if (this.overlay?.parentElement !== host) {
            this.detach();
            const overlay = document.createElement("section");
            overlay.setAttribute("aria-label", "Welcome to RuneScape");
            overlay.style.cssText = "position:absolute;inset:0;z-index:2;display:grid;place-items:center;background:#000;container-type:size";
            const panel = document.createElement("div");
            panel.style.cssText = `position:relative;width:min(${WIDTH}px,100cqw,calc(100cqh * ${WIDTH / HEIGHT}));aspect-ratio:${WIDTH}/${HEIGHT}`;
            const canvas = document.createElement("canvas");
            canvas.width = WIDTH;
            canvas.height = HEIGHT;
            canvas.style.cssText = "display:block;width:100%;height:100%";
            const play = document.createElement("button");
            play.type = "button";
            play.setAttribute("aria-label", "Click here to play");
            play.style.cssText = `position:absolute;left:${PLAY.x / WIDTH * 100}%;top:${PLAY.y / HEIGHT * 100}%;width:${PLAY.w / WIDTH * 100}%;height:${PLAY.h / HEIGHT * 100}%;border:0;background:transparent;cursor:pointer`;
            play.onpointerenter = () => { play.style.backgroundColor = "#fff2"; };
            play.onpointerleave = () => { play.style.backgroundColor = "transparent"; };
            play.onclick = () => this.play();
            play.onkeydown = event => {
                if (event.key !== "Escape") return;
                event.stopPropagation();
                event.preventDefault();
                this.play();
            };
            panel.append(canvas, play);
            overlay.append(panel);
            host.append(overlay);
            this.overlay = overlay;
            this.canvas = canvas;
        }

        const read = (uid: number) => manager.getWidgetByUid(uid)?.text ?? "";
        const data = { message: read(WIDGETS.message), lastLogin: read(WIDGETS.lastLogin),
            credit: read(WIDGETS.credit), inbox: read(WIDGETS.inbox) };
        const previous = this.previousText;
        if (!this.canvas || previous && data.message === previous.message && data.lastLogin === previous.lastLogin &&
            data.credit === previous.credit && data.inbox === previous.inbox) return;
        this.previousText = data;
        this.draw(this.canvas.getContext("2d")!, artwork, data);
    }

    private draw(ctx: CanvasRenderingContext2D, artwork: Artwork, data: WelcomeText): void {
        const { backing, heading, bold, small, normal } = artwork;
        ctx.drawImage(backing, 0, 0);
        if (!artwork.figures && this.client.textureLoader) {
            const figures = document.createElement("canvas");
            figures.width = WIDTH;
            figures.height = HEIGHT;
            artwork.figures = figures;
            try { drawHdpsWelcomeModels(figures.getContext("2d")!, artwork.read, artwork.textures, this.client); }
            catch (error) { console.warn("HDPS: welcome figures could not be drawn", error); }
        }
        if (artwork.figures) ctx.drawImage(artwork.figures, 0, 0);
        const draw = (font: BitmapFont, value: string, x: number, y: number, color: string, width: number, maxLines = 3) =>
            lines(value, font, width).slice(0, maxLines).forEach((line, index) => text(ctx, font, line, x, y + index * font.lineHeight, color));

        text(ctx, heading, "Welcome to RuneScape", 382, 80, DARK);
        draw(normal, data.lastLogin, 382, 99, DARK, 580, 1);

        const inbox = data.inbox.replace(/<br>/gi, " ").match(/(\d+)\s+unread/i)?.[1];
        if (inbox !== undefined) {
            text(ctx, bold, inbox, 199, 167, GOLD);
            text(ctx, small, `${inbox} unread ${inbox === "1" ? "message" : "messages"}`, 176, 185, WHITE);
        }
        const credit = /no membership credit/i.test(data.credit) ? "0" : data.credit.match(/(\d+)\s+days? of member/i)?.[1];
        if (credit !== undefined) {
            text(ctx, bold, credit, 409, 167, GOLD);
            text(ctx, small, `${credit} ${credit === "1" ? "day" : "days"} of member credit`, 382, 185, WHITE);
        }
        draw(small, "The Message Centre shows unread account messages.", 176, 226, WHITE, 163);
        draw(small, data.credit.split(/<br>/i)[0], 382, 226, WHITE, 163);
        text(ctx, heading, "Message Centre", 175, 288, DARK);
        text(ctx, heading, "Credit", 382, 288, DARK);

        draw(small, "Visit a bank to manage your Bank PIN.", 614, 147, WHITE, 109);
        draw(small, "Recovery questions are unavailable on this server.", 614, 243, WHITE, 109);
        text(ctx, bold, "Click Here To Play", 382, 357, DARK);
        if (data.message) {
            text(ctx, normal, "Message of the Week", 382, 406, "#891e17");
            draw(normal, data.message, 382, 427, DARK, 370);
        }
    }
}
