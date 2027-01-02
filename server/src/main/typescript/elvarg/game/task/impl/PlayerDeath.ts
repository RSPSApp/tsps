import { GameConstants } from "../../GameConstants";
import { MORTAL_DEVELOPER_ATTRIBUTE } from "../../entity/impl/Mobile";
import { CombatFactory } from "../../content/combat/CombatFactory";
import { ItemOnGroundManager } from "../../entity/impl/grounditem/ItemOnGroundManager";
import { Player } from "../../entity/impl/player/Player";
import { PlayerRights } from "../../model/rights/PlayerRights";
import { Task } from "../Task";
import { Item } from "../../model/Item";
import { SkullType } from "../../model/SkullType";
import { PrayerData, PrayerHandler } from "../../content/PrayerHandler";
import { Skill } from "../../model/Skill";
import { Location } from "../../model/Location";
import type { Area } from "../../model/areas/Area";
import type { PrivateArea } from "../../model/areas/impl/PrivateArea";
import { Animation } from "../../model/Animation";
import { PluginManager } from "../../../plugins/PluginManager";
import { PluginContext } from "../../../plugins/PluginContext";
import { ItemIdentifiers } from "../../../util/ItemIdentifiers";
import { Barrows } from "../../content/combat/Barrows";
import { CombatSpecial } from "../../content/combat/CombatSpecial";
import { WeaponInterfaceManager } from "../../content/combat/WeaponInterfaceManager";
import { BonusManager } from "../../model/equipment/BonusManager";
import { Flag } from "../../model/Flag";
import { Wilderness } from "../../content/wilderness/Wilderness";
import { ArceuusThralls } from "../../content/combat/magic/ArceuusThralls";

export class PlayerDeathTask extends Task {
    /** The usual death line (Wiki: Death). */
    public static readonly DEATH_MESSAGE = "Oh dear, you are dead!";
    private player: Player;
    private killer: Player | undefined;
    /** Everyone whose damage counted when the player died. */
    private readonly damagers: Player[];
    /**
     * A death is judged by where it began: the seven ticks it takes may see an activity end and let the player go, or one
     * begin and take them along. So the area, whether items are lost and whom it is dangerous to are settled here.
     */
    private readonly area: Area | null;
    private loseItems: boolean;
    private readonly dangerous: boolean;
    private readonly groupDangerous: boolean;
    private itemsToKeep: Item[] = [];
    /**
     * Ticks a death waits, after the task's first, before animation 836: live plays it three ticks after 0 hitpoints shows.
     * Recorded alike on ordinary, Deadman, Last Man Standing, PvP and revision 237-238 Leagues worlds, with the respawn
     * seven ticks after 0 hitpoints shows.
     * A death a plugin settles as quick (onPlayerBeforeDeath `delay: 0`) skips them: the Wintertodt's cold overcoming a
     * player does it in 1 and 5 (rsprox 233/00732).
     */
    public static readonly DEATH_DELAY_TICKS = 2;
    /**
     * Ticks from animation 836 to the respawn: rsprox 426, 1084, 1085 and 2508. A plugin's own death may take others
     * (onPlayerBeforeDeath's `respawnDelay`).
     */
    public static readonly RESPAWN_DELAY_TICKS = 4;
    private readonly respawnDelay: number;
    private ticks: number;
    /** The death hooks (`onPlayerDeath`) have run, and the respawn they or the default made is done. */
    private hooksRan = false;
    private respawnDone = false;
    /** False when a plugin says the death line itself (onPlayerBeforeDeath's announce). */
    private announce: boolean;
    /** The respawn tick's line: a plugin's own (onPlayerBeforeDeath's message), or the usual one. */
    private message: string;
    /** The server is stopping, and this death is finished before the save (`finishForShutdown`). */
    private atShutdown = false;
    private failed = false;

    constructor(player: Player, announce = true, message: string = PlayerDeathTask.DEATH_MESSAGE,
        delay = 0, respawnDelay: number = PlayerDeathTask.RESPAWN_DELAY_TICKS) {
        super(1, false);
        this.respawnDelay = Math.max(1, Math.floor(respawnDelay) || PlayerDeathTask.RESPAWN_DELAY_TICKS);
        this.ticks = this.respawnDelay + Math.max(0, Math.floor(delay) || 0);
        this.player = player;
        this.announce = announce;
        this.message = message;
        const entries = this.player.getCombat().getRecentDamagerEntries();
        (this.player as any).__recentDeathDamagerEntries = entries;
        // For loot keys (LootKeys.plugin.js), as the killing blow lands: whose attack landed last, and how many ticks
        // ago each damager's last attack landed.
        const combat = this.player.getCombat();
        (this.player as any).__recentDeathFight = {
            finisher: combat.getLastAttacker?.() ?? null,
            sinceAttack: new Map(entries.map((entry) => [entry.player, combat.ticksSinceAttackBy?.(entry.player)])),
        };
        this.damagers = entries.map((entry) => entry.player);
        this.killer = player.getCombat().getKiller(true);
        if (this.killer?.hasLeftWorld?.()) PlayerDeathTask.absentKillers.set(player, this.killer);
        else PlayerDeathTask.absentKillers.delete(player);
        this.area = player.getArea?.() ?? null;
        // `player:death-began` { player, killer }: the death exists as the killing blow lands, a tick or so before `player:dying`.
        // Rules that decide what kind of death it is (a Wilderness escape) hear it before the questions below.
        PluginManager.emitCustomEvent("player:death-began", { player, killer: this.killer ?? null });
        this.loseItems = PluginManager.emitShouldDropItemsOnDeath(player, this.killer ?? null) ?? true;
        // `player:death-dangerous` { player, killer, itemsLost, dangerous, groupDangerous }: whether the death counts against a
        // Hardcore Ironman, and against the Hardcore groups and Hardcore Worlds, which count some that are safe for him. As
        // a rule those that lose items; content that says otherwise (a raid that takes the items itself) answers here.
        const danger = { player, killer: this.killer ?? null, itemsLost: this.loseItems,
            dangerous: this.loseItems, groupDangerous: this.loseItems };
        PluginManager.emitCustomEvent("player:death-dangerous", danger);
        this.dangerous = danger.dangerous;
        this.groupDangerous = danger.dangerous || danger.groupDangerous;
    }

