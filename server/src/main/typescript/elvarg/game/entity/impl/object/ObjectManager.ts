import { SceneView } from "../../../SceneView";
import { World } from "../../../World";
import { RegionManager } from "../../../collision/RegionManager";
import { Player } from "../player/Player";
import { Location } from "../../../model/Location";
import { GameObject } from "./GameObject";
import { MapObjects } from "./MapObjects";
import { PluginContext } from "../../../../plugins/PluginContext";
import { NativeClientMap } from "../../../collision/NativeClientMap";

import type { PrivateArea } from "../../../model/areas/impl/PrivateArea";
export class ObjectManager {

    private static readonly SCENE_SIZE = 104;
    private static readonly NONE: readonly GameObject[] = Object.freeze([]);
    /**
     * World.getObjects() indexed by tile and by 64x64 region (all planes), kept in step by
     * register/deregister (the only writers), so tile checks and scene loads stop scanning
     * every runtime object in the world.
     */
    private static readonly objectsByTile = new Map<string, GameObject[]>();
    private static readonly objectsByRegion = new Map<string, Set<GameObject>>();
    /**
     * Shared-world objects each player's client was sent and still shows, by tile and shape (the
     * client's own key), and the ones among them that were removed while the tile was outside
     * that player's scene. The client keeps a sent loc until told otherwise, so a door that
     * closed while its opener was away would otherwise still stand open when they come back.
     */
    private static readonly shownObjects = new WeakMap<Player, Map<string, GameObject>>();
    private static readonly missedRemovals = new WeakMap<Player, Map<string, GameObject>>();

    /** Map objects a quest hides from one player only; the loc stays in the world for everyone else. */
    private static readonly hiddenFor = new WeakMap<Player, Map<string, GameObject>>();
    private static readonly hideSources = new WeakMap<Player, Map<string, Set<string>>>();

    private static tileKey(location: Location): string {
        return `${location.getX()},${location.getY()},${location.getZ()}`;
    }

    private static shownKey(object: GameObject): string {
        return `${ObjectManager.tileKey(object.getLocation())},${object.getType()}`;
    }

    private static playerMap(maps: WeakMap<Player, Map<string, GameObject>>, player: Player): Map<string, GameObject> {
        let map = maps.get(player);
        if (!map) {
            map = new Map();
            maps.set(player, map);
        }
        return map;
    }

    private static sendShown(player: Player, object: GameObject): void {
        player.getPacketSender().sendObject(object);
        if (object.getPrivateArea()) return;
        const key = ObjectManager.shownKey(object);
        ObjectManager.playerMap(ObjectManager.shownObjects, player).set(key, object);
        ObjectManager.missedRemovals.get(player)?.delete(key);
    }

    /** Hide the map object `id` at `location` for this player alone (idempotent). */
    public static hideMapObjectFor(player: Player, id: number, location: Location, source = "default"): boolean {
        const base = MapObjects.get(id, location.clone(), null);
        if (!base) return false;
        const hidden = ObjectManager.playerMap(ObjectManager.hiddenFor, player);
        const key = ObjectManager.shownKey(base);
        let sources = this.hideSources.get(player);
        if (!sources) this.hideSources.set(player, sources = new Map());
        let owners = sources.get(key);
        if (!owners) sources.set(key, owners = new Set());
        owners.add(source);
        hidden.set(key, base);
        player.getPacketSender().sendObjectRemoval(base);
        return true;
    }

    // A shared replacement can appear after a player has entered a different
    // quest state. Match its id as well as its tile and shape, so unrelated
    // objects that later occupy the same slot are unaffected.
    private static readonly suppressed = new WeakMap<Player, Map<string, GameObject>>();

    public static suppressedFor(player: Player, object: GameObject): boolean {
        const entries = this.suppressed.get(player);
        return !!entries?.size && !object.getOwner() && !object.getPrivateArea()
            && entries.get(this.shownKey(object))?.getId() === object.getId();
    }

