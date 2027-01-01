/*
 * Copyright (c) 2018, Adam <Adam@sigterm.info>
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
import { GameState } from "@runelite/api/GameState";
import type { KeyEvent } from "@runelite/awt/KeyEvent";
import type { KeyListener } from "./KeyListener";

type KeyMethod = "keyPressed" | "keyReleased" | "keyTyped";

/** RuneLite's `KeyManager` (`inject(KeyManager)`): plugins' key listeners, which come before the game. */
export class KeyManager {
    /** Replaced on a change, so a listener may register or unregister while one runs. */
    private listeners: readonly KeyListener[] = [];

    constructor(private readonly client: { getGameState(): GameState }) {}

    registerKeyListener(listener: KeyListener): void {
        if (!this.listeners.includes(listener)) this.listeners = [...this.listeners, listener];
    }

    unregisterKeyListener(listener: KeyListener): void {
        this.listeners = this.listeners.filter((other) => other !== listener);
    }

    hasListeners(): boolean {
        return this.listeners.length > 0;
    }

    processKeyPressed(event: KeyEvent): void {
        this.process("keyPressed", event);
    }

    processKeyReleased(event: KeyEvent): void {
        this.process("keyReleased", event);
    }

    processKeyTyped(event: KeyEvent): void {
        this.process("keyTyped", event);
    }

    focusLost(): void {
        for (const listener of this.listeners) run(() => listener.focusLost?.());
    }

    private process(method: KeyMethod, event: KeyEvent): void {
        const atLogin = this.client.getGameState() === GameState.LOGIN_SCREEN;
        for (const listener of this.listeners) {
            if (event.isConsumed()) return;
            run(() => {
                if (!atLogin || listener.isEnabledOnLoginScreen?.()) listener[method]?.(event);
            });
        }
    }
}

/** One plugin's error must not take the key from the others, or from the game. */
function run(listen: () => void): void {
    try {
        listen();
    } catch (error) {
        console.error("[KeyManager] A key listener failed", error);
    }
}
