/*
 * Copyright (c) 2017, Adam <Adam@sigterm.info>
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
import type { Client } from "@runelite/api/Client";
import { ConfigChanged, InfoBoxMenuClicked, ProfileChanged } from "@runelite/api/events";
import { MenuAction } from "@runelite/api/MenuAction";
import type { ConfigManager } from "../../../config/ConfigManager";
import { RuneLiteConfig } from "../../../config/RuneLiteConfig";
import type { EventBus } from "../../../eventbus/EventBus";
import { newImage, pendingImage } from "../../../util/AsyncBufferedImage";
import { ComponentOrientation } from "../components/PanelComponent";
import { overlayBackgroundColor } from "../OverlayFonts";
import type { OverlayManager } from "../OverlayManager";
import { OverlayMenuEntry } from "../OverlayMenuEntry";
import type { TooltipManager } from "../tooltip/TooltipManager";
import type { InfoBox } from "./InfoBox";
import { InfoBoxOverlay, type InfoBoxStyle } from "./InfoBoxOverlay";

const INFOBOXLAYER_KEY = "infoboxlayer";
const INFOBOXOVERLAY_KEY = "infoboxoverlay";
const ORIENTATION_PREFIX = "orient_";
const DEFAULT_LAYER = "InfoBoxOverlay";

const DETACH = new OverlayMenuEntry(MenuAction.RUNELITE_INFOBOX, "Detach", "InfoBox");
const FLIP = new OverlayMenuEntry(MenuAction.RUNELITE_INFOBOX, "Flip", "InfoBox Group");
const DELETE = new OverlayMenuEntry(MenuAction.RUNELITE_INFOBOX, "Delete", "InfoBox Group");

const compareInfoBoxes = (a: InfoBox, b: InfoBox): number =>
    a.getPriority() - b.getPriority() || compareText(a.getPlugin().getName(), b.getPlugin().getName());
const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * RuneLite's InfoBoxManager (`inject(InfoBoxManager)`). Plugins add their info boxes and remove them in
 * `shutDown()`. They show together in one group, until the player detaches some into a group of their own.
 */
export class InfoBoxManager {
    private readonly layers = new Map<string, InfoBoxOverlay>();

    constructor(
        private readonly client: Pick<Client, "isMenuOpen" | "getMouseCanvasPosition">,
        private readonly eventBus: EventBus,
        private readonly overlayManager: OverlayManager,
        private readonly configManager: ConfigManager,
        private readonly tooltips: TooltipManager,
    ) {
        eventBus.subscribe(ConfigChanged, (event) => {
            if (event.getGroup() === RuneLiteConfig.group && event.getKey() === "infoBoxSize") this.getInfoBoxes().forEach((box) => this.updateInfoBoxImage(box));
        });
        // The other profile can have other groups.
        eventBus.subscribe(ProfileChanged, () => {
            const infoBoxes = this.getInfoBoxes();
            infoBoxes.forEach((box) => this.removeInfoBox(box));
            [...this.layers.values()].forEach((overlay) => this.removeOverlay(overlay));
            infoBoxes.forEach((box) => this.addInfoBox(box));
        });
    }

    addInfoBox(infoBox: InfoBox): void {
        // Adding it again only moves it to its place.
        this.removeInfoBox(infoBox);
        this.updateInfoBoxImage(infoBox);
        const layer = this.configManager.getConfiguration(INFOBOXLAYER_KEY, infoBox.getName()) || DEFAULT_LAYER;
        infoBox.layer = layer;
        infoBox.getMenuEntries().push(DETACH, FLIP, ...(layer === DEFAULT_LAYER ? [] : [DELETE]));
        const infoBoxes = this.overlay(layer).getInfoBoxes();
        const after = infoBoxes.findIndex((other) => compareInfoBoxes(other, infoBox) > 0);
        infoBoxes.splice(after < 0 ? infoBoxes.length : after, 0, infoBox);
    }

    removeInfoBox(infoBox: InfoBox | null | undefined): void {
        if (!infoBox || infoBox.layer === null) return;
        this.removeFrom(this.layers.get(infoBox.layer), (box) => box === infoBox);
    }

    removeIf(filter: (infoBox: InfoBox) => boolean): void {
        for (const overlay of this.layers.values()) this.removeFrom(overlay, filter);
    }

    private removeFrom(overlay: InfoBoxOverlay | undefined, filter: (infoBox: InfoBox) => boolean): void {
        const infoBoxes = overlay?.getInfoBoxes() ?? [];
        for (const box of infoBoxes.filter(filter)) {
            const at = infoBoxes.indexOf(box);
            // A box can have removed itself while it was asked.
            if (at < 0) continue;
            infoBoxes.splice(at, 1);
            box.layer = null;
            const entries = box.getMenuEntries();
            for (const entry of [DETACH, FLIP, DELETE]) if (entries.includes(entry)) entries.splice(entries.indexOf(entry), 1);
        }
    }

