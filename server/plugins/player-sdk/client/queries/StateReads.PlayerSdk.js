"use strict";

// PlayerSDK methods of the `queries` group: State reads.
// Installed on PlayerSDK.prototype by Sdk.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { ACCOUNT_MODES, FINE_UNITS_PER_TILE, GIM_CLAN_TYPE, SAILING_MOORED, SAILING_MOVE_MODE_VARBIT, SAILING_ROLE_CAPTAIN, SAILING_ROLE_VARBIT, SeaRoutes, Travel, clientEquipment, planRoute, track, travelFor } = require("../../Sdk.PlayerSdk").shared;

class PlayerSDKStateReads {
  // ---------------------------------------------------------------------------------------
  // State reads
  // ---------------------------------------------------------------------------------------


  /**
   * The Group Ironman group as its tab draws it (clan type 1): `{ name, leader, size, prestige, lives, members: [{ name, leader,
   * online, world, prestige }] }`, or null outside a group. online/world from the clan channel; a member's prestige star is extra-info
   * bit 28; size, group prestige and Hardcore lives are clan settings 37, 39 and 41 (gim_sidepanel's scripts).
   */
  getGroup() {
    const clan = this.getClan(GIM_CLAN_TYPE);
    if (!clan || !clan.members.length) return null;
    const online = new Map((clan.channel?.users ?? []).map((user) => [user.name.toLowerCase(), user.world]));
    return {
      name: clan.name, leader: clan.owner, size: clan.vars[37] ?? clan.members.length, prestige: clan.vars[39] === 1, lives: clan.vars[41] ?? 0,
      members: clan.members.map((member) => ({
        name: member.name, leader: member.name === clan.owner, online: online.has(member.name.toLowerCase()),
        world: online.get(member.name.toLowerCase()) ?? null, prestige: (member.extraInfo & (1 << 28)) !== 0,
      })),
    };
  }

  /**
   * The account type the client shows (the ironman varbit): "none", "ironman", "ultimate", "hardcore", "group",
   * "group-hardcore" or "group-unranked"; null when the cache does not name the varbit.
   */
  accountMode() {
    const varbit = this.data.cache.varbit("ironman");
    if (varbit == null) return null;
    return ACCOUNT_MODES[this.getVarbit(varbit)] ?? "none";
  }

  /**
   * The quest list and its overviews: `{ name, state, members, difficulty, requirements, startNpc, start }` per quest. `state` is
   * "not_started", "in_progress" or "complete" (the quest's var as sent, against the cache row's states); `requirements`
   * (`skills` by name, `quests` by name, `questPoints`, `combat`) is in `unmetRequirements`' shape; `start` is the overview's
   * "Show on Map" point. `query`: `name` (one quest), `state` (only quests in it).
   */
  questStates(query = {}) {
    return require("../../ClientQuests.PlayerSdk").questStates(this.core, track(this.player(), this.core.World).widgets.vars, query);
  }

  /** The quest points the quest tab shows (varp 101). */
  questPoints() {
    return require("../../ClientQuests.PlayerSdk").questPoints(track(this.player(), this.core.World).widgets.vars);
  }

  /**
   * The achievement diary tab, per diary tier: `{ diary, name, tier, done, total, complete, claimed, tasks }`. `done` is how many
   * of the tier's tasks are done, as sent (the client is not told which); `tasks` are the journal's texts. `query`: `diary`
   * ("varrock"), `tier` ("easy").
   */
  diaryStates(query = {}) {
    return require("../../ClientQuests.PlayerSdk").diaryStates(track(this.player(), this.core.World).widgets.vars, query);
  }

  /**
   * The Group Ironman group storage while it is open (interface shared_bank): its items as the client draws them, from inventory
   * inv_group_temp, `[{ slot, id, name, count }]`; null when it is not open.
   */
  getGroupStorage() {
    const main = this.data.cache.interface("shared_bank");
    const inv = this.data.cache.inv("inv_group_temp");
    if (main == null || inv == null || !this.isInterfaceOpen(main)) return null;
    return this.getWidgetItems(inv).map(({ slot, id, name, amount }) => ({ slot, id, name, count: amount }));
  }