    /** Suppress a shared loc, including future spawns, while a personal replacement is active. */
    public static suppressShared(player: Player, object: GameObject, active: boolean, notify = true): void {
        const key = this.shownKey(object);
        if (active) {
            this.playerMap(this.suppressed, player).set(key, object.clone());
        } else {
            const entries = this.suppressed.get(player);
            if (entries?.get(key)?.getId() !== object.getId()) return;
            entries.delete(key);
        }
        if (!notify) return;
        const at = object.getLocation();
        if (this.viewedArea(player) || !player.getSession().isTileInScene(at.getX(), at.getY(), at.getZ())) return;
        const standing = MapObjects.get(object.getId(), at.clone(), null);
        if (!standing) return;
        if (active) {
            player.getPacketSender().sendObjectRemoval(standing);
            this.shownObjects.get(player)?.delete(key);
            this.missedRemovals.get(player)?.delete(key);
        } else this.sendShown(player, standing);
    }

    /** Only subtract clipping for suppressed locs that actually stand in the world. */
    public static hiddenMapObjectsFor(player: Player): GameObject[] {
        const hidden = ObjectManager.hiddenFor.get(player);
        const suppressed = this.suppressed.get(player);
        if ((!hidden?.size && !suppressed?.size) || ObjectManager.viewedArea(player)) return [];
        const result = hidden ? [...hidden.values()] : [];
        for (const object of suppressed?.values() ?? []) {
            const standing = MapObjects.get(object.getId(), object.getLocation().clone(), null);
            if (standing) result.push(standing);
        }
        return result;
    }

    /** The objects shown to this player alone (an owner's), in the area their client views. */
    public static ownedObjectsShownTo(player: Player): GameObject[] {
        const owned = MapObjects.ownerObjectsOf(player);
        if (owned.length === 0) return owned;
        const viewed = ObjectManager.viewedArea(player);
        return owned.filter((object) => (object.getPrivateArea() ?? null) === viewed);
    }

    /** Undo hideMapObjectFor: the player sees the map object again. */
    public static showMapObjectFor(player: Player, id: number, location: Location, source = "default"): void {
        const hidden = ObjectManager.hiddenFor.get(player);
        if (!hidden) return;
        const base = MapObjects.get(id, location.clone(), null);
        if (!base) return;
        const key = ObjectManager.shownKey(base);
        const owners = this.hideSources.get(player)?.get(key);
        owners?.delete(source);
        if (owners?.size) return;
        this.hideSources.get(player)?.delete(key);
        if (hidden.delete(key)) {
            player.getPacketSender().sendObject(base);
        }
    }

    /** Removals of objects this player was shown that happened while they were away, in the new scene. */
    private static sendMissedRemovals(player: Player, baseX: number, baseY: number): void {
        const missed = ObjectManager.missedRemovals.get(player);
        if (!missed?.size) return;
        for (const [key, object] of missed) {
            const location = object.getLocation();
            if (location.getX() < baseX || location.getX() >= baseX + this.SCENE_SIZE
                || location.getY() < baseY || location.getY() >= baseY + this.SCENE_SIZE) {
                continue;
            }
            missed.delete(key);
            // A removal also hides the map's own loc there, so put that back instead.
            const standing = MapObjects.getType(location.clone(), object.getType(), null);
            if (standing && !this.suppressedFor(player, standing) && !World.getRemovedObjects().some((removed) => ObjectManager.sameObjectIdentity(removed, standing))) {
                player.getPacketSender().sendObject(standing);
            } else {
                player.getPacketSender().sendObjectRemoval(object);
            }
        }
    }

    private static regionKey(x: number, y: number): string {
        return `${x >> 6},${y >> 6}`;
    }

