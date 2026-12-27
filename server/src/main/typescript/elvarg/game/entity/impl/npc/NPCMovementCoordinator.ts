import { CombatFactory } from "../../../content/combat/CombatFactory";
import { CombatRange } from "../../../content/combat/CombatRange";
import { PathFinder } from "../../../model/movement/path/PathFinder"
import type { Mobile } from "../Mobile";
import { NPC } from "./NPC";
import { World } from "../../../World";

export class NPCMovementCoordinator {
    private static readonly RETREAT_REPATH_COOLDOWN_TICKS = 1;
    /**
     * Wiki (Retreat): "the retreat interaction range, which is the max range plus eleven additional game
     * tiles", from the static spawn: "the area in which the player must constrain its movement to for
     * the NPC to still remain in retreat mode". Past it, the NPC walks home instead.
     */
    public static readonly RETREAT_INTERACTION_EXTRA_TILES = 11;
    /** Chance per server tick that a wanderer picks a new destination. */
    public static readonly WANDER_CHANCE = 1 / 8;
    private npc: NPC;
    private coordinateState: CoordinateState;
    private radius: number;
    /**
     * Ours: tiles (the NPC's south-west tile, inclusive) its wandering may not leave, whatever the radius: a
     * content area such as a room's floor away from its doorways. Null for none.
     */
    private wanderBounds: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
    /**
     * Ours: tiles wandering may pick, and that a wander step may enter. Null for none.
     * A bounds box cannot keep a walk inside a shape that is not a rectangle.
     */
    private wanderTile: ((x: number, y: number, z: number) => boolean) | null = null;
    private static readonly WANDER_TILE_TRIES = 16;
    private leashRadius?: number;
    private nextRetreatRepathCycle: number;
    /**
     * The player this NPC retreats from: it was attacked from outside its aggression range, or its
     * target stood outside it (Combat.shouldRetreat). Null for a retreat that walks home instead (low
     * hitpoints, a content leash).
     */
    private retreatTarget: Mobile | null = null;
    /**
     * Ours: a retreat from a player lasts this many ticks past the hit or splash that started or renewed
     * it, even when it did not put the NPC in combat (a splash, Combat.onPlayerSplash). The NPC in-combat
     * timer is 8 ticks too (CombatFactory.NPC_COMBAT_TIMER_TICKS).
     * It also lasts while that player keeps this NPC as their target.
     */
    private static readonly RETREAT_HOLD_TICKS = 8;
    private retreatHoldUntilCycle = -1;
    /** A retreat from a player ended away from the spawn: even a non-wanderer walks back once out of combat. */
    private homeAfterRetreat = false;
    /** A walk home because the target stood out of range (Combat.shouldRetreat): an attack can turn it into a retreat. */
    private rangeWalkHome = false;


    constructor(npc: NPC) {
        this.npc = npc;
        this.coordinateState = CoordinateState.HOME;
        this.radius = 0;
        this.nextRetreatRepathCycle = 0;
    }

    public process() {
        if (this.radius == 0 && this.leashRadius === undefined && !this.homeAfterRetreat) {
            if (this.coordinateState == CoordinateState.HOME) {
                return;
            }
        }

        if (!this.npc.getMovementQueue().getMobility().canMove()) {
            // An immobile NPC already home has finished retreating without taking a step.
            if (this.npc.getLocation().equals(this.npc.getSpawnPosition())) this.coordinateState = CoordinateState.HOME;
            return;
        }

        this.updateCoordinator();

        switch (this.coordinateState) {
            case CoordinateState.HOME:
                if (CombatFactory.inCombat(this.npc)) {
                    return;
                }
                if (this.npc.getInteractingMobile() != null) {
                    return;
                }
                const queue = this.npc.getMovementQueue();
                const active = World.isLocationActive(this.npc.getLocation());
                // A blocked wanderer stands still and keeps its destination until the next roll replaces
                // it (docs/npc-spawns.md, "Wander route"). Ours: one nobody can see drops it, so it can
                // go back to sleep.
                if (!active && queue.isStepBlocked()) {
                    queue.reset();
                }
                // 1/8 per server tick, re-rolled mid-walk (docs/npc-spawns.md, "Wander rate"): in rev 242
                // rsprox captures an idle wanderer starts a walk on 10-13% of ticks, consistent with 1/8
                // less the rolls for a blocked tile or its own.
                // Only in active regions, so NPCs nobody can see finish their walk and go back to sleep.
                if (active && Math.random() < NPCMovementCoordinator.WANDER_CHANCE) {
                    this.wander();
                }
                break;
            case CoordinateState.RETREATING:
            case CoordinateState.AWAY:
                this.processRetreatingMovement();
                break;
        }
    }