  /** Boats and other world entities the client draws. */
  getWorldEntities() {
    // The boats the client was sent (WORLDENTITY_INFO, REBUILD_WORLDENTITY), the one it stands on first. Its own boat's sails and its
    // role on board are its sailing panel's varbits; another boat's sails and heading are what the client sees: where it points.
    const p = this.player();
    const view = track(p, this.core.World);
    const scene = require("../../ClientScene.PlayerSdk");
    const me = scene.clientScene(this.core, p).self;
    const aboard = me ? scene.boatAt(view.scene, me.x, me.y) : null;
    const varbit = (id) => require("../../ClientView.PlayerSdk").varbitOf(view.widgets.vars, id, this.core.CacheDefinitions);
    const root = me ? (me.boat ?? me) : null;
    const tileOf = (boat) => ({ x: Math.floor(boat.fineX / 128), y: Math.floor(boat.fineY / 128) });
    const distance = (boat) => (root ? Math.max(Math.abs(tileOf(boat).x - root.x), Math.abs(tileOf(boat).y - root.y)) : 0);
    return [...view.scene.boats.values()]
      .filter((boat) => boat.fineX !== undefined)
      .sort((a, b) => (a === aboard ? -1 : b === aboard ? 1 : distance(a) - distance(b)))
      .map((boat) => {
        const own = boat === aboard;
        const mode = own ? varbit(SAILING_MOVE_MODE_VARBIT) : null;
        return {
          entityIndex: boat.entityIndex, configId: boat.configId, ...tileOf(boat), z: 0,
          sizeX: boat.sizeX, sizeZ: boat.sizeZ, fineX: boat.fineX, fineY: boat.fineY, angle: boat.orientation, heading: boat.orientation,
          moveMode: mode === null ? null : mode === SAILING_MOORED ? 0 : mode, aboard: own,
          owner: own && varbit(SAILING_ROLE_VARBIT) === SAILING_ROLE_CAPTAIN,
        };
      });
  }

  /** The selected attack style: its combat-tab button (slot) and fight type name. */
  getCombatStyle() {
    const p = this.player();
    const view = track(p, this.core.World);
    const weapon = clientEquipment(p, this.core.World)[this.core.Equipment.WEAPON_SLOT]?.id ?? -1;
    const weaponInterface = (weapon > 0 ? this.core.ItemDefinition.forId(weapon) : null)?.getWeaponInterface?.() ?? this.core.WeaponInterfaces.UNARMED;
    const fightType = Object.values(weaponInterface.getFightType?.() ?? {})[view.widgets.vars.varps[43] ?? 0] ?? null; // varp 43 is the chosen style
    const name = Object.entries(this.core.FightType ?? {}).find(([, value]) => value === fightType)?.[0] ?? null;
    return { slot: fightType?.getChildId?.() ?? null, name };
  }

  /**
   * The walking route to a tile on this plane, without walking it: `{ result, from, destination,
   * tiles, waypoints }` from the long-route planner. A waypoint through a closed door or gate
   * carries `door: true` and the `doors` there; doors are never opened.
   */
  findPath(x, y, { exact = false } = {}) {
    const p = this.player();
    const from = this._here();
    const destination = { x, y, z: from.z };
    const doors = new Map();
    const doorsAt = (dx, dy, dz) => {
      const key = `${dx},${dy},${dz}`;
      if (!doors.has(key)) doors.set(key, this.isDoorTemporarilyBlocked(dx, dy, dz) ? [] : this._doorsAt(p, dx, dy, dz));
      return doors.get(key);
    };
    const plan = planRoute({
      from, to: { x, y },
      ...(exact ? { goalReach: 0, exactOnly: true } : {}),
      getFlag: require("../../ClientCollision.PlayerSdk").flagsFor(p, this.core), // the client's map: its scene's, the cache's beyond
      isDoor: (dx, dy, dz) => doorsAt(dx, dy, dz).length > 0,
    });
    if (!plan) return { result: "no-route", from, destination, waypoints: [] };
    const waypoints = plan.waypoints.map((point, index, points) => {
      if (!point.door) return point;
      const before = points[index - 1] ?? from;
      return { ...point, doors: [...doorsAt(point.x, point.y, point.z), ...doorsAt(before.x, before.y, before.z)] };
    });
    return { result: "planned", from, destination, tiles: plan.tiles, waypoints };
  }

  /** findPath in rs-sdk's shape: `{ success, waypoints: [{ x, z, level }], reachedDestination }`, z being y. */
  async sendFindPath(x, y, maxWaypoints = 500) {
    const route = this.findPath(x, y);
    if (route.result !== "planned") return { success: false, waypoints: [], error: `No route to (${x}, ${y})` };
    const last = route.waypoints.at(-1);
    return {
      success: true,
      waypoints: route.waypoints.slice(0, maxWaypoints).map((point) => ({ x: point.x, z: point.y, level: point.z })),
      reachedDestination: !!last && Math.max(Math.abs(last.x - x), Math.abs(last.y - y)) <= 1,
    };
  }

