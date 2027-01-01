/*
 * Copyright (c) 2017, Levi <me@levischuck.com>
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
import type { BufferedImage } from "../util/AsyncBufferedImage";

/** RuneLite's DrawManager (`inject(DrawManager)`): runs something after each frame, or gives a picture of the next one. */
export class DrawManager {
    private readonly everyFrame = new Set<() => void>();
    private nextFrame: ((image: BufferedImage) => void)[] = [];

    registerEveryFrameListener(listener: () => void): void {
        this.everyFrame.add(listener);
    }

    unregisterEveryFrameListener(listener: () => void): void {
        this.everyFrame.delete(listener);
    }

    /** The next frame as the player sees it. Those who ask for the same frame get the same image: don't draw into it. */
    requestNextFrameListener(listener: (image: BufferedImage) => void): void {
        this.nextFrame.push(listener);
    }

    /** The client calls this after each frame. */
    processDrawComplete(takeImage: () => BufferedImage | undefined): void {
        const run = (listener: () => void) => {
            try {
                listener();
            } catch (error) {
                console.error("[DrawManager] Error in draw consumer", error);
            }
        };
        for (const listener of [...this.everyFrame]) run(listener);
        if (!this.nextFrame.length) return;
        const waiting = this.nextFrame;
        this.nextFrame = [];
        run(() => {
            const image = takeImage();
            if (image) for (const listener of waiting) run(() => listener(image));
        });
    }
}