    /**
     * Whether what `player` leaves stays its killer's alone: a bot killed a bot, and nothing says otherwise.
     * `player-death:bot-loot` { player, killer, public }: the killer's plan lets it go public as a player's kill does (`publicBotLoot`).
     */
    private static staysWithBot(player: Player, killer: Player | null | undefined): boolean {
        if (!killer || killer === player || killer.isPlayerBot?.() !== true || player.isPlayerBot?.() !== true) return false;
        const loot = { player, killer, public: false };
        PluginManager.emitCustomEvent("player-death:bot-loot", loot);
        return !loot.public;
    }

    /** The victim of the PvP death being finished at a server stop (`costsNothing`). */
    private static spared: Player | null = null;

    /**
     * Whether this death takes nothing from `player`: a PvP death that a server stop cuts short. Its loot would lie on a floor
     * that is not saved, so the victim keeps it all. The killer has the kill, and content pays them nothing for it.
     */
    public static costsNothing(player: Player): boolean {
        return PlayerDeathTask.spared === player;
    }

    /** Whether a server stop must finish this death: it takes items, or a Hardcore status. A safe death changes nothing that is saved. */
    public countsAtShutdown(): boolean {
        return this.isRunning() && (this.loseItems || this.dangerous || this.groupDangerous);
    }

    /**
     * The rest of the death, at once: the server is stopping and no tick follows (ShutdownDeaths). What is left of the wait
     * before the animation is skipped, so it takes the steps from there on at most. False when it stopped on an error or did not end.
     */
    public finishForShutdown(): boolean {
        this.atShutdown = true;
        this.ticks = Math.min(this.ticks, this.respawnDelay);
        if (PlayerDeathTask.costsAsPvp(this.player, this.killer) && !PlayerDeathTask.treatedAsPvm(this.player, this.killer, false)) {
            PlayerDeathTask.spared = this.player;
            this.loseItems = false;
        }
        const previousPlugin = PluginContext.enter(this.pluginName);
        try {
            for (let step = 0; step <= this.respawnDelay && this.isRunning(); step++) this.tick();
            return !this.failed && !this.isRunning();
        } finally {
            PluginContext.exit(previousPlugin);
            PlayerDeathTask.spared = null;
        }
    }

    /** What was in an open window comes back once the death is over: at the next login (OpenWindowItems) when the server is stopping. */
    private returnWindowItems(): void {
        if (!this.atShutdown) PluginManager.emitCustomEvent("window-items:return", { player: this.player });
    }

    private static readonly deathBones = new WeakSet<Item>();

    /** Whether `groundItem` is the bones a player's death left, not bones someone dropped. */
    public static isDeathBones(groundItem: { getItem(): Item }): boolean {
        return PlayerDeathTask.deathBones.has(groundItem.getItem());
    }

    /** Who had already left the world when each player's death began. */
    private static readonly absentKillers = new WeakMap<Player, Player>();

    /** Whether `killer` had left the world before `player`'s death began: nothing is paid to them for it (a coffer, a ring's coins). */
    public static killerLeftBefore(player: Player, killer: Player | null | undefined): boolean {
        return !!killer && PlayerDeathTask.absentKillers.get(player) === killer;
    }

    /**
     * Items the player owns that a full inventory has no room for: what was in an open window as the death began
     * (`window-items:hold`, kept by Player.keepForNextLogin). The same rows are always the same items.
     */
    private static besideInventory(player: Player): Item[] {
        const rows = player.getAttribute?.(Player.WINDOW_ITEMS_ATTRIBUTE);
        if (!Array.isArray(rows)) return [];
        return rows.map((row) => {
            let item = PlayerDeathTask.besideItems.get(row);
            if (!item) PlayerDeathTask.besideItems.set(row, item = new Item(row.id, row.amount, row.meta ?? null));
            return item;
        });
    }

    private static readonly besideItems = new WeakMap<object, Item>();

    /** The killer and everyone else who fought them: loot, kill rewards and counts come as the death ends. */
    public owes(player: Player): boolean {
        return this.killer != null && (this.killer === player || this.damagers.includes(player));
    }

    private lockedDown = false;

    /**
     * What the death takes from the player at once, the tick after the blow, though the animation may come later: no
     * fight, no walking, nothing open or on offer, so the ticks before it give them nothing.
     */
    private lockDown(): void {
        // Reset combat..
        this.player.getCombat().reset();
        this.player.getCombat().setUnderAttack(null);
        this.player.setFollowing(null);
        this.player.setMobileInteraction(null);
        this.player.setPositionToFace(null);
        this.player.setForceMovement(null);

        // Reset movement queue and disable it..
        this.player.getMovementQueue().setBlockMovement(true).reset();

        // Mark us as untargetable..
        this.player.setUntargetable(true);

        // What is in an open window or on offer in a trade is the player's as the rest is.
        PluginManager.emitCustomEvent("window-items:hold", { player: this.player });

        // Close all open interfaces..
        this.player.getPacketSender().sendInterfaceRemoval();

        // `player:death-held` { player, killer }: the death has the player, the tick after the blow, whatever the delay before
        // its animation. Content that ends with the death (a scene, a drink, a cart run) lets go of the player here.
        PluginManager.emitCustomEvent("player:death-held", { player: this.player, killer: this.killer ?? null });
    }