  /**
   * The requirements this player does not meet, as readable reasons (`[]`: it meets them all), checked as planTravel checks a
   * transport's: from what the client was sent (its skill levels, what it carries and wears, the quest list's and the diary
   * tab's variables). `requirement`: `{ skills, items, quests, varbits, varps }`, each in the transports' own format (`skills:
   * "40 Agility; 30 Thieving"`, `items: "1925=1|ROPE=1"`, `quests: "Dragon Slayer I"`, `varbits: "4560>2"`), or friendlier:
   * `skills: { agility: 40 }`, `quests: ["Dragon Slayer I"]`, `items: [{ id: 954, count: 1 }]` (all of them).
   */
  unmetRequirements(requirement = {}) {
    const list = (value, map) => (Array.isArray(value) ? value.map(map) : value && typeof value === "object" ? Object.entries(value).map(map) : [String(value ?? "")]).join(";");
    const req = {
      skills: typeof requirement.skills === "string" ? requirement.skills : list(requirement.skills, ([name, level]) => `${level} ${name}`),
      quests: typeof requirement.quests === "string" ? requirement.quests : list(requirement.quests, (name) => name),
      items: typeof requirement.items === "string" ? requirement.items
        : (requirement.items ?? []).map((item) => `${item.id}=${item.count ?? 1}`).join("&"),
      varbits: [requirement.varbits ?? []].flat().join(";"),
      varps: [requirement.varps ?? []].flat().join(";"),
    };
    return travelFor(this.core).unmet(this.player(), req, Travel.itemGroupsOf());
  }

  /**
   * A route to (x, y, z) the way a player goes anywhere on the main map: walking on every floor,
   * joined by the live game's doors, stairs, ladders, shortcuts, boats and other transports
   * (plugins/player-sdk/Travel.PlayerSdk.js), using only those whose requirements (skills, items, quests,
   * varbits) this player meets. `{ result: "planned", legs: [{ kind: "walk", tiles } | { kind:
   * "transport", transport, arrive }], cost }`; `{ result: "needs-requirements", needs }` when only
   * transports this player can't use lead there; `{ result: "no-route" }`. `avoid` lists transport
   * keys (from a leg's `key`) to route around. `maxExpansions` bounds each search (a quick "is it near" check): a search it stops is
   * `{ result: "no-route", reason: "search-limit" }`, not remembered. actions.planRoute is the same plan spread over game ticks. `reach` (0 to 10
   * tiles) ends the route that close to (x, y), as a player stands across a bank booth or a counter from the NPC behind it: a route to a
   * tile no one can stand on (a banker, a booth) is then one search that arrives, not a search of the whole map that never does. Default:
   * within 1 tile; `exact` means 0.
   */
  planTravel(x, y, z, options = {}) {
    return Travel.drive(this._planning(x, y, z, options));
  }

  /**
   * A route over open water from the boat this player is aboard to within `tolerance` tiles of (x, y), the whole hull
   * kept off the land (a wider berth first, a narrower one where a channel needs it; SeaRoutes.PlayerSdk.js):
   * `{ result: "planned", waypoints: [{ x, y }], length, clearance }`, `{ result: "no-route", reason }` or
   * `{ result: "not-aboard" }`. actions.sailTo steers along it.
   */
  planSail(x, y, { tolerance = 2 } = {}) {
    // The boat the client stands on (its world entity), its hull the boat type's (static deck data), the sea the map's.
    const { BoatManager } = this.core;
    const boat = this.getWorldEntities().find((entity) => entity.aboard);
    if (!boat) return { result: "not-aboard" };
    const from = { x: Math.floor(boat.fineX / FINE_UNITS_PER_TILE), y: Math.floor(boat.fineY / FINE_UNITS_PER_TILE) };
    const hull = require("../../ClientScene.PlayerSdk").deckOf(boat.configId)?.hull;
    return SeaRoutes.planSail((tx, ty) => BoatManager.isSailable(tx, ty, boat.z), from, { x, y }, { hull, tolerance });
  }

  /** Whether walkTo is avoiding the door on this tile (one that would not open). */
  isDoorTemporarilyBlocked(x, y, z) {
    const until = this.blockedDoors.get(`${x},${y},${z}`);
    return until !== undefined && until > this.tick();
  }
}

module.exports = PlayerSDKStateReads;