    private static addToWorld(object: GameObject): void {
        World.getObjects().push(object);
        const location = object.getLocation();
        const tile = ObjectManager.tileKey(location);
        const onTile = ObjectManager.objectsByTile.get(tile);
        if (onTile) onTile.push(object);
        else ObjectManager.objectsByTile.set(tile, [object]);
        const region = ObjectManager.regionKey(location.getX(), location.getY());
        const inRegion = ObjectManager.objectsByRegion.get(region);
        if (inRegion) inRegion.add(object);
        else ObjectManager.objectsByRegion.set(region, new Set([object]));
    }

    private static removeFromWorld(object: GameObject): void {
        const objects = World.getObjects();
        const index = objects.indexOf(object);
        if (index >= 0) objects.splice(index, 1);
        const location = object.getLocation();
        const tile = ObjectManager.tileKey(location);
        const onTile = ObjectManager.objectsByTile.get(tile);
        if (onTile) {
            const at = onTile.indexOf(object);
            if (at >= 0) onTile.splice(at, 1);
            if (onTile.length === 0) ObjectManager.objectsByTile.delete(tile);
        }
        const region = ObjectManager.regionKey(location.getX(), location.getY());
        const inRegion = ObjectManager.objectsByRegion.get(region);
        if (inRegion) {
            inRegion.delete(object);
            if (inRegion.size === 0) ObjectManager.objectsByRegion.delete(region);
        }
    }

    /** The runtime objects registered in one 64x64 region (all planes, any private area). */
    public static objectsInRegion(regionX: number, regionY: number): readonly GameObject[] {
        const objects = ObjectManager.objectsByRegion.get(`${regionX},${regionY}`);
        return objects ? [...objects] : ObjectManager.NONE;
    }

    /**
     * Takes out every object a plugin registered, as the server shuts down: plugins never
     * reload, so nothing else would. A stand-in for a map object (a door closed again) stays.
     */
    public static removePluginObjects(): number {
        let removed = 0;
        for (const object of [...World.getObjects()]) {
            if (!object.getSpawnedBy() || object.isBaseMap()) continue;
            ObjectManager.deregister(object, true);
            removed++;
        }
        return removed;
    }

    /** The runtime objects registered on a tile (any private area). */
    public static objectsAt(location: Location): readonly GameObject[] {
        return ObjectManager.objectsByTile.get(ObjectManager.tileKey(location)) ?? ObjectManager.NONE;
    }

    private static sameObjectIdentity(a: GameObject, b: GameObject): boolean {
        return a.getId() === b.getId()
            && a.getType() === b.getType()
            && a.getFace() === b.getFace()
            && a.getPrivateArea() === b.getPrivateArea()
            && a.getOwner() === b.getOwner()
            && a.getLocation().equals(b.getLocation());
    }

    private static matchesBaseMapObject(object: GameObject): boolean {
        if (!object.getPrivateArea()) {
            return false;
        }
        const base = MapObjects.get(object.getId(), object.getLocation().clone(), null);
        return base != null
            && base.getType() === object.getType()
            && base.getFace() === object.getFace();
    }

    /** The area whose objects a player sees: the main world for someone on a boat deck. */
    public static viewedArea(player: Player): PrivateArea | null {
        const area = player.getPrivateArea();
        return area?.countsAsMainWorld() ? null : area;
    }

