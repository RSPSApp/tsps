/*
 * Copyright (c) 2020 Abex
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
import { WorldType } from "@runelite/api/WorldType";

type WorldTypes = { getWorldType(): ReadonlySet<WorldType> };

/** Which worlds share a character's progress. Keep the order: a profile's key is made from it. */
const TYPES = {
    STANDARD: [],
    BETA: [WorldType.NOSAVE_MODE, WorldType.BETA_WORLD],
    QUEST_SPEEDRUNNING: [WorldType.QUEST_SPEEDRUNNING],
    DEADMAN: [WorldType.DEADMAN],
    PVP_ARENA: [WorldType.PVP_ARENA],
    TRAILBLAZER_LEAGUE: [],
    DEADMAN_REBORN: [],
    SHATTERED_RELICS_LEAGUE: [],
    TRAILBLAZER_RELOADED_LEAGUE: [],
    RAGING_ECHOES_LEAGUE: [],
    GRID_MASTER: [],
    DEMONIC_PACTS_LEAGUE: [WorldType.SEASONAL],
} satisfies Record<string, readonly WorldType[]>;

export type RuneScapeProfileType = keyof typeof TYPES;

const NAMES = Object.keys(TYPES) as RuneScapeProfileType[];

export const RuneScapeProfileType = {
    ...(Object.fromEntries(NAMES.map((name) => [name, name])) as { readonly [K in RuneScapeProfileType]: K }),

    /** The last one wins: a seasonal Deadman world is a seasonal one. */
    getCurrent(client: WorldTypes): RuneScapeProfileType {
        const types = client.getWorldType();
        return NAMES.findLast((name) => TYPES[name].some((type: WorldType) => types.has(type))) ?? "STANDARD";
    },
};

/** Its place in RuneLite's enum. */
export const profileTypeOrdinal = (type: RuneScapeProfileType): number => NAMES.indexOf(type);
