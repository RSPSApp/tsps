/*
 * Copyright (c) 2019, Adam <Adam@sigterm.info>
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
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import type { Dimension, Rectangle } from "@runelite/awt/Shapes";
import {
    BANK_DEPOSITBOX, BANKMAIN, BANKSIDE, EQUIPMENT_SIDE, GE_OFFERS_SIDE, GE_PRICECHECKER_SIDE, INVENTORY, POH_COSTUMES_SIDE,
    SEED_VAULT_DEPOSIT, SHARED_BANK, SHOPSIDE, TRADEMAIN, TRADESIDE, WORNITEMS,
} from "@runelite/api/gameval/InterfaceID";
import type { WidgetItem } from "@runelite/api/widgets/WidgetItem";
import { Overlay } from "./Overlay";
import { OverlayLayer } from "./OverlayLayer";
import { OverlayPosition } from "./OverlayPosition";

/** bankmain:items and shared_bank:items. */
const BANK_ITEMS = 12, SHARED_BANK_ITEMS = 10;

/**
 * RuneLite's WidgetItemOverlay: draws on the items of the interfaces it names with
 * `showOnInventory()` and the like in its constructor, one `renderItemOverlay` an item.
 */
export abstract class WidgetItemOverlay extends Overlay {
    private widgetItems: readonly WidgetItem[] = [];

    protected constructor(name: string) {
        super(name, OverlayPosition.DYNAMIC);
        super.setPriority(Overlay.PRIORITY_LOW);
        super.setLayer(OverlayLayer.MANUAL);
    }

    abstract renderItemOverlay(graphics: Graphics2D, itemId: number, widgetItem: WidgetItem): void;

    /** For the client: the items to draw on next. */
    setWidgetItems(items: readonly WidgetItem[]): void {
        this.widgetItems = items;
    }

    override render(graphics: Graphics2D): Dimension | null {
        const clip = graphics.getClipBounds();
        for (const item of this.widgetItems) {
            // What is drawn on an item that is partly scrolled away is cut off where the item is.
            const parent = item.getWidget().getParent()?.getBounds();
            graphics.setClip(parent && !within(item.getCanvasBounds(), parent) ? parent : clip);
            this.renderItemOverlay(graphics, item.getId(), item);
        }
        graphics.setClip(clip);
        return null;
    }

    protected showOnInventory(): void {
        this.showOnInterfaces(BANK_DEPOSITBOX, BANKSIDE, SHOPSIDE, GE_OFFERS_SIDE, GE_PRICECHECKER_SIDE, EQUIPMENT_SIDE, INVENTORY,
            SEED_VAULT_DEPOSIT, TRADEMAIN, TRADESIDE, POH_COSTUMES_SIDE);
    }

    protected showOnBank(): void {
        this.drawAfterLayer(BANKMAIN, BANK_ITEMS);
        this.drawAfterLayer(SHARED_BANK, SHARED_BANK_ITEMS);
    }

    protected showOnEquipment(): void {
        this.showOnInterfaces(WORNITEMS);
    }

    protected showOnInterfaces(...ids: number[]): void {
        for (const id of ids) this.drawAfterInterface(id);
    }

    override setPosition(): void {
        throw new Error("a WidgetItemOverlay has its own position");
    }

    override setLayer(): void {
        throw new Error("a WidgetItemOverlay has its own layer");
    }
}

/** As in RuneLite, an item against the right or bottom edge isn't. */
const within = (inner: Rectangle, outer: Rectangle): boolean =>
    inner.x >= outer.x && inner.y >= outer.y &&
    inner.x + inner.width < outer.x + outer.width && inner.y + inner.height < outer.y + outer.height;