    public static onRegionChange(player: Player, baseX: number, baseY: number) {
        const viewedArea = this.viewedArea(player);
        if (!viewedArea) {
            this.sendMissedRemovals(player, baseX, baseY);
            NativeClientMap.show(player, baseX, baseY);
        }
        // Region sync should only target the requesting player.
        // Broadcasting every object spawn globally here causes redundant updates.
        // Apply base-map removals before additions, including replacements with a different shape.
        // Every plane: the scene holds all four, and the packets carry their own level, so a
        // change upstairs (or below) must not reappear when the scene is rebuilt.
        for (const object of World.getRemovedObjects()) {
            if (!object) {
                continue;
            }
            if (this.suppressedFor(player, object) || !SceneView.objectVisible(player, object, viewedArea === object.getPrivateArea())) {
                continue;
            }
            const location = object.getLocation();
            if (location.getX() < baseX || location.getX() >= baseX + this.SCENE_SIZE
                || location.getY() < baseY || location.getY() >= baseY + this.SCENE_SIZE) {
                continue;
            }
            player.getPacketSender().sendObjectRemoval(object);
        }

        for (const object of ObjectManager.hiddenFor.get(player)?.values() ?? []) {
            const location = object.getLocation();
            if (location.getX() < baseX || location.getX() >= baseX + this.SCENE_SIZE
                || location.getY() < baseY || location.getY() >= baseY + this.SCENE_SIZE) {
                continue;
            }
            player.getPacketSender().sendObjectRemoval(object);
        }

        // Only the regions the scene covers, not every runtime object in the world.
        for (let regionX = baseX >> 6; regionX <= (baseX + this.SCENE_SIZE - 1) >> 6; regionX++) {
            for (let regionY = baseY >> 6; regionY <= (baseY + this.SCENE_SIZE - 1) >> 6; regionY++) {
                for (const object of ObjectManager.objectsByRegion.get(`${regionX},${regionY}`) ?? []) {
                    if (object.getOwner() && object.getOwner() !== player) {
                        continue;
                    }
                    if (this.suppressedFor(player, object) || !SceneView.objectVisible(player, object, viewedArea === object.getPrivateArea())) {
                        continue;
                    }
                    if (this.matchesBaseMapObject(object)) {
                        continue;
                    }
                    const location = object.getLocation();
                    if (location.getX() < baseX || location.getX() >= baseX + this.SCENE_SIZE
                        || location.getY() < baseY || location.getY() >= baseY + this.SCENE_SIZE) {
                        continue;
                    }
                    this.sendShown(player, object);
                }
            }
        }
        for (const object of MapObjects.ownerObjectsInScene(player, baseX, baseY, this.SCENE_SIZE)) {
            if (SceneView.objectVisible(player, object, true)) player.getPacketSender().sendObject(object);
        }
    }

    public static register(object: GameObject, playerUpdate: boolean) {
        if (object.getSpawnedBy() === null) object.setSpawnedBy(PluginContext.current());
        // A template-map instance's own loc put back (a respawn) is found in its scene again.
        object.getPrivateArea()?.restoreTemplateObject(object);
        // Check for matching object on this tile.
        for (const o of [...ObjectManager.objectsAt(object.getLocation())]) {
            if (o.getType() === object.getType() && object.getPrivateArea() == o.getPrivateArea()
                && object.getOwner() === o.getOwner()) {
                // Replacing a solid loc with an empty form must clear its old clipping too.
                if (playerUpdate) ObjectManager.takeClippingOut(o, () => MapObjects.remove(o));
                if (o !== object) o.getPrivateArea()?.detach(o);
                ObjectManager.removeFromWorld(o);
            }
        }

        // Put back exactly as the map had it (a door closed again, from Doors' snapshot copy).
        for (let index = World.getRemovedObjects().length - 1; index >= 0; index--) {
            const removed = World.getRemovedObjects()[index];
            if (removed.getType() !== object.getType()) {
                continue;
            }
            if (!removed.getLocation().equals(object.getLocation())) {
                continue;
            }
            if (removed.getPrivateArea() !== object.getPrivateArea()) {
                continue;
            }
            ObjectManager.takeClippingOut(removed, () => RegionManager.removeObjectClipping(removed));
            // A fresh scene still needs to remove the cached loc before adding a different shared loc.
            if (!removed.getPrivateArea() && !ObjectManager.sameObjectIdentity(removed, object)) {
                continue;
            }
            // The map's own wall stays gone from an instance that puts another in its place (a gate, then a damaged one).
            const anotherWall = removed.getType() <= 3 && !ObjectManager.sameObjectIdentity(removed, object)
                && ObjectManager.matchesBaseMapObject(removed);
            if (!anotherWall) World.getRemovedObjects().splice(index, 1);
            // It takes a removed map object's place (a door closed again): removing it later must
            // hide that spot on scene reloads, as for the original.
            object.markBaseMap();
        }

        // Original map objects need no replay when they respawn. Snapshot copies (doors)
        // must replay their restored state to clients that cached the open door while away.
        if (!object.isMapOriginal() || object.getPrivateArea()) {
            ObjectManager.addToWorld(object);
        }
        if (playerUpdate) {
            ObjectManager.perform(object, OperationType.SPAWN);
        }
    }
    /**
     * Swaps one loc for another in the same tile and shape slot (a lever pulled down and back up),
     * as live sends it: one loc_add_change to the players who see the tile, no removal first. The
     * outgoing loc leaves MapObjects (its clipping and later lookups) as a despawn would, and a
     * player it was shown to who is away now (out of the scene, or inside a private area, which is
     * sent nothing of the main world) gets it put right when they come back.
     */
    public static replaceInPlace(outgoing: GameObject, incoming: GameObject): void {
        ObjectManager.deregister(outgoing, false);
        MapObjects.remove(outgoing);
        if (!outgoing.getPrivateArea()) {
            const location = outgoing.getLocation();
            World.forEachNetworkPlayer((player) => {
                if (outgoing.getOwner() && outgoing.getOwner() !== player) return;
                if (this.viewedArea(player) != null
                    || !player.getSession().isTileInScene(location.getX(), location.getY(), location.getZ())) {
                    this.recordMissedRemoval(player, outgoing);
                }
            });
        }
        ObjectManager.register(incoming, true);
    }

