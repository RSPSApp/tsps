/*
 * Copyright (c) 2018, arlyon <https://github.com/arlyon>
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
const SUFFIXES = ["", "K", "M", "B"];

// Java rounds the number's exact value, a tie to the even digit.
const format = (digits: number, roundingMode: "halfEven" | "floor") =>
    new Intl.NumberFormat("en-US", { maximumFractionDigits: digits, roundingMode } as Intl.NumberFormatOptions);
const NUMBER = format(3, "halfEven");
const DECIMAL = format(1, "floor");
const PRECISE_DECIMAL = format(3, "floor");
/** Only a multiple of 1/16 can be a tie at three decimals. `toFixed` takes the exact value, `Intl` the shortest text. */
const round = (number: number) => NUMBER.format(Number.isInteger(number * 16) ? number + 0 : Number(number.toFixed(3)));

/** RuneLite's QuantityFormatter. */
export const QuantityFormatter = {
    /** At most six characters: `9,450`, `100K`, `2.14B`. */
    quantityToStackSize(quantity: number): string {
        if (quantity < 0) return `-${QuantityFormatter.quantityToStackSize(-quantity)}`;
        if (quantity < 10_000) return round(quantity);
        const power = quantity >= 1e9 ? 3 : quantity >= 1e6 ? 2 : 1;
        const digits = round(quantity / 1000 ** power).slice(0, 4);
        return (digits.endsWith(".") ? digits.slice(0, 3) : digits) + SUFFIXES[power];
    },

    /** As the game writes it: `9450`, `100K`, `8.3M`, or with `precise` `8.32M`. */
    quantityToRSDecimalStack(quantity: number, precise = false): string {
        const text = String(quantity);
        if (text.length <= 4) return text;
        const power = quantity > 0 ? text.length - 1 : 0, thousands = Math.floor(power / 3);
        return (precise && power >= 6 ? PRECISE_DECIMAL : DECIMAL).format(quantity / 1000 ** thousands) + SUFFIXES[thousands];
    },

    /** The number in `1.5M`, `20K` or `1,234`. Throws when it isn't one. */
    parseQuantity(text: string): number {
        const suffix = /^-?[0-9,.]+([a-zA-Z]?)$/.exec(text)?.[1];
        const power = suffix === undefined ? -1 : SUFFIXES.indexOf(suffix.toUpperCase());
        // A float, as in RuneLite: large numbers come back a little off.
        const value = Math.fround(parseFloat(text.replace(/,/g, "")));
        if (power < 0 || Number.isNaN(value)) throw new Error(`${text} does not resemble a properly formatted stack.`);
        return Math.trunc(Math.fround(value * 1000 ** power));
    },

    /** With commas, and at most three decimals: `10,123,351`, `5.612`. */
    formatNumber(number: number): string {
        return round(number);
    },
};