    private processRetreatingMovement(): void {
        if (this.coordinateState === CoordinateState.RETREATING && this.retreatTarget != null) {
            this.processEscape(this.retreatTarget);
            return;
        }
        const spawn = this.npc.getSpawnPosition();
        const current = this.npc.getLocation();
        if (current.equals(spawn)) {
            this.coordinateState = CoordinateState.HOME;
            this.nextRetreatRepathCycle = 0;
            this.homeAfterRetreat = false;
            return;
        }

        const movementQueue = this.npc.getMovementQueue();
        const retreatRouteActive =
            movementQueue.lastDestX === spawn.getX()
            && movementQueue.lastDestY === spawn.getY()
            && (movementQueue.size() > 0 || movementQueue.isMovings());
        if (retreatRouteActive) {
            return;
        }

        const cycle = World.getProcessCycle();
        if (cycle < this.nextRetreatRepathCycle) {
            return;
        }
        this.nextRetreatRepathCycle = cycle + NPCMovementCoordinator.RETREAT_REPATH_COOLDOWN_TICKS;
        PathFinder.calculateWalkRoute(this.npc, spawn.getX(), spawn.getY(), true);
    }

    /**
     * Retreat mode: one step a tick away from the player, never past the max range from the spawn
     * ("The retreat max range is the area in which the NPC is confined to when it is in retreat mode",
     * Wiki Retreat), facing them. rsprox captures, the player out of range: a giant spider
     * (241/1001421 t7250-7262) steps west and north-west away from a caster to its east, facing them
     * each tick, and stops 7 tiles north of its spawn (3203,3239); a wolf (235/03888 t294) steps
     * south-east from an archer to its north-west; an outlaw (236/03914 t448) east from a caster level
     * with it to its west. Leagues recordings agree: a Varrock guard (227/1000359 t2061-2063) steps
     * north-east from a caster straight south of it. docs/npc-retreat.md.
     * The step is the diagonal away from the player (east when the player is level with it or to its
     * west, north when level or to its south), then its east/west half, then its north/south half.
     *
     * It does not end when the player only walks back into the aggression range: the spider keeps
     * stepping away at t7259-7262 while the caster runs in to 4 tiles from its spawn. It ends when a hit
     * from the player lands from inside the range, or they splash it from there (Combat.retreatReaction:
     * the spider turns at t7263 on the t7262 splash; a tortured soul on an arrow landing, 231/00377
     * t2286), the player is gone or past the retreat interaction range, or the NPC is out of combat,
     * when it walks home.
     * Ours: a large NPC steps from its south-west tile.
     */
    private processEscape(target: Mobile): void {
        const npc = this.npc;
        const spawn = npc.getSpawnPosition();
        const at = npc.getLocation();
        const definition = npc.getCurrentDefinition();
        const maxRange = Math.max(0, definition.getCombatFollowDistance());
        const targetAt = target.getLocation();
        const gone = !target.isRegistered() || target.getHitpoints() <= 0 || targetAt.getZ() !== at.getZ();
        if (gone || CombatRange.footprintDistance(spawn, definition.getSize(), targetAt)
            > maxRange + NPCMovementCoordinator.RETREAT_INTERACTION_EXTRA_TILES) {
            this.endRetreat();
            return;
        }

        if (npc.getInteractingMobile() !== target) npc.setMobileInteraction(target);
        const stepX = targetAt.getX() > at.getX() ? -1 : 1;
        const stepY = targetAt.getY() > at.getY() ? -1 : 1;
        const queue = npc.getMovementQueue();
        for (const [dx, dy] of [[stepX, stepY], [stepX, 0], [0, stepY]]) {
            const next = at.transform(dx, dy);
            const fromSpawn = Math.max(Math.abs(next.getX() - spawn.getX()), Math.abs(next.getY() - spawn.getY()));
            if (fromSpawn > maxRange || !queue.canWalkTo(next, at)) continue;
            queue.reset();
            queue.addCheckpoint(next);
            return;
        }
        // Cornered at its max range or against a wall: it stands, still facing the player.
        queue.reset();
    }

