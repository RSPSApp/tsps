import { CombatFactory } from "../../../content/combat/CombatFactory";
import { PathFinder } from "../../../model/movement/path/PathFinder"
import { NPC } from "./NPC";
import { World } from "../../../World";

export class NPCMovementCoordinator {
    private static readonly RETREAT_REPATH_COOLDOWN_TICKS = 1;
    /** Chance per server tick that a wanderer picks a new destination. */
    public static readonly WANDER_CHANCE = 1 / 8;
    private npc: NPC;
    private coordinateState: CoordinateState;
    private radius: number;
    private leashRadius?: number;
    private nextRetreatRepathCycle: number;


    constructor(npc: NPC) {
        this.npc = npc;
        this.coordinateState = CoordinateState.HOME;
        this.radius = 0;
        this.nextRetreatRepathCycle = 0;
    }

    public process() {
        if (this.radius == 0 && this.leashRadius === undefined) {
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
        const spawn = this.npc.getSpawnPosition();
        const current = this.npc.getLocation();
        if (current.equals(spawn)) {
            this.coordinateState = CoordinateState.HOME;
            this.nextRetreatRepathCycle = 0;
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

    public updateCoordinator() {
        if (CombatFactory.inCombat(this.npc)) {
            // Walking home after a fight ended is not a retreat: one attacked on the way fights
            // back (#6297). A retreat (shouldRetreat) is still walked out to the spawn.
            if (this.leashRadius !== undefined) {
                const home = this.npc.getSpawnPosition();
                const at = this.npc.getLocation();
                const distance = Math.max(Math.abs(at.getX() - home.getX()), Math.abs(at.getY() - home.getY()));
                if (home.getZ() !== at.getZ() || distance > this.leashRadius) {
                    this.coordinateState = CoordinateState.RETREATING;
                }
            }
            if (this.coordinateState == CoordinateState.AWAY) {
                this.coordinateState = CoordinateState.HOME;
            }
            if (this.coordinateState == CoordinateState.RETREATING) {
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
        }
    }

    private wander() {
        const spawn = this.npc.getSpawnPosition();
        const dx = Math.round(Math.random() * this.radius * 2 - this.radius);
        const dy = Math.round(Math.random() * this.radius * 2 - this.radius);
        const dest = spawn.clone().add(dx, dy);
        if (!dest.equals(this.npc.getLocation())) {
            // The destination itself, not the tiles of a line to it: each step is aimed at it afresh
            // (diagonal, then east/west, then north/south), so a wanderer slides along a wall.
            this.npc.getMovementQueue().reset();
            this.npc.getMovementQueue().addCheckpoint(dest);
        }
    }

    public getCoordinateState(): CoordinateState {
        return this.coordinateState;
    }

    public setCoordinateState(coordinateState: CoordinateState) {
        this.coordinateState = coordinateState;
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
