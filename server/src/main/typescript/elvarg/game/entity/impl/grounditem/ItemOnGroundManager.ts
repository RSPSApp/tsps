import { CacheDefinitions } from "../../../cache/CacheDefinitions";
import { MAX_STACK_AMOUNT } from "../../../model/container/StackType";
import { ItemDefinition } from "../../../definition/ItemDefinition";
import { Sounds } from "../../../Sounds";
import { Sound } from "../../../Sound";
import { PluginManager } from "../../../../plugins/PluginManager";
import { World } from "../../../World"
import { GameConstants } from "../../../GameConstants"
import { Location } from "../../../model/Location"
import { TaskManager } from "../../../task/TaskManager"
import { Player } from "../player/Player"
import { ItemOnGround } from "./ItemOnGround"
import { State } from "./ItemOnGround"
import { GroundItemRespawnTask } from '../../../task/impl/GroundItemRespawnTask'
import { Item } from "../../../model/Item"
import { PrivateArea } from "../../../model/areas/impl/PrivateArea"
import { Misc } from "../../../../util/Misc"
import { PathFinder } from "../../../model/movement/path/PathFinder";
import { CrossFloor } from "../../../CrossFloor";
import { Animation } from "../../../model/Animation";

export class ItemOnGroundManager {
    private static readonly transfers = new WeakSet<ItemOnGround>();
    private static readonly transferPlayers = new WeakSet<Player>();
    // OSRS/Lost City floor-item behavior is owner-only for 100 ticks, then public,
    // with a 300-tick total lifetime for revealable items.
    public static readonly PUBLIC_REVEAL_DELAY: number = 100
    public static readonly DESPAWN_DELAY: number = 300
    /** Fired ammunition and thrown weapons: rsprox_transcripts/243/920587.txt adds adamant arrows with reveal=100, despawn=200. */
    public static readonly FIRED_AMMO_DESPAWN_DELAY: number = 200
    /** What a monster's drop lasts in the open world (NpcDrops' MONSTER_DROP_DESPAWN_TICKS). */
    public static readonly MONSTER_DROP_DESPAWN_DELAY: number = 200
    /** The reach for an item taken from a neighbouring tile (see playReachAnimation). */
    private static readonly TABLE_TAKE_SEQUENCE = "human_pickuptable_walkmerge";
    // World cycle whose ground-item pass has finished. Until then, an item that has
    // not aged this cycle (e.g. an NPC drop made by a task) still ages once more.
    private static finishedCycle = -1;

    /** Whether this cycle's ground-item pass has run, so a stack added now is not aged again until the next. */
    public static hasAgedCycle(cycle: number): boolean {
        return this.finishedCycle === cycle;
    }

    public static onRegionChange(player: Player): void {
        player.getPacketSender().sendGroundItems(
            World.getItems().filter((item) => this.canSee(player, item))
        );
    }

    public static process(): void {
        // Iterate a copy: removing from the live list mid-loop skips the next item's tick.
        for (let item of [...World.getItems()]) {
            item.process();
            if (item.isPendingRemoval()) {
                if (item.respawns()) {
                    // "ground-item:respawn" { item, ticks }: content may change the wait (a league's faster respawns).
                    const respawn = { item, ticks: item.getRespawnTimer() };
                    PluginManager.emitCustomEvent("ground-item:respawn", respawn);
                    TaskManager.submit(new GroundItemRespawnTask(item, respawn.ticks));
                }
                const index = World.getItems().indexOf(item);
                World.getItems().splice(index, 1);
            }
        }
        this.finishedCycle = World.getProcessCycle();
    }
    

    /** World cycles (the client's tick numbers) at which this stack was created or last topped up,
     * goes public (0 if never) and despawns (0 if never), per {@link ItemOnGround.process}. */
    public static getTiming(item: ItemOnGround): { createdTick: number; privateUntilTick: number; expiresTick: number } {
        const cycle = World.getProcessCycle();
        const agesThisCycle = item.getAgedCycle() !== cycle && this.finishedCycle !== cycle;
        const createdTick = cycle - item.getTick() - (agesThisCycle ? 1 : 0);
        // The protocol carries int32s; 0 means unknown, so drop a tick past the wrap.
        const tick = (value: number) => value <= 0x7fffffff ? value : 0;
        return {
            createdTick,
            privateUntilTick: item.getState() === State.SEEN_BY_PLAYER && item.getgoesGlobal()
                ? tick(createdTick + item.getTick() - item.getPrivateTick() + this.PUBLIC_REVEAL_DELAY) : 0,
            expiresTick: item.respawns() || item.isStaticSpawn() ? 0 : tick(createdTick + item.getDespawnDelay()),
        };
    }

