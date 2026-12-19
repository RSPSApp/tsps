import { Mobile } from "../../../entity/impl/Mobile";
import { Server } from "../../../../Server";
import { RegionManager } from "../../../collision/RegionManager";
import { Location } from "../../Location";
import { PluginManager } from "../../../../plugins/PluginManager";
import { RsmodRouteFinding, type RsmodRouteResult } from "./RsmodRouteFinding";
import { isNoclip } from "../Noclip";
import * as fs from "fs";
import * as path from "path";

export class PathFinder {
    // Debounce path-blocked events aggressively: repeated retries against the
    // same destination within a short window do not provide extra recovery
    // signal for bot logic, but they do add measurable hook overhead.
    private static readonly PATH_BLOCKED_EVENT_DEBOUNCE_MS = 1200;
    // Bots generate substantially more repeated "no path" attempts than human
    // players, so use a longer debounce window for bot entities.
    private static readonly PATH_BLOCKED_EVENT_BOT_DEBOUNCE_MS = 2500;
    private static LOG_DIR = path.join(process.cwd(), "logs");
    private static LOG_FILE = path.join(PathFinder.LOG_DIR, "movement.log");
    private static LOG_READY = false;
    private static LOG_ENABLED = false;
    private static blockedEventTracker = new WeakMap<Mobile, {
        signature: string;
        lastEmittedAtMs: number;
    }>();
    private static readonly rsmodRouteFinding = new RsmodRouteFinding();
    // Preserve native reach/shape rules without collision detours for noclip
    // interaction routes as well as explicit ground walk clicks.
    private static readonly unclippedRouteFinding = new RsmodRouteFinding(() => 0);
    private static routeFinder(entity: Mobile): RsmodRouteFinding {
        return isNoclip(entity) ? PathFinder.unclippedRouteFinding : PathFinder.rsmodRouteFinding;
    }

    /**
     * The area an entity's routes read clipping from. Content checks a tile with a stand-in (a ladder's
     * landing tile in ClimbLinks) that has only a private area, not a Mobile's walk clip area.
     */
    private static clipAreaOf(entity: Mobile): any {
        return typeof entity.getWalkClipArea === "function" ? entity.getWalkClipArea() : entity.getPrivateArea?.() ?? null;
    }

    private static log(line: string) {
        if (!PathFinder.LOG_ENABLED) {
            return;
        }

        const msg = `${new Date().toISOString()} [pathfinder] ${line}`;
        console.log(msg);
        try {
            if (!PathFinder.LOG_READY) {
                fs.mkdirSync(PathFinder.LOG_DIR, { recursive: true });
                PathFinder.LOG_READY = true;
            }
            fs.appendFileSync(PathFinder.LOG_FILE, msg + "\n", { encoding: "utf8" });
        } catch (e) {
            // Ignore file logging errors.
        }
    }

    private static shouldEmitPathBlockedEvent(
        entity: Mobile,
        signature: string,
        nowMs: number
    ): boolean {
        const isBot =
            entity?.isPlayer?.() === true &&
            entity.getAsPlayer?.()?.isPlayerBot?.() === true;
        const debounceMs = isBot
            ? PathFinder.PATH_BLOCKED_EVENT_BOT_DEBOUNCE_MS
            : PathFinder.PATH_BLOCKED_EVENT_DEBOUNCE_MS;
        const previous = PathFinder.blockedEventTracker.get(entity);
        if (
            previous &&
            previous.signature === signature &&
            nowMs - previous.lastEmittedAtMs < debounceMs
        ) {
            return false;
        }
        PathFinder.blockedEventTracker.set(entity, {
            signature,
            lastEmittedAtMs: nowMs,
        });
        return true;
    }
    public static isDiagonalTiles(attacker: Location, attacked: Location): boolean {
        return (
            Math.abs(attacker.getX() - attacked.getX()) === 1 &&
            Math.abs(attacker.getY() - attacked.getY()) === 1
        );
    }

