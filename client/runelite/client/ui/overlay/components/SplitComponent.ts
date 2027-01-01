/*
 * Copyright (c) 2018, Jasper Ketelaar <jasper0781@gmail.com>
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
import { type Dimension, type Point, Rectangle } from "@runelite/awt/Shapes";
import { ComponentConstants } from "./ComponentConstants";
import type { LayoutableRenderableEntity } from "./LayoutableRenderableEntity";
import { ComponentOrientation } from "./PanelComponent";

/** RuneLite's SplitComponent: two components, one under or beside the other. The second gets the room that is left. */
export class SplitComponent implements LayoutableRenderableEntity {
    private first!: LayoutableRenderableEntity;
    private second!: LayoutableRenderableEntity;
    private preferredLocation: Point = { x: 0, y: 0 };
    private preferredSize: Dimension = { width: ComponentConstants.STANDARD_WIDTH, height: 0 };
    private orientation: ComponentOrientation = ComponentOrientation.VERTICAL;
    private gap: Point = { x: 0, y: 0 };
    private bounds = new Rectangle(0, 0, 0, 0);

    static builder(): SplitComponentBuilder {
        return new SplitComponentBuilder();
    }

    setFirst(first: LayoutableRenderableEntity): void {
        this.first = first;
    }

    setSecond(second: LayoutableRenderableEntity): void {
        this.second = second;
    }

    setPreferredLocation(position: Point): void {
        this.preferredLocation = position;
    }

    setPreferredSize(dimension: Dimension): void {
        this.preferredSize = dimension;
    }

    setOrientation(orientation: ComponentOrientation): void {
        this.orientation = orientation;
    }

    /** Between the two: `y` when one is under the other, `x` when they are side by side. */
    setGap(gap: Point): void {
        this.gap = gap;
    }

    getBounds(): Rectangle {
        return this.bounds;
    }

    render(graphics: Graphics2D): Dimension {
        const { x, y } = this.preferredLocation, { width, height } = this.preferredSize;
        const draw = (part: LayoutableRenderableEntity, dx: number, dy: number): Dimension => {
            part.setPreferredLocation({ x: x + dx, y: y + dy });
            part.setPreferredSize({ width: width - dx, height: height - dy });
            return part.render(graphics) ?? { width: 0, height: 0 };
        };
        const vertical = this.orientation === ComponentOrientation.VERTICAL;
        const first = draw(this.first, 0, 0);
        const dx = vertical ? 0 : first.width + this.gap.x, dy = vertical ? first.height + this.gap.y : 0;
        const second = draw(this.second, dx, dy);
        const size = { width: Math.max(first.width, dx + second.width), height: Math.max(first.height, dy + second.height) };
        this.bounds = new Rectangle(x, y, size.width, size.height);
        return size;
    }
}

export class SplitComponentBuilder {
    private readonly component = new SplitComponent();

    first(first: LayoutableRenderableEntity): this {
        this.component.setFirst(first);
        return this;
    }

    second(second: LayoutableRenderableEntity): this {
        this.component.setSecond(second);
        return this;
    }

    preferredLocation(position: Point): this {
        this.component.setPreferredLocation(position);
        return this;
    }

    preferredSize(dimension: Dimension): this {
        this.component.setPreferredSize(dimension);
        return this;
    }

    orientation(orientation: ComponentOrientation): this {
        this.component.setOrientation(orientation);
        return this;
    }

    gap(gap: Point): this {
        this.component.setGap(gap);
        return this;
    }

    build(): SplitComponent {
        return this.component;
    }
}
