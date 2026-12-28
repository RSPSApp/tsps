import { World } from "../../../World";
import { ItemOnGroundManager, OperationType } from "../grounditem/ItemOnGroundManager"
import { Player } from "../player/Player"
import { Item } from "../../../model/Item"
import { Location } from "../../../model/Location"
import { PrivateArea } from "../../../model/areas/impl/PrivateArea";
import type { UnsavedState } from "../player/persistence/SaveLinks";

export type GroundPickupReplacement = Readonly<{ id: number; telegrabDenial?: string }>;

export class ItemOnGround {
    private static nextId = 1;
    private readonly id = ItemOnGround.nextId++;
    /** Native ground-action bits 0..4; Examine, item-use and spells are separate. */
    private enabledOps = 0x1f;
    private viewerEnabledOps = new WeakMap<Player, number>();
    private viewerOverrideCount = 0;
    position: Location;
    state: State = State.SEEN_BY_PLAYER;
    owner: string | null;
    item: Item;
    tick: number;
    /** Ticks this stack had lain there before its last top-up started {@link tick} again: it still turns public by its first drop. */
    private ticksBeforeTopUp = 0;
    goesGlobal: boolean;
    pendingRemoval: boolean;
    respawnTimer: number = -1;
    /** Original recurring-static supply, independent of partial pickups. */
    private respawnAmount: number;
    /** World cycle in which this item last aged in {@link process}. */
    agedCycle: number = -1;
    /** World cycle whose ground-item pass turned this stack public; -1 while private or public from the start. */
    revealedCycle: number = -1;
    oldAmount: number;
    privateArea: PrivateArea;
    /** A static world spawn: never despawns on its own and is visible to everyone.
     * Respawning after a pickup still comes from the respawn timer. */
    staticSpawn: boolean;
    /** Ticks this stack lasts on the floor; null keeps {@link ItemOnGroundManager.DESPAWN_DELAY}. */
    despawnDelay: number | null = null;
    /** Ammunition the owner fired: it joins only other fired ammunition (ItemOnGroundManager.merge). */
    firedAmmo: boolean = false;
    /** While set, the stack neither ages nor goes public (a mark of grace while its owner is logged out). */
    agingPaused: boolean = false;
    /** The players something in this stack came from who aren't stored since (SaveLinks); null for a spawn. */
    givers: UnsavedState[] | null = null;
    /**
     * Set on a kill's loot (`loot` in ItemOnGroundManager.registerLocation): the cycle it fell, or last grew, and where it
     * goes when its instance closes, if the room has such a place (NpcDrops).
     */
    loot: { cycle: number; exit: Location | null } | null = null;

    constructor(state: State, owner: string | undefined, position: Location, item: Item, goesGlobal: boolean, respawnTimer: number, privateArea: PrivateArea, staticSpawn: boolean = false,
        public readonly pickupReplacement?: GroundPickupReplacement) {
        this.state = state;
        this.owner = owner;
        this.position = position;
        this.item = item;
        this.goesGlobal = goesGlobal;
        this.tick = 0;
        this.pendingRemoval = false;
        this.respawnTimer = respawnTimer;
        this.respawnAmount = item?.getAmount?.() ?? 0;
        this.oldAmount = item?.getAmount?.() ?? 0;
        this.privateArea = privateArea;
        this.staticSpawn = staticSpawn;
    }

