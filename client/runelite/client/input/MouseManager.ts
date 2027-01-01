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
import type { MouseEvent, MouseWheelEvent } from "@runelite/awt/MouseEvent";
import type { MouseListener, MouseWheelListener } from "./MouseListener";

/** RuneLite's `MouseManager` (`inject(MouseManager)`): plugins' mouse listeners, which come before the game. */
export class MouseManager {
    /** Replaced on a change, so a listener may register or unregister while one runs. */
    private listeners: readonly MouseListener[] = [];
    private wheelListeners: readonly MouseWheelListener[] = [];

    registerMouseListener(listener: MouseListener): void;
    /** `position` 0 comes before the others. */
    registerMouseListener(position: number, listener: MouseListener): void;
    registerMouseListener(first: number | MouseListener, second?: MouseListener): void {
        this.listeners = added(this.listeners, first, second);
    }

    unregisterMouseListener(listener: MouseListener): void {
        this.listeners = this.listeners.filter((other) => other !== listener);
    }

    registerMouseWheelListener(listener: MouseWheelListener): void;
    registerMouseWheelListener(position: number, listener: MouseWheelListener): void;
    registerMouseWheelListener(first: number | MouseWheelListener, second?: MouseWheelListener): void {
        this.wheelListeners = added(this.wheelListeners, first, second);
    }

    unregisterMouseWheelListener(listener: MouseWheelListener): void {
        this.wheelListeners = this.wheelListeners.filter((other) => other !== listener);
    }

    hasListeners(): boolean {
        return this.listeners.length > 0;
    }

    hasWheelListeners(): boolean {
        return this.wheelListeners.length > 0;
    }

    process(method: keyof MouseListener, event: MouseEvent): MouseEvent {
        return pass(this.listeners, event, (listener, current) => listener[method]?.(current));
    }

    processMouseWheelMoved(event: MouseWheelEvent): MouseWheelEvent {
        return pass(this.wheelListeners, event, (listener, current) => listener.mouseWheelMoved(current));
    }
}

function added<T extends object>(listeners: readonly T[], first: number | T, second?: T): readonly T[] {
    if (typeof first === "number") return [...listeners.slice(0, first), second!, ...listeners.slice(first)];
    return listeners.includes(first) ? listeners : [...listeners, first];
}

/** Each listener gets the event the one before it returned, until one consumes it. */
function pass<T, E extends MouseEvent>(listeners: readonly T[], event: E, tell: (listener: T, event: E) => E | undefined): E {
    for (const listener of listeners) {
        if (event.isConsumed()) break;
        try {
            event = tell(listener, event) ?? event;
        } catch (error) {
            console.error("[MouseManager] A mouse listener failed", error);
        }
    }
    return event;
}
