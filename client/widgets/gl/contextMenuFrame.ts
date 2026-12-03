/*!
 * @license BSD-2-Clause
 * Copyright (c) 2019, Ron Young <https://github.com/raiyni>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice,
 *    this list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
 * ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

import type { ContextMenuPaint } from "../WidgetAppearance";
import type { GLRenderer } from "./renderer";

export function contextMenuColor(rgb: number, opacity = 1): [number, number, number, number] {
    return [(rgb >>> 16 & 255) / 255, (rgb >>> 8 & 255) / 255, (rgb & 255) / 255, opacity];
}

/**
 * Beveled frame adapted from RuneLite's MenuMixin at a3e9b790dd92d8fe7.
 * Geometry is in rendered pixels.
 */
export function drawContextMenuFrame(
    glr: GLRenderer,
    { x, y, w, h }: { x: number; y: number; w: number; h: number },
    scale: number,
    paint: ContextMenuPaint,
): void {
    const px = (value: number): number => Math.max(1, Math.round(value * scale));
    const stroke = px(1);
    const bevel = px(2);
    const inset = px(3);
    const right = x + w;
    const bottom = y + h;
    const headerBottom = y + px(17);
    const optionsTop = y + px(18);
    const border = contextMenuColor(paint.border);
    const insetBorder = contextMenuColor(paint.insetBorder);
    const padding = contextMenuColor(paint.padding);
    const background = contextMenuColor(paint.background);

    glr.drawRect(x + bevel, y, w - 2 * bevel, stroke, border);
    glr.drawRect(x + bevel, bottom - stroke, w - 2 * bevel, stroke, border);
    glr.drawRect(x, y + bevel, stroke, h - 2 * bevel, border);
    glr.drawRect(right - stroke, y + bevel, stroke, h - 2 * bevel, border);

    glr.drawRect(x + stroke, y + stroke, w - 2 * stroke, h - 2 * stroke, padding);
    glr.drawRect(x + stroke, y + stroke, stroke, stroke, border);
    glr.drawRect(right - bevel, y + stroke, stroke, stroke, border);
    glr.drawRect(x + stroke, bottom - bevel, stroke, stroke, border);
    glr.drawRect(right - bevel, bottom - bevel, stroke, stroke, border);

    glr.drawRectGradientVertical(x + bevel, y + stroke, w - 2 * bevel, headerBottom - y - stroke,
        contextMenuColor(paint.header[0]), contextMenuColor(paint.header[1]));
    glr.drawRect(x + stroke, y + bevel, bevel, px(5) - bevel, padding);
    glr.drawRect(right - inset, y + bevel, bevel, px(5) - bevel, padding);

    glr.drawRect(x + bevel, optionsTop, w - 2 * bevel, bottom - inset - optionsTop, insetBorder);
    glr.drawRect(x + inset, bottom - inset, w - 2 * inset, stroke, insetBorder);
    glr.drawRect(x + inset, optionsTop + stroke, w - 2 * inset, bottom - inset - optionsTop - stroke, background);
}
