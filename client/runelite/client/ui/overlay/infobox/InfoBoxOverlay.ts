/*
 * Copyright (c) 2017, Seth <Sethtroll3@gmail.com>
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
import type { Color } from "@runelite/awt/Color";
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import { type Dimension, Rectangle } from "@runelite/awt/Shapes";
import { InfoBoxComponent } from "../components/InfoBoxComponent";
import { ComponentOrientation } from "../components/PanelComponent";
import { menuRow, type Overlay, type OverlayMenuRow } from "../Overlay";
import type { OverlayMenuEntry } from "../OverlayMenuEntry";
import { OverlayPanel } from "../OverlayPanel";
import { Tooltip, type TooltipManager } from "../tooltip/TooltipManager";
import type { InfoBox } from "./InfoBox";

const GAP = 1;
const DEFAULT_WRAP_COUNT = 4;

/** The player's settings for info boxes. */
export type InfoBoxStyle = { size: number; outline: boolean; background: Color };

/** RuneLite's InfoBoxOverlay: one group of info boxes, which the player can move. */
export class InfoBoxOverlay extends OverlayPanel {
    private readonly infoBoxes: InfoBox[] = [];
    private hovered: InfoBox | null = null;
    /** The size the last frame had, to find a box back where the overlay was drawn. */
    private lastSize: Dimension | null = null;
    private readonly failedBoxes = new WeakSet<InfoBox>();

    constructor(
        name: string,
        private orientation: ComponentOrientation,
        private readonly client: Pick<Client, "isMenuOpen" | "getMouseCanvasPosition">,
        private readonly tooltips: TooltipManager,
        private readonly style: () => InfoBoxStyle,
        private readonly menuClicked: (entry: OverlayMenuEntry, infoBox: InfoBox, group: InfoBoxOverlay) => void,
        private readonly merge: (from: InfoBoxOverlay, into: InfoBoxOverlay) => void,
    ) {
        super(name);
        this.setClearChildren(false);
        this.setDragTargetable(true);
        this.panelComponent.setWrap(true);
        this.panelComponent.setBackgroundColor(null);
        this.panelComponent.setBorder(new Rectangle());
        this.panelComponent.setGap({ x: GAP, y: GAP });
    }

    getInfoBoxes(): InfoBox[] {
        return this.infoBoxes;
    }

    flip(): ComponentOrientation {
        const { HORIZONTAL, VERTICAL } = ComponentOrientation;
        return (this.orientation = this.orientation === HORIZONTAL ? VERTICAL : HORIZONTAL);
    }

    override onDrag(other: Overlay): boolean {
        if (!(other instanceof InfoBoxOverlay)) return false;
        this.merge(other, this);
        return true;
    }

    override render(graphics: Graphics2D): Dimension | null {
        const menuOpen = this.client.isMenuOpen();
        if (!menuOpen) this.hovered = null;
        const children = this.panelComponent.getChildren();
        children.length = 0;
        const { size, outline, background } = this.style();
        // As wide as four boxes, and as high when they go down. The gap after the last counts too.
        const wrapAt = DEFAULT_WRAP_COUNT * (size + GAP);
        this.panelComponent.setPreferredSize({ width: wrapAt, height: wrapAt });
        this.panelComponent.setOrientation(this.orientation);
        // A copy: a box may remove itself as it is asked.
        for (const infoBox of [...this.infoBoxes]) {
            const component = this.componentOf(infoBox);
            if (!component) continue;
            component.setOutline(outline);
            component.setPreferredSize({ width: size, height: size });
            component.setBackgroundColor(background);
            children.push(component);
        }
        const dimension = super.render(graphics);
        this.hover(menuOpen);
        this.lastSize = dimension;
        return dimension;
    }

    /** Null for a box that is hidden, or whose plugin fails. */
    private componentOf(infoBox: InfoBox): InfoBoxComponent | null {
        try {
            if (!infoBox.render()) return null;
            const component = new InfoBoxComponent();
            component.setText(infoBox.getText());
            const color = infoBox.getTextColor();
            if (color) component.setColor(color);
            component.setImage(infoBox.scaledImage);
            component.setTooltip(infoBox.getTooltip());
            component.setInfoBox(infoBox);
            return component;
        } catch (error) {
            if (!this.failedBoxes.has(infoBox)) console.error(`[infobox] ${infoBox.getPlugin().getName()}'s info box failed to render`, error);
            this.failedBoxes.add(infoBox);
            return null;
        }
    }

    /** The box under the mouse shows its tooltip, and its entries in the right-click menu. */
    private hover(menuOpen: boolean): void {
        const drawn = this.getBounds(), { lastSize } = this;
        if (!lastSize || drawn.width <= 0 || drawn.height <= 0) return;
        const mouse = this.client.getMouseCanvasPosition();
        const x = ((mouse.x - drawn.x) * lastSize.width) / drawn.width, y = ((mouse.y - drawn.y) * lastSize.height) / drawn.height;
        const component = (this.panelComponent.getChildren() as InfoBoxComponent[]).find((child) => child.getBounds().contains(x, y));
        if (!component) return;
        const tooltip = component.getTooltip();
        if (tooltip) this.tooltips.add(new Tooltip(tooltip));
        if (!menuOpen) this.hovered = component.getInfoBox();
    }

    /** Those of the box under the mouse. */
    override menuEntries(): OverlayMenuRow[] {
        const infoBox = this.hovered;
        return infoBox?.getMenuEntries().map((entry) => menuRow(entry, () => this.menuClicked(entry, infoBox, this))) ?? [];
    }
}
