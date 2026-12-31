import { RegionManager } from "../../collision/RegionManager";
import type { Mobile } from "../../entity/impl/Mobile";
import { Location } from "../../model/Location";
import { PathFinder } from "../../model/movement/path/PathFinder";
import { PluginManager } from "../../../plugins/PluginManager";
import { CrossFloor } from "../../CrossFloor";
import { CombatPosition } from "./CombatPosition";
import { CombatType } from "./CombatType";
import type { CombatMethod } from "./method/CombatMethod";

type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

/** Footprint-aware combat reach and routing. */
export class CombatRange {
    /** Set on an NPC that stands inside solid locs (the Great Olm's parts): range still applies, scenery doesn't block. */
    public static readonly BUILT_INTO_SCENERY_FLAG = "combat:built-into-scenery";

    static canReach(attacker: Mobile, method: CombatMethod, target: Mobile): boolean {
        return RegionManager.withProjectileActors([attacker, target], () => this.reaches(attacker, method, target));
    }

    private static reaches(attacker: Mobile, method: CombatMethod, target: Mobile): boolean {
        if (!attacker || !target || CombatPosition.area(attacker, target) !== CombatPosition.area(target, attacker)) {
            return false;
        }

        // Across a boat's deck both are measured from the main-world tiles under them, over the
        // main world's clipping (CombatPosition).
        const attackerLocation = CombatPosition.location(attacker, target);
        const targetLocation = CombatPosition.location(target, attacker);
        const differentFloor = attackerLocation.getZ() !== targetLocation.getZ();
        if (differentFloor && (!CrossFloor.canCross(attackerLocation, targetLocation) || method.type() === CombatType.MELEE)) {
            return false;
        }
        const area = CombatPosition.area(attacker, target);

        const attackerBounds = this.bounds(attacker, attackerLocation);
        const targetBounds = this.bounds(target, targetLocation);
        const baseRange = this.baseDistance(attacker, method);
        const range = this.attackDistance(attacker, method, target, baseRange);
        // The weapon's own reach decides the kind of melee check, not the distance a plugin left:
        // a halberd shortened to 1 tile (the Colosseum's Myopia) still strikes from a corner tile
        // (live, Myopia I-III: 47 swings on 3x3 NPCs), where a one-tile weapon cannot.
        const extendedMelee = range > 1 || baseRange > 1;
        const overlapped = this.overlaps(attackerBounds, targetBounds);
        // Wiki (Aggressiveness): "The tile underneath the NPC itself is not part of the attack
        // range", whatever its size; an NPC over its target steps off first (Combat.processNpcUnderTarget).
        // Attacks that do land under a boss (the Corporeal Beast's stomp) are the boss's own specials.
        if ((!differentFloor && overlapped) || this.distance(attackerBounds, targetBounds) > range) {
            return false;
        }

        // An NPC built into the scenery stands inside solid locs, so collision can't answer for
        // it: what's in range reaches it, melee from a side, not a corner.
        if (target.hasFlag?.(CombatRange.BUILT_INTO_SCENERY_FLAG)) {
            return method.type() !== CombatType.MELEE || extendedMelee || this.sharesEdge(attackerBounds, targetBounds);
        }

        if (method.type() === CombatType.MELEE) {
            if (!extendedMelee) {
                return this.hasOpenSharedEdge(attackerBounds, targetBounds, attackerLocation.getZ(), area);
            }
            // Extended melee can strike over water and low obstacles (Wiki: Attack range).
            // Use the projectile line below: walking collision would reject those attacks.
        }

        // `combat:clear-line` { attacker, target, clear }: content says that nothing can stand between them, as when one
        // is in the air. How far they reach stays the same.
        const line = { attacker, target, clear: false };
        PluginManager.emitCustomEvent("combat:clear-line", line);
        if (line.clear) return true;

        if (differentFloor) {
            // Check both floors' horizontal clipping so a wall on either floor blocks the shot.
            return this.hasProjectileLine(attackerBounds, targetBounds, area, attackerLocation.getZ()) &&
                this.hasProjectileLine(targetBounds, attackerBounds, area, targetLocation.getZ());
        }
        if (attacker.isNpc()) {
            return this.hasProjectileLine(targetBounds, attackerBounds, area, attackerLocation.getZ());
        }

        const forward = this.hasProjectileLine(attackerBounds, targetBounds, area, attackerLocation.getZ());
        return forward && (!target.isPlayer() ||
            this.hasProjectileLine(targetBounds, attackerBounds, area, attackerLocation.getZ()));
    }