    public execute() {
        if (!this.player) {
            this.stop();
            return;
        }
        try {
            if (!this.lockedDown) {
                this.lockedDown = true;
                this.lockDown();
            }
            // The lines that come just before the death line, on its tick (Last Stand's cooldown ending: rsprox 227/00543 t2155).
            // Where the respawn takes longer they come when any other would: a tick before "You have died." in the Tombs of
            // Amascut and the Theatre of Blood (26 of 26, such as rsprox 3431 ticks 1306 and 1307).
            if (this.ticks === Math.max(0, this.respawnDelay - PlayerDeathTask.RESPAWN_DELAY_TICKS)) {
                PluginManager.emitCustomEvent("player:death-announce", { player: this.player });
            }
            switch (this.ticks) {
                case 0: {
                    // Send death message with jingle 90 on the respawn tick, four ticks after animation 836
                    // starts as a rule (rsprox 426, 431, 732, 1084, 1085, 4028, 4037, 4041, 4095: message, jingle and map
                    // rebuild share one tick).
                    if (this.announce) {
                        this.player.sendMessage(this.message);
                        this.player.getPacketSender().sendJingle(90);
                    }

                    const deathPosition = this.player.getLocation();
                    // `player:death-bones` may move where the death's drops fall (`location`): a deck goes with its boat.
                    const bones = { player: this.player, killer: this.killer ?? null, location: deathPosition, allow: !this.atShutdown };
                    PluginManager.emitCustomEvent("player:death-bones", bones);
                    if (bones.allow) {
                        const left = new Item(ItemIdentifiers.BONES);
                        PlayerDeathTask.deathBones.add(left);
                        ItemOnGroundManager.registerLocation(
                            this.killer ? this.killer : this.player,
                            left,
                            deathPosition,
                            PlayerDeathTask.dropArea({ player: this.player }),
                            PlayerDeathTask.staysWithBot(this.player, this.killer) ? { goesGlobal: false } : {}
                        );
                    }
                    // Moved drops lie in the open world, not in the area the player died in.
                    const dropArea = bones.location !== deathPosition ? null : undefined;
                    if (this.loseItems) {
                        this.itemsToKeep = PlayerDeathTask.dropItems(this.player, this.killer, bones.location, dropArea);
                    }
                    // Restore the player's default attributes (such as stats)..
                    this.player.resetAttributes();
                    ArceuusThralls.dismiss(this.player);
                    // Energy isn't restored, but the restore timer starts over on the respawn tick
                    // (rsprox captures: docs/special-attack-energy.md).
                    CombatSpecial.restartRestoreTimer(this.player, CombatSpecial.restoreDelayTicks(this.player));
                    // Hits still on their way (queued during the death animation, delayed projectiles,
                    // the rest of a multi-hit special) and the player's own pending damage (a poison
                    // tick) belong to the life that just ended: dropped, they can't land after the
                    // respawn. clearIncoming also cancels deferred hits by bumping the queue generation.
                    // A hold on the hits coming in ends with that life too.
                    const hitQueue = this.player.getCombat?.()?.getHitQueue?.();
                    hitQueue?.clearIncoming();
                    hitQueue?.clear();
                    hitQueue?.releaseIncomingHold();

                    // If the player lost items, the ones a death keeps come back.
                    if (this.loseItems) {
                        PlayerDeathTask.returnKeptItems(this.player, this.itemsToKeep, () =>
                            PlayerDeathTask.floorSpot(this.player, this.killer, bones.location, dropArea));
                        this.itemsToKeep = [];
                    }

                    // Notify defeat hooks for all deaths so plugins can apply
                    // post-death cleanup even when no killer is present.
                    PluginManager.emitPlayerDefeated(this.killer ?? null, this.player);
                    (this.player as any).__recentDeathDamagerEntries = null;
                    (this.player as any).__recentDeathFight = null;

                    GameConstants.PLAYER_PERSISTENCE.requestSave(this.player, "death");
                    const handledDeath = PluginManager.emitPlayerDeath({
                        player: this.player,
                        killer: this.killer ?? null,
                        itemsLost: this.loseItems,
                        handled: false,
                    });
                    this.hooksRan = true;
                    // Every observer hears the death, whichever death hook took it: `onPlayerDeath`
                    // stops at the first handler that sets `handled` (a quest's own respawn).
                    PluginManager.emitCustomEvent("player:died", {
                        player: this.player,
                        killer: this.killer ?? null,
                        itemsLost: this.loseItems,
                        dangerous: this.dangerous,
                        groupDangerous: this.groupDangerous,
                        area: this.area,
                    });

                    if (!handledDeath) {
                        // Respawn policies run after every dangerous-death observer, including Hardcore.
                        const respawn = { player: this.player, killer: this.killer ?? null, handled: false };
                        PluginManager.emitCustomEvent("player:respawn", respawn);
                        if (!respawn.handled) {
                            this.player.moveTo(GameConstants.DEFAULT_LOCATION);
                        }
                    }
                    // `player:respawned` { player, killer }: this death's respawn is made, a death hook's own too
                    // (`player:respawn` is not asked when a hook took the death).
                    PluginManager.emitCustomEvent("player:respawned", { player: this.player, killer: this.killer ?? null });
                    this.respawnDone = true;
                    // A death that lost nothing: what was in an open window and doesn't fit comes back at the respawn.
                    this.returnWindowItems();
                    GameConstants.PLAYER_PERSISTENCE.requestSave(this.player, "respawn");

                    // Stop the event..
                    this.stop();
                    break;
                }

                case this.respawnDelay: {
                    // Perform death animation..
                    this.player.performAnimation(new Animation(836));
                    PluginManager.emitCustomEvent("player:dying", { player: this.player, killer: this.killer ?? null });

                    break;
                }
            }
            this.ticks--;
        } catch (e) {
            this.failed = true;
            super.stop();
            console.error(e);
            this.player.resetAttributes();
            // `player:death-failed` { player, handled, hooksRan }: the death stopped on an error. Content that marked
            // the death as its own forgets it here. Before the death hooks ran (`hooksRan` false) it may take the
            // respawn (`handled`) as its hook would have; after, the death has been settled and nothing more is done.
            const failed = { player: this.player, handled: false, hooksRan: this.hooksRan };
            try {
                PluginManager.emitCustomEvent("player:death-failed", failed);
            } catch (error) {
                console.error(error);
            }
            if (!failed.handled && !this.respawnDone) this.player.moveTo(GameConstants.DEFAULT_LOCATION);
            this.returnWindowItems();
        }
    }