    private static emitNoPath(
        entity: Mobile,
        srcX: number,
        srcY: number,
        destX: number,
        destY: number,
        height: number,
        basicPather: boolean,
        size: number,
        xLength: number,
        yLength: number,
        direction: number,
        blockingMask: number
    ): void {
        Server.logDebug("error.. no path found... path probably not reachable.");
        PathFinder.log(`no path found to ${destX},${destY}`);
        const signature = [
            `${destX},${destY},${height}`,
            `b:${basicPather ? 1 : 0}`,
            `s:${size}`,
            `xl:${xLength}`,
            `yl:${yLength}`,
            `d:${direction}`,
            `m:${blockingMask}`,
        ].join("|");
        if (PathFinder.shouldEmitPathBlockedEvent(entity, signature, Date.now())) {
            PluginManager.emitPathBlocked({
                entity,
                isPlayer: entity.isPlayer(),
                username: entity.isPlayer() ? (entity.getAsPlayer()?.getUsername() ?? null) : null,
                from: {
                    x: srcX,
                    y: srcY,
                    z: height,
                },
                to: {
                    x: destX,
                    y: destY,
                    z: height,
                },
                basicPather,
                requestedSize: size,
                xLength,
                yLength,
                direction,
                blockingMask,
            });
        }
    }

    /**
     * A noclip walk (#5630): ONE checkpoint at the destination, however far the click is. The movement queue steps towards
     * it tile by tile (diagonal, then straight), and canWalkTo lets a flagged player's steps through collision. The route
     * finder's 25-checkpoint cap (corners) does not apply here, so a click of any distance walks to its end.
     */
    private static applyStraightRoute(entity: Mobile, destX: number, destY: number): number {
        entity.getMovementQueue().reset(false);
        entity.getMovementQueue().lastDestX = destX;
        entity.getMovementQueue().lastDestY = destY;

        const height = entity.getLocation().getZ();
        const regionBaseX = entity.getLocation().getRegionX() << 3;
        const regionBaseY = entity.getLocation().getRegionY() << 3;
        const here = entity.getLocation();
        const arrived = here.getX() === destX && here.getY() === destY;

        entity.getMovementQueue().setRoute(true, false);
        entity
            .getMovementQueue()
            .setPathX(destX - regionBaseX)
            .setPathY(destY - regionBaseY);
        // One checkpoint at the destination: the movement queue steps towards it tile by tile (diagonal, then straight),
        // and with noclip canWalkTo lets every one of those steps through, however far the click is.
        if (!arrived) entity.getMovementQueue().addCheckpoint(new Location(destX, destY, height));
        entity.getMovementQueue().syncDestinationFlagToRoute();
        return arrived ? 0 : 1;
    }

