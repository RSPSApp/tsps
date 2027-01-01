/*
 * Copyright (c) 2018, Tomas Slusny <slusnucky@gmail.com>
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
import type { ClientPlugin, WidgetOverlay } from "../../../../game/plugins/ClientPluginManager";
import type { Overlay } from "./Overlay";
import { OverlayLayer } from "./OverlayLayer";
import type { OverlayMenuEntry } from "./OverlayMenuEntry";
import { OverlayPosition } from "./OverlayPosition";

const LAYERS = Object.keys(OverlayLayer);
const POSITIONS = Object.keys(OverlayPosition);

/**
 * RuneLite's drawing order: by layer, then DYNAMIC before the snap corners. A higher priority
 * draws a DYNAMIC overlay later, so on top, and any other earlier, so nearer its corner.
 */
function compareOverlays(a: Overlay, b: Overlay): number {
    const layer = LAYERS.indexOf(a.getLayer()) - LAYERS.indexOf(b.getLayer());
    if (layer) return layer;
    const position = POSITIONS.indexOf(a.getPosition()) - POSITIONS.indexOf(b.getPosition());
    if (position) return position;
    const priority = a.getPriority() - b.getPriority();
    return a.getPosition() === OverlayPosition.DYNAMIC ? priority : -priority;
}

/**
 * RuneLite's OverlayManager: plugins `add` their overlays in startUp and `remove` them in
 * shutDown. They draw only while logged in. As in RuneLite, an overlay's layer, position and
 * priority are read when any overlay is added or removed.
 */
export class OverlayManager implements ClientPlugin {
    private readonly overlays: Overlay[] = [];
    private sorted: Overlay[] = [];

    constructor(
        private readonly isLoggedIn: () => boolean,
        private readonly onMenuClicked?: (entry: OverlayMenuEntry, overlay: Overlay) => void,
    ) {}

    /** False when it was already added. */
    add(overlay: Overlay): boolean {
        if (this.overlays.includes(overlay)) return false;
        this.overlays.push(overlay);
        overlay.postMenuClicked = (entry) => this.onMenuClicked?.(entry, overlay);
        this.sort();
        return true;
    }

    /** False when it was not there. */
    remove(overlay: Overlay): boolean {
        return this.removeIf((other) => other === overlay);
    }

    /** True when any overlay was removed. */
    removeIf(filter: (overlay: Overlay) => boolean): boolean {
        const kept = this.overlays.filter((overlay) => !filter(overlay));
        if (kept.length === this.overlays.length) return false;
        this.overlays.splice(0, this.overlays.length, ...kept);
        this.sort();
        return true;
    }

    anyMatch(filter: (overlay: Overlay) => boolean): boolean {
        return this.overlays.some(filter);
    }

    clear(): void {
        this.overlays.length = 0;
        this.sort();
    }

    widgetOverlays(): WidgetOverlay[] {
        return this.sorted.length > 0 && this.isLoggedIn() ? this.sorted : [];
    }

    private sort(): void {
        this.sorted = [...this.overlays].sort(compareOverlays);
    }
}
