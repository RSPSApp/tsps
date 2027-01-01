/*
 * Copyright (c) 2018, James Swindle <wilingua@gmail.com>
 * Copyright (c) 2018, Adam <Adam@sigterm.info>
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
import type { Client, NPC } from "@runelite/api/Client";
import { GameStateChanged, NpcChanged, NpcDespawned, NpcSpawned } from "@runelite/api/events";
import { GameState } from "@runelite/api/GameState";
import type { PerspectiveClient } from "@runelite/api/Perspective";
import type { WorldView } from "@runelite/api/WorldView";
import type { ClientThread } from "@runelite/client/callback/ClientThread";
import type { EventBus } from "@runelite/client/eventbus/EventBus";
import type { ModelOutlineRenderer } from "@runelite/client/ui/overlay/outline/ModelOutlineRenderer";
import type { OverlayManager } from "@runelite/client/ui/overlay/OverlayManager";
import type { HighlightedNpc } from "./HighlightedNpc";
import { NpcMinimapOverlay } from "./NpcMinimapOverlay";
import { NpcOverlay } from "./NpcOverlay";

type Highlighter = (npc: NPC) => HighlightedNpc | null | undefined;

/** One plugin's fault must not stop another, which may be the one that calls `rebuild()`. */
function ask(highlighter: Highlighter, npc: NPC): ReturnType<Highlighter> {
    try {
        return highlighter(npc);
    } catch (error) {
        console.error("[NpcOverlayService] a highlighter failed", error);
        return null;
    }
}

/** After plugins, which note an NPC as it spawns and ask for it in their highlighter. */
const AFTER_PLUGINS = -1;

/**
 * RuneLite's NpcOverlayService (`inject(NpcOverlayService)`): a plugin's function says which NPCs
 * are marked and how. It is asked as an NPC spawns or changes, and for all of them by `rebuild()`.
 */
export class NpcOverlayService {
    private readonly highlighters: Highlighter[] = [];
    private readonly highlightedNpcs = new Map<NPC, HighlightedNpc>();
    private readonly overlays: [NpcOverlay, NpcMinimapOverlay];
    /** Set while there is a highlighter: without one this costs nothing. */
    private unsubscribe: Array<() => void> = [];

    constructor(
        private readonly client: Client,
        scene: PerspectiveClient,
        private readonly clientThread: ClientThread,
        private readonly overlayManager: OverlayManager,
        outlines: ModelOutlineRenderer,
        private readonly eventBus: EventBus,
    ) {
        this.overlays = [new NpcOverlay(client, scene, outlines, this.highlightedNpcs), new NpcMinimapOverlay(this.highlightedNpcs)];
    }

    /** The first highlighter that gives something for an NPC decides. Keep the function: `unregisterHighlighter` needs the same one. */
    registerHighlighter(highlighter: Highlighter): void {
        this.highlighters.push(highlighter);
        if (this.unsubscribe.length === 0) this.start();
        // As a plugin often sets up what its function looks at right after this.
        this.clientThread.invokeLater(() => this.rebuild());
    }

    unregisterHighlighter(highlighter: Highlighter): void {
        const at = this.highlighters.indexOf(highlighter);
        if (at < 0) return;
        this.highlighters.splice(at, 1);
        if (this.highlighters.length === 0) this.stop();
        this.rebuild();
    }

    /** Asks the highlighters about every NPC again, after a setting or something else they look at changed. */
    rebuild(): void {
        this.clientThread.invoke(() => {
            this.highlightedNpcs.clear();
            if (this.highlighters.length > 0) this.addAll(this.client.getTopLevelWorldView());
        });
    }

    private start(): void {
        for (const overlay of this.overlays) this.overlayManager.add(overlay);
        const change = (npc: NPC) => {
            this.highlightedNpcs.delete(npc);
            this.add(npc);
        };
        this.unsubscribe = [
            this.eventBus.subscribe(NpcSpawned, (event) => change(event.getNpc()), AFTER_PLUGINS),
            this.eventBus.subscribe(NpcChanged, (event) => change(event.getNpc()), AFTER_PLUGINS),
            this.eventBus.subscribe(NpcDespawned, (event) => void this.highlightedNpcs.delete(event.getNpc()), AFTER_PLUGINS),
            this.eventBus.subscribe(GameStateChanged, (event) => {
                const state = event.getGameState();
                if (state === GameState.LOGIN_SCREEN || state === GameState.HOPPING) this.highlightedNpcs.clear();
            }),
        ];
    }

    private stop(): void {
        for (const overlay of this.overlays) this.overlayManager.remove(overlay);
        for (const unsubscribe of this.unsubscribe.splice(0)) unsubscribe();
    }

    private add(npc: NPC): void {
        for (const highlighter of this.highlighters) {
            const highlighted = ask(highlighter, npc);
            if (!highlighted) continue;
            this.highlightedNpcs.set(npc, highlighted);
            return;
        }
    }

    private addAll(view: WorldView | null): void {
        if (!view) return;
        for (const npc of view.npcs()) this.add(npc);
        for (const inside of view.worldViews()) this.addAll(inside);
    }
}
