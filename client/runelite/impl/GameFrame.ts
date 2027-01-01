import { type BufferedImage, newImage } from "@runelite/client/util/AsyncBufferedImage";

/**
 * The game as the player sees it: the scene's canvas with those stacked over it (the interface has its
 * own). Only right after a frame: a browser clears a WebGL canvas once it has shown it.
 */
export function gameFrame(scene: HTMLCanvasElement): BufferedImage | undefined {
    const { width, height } = scene;
    if (!width || !height) return undefined;
    const frame = newImage(width, height), to = frame.getContext("2d");
    if (!to) return undefined;
    to.fillRect(0, 0, width, height);
    for (const layer of scene.parentElement?.children ?? [scene]) {
        if (!(layer instanceof HTMLCanvasElement) || layer.style.display === "none" || !layer.width || !layer.height) continue;
        to.drawImage(layer, 0, 0, width, height);
    }
    return frame;
}