    /**
     * A death's item loss at `position`: the items a death keeps are set aside and returned, the
     * rest go to the death-drops hooks (a grave) or the floor, and the inventory and equipment
     * are emptied. `returnKeptItems` gives the kept ones back.
     */
    public static dropItems(player: Player, killer: Player | null | undefined, position: Location,
        dropArea?: PrivateArea | null): Item[] {
        const beside = PlayerDeathTask.besideInventory(player);
        // Every item rule below (kept items, components, Ironman loot, broken items, the grave) takes the PvM branch then.
        if (PlayerDeathTask.treatedAsPvm(player, killer, false)) killer = null;
        const keepKiller = killer && killer !== player ? killer : null;
        const kept = PlayerDeathTask.getItemsToKeep(player, PlayerDeathTask.getAmountToKeep(player, killer),
            PlayerDeathTask.protectsCosmetics(player, killer), beside, keepKiller);
        const itemsToKeep: Item[] = Array.isArray(kept) ? kept : [];
        const playerItems = PlayerDeathTask.splitIntoComponents(player, killer, itemsToKeep,
            player.getInventory().getValidItems().concat(player.getEquipment().getValidItems(), beside));
        const droppedItems: Item[] = [];
        const lostUntradeables: Item[] = [];
        const extras: Item[] = [];
        const fromUntradeables: Item[] = [];
        const layout = PlayerDeathTask.slotLayout(player);
        let dropped = false;
        let pluginHandledDrop = false;

        for (const item of playerItems) {
            const dropEligible =
                (item.isPlayerTradeable() || (!item.isLostOnDeath() && Barrows.isBarrowsItem(item.getId()))) &&
                !itemsToKeep.includes(item) &&
                !PlayerDeathTask.keepsEverything(player);
            const deathDropEvent = {
                player,
                killer: killer ?? null,
                item,
                kept: itemsToKeep.includes(item),
                location: position,
                area: PlayerDeathTask.dropArea({ player, area: dropArea }),
                shouldDropItems: !PlayerDeathTask.keepsEverything(player),
                dropEligible,
                suppressDefaultDrop: false,
                handled: false,
                extraDrops: [] as Item[],
            };
            // Asked before the hooks: one can make it tradeable.
            const carriedUntradeable = !item.isPlayerTradeable();
            const handled = PluginManager.emitPlayerDeathItemDrop(deathDropEvent);
            if (carriedUntradeable && !handled) fromUntradeables.push(item, ...deathDropEvent.extraDrops);
            // Items a hook adds to the death (a ring's imbue paid out as coins) are lost with it: to the grave or the
            // floor, as the rest are, or kept where the death keeps everything.
            for (const extra of deathDropEvent.extraDrops) {
                if (PlayerDeathTask.keepsEverything(player)) itemsToKeep.push(extra);
                else {
                    droppedItems.push(extra);
                    extras.push(extra);
                }
            }
            if (handled) {
                pluginHandledDrop = true;
                continue;
            }

            if (deathDropEvent.suppressDefaultDrop && deathDropEvent.dropEligible) {
                dropped = true;
                continue;
            }

            // Owners and developers keep everything.
            if (PlayerDeathTask.keepsEverything(player)) {
                if (!item.isLostOnDeath() && !itemsToKeep.includes(item)) {
                    itemsToKeep.push(item);
                }
                continue;
            }
            if (item.isLostOnDeath() || itemsToKeep.includes(item)) {
                continue;
            }
            // Untradeables are kept unless a death-drops hook takes them (a grave) or a mode
            // says they are never kept (Ultimate Ironman). The keep hook already excluded
            // them from the kept slots; honour that answer here too instead of returning them.
            if (!item.isPlayerTradeable() && !Barrows.isBarrowsItem(item.getId())) {
                if (PluginManager.emitShouldKeepItemOnDeath(player, item, keepKiller) === false) {
                    droppedItems.push(item);
                } else {
                    lostUntradeables.push(item);
                }
                continue;
            }
            droppedItems.push(item);
        }

        // Emitted with nothing lost too: a death still changes an existing grave.
        if (!PlayerDeathTask.keepsEverything(player)) {
            const before = droppedItems.length;
            PluginManager.emitPlayerDeathDrops({
                player,
                killer: killer ?? null,
                location: position,
                items: droppedItems,
                untradeables: lostUntradeables,
                extras,
                fromUntradeables,
                layout,
            });
            // What the victim's grave took is no loot.
            if (droppedItems.length < before) {
                pluginHandledDrop = true;
            }
        }
        // Asked after the item hooks: one can make an item tradeable (an emptied Webweaver bow, an unimbued ring), so it
        // reaches here past the hooks' own eligibility check.
        const owner = PlayerDeathTask.lootOwner(player, killer);
        const botsOnly = PlayerDeathTask.staysWithBot(player, killer);
        const floor = droppedItems.length > 0 ? PlayerDeathTask.floorSpot(player, killer, position, dropArea) : null;
        for (const item of droppedItems) {
            // A mode may give its death drops a different lifetime (Ultimate Ironman's one-hour
            // deathpile); the options are generic so the mode plugin owns the policy.
            const options = PlayerDeathTask.dropOptions(player, killer, item);
            // In the area the player died in, not in an instance the killer has gone into since.
            const area = PlayerDeathTask.dropArea({ player, area: floor.area });
            // What a bot's kill of a bot leaves stays the killer's alone, unless its plan says otherwise.
            const groundItem = ItemOnGroundManager.registerLocation(owner, item, floor.position, area, {
                despawnDelay: options.despawnDelay,
                ...(botsOnly ? { goesGlobal: false } : {}),
            });
            ItemOnGroundManager.cameFrom(player, groundItem);
            PluginManager.emitCustomEvent("player-death:dropped", { player, item, groundItem });
            dropped = true;
        }
        itemsToKeep.push(...lostUntradeables);

        // Handle defeat..
        if (killer && !dropped && !pluginHandledDrop) {
            killer.sendMessage(`${player.getDisplayName()} had no valuable items to be dropped.`);
        }

        // Reset items
        player.getInventory().resetItems().refreshItems();
        if (beside.length > 0) player.setAttribute(Player.WINDOW_ITEMS_ATTRIBUTE, null);
        const staying = PlayerDeathTask.keepsEverything(player)
            ? itemsToKeep
            : itemsToKeep.filter((item) => PlayerDeathTask.staysWorn(player, keepKiller, item));
        if (staying.length > 0) PlayerDeathTask.leaveWornOn(player, staying);
        else player.getEquipment().resetItems().refreshItems();
        return itemsToKeep;
    }

