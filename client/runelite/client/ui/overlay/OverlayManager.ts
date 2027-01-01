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
import { InterfaceOverlay, type ItemsIn } from "./InterfaceOverlay";
import type { Overlay } from "./Overlay";
import { OverlayLayer } from "./OverlayLayer";
import type { OverlayMenuEntry } from "./OverlayMenuEntry";
import type { OverlayPlaces } from "./OverlayPlaces";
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
    const at = a.getPreferredPosition() ?? a.getPosition();
    const position = POSITIONS.indexOf(at) - POSITIONS.indexOf(b.getPreferredPosition() ?? b.getPosition());
    if (position) return position;
    const priority = a.getPriority() - b.getPriority();
    return at === OverlayPosition.DYNAMIC ? priority : -priority;
}

/**
 * RuneLite's OverlayManager: plugins `add` their overlays in startUp and `remove` them in
 * shutDown. They draw only while logged in. As in RuneLite, an overlay's layer, position and
 * priority are read when any overlay is added, removed or saved.
 */
export class OverlayManager implements ClientPlugin {
    private readonly overlays: Overlay[] = [];
    private sorted: WidgetOverlay[] = [];
    /** What draws the overlays that draw after an interface or layer. */
    private readonly inside = new Map<Overlay, InterfaceOverlay>();

    constructor(
        private readonly isLoggedIn: () => boolean,
        private readonly onMenuClicked?: (entry: OverlayMenuEntry, overlay: Overlay) => void,
        private readonly itemsIn: ItemsIn = () => undefined,
        private readonly places?: OverlayPlaces,
    ) {}

    /** False when it was already added. */
    add(overlay: Overlay): boolean {
        if (this.overlays.includes(overlay)) return false;
        this.overlays.push(overlay);
        overlay.postMenuClicked = (entry) => this.onMenuClicked?.(entry, overlay);
        if (this.places) overlay.loadPlace(this.places);
        overlay.placeChanged = () => this.sort();
        this.sort();
        return true;
    }

    /** Keeps its preferred location, position and size for the next time. */
    saveOverlay(overlay: Overlay): void {
        this.places?.write(overlay.getName(), { ...overlay.savedPlace, size: overlay.getPreferredSize() ?? undefined });
        this.sort();
    }

    /** Puts it back in its own place, and keeps that. */
    resetOverlay(overlay: Overlay): void {
        overlay.setPlace({});
        this.places?.write(overlay.getName(), {});
        overlay.revalidate();
    }

    /** Another profile has other places. */
    reloadPlaces(): void {
        for (const overlay of this.overlays) {
            if (this.places) overlay.loadPlace(this.places);
            overlay.revalidate();
        }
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
        for (const overlay of this.inside.keys()) if (!this.overlays.includes(overlay)) this.inside.delete(overlay);
        this.sorted = [...this.overlays].sort(compareOverlays).flatMap((overlay): WidgetOverlay[] => {
            const own = overlay.getLayer() === OverlayLayer.MANUAL ? [] : [overlay];
            if (overlay.getDrawHooks().size === 0) return own;
            let inside = this.inside.get(overlay);
            if (!inside) this.inside.set(overlay, (inside = new InterfaceOverlay(overlay, this.itemsIn)));
            return [...own, inside];
        });
    }
}
