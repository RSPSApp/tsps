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
import type { WorldRegion } from "./WorldRegion";
import type { WorldType } from "./WorldType";

/** A world as `WorldService` lists it. Nothing in it changes. */
export class World {
    constructor(
        private readonly id: number,
        private readonly types: ReadonlySet<WorldType>,
        private readonly address: string,
        private readonly activity: string,
        private readonly region: WorldRegion | null,
        private readonly players: number,
    ) {}

    /** The world's number, as the World Switcher shows it. */
    getId(): number {
        return this.id;
    }

    getTypes(): Set<WorldType> {
        return new Set(this.types);
    }

    getAddress(): string {
        return this.address;
    }

    /** The world's name. Our worlds have no activity of their own. */
    getActivity(): string {
        return this.activity;
    }

    /** Null when the list doesn't say, or names a place we don't know. */
    getRegion(): WorldRegion | null {
        return this.region;
    }

    /** How many are on it: -1 for a world that doesn't answer, and 0 for one that doesn't say. */
    getPlayers(): number {
        return this.players;
    }
}
