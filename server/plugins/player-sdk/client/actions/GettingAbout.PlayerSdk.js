"use strict";

// The `actions` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Getting about

const { CHARACTER_DESIGN_GROUP, DISPLAY_NAME, FINE_UNITS_PER_TILE, HEADING_ANGLE, PLAN_ACTIVE, PLAN_SLICE, PLAN_TURN_MS, SAIL_CHECK_TICKS, SAIL_MAX_REPLANS, SAIL_REACHED_TILES, SAIL_REPLAN_TICKS, SAIL_STALL_TICKS, aimAlong, chebyshev, fail, headingToward, ok, runPlanning } = require("../../runtime/PlayerActions.PlayerSdk").shared;
const { travelFor } = require("../../runtime/Sdk.PlayerSdk").shared;

/** Whether a boat on `here` has come level with `to`, or gone by it, on the leg from `from`. */
const sailedPast = (here, from, to) => (here.x - to.x) * (to.x - from.x) + (here.y - to.y) * (to.y - from.y) >= 0;

// Installed on PlayerActions by PlayerActions.PlayerSdk.js, which holds the class, its state and its shared helpers.
class ActionsActionsGettingAbout {
  /**
   * Walk to a tile, as a player would: on this floor it plans the route, walks it leg by leg, opens
   * closed doors and gates on the way and replans when blocked. On another floor (`z`), or when no
   * walk gets there, it travels: the route joins the walking by the live game's stairs, ladders,
   * shortcuts, boats and other transports this player meets the requirements of (sdk.planTravel),
   * and clicks each. A hole that needs a rope (the Kalphite Lair's two) gets one from the bag. Arrives within `tolerance` tiles, on floor `z` (default: this one). With `teleports`, the route may start with
   * a teleport this player can cast (a spell or home teleport, its levels met and its runes in the bag or from a worn staff; a rune pouch is not counted) when that is quicker; off by default.
   * With `charters`, the route may take a charter ship and pays its fare (200 to 5,200 coins); off by default: when a ship is the only
   * way, the walk fails with `needs_requirements` and names it.
   * With `stopOnQuestion`, a door or gate whose click asks a question (Femi at the Tree Gnome Stronghold's gate) stops the walk with
   * `dialogue`, as a transport's question does: answer it (navigateDialog), then walk on. Off by default: the walk closes it and goes another way.
   * With `until`, a function asked before every click: once it answers true the walk clicks no more and fails with `called_off`. A
   * script that goes on to something else without waiting for its walk needs it, or the two pull the player to and fro.
   */
  async walkTo(x, y, tolerance = 3, { timeoutTicks = 500, run, z, teleports = false, charters = false, stopOnQuestion = false, until } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return fail("bad_args", `walkTo needs numeric coordinates, got (${x}, ${y})`);
    if (z !== undefined && (!Number.isInteger(z) || z < 0 || z > 3)) return fail("bad_args", `walkTo's z is a floor, 0-3, got ${z}`);
    const lastTick = this.sdk.client.read.tick() + timeoutTicks;
    // Called off is out of time at once: every step of the walk compares the tick with its deadline before it clicks.
    const deadline = until ? { valueOf: () => (until() ? -Infinity : lastTick) } : lastTick;
    if (run !== undefined && this.sdk.client.read.getPlayer().running !== run) this.sdk.client.write.setRun(run);
    await this.dismissBlockingUI();
    const walked = await this._walkOrTravel(x, y, z, tolerance, deadline, { teleports, charters, stopOnQuestion });
    return !walked.success && until?.() ? { ...walked, reason: "called_off", message: `The walk to (${x}, ${y}) was called off` } : walked;
  }

  /** walkTo's way: on foot when that gets there on this floor, else by travel. */
  async _walkOrTravel(x, y, z, tolerance, deadline, { teleports, charters, stopOnQuestion }) {
    if (teleports) return this._travel(x, y, z ?? this.sdk.client.read.getPlayer().z, tolerance, deadline, { teleports, charters, stopOnQuestion });
    if (z !== undefined && z !== this.sdk.client.read.getPlayer().z) return this._travel(x, y, z, tolerance, deadline, { charters, stopOnQuestion });
    const walked = await this._walkOnFloor(x, y, tolerance, deadline, { stopOnQuestion });
    if (walked.success || !["cant_reach", "stuck"].includes(walked.reason)) return walked;
    return this._travel(x, y, this.sdk.client.read.getPlayer().z, tolerance, deadline, { charters, stopOnQuestion });
  }

