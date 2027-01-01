/*
 * Copyright (c) 2018, Cameron <moberg@tuta.io>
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
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import { type Dimension, type Point, Rectangle } from "@runelite/awt/Shapes";
import { ComponentConstants } from "./ComponentConstants";
import type { LayoutableRenderableEntity } from "./LayoutableRenderableEntity";
import { TextComponent } from "./TextComponent";

const SIDE_LABEL_OFFSET = 4;

export type LabelDisplayMode = "PERCENTAGE" | "FULL" | "TEXT_ONLY" | "BOTH";

/** RuneLite's ProgressBarComponent: a bar with text in the middle and, if wanted, at both ends. */
export class ProgressBarComponent implements LayoutableRenderableEntity {
    static readonly LabelDisplayMode = { PERCENTAGE: "PERCENTAGE", FULL: "FULL", TEXT_ONLY: "TEXT_ONLY", BOTH: "BOTH" } as const;

    private minimum = 0;
    private maximum = 100;
    private value = 0;
    private labelDisplayMode: LabelDisplayMode = "PERCENTAGE";
    private centerLabel: string | null = null;
    private leftLabel: string | null = null;
    private rightLabel: string | null = null;
    private foregroundColor = new Color(82, 161, 82);
    private backgroundColor = new Color(255, 255, 255, 127);
    private fontColor: Color = Color.WHITE;
    private preferredLocation: Point = { x: 0, y: 0 };
    private preferredSize: Dimension = { width: ComponentConstants.STANDARD_WIDTH, height: 16 };
    private bounds = new Rectangle(0, 0, 0, 0);

    setMinimum(minimum: number): void {
        this.minimum = minimum;
    }

    setMaximum(maximum: number): void {
        this.maximum = maximum;
    }

    setValue(value: number): void {
        this.value = value;
    }

    setLabelDisplayMode(mode: LabelDisplayMode): void {
        this.labelDisplayMode = mode;
    }

    setCenterLabel(label: string | null): void {
        this.centerLabel = label;
    }

    setLeftLabel(label: string | null): void {
        this.leftLabel = label;
    }

    setRightLabel(label: string | null): void {
        this.rightLabel = label;
    }

    setForegroundColor(color: Color): void {
        this.foregroundColor = color;
    }

    setBackgroundColor(color: Color): void {
        this.backgroundColor = color;
    }

    setFontColor(color: Color): void {
        this.fontColor = color;
    }

    setPreferredLocation(position: Point): void {
        this.preferredLocation = position;
    }

    setPreferredSize(dimension: Dimension): void {
        this.preferredSize = dimension;
    }

    getBounds(): Rectangle {
        return this.bounds;
    }

    render(graphics: Graphics2D): Dimension {
        const metrics = graphics.getFontMetrics();
        const { x, y } = this.preferredLocation;
        const current = this.value - this.minimum, ratio = current / (this.maximum - this.minimum);
        const text = [this.progress(current, ratio), this.centerLabel].filter(Boolean).join(" ");

        const width = this.preferredSize.width, height = Math.max(this.preferredSize.height, 16);
        const textY = y + Math.trunc((height - metrics.getHeight()) / 2) + metrics.getHeight();
        // Nothing for a range without width or a value below it.
        const filled = Math.max(0, Math.trunc(width * Math.min(1, ratio)) || 0);
        graphics.setColor(this.backgroundColor);
        graphics.fillRect(x + filled, y, width - filled, height);
        graphics.setColor(this.foregroundColor);
        graphics.fillRect(x, y, filled, height);

        const label = (at: number, words: string) => {
            const component = new TextComponent();
            component.setPosition(at, textY);
            component.setColor(this.fontColor);
            component.setText(words);
            component.render(graphics);
        };
        label(x + Math.trunc((width - metrics.stringWidth(text)) / 2), text);
        if (this.leftLabel !== null) label(x + SIDE_LABEL_OFFSET, this.leftLabel);
        if (this.rightLabel !== null) label(x + width - metrics.stringWidth(this.rightLabel) - SIDE_LABEL_OFFSET, this.rightLabel);

        this.bounds = new Rectangle(x, y, width, height);
        return { width, height };
    }

    private progress(current: number, ratio: number): string {
        const full = `${Math.floor(current)}/${this.maximum}`;
        switch (this.labelDisplayMode) {
            case "TEXT_ONLY": return "";
            case "PERCENTAGE": return percentage(ratio);
            case "BOTH": return `${full} (${percentage(ratio)})`;
            default: return full;
        }
    }
}

/** Java rounds a tie to the even digit: 12.25 is 12.2%. JavaScript rounds it up. */
function percentage(ratio: number): string {
    const percent = ratio * 100, tie = Number.isInteger(percent * 4) && !Number.isInteger(percent * 2);
    const tenths = Math.floor(percent * 10);
    return `${(tie ? (tenths + Math.abs(tenths % 2)) / 10 : percent).toFixed(1)}%`;
}
