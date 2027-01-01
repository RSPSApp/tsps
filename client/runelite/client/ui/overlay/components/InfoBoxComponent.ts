/*
 * Copyright (c) 2016-2017, Adam <Adam@sigterm.info>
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
import { Color } from "@runelite/awt/Color";
import type { FontHandle, Graphics2D } from "@runelite/awt/Graphics2D";
import { type Dimension, type Point, Rectangle } from "@runelite/awt/Shapes";
import type { BufferedImage } from "../../../util/AsyncBufferedImage";
import { FontManager } from "../../FontManager";
import type { InfoBox } from "../infobox/InfoBox";
import { BackgroundComponent } from "./BackgroundComponent";
import { ComponentConstants } from "./ComponentConstants";
import type { LayoutableRenderableEntity } from "./LayoutableRenderableEntity";
import { TextComponent } from "./TextComponent";

const SEPARATOR = 3;
const DEFAULT_SIZE = 32;

/** RuneLite's InfoBoxComponent: a square with an image in the middle and a text at the bottom. */
export class InfoBoxComponent implements LayoutableRenderableEntity {
    private readonly bounds = new Rectangle();
    private tooltip: string | null = null;
    private preferredLocation: Point = { x: 0, y: 0 };
    private preferredSize: Dimension = { width: DEFAULT_SIZE, height: DEFAULT_SIZE };
    private text: string | null = null;
    private color: Color = Color.WHITE;
    private font: FontHandle = "infobox";
    private outline = false;
    private backgroundColor: Color = ComponentConstants.STANDARD_BACKGROUND_COLOR;
    private image: BufferedImage | null = null;
    private infoBox: InfoBox | null = null;

    getBounds(): Rectangle {
        return this.bounds;
    }

    setPreferredLocation(position: Point): void {
        this.preferredLocation = position;
    }

    setPreferredSize(dimension: Dimension): void {
        this.preferredSize = dimension;
    }

    setText(text: string | null): void {
        this.text = text;
    }

    setColor(color: Color): void {
        this.color = color;
    }

    setFont(font: FontHandle): void {
        this.font = font;
    }

    setOutline(outline: boolean): void {
        this.outline = outline;
    }

    setBackgroundColor(color: Color): void {
        this.backgroundColor = color;
    }

    setImage(image: BufferedImage | null): void {
        this.image = image;
    }

    getTooltip(): string | null {
        return this.tooltip;
    }

    setTooltip(tooltip: string | null): void {
        this.tooltip = tooltip;
    }

    getInfoBox(): InfoBox | null {
        return this.infoBox;
    }

    setInfoBox(infoBox: InfoBox): void {
        this.infoBox = infoBox;
    }

    /** Nothing without an image. */
    render(graphics: Graphics2D): Dimension {
        const { image, text } = this;
        if (!image) return { width: 0, height: 0 };
        const size = Math.max(this.preferredSize.width, this.preferredSize.height);
        const { x, y } = this.preferredLocation;
        graphics.setFont(size < DEFAULT_SIZE ? FontManager.getRunescapeSmallFont() : this.font);

        const background = new BackgroundComponent();
        background.setBackgroundColor(this.backgroundColor);
        background.setRectangle(new Rectangle(x, y, size, size));
        background.render(graphics);

        graphics.drawImage(image, x + Math.trunc((size - image.width) / 2), y + Math.trunc((size - image.height) / 2));

        if (text) {
            const caption = new TextComponent();
            caption.setColor(this.color);
            caption.setOutline(this.outline);
            caption.setText(text);
            caption.setPosition(x + Math.trunc((size - graphics.getFontMetrics().stringWidth(text)) / 2), y + size - SEPARATOR);
            caption.render(graphics);
        }
        this.bounds.setLocation(x, y);
        this.bounds.setSize(size, size);
        return { width: size, height: size };
    }
}