    private static applyRsmodRoute(
        entity: Mobile,
        destX: number,
        destY: number,
        options: {
            destWidth?: number;
            destLength?: number;
            locAngle?: number;
            locShape?: number;
            moveNear?: boolean;
            blockAccessFlags?: number;
            maxWaypoints?: number;
            allowPartialRoute?: boolean;
            requestedSize?: number;
            xLength?: number;
            yLength?: number;
            direction?: number;
            blockingMask?: number;
        } = {},
        preparedRoute?: RsmodRouteResult
    ): number {
        // A recalculation replaces the final stretch from the actor's live tile.
        entity.getMovementQueue().reset(false);
        entity.getMovementQueue().lastDestX = destX;
        entity.getMovementQueue().lastDestY = destY;

        const height = entity.getLocation().getZ();
        const srcX = entity.getLocation().getX();
        const srcY = entity.getLocation().getY();
        const regionBaseX = entity.getLocation().getRegionX() << 3;
        const regionBaseY = entity.getLocation().getRegionY() << 3;
        const route = preparedRoute ?? PathFinder.routeFinder(entity).findRoute({
            level: height,
            srcX,
            srcY,
            srcSize: Math.max(entity.getSize(), 1),
            destX,
            destY,
            destWidth: options.destWidth ?? 1,
            destLength: options.destLength ?? 1,
            locAngle: options.locAngle ?? 0,
            locShape: options.locShape ?? -1,
            moveNear: options.moveNear ?? true,
            blockAccessFlags: options.blockAccessFlags ?? 0,
            // Matches OSRS's 25-checkpoint path cap (see RsmodRouteFinding's default).
            maxWaypoints: options.maxWaypoints ?? 25,
            allowPartialRoute: options.allowPartialRoute ?? false,
            privateArea: PathFinder.clipAreaOf(entity),
        });

        if (!route.success) {
            entity.getMovementQueue().setRoute(false, route.alternative);
            entity.getMovementQueue().syncDestinationFlagToRoute();
            PathFinder.emitNoPath(
                entity,
                srcX,
                srcY,
                destX,
                destY,
                height,
                options.moveNear === true,
                options.requestedSize ?? 0,
                options.xLength ?? 0,
                options.yLength ?? 0,
                options.direction ?? 0,
                options.blockingMask ?? 0
            );
            return 0;
        }

        entity.getMovementQueue().setRoute(true, route.alternative);
        entity
            .getMovementQueue()
            .setPathX(route.endX - regionBaseX)
            .setPathY(route.endY - regionBaseY);

        let steps = 0;
        for (const waypoint of route.waypoints) {
            entity.getMovementQueue().addCheckpoint(new Location(waypoint.x, waypoint.y, waypoint.z));
            steps++;
        }
        entity.getMovementQueue().syncDestinationFlagToRoute();

        PathFinder.log(
            `route built entity=${entity.isPlayer() ? "player:" + entity.getAsPlayer().getUsername() : "npc"} steps=${steps} dest=${destX},${destY} alt=${route.alternative ? 1 : 0}`
        );
        return steps;
    }

    public static reachedEntity(entity: Mobile, target: Mobile): boolean {
        return PathFinder.routeFinder(entity).reachedAbsolute({
            level: entity.getLocation().getZ(),
            srcX: entity.getLocation().getX(),
            srcY: entity.getLocation().getY(),
            srcSize: Math.max(entity.getSize(), 1),
            destX: target.getLocation().getX(),
            destY: target.getLocation().getY(),
            destWidth: Math.max(target.getSize(), 1),
            destLength: Math.max(target.getSize(), 1),
            locShape: -2,
            privateArea: PathFinder.clipAreaOf(entity),
        });
    }

    /**
     * One tile from `target` with the corners in it: what an interaction acts from when the
     * client lets a player work the diagonal tile beside an NPC (a jug pushed from the corner
     * the player already stands on). The four sides are `reachedEntity`'s own; a corner counts
     * only when the two tiles beside it can both be walked onto, which is what a diagonal step
     * needs. The route is untouched, so a player further out still walks to a side tile.
     */
    public static reachedEntityWithinTile(entity: Mobile, target: Mobile): boolean {
        if (PathFinder.reachedEntity(entity, target)) return true;
        // Only a single-tile actor stands on a corner; a larger one is measured by its sides.
        if (Math.max(entity.getSize(), 1) !== 1) return false;
        const from = entity.getLocation();
        const to = target.getLocation();
        if (from.getZ() !== to.getZ()) return false;
        const size = Math.max(target.getSize(), 1);
        const toEast = from.getX() === to.getX() - 1;
        const toWest = from.getX() === to.getX() + size;
        const toNorth = from.getY() === to.getY() - 1;
        const toSouth = from.getY() === to.getY() + size;
        if (!(toEast || toWest) || !(toNorth || toSouth)) return false;
        const area = PathFinder.clipAreaOf(entity);
        return (toEast ? !RegionManager.blockedEast(from, area) : !RegionManager.blockedWest(from, area))
            && (toNorth ? !RegionManager.blockedNorth(from, area) : !RegionManager.blockedSouth(from, area));
    }