    process() {
        this.agedCycle = World.getProcessCycle();
        if (this.agingPaused) {
            return;
        }
        this.incrementTick();
        switch (this.state) {
            case State.SEEN_BY_EVERYONE:
            case State.SEEN_BY_PLAYER:
                // Owner-only items reveal after 100 ticks, but all floor items should
                // persist for a full 300 ticks before removal.
                if (this.state == State.SEEN_BY_PLAYER
                    && this.getgoesGlobal()
                    && this.getPrivateTick() >= ItemOnGroundManager.PUBLIC_REVEAL_DELAY) {

                    // We make the item despawn for the owner before re-sending it as public.
                    if (this.getOwner() != null) {
                        let o = World.getPlayerByName(this.getOwner());
                        if (o) {
                            ItemOnGroundManager.performPlayer(o.getAsPlayer(), this, OperationType.DELETE);
                        }
                    }

                    // Spawn the item globally. It stays a pile of its own beside an older public one: each goes at its
                    // own time (see ItemOnGroundManager.merge), and joining would start the older one's timer again.
                    this.setState(State.SEEN_BY_EVERYONE);
                    this.revealedCycle = World.getProcessCycle();
                    ItemOnGroundManager.perform(this, OperationType.CREATE);
                    return;
                }

                // Item needs to be deleted after its full lifetime expires.
                // However, there's no point in deleting items that will just respawn,
                // nor static world spawns that persist until picked up.
                if (this.getTick() >= this.getDespawnDelay() && !this.respawns() && !this.staticSpawn) {
                    ItemOnGroundManager.deregister(this);
                }
                break;
            default:
                break;
        }
    }

    /**
     * Starts the stack's lifetime with the current cycle as its first tick,
     * as live counts it: rsprox_transcripts/232/03202.txt deletes a despawn=75 bowl 74 ticks after its add.
     * A stack the ground-item pass still ages this cycle gets that tick from {@link process}; one added or
     * topped up after its pass (a player's drop) counts it here.
     */
    public restartLifetime(): void {
        const cycle = World.getProcessCycle();
        if (this.agedCycle === cycle || ItemOnGroundManager.hasAgedCycle(cycle)) {
            this.tick = 1;
            this.agedCycle = cycle;
        } else {
            this.tick = 0;
        }
    }

    /**
     * Starts the stack's lifetime again for a top-up, but not its owner-only time, which counts from the first drop:
     * rsprox_transcripts/243/920587.txt drops arrows on 1556,3888 at tick 20425 and tops them up until 20449; the
     * arrow of 20536 starts a new pile, and the first one goes at 20648, 199 ticks after its last top-up.
     */
    public topUpLifetime(): void {
        const age = this.getPrivateTick();
        this.restartLifetime();
        this.ticksBeforeTopUp = age - this.tick;
    }

    /** Ticks since the stack's first drop, which its owner-only time counts; {@link getTick} counts from the last top-up. */
    public getPrivateTick(): number {
        return this.ticksBeforeTopUp + this.tick;
    }

    /** Takes over the age of `other`, the same stack before a move. */
    public copyAge(other: ItemOnGround): void {
        this.tick = other.tick;
        this.ticksBeforeTopUp = other.ticksBeforeTopUp;
        this.agedCycle = other.agedCycle;
    }

    public getAgedCycle(): number {
        return this.agedCycle;
    }

    public getTiming() {
        return ItemOnGroundManager.getTiming(this);
    }

    public getEnabledOps(viewer?: Player): number {
        return (viewer && this.viewerEnabledOps.get(viewer)) ?? this.enabledOps;
    }

    public setEnabledOps(mask: number, viewer?: Player): ItemOnGround {
        if (!Number.isInteger(mask) || mask < 0 || mask > 0x1f) throw new RangeError("Ground operation mask must be 0..31");
        if (viewer) {
            if (!this.viewerEnabledOps.has(viewer)) this.viewerOverrideCount++;
            this.viewerEnabledOps.set(viewer, mask);
        }
        else this.enabledOps = mask;
        this.refreshEnabledOps(viewer);
        return this;
    }

    public resetEnabledOps(viewer: Player): ItemOnGround {
        if (this.viewerEnabledOps.delete(viewer)) {
            this.viewerOverrideCount--;
            this.refreshEnabledOps(viewer);
        }
        return this;
    }

    public isOperationEnabled(viewer: Player, operation: number): boolean {
        return Number.isInteger(operation) && operation >= 1 && operation <= 5
            && (this.getEnabledOps(viewer) & (1 << (operation - 1))) !== 0;
    }

    public hasSameOperationPolicy(other: ItemOnGround): boolean {
        // Viewer policies belong to this exact stack/session. Do not merge them away.
        return this.enabledOps === other.enabledOps && this.viewerOverrideCount === 0 && other.viewerOverrideCount === 0
            && this.pickupReplacement?.id === other.pickupReplacement?.id
            && this.pickupReplacement?.telegrabDenial === other.pickupReplacement?.telegrabDenial;
    }

