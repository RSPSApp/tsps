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

type Values = {
    slot: number;
    isTwoHanded: boolean;
    astab: number;
    aslash: number;
    acrush: number;
    amagic: number;
    arange: number;
    dstab: number;
    dslash: number;
    dcrush: number;
    dmagic: number;
    drange: number;
    str: number;
    rstr: number;
    mdmg: number;
    prayer: number;
    aspeed: number;
};
type Builder = { [K in keyof Values]: (value: Values[K]) => Builder } & { build(): ItemEquipmentStats };

const NONE: Values = { slot: 0, isTwoHanded: false, astab: 0, aslash: 0, acrush: 0, amagic: 0, arange: 0, dstab: 0, dslash: 0, dcrush: 0, dmagic: 0, drange: 0, str: 0, rstr: 0, mdmg: 0, prayer: 0, aspeed: 0 };

/** RuneLite's ItemEquipmentStats: what an item gives while worn. */
export class ItemEquipmentStats {
    private constructor(private readonly values: Values) {}

    /** A value that isn't set is 0. */
    static builder(): Builder {
        const values = { ...NONE };
        const setters = Object.fromEntries(Object.keys(NONE).map((name) => [name, (value: never) => {
            Object.assign(values, { [name]: value });
            return builder;
        }]));
        const builder = { ...setters, build: () => new ItemEquipmentStats({ ...values }) } as Builder;
        return builder;
    }

    /** An `EquipmentInventorySlot`'s number. */
    getSlot(): number {
        return this.values.slot;
    }

    isTwoHanded(): boolean {
        return this.values.isTwoHanded;
    }

    getAstab(): number {
        return this.values.astab;
    }

    getAslash(): number {
        return this.values.aslash;
    }

    getAcrush(): number {
        return this.values.acrush;
    }

    getAmagic(): number {
        return this.values.amagic;
    }

    getArange(): number {
        return this.values.arange;
    }

    getDstab(): number {
        return this.values.dstab;
    }

    getDslash(): number {
        return this.values.dslash;
    }

    getDcrush(): number {
        return this.values.dcrush;
    }

    getDmagic(): number {
        return this.values.dmagic;
    }

    getDrange(): number {
        return this.values.drange;
    }

    getStr(): number {
        return this.values.str;
    }

    getRstr(): number {
        return this.values.rstr;
    }

    /** In percent. */
    getMdmg(): number {
        return this.values.mdmg;
    }

    getPrayer(): number {
        return this.values.prayer;
    }

    /** In ticks. 0 for what isn't a weapon. */
    getAspeed(): number {
        return this.values.aspeed;
    }
}