    /** The method's own reach, before plugins adjust it (WeaponProfiles for a player's weapon). */
    private static baseDistance(attacker: Mobile, method: CombatMethod): number {
        return Math.max(1, method.attackDistance(attacker) | 0);
    }

    /**
     * The method's reach, as plugins adjust it (a minigame shortening every attack, say). `base` is
     * the method's own reach, for a caller that already read it.
     */
    static attackDistance(attacker: Mobile, method: CombatMethod, target: Mobile,
        base = CombatRange.baseDistance(attacker, method)): number {
        const combatType = method.type();
        const combat = attacker.isPlayer() ? attacker.getCombat() : null;
        const castSpell = combat?.getCastSpell() ?? null;
        return PluginManager.emitCombatAttackDistance({
            attacker,
            target,
            combatType,
            manualCast: combatType === CombatType.MAGIC && castSpell != null && castSpell !== combat?.getAutocastSpell(),
            distance: base,
        });
    }

    static route(attacker: Mobile, method: CombatMethod, target: Mobile): boolean {
        return RegionManager.withProjectileActors([attacker, target], () => this.routes(attacker, method, target));
    }

    private static routes(attacker: Mobile, method: CombatMethod, target: Mobile): boolean {
        const attackerLocation = CombatPosition.location(attacker, target);
        const targetLocation = CombatPosition.location(target, attacker);
        if (attackerLocation.getZ() !== targetLocation.getZ() && CrossFloor.canCross(attackerLocation, targetLocation)) {
            // The pathfinder stays on the attacker's floor. Route only to tiles that are both
            // in range and have projectile line of sight on each floor; a generic range box
            // can end behind a wall and make the player wander without ever being able to fire.
            if (method.type() === CombatType.MELEE) return false;
            const range = this.attackDistance(attacker, method, target);
            const clearShotTiles = this.clearShotRouteTiles(attacker, target, range, attackerLocation, targetLocation);
            // Search beyond the nearest geometric candidates. A wall can block every one of
            // those while a slightly farther clear-shot tile is reachable around its edge.
            // The old generic range fallback sent players to tiles without LOS;
            // once they got there, combat replanned forever because a successful step counted
            // as pursuit progress even though no attack was possible.
            const candidatesPerSearch = 32;
            for (let offset = 0; offset < clearShotTiles.length; offset += candidatesPerSearch) {
                const candidates = clearShotTiles.slice(offset, offset + candidatesPerSearch);
                if (PathFinder.calculateRouteToAny(attacker, candidates) > 0) return true;
            }
            return false;
        }
        // Route toward the moving entity itself. Combat's post-movement phase stops the queue
        // as soon as the method's real range/line-of-sight check succeeds, so this
        // naturally finds the first usable ranged, magic, or melee tile without a
        // separate geometric attack-tile heuristic.
        PathFinder.calculateEntityRoute(attacker, target);
        return attacker.getMovementQueue().hasRoute();
    }