    /**
     * Whether a kept worn item is still worn after the death (`player-death:stays-worn` { player, killer, item, stays };
     * BrokenItems answers for a locked one in a death to no player), instead of coming back in the inventory.
     */
    private static staysWorn(player: Player, killer: Player | null, item: Item): boolean {
        const query = { player, killer, item, stays: false };
        PluginManager.emitCustomEvent("player-death:stays-worn", query);
        return query.stays === true;
    }

    /**
     * Empties the equipment but for the `kept` items: all a death that keeps everything kept (moved to the inventory
     * they don't all fit), else those that stay worn. Whatever a hook took, or a preset item, still goes.
     */
    private static leaveWornOn(player: Player, kept: Item[]): void {
        const equipment = player.getEquipment();
        equipment.getItems().forEach((item, slot) => {
            if (item.getId() > 0 && !kept.includes(item)) equipment.setItem(slot, new Item(-1, 0));
        });
        equipment.refreshItems();
    }

    /** Gives the killer an item of the kill: on the floor as theirs when it doesn't fit, or when they have left the world. */
    public static giveKiller(killer: Player, item: Item): void {
        if (killer.hasLeftWorld?.()) ItemOnGroundManager.registers(killer, item);
        else killer.getInventory().forceAdd(killer, item);
    }

    /** Ask before an item pays out separate loot, even when it bypasses the normal floor drops. */
    public static allowsLoot(player: Player, killer: Player | null | undefined, itemId: number): boolean {
        const query = { player, killer, itemId, allow: !PlayerDeathTask.costsNothing(player) };
        PluginManager.emitCustomEvent("player-death:allow-loot", query);
        return query.allow;
    }

    /**
     * Who a PvP death's loot is dropped for: the killer, unless content says otherwise
     * (`player-death:loot-owner` { player, killer, owner }; an Ironman killer takes no other player's loot). Plugins
     * that drop death loot of their own (repair coins, ether, fees) ask here too, so there is one answer.
     */
    public static lootOwner(player: Player, killer: Player | null | undefined): Player {
        if (!killer || killer === player) return player;
        const query = { player, killer, owner: killer as Player };
        PluginManager.emitCustomEvent("player-death:loot-owner", query);
        return query.owner ?? player;
    }

    /**
     * The area a death's drops lie in: the one the victim died in (null: the open world), never one the killer has gone
     * into since. `area` when the death says so itself: drops it moved lie in the open world. Ask before the respawn.
     */
    public static dropArea(death: { player: Player; area?: PrivateArea | null }): PrivateArea | null {
        return death.area !== undefined ? death.area : death.player.getPrivateArea?.() ?? null;
    }

