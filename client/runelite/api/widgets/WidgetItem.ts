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
import { Point } from "@runelite/api/Point";
import type { Rectangle } from "@runelite/awt/Shapes";
import type { Widget } from "./Widget";

/** An item an interface shows. */
export class WidgetItem {
    constructor(
        private readonly id: number,
        private readonly quantity: number,
        private readonly canvasBounds: Rectangle,
        private readonly widget: Widget,
        private readonly draggingCanvasBounds: Rectangle | null = null,
    ) {}

    /** A `gameval.ItemID`. */
    getId(): number {
        return this.id;
    }

    getQuantity(): number {
        return this.quantity;
    }

    getWidget(): Widget {
        return this.widget;
    }

    /** Where the player drags it, or null. */
    getDraggingCanvasBounds(): Rectangle | null {
        return this.draggingCanvasBounds;
    }

    /** Where it is drawn, in canvas pixels. With false where it is when it isn't dragged, with true only where it is dragged. */
    getCanvasBounds(): Rectangle;
    getCanvasBounds(dragging: boolean): Rectangle | null;
    getCanvasBounds(dragging?: boolean): Rectangle | null {
        if (dragging === undefined) return this.draggingCanvasBounds ?? this.canvasBounds;
        return dragging ? this.draggingCanvasBounds : this.canvasBounds;
    }

    /** The top left corner of `getCanvasBounds()`. */
    getCanvasLocation(): Point {
        const { x, y } = this.getCanvasBounds();
        return new Point(Math.trunc(x), Math.trunc(y));
    }
}
