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
import { GameState } from "@runelite/api/GameState";
import type { WorldView } from "@runelite/api/WorldView";
import { ItemContainerChanged, NpcSpawned, PlayerSpawned, WorldEntitySpawned } from "@runelite/api/events";
import type { ClientThread } from "@runelite/client/callback/ClientThread";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import type { NpcImpl } from "../../impl/ActorImpl";
import { ClientImpl } from "../../impl/ClientImpl";
import { postScene } from "../../impl/SceneEventSource";
import type { OsrsClient } from "../../../game/OsrsClient";

/** RuneLite's GameEventManager: tells a part of a plugin that starts late what is already there. */
export class GameEventManager {
    private readonly eventBus = new EventBus();

    constructor(
        private readonly client: OsrsClient,
        private readonly clientThread: Pick<ClientThread, "invoke">,
    ) {}

    /**
     * Gives the subscriber, and nobody else, the events for the item containers, NPCs, players,
     * objects, ground items and boats that are there now. Nothing happens before a login.
     */
    simulateGameEvents(subscriber: object): void {
        const api = new ClientImpl(this.client);
        if (api.getGameState() !== GameState.LOGGED_IN) return;
        this.clientThread.invoke(() => {
            this.eventBus.register(subscriber);
            try {
                for (const container of api.getItemContainers()) this.eventBus.post(new ItemContainerChanged(container.getId(), container));
                this.simulate(api.getTopLevelWorldView());
            } finally {
                this.eventBus.unregister(subscriber);
            }
        });
    }

    private simulate(view: WorldView): void {
        for (const npc of view.npcs()) this.eventBus.post(new NpcSpawned(npc as NpcImpl));
        for (const player of view.players()) this.eventBus.post(new PlayerSpawned(player));
        postScene(this.client, view, this.eventBus);
        for (const boat of view.worldEntities()) {
            this.eventBus.post(new WorldEntitySpawned(boat));
            this.simulate(boat.getWorldView());
        }
    }
}