    /**
     * Drops an item of a player's death where they died, for whoever its loot goes to (`lootOwner`). `death` is a death
     * hook's event, or just { player, killer }: a plugin with death loot of its own (repair coins, ether, fees) drops it here.
     */
    public static dropLoot(death: { player: Player; killer?: Player | null; location?: Location; area?: PrivateArea | null },
        item: Item, options: { goesGlobal?: boolean; despawnDelay?: number } = {}): void {
        // With no player to take it, it lies with the rest of what the death drops, for as long.
        if (!PlayerDeathTask.hasPlayerKiller(death.player, death.killer) && PlayerDeathTask.costsAsPvp(death.player, death.killer)) {
            options = { ...PlayerDeathTask.dropOptions(death.player, death.killer, item), ...options };
        }
        const at = death.location ?? death.player.getLocation();
        // What a bot leaves after killing a bot stays the killer's alone, whichever plugin drops it, unless the caller or its plan says otherwise.
        const settled = options.goesGlobal === undefined && PlayerDeathTask.staysWithBot(death.player, death.killer) ? { ...options, goesGlobal: false } : options;
        ItemOnGroundManager.cameFrom(death.player, ItemOnGroundManager.registerLocation(
            PlayerDeathTask.lootOwner(death.player, death.killer), item, at.clone?.() ?? at, PlayerDeathTask.dropArea(death), settled));
    }

    /**
     * Where a death at `position` leaves what it drops on the floor. `player-death:floor-location`
     * { player, location, tile }: a plugin may put a PvM death's on another tile of the open world (outside an
     * instance that goes with the player). Drops already moved (`area` given) stay put.
     */
    private static floorSpot(player: Player, killer: Player | null | undefined, position: Location,
        area?: PrivateArea | null): { position: Location; area?: PrivateArea | null } {
        if (area !== undefined || (killer && killer !== player)) return { position, area };
        const floor: { player: Player; location: Location; tile: { x: number; y: number; z: number } | null } =
            { player, location: position, tile: null };
        PluginManager.emitCustomEvent("player-death:floor-location", floor);
        if (!floor.tile) return { position, area };
        return { position: new Location(floor.tile.x, floor.tile.y, floor.tile.z), area: null };
    }

    /**
     * The items a death let the player keep, back in the inventory; what has no room is dropped, never lost: at
     * `spot` (a death's own, `floorSpot`), else where the player stands.
     */
    public static returnKeptItems(player: Player, items: Item[],
        spot: () => { position: Location; area?: PrivateArea | null } = () => ({ position: player.getLocation() })): void {
        let floor: { position: Location; area?: PrivateArea | null } | null = null;
        const worn = player.getEquipment?.().getItems() ?? [];
        for (const it of items) {
            if (worn.includes(it)) continue;
            const item = it.clone();
            if (player.getInventory().canTake(item)) {
                player.getInventory().addItem(item);
            } else {
                floor ??= spot();
                ItemOnGroundManager.registerLocation(player, item, floor.position, floor.area);
            }
        }
    }

    /**
     * Loses items as a death at `position` would, without the death itself: a raid that holds
     * its dead until the whole party falls takes their items then (The Fractured Archive).
     */
    public static loseItemsAsDeath(player: Player, position: Location): void {
        PluginManager.emitCustomEvent("window-items:hold", { player });
        PlayerDeathTask.returnKeptItems(player, PlayerDeathTask.dropItems(player, null, position));
        // A death's resetAttributes does this for the others.
        WeaponInterfaceManager.assign(player);
        BonusManager.update(player);
        player.getUpdateFlag().flag(Flag.APPEARANCE);
        GameConstants.PLAYER_PERSISTENCE.requestSave(player, "death");
    }

    /**
     * `player-death:pvp-ground` { player, location, level }: ground outside the Wilderness where a player kill costs
     * the victim's items what it does in the Wilderness (Bounty Hunter's arena). The content that owns the ground
     * answers the Wilderness level its deaths count as; `level` stays null everywhere else.
     */
    private static claimedPvpLevel(player: Player, location: Location | null | undefined): number | null {
        const query: { player: Player; location: Location | null | undefined; level: number | null } =
            { player, location, level: null };
        PluginManager.emitCustomEvent("player-death:pvp-ground", query);
        return query.level;
    }

    /**
     * `player-death:treat-as-pvm` { player, killer, preview, pvm }: a world mode may have a player's kill count as a PvM
     * death (a league's Wilderness), and so may the time since the last fight. `preview`: nobody has died.
     */
    private static treatedAsPvm(player: Player, killer: Player | null | undefined, preview: boolean): boolean {
        if (!killer || killer === player) return false;
        const query = { player, killer, preview, pvm: false };
        PluginManager.emitCustomEvent("player-death:treat-as-pvm", query);
        return query.pvm;
    }

    /**
     * Whether a death where `player` stands now would go to another player as a dangerous PvP one, whatever dealt it: the
     * Items Kept on Death screen opens on it. A rule that settles something as a death begins (`player:death-began`) and
     * answers from it does the same at `player-death:preview-began` { player, killer } and drops it at
     * `player-death:preview-over` { player }; neither may change anything else.
     */
    public static wouldBePvpKill(player: Player): boolean {
        // A death under way has settled those rules already, and its answers must stand.
        const killer = player.isDyingReturn?.() ? null : player.getCombat?.()?.getKiller(false);
        if (!PlayerDeathTask.hasPlayerKiller(player, killer)) return false;
        PluginManager.emitCustomEvent("player-death:preview-began", { player, killer });
        try {
            return !PlayerDeathTask.treatedAsPvm(player, killer, true) && PlayerDeathTask.isPvpDeath(player, killer);
        } finally {
            PluginManager.emitCustomEvent("player-death:preview-over", { player });
        }
    }

    private static hasPlayerKiller(player: Player, killer: Player | null | undefined): boolean {
        return !!killer && killer !== player && killer.isPlayer?.() !== false;
    }

    /** `player-death:drop-options` { player, killer, item, options }: how long what a death drops lies there (`despawnDelay`). */
    private static dropOptions(player: Player, killer: Player | null | undefined, item: Item): { despawnDelay?: number } {
        const options: { despawnDelay?: number } = {};
        PluginManager.emitCustomEvent("player-death:drop-options", { player, killer: killer ?? null, item, options });
        return options;
    }