  /**
   * walkTo by travel: sdk.planTravel's route, walked on each floor and its transports clicked. A
   * transport that does not take the player where the route says is routed around.
   */
  /**
   * queries.planTravel(x, y, z, options), the same answer, spread over game ticks: it searches a slice at a time and waits a tick
   * whenever the bots' shared share of this tick is spent, so a long or failing search never stalls the game. Searches take turns,
   * first come first served, PLAN_ACTIVE at a time; one that has used PLAN_TURN_MS without an answer lets short ones past and is finished in order with the other long ones.
   * Use it for any plan whose route may be long or not exist; a script waits for it as for any action.
   */
  async planRoute(x, y, z, options = {}) {
    const Travel = require("../navigation/Travel.PlayerSdk");
    // Planned on a worker thread, a route more than one area long over the travel areas. So is one near by for which its search over the
    // tiles found nothing: that proves nothing, and the map of areas tells whether there is a way.
    const workerPlan = this.sdk[Travel.WORKER_PLAN];
    const far = require("../navigation/TravelAreas.PlayerSdk").farApart(this.sdk.client.read.getPlayer(), { x, y });
    if (typeof workerPlan === "function" && options.coarse !== false) {
      for (const overAreas of far ? [true] : [false, true]) {
        let offloaded = null;
        try { offloaded = await workerPlan.call(this.sdk, x, y, z, { ...options, far: overAreas }); } catch { /* the main thread's sliced search below */ }
        // As after any wait: a script paused or stopped meanwhile goes no further.
        await this.sdk.client.actions.checkpoint();
        if (offloaded) return offloaded;
      }
    }
    const generator = this.sdk[Travel.PLANNING];
    // An SDK without the generator form (a test double) plans at once, still within the tick's share.
    const search = typeof generator === "function" ? generator.call(this.sdk, x, y, z, { ...options, slice: PLAN_SLICE })
      : (function* (sdk) { return sdk.client.queries.planTravel(x, y, z, options); })(this.sdk);
    return runPlanning(this.sdk, search);
  }

  /** Open the nearest closed door or gate (or the one given). */
  async openDoor(target = /door|gate/i) {
    const door = this._loc(target, "Open");
    if (!door) return fail("not_found", "No closed door or gate nearby");
    this.sdk.client.write.interactLoc(door.x, door.y, door.id, "Open");
    await this.sdk.client.actions.waitForSettle(20);
    const still = this.sdk.client.read.getNearbyLoc(door.x, door.y, door.id);
    return still && this._hasOption(still, "Open") ? fail("still_closed", `${door.name} did not open`, { door }) : ok(`Opened ${door.name}`, { door });
  }

  /** Close whatever stands in the way: dialogues are clicked through, modals closed, a tick each, for at most `timeoutTicks`. */
  async dismissBlockingUI({ timeoutTicks = 10 } = {}) {
    for (let i = 0; i < timeoutTicks; i++) {
      const dialog = this.sdk.client.read.getDialog();
      if (dialog && dialog.kind !== "options") {
        this.sdk.client.write.continueDialog();
        await this.sdk.client.actions.waitForTicks(1);
        continue;
      }
      if (dialog || this.sdk.client.read.getPlayer().open === "interface" || this.sdk.client.read.getPrompt()) {
        this.sdk.client.write.closeModal();
        await this.sdk.client.actions.waitForTicks(1);
        continue;
      }
      return;
    }
  }

  /** Close the open interface or dialogue, as its close button or Escape would. */
  async closeInterface() {
    this.sdk.client.write.closeModal();
    await this.sdk.client.actions.waitForTicks(1);
    return ok("Closed");
  }

  /** Make a new character's first steps: keep its own name on the Set display name screen, then accept a random design if the designer is open. */
  async skipTutorial({ randomizeAppearance = true } = {}) {
    if (this.sdk.client.read.isInterfaceOpen(DISPLAY_NAME.GROUP)) {
      const button = (name) => this.sdk.client.read.componentId(name);
      this.sdk.client.write.textDialog(this.sdk.client.read.getPlayer().name);
      this.sdk.client.write.clickComponent(button(DISPLAY_NAME.LOOK_UP));
      await this.sdk.client.actions.waitForTicks(DISPLAY_NAME.ANSWER_TICKS);
      const available = this.sdk.client.read.getVarbit(DISPLAY_NAME.STATUS_VARBIT) === DISPLAY_NAME.AVAILABLE;
      this.sdk.client.write.clickComponent(button(available ? DISPLAY_NAME.SET_NAME : DISPLAY_NAME.SUGGESTION));
      await this.sdk.client.actions.waitForTicks(DISPLAY_NAME.ANSWER_TICKS);
    }
    if (this.sdk.client.read.isInterfaceOpen(CHARACTER_DESIGN_GROUP)) {
      if (randomizeAppearance) this.sdk.client.write.randomizeCharacterDesign();
      await this.sdk.client.actions.waitForTicks(2);
    }
    await this.dismissBlockingUI();
    return ok("Ready to play");
  }