    public static perform(item: ItemOnGround, type: OperationType): void {
        switch (item.getState()) {
            case State.SEEN_BY_PLAYER:
                let owner = World.getPlayerByName(item.getOwner())
                if (owner != null) {
                    ItemOnGroundManager.performPlayer(owner, item, type)
                }
                break;
            case State.SEEN_BY_EVERYONE:
                World.forEachNetworkPlayer((player) => {
                    ItemOnGroundManager.performPlayer(player, item, type);
                });
                break;
            default:
                break;
        }
    }
    public static performPlayer(player: Player, item: ItemOnGround, type?: OperationType): void {
        if (item.isPendingRemoval()) {
            type = OperationType.DELETE;
        }
        // A bot an administrator drives sees ground items, as a player does; only one no client watches is skipped.
        if ((player?.isUnwatchedBot?.() ?? player?.isPlayerBot?.()) === true) {
            return;
        }
        // Skip stale/disconnected sessions to avoid write-time crashes while broadcasting ground-item updates.
        if (!World.isPlayerSessionConnected(player)) {
            return;
        }
        if (!this.canSee(player, item, type === OperationType.DELETE))
            return;
        switch (type) {
            case OperationType.ALTER:
                player.getPacketSender().alterGroundItem(item);
                break;
            case OperationType.DELETE:
                player.getPacketSender().deleteGroundItem(item);
                break;
            case OperationType.CREATE:
                player.getPacketSender().createGroundItem(item);
                break;
            default:
                // Never crash the game loop on a malformed ground-item operation.
                console.warn(
                    "[ItemOnGroundManager] Unsupported operation (" + String(type) + ") on: " + item.toString()
                );
                return;
        }
    }
    /**
     * `keepLifetime` leaves the stack's age as it is (a stack moved by {@link relocate}) instead of starting it now.
     * Returns the stack that now holds the item: a stackable merged into a stack already on the tile is that
     * stack, not `item`, which never reaches the floor (issue 6832: a laid bird snare's merged stack outlived it).
     */
    public static register(item: ItemOnGround, keepLifetime = false): ItemOnGround {
        const areaDelay = item.getPrivateArea()?.groundItemDespawnDelay?.(item.getItem().getId());
        if (item.despawnDelay == null && areaDelay != null) item.setDespawnDelay(areaDelay);
        // Check for merge with existing stackables.. A moved stack stays its own: a merge would restart the
        // other stack's timer.
        if (!keepLifetime && item.getItem().getDefinition().isStackable()) {
            const merged = this.merge(item);
            if (merged) {
                return merged;
            }
        }

        // We didn't need to modify a previous item.
        // Simply register the given item to the world..
        if (!keepLifetime) item.restartLifetime();
        World.getItems().push(item);
        ItemOnGroundManager.perform(item, OperationType.CREATE);
        return item;
    }

