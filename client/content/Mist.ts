import { onScreen, type Screen, type Spot, type WidgetOverlayDrawContext } from "./Game";

/** The mist over the land where nobody of you is: light, so the land stays visible. */
const MIST = "rgba(168, 178, 196, 0.42)", EDGE = "rgba(236, 242, 255, 0.55)";
/** The soft edge: so many tiles further than they see, and how much of the mist goes there. */
const SOFT: [number, number][] = [[0.6, 0.45], [1.3, 0.35], [2, 0.25], [2.8, 0.15]];
/** The mist is drawn in a small picture that the screen makes bigger. */
const WIDTH = 480, CORNERS = 40, KEY = "content:mist";

let canvas: HTMLCanvasElement | undefined;

/** Mist over the world, except within `sight` tiles of these places. Below the widgets; `core.RemoteView` on the server sends what they see. */
export function drawMist(context: WidgetOverlayDrawContext, game: any, eyes: Spot[], sight: number): void {
    const renderer = context.renderer as any, { width, height } = game.renderer.canvas, scale = Math.min(1, WIDTH / width);
    canvas ??= document.createElement("canvas");
    const w = Math.ceil(width * scale), h = Math.ceil(height * scale);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const pen = canvas.getContext("2d")!;
    /** One shape for all of them, so the edges of two that overlap don't show. A flat circle at the height of who looks. */
    const circles = (radius: number): Path2D => {
        const all = new Path2D();
        for (const eye of eyes) {
            const up = game.renderer.sampleHeightAtExactPlane(eye.x, eye.y, eye.level), points: Screen[] = [];
            for (let i = 0; i < CORNERS; i++) {
                const turn = i / CORNERS * Math.PI * 2, point = onScreen(game, { x: eye.x + Math.cos(turn) * radius, y: eye.y + Math.sin(turn) * radius, level: eye.level }, up);
                if (!point) break;
                points.push(point);
            }
            if (points.length < CORNERS) continue;
            points.forEach((point, i) => (i ? all.lineTo(point.x * scale, point.y * scale) : all.moveTo(point.x * scale, point.y * scale)));
            all.closePath();
        }
        return all;
    };
    pen.globalCompositeOperation = "source-over";
    pen.clearRect(0, 0, w, h);
    pen.fillStyle = MIST;
    pen.fillRect(0, 0, w, h);
    pen.globalCompositeOperation = "destination-out";
    for (const [radius, part] of [...SOFT].reverse()) { pen.fillStyle = `rgba(0, 0, 0, ${part})`; pen.fill(circles(sight + radius)); }
    const clear = circles(sight);
    pen.globalCompositeOperation = "source-over";
    pen.strokeStyle = EDGE;
    pen.lineWidth = 2;
    pen.stroke(clear);
    pen.globalCompositeOperation = "destination-out";
    pen.fillStyle = "#000";
    pen.fill(clear);
    renderer.drawTexture(renderer.updateTextureFromCanvas(KEY, canvas), 0, 0, width, height);
}
