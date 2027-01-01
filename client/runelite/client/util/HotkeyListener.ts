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
import type { KeyEvent } from "@runelite/awt/KeyEvent";
import { Keybind } from "../config/Keybind";
import type { KeyListener } from "../input/KeyListener";

/** RuneLite's `HotkeyListener`: a key listener for one keybind, which the game then doesn't get. */
export abstract class HotkeyListener implements KeyListener {
    private pressed = false;
    private consumingTyped = false;
    private enabledOnLoginScreen = false;

    constructor(private readonly keybind: () => Keybind) {}

    /** Once per press, not again while it is held. */
    hotkeyPressed(): void {}

    hotkeyReleased(): void {}

    setEnabledOnLoginScreen(enabled: boolean): void {
        this.enabledOnLoginScreen = enabled;
    }

    isEnabledOnLoginScreen(): boolean {
        return this.enabledOnLoginScreen;
    }

    focusLost(): void {
        this.release();
    }

    keyTyped(event: KeyEvent): void {
        if (this.consumingTyped) event.consume();
    }

    keyPressed(event: KeyEvent): void {
        if (!this.keybind().matches(event)) return;
        const wasPressed = this.pressed;
        this.pressed = true;
        if (!wasPressed) this.hotkeyPressed();
        // The game keeps Shift, Ctrl and Alt.
        if (Keybind.getModifierForKeyCode(event.getKeyCode()) !== null) return;
        this.consumingTyped = true;
        event.consume();
    }

    keyReleased(event: KeyEvent): void {
        if (this.keybind().matches(event)) this.release();
    }

    private release(): void {
        if (!this.pressed) return;
        this.pressed = false;
        this.consumingTyped = false;
        this.hotkeyReleased();
    }
}
