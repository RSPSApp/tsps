/*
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
import type { Client, NPC, NPCComposition } from "@runelite/api/Client";
import { WorldArea } from "@runelite/api/coords/WorldArea";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import {
    AnimationChanged, GameTick, ItemDespawned, ItemQuantityChanged, ItemSpawned, NpcChanged, NpcDespawned, NpcLootReceived, NpcSpawned, PlayerDespawned,
    PlayerLootReceived, ScriptPreFired, ServerNpcLoot,
} from "@runelite/api/events";
import * as AnimationID from "@runelite/api/gameval/AnimationID";
import * as ItemID from "@runelite/api/gameval/ItemID";
import * as NpcID from "@runelite/api/gameval/NpcID";
import type { TileItem } from "@runelite/api/TileItem";
import type { EventBus } from "@runelite/client/eventbus/EventBus";
import { Text } from "@runelite/client/util/Text";
import { ItemStack } from "./ItemStack";
import type { NpcUtil } from "./NpcUtil";

/** The game's script that adds an item to its own loot tracker: `(npc, kill, item, quantity)`. */
const LOOTTRACKER_ADD_LOOT = 7192;
/** Before the plugins' own handlers, as in RuneLite, where this is made before any plugin. */
const FIRST = 0.5;
const LAST = -1000;

/** They drop their loot as this animation starts, not as they go. */
const DEATHS: ReadonlyMap<number, number> = new Map([
    [NpcID.SLAYER_KRAKEN, AnimationID.SWAN_QUEEN_DEATH],
    [NpcID.HUEY_HEAD_DEFEATED, AnimationID.HUEY_KNOCKOUT],
]);

/** They die with hitpoints left, so an item that came as they went is the sign. */
const FINISHED_OFF: ReadonlySet<number> = new Set([
    NpcID.SLAYER_GARGOYLE_1, NpcID.SLAYER_GARGOYLE_DEAD, NpcID.SLAYER_CAVE_GARGOYLE, NpcID.SUPERIOR_GARGOYLE, NpcID.SUPERIOR_GARGOYLE_DEAD,
    NpcID.GARGBOSS_DUSK_PHASE4, NpcID.GARGBOSS_DUSK_DEATH, NpcID.SLAYER_ROCKSLUG, NpcID.SLAYER_ROCKSLUG_BABY, NpcID.SUPERIOR_ROCKSLUG,
    NpcID.SLAYER_LIZARD_SMALL1_GREEN, NpcID.SLAYER_LIZARD_SMALL2_SANDY, NpcID.SLAYER_LIZARD_LARGE1_GREEN, NpcID.SLAYER_LIZARD_LARGE2_SANDY,
    NpcID.SLAYER_LIZARD_LARGE3_SANDY, NpcID.SLAYER_LIZARD_MASSIVE, NpcID.SLAYER_MUTATED_ZYGOMITE_ADOLESCENT, NpcID.SLAYER_MUTATED_ZYGOMITE_ADULT,
    NpcID.FOSSIL_ZYGOMITE,
    // Goes back into its wall at no hitpoints, and also when nobody fights it.
    NpcID.SWAMP_WALLBEAST_COMBAT,
]);

/** Forms whose loot comes this many ticks after they take it. */
const DELAYS: ReadonlyMap<number, number> = new Map([
    [NpcID.NIGHTMARE_DYING, 10], [NpcID.NIGHTMARE_CHALLENGE_DYING, 10],
    [NpcID.DUKE_SUCELLUS_DEAD, 5], [NpcID.DUKE_SUCELLUS_DEAD_QUEST, 5],
]);

/** Where this server drops the Kraken's loot (plugins/bosses/kraken/Loot.Kraken.js). */
const KRAKEN_SHORE = { x: 2280, y: 10031 };

const keyOf = ({ x, y, plane }: WorldPoint): string => `${x},${y},${plane}`;
/** One step back when the player is before `from`, and otherwise as far towards them as `reach`. */
const beside = (from: number, player: number, reach: number): number => (player < from ? from - 1 : from + Math.min(player - from, reach));

type Spawns = { at: WorldPoint; items: ItemStack[] };
type Delayed = { ticks: number; areas?: WorldArea[] };

/**
 * RuneLite's LootManager: which ground items came from which kill. The game doesn't say, so it is the
 * items that came where a dead NPC or player stood, in the tick they went.
 */
export class LootManager {
    /** This tick's new ground items by tile. */
    private readonly spawns = new Map<string, Spawns>();
    /** This tick's items that went, as `tile item quantity`. */
    private readonly gone: string[] = [];
    /** The tiles whose items have gone to a kill this tick. */
    private readonly claimed = new Set<string>();
    private playerLastTick: WorldPoint | null = null;
    private krakenPlayer: WorldPoint | null = null;
    private readonly delayed = new Map<NPC, Delayed>();
    private kill: { id: number; npc: NPCComposition | null; items: ItemStack[] } | null = null;