    public static reachedObject(
        entity: Mobile,
        destX: number,
        destY: number,
        destWidth: number,
        destLength: number,
        locAngle: number,
        locShape: number,
        blockAccessFlags: number
    ): boolean {
        return PathFinder.routeFinder(entity).reachedAbsolute({
            level: entity.getLocation().getZ(),
            srcX: entity.getLocation().getX(),
            srcY: entity.getLocation().getY(),
            srcSize: Math.max(entity.getSize(), 1),
            destX,
            destY,
            destWidth,
            destLength,
            locAngle,
            locShape,
            blockAccessFlags,
            privateArea: PathFinder.clipAreaOf(entity),
        });
    }

    static calculateCombatRoute(player: Mobile, target: Mobile) {
        PathFinder.applyRsmodRoute(player, target.getLocation().getX(), target.getLocation().getY(), {
            destWidth: Math.max(target.getSize(), 1),
            destLength: Math.max(target.getSize(), 1),
            locShape: -2,
            moveNear: true,
        });
        player.setMobileInteraction(target);
    }

    static calculateEntityRoute(player: Mobile, target: Mobile, range = 1) {
        const { destX, destY, destinationSize } = PathFinder.entityRouteArea(target, range);
        return PathFinder.applyRsmodRoute(
            player,
            destX,
            destY,
            {
                // Widen the destination area for plugin-approved long-range interactions. The
                // route finder still walks only across collision-valid tiles; this lets an
                // interaction reach an NPC across a blocked obstacle without walking through it.
                destWidth: destinationSize,
                destLength: destinationSize,
                locShape: -2,
                moveNear: true,
            }
        );
    }

    /**
     * Whether calculateEntityRoute would find a route with no step: the actor already stands on the
     * nearest tile to `target` it can reach. Queues nothing and sends no flag.
     */
    static isOnEntityRouteEnd(player: Mobile, target: Mobile, range = 1): boolean {
        const { destX, destY, destinationSize } = PathFinder.entityRouteArea(target, range);
        const location = player.getLocation();
        const route = PathFinder.routeFinder(player).findRoute({
            level: location.getZ(),
            srcX: location.getX(),
            srcY: location.getY(),
            srcSize: Math.max(player.getSize(), 1),
            destX,
            destY,
            destWidth: destinationSize,
            destLength: destinationSize,
            locAngle: 0,
            locShape: -2,
            moveNear: true,
            blockAccessFlags: 0,
            maxWaypoints: 25,
            privateArea: PathFinder.clipAreaOf(player),
        });
        return route.success && route.waypoints.length === 0;
    }

    private static entityRouteArea(target: Mobile, range: number) {
        const targetSize = Math.max(target.getSize(), 1);
        const interactionRange = Math.max(1, Math.floor(range));
        const extraReach = interactionRange - 1;
        return {
            destX: target.getLocation().getX() - extraReach,
            destY: target.getLocation().getY() - extraReach,
            destinationSize: interactionRange === 1 ? targetSize : interactionRange * 2 - 1,
        };
    }

    /** Route to the least-cost reachable exact tile in a small set of valid interaction positions. */
    static calculateRouteToAny(player: Mobile, destinations: Location[]): number {
        const location = player.getLocation();
        const srcX = location.getX();
        const srcY = location.getY();
        const level = location.getZ();
        const mapLoadRevision = RegionManager.getMapLoadRevision();
        let best: { destination: Location; cost: number; route: RsmodRouteResult } | null = null;

        for (const destination of destinations) {
            if (destination.getZ() !== level) continue;
            const route = PathFinder.routeFinder(player).findRoute({
                level,
                srcX,
                srcY,
                srcSize: Math.max(player.getSize(), 1),
                destX: destination.getX(),
                destY: destination.getY(),
                destWidth: 1,
                destLength: 1,
                locShape: -1,
                moveNear: false,
                privateArea: PathFinder.clipAreaOf(player),
            });
            if (!route.success) continue;

            let cost = 0;
            let fromX = srcX;
            let fromY = srcY;
            for (const waypoint of route.waypoints) {
                cost += Math.max(Math.abs(waypoint.x - fromX), Math.abs(waypoint.y - fromY));
                fromX = waypoint.x;
                fromY = waypoint.y;
            }
            if (!best || cost < best.cost) best = { destination, cost, route };
        }

        if (!best) {
            player.getMovementQueue().reset();
            return 0;
        }
        // A search can load a cold region whose objects add clipping across the map boundary.
        const route = mapLoadRevision === RegionManager.getMapLoadRevision() ? best.route : undefined;
        return PathFinder.applyRsmodRoute(player, best.destination.getX(), best.destination.getY(), {
            moveNear: false,
        }, route);
    }