    /**
     * Whether a death costs its items as a kill by another player does: such a kill, wherever it is, or a death to no
     * player that its content counts as one (`player-death:counts-as-pvp` { player, pvp }: the Revenant Caves). Nobody takes
     * the loot of the second kind: it is the victim's (`lootOwner`) until it shows to everyone.
     */
    public static costsAsPvp(player: Player, killer: Player | null | undefined): boolean {
        if (PlayerDeathTask.hasPlayerKiller(player, killer)) return true;
        const query = { player, pvp: false };
        PluginManager.emitCustomEvent("player-death:counts-as-pvp", query);
        return query.pvp;
    }

    /**
     * Whether a death is a dangerous PvP one, which the items that break, split or lose their ether to a player killer
     * ask (docs/items-kept-on-death.md, "Which deaths are PvP deaths"): killed by another player, on Wilderness or
     * PvP-world ground (`Wilderness.isIn`) or on ground its content claims (`player-death:pvp-ground`), or a death to no
     * player that counts as one (`costsAsPvp`). Only the victim's tile counts: a killer who leaves during the death
     * animation does not undo the loss.
     */
    public static isPvpDeath(player: Player, killer: Player | null | undefined,
        location: Location | null | undefined = player.getLocation()): boolean {
        if (!PlayerDeathTask.hasPlayerKiller(player, killer)) return PlayerDeathTask.costsAsPvp(player, killer);
        return Wilderness.isInLocation(location) || PlayerDeathTask.claimedPvpLevel(player, location) != null;
    }

    /**
     * The Wilderness level a death counts as, for the rules that change above level 20. On claimed ground a player
     * kill has the level its content answered, and any other death none, whatever the Wilderness strips say there. A
     * player kill on a PvP world's ground outside the Wilderness counts as one at level 1 (Wiki, Items Kept on Death:
     * it "has the same consequences as a PvP death", by the rules below level 20).
     */
    public static deathWildernessLevel(player: Player, byPlayer: boolean): number {
        const location = player.getLocation();
        const claimed = PlayerDeathTask.claimedPvpLevel(player, location);
        if (claimed != null) return byPlayer ? claimed : 0;
        const level = Number(Wilderness.levelAt(location.getX(), location.getY())) || 0;
        return level <= 0 && byPlayer && Wilderness.isInLocation(location) ? 1 : level;
    }

    /**
     * How many items a death keeps: the usual count (three, none skulled, one more with Protect Item), then
     * what a mode says (`player-death:kept-count` { player, killer, playerKill, skulled, count }: a mode plugin may
     * change `count`; nothing listens on an ordinary world). `killer` is the player who killed `player`, if any.
     */
    public static getAmountToKeep(player: Player, killer?: Player | null): number {
        const count = PlayerDeathTask.usualAmountToKeep(player);
        const rule = { player, killer: killer ?? null, playerKill: !!killer && killer !== player, skulled: player.getSkullTimer() > 0, count };
        PluginManager.emitCustomEvent("player-death:kept-count", rule);
        return Number.isInteger(rule.count) && rule.count >= 0 ? rule.count : count;
    }

    private static usualAmountToKeep(player: Player): number {
        if (
            player.getSkullTimer() > 0 &&
            player.getSkullType() == SkullType.RED_SKULL
        ) {
            return 0;
        }
        const protectItem = player.getSkillManager().getMaxLevel(Skill.PRAYER) >= PrayerData.PROTECT_ITEM.requirement &&
            player.getSkillManager().getCurrentLevel(Skill.PRAYER) > 0 &&
            (PrayerHandler.isActivated(player, PrayerHandler.PROTECT_ITEM)
                || (PrayerHandler.isActivated(player, PrayerHandler.RUINOUS_PROTECT_ITEM) // Wiki: Ruinous Powers' Protect Item
                    && player.getSkillManager().getMaxLevel(Skill.PRAYER) >= PrayerData.RUINOUS_PROTECT_ITEM.requirement));
        return (player.getSkullTimer() > 0 ? 0 : 3) + (protectItem ? 1 : 0);
    }

    /** The item id in each inventory and equipment slot, -1 where empty. */
    private static slotLayout(player: Player): { inventory: number[]; equipment: number[] } {
        const ids = (items: Item[]) => items.map((item) => (item && item.getId() > 0 && item.getAmount() > 0 ? item.getId() : -1));
        return {
            inventory: ids(player.getInventory().getItems()),
            equipment: ids(player.getEquipment().getItems()),
        };
    }

    /** Owners and developers keep everything, unless they made themselves mortal (::mortal). */
    private static keepsEverything(player: Player): boolean {
        const rights = player.getRights();
        return (rights === PlayerRights.OWNER || rights === PlayerRights.DEVELOPER)
            && player.getAttribute(MORTAL_DEVELOPER_ATTRIBUTE) !== true;
    }

    /**
     * On a PvP death (`isPvpDeath`), an unkept item that comes apart is gone and its parts are lost in its place, each
     * by its own rule: tradeable ones drop for the killer, untradeable ones take the path of any untradeable (Wiki).
     */
    private static splitIntoComponents(player: Player, killer: Player | null | undefined, kept: Item[], items: Item[]): Item[] {
        if (!PlayerDeathTask.isPvpDeath(player, killer)) return items;
        if (PlayerDeathTask.keepsEverything(player)) return items;
        return items.flatMap((item) => {
            if (kept.includes(item) || item.isLostOnDeath()) return [item];
            const components = PlayerDeathTask.deathComponents(player, killer, item);
            return components.length === 0 ? [item] : components;
        });
    }