    private refreshEnabledOps(viewer?: Player): void {
        if (!World.getItems().includes(this) || this.pendingRemoval) return;
        if (viewer) ItemOnGroundManager.performPlayer(viewer, this, OperationType.ALTER);
        else ItemOnGroundManager.perform(this, OperationType.ALTER);
    }

    public getPosition(): Location {
        return this.position;
    }

    public getId(): number {
        return this.id;
    }

    public getOwner(): string | undefined {
        return this.owner;
    }

    public getItem(): Item {
        return this.item;
    }

    public getPickupItem(): Item {
        return this.pickupReplacement
            ? new Item(this.pickupReplacement.id, this.item.getAmount(), this.item.getMeta())
            : this.item;
    }

    public getTick(): number {
        return this.tick;
    }

    public setTick(tick: number): ItemOnGround {
        this.tick = tick;
        return this;
    }

    public incrementTick(): void {
        this.tick++;
    }

    public getgoesGlobal(): boolean {
        return this.goesGlobal;
    }

    public getState(): State {
        return this.state;
    }

    public setState(state: State): ItemOnGround {
        this.state = state;
        return this;
    }

    public getRespawnTimer(): number {
        return this.respawnTimer;
    }

    public getRespawnAmount(): number {
        return this.respawnAmount;
    }

    public mergeRespawnAmount(other: ItemOnGround): void {
        this.respawnAmount += other.respawnAmount;
    }

    public respawns(): boolean {
        return this.respawnTimer > 0;
    }

    public getDespawnDelay(): number {
        return this.despawnDelay ?? ItemOnGroundManager.DESPAWN_DELAY;
    }

    public setDespawnDelay(ticks: number): ItemOnGround {
        this.despawnDelay = ticks;
        return this;
    }

    public isAgingPaused(): boolean {
        return this.agingPaused;
    }
    public setAgingPaused(paused: boolean): ItemOnGround {
        this.agingPaused = paused;
        return this;
    }
    public isStaticSpawn(): boolean {
        return this.staticSpawn;
    }

    public getPrivateArea(): PrivateArea {
        return this.privateArea;
    }

    public getOldAmount(): number {
        return this.oldAmount;
    }

    public setOldAmount(oldAmount: number): void {
        this.oldAmount = oldAmount;
    }

    public isPendingRemoval(): boolean {
        return this.pendingRemoval;
    }

    public setPendingRemoval(pendingRemoval: boolean): void {
        this.pendingRemoval = pendingRemoval;
    }
    public clone(): ItemOnGround {
        const copy = new ItemOnGround(this.state, this.owner, this.getPosition(), this.item.clone(), this.goesGlobal, this.respawnTimer, this.privateArea, this.staticSpawn, this.pickupReplacement);
        copy.respawnAmount = this.respawnAmount;
        copy.despawnDelay = this.despawnDelay;
        copy.enabledOps = this.enabledOps;
        return copy;
    }

    public equals(o: object): boolean {
        if (!(o instanceof ItemOnGround))
            return false;
        let item = o as ItemOnGround;
        if (item.getOwner() && this.getOwner()) {
            if (item.getOwner() !== this.getOwner()) {
                return false;
            }
        }
        return item.getItem().equals(this.getItem())
            && item.getPosition().equals(this.getPosition())
            && item.getState() == this.getState()
            && item.getTick() == this.getTick()
            && item.getPrivateArea() == this.getPrivateArea();
    }

    public toString(): string {
        return "GroundItem, id: " + this.item.getId() + ", amount: " + this.item.getAmount() + ", current state: " + this.state.toString() + ", goesGlobal: " + this.goesGlobal + ", tick: " + this.tick + ", respawns: " + this.respawns();
    }

}
/**
 * All the possible states a {@link ItemOnGround} can have.
 */

export enum State {
    SEEN_BY_PLAYER, SEEN_BY_EVERYONE
}
