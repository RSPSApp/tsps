/*
 * Copyright (c) 2018, Jordan Atwood <jordan.atwood423@gmail.com>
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

const hex = (value: number, digits: number) => (value >>> 0).toString(16).padStart(digits, "0");
const HEX = /^(#|0x)?[0-9a-fA-F]{1,8}$/;
const ALPHA_HEX = /^(#|0x)?[0-9a-fA-F]{7,8}$/;

/** RuneLite's ColorUtil. */
export const ColorUtil = {
    /** `<col=rrggbb>` */
    colorTag(color: Color): string {
        return `<col=${ColorUtil.colorToHexCode(color)}>`;
    },

    prependColorTag(text: string, color: Color): string {
        return ColorUtil.colorTag(color) + text;
    },

    wrapWithColorTag(text: string, color: Color): string {
        return `${ColorUtil.prependColorTag(text, color)}</col>`;
    },

    /** `#rrggbb` */
    toHexColor(color: Color): string {
        return `#${ColorUtil.colorToHexCode(color)}`;
    },

    /** `rrggbb` */
    colorToHexCode(color: Color): string {
        return hex(color.getRGB() & 0xffffff, 6);
    },

    /** `aarrggbb` */
    colorToAlphaHexCode(color: Color): string {
        return hex(color.getRGB(), 8);
    },

    /** The colour a fraction `t` of the way from `a` to `b`, alpha included. */
    colorLerp(a: Color, b: Color, t: number): Color {
        const mix = (from: number, to: number) => Math.round(from + t * (to - from));
        return new Color(
            mix(a.getRed(), b.getRed()), mix(a.getGreen(), b.getGreen()),
            mix(a.getBlue(), b.getBlue()), mix(a.getAlpha(), b.getAlpha()),
        );
    },

    colorWithAlpha(color: Color, alpha: number): Color {
        if (color.getAlpha() === alpha) return color;
        return new Color(color.getRed(), color.getGreen(), color.getBlue(), ColorUtil.constrainValue(alpha));
    },

    isAlphaHex(text: string): boolean {
        return ALPHA_HEX.test(text);
    },

    isHex(text: string): boolean {
        return HEX.test(text);
    },

    constrainValue(value: number): number {
        return Math.min(255, Math.max(0, value));
    },

    /** An ARGB int as saved in config (decimal, or hex after `#` or `0x`), or null when it isn't one. */
    fromString(text: string): Color | null {
        const [, sign, prefix, digits] = /^([+-]?)(#|0[xX])?([0-9a-fA-F]+)$/.exec(text) ?? [];
        if (!digits || (!prefix && /\D/.test(digits))) return null;
        const value = parseInt(digits, prefix ? 16 : 10) * (sign === "-" ? -1 : 1);
        return value >= -0x80000000 && value <= 0x7fffffff ? Color.fromArgb(value) : null;
    },

    /** `rrggbb`, or `aarrggbb` with alpha, with or without `#` or `0x`; null when it isn't one. */
    fromHex(text: string): Color | null {
        const digits = text.replace(/^(#|0x)/, "");
        if (!/^[0-9a-fA-F]{1,8}$/.test(digits)) return null;
        return Color.fromArgb(parseInt(digits, 16), digits.length > 6);
    },
};