    /**
     * What an item comes apart into on a PvP death, or nothing: its `deathComponents` in item-gameplay.json (an
     * upgraded Nightmare staff: the staff and its orb), or what a plugin answers to `player-death:components`
     * { player, killer, item, components } (an ornamented item: the plain item and its kit).
     */
    public static deathComponents(player: Player, killer: Player | null | undefined, item: Item): Item[] {
        const components = item.getDefinition().getDeathComponents().map((id) => new Item(id, item.getAmount()));
        const query = { player, killer: killer ?? null, item, components };
        PluginManager.emitCustomEvent("player-death:components", query);
        return query.components;
    }

    /**
     * What an item is worth when a death picks the kept ones: its Grand Exchange guide price
     * (item-guide-prices.json; the live quote only when it has none), or its high alchemy value when
     * it has neither (Wiki: Items Kept on Death; rsprox recording 430). Not the live quote first: a
     * thin quote (an iron longsword's 1,000,000 against a 122 guide price) would take a kept slot. Never
     * the store value as such: a 35m pair of ranger boots has a store value of 200. An item that
     * cannot be alchemised (a fire cape, a dragon defender) still ranks by the alchemy value its
     * store value gives (60%), as it did before item-alch.json cleared those: the Wiki names no
     * other value for it.
     */
    public static keepValue(item: Item): number {
        const definition = item.getDefinition();
        if (definition.hasGuidePrice()) return definition.getGuidePrice();
        const alch = definition.getHighAlchValue();
        return alch > 0 ? alch : Math.floor(Math.max(0, definition.getValue()) * 0.6);
    }

    /**
     * Whether a death keeps ornamented items beyond the kept count (Wiki: Ornament kit): not when
     * killed by another player or in the Wilderness, and not once the player turns "Death
     * protection from cosmetics" (All Settings row 386) off.
     */
    public static protectsCosmetics(player: Player, killer: Player | null | undefined): boolean {
        if (killer && killer !== player) return false;
        if (Wilderness.isIn(player)) return false;
        return PlayerDeathTask.cosmeticProtectionOn(player);
    }

    /** Row 386: varbit 10987 (death_waivecosmeticsprotection) is 1 when the player waived it. */
    public static cosmeticProtectionOn(player: Player): boolean {
        return (player.getPacketSender?.() as any)?.getVarbit?.(PlayerDeathTask.WAIVE_COSMETICS_PROTECTION_VARBIT) !== 1;
    }

    private static readonly WAIVE_COSMETICS_PROTECTION_VARBIT = 10987;

    /**
     * The items a death lets the player keep: the three most valuable (four with Protect Item, none
     * skulled). The Items Kept on Death interface passes the count its own toggles give. `killer` goes to the keep hooks:
     * null for a death to no player, undefined when the caller doesn't say.
     */
    public static getItemsToKeep(player: Player, amountToKeep = PlayerDeathTask.getAmountToKeep(player), cosmetics = false,
        beside: Item[] = PlayerDeathTask.besideInventory(player), killer?: Player | null): Item[] {
        const { ranked, always, cosmetic } = PlayerDeathTask.getKeptItems(player, amountToKeep, cosmetics, beside, killer);
        return [...ranked, ...always, ...cosmetic];
    }

    /**
     * The kept items by why they are kept: `ranked` the most valuable up to the count, `always`
     * those a plugin keeps beyond it, and `cosmetic` the ornamented items `cosmetics` protects that
     * were not valuable enough for a ranked slot. An ornamented item valuable enough takes its slot
     * as any other does (Wiki: Items Kept on Death). `beside`: more of the player's items than they carry and wear (what
     * was in an open window and has no room in the inventory), which count the same.
     */
    public static getKeptItems(player: Player, amountToKeep = PlayerDeathTask.getAmountToKeep(player), cosmetics = false,
        beside: Item[] = PlayerDeathTask.besideInventory(player), killer?: Player | null):
        { ranked: Item[]; always: Item[]; cosmetic: Item[] } {
        const items: Item[] = [];
        const alwaysKept: Item[] = [];
        for (const item of [...player.getInventory().getItems(), ...player.getEquipment().getItems(), ...beside]) {
            // Untradeable items compete for the kept slots too, by value (Wiki: Items Kept on
            // Death). Preset items are always lost, so they never take one.
            if (
                item == null ||
                item.getId() <= 0 ||
                item.getAmount() <= 0 ||
                item.isLostOnDeath()
            ) {
                continue;
            }
            const keep = PluginManager.emitShouldKeepItemOnDeath(player, item, killer);
            if (keep === false) {
                continue;
            }
            // A plugin's keep=true puts the item beyond the normal keep count.
            if (keep === true) {
                alwaysKept.push(item);
                continue;
            }
            items.push(item);
        }

        items.sort((a: Item, b: Item) => PlayerDeathTask.keepValue(b) - PlayerDeathTask.keepValue(a));
        const ranked = items.slice(0, amountToKeep);
        const cosmetic = cosmetics ? items.slice(amountToKeep).filter((item) => PlayerDeathTask.isCosmetic(player, item)) : [];
        return { ranked, always: alwaysKept, cosmetic };
    }

    /** An item a cosmetic upgrade protects (`player-death:cosmetic` { player, item, cosmetic }; OrnamentKits answers). */
    public static isCosmetic(player: Player, item: Item): boolean {
        const query = { player, item, cosmetic: false };
        PluginManager.emitCustomEvent("player-death:cosmetic", query);
        return query.cosmetic === true;
    }
}