  /**
   * Sail the boat this player is aboard to within `tolerance` tiles of (x, y): the route over open water that keeps the
   * whole hull off the land (sdk.planSail), steered by the helm's 16 headings, planned again when the boat is blown off,
   * blocked or runs aground. The player must be at the helm (`interactLoc(/^Helm$/, "Navigate")`); the first heading
   * starts the boat as the game's own setting says. On arrival it lowers the sails (`stop`, default true). Succeeds
   * with `{ x, y }`, the sea tile reached; fails `not_aboard`, `cant_reach`, `aground` or `timeout`.
   */
  async sailTo(x, y, tolerance = 3, { timeoutTicks = 2000, stop = true } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return fail("bad_args", `sailTo needs numeric coordinates, got (${x}, ${y})`);
    const deadline = this.sdk.client.read.tick() + timeoutTicks;
    const boatNow = () => this.sdk.client.queries.getWorldEntities().find((entity) => entity.aboard) ?? null;
    const tileOf = (boat) => ({ x: Math.floor(boat.fineX / FINE_UNITS_PER_TILE), y: Math.floor(boat.fineY / FINE_UNITS_PER_TILE) });
    let route = null;
    let routeAt = 0;
    let next = 0;
    let replans = 0;
    let lastTile = null;
    let stalledFor = 0;
    for (;;) {
      const boat = boatNow();
      if (!boat) return fail("not_aboard", "Not aboard a boat: board it and take the helm first");
      const here = tileOf(boat);
      if (chebyshev(here, { x, y }) <= tolerance) {
        if (stop) await this.interactLoc(/^Sails$/, "Un-set").catch(() => null);
        return ok(`Sailed to (${here.x}, ${here.y})`, { x: here.x, y: here.y });
      }
      if (this.sdk.client.read.tick() >= deadline) return fail("timeout", `Sailing timed out at (${here.x}, ${here.y}), destination (${x}, ${y})`);
      stalledFor = lastTile && here.x === lastTile.x && here.y === lastTile.y && boat.moveMode !== 0 ? stalledFor + SAIL_CHECK_TICKS : 0;
      lastTile = here;
      const stalled = stalledFor >= SAIL_STALL_TICKS;
      if (!route || stalled || this.sdk.client.read.tick() - routeAt >= SAIL_REPLAN_TICKS) {
        if (route && stalled && ++replans > SAIL_MAX_REPLANS) return fail("aground", `The boat makes no headway at (${here.x}, ${here.y})`);
        const planned = this.sdk.client.queries.planSail(x, y, { tolerance: Math.max(0, tolerance - 1) });
        if (planned.result === "not-aboard") return fail("not_aboard", "Not aboard a boat");
        if (planned.result !== "planned") return fail("cant_reach", `No way over open water from (${here.x}, ${here.y}) to (${x}, ${y}): ${planned.reason}`);
        // Held up against something: this route's first turns may be a tile or two away and are what gets it clear, so each is sailed past.
        route = { waypoints: [here, ...planned.waypoints], close: Boolean(route) && stalled };
        routeAt = this.sdk.client.read.tick();
        next = 1;
        stalledFor = 0;
      }
      while (next < route.waypoints.length - 1 && (route.close ? sailedPast(here, route.waypoints[next - 1], route.waypoints[next])
        : chebyshev(here, route.waypoints[next]) <= SAIL_REACHED_TILES)) next++;
      const heading = headingToward(here, aimAlong(here, route.waypoints[next - 1], route.waypoints[next]));
      if ((Math.round(boat.heading / HEADING_ANGLE) & 15) !== heading) this.sdk.client.write.setHeading(heading);
      // With the sails down (stopped, e.g. after an earlier sailTo) a heading only turns the boat: set them.
      if (boat.moveMode === 0) await this.interactLoc(/^Sails$/, "Set").catch(() => null);
      await this.sdk.client.actions.waitForTicks(SAIL_CHECK_TICKS);
    }
  }
}

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkActionsGettingAbout {
  /**
   * Click the loc or NPC a planned transport takes (a planTravel leg's `transport`), from near its
   * origin: `{ kind, name, id, x, y, option, opensFirst? }`, where opensFirst means the click
   * opened a closed loc and the transport's own click is still to come. `{ error }` when nothing
   * near offers it, with `down: true` while the plant it cuts through is a stump.
   */
  clickTransport(transport) {
    const p = this.player();
    const travel = travelFor(this.core);
    const click = travel.resolveClick(p, transport);
    if (click.error) return { error: click.error, ...(click.down ? { down: true } : {}) };
    this.send(travel.clickPacket(p, click));
    // An "Open trapdoor" multiloc only opens: its descent is a second click (the Edgeville trapdoor 12266,
    // which now opens only from its east side, #7942). The floor check keeps multiloc doors stepping through.
    const [, fromY, fromZ] = transport.from, [, toY, toZ] = transport.to;
    const opensFirst = click.opensFirst || (click.kind === "object" && /^open$/i.test(click.option)
      && travel.family(click.thing.id, transport) && (toZ !== fromZ || Math.abs(toY - fromY) >= 6400));
    return { kind: click.kind, name: click.thing.name, id: click.thing.id, x: click.thing.x, y: click.thing.y, option: click.option,
      ...(opensFirst ? { opensFirst: true } : {}) };
  }

  /** A door `walkTo` gave up on stays out of routes for `ticks` (rs-sdk's temporary door block). */
  blockDoorTemporarily(x, y, z, ticks = 100) {
    this.blockedDoors.set(`${x},${y},${z}`, this.tick() + ticks);
  }
}

module.exports = { Actions: ActionsActionsGettingAbout, Sdk: SdkActionsGettingAbout };