    /** OpenRune's footprint-aware destination for one-step NPC pursuit. */
    static naiveEntityDestination(source: Mobile, target: Mobile): Location {
        const sourceLocation = source.getLocation();
        const targetLocation = target.getLocation();
        const sourceSize = Math.max(1, source.getSize() | 0);
        const targetSize = Math.max(1, target.getSize() | 0);
        const diagonal = (sourceLocation.getX() - targetLocation.getX()) +
            (sourceLocation.getY() - targetLocation.getY());
        const anti = (sourceLocation.getX() - targetLocation.getX()) -
            (sourceLocation.getY() - targetLocation.getY());
        const southWest = anti < 0;
        const northWest = diagonal >= targetSize - sourceSize;
        const northEast = anti > 0;
        const southEast = diagonal <= targetSize - sourceSize;
        let offsetX = 0;
        let offsetY = 0;

        if (southWest && !northWest) {
            offsetX = -sourceSize;
            offsetY = diagonal >= -sourceSize
                ? Math.min(diagonal + sourceSize, targetSize - 1)
                : anti > -sourceSize ? -(sourceSize + anti) : 0;
        } else if (northWest && !northEast) {
            offsetX = anti >= -targetSize
                ? Math.min(anti + targetSize, targetSize - 1)
                : diagonal < targetSize ? Math.max(diagonal - targetSize, -(sourceSize - 1)) : 0;
            offsetY = targetSize;
        } else if (northEast && !southEast) {
            offsetX = targetSize;
            offsetY = anti <= targetSize
                ? targetSize - anti
                : diagonal < targetSize ? Math.max(diagonal - targetSize, -(sourceSize - 1)) : 0;
        } else {
            offsetX = diagonal > -sourceSize
                ? Math.min(diagonal + sourceSize, targetSize - 1)
                : anti < sourceSize ? Math.max(anti - sourceSize, -(sourceSize - 1)) : 0;
            offsetY = -sourceSize;
        }

        return new Location(
            targetLocation.getX() + offsetX,
            targetLocation.getY() + offsetY,
            targetLocation.getZ()
        );
    }

    /**
     * A smart-pathing NPC's pursuit: the route finder's route to its target's footprint, from
     * the NPC's live tile. Recorded live behaviour: the target's tile is read one tick stale in
     * the pre-movement phase, the route is rebuilt every tick (a lazier "only when the queue
     * runs dry" rebuild mispredicts), and the movement queue walks the returned waypoints one
     * step a tick. The entity reach shape (-2) stops the search wherever the two footprints are
     * adjacent, which is the observed stop rule, and moveNear walks as close as possible when
     * no route exists. Combat.SMART_PATHING_FLAG decides whether an NPC pursues this way.
     */
    static calculateSmartPursuit(source: Mobile, target: Mobile): number {
        return PathFinder.applyRsmodRoute(
            source,
            target.getLocation().getX(),
            target.getLocation().getY(),
            {
                destWidth: Math.max(target.getSize() | 0, 1),
                destLength: Math.max(target.getSize() | 0, 1),
                locShape: -2,
                moveNear: true,
            }
        );
    }

    static calculateWalkRoute(player: Mobile, destX: number, destY: number, allowPartialRoute = false) {
        if (player.isPlayer()) {
            PathFinder.log(
                `calculateWalkRoute entity=player:${player.getAsPlayer().getUsername()} from=${player.getLocation().getX()},${player.getLocation().getY()},${player.getLocation().getZ()} to=${destX},${destY}`
            );
        }
        // Owner noclip (#5630): this player's walk ignores collision; everyone else takes the route below.
        if (isNoclip(player)) return PathFinder.applyStraightRoute(player, destX, destY);
        return PathFinder.applyRsmodRoute(player, destX, destY, {
            locShape: -1,
            moveNear: true,
            allowPartialRoute,
        });
    }