    /** True for a map object, or a copy of one (Doors rebuild theirs from a snapshot). */
    private static standsForMapObject(object: GameObject): boolean {
        if (object.isBaseMap()) {
            return true;
        }
        const placed = MapObjects.get(object.getId(), object.getLocation().clone(), null);
        return placed != null && placed.isBaseMap() && placed.getType() === object.getType();
    }

    /** A wall the map (or an instance's template) does not have there, such as an open door leaf. */
    private static isSpawnedWall(object: GameObject): boolean {
        if (object.getType() > 3 || object.getOwner()) return false;
        // An instance marks whatever takes a removed loc's tile as the map's (register), an open leaf included.
        if (object.isBaseMap() && !object.getPrivateArea()) return false;
        const at = object.getLocation();
        const map = MapObjects.mapObjects.get(MapObjects.getHash(at.getX(), at.getY(), at.getZ()))?.filter((loc) => loc.isBaseMap());
        // The face too: a door that keeps its id when it opens turns on its own tile.
        return ![...(map ?? []), ...(object.getPrivateArea()?.getTemplateObjects(at) ?? [])].some((loc) =>
            loc.getId() === object.getId() && loc.getType() === object.getType() && loc.getFace() === object.getFace());
    }

    /** Runs `remove`, which takes an object's clipping out; a spawned wall leaves the walls beside it as they were. */
    private static takeClippingOut(object: GameObject, remove: () => void, spawnedWall = ObjectManager.isSpawnedWall(object)): void {
        if (spawnedWall) RegionManager.keepWallsStanding(object, remove);
        else remove();
    }