    /** Candidate current-floor tiles that are in range and have clear projectile lines on both floors. */
    private static clearShotRouteTiles(
        attacker: Mobile,
        target: Mobile,
        range: number,
        attackerLocation: Location,
        targetLocation: Location,
    ): Location[] {
        const attackerSize = Math.max(1, attacker.getSize() | 0);
        const attackerBounds = this.bounds(attacker, attackerLocation);
        const targetBounds = this.bounds(target, targetLocation);
        const area = CombatPosition.area(attacker, target);
        const candidates: Location[] = [];
        const footprintPadding = attackerSize - 1;
        for (let x = targetBounds.minX - range - footprintPadding; x <= targetBounds.maxX + range; x++) {
            for (let y = targetBounds.minY - range - footprintPadding; y <= targetBounds.maxY + range; y++) {
                const sourceBounds = {
                    minX: x,
                    minY: y,
                    maxX: x + attackerSize - 1,
                    maxY: y + attackerSize - 1,
                };
                if (this.distance(sourceBounds, targetBounds) > range) continue;
                if (!target.hasFlag?.(CombatRange.BUILT_INTO_SCENERY_FLAG) &&
                    (!this.hasProjectileLine(sourceBounds, targetBounds, area, attackerLocation.getZ()) ||
                        !this.hasProjectileLine(targetBounds, sourceBounds, area, targetLocation.getZ()))) continue;
                candidates.push(new Location(x, y, attackerLocation.getZ()));
            }
        }
        candidates.sort((a, b) =>
            this.distance(attackerBounds, this.boundsAt(a, attackerSize)) -
            this.distance(attackerBounds, this.boundsAt(b, attackerSize)));
        return candidates;
    }

    private static boundsAt(location: Location, size: number): Bounds {
        return {
            minX: location.getX(),
            minY: location.getY(),
            maxX: location.getX() + size - 1,
            maxY: location.getY() + size - 1,
        };
    }

    /**
     * Approach distance for an at-range interaction: within `range` tiles of the
     * destination with an open projectile line. This is the generic mechanic behind
     * spells and other actions that resolve without walking adjacent - use it as a
     * walk-to reach predicate so the actor closes in only until it is satisfied.
     */
    static withinApproachDistance(source: Mobile, destination: Location, range: number): boolean {
        if (!source || !destination) {
            return false;
        }
        const sourceLocation = source.getLocation();
        if (sourceLocation.getZ() !== destination.getZ()) {
            return false;
        }
        const sourceBounds = this.bounds(source);
        const destinationBounds = {
            minX: destination.getX(),
            minY: destination.getY(),
            maxX: destination.getX(),
            maxY: destination.getY(),
        };
        if (this.distance(sourceBounds, destinationBounds) > Math.max(0, range | 0)) {
            return false;
        }
        return RegionManager.withProjectileActors([source],
            () => this.hasProjectileLine(sourceBounds, destinationBounds, source.getPrivateArea(), sourceLocation.getZ()));
    }

    /** Their footprints touch without overlapping. */
    static beside(a: Mobile, b: Mobile): boolean {
        const first = this.bounds(a);
        const second = this.bounds(b);
        return !this.overlaps(first, second) && this.distance(first, second) <= 1;
    }

    /** Off each other's footprints and no more than `distance` tiles apart (1 is beside). */
    static within(a: Mobile, b: Mobile, distance: number): boolean {
        const first = this.bounds(a);
        const second = this.bounds(b);
        return !this.overlaps(first, second) && this.distance(first, second) <= distance;
    }

    static overlapsEntities(a: Mobile, b: Mobile): boolean {
        return !!a && !!b && a.getLocation().getZ() === b.getLocation().getZ() &&
            this.overlaps(this.bounds(a), this.bounds(b));
    }

    /** A tile on the source's current side of a target, exactly `range` tiles from its footprint. */
    static rangedDestination(source: Mobile, target: Mobile, range: number): Location {
        const sourceBounds = this.bounds(source);
        const targetBounds = this.bounds(target);
        const targetLocation = target.getLocation();
        const distance = Math.max(1, range | 0);
        const closest = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

        return new Location(
            sourceBounds.maxX < targetBounds.minX ? targetBounds.minX - distance
                : sourceBounds.minX > targetBounds.maxX ? targetBounds.maxX + distance
                    : closest(source.getLocation().getX(), targetBounds.minX, targetBounds.maxX),
            sourceBounds.maxY < targetBounds.minY ? targetBounds.minY - distance
                : sourceBounds.minY > targetBounds.maxY ? targetBounds.maxY + distance
                    : closest(source.getLocation().getY(), targetBounds.minY, targetBounds.maxY),
            targetLocation.getZ(),
        );
    }

