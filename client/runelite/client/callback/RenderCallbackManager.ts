/*
 * Copyright (c) 2025, Adam <Adam@sigterm.info>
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
import type { Actor } from "@runelite/api/Client";
import type { Scene } from "@runelite/api/Scene";
import type { TileObject } from "@runelite/api/TileObject";

/** RuneLite's RenderCallback: what a plugin leaves out of the picture. Leave out the method you don't need. */
export interface RenderCallback {
    /**
     * Whether a player or an NPC is drawn, and can be clicked. With `ui` it is about what hangs over
     * it: its text, health bar, icons and hits. Asked several times a frame, so answer fast.
     */
    addEntity?(actor: Actor, ui: boolean): boolean;
    /** Whether an object is drawn, and can be clicked. Asked when it comes, and then every game tick. */
    drawObject?(scene: Scene, object: TileObject): boolean;
}

/** `inject(RenderCallbackManager)` */
export class RenderCallbackManager {
    private callbacks: RenderCallback[] = [];

    register(callback: RenderCallback): void {
        this.callbacks = [...this.callbacks, callback];
    }

    unregister(callback: RenderCallback): void {
        const index = this.callbacks.indexOf(callback);
        if (index >= 0) this.callbacks = this.callbacks.toSpliced(index, 1);
    }

    /** Whether anybody asks about actors, or about objects. */
    has(method: keyof RenderCallback): boolean {
        return this.callbacks.some((callback) => callback[method]);
    }

    addEntity(actor: Actor, ui: boolean): boolean {
        return this.callbacks.every((callback) => ask(() => callback.addEntity?.(actor, ui)));
    }

    drawObject(scene: Scene, object: TileObject): boolean {
        return this.callbacks.every((callback) => ask(() => callback.drawObject?.(scene, object)));
    }
}

/** One that fails hides nothing. */
function ask(question: () => boolean | undefined): boolean {
    try {
        return question() !== false;
    } catch (error) {
        console.error("exception in render callback", error);
        return true;
    }
}