    /** The stack on `item`'s tile that took its amount, or null when none could. */
    public static merge(item: ItemOnGround): ItemOnGround | null {
        let iterator = World.getItems().values();
        for (let item_ of iterator) {
            if (item_ == null || item_.isPendingRemoval() || item_ === item) {
                continue;
            }
            if (!Location.isSameTile(item_.getPosition(), item.getPosition())) {
                continue;
            }
            if (item_.getPrivateArea() !== item.getPrivateArea()) {
                continue;
            }
            // A stack with its own lifetime keeps it rather than joining a shorter-lived one.
            if (item_.getDespawnDelay() !== item.getDespawnDelay()) {
                continue;
            }

            // Dropped arrows and fired ones never join: rsprox_transcripts/242/920096.txt adds a kill's 5 at tick 7620
            // beside the 2 fired since 7613, and 1 fired at tick 9352 beside a kill's 5 from 9295.
            if (item_.firedAmmo !== item.firedAmmo) continue;

            if (!item_.hasSameOperationPolicy(item)) continue;

            // Stacks from different owners never merge, private or public: ownership decides
            // who may take the item (an Ironman may only take its own), so one player's drop
            // must not join another player's stack.
            if (item_.getOwner() !== item.getOwner()) {
                continue;
            }

            // Nor does a fresh drop join its owner's pile that everyone can see already, or anyone could take it at
            // once: rsprox_transcripts/243/923975.txt adds 40 coins at tick 1125 beside 120 from tick 984, and the
            // two go apart, at 1324 and 1183. A pile this cycle's pass has just turned public still takes one: players act
            // on the last owner-only tick before live's reveal. rsprox 243/920587's arrow of tick 20404 joins the pile
            // from 20305, 99 ticks earlier; at 100 it is a new pile (rsprox 242/911987 ticks 6652, 6752).
            const lastPrivateTick = item_.revealedCycle === World.getProcessCycle()
                && item.getState() === State.SEEN_BY_PLAYER && item.getgoesGlobal();
            if (item_.getState() !== item.getState() && !lastPrivateTick) {
                continue;
            }

            // An owner-only stack that never turns public must not join one that will, or it would be shown with it.
            if (item_.getState() === State.SEEN_BY_PLAYER && item_.getgoesGlobal() !== item.getgoesGlobal()) {
                continue;
            }

            // Modify the existing item.
            if (item_.getItem().getId() === item.getItem().getId()) {
                if (JSON.stringify(item_.getItem().getMeta() ?? null) !== JSON.stringify(item.getItem().getMeta() ?? null)) {
                    continue;
                }
                // Recurring static supply must not absorb drops or a different respawn lifecycle.
                const recurring = item_.isStaticSpawn() && item_.respawns();
                const incomingRecurring = item.isStaticSpawn() && item.respawns();
                if (recurring || incomingRecurring) {
                    if (!recurring || !incomingRecurring
                        || item_.getRespawnTimer() !== item.getRespawnTimer()
                        || item_.getgoesGlobal() !== item.getgoesGlobal()
                        || item_.isAgingPaused() !== item.isAgingPaused()
                        || item_.getRespawnAmount() + item.getRespawnAmount() > MAX_STACK_AMOUNT) continue;
                }
                let oldAmount = item_.getItem().getAmount();
                if (oldAmount + item.getItem().getAmount() > MAX_STACK_AMOUNT) {
                    continue;
                }
                item_.getItem().incrementAmountBy(item.getItem().getAmount());
                if (recurring) item_.mergeRespawnAmount(item);
                item_.setOldAmount(oldAmount);
                if (item.givers) item_.givers = GameConstants.PLAYER_PERSISTENCE.joinGivers(item_.givers, item.givers);
                item_.topUpLifetime();
                ItemOnGroundManager.perform(item_, OperationType.ALTER);
                return item_;
            }
        }
        return null;
    }
    public static deregister(item: ItemOnGround) {
        item.setPendingRemoval(true);
        ItemOnGroundManager.perform(item, OperationType.DELETE);
    }

    /** Resolve Take from cache slots; giant bones use op4 instead of op3. */
    public static takeOperation(itemId: number): number {
        const actions = CacheDefinitions.getItem(itemId)?.groundActions ?? [];
        const index = actions.findIndex(action => action?.toLowerCase() === "take");
        return index >= 0 ? index + 1 : !actions[2] ? 3 : 0;
    }

    /** Browser clicks name the exact stack. Native clicks cannot distinguish same-id piles. */
    public static getOperableGroundItem(player: Player, itemId: number, position: Location, operation: number, stackId?: number): ItemOnGround | null {
        const matches = (item: ItemOnGround) => item.getItem().getId() === itemId
            && Location.isSameTile(item.getPosition(), position) && this.canOperate(player, item, operation);
        if (stackId != null) {
            const item = this.getGroundItemById(stackId, player);
            return item && matches(item) ? item : null;
        }
        return this.ownFirst(player, World.getItems().filter(matches));
    }

    /**
     * Different owners' stacks of one item stay apart: prefer the clicker's own, then an unowned one (a
     * static spawn), so an Ironman's Take picks up what it may take before a main's public pile.
     */
    public static ownFirst(player: Player, stacks: ItemOnGround[]): ItemOnGround | null {
        return stacks.find((item) => this.isOwner(player.getUsername(), item))
            ?? stacks.find((item) => !item.getOwner()) ?? stacks[0] ?? null;
    }

