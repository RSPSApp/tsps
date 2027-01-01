/*
 * Copyright (c) 2018 Abex
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
 * ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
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
    /** Shows it in an `<img>` once it has loaded, where RuneLite's takes a Swing label. */
    addTo(element: HTMLImageElement): void;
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
            for (const listener of listeners.splice(0)) {
                // Plugins share an item's image: one's error must not keep it from the others.
                try {
                    listener();
                } catch (error) {
                    console.error("[AsyncBufferedImage] An onLoaded listener failed", error);
                }
            }
        },
        isLoaded: () => loaded,
        addTo(this: BufferedImage, element: HTMLImageElement) {
            const show = () => void (element.src = this.toDataURL());
            if (loaded) show();
            else listeners.push(show);
        },
    });
}

/** The image as one that may still be loading. */
export function pendingImage(image: BufferedImage): AsyncBufferedImage | null {
    const async = image as Partial<AsyncBufferedImage>;
    return async.isLoaded?.() === false ? (async as AsyncBufferedImage) : null;
}
