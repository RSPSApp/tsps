import { imageChanged } from "@runelite/awt/Graphics2D";

/** A java.awt.image.BufferedImage is a canvas here. */
export type BufferedImage = HTMLCanvasElement;

/** An image that is empty until it has loaded (RuneLite's AsyncBufferedImage). It may be drawn before that. */
export interface AsyncBufferedImage extends BufferedImage {
    /** Runs once the image has loaded, or soon if it has already. */
    onLoaded(listener: () => void): void;
    /** Whoever fills the image calls this when it is there. */
    loaded(): void;
    isLoaded(): boolean;
}

export function newImage(width: number, height: number): BufferedImage {
    const image = document.createElement("canvas");
    image.width = width;
    image.height = height;
    return image;
}

export function asyncBufferedImage(width: number, height: number): AsyncBufferedImage {
    let loaded = false;
    const listeners: (() => void)[] = [];
    return Object.assign(newImage(width, height), {
        onLoaded(listener: () => void) {
            if (loaded) queueMicrotask(listener);
            else listeners.push(listener);
        },
        loaded(this: BufferedImage) {
            loaded = true;
            imageChanged(this);
            for (const listener of listeners.splice(0)) listener();
        },
        isLoaded: () => loaded,
    });
}

/** The image as one that may still be loading. */
export function pendingImage(image: BufferedImage): AsyncBufferedImage | null {
    const async = image as Partial<AsyncBufferedImage>;
    return async.isLoaded?.() === false ? (async as AsyncBufferedImage) : null;
}
