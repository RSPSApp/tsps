/*
 * Copyright (c) 2018, Woox <https://github.com/wooxsolo>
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
import * as HitsplatID from "./HitsplatID";

const MINE: ReadonlySet<number> = new Set([
    HitsplatID.BLOCK_ME, HitsplatID.DAMAGE_ME, HitsplatID.DAMAGE_ME_CYAN, HitsplatID.DAMAGE_ME_YELLOW,
    HitsplatID.DAMAGE_ME_ORANGE, HitsplatID.DAMAGE_ME_WHITE, HitsplatID.DAMAGE_ME_POISE, HitsplatID.DAMAGE_MAX_ME,
    HitsplatID.DAMAGE_MAX_ME_CYAN, HitsplatID.DAMAGE_MAX_ME_ORANGE, HitsplatID.DAMAGE_MAX_ME_YELLOW,
    HitsplatID.DAMAGE_MAX_ME_WHITE, HitsplatID.DAMAGE_MAX_ME_POISE,
]);
const OTHERS: ReadonlySet<number> = new Set([
    HitsplatID.BLOCK_OTHER, HitsplatID.DAMAGE_OTHER, HitsplatID.DAMAGE_OTHER_CYAN, HitsplatID.DAMAGE_OTHER_YELLOW,
    HitsplatID.DAMAGE_OTHER_ORANGE, HitsplatID.DAMAGE_OTHER_WHITE, HitsplatID.DAMAGE_OTHER_POISE,
]);

/** RuneLite's Hitsplat: one hit shown on an actor. */
export class Hitsplat {
    constructor(
        private readonly type: number,
        private readonly amount: number,
    ) {}

    /** One of HitsplatID. */
    getHitsplatType(): number {
        return this.type;
    }

    getAmount(): number {
        return this.amount;
    }

    /** The local player dealt it, or it is on them. */
    isMine(): boolean {
        return MINE.has(this.type);
    }

    /** Someone else dealt it. */
    isOthers(): boolean {
        return OTHERS.has(this.type);
    }
}