    /** Moves all boxes of one group to another, as when the player drops it there. */
    mergeInfoBoxes(source: InfoBoxOverlay, dest: InfoBoxOverlay): void {
        this.move(source, source.getInfoBoxes(), dest.getName());
    }

    getInfoBoxes(): InfoBox[] {
        return [...this.layers.values()].flatMap((overlay) => overlay.getInfoBoxes());
    }

    /** Removes the boxes that are done. The client calls this every client tick. */
    cull(): void {
        this.removeIf((box) => {
            try {
                return box.cull();
            } catch (error) {
                console.error(`[infobox] ${box.getPlugin().getName()}'s info box failed to cull`, error);
                return true;
            }
        });
    }

    /** Call it after `infoBox.setImage()`. */
    updateInfoBoxImage(infoBox: InfoBox): void {
        const image = infoBox.getImage();
        if (!image) return;
        pendingImage(image)?.onLoaded(() => {
            if (infoBox.getImage() === image) this.updateInfoBoxImage(infoBox);
        });
        const { size } = this.style();
        const scale = Math.min(size / image.width, size / image.height);
        if (!(scale < 1)) {
            infoBox.scaledImage = image;
            return;
        }
        const scaled = newImage(Math.max(1, Math.trunc(image.width * scale)), Math.max(1, Math.trunc(image.height * scale)));
        scaled.getContext("2d")?.drawImage(image, 0, 0, scaled.width, scaled.height);
        infoBox.scaledImage = scaled;
    }

    private readonly style = (): InfoBoxStyle => {
        const config = this.configManager.getConfig(RuneLiteConfig);
        // RuneLite's own minimum.
        return { size: Math.max(2, config.infoBoxSize()), outline: config.infoBoxTextOutline(), background: overlayBackgroundColor() };
    };

    private overlay(name: string): InfoBoxOverlay {
        let overlay = this.layers.get(name);
        if (!overlay) {
            overlay = new InfoBoxOverlay(name, this.orientation(name), this.client, this.tooltips, this.style, (entry, infoBox, group) => this.onMenuClicked(entry, infoBox, group), (from, into) => this.mergeInfoBoxes(from, into));
            this.layers.set(name, overlay);
            this.overlayManager.add(overlay);
        }
        return overlay;
    }

    private removeOverlay(overlay: InfoBoxOverlay): void {
        this.overlayManager.remove(overlay);
        // A removed group can still be dropped on another one.
        if (this.layers.get(overlay.getName()) === overlay) this.layers.delete(overlay.getName());
    }

    private orientation(name: string): ComponentOrientation {
        const saved = this.configManager.getConfiguration(INFOBOXOVERLAY_KEY, ORIENTATION_PREFIX + name);
        return saved === ComponentOrientation.VERTICAL ? ComponentOrientation.VERTICAL : ComponentOrientation.HORIZONTAL;
    }

    private onMenuClicked(entry: OverlayMenuEntry, infoBox: InfoBox, group: InfoBoxOverlay): void {
        const overlay = this.layers.get(infoBox.layer ?? "");
        // It can be gone by now: a timer that ran out while the menu was open.
        if (overlay && entry === DETACH) {
            // All of that name, into a group with a name of its own.
            const boxes = overlay.getInfoBoxes().filter((box) => box.getName() === infoBox.getName());
            this.move(overlay, boxes, `${infoBox.getName()}_${Date.now()}`);
        } else if (overlay && entry === FLIP) {
            this.configManager.setConfiguration(INFOBOXOVERLAY_KEY, ORIENTATION_PREFIX + overlay.getName(), overlay.flip());
        } else if (overlay && entry === DELETE) {
            this.move(overlay, overlay.getInfoBoxes(), DEFAULT_LAYER);
        }
        if (this.eventBus.hasSubscribers(InfoBoxMenuClicked)) this.eventBus.post(new InfoBoxMenuClicked(entry, infoBox));
        if (entry.callback) entry.callback();
        else group.postMenuClicked?.(entry);
    }

    /** Moves boxes to another group and saves that. A group that is left empty goes away. */
    private move(from: InfoBoxOverlay, boxes: readonly InfoBox[], layer: string): void {
        const moved = [...boxes];
        for (const box of moved) {
            this.removeInfoBox(box);
            if (layer === DEFAULT_LAYER) this.configManager.unsetConfiguration(INFOBOXLAYER_KEY, box.getName());
            else this.configManager.setConfiguration(INFOBOXLAYER_KEY, box.getName(), layer);
        }
        if (!from.getInfoBoxes().length && from.getName() !== layer) {
            this.configManager.unsetConfiguration(INFOBOXOVERLAY_KEY, ORIENTATION_PREFIX + from.getName());
            this.removeOverlay(from);
        }
        for (const box of moved) this.addInfoBox(box);
    }
}
