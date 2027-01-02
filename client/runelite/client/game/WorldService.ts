/*
 * Copyright (c) 2019, Adam <Adam@sigterm.info>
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
import { World } from "../../http/api/worlds/World";
import { WorldRegion } from "../../http/api/worlds/WorldRegion";
import { WorldResult } from "../../http/api/worlds/WorldResult";
import { WorldType } from "../../http/api/worlds/WorldType";
import type { WorldSwitcher } from "../../../game/worldswitcher/WorldSwitcher";

/** How old the list may get before asking for it again, as RuneLite's. */
const WORLD_FETCH_MILLIS = 10 * 60 * 1000;

/**
 * RuneLite's WorldService. RuneLite downloads OSRS's worlds; these are the ones the World Switcher
 * lists. Asking them how they are opens a connection to each, so that waits for a plugin to inject
 * this, and is done again only when one reads a list over ten minutes old while in the game.
 */
export class WorldService {
    private askedAt = 0;

    constructor(private readonly switcher: Pick<WorldSwitcher, "listed" | "listLoaded" | "refresh">, private readonly isLoggedIn: () => boolean) {
        this.refresh();
    }

    /** Ask for the list again. The answers take some seconds. */
    refresh(): void {
        this.askedAt = Date.now();
        void this.switcher.refresh().catch(() => {});
    }

    /** Null until the first list is in. */
    getWorlds(): WorldResult | null {
        if (Date.now() - this.askedAt >= WORLD_FETCH_MILLIS && this.isLoggedIn()) this.refresh();
        if (!this.switcher.listLoaded()) return null;
        return new WorldResult(this.switcher.listed()
            .map((world) => new World(world.id, WorldType.fromMask(world.properties), world.address, world.name,
                WorldRegion.fromLocationId(world.location), world.offline ? -1 : world.population))
            .sort((a, b) => a.getId() - b.getId()));
    }
}