    static calculateGroundItemRoute(entity: Mobile, destination: Location) {
        return PathFinder.applyRsmodRoute(entity, destination.getX(), destination.getY(), {
            locShape: -1,
            // Blocked item tiles can still be picked up from a collision-reachable side.
            moveNear: true,
        });
    }

    /** Standing exactly on the destination tile. */
    static reachedTile(entity: Mobile, destination: Location): boolean {
        return entity.getLocation().equals(destination);
    }

    /**
     * Operable distance for a ground item: on its tile, or adjacent to it. Upstream
     * expresses this as reached(shape -1) || reached(shape -2) - shape -1 has no exit
     * strategy so it only passes on an exact tile match, shape -2 is the exclusive
     * rectangle used for entities.
     */
    static reachedObj(entity: Mobile, destination: Location): boolean {
        if (PathFinder.reachedTile(entity, destination)) {
            return true;
        }
        return PathFinder.routeFinder(entity).reachedAbsolute({
            level: entity.getLocation().getZ(),
            srcX: entity.getLocation().getX(),
            srcY: entity.getLocation().getY(),
            srcSize: Math.max(entity.getSize(), 1),
            destX: destination.getX(),
            destY: destination.getY(),
            destWidth: 1,
            destLength: 1,
            locShape: -2,
            privateArea: PathFinder.clipAreaOf(entity),
        });
    }


    /** calculateRoute with move-near enabled; a loc click settles for the closest tile. */
    static calculateObjectRoute(entity: Mobile, size: number, destX: number, destY: number, xLength: number, yLength: number, direction: number, blockingMask: number) {
        return PathFinder.calculateRoute(entity, size, destX, destY, xLength, yLength, direction, blockingMask, true);
    }

    public static calculateRoute(entity: Mobile, size: number, destX: number, destY: number, xLength: number, yLength: number, direction: number, blockingMask: number, basicPather: boolean): number {
        PathFinder.log(
            `calculateRoute entity=${entity.isPlayer() ? "player:" + entity.getAsPlayer().getUsername() : "npc"} dest=${destX},${destY} size=${size} basic=${basicPather}`
        );
        let destWidth = 1;
        let destLength = 1;
        let locShape = -1;
        let locAngle = 0;
        let blockAccessFlags = 0;

        if (xLength > 0 && yLength > 0) {
            destWidth = xLength;
            destLength = yLength;
            locShape = 10;
            locAngle = direction;
            blockAccessFlags = blockingMask;
        } else if (size !== 0) {
            locShape = size - 1;
            locAngle = direction;
            blockAccessFlags = blockingMask;
        }

        return PathFinder.applyRsmodRoute(entity, destX, destY, {
            destWidth,
            destLength,
            locAngle,
            locShape,
            moveNear: basicPather,
            blockAccessFlags,
            requestedSize: size,
            xLength,
            yLength,
            direction,
            blockingMask,
        });
    }

    public static findWalkable(entity: Mobile, x: number, y: number, targetSize: number): boolean {
        // Step West
        if (PathFinder.calculateRoute(entity, entity.getSize(), x - targetSize, y, 0, 0, 0, 0, false) > 0)
            return true;
        // Step East
        if (PathFinder.calculateRoute(entity, entity.getSize(), x + targetSize, y, 0, 0, 0, 0, false) > 0)
            return true;
        // Step North
        if (PathFinder.calculateRoute(entity, entity.getSize(), x, y + targetSize, 0, 0, 0, 0, false) > 0)
            return true;
        // Step South
        if (PathFinder.calculateRoute(entity, entity.getSize(), x, y - targetSize, 0, 0, 0, 0, false) > 0)
            return true;
        return false;
    }
}    