    public static canOperate(player: Player, groundItem: ItemOnGround, operation: number): boolean {
        return World.getItems().includes(groundItem) && groundItem.getPosition().getZ() === player.getLocation().getZ() && this.canSee(player, groundItem)
            && groundItem.isOperationEnabled(player, operation);
    }

    /** The stack an inventory item is used on: any the player sees, whatever options it has. */
    public static getVisibleGroundItem(player: Player, itemId: number, position: Location): ItemOnGround | null {
        return this.ownFirst(player, World.getItems().filter((item) => item.getItem().getId() === itemId
            && Location.isSameTile(item.getPosition(), position) && this.canSee(player, item)));
    }

    public static pickup(player: Player, groundItem: ItemOnGround): void {
        if (!World.getItems().includes(groundItem) || groundItem.isPendingRemoval() || groundItem.getPrivateArea() !== player.getPrivateArea()) {
            return;
        }
        const itemId = groundItem.getItem().getId();
        const position = groundItem.getPosition();

        if (player.getLocation().getZ() !== position.getZ() || !PathFinder.reachedObj(player, position)) {
            player.getMovementQueue().reset();
            return;
        }

        if (!this.canOperate(player, groundItem, this.takeOperation(itemId))) return;
        if (this.pickupHandled(player, groundItem)) return;

        if (this.transferToInventory(player, groundItem) <= 0) return;
        Sounds.sendSound(player, Sound.PICK_UP_ITEM);
        this.playReachAnimation(player, position);
        player.getLastItemPickup().reset();
    }

    /**
     * Asks content about a pickup, by hand or by Telekinetic Grab: true when it refused the item or gave it out itself.
     * `casting` asks only what refuses the spell as it is cast.
     */
    public static pickupHandled(player: Player, groundItem: ItemOnGround, source: "pickup" | "telegrab" = "pickup", casting = false): boolean {
        const position = groundItem.getPosition();
        return PluginManager.emitGroundItemPickup({
            player,
            groundItem,
            groundItemId: groundItem.getItem().getId(),
            clickType: 1,
            location: { x: position.getX(), y: position.getY(), z: position.getZ() },
            handled: false,
            source,
            casting,
        });
    }

    /**
     * An item taken from a neighbouring tile (one on a table, crate or counter the player stops
     * beside) plays the table reach on the removal tick; one taken from the player's own tile plays
     * nothing. Live captures: 202 adjacent takes animate (832 up to rev 238, 9401 from rev 239 on,
     * e.g. the Witch's diary in capture 20261108T030409 tick 354) and 6,859 of 6,860 own-tile takes
     * don't. The loc on the tile is not the test. The player turns to face the item first.
     */
    private static playReachAnimation(player: Player, position: Location): void {
        if (player.getLocation().getX() === position.getX() && player.getLocation().getY() === position.getY()) return;
        // Live turns to the item's tile before reaching (ticks 353 and 890 face the diary and ball).
        player.setPositionToFace(position);
        const sequence = CacheDefinitions.getSeqId(ItemOnGroundManager.TABLE_TAKE_SEQUENCE);
        if (sequence != null && sequence >= 0) player.performAnimation(new Animation(sequence));
    }


    /** Quantity this inventory can accept, using the same stack identity as addItem. */
    public static inventoryCapacity(player: Player, item: Item): number {
        const inventory = player.getInventory();
        const definition = ItemDefinition.forId(item.getId());
        if (item.getId() < 0 || definition === ItemDefinition.DEFAULT || definition.getId() !== item.getId()) return 0;
        const stackable = definition.isStackable();
        const metadata = JSON.stringify(item.getMeta() ?? null);
        const matchingStack = stackable ? inventory.getItems().find(item =>
            item.getId() === definition.getId() && JSON.stringify(item.getMeta() ?? null) === metadata
        ) : undefined;
        // Use the same stack identity and limit as inventory addition. Stacks
        // with different metadata need a separate slot, even for the same id.
        return stackable
            ? matchingStack ? MAX_STACK_AMOUNT - matchingStack.getAmount()
                : inventory.getFreeSlots() > 0 ? MAX_STACK_AMOUNT : 0
            : inventory.getFreeSlots();
    }

