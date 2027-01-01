/*
 * Copyright (c) 2017, Adam <Adam@sigterm.info>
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
import { getLevelForXp, MAX_REAL_LEVEL, MAX_VIRTUAL_LEVEL, MAX_XP, XP_TABLE } from "../../rs/skill/skills";

/** RuneLite's Experience. Levels go up to 126, the virtual level at 200M experience. */
export const Experience = {
    MAX_REAL_LEVEL,
    MAX_VIRT_LEVEL: MAX_VIRTUAL_LEVEL,
    MAX_SKILL_XP: MAX_XP,
    MAX_COMBAT_LEVEL: 126,

    getXpForLevel(level: number): number {
        if (!(level >= 1 && level <= MAX_VIRTUAL_LEVEL)) throw new Error(`${level} is not a valid level`);
        return XP_TABLE[level];
    },

    getLevelForXp(xp: number): number {
        if (xp < 0) throw new Error(`XP (${xp}) must not be negative`);
        return getLevelForXp(xp);
    },

    getCombatLevelPrecise(attack: number, strength: number, defence: number, hitpoints: number, magic: number, ranged: number, prayer: number): number {
        const half = (level: number) => Math.floor(level / 2);
        return 0.25 * (defence + hitpoints + half(prayer)) +
            Math.max(0.325 * (attack + strength), 0.325 * (half(ranged) + ranged), 0.325 * (half(magic) + magic));
    },

    getCombatLevel(attack: number, strength: number, defence: number, hitpoints: number, magic: number, ranged: number, prayer: number): number {
        return Math.floor(Experience.getCombatLevelPrecise(attack, strength, defence, hitpoints, magic, ranged, prayer));
    },
};
