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
import type { Color } from "@runelite/awt/Color";
import { type Plugin, pluginKey } from "../../../plugins/Plugin";
import type { BufferedImage } from "../../../util/AsyncBufferedImage";
import type { OverlayMenuEntry } from "../OverlayMenuEntry";
import { InfoBoxPriority } from "./InfoBoxPriority";

/** RuneLite's InfoBox: a small square with an image and a text. `inject(InfoBoxManager).addInfoBox(box)` shows it. */
export abstract class InfoBox {
    /** The manager's: the image at the size the player chose, and the group the box is in. */
    scaledImage: BufferedImage | null = null;
    layer: string | null = null;

    private priority: InfoBoxPriority = InfoBoxPriority.NONE;
    private tooltip: string | null = null;
    private menuEntries: OverlayMenuEntry[] = [];

    constructor(private image: BufferedImage | null, private readonly plugin: Plugin) {}

    /** Shown at the bottom of the box, or null for none. */
    abstract getText(): string | null;

    /** Null for white. */
    abstract getTextColor(): Color | null;

    /** False hides it for now. */
    render(): boolean {
        return true;
    }

    /** True removes it. */
    cull(): boolean {
        return false;
    }

    /**
     * What a player's choice to detach the box is saved under, and every box with this name moves along.
     * RuneLite's has the class name, which a published plugin doesn't keep: override it to have a plugin's
     * boxes detach one by one.
     */
    getName(): string {
        return `${pluginKey(this.plugin)}_InfoBox`;
    }

    getPlugin(): Plugin {
        return this.plugin;
    }

    getImage(): BufferedImage | null {
        return this.image;
    }

    /** Call `infoBoxManager.updateInfoBoxImage(box)` after it for a box that is already shown. */
    setImage(image: BufferedImage | null): void {
        this.image = image;
    }

    getPriority(): InfoBoxPriority {
        return this.priority;
    }

    setPriority(priority: InfoBoxPriority): void {
        this.priority = priority;
    }

    getTooltip(): string | null {
        return this.tooltip;
    }

    /** `</br>` starts a new line. */
    setTooltip(tooltip: string | null): void {
        this.tooltip = tooltip;
    }

    getMenuEntries(): OverlayMenuEntry[] {
        return this.menuEntries;
    }

    setMenuEntries(menuEntries: OverlayMenuEntry[]): void {
        this.menuEntries = menuEntries;
    }
}