    /**
     * The item a take credits: the spawn's pickup item, or its note when a "ground-items:reward"
     * handler sets `noted` (a diary reward that notes a spawn, say). Items with no note stay as they are.
     */
    public static rewardItem(player: Player, groundItem: ItemOnGround, source: "pickup" | "telegrab" = "pickup"): Item {
        const item = groundItem.getPickupItem();
        const request = { player, groundItem, source, itemId: item.getId(), noted: false };
        PluginManager.emitCustomEvent("ground-items:reward", request);
        if (request.noted !== true) return item;
        const definition = ItemDefinition.forId(item.getId());
        const noteId = definition.isNoted() ? -1 : definition.getNoteId();
        return noteId >= 0 && ItemDefinition.forId(noteId).isNoted()
            ? new Item(noteId, item.getAmount(), item.getMeta()) : item;
    }

    /** Generic credit/removal bookkeeping; callers retain their own reach and timing rules. */
    public static transferToInventory(player: Player, groundItem: ItemOnGround, source: "pickup" | "telegrab" = "pickup"): number {
        if (this.transfers.has(groundItem) || this.transferPlayers.has(player)
            || !World.getItems().includes(groundItem) || !this.canInteract(player, groundItem, source)) return 0;
        this.transfers.add(groundItem);
        this.transferPlayers.add(player);
        try {
            return this.transferPrepared(player, groundItem, source);
        } finally {
            this.transfers.delete(groundItem);
            this.transferPlayers.delete(player);
        }
    }

    private static transferPrepared(player: Player, groundItem: ItemOnGround, source: "pickup" | "telegrab"): number {
        const inventory = player.getInventory(), item = groundItem.getItem();
        const groundAmount = item.getAmount();
        if (!Number.isSafeInteger(groundAmount) || groundAmount <= 0) return 0;
        const reward = this.rewardItem(player, groundItem, source);
        const pickedUpAmount = Math.min(groundAmount, this.inventoryCapacity(player, reward));
        if (pickedUpAmount <= 0) {
            inventory.full();
            return 0;
        }
        const itemId = item.getId(), metadata = JSON.stringify(item.getMeta() ?? null);
        const position = groundItem.getPosition().clone(), owner = groundItem.getOwner();
        const privateArea = groundItem.getPrivateArea(), state = groundItem.getState();
        const request = {player, groundItem, source, itemId, amount: pickedUpAmount, discard: 0, allow: true, error: null};
        PluginManager.emitCustomEvent("ground-items:take", request);
        // Policies may reduce credit or explicitly discard a bounded remainder.
        // Never apply a decision to a source changed by a callback.
        if (request.allow !== true || request.error != null || !Number.isSafeInteger(request.amount)
            || request.amount <= 0 || request.amount > pickedUpAmount || !Number.isSafeInteger(request.discard)
            || request.discard < 0 || request.amount + request.discard > groundAmount) return 0;
        if (!World.getItems().includes(groundItem) || !this.canInteract(player, groundItem, source)
            || groundItem.getItem() !== item || item.getId() !== itemId || item.getAmount() !== groundAmount
            || JSON.stringify(item.getMeta() ?? null) !== metadata || !groundItem.getPosition().equals(position)
            || groundItem.getPrivateArea() !== privateArea || groundItem.getOwner() !== owner || groundItem.getState() !== state) return 0;
        const amount = Math.min(request.amount, this.inventoryCapacity(player, reward));
        if (amount <= 0) {
            inventory.full();
            return 0;
        }
        const matchingAmount = () => inventory.getItems().reduce((total, entry) => total +
            (entry.getId() === reward.getId() && JSON.stringify(entry.getMeta() ?? null) === metadata ? entry.getAmount() : 0), 0);
        const before = matchingAmount();
        const pickedUpItem = reward.clone().setAmount(amount);
        inventory.addItem(pickedUpItem);
        const credited = Math.min(amount, Math.max(0, matchingAmount() - before));
        if (credited <= 0) return 0;
        const removed = credited + request.discard;
        if (removed === groundAmount) {
            ItemOnGroundManager.deregister(groundItem);
        } else {
            groundItem.setOldAmount(groundAmount);
            item.decrementAmountBy(removed);
            ItemOnGroundManager.perform(groundItem, OperationType.ALTER);
        }
        PluginManager.emitCustomEvent("ground-items:taken", {player, groundItem, source, itemId: reward.getId(), amount: credited, discarded: request.discard});
        return credited;
    }