    public static deregister(object: GameObject, playerUpdate: boolean) {
        // Both before the despawn takes it out of MapObjects.
        const spawnedWall = playerUpdate && ObjectManager.isSpawnedWall(object);
        const mapObject = object.getPrivateArea() != null || ObjectManager.standsForMapObject(object);
        for (const existing of [...ObjectManager.objectsAt(object.getLocation())]) {
            if (ObjectManager.sameObjectIdentity(existing, object)) {
                existing.getPrivateArea()?.detach(existing);
                ObjectManager.removeFromWorld(existing);
            }
        }
        object.getPrivateArea()?.detach(object);
        // A template-map instance's own loc (the scene's copy) must not be found there any more.
        object.getPrivateArea()?.removeTemplateObject(object);

        if (playerUpdate) {
            const despawn = () => ObjectManager.perform(object, OperationType.DESPAWN);
            ObjectManager.takeClippingOut(object, despawn, spawnedWall);
        }

        // Only map objects have to stay hidden when a scene reloads. Runtime objects (fires,
        // traps, temporary locs) used to pile up here for good: every scene load re-sent their
        // removals and every register/deregister scanned them all.
        // A destroyed instance's objects are left out too: nobody loads that scene again, and destroy()
        // has already cleared its entries, so one added now would keep the scene and its player for good.
        if (!mapObject || object.getPrivateArea()?.isDestroyed()) {
            return;
        }
        const alreadyMarkedRemoved = World.getRemovedObjects().some((removed) =>
            ObjectManager.sameObjectIdentity(removed, object)
        );
        if (!alreadyMarkedRemoved) {
            World.getRemovedObjects().push(object);
        }
    }

    /**
     * Performs the given OperationType on the given GameObject.
     * Used for spawning and despawning objects. If the object has an owner, it will
     * only be spawned for them. Otherwise, it will act as global.
     *
     * @param object
     * @param type
     */
    public static perform(object: GameObject, type: OperationType) {
        if (object.getId() == -1) {
            type = OperationType.DESPAWN;
        }
        /**
         * We add/remove to/from mapobjects aswell. This is because the server handles
         * clipping via the map objects and also checks for cheatclients via them.
         */
        switch (type) {
            case OperationType.SPAWN:
                MapObjects.add(object);
                break;
            case OperationType.DESPAWN:
                MapObjects.remove(object);
                break;
        }

        /**
         * Send the object to nearby players.
         */
        switch (type) {
            case OperationType.SPAWN:
            case OperationType.DESPAWN:
                World.forEachNetworkPlayer((player) => {
                    if (object.getOwner() && object.getOwner() !== player) return;
                    if (this.suppressedFor(player, object)) return;
                    if (!SceneView.objectVisible(player, object, this.viewedArea(player) === object.getPrivateArea())) {
                        // Inside a private area when a main-world loc it was shown goes: put right on return.
                        if (type == OperationType.DESPAWN && !object.getPrivateArea()) this.recordMissedRemoval(player, object);
                        return;
                    }
                    const location = object.getLocation();
                    if (!object.getPrivateArea() && !player.getSession().isTileInScene(
                        location.getX(), location.getY(), location.getZ()
                    )) {
                        if (type == OperationType.DESPAWN) this.recordMissedRemoval(player, object);
                        return;
                    }
                    if (type == OperationType.SPAWN) {
                        this.sendShown(player, object);
                    } else {
                        player.getPacketSender().sendObjectRemoval(object);
                        if (!object.getPrivateArea()) {
                            const key = this.shownKey(object);
                            this.shownObjects.get(player)?.delete(key);
                            this.missedRemovals.get(player)?.delete(key);
                        }
                    }
                });
                break;
        }
    }

    /**
     * Checks if a GameObject exists at the given location.
     *
     * @param position
     * @return
     */

    private static recordMissedRemoval(player: Player, object: GameObject): void {
        const key = ObjectManager.shownKey(object);
        const shown = ObjectManager.shownObjects.get(player);
        const sent = shown?.get(key);
        if (!sent || !ObjectManager.sameObjectIdentity(sent, object)) return;
        shown!.delete(key);
        ObjectManager.playerMap(ObjectManager.missedRemovals, player).set(key, object);
    }

    public static exists(id: number, position: Location): boolean {
        // As before: any runtime object on the tile counts, whatever its id.
        return ObjectManager.objectsAt(position).length > 0;
    }

    public static existsLocation(position: Location): boolean {
        return ObjectManager.objectsAt(position).length > 0;
    }
}

export enum OperationType {
    SPAWN, DESPAWN
}
