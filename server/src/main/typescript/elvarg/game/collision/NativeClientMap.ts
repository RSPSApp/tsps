import { CacheMaps } from "../cache/CacheMaps";
import { ObjectDefinition } from "../definition/ObjectDefinition";
import { GameObject } from "../entity/impl/object/GameObject";
import { ObjectManager } from "../entity/impl/object/ObjectManager";
import type { Player } from "../entity/impl/player/Player";
import { Location } from "../model/Location";
import { World } from "../World";
import { NATIVE_CLIENT_ATTRIBUTE } from "../../net/protocol/ClientProtocol";
import { Buffer } from "./Buffer";
import { MapRegionReplacementManager } from "./MapRegionReplacementManager";

const FLOOR_DECORATION = 22;
const SCENE_SIZE = 104;

/** One place in a client's scene: a tile holds one wall, one wall decoration, one centrepiece and one floor decoration. */
type Change = { native: GameObject | null; replaced: GameObject | null };
type SquareChanges = { objectData: Uint8Array; changes: Change[] };

/**
 * What an official client (behind runelite-gateway/) is shown of a replaced map square. It can't load the replacement and
 * keeps its cache's own objects, so its clicks would name objects this server no longer has there, and new ones would
 * block it unseen. It does take loc changes, so it gets the replacement's objects as those. The ground itself stays the
 * cache's, and so does floor decoration that neither blocks nor can be clicked: a snowy square has over a thousand.
 */
export class NativeClientMap {
  private static readonly squares = new Map<number, SquareChanges>();

  /** Part of a scene load: what the replaced squares in the scene change. Spawned and removed objects go on top. */
  public static show(player: Player, baseX: number, baseY: number): void {
    if (player.getAttribute(NATIVE_CLIENT_ATTRIBUTE) !== true) return;
    for (const regionId of MapRegionReplacementManager.getRegionIds()) {
      if (!NativeClientMap.touches(regionId, baseX, baseY)) continue;
      for (const { native, replaced } of NativeClientMap.changesIn(regionId)) {
        NativeClientMap.send(player, replaced, native, baseX, baseY);
      }
    }
  }

  /** A square was replaced or given back: players already looking at it see the change now. */
  public static refresh(regionId: number): void {
    const before = NativeClientMap.squares.get(regionId)?.changes ?? [];
    NativeClientMap.squares.delete(regionId);
    for (const player of World.getPlayers()) {
      if (!player || !World.isPlayerSessionConnected(player)) continue;
      try {
        if (player.getAttribute(NATIVE_CLIENT_ATTRIBUTE) !== true) continue;
        const base = player.getSession().getReplayedSceneBase();
        if (!base || ObjectManager.viewedArea(player) || !NativeClientMap.touches(regionId, base.x, base.y)) continue;
        for (const { native, replaced } of before) NativeClientMap.send(player, native, replaced, base.x, base.y);
        ObjectManager.onRegionChange(player, base.x, base.y);
      } catch (error) {
        // One client that can't be reached stops neither the others nor the square's reload.
        console.error(`[collision] could not send region ${regionId}'s objects to a player`, error);
      }
    }
  }

  /** Every place whose objects differ between the cache's square and the one installed over it. */
  private static changesIn(regionId: number): readonly Change[] {
    const objectData = MapRegionReplacementManager.getReplacementMapData(regionId)?.objectData;
    if (!objectData) return []; // terrain only
    const known = NativeClientMap.squares.get(regionId);
    if (known?.objectData === objectData) return known.changes;
    // Unpacking the cache's square takes milliseconds, so only once. A square it doesn't have has nothing to change.
    const cached = CacheMaps.getRegion(regionId)?.objectData;
    const places = new Map<string, { native: GameObject[]; replaced: GameObject[] }>();
    const collect = (data: Uint8Array, side: "native" | "replaced") => {
      for (const object of NativeClientMap.objectsOf(regionId, data)) {
        const { x, y, z } = object.getLocation();
        const key = `${x},${y},${z},${NativeClientMap.layerOf(object.getType())}`;
        let place = places.get(key);
        if (!place) places.set(key, place = { native: [], replaced: [] });
        place[side].push(object);
      }
    };
    if (cached) {
      collect(cached, "native");
      collect(objectData, "replaced");
    }
    const changes: Change[] = [];
    for (const { native, replaced } of places.values()) {
      if (native.length === replaced.length && native.every((object, at) => NativeClientMap.same(object, replaced[at]))) continue;
      if (![...native, ...replaced].some(NativeClientMap.matters)) continue;
      const change = { native: NativeClientMap.only(native), replaced: NativeClientMap.only(replaced) };
      if (change.native && change.replaced && NativeClientMap.same(change.native, change.replaced)) continue;
      changes.push(change);
    }
    NativeClientMap.squares.set(regionId, { objectData, changes });
    return changes;
  }

  /**
   * The one object of a place that a loc change can show. A map can stack several there, as the snowy bushes on Varrock's
   * STASH units do: the one with options wins, or it could not be clicked any more.
   */
  private static only(objects: GameObject[]): GameObject | null {
    const clickable = objects.filter(object => ObjectDefinition.forId(object.getId())?.getInteractions());
    return clickable.at(-1) ?? objects.at(-1) ?? null;
  }

  private static same(a: GameObject, b: GameObject): boolean {
    return a.getId() === b.getId() && a.getType() === b.getType() && a.getFace() === b.getFace();
  }

  private static matters(object: GameObject): boolean {
    if (object.getType() !== FLOOR_DECORATION) return true;
    const definition = ObjectDefinition.forId(object.getId());
    return !!definition && (definition.isClippedDecoration() || definition.getInteractions() !== null);
  }

  /** The client's own loc layers: walls, wall decorations, centrepieces (roofs too) and floor decoration. */
  private static layerOf(shape: number): number {
    return shape <= 3 ? 0 : shape <= 8 ? 1 : shape < FLOOR_DECORATION ? 2 : 3;
  }

  /** A square's object data, on the planes the client has them (the server moves bridges down one). */
  private static objectsOf(regionId: number, data: Uint8Array): GameObject[] {
    const baseX = (regionId >> 8) * 64, baseY = (regionId & 0xff) * 64;
    const stream = new Buffer(data), objects: GameObject[] = [];
    let id = -1, step: number;
    while ((step = stream.readSmart()) !== 0) {
      id += step;
      let position = 0, move: number;
      while ((move = stream.getUSmart()) !== 0) {
        position += move - 1;
        const placement = stream.readUnsignedByte();
        const at = new Location(baseX + ((position >> 6) & 0x3f), baseY + (position & 0x3f), position >> 12);
        objects.push(new GameObject(id, at, placement >> 2, placement & 0x3, null as any));
      }
    }
    return objects;
  }

  /** `shown` takes the place of `gone`; with nothing to show, `gone` is taken away. */
  private static send(player: Player, shown: GameObject | null, gone: GameObject | null, baseX: number, baseY: number): void {
    const { x, y } = (shown ?? gone)!.getLocation();
    if (x < baseX || x >= baseX + SCENE_SIZE || y < baseY || y >= baseY + SCENE_SIZE) return;
    if (shown) player.getPacketSender().sendObject(shown);
    else player.getPacketSender().sendObjectRemoval(gone);
  }

  private static touches(regionId: number, baseX: number, baseY: number): boolean {
    const x = (regionId >> 8) * 64, y = (regionId & 0xff) * 64;
    return x < baseX + SCENE_SIZE && x + 64 > baseX && y < baseY + SCENE_SIZE && y + 64 > baseY;
  }
}