    /**
     * Starts retreat mode away from the player `target`, who attacked from outside the aggression range
     * (Combat.retreatReaction: the hit landing, or a splash).
     * From past the retreat interaction range, or from an NPC, it walks home instead.
     */
    public retreatFrom(target: Mobile): void {
        const definition = this.npc.getCurrentDefinition();
        const interactionRange = Math.max(0, definition.getCombatFollowDistance())
            + NPCMovementCoordinator.RETREAT_INTERACTION_EXTRA_TILES;
        if (!target.isPlayer() || CombatRange.footprintDistance(this.npc.getSpawnPosition(), definition.getSize(),
            target.getLocation()) > interactionRange) {
            // A walk home for range: a later hit from a player can still turn it into a retreat or end it.
            if (target.isPlayer()) this.walkHomeOutOfRange();
            else this.setCoordinateState(CoordinateState.RETREATING);
            return;
        }
        this.coordinateState = CoordinateState.RETREATING;
        this.rangeWalkHome = false;
        this.retreatTarget = target;
        this.retreatHoldUntilCycle = World.getProcessCycle() + NPCMovementCoordinator.RETREAT_HOLD_TICKS;
    }

    /** The player this NPC retreats from, or null. */
    public getRetreatTarget(): Mobile | null {
        return this.coordinateState === CoordinateState.RETREATING ? this.retreatTarget : null;
    }

    /** Walks home because its target stands out of range (Combat.shouldRetreat). */
    public walkHomeOutOfRange(): void {
        this.setCoordinateState(CoordinateState.RETREATING);
        this.rangeWalkHome = true;
    }

    /** Whether this NPC retreats from a player, or walks home for range: what a player's attack can change. */
    public isPlayerRetreat(): boolean {
        return this.coordinateState === CoordinateState.RETREATING && (this.retreatTarget != null || this.rangeWalkHome);
    }

    /**
     * A hit from `attacker` landed on this NPC (CombatFactory.handleRetaliation). A player's hit goes
     * through the retreat rules (Combat.retreatReaction); any other one is ignored while it retreats.
     * @return whether the NPC may retaliate.
     */
    public resolveRetreatOnHit(attacker: Mobile): boolean {
        if (attacker.isPlayer()) return this.npc.getCombat().retreatReaction(attacker);
        return this.coordinateState !== CoordinateState.RETREATING;
    }

    /** Ends a retreat from a player where the NPC stands; once out of combat it walks home (AWAY). */
    public endRetreat(): void {
        if (this.retreatTarget != null && this.npc.getInteractingMobile() === this.retreatTarget) {
            this.npc.setMobileInteraction(null);
        }
        this.retreatTarget = null;
        this.rangeWalkHome = false;
        this.coordinateState = CoordinateState.HOME;
        this.nextRetreatRepathCycle = 0;
        this.homeAfterRetreat = !this.npc.getLocation().equals(this.npc.getSpawnPosition());
    }

    public updateCoordinator() {
        if (this.coordinateState !== CoordinateState.RETREATING) {
            this.retreatTarget = null;
            this.rangeWalkHome = false;
        }
        // A player still going for it (the spider's caster clicks it again at t7255 and runs in, 241/1001421)
        // keeps the retreat going, as does the hold after their last attack.
        const retreatHeld = this.retreatTarget != null && (World.getProcessCycle() < this.retreatHoldUntilCycle
            || this.retreatTarget.getCombat().getTarget() === this.npc);
        if (retreatHeld || CombatFactory.inCombat(this.npc)) {
            // Walking home after a fight ended is not a retreat: one attacked on the way fights
            // back (#6297). A retreat (shouldRetreat) is still walked out to the spawn.
            if (this.leashRadius !== undefined) {
                const home = this.npc.getSpawnPosition();
                const at = this.npc.getLocation();
                const distance = Math.max(Math.abs(at.getX() - home.getX()), Math.abs(at.getY() - home.getY()));
                if (home.getZ() !== at.getZ() || distance > this.leashRadius) {
                    this.setCoordinateState(CoordinateState.RETREATING);
                }
            }
            if (this.coordinateState == CoordinateState.AWAY) {
                this.coordinateState = CoordinateState.HOME;
            }
            if (this.coordinateState == CoordinateState.RETREATING && this.retreatTarget != null) {
                // A retreat from a player passes its spawn and keeps going; the NPC holds no target
                // while it lasts, but keeps facing the player (processEscape).
                if (this.npc.getCombat().getTarget() != null) this.npc.getCombat().clearInteraction();
            } else if (this.coordinateState == CoordinateState.RETREATING) {
                if (this.npc.getLocation().equals(this.npc.getSpawnPosition())) {
                    this.coordinateState = CoordinateState.HOME;
                }
                this.npc.getCombat().reset();
            }
            return;
        }

        let deltaX;
        let deltaY;

        if (this.npc.getSpawnPosition().getX() > this.npc.getLocation().getX()) {
            deltaX = this.npc.getSpawnPosition().getX() - this.npc.getLocation().getX();
        } else {
            deltaX = this.npc.getLocation().getX() - this.npc.getSpawnPosition().getX();
        }

        if (this.npc.getSpawnPosition().getY() > this.npc.getLocation().getY()) {
            deltaY = this.npc.getSpawnPosition().getY() - this.npc.getLocation().getY();
        } else {
            deltaY = this.npc.getLocation().getY() - this.npc.getSpawnPosition().getY();
        }

        if ((deltaX > this.radius) || (deltaY > this.radius)) {
            this.coordinateState = CoordinateState.AWAY;
        } else {
            this.coordinateState = CoordinateState.HOME;
            this.nextRetreatRepathCycle = 0;
            if (deltaX === 0 && deltaY === 0) this.homeAfterRetreat = false;
        }
    }