    /**
     * Notes that this stack came from `player`, so whoever takes it is saved together with them. Every stack registered for a
     * player notes them already: this is for one that is registered for somebody else (what a killer gets of the victim's).
     */
    public static cameFrom(player: Player, stack: ItemOnGround): ItemOnGround {
        if (stack instanceof ItemOnGround) stack.givers = GameConstants.PLAYER_PERSISTENCE?.withGiver?.(stack.givers, player) ?? null;
        return stack;
    }

    public static registers(player: Player, item: Item): ItemOnGround {
        return this.registerLocation(player, item, player.getLocation().clone());
    }

    /** `goesGlobal: false` keeps the stack owner-only; `despawnDelay` replaces {@link DESPAWN_DELAY}; `public` shows it to everyone at once;
     * `loot` marks a kill's loot, which its owner keeps on leaving the world soon after (NpcDrops). */
    public static registerLocation(player: Player, item: Item, position: Location, privateArea = player.getPrivateArea(),
        options: { goesGlobal?: boolean; despawnDelay?: number; public?: boolean; enabledOps?: number; loot?: boolean; firedAmmo?: boolean } = {}): ItemOnGround {
        let i = new ItemOnGround(options.public ? State.SEEN_BY_EVERYONE : State.SEEN_BY_PLAYER, player.getUsername(), position, item, options.goesGlobal ?? true,
            -1, privateArea);
        if (options.enabledOps != null) i.setEnabledOps(options.enabledOps);
        if (options.despawnDelay != null) i.setDespawnDelay(options.despawnDelay);
        i.firedAmmo = options.firedAmmo === true;
        const pile = this.register(this.cameFrom(player, i));
        if (options.loot && pile) pile.loot = { cycle: World.getProcessCycle(), exit: pile.loot?.exit ?? null };
        return pile;
    }

    /** Fired ammunition that lands on the floor; an instance with its own floor lifetime keeps that. */
    public static registerFiredAmmo(player: Player, item: Item, position: Location, privateArea: PrivateArea | null): ItemOnGround {
        const despawnDelay = privateArea?.groundItemDespawnDelay?.() ?? this.FIRED_AMMO_DESPAWN_DELAY;
        return this.registerLocation(player, item, position, privateArea, { despawnDelay, firedAmmo: true });
    }

    /**
     * Moves a floor stack to `position` (out of an instance that is closing) as the same stack: its owner,
     * visibility, lifetime and the ticks it has already lain there carry over, so the move neither restarts
     * its despawn nor its owner-only time (Wiki: Drops). It arrives as an ordinary stack in `privateArea`.
     * A room's own time applies in the room: a stack that has it and moves where the room does not give it
     * takes the ordinary time there (200 for a monster's drop or fired ammunition, 300 otherwise) and its age starts again.
     */
    public static relocate(item: ItemOnGround, position: Location, privateArea: PrivateArea | null = null): ItemOnGround {
        this.deregister(item);
        const moved = new ItemOnGround(item.getState(), item.getOwner(), position, item.getItem(), item.getgoesGlobal(),
            -1, privateArea, false, item.pickupReplacement);
        const itemId = item.getItem().getId();
        const roomDelay = item.getPrivateArea()?.groundItemDespawnDelay?.(itemId) ?? null;
        const roomsTime = roomDelay != null && item.getDespawnDelay() === roomDelay
            && (privateArea?.groundItemDespawnDelay?.(itemId) ?? null) !== roomDelay;
        moved.setDespawnDelay(!roomsTime ? item.getDespawnDelay()
            : item.loot || item.firedAmmo ? this.MONSTER_DROP_DESPAWN_DELAY : this.DESPAWN_DELAY);
        moved.setEnabledOps(item.getEnabledOps());
        if (roomsTime) moved.restartLifetime();
        else moved.copyAge(item);
        moved.givers = item.givers;
        moved.firedAmmo = item.firedAmmo;
        this.register(moved, true);
        return moved;
    }

    public static registerNonGlobal(player: Player, item: Item) {
        this.registerNonGlobals(player, item, player.getLocation().clone());
    }

    public static registerNonGlobals(player: Player, item: Item, position: Location) {
        this.register(this.cameFrom(player, new ItemOnGround(State.SEEN_BY_PLAYER, player.getUsername(), position, item, false, -1, player.getPrivateArea())));
    }

    public static registerGlobal(player: Player, item: Item) {
        this.register(this.cameFrom(player, new ItemOnGround(State.SEEN_BY_EVERYONE, player.getUsername(), player.getLocation().clone(), item, false, -1, player.getPrivateArea())));
    }