    constructor(
        private readonly client: Client,
        private readonly eventBus: EventBus,
        private readonly npcUtil: Pick<NpcUtil, "isDying">,
    ) {
        const nameOf = (event: ItemSpawned | ItemDespawned) =>
            `${keyOf(event.getTile().getWorldLocation())} ${event.getItem().getId()} ${event.getItem().getQuantity()}`;
        eventBus.subscribe(ItemDespawned, (event) => void this.gone.push(nameOf(event)), FIRST);
        eventBus.subscribe(ItemSpawned, (event) => {
            // Your item that everybody sees from now on: the server takes it away and sends it again.
            const before = event.getItem().isPrivate() ? -1 : this.gone.indexOf(nameOf(event));
            if (before >= 0) this.gone.splice(before, 1);
            else this.add(event.getTile().getWorldLocation(), event.getItem(), event.getItem().getQuantity());
        }, FIRST);
        // The server adds a stackable drop to your own fresh pile of it.
        eventBus.subscribe(ItemQuantityChanged, (event) =>
            this.add(event.getTile().getWorldLocation(), event.getItem(), event.getNewQuantity() - event.getOldQuantity()), FIRST);
        eventBus.subscribe(NpcDespawned, (event) => this.onNpcGone(event.getNpc()), FIRST);
        // The server sends a new form as a new NPC.
        eventBus.subscribe(NpcSpawned, (event) => this.onForm(event.getNpc()), FIRST);
        eventBus.subscribe(NpcChanged, (event) => this.onForm(event.getNpc()), FIRST);
        eventBus.subscribe(AnimationChanged, (event) => this.onAnimation(event), FIRST);
        eventBus.subscribe(PlayerDespawned, (event) => {
            const player = event.getPlayer(), at = player.getWorldLocation();
            if (player.getHealthRatio() !== 0) return;
            const items = this.take([at.toWorldArea()]);
            if (items.length > 0) eventBus.post(new PlayerLootReceived(player, items));
        }, FIRST);
        eventBus.subscribe(GameTick, () => this.onGameTick(), FIRST);
        // After the plugins, so they can still ask for this tick's items.
        eventBus.subscribe(GameTick, () => {
            this.spawns.clear();
            this.claimed.clear();
            this.gone.length = 0;
        }, LAST);
    }

    /** Also posts `ServerNpcLoot`. Apart from the rest, as it has to hear of every script that runs. */
    watchServerLoot(): void {
        this.eventBus.subscribe(ScriptPreFired, (event) => {
            if (event.getScriptId() !== LOOTTRACKER_ADD_LOOT) return;
            const args = event.getScriptEvent()?.getArguments();
            if (!args) return;
            const [npcId, kill, itemId, quantity] = args.slice(1).map(Number);
            if (this.kill?.id !== kill) {
                this.postServerLoot();
                const npc = this.client.getNpcDefinition(npcId), name = Text.removeTags(npc?.getName() ?? "");
                this.kill = { id: kill, npc: name && name !== "null" ? npc : null, items: [] };
            }
            this.kill!.items.push(new ItemStack(itemId, quantity));
        }, FIRST);
    }

    /** The items that came to a tile this tick. */
    getItemSpawns(worldPoint: WorldPoint): ItemStack[] {
        return [...this.spawns.get(keyOf(worldPoint))?.items ?? []];
    }

    private add(at: WorldPoint, item: TileItem, quantity: number): void {
        if (quantity <= 0) return;
        const key = keyOf(at), spawns = this.spawns.get(key) ?? { at, items: [] };
        spawns.items.push(new ItemStack(item.getId(), quantity));
        this.spawns.set(key, spawns);
    }

    private onNpcGone(npc: NPC): void {
        this.delayed.delete(npc);
        if (this.npcUtil.isDying(npc) || FINISHED_OFF.has(npc.getId())) this.postLoot(npc, this.dropAreas(npc));
    }

    private onForm(npc: NPC): void {
        const ticks = DELAYS.get(npc.getId());
        if (ticks === undefined) return;
        const isNightmare = npc.getId() === NpcID.NIGHTMARE_DYING || npc.getId() === NpcID.NIGHTMARE_CHALLENGE_DYING;
        // The Nightmare's depends on where the player is by then.
        this.delayed.set(npc, { ticks, areas: isNightmare ? undefined : this.dropAreas(npc) });
    }

    private onAnimation(event: AnimationChanged): void {
        const actor = event.getActor();
        if (!("getTransformedComposition" in actor)) return;
        const npc = actor as NPC, death = DEATHS.get(npc.getId());
        if (death === undefined || death !== npc.getAnimation()) return;
        // The kraken's loot comes as it goes, but where the player stood when this began.
        if (npc.getId() === NpcID.SLAYER_KRAKEN) this.krakenPlayer = this.client.getLocalPlayer()?.getWorldLocation() ?? null;
        else this.postLoot(npc, this.dropAreas(npc));
    }