    private wander() {
        const spawn = this.npc.getSpawnPosition();
        let dest;
        const bounds = this.wanderBounds;
        const tries = this.wanderTile ? NPCMovementCoordinator.WANDER_TILE_TRIES : 1;
        for (let attempt = 0; attempt < tries; attempt++) {
            if (bounds) {
                // A tile of the bounds within the radius, so every step of the walk (diagonal, then straight) stays in them.
                const pick = (centre: number, min: number, max: number) => {
                    const low = Math.max(min, centre - this.radius);
                    const high = Math.max(low, Math.min(max, centre + this.radius));
                    return low + Math.floor(Math.random() * (high - low + 1));
                };
                dest = spawn.clone().add(0, 0);
                dest.setX(pick(spawn.getX(), bounds.minX, bounds.maxX));
                dest.setY(pick(spawn.getY(), bounds.minY, bounds.maxY));
            } else {
                const dx = Math.round(Math.random() * this.radius * 2 - this.radius);
                const dy = Math.round(Math.random() * this.radius * 2 - this.radius);
                dest = spawn.clone().add(dx, dy);
            }
            if (this.allowsWanderTile(dest.getX(), dest.getY(), dest.getZ())) break;
            dest = undefined;
        }
        if (dest && !dest.equals(this.npc.getLocation())) {
            // The destination itself, not the tiles of a line to it: each step is aimed at it afresh
            // (diagonal, then east/west, then north/south), so a wanderer slides along a wall.
            this.npc.getMovementQueue().reset();
            this.npc.getMovementQueue().addCheckpoint(dest);
        }
    }

    /** Whether wandering may use this tile. With no tile check, every tile is allowed. */
    public allowsWanderTile(x: number, y: number, z: number): boolean {
        return this.wanderTile == null || this.wanderTile(x, y, z);
    }

    /** Wandering picks and steps only onto tiles `check` accepts, or lifts that with null. */
    public setWanderTile(check: ((x: number, y: number, z: number) => boolean) | null): void {
        this.wanderTile = check;
    }

    /** Confines wandering to these south-west tiles (inclusive), or lifts it with null. */
    public setWanderBounds(bounds: { minX: number; minY: number; maxX: number; maxY: number } | null): void {
        this.wanderBounds = bounds;
    }

    public getCoordinateState(): CoordinateState {
        return this.coordinateState;
    }

    public setCoordinateState(coordinateState: CoordinateState) {
        this.coordinateState = coordinateState;
        // A retreat set here walks home: the player one is only started by retreatFrom.
        this.retreatTarget = null;
        this.rangeWalkHome = false;
    }

    public getRadius(): number {
        return this.radius;
    }

    public setRadius(radius: number) {
        this.radius = radius;
    }

    public getLeashRadius(): number | undefined {
        return this.leashRadius;
    }

    public setLeashRadius(radius: number | undefined): void {
        this.leashRadius = radius;
    }
}
export enum CoordinateState {
    HOME,
    AWAY,
    RETREATING
}