    /**
     * The stack of `id` on this tile that `owner` can count as theirs: their own, or one nobody owns. Another player's
     * is never returned, public or not: an untradeable one stays hidden from `owner` (Wiki: Drops) and an Ironman can't
     * take any (Wiki: Ironman Mode), so a quest would leave them with nothing. Without an `owner`: any public stack.
     */
    public static getGroundItem(owner: string | null, id: number, position: Location, privateArea: PrivateArea | null): ItemOnGround | null {
        let iterator = World.getItems().values();
        for (let item of iterator) {
            if (item == null || item.isPendingRemoval()) {
                continue;
            }
            if (id !== item.getItem().getId()) {
                continue;
            }
            if (!Location.isSameTile(item.getPosition(), position)) {
                continue;
            }
            if (item.getPrivateArea() !== privateArea) {
                continue;
            }
            if (owner ? item.getOwner() && !this.isOwner(owner, item) : item.getState() === State.SEEN_BY_PLAYER) {
                continue;
            }
            return item;
        }
        return null;
    }

    public static exists(item: ItemOnGround): boolean {
        return this.getGroundItem(item.getOwner(), item.getItem().getId(), item.getPosition(), item.getPrivateArea()) !== null;
    }

    public static getGroundItemById(id: number, player: Player): ItemOnGround | null {
        const item = World.getItems().find((candidate) => candidate.getId() === id && !candidate.isPendingRemoval());
        if (!item || item.getPrivateArea() !== player.getPrivateArea()) return null;
        if (item.getState() === State.SEEN_BY_PLAYER && !this.isOwner(player.getUsername(), item)) return null;
        return item;
    }

    public static getPrivateAreaGroundItem(id: number, position: Location, privateArea: PrivateArea): ItemOnGround | null {
        return World.getItems().find((item) =>
            !item.isPendingRemoval() &&
            item.getItem().getId() === id &&
            Location.isSameTile(item.getPosition(), position) &&
            item.getPrivateArea() === privateArea,
        ) ?? null;
    }

    /** The stacks on the floor that belong to `username`, private or not. */
    public static ownedBy(username: string): ItemOnGround[] {
        return World.getItems().filter((item) => item != null && !item.isPendingRemoval() && this.isOwner(username, item));
    }

    private static isOwner(username: string, item: ItemOnGround): boolean {
        const owner = item.getOwner();
        return !!owner && Misc.formatNameForProtocol(owner) === Misc.formatNameForProtocol(username);
    }

    public static canSee(player: Player, item: ItemOnGround, includePendingRemoval = false): boolean {
        if (!item || (!includePendingRemoval && item.isPendingRemoval())) return false;
        const itemLocation = item.getPosition();
        const playerLocation = player.getLocation();
        if (item.getPrivateArea() !== player.getPrivateArea()
            || !CrossFloor.visible(playerLocation, itemLocation, 64)) return false;
        if (item.getState() === State.SEEN_BY_PLAYER) return this.isOwner(player.getUsername(), item);
        return this.isOwner(player.getUsername(), item)
            || item.isStaticSpawn()
            || item.getOwner() == null
            // Wiki (Drops): once revealed, "anyone will be able to see (and take) the item if it is tradeable":
            // between players, so a ring of dueling(3) or burnt meat too, not only Grand Exchange items.
            || (item.getItem().isPlayerTradeable() && item.getItem().isDropable());
    }

    /** Picking up stays same-floor; telegrab may reach visible lower floors within its 10-tile range. */
    public static canInteract(player: Player, item: ItemOnGround, source: "pickup" | "telegrab" = "pickup"): boolean {
        if (!item || (source === "telegrab" && item.pickupReplacement?.telegrabDenial)) return false;
        if (source === "pickup" && (item.getPosition().getZ() !== player.getLocation().getZ()
            || !item.isOperationEnabled(player, this.takeOperation(item.getItem().getId())))) return false;
        const reach = source === "telegrab" && item.getPosition().getZ() !== player.getLocation().getZ() ? 10 : 64;
        return CrossFloor.visible(player.getLocation(), item.getPosition(), reach) &&
            this.canSee(player, item);
    }


}

export class OperationType {
    public static readonly CREATE = new OperationType();
    public static readonly DELETE = new OperationType();
    public static readonly ALTER = new OperationType();
}
