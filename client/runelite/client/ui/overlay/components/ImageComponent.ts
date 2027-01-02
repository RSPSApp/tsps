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
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import { type Dimension, type Point, Rectangle } from "@runelite/awt/Shapes";
import type { BufferedImage } from "../../../util/AsyncBufferedImage";
import type { LayoutableRenderableEntity } from "./LayoutableRenderableEntity";

/** RuneLite's ImageComponent: an image in a panel, at its own size. */
export class ImageComponent implements LayoutableRenderableEntity {
    private readonly bounds = new Rectangle();
    private preferredLocation: Point = { x: 0, y: 0 };

    constructor(private readonly image: BufferedImage | null) {}

    getBounds(): Rectangle {
        return this.bounds;
    }

    setPreferredLocation(position: Point): void {
        this.preferredLocation = position;
    }

    /** The image keeps its size. */
    setPreferredSize(_dimension: Dimension): void {}

    render(graphics: Graphics2D): Dimension | null {
        const { image, preferredLocation: { x, y } } = this;
        if (!image) return null;
        graphics.drawImage(image, x, y);
        this.bounds.setLocation(x, y);
        this.bounds.setSize(image.width, image.height);
        return { width: image.width, height: image.height };
    }
}