    private static bounds(entity: Mobile, location: Location = entity.getLocation()): Bounds {
        const size = Math.max(1, entity.getSize() | 0);
        return {
            minX: location.getX(),
            minY: location.getY(),
            maxX: location.getX() + size - 1,
            maxY: location.getY() + size - 1,
        };
    }

    /**
     * Chebyshev distance from `point` to an NPC footprint whose south-west tile is `origin`.
     * NPC locations are south-west corners, so the footprint extends `size - 1` tiles north and
     * east only. The size must not be added to a range as a symmetric radius: a size-3 NPC's
     * southern boundary is still max range + reach from its spawn, while its northern and
     * eastern boundary is two tiles further out.
     */
    static footprintDistance(origin: Location, size: number, point: Location, allowCrossFloor = false): number {
        if (origin.getZ() !== point.getZ() && !allowCrossFloor) return Number.MAX_SAFE_INTEGER;
        const extent = Math.max(1, size | 0) - 1;
        const dx = Math.max(origin.getX() - point.getX(), 0, point.getX() - (origin.getX() + extent));
        const dy = Math.max(origin.getY() - point.getY(), 0, point.getY() - (origin.getY() + extent));
        return Math.max(dx, dy);
    }

    private static distance(a: Bounds, b: Bounds): number {
        return Math.max(
            0,
            b.minX - a.maxX,
            a.minX - b.maxX,
            b.minY - a.maxY,
            a.minY - b.maxY,
        );
    }

    private static overlaps(a: Bounds, b: Bounds): boolean {
        return a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
    }

    private static sharesEdge(a: Bounds, b: Bounds): boolean {
        const besideX = (a.maxX + 1 === b.minX || b.maxX + 1 === a.minX) && a.minY <= b.maxY && b.minY <= a.maxY;
        const besideY = (a.maxY + 1 === b.minY || b.maxY + 1 === a.minY) && a.minX <= b.maxX && b.minX <= a.maxX;
        return besideX || besideY;
    }

    private static hasOpenSharedEdge(a: Bounds, b: Bounds, z: number, area: any): boolean {
        if (a.maxX + 1 === b.minX || b.maxX + 1 === a.minX) {
            const fromX = a.maxX + 1 === b.minX ? a.maxX : a.minX;
            const toX = a.maxX + 1 === b.minX ? b.minX : b.maxX;
            for (let y = Math.max(a.minY, b.minY); y <= Math.min(a.maxY, b.maxY); y++) {
                if (this.hasOpenCardinalEdge(fromX, y, toX, y, z, area)) return true;
            }
        }
        if (a.maxY + 1 === b.minY || b.maxY + 1 === a.minY) {
            const fromY = a.maxY + 1 === b.minY ? a.maxY : a.minY;
            const toY = a.maxY + 1 === b.minY ? b.minY : b.maxY;
            for (let x = Math.max(a.minX, b.minX); x <= Math.min(a.maxX, b.maxX); x++) {
                if (this.hasOpenCardinalEdge(x, fromY, x, toY, z, area)) return true;
            }
        }
        return false;
    }

    private static hasOpenCardinalEdge(fromX: number, fromY: number, toX: number, toY: number, z: number, area: any): boolean {
        const fromMask = toX > fromX ? 0x8 : toX < fromX ? 0x80 : toY > fromY ? 0x2 : 0x20;
        const toMask = toX > fromX ? 0x80 : toX < fromX ? 0x8 : toY > fromY ? 0x20 : 0x2;
        const invalid = RegionManager.UNKNOWN | RegionManager.UNLOADED_TILE;
        return (RegionManager.getClipping(fromX, fromY, z, area) & (fromMask | invalid)) === 0
            && (RegionManager.getClipping(toX, toY, z, area) & (toMask | invalid)) === 0;
    }

    private static hasProjectileLine(source: Bounds, destination: Bounds, area: any, z: number): boolean {
        return RegionManager.canProjectileAttackBounds(
            new Location(source.minX, source.minY, z),
            new Location(destination.minX, destination.minY, z),
            source.maxX - source.minX + 1,
            source.maxY - source.minY + 1,
            destination.maxX - destination.minX + 1,
            destination.maxY - destination.minY + 1,
            area,
        );
    }
}