    private onGameTick(): void {
        for (const [npc, delayed] of this.delayed) {
            if (--delayed.ticks > 0) continue;
            this.delayed.delete(npc);
            this.postLoot(npc, delayed.areas ?? [this.besideNpc(npc)]);
        }
        this.playerLastTick = this.client.getLocalPlayer()?.getWorldLocation() ?? this.playerLastTick;
        this.postServerLoot();
    }

    private postServerLoot(): void {
        const kill = this.kill;
        this.kill = null;
        if (kill?.npc) this.eventBus.post(new ServerNpcLoot(kill.npc, kill.items));
    }

    private postLoot(npc: NPC, areas: WorldArea[]): void {
        const items = this.take(areas);
        if (items.length > 0) this.eventBus.post(new NpcLootReceived(npc, items));
    }

    /** The new items in these places that no other kill has had. */
    private take(areas: WorldArea[]): ItemStack[] {
        return areas.flatMap((area) => area.toWorldPointList()).flatMap((point) => {
            const key = keyOf(point);
            if (this.claimed.has(key)) return [];
            this.claimed.add(key);
            return this.spawns.get(key)?.items ?? [];
        });
    }

    /** Where an NPC's loot falls. */
    private dropAreas(npc: NPC): WorldArea[] {
        const area = npc.getWorldArea(), { x, y, plane } = area.toWorldPoint(), width = area.getWidth(), height = area.getHeight();
        const player = this.playerLastTick;
        const around = (west: number, south: number, sizeX: number, sizeY: number) => [new WorldArea(x + west, y + south, sizeX, sizeY, plane)];
        switch (npc.getId()) {
            case NpcID.SLAYER_KRAKEN_BOSS:
            case NpcID.KRAKEN_PET:
            case NpcID.POH_KRAKEN_PET:
                // Under the player in RuneLite. This server always has it on the shore.
                return [...(player ? [player.toWorldArea()] : []), new WorldArea(KRAKEN_SHORE.x, KRAKEN_SHORE.y, 1, 1, plane)];
            case NpcID.SLAYER_KRAKEN:
                return this.krakenPlayer ? [this.krakenPlayer.toWorldArea()] : [area];
            case NpcID.SNAKEBOSS_BOSS_RANGED:
            case NpcID.SNAKEBOSS_BOSS_MELEE:
            case NpcID.SNAKEBOSS_BOSS_MAGIC: {
                const scales = [...this.spawns.values()].find(({ items }) => items.some((item) => item.getId() === ItemID.SNAKEBOSS_SCALE));
                return scales ? [scales.at.toWorldArea()] : [area];
            }
            case NpcID.POH_MOUNTED_VORKATH:
            case NpcID.VORKATH_SLEEPING_NOOP:
            case NpcID.VORKATH_SLEEPING:
            case NpcID.VORKATH_QUEST:
            case NpcID.VORKATH:
                // On the one of these eight tiles that is nearest to the player, and when two are, either.
                return [-1, 3, 7].flatMap((west) => [-1, 3, 7].flatMap((south) => (west === 3 && south === 3 ? [] : around(west, south, 1, 1))));
            case NpcID.NEX:
            case NpcID.NEX_SPAWNING:
            case NpcID.NEX_SOULSPLIT:
            case NpcID.NEX_DEFLECT:
            case NpcID.NEX_DYING:
                // Under the player, or under it.
                return player && this.spawns.has(keyOf(player)) ? [player.toWorldArea()] : [area];
            case NpcID.VETION_2:
            case NpcID.CLANCUP_CALLISTO:
            case NpcID.CALLISTO:
            case NpcID.CLANCUP_VENENATIS:
            case NpcID.VENENATIS:
            case NpcID.VETION_2_SINGLE:
            case NpcID.CALLISTO_SINGLES:
            case NpcID.VENENATIS_SINGLES:
                // The bones under it, the rest under the player.
                return player ? [area, player.toWorldArea()] : [area];
            case NpcID.DUKE_SUCELLUS_DEAD:
            case NpcID.DUKE_SUCELLUS_DEAD_QUEST:
                return around(width >> 1, -1, 1, 1);
            case NpcID.VARDORVIS:
            case NpcID.VARDORVIS_QUEST:
                return around(-2, -2, width + 4, height + 4);
            case NpcID.LEVIATHAN:
            case NpcID.LEVIATHAN_QUEST:
                return around(-8, -8, width + 16, height + 16);
            case NpcID.SWAMP_WALLBEAST_COMBAT:
                return around(-1, -1, 3, 3);
            case NpcID.HUEY_HEAD_DEFEATED:
                return around(-2, -10, 10, 10);
            default:
                return [area];
        }
    }

    /** The tile next to an NPC that is nearest to the player. */
    private besideNpc(npc: NPC): WorldArea {
        const area = npc.getWorldArea(), { x, y, plane } = area.toWorldPoint(), player = this.playerLastTick ?? area.toWorldPoint();
        return new WorldArea(beside(x, player.x, area.getWidth()), beside(y, player.y, area.getHeight()), 1, 1, plane);
    }
}
