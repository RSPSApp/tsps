/*
 * Copyright (c) 2018, Kamiel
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
import { type Dimension, type Point, Polygon } from "@runelite/awt/Shapes";
import type { RenderableEntity } from "./LayoutableRenderableEntity";

/** Points on a whole circle: enough to look round at the sizes plugins use. */
const STEPS = 48;

/** RuneLite's ProgressPieComponent: a circle filled like a pie, from the top. */
export class ProgressPieComponent implements RenderableEntity {
    private diameter = 25;
    private borderColor: Color = Color.WHITE;
    private fill: Color = Color.WHITE;
    private stroke = 1;
    private progress = 0;
    private position: Point = { x: 0, y: 0 };

    setDiameter(diameter: number): void {
        this.diameter = diameter;
    }

    setBorderColor(color: Color): void {
        this.borderColor = color;
    }

    setBorder(color: Color, size: number): void {
        this.borderColor = color;
        this.stroke = size;
    }

    setFill(fill: Color): void {
        this.fill = fill;
    }

    setStroke(width: number): void {
        this.stroke = width;
    }

    /** From 0 to 1, anticlockwise. A negative one goes clockwise. */
    setProgress(progress: number): void {
        this.progress = progress;
    }

    /** The middle. */
    setPosition(position: Point): void {
        this.position = position;
    }

    render(graphics: Graphics2D): Dimension {
        const { diameter } = this, radius = diameter / 2;
        const left = this.position.x - Math.trunc(radius), top = this.position.y - Math.trunc(radius);
        const at = (turn: number): [number, number] => [left + radius - Math.sin(turn * 2 * Math.PI) * radius, top + radius - Math.cos(turn * 2 * Math.PI) * radius];
        const arc = (turns: number): [number, number][] => {
            const steps = Math.ceil(Math.abs(turns) * STEPS);
            return Array.from({ length: steps + 1 }, (_, i) => at((turns * i) / steps));
        };

        const progress = Math.max(-1, Math.min(1, this.progress));
        if (progress) {
            graphics.setColor(this.fill);
            graphics.fill(new Polygon([[left + radius, top + radius], ...arc(progress)]));
        }
        graphics.setStroke(this.stroke);
        graphics.setColor(this.borderColor);
        graphics.draw(new Polygon(arc(1).slice(1)));
        return { width: diameter, height: diameter };
    }
}
