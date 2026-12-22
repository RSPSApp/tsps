"use strict";

// The `actions` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Skilling

const { ANVIL_LAYOUT, CANT_REACH, SMITH_ALL_COMPONENT, fail, ok, toRegex } = require("../../runtime/PlayerActions.PlayerSdk").shared;

/** The jewellery menus' All buttons (crafting.json `quantities`: crafting_gold 64, silver_crafting 36, the cache's make_all). */
const JEWELLERY_ALL_COMPONENT = { crafting_gold: 64, silver_crafting: 36 };

// Installed on PlayerActions by PlayerActions.PlayerSdk.js, which holds the class, its state and its shared helpers.
class ActionsActionsSkilling {
  /**
   * Gather from a map object (a tree, rock, fishing spot NPC) until `until` holds, the inventory
   * is full, or the player stops: `{ gained: [{ name, count }], xp }`.
   */
  async gather(target, option, { npc = false, until, timeoutTicks = 200 } = {}) {
    const entry = npc ? this._npc(target, option) : this._loc(target, option);
    if (!entry) return fail("not_found", `No ${target} with "${option}" nearby`);
    const before = new Map(this.sdk.client.read.getInventory().map((item) => [item.slot, item.count]));
    const xp = this.sdk.client.read.getSkills().reduce((sum, skill) => sum + skill.experience, 0);
    const since = this._chatSerial();
    if (npc) this.sdk.client.write.interactNpc(entry.index, option);
    else this.sdk.client.write.interactLoc(entry.x, entry.y, entry.id, option);
    const deadline = this.sdk.client.read.tick() + timeoutTicks;
    let idle = 0;
    while (this.sdk.client.read.tick() < deadline) {
      await this.sdk.client.actions.waitForTicks(1);
      if (this._cantReach(since)) return fail("cant_reach", "I can't reach that!", { target: entry });
      if (until && await until(this.sdk)) break;
      if (this.sdk.client.read.getInventory().length >= 28) break;
      if (this.sdk.client.read.getPlayer().open) break;
      idle = this.sdk.client.read.getPlayer().busy.length ? 0 : idle + 1;
      if (idle >= 3) break;
    }
    const gained = this.sdk.client.read.getInventory().filter((item) => (before.get(item.slot) ?? 0) < item.count)
      .map((item) => ({ name: item.name, id: item.id, count: item.count - (before.get(item.slot) ?? 0) }));
    const xpGained = this.sdk.client.read.getSkills().reduce((sum, skill) => sum + skill.experience, 0) - xp;
    return gained.length || xpGained ? ok(`Gathered ${gained.map((g) => `${g.count} ${g.name}`).join(", ") || "xp"}`, { target: entry, gained, xp: xpGained })
      : fail("nothing_gained", `Nothing from ${entry.name}`, { target: entry });
  }

  /** Chop a tree (nearest matching), until the logs arrive or the tree falls. */
  async chopTree(target = /tree/i) {
    const result = await this.gather(target, "Chop down", { until: (sdk) => sdk.client.read.getInventory().length >= 28 });
    return result.success ? { ...result, logs: result.gained.find((g) => /logs/i.test(g.name)) } : result;
  }

  /** Mine a rock (nearest matching) until the ore arrives. */
  async mineRock(target = /rocks?/i, { timeoutTicks = 200 } = {}) {
    return this.gather(target, "Mine", { timeoutTicks });
  }

  /** Fish at a fishing spot with an option (Net, Bait, Lure, Harpoon, Cage) until a catch arrives. */
  async fish(target = /fishing spot/i, option = "Net", { timeoutTicks = 300 } = {}) {
    return this.gather(target, option, { npc: true, timeoutTicks });
  }

  /** Pickpocket an NPC; reports the loot or the stun. */
  async pickpocketNpc(target, { timeoutTicks = 10 } = {}) {
    const npc = this._npc(target, "Pickpocket");
    if (!npc) return fail("not_found", `No ${target} to pickpocket`);
    const xp = this.sdk.client.read.getSkillXp("Thieving");
    this.sdk.client.write.interactNpc(npc.index, "Pickpocket");
    await this.sdk.client.actions.waitForSettle(timeoutTicks);
    const gained = this.sdk.client.read.getSkillXp("Thieving") - xp;
    return gained > 0 ? ok(`Pickpocketed ${npc.name}`, { xp: gained }) : fail("caught", `Failed to pickpocket ${npc.name}`);
  }

  /** Light logs with a tinderbox and wait for the fire. */
  async burnLogs(logs = /logs/i, { timeoutTicks = 20 } = {}) {
    const tinderbox = this._inv(/^tinderbox$/i);
    const log = this._inv(logs);
    if (!tinderbox || !log) return fail("no_item", "Need a tinderbox and logs");
    const xp = this.sdk.client.read.getSkillXp("Firemaking");
    this.sdk.client.write.useItemOnItem(tinderbox.slot, log.slot);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getSkillXp("Firemaking") > xp, timeoutTicks);
      return ok(`Burned ${log.name}`, { xp: this.sdk.client.read.getSkillXp("Firemaking") - xp });
    } catch {
      return fail("not_lit", `${log.name} did not light (a fire already here?)`);
    }
  }

  /**
   * Choose `product` from the production (make-X) menu once it opens, and wait while the player
   * makes it: `{ made }`. Used by every "use X on Y, pick from the menu" skill.
   */
  async makeFromMenu(product, amount = 28, { timeoutTicks = 120 } = {}) {
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getCreationMenu(), 5);
    } catch {
      return fail("no_menu", "No production menu opened");
    }
    const before = this.sdk.client.read.getInventory().length;
    const counts = () => this.sdk.client.read.getInventory().reduce((sum, item) => sum + item.count, 0);
    const start = counts();
    this.sdk.client.write.makeItem(product ?? 0, amount);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    return ok(`Made ${product ?? "the first item"}: ${settled.result}`, { made: Math.abs(counts() - start), slotsBefore: before });
  }

  /** Fletch logs into a product (arrow shafts, a shortbow …) with a knife, through the make menu. */
  async fletchLogs(product, logs = /logs/i) {
    const knife = this._inv(/^knife$/i);
    const log = this._inv(logs);
    if (!knife || !log) return fail("no_item", "Need a knife and logs");
    this.sdk.client.write.useItemOnItem(knife.slot, log.slot);
    return this.makeFromMenu(product);
  }

  /** Craft leather into a product (gloves, boots, a body …) with a needle and thread, through the make menu. */
  async craftLeather(product, leather = /^leather$/i) {
    const needle = this._inv(/^needle$/i);
    const hide = this._inv(leather);
    if (!needle || !hide) return fail("no_item", "Need a needle, thread and leather");
    this.sdk.client.write.useItemOnItem(needle.slot, hide.slot);
    return this.makeFromMenu(product);
  }

  /** String an unstrung amulet with a ball of wool, from the crafting menu. */
  async stringAmulet(amulet = /amulet \(u\)/i) {
    const wool = this._inv(/^ball of wool$/i);
    const item = this._inv(amulet);
    if (!wool || !item) return fail("no_item", "Need a ball of wool and an unstrung amulet");
    this.sdk.client.write.useItemOnItem(wool.slot, item.slot);
    const settled = await this.sdk.client.actions.waitForSettle(60);
    return ok(`Strung amulets: ${settled.result}`);
  }

  /** Use a bar on a nearby anvil and smith `product` (a name or pattern: "Bronze dagger", /med helm/i) from the smithing grid, All of them; a bar that opens a make-X menu picks from that. */
  async smithAtAnvil(product, bar = /bar$/i, { timeoutTicks = 120 } = {}) {
    const held = this._inv(bar);
    const anvil = this._loc(/^anvil$/i);
    if (!held || !anvil) return fail("no_item", "Need a bar and an anvil nearby");
    // A bar on the anvil opens the smithing grid (interface "smithing"); blurite and a few others open a make-X menu.
    const grid = this.sdk.data.cache.interface("smithing");
    this.sdk.client.write.useItemOnLoc(held.slot, anvil.x, anvil.y, anvil.id);
    let opened;
    try {
      opened = await this.sdk.client.actions.waitForCondition((sdk) => (sdk.client.read.getCreationMenu() ? "menu" : grid != null && sdk.client.read.isInterfaceOpen(grid) ? "grid" : null), 30);
    } catch {
      return fail("no_menu", "Neither the smithing grid nor a production menu opened");
    }
    if (opened === "menu") return this.makeFromMenu(product);
    // The grid shows the products of the bar used, each on its component, as the cache's client script draws them.
    const slots = ANVIL_LAYOUT.bars.find((entry) => entry.bar === held.id)?.slots ?? [];
    const named = (slot) => this.sdk.data.item(slot.item)?.name ?? slot.label;
    const wanted = product == null ? null : toRegex(product);
    const slot = wanted ? slots.find((each) => wanted.test(named(each))) ?? slots.find((each) => wanted.test(each.label)) : slots[0];
    if (!slot) return fail("no_product", `No ${product} on the smithing grid for ${held.name}`, { products: slots.map(named) });
    const bars = () => this.sdk.client.read.getInventory().filter((item) => item.id === held.id).reduce((sum, item) => sum + item.count, 0);
    const before = bars();
    // All, then the product: two clicks, as a player picks the quantity row's All and then the item.
    this.sdk.client.write.clickComponent((grid << 16) | SMITH_ALL_COMPONENT, 1);
    this.sdk.client.write.clickComponent((grid << 16) | slot.component, 1);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    const used = before - bars();
    return used > 0 ? ok(`Smithed ${named(slot)}: ${settled.result}`, { product: named(slot), barsUsed: used })
      : fail("not_smithed", `Did not smith ${named(slot)}`, { product: named(slot), result: settled.result, message: this.sdk.client.read.getChat({ types: ["game"], limit: 1 }).at(-1)?.text ?? null });
  }

  /**
   * Use a gold or silver bar on a nearby furnace with the mould carried. That opens crafting_gold (446) or silver_crafting (6),
   * where this clicks All and then the product's button `component` (a skill-methods row's `at.component`), as a player does;
   * any other furnace menu is a make menu, where `product` is picked by name.
   */
  async craftJewelry(product, bar = /gold bar|silver bar/i, { component = null, timeoutTicks = 120 } = {}) {
    const held = this._inv(bar);
    const furnace = this._loc(/furnace/i);
    if (!held || !furnace) return fail("no_item", "Need a bar and a furnace nearby");
    const groups = Object.keys(JEWELLERY_ALL_COMPONENT).map((name) => [name, this.sdk.data.cache.interface(name)]).filter(([, id]) => id != null);
    const since = this._chatSerial();
    this.sdk.client.write.useItemOnLoc(held.slot, furnace.x, furnace.y, furnace.id);
    let opened;
    try {
      opened = await this.sdk.client.actions.waitForCondition((sdk) => groups.find(([, id]) => sdk.client.read.isInterfaceOpen(id))
        ?? (sdk.client.read.getCreationMenu() ? "make" : null), 20);
    } catch {
      return fail("no_menu", "No jewellery or production menu opened", { message: this._lastGameLine(since) });
    }
    if (opened === "make") return this.makeFromMenu(product);
    const [name, group] = opened;
    const shut = async (group) => { this.sdk.client.write.closeModal(); await this.sdk.client.actions.waitForCondition((sdk) => !sdk.client.read.isInterfaceOpen(group), 3).catch(() => null); };
    if (!Number.isInteger(component)) {
      await shut(group);
      return fail("no_component", `${name} opened: give the product's button (a skill-methods row's at.component)`, { menu: name });
    }
    const before = this.sdk.client.read.getInventory().filter((item) => bar.test(item.name)).reduce((sum, item) => sum + item.count, 0);
    this.sdk.client.write.clickComponent((group << 16) | JEWELLERY_ALL_COMPONENT[name], 1);
    this.sdk.client.write.clickComponent((group << 16) | component, 1);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    const used = before - this.sdk.client.read.getInventory().filter((item) => bar.test(item.name)).reduce((sum, item) => sum + item.count, 0);
    if (this.sdk.client.read.isInterfaceOpen(group)) await shut(group);
    return used > 0 ? ok(`Made ${product ?? "jewellery"}: ${settled.result}`, { product, barsUsed: used })
      : fail("not_made", `Did not make ${product ?? "the product"}`, { product, component, message: this._lastGameLine(since) });
  }

  /**
   * In your own house in building mode: Build on the nearest `space` (a hotspot, such as /chair space/i, or a loc
   * {x, y, id}), then pick row `slot` (1-based, as the furniture menu lists it). Waits until the piece stands there.
   */
  async buildFurniture(space, slot, { timeoutTicks = 20 } = {}) {
    const group = this.sdk.data.cache.interface("poh_furniture_creation");
    const spot = this._loc(space, "Build");
    if (!spot || group == null) return fail("no_space", `No ${space} to build on nearby`);
    // Spaces share tiles (a chair space on a rug space): the piece is a loc the tile did not have before.
    const at = (loc) => loc.x === spot.x && loc.y === spot.y && loc.z === spot.z;
    const had = new Set(this.sdk.client.read.getNearbyLocs().filter(at).map((loc) => loc.id));
    const since = this._chatSerial();
    this.sdk.client.write.interactLoc(spot.x, spot.y, spot.id, "Build");
    let opened;
    try {
      opened = await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.isInterfaceOpen(group) || (this._cantReach(since) ? CANT_REACH : null), timeoutTicks);
    } catch {
      return fail("no_menu", "The furniture menu did not open", { space: spot, message: this._lastGameLine(since) });
    }
    if (opened === CANT_REACH) return fail("cant_reach", "I can't reach that!", { space: spot });
    this.sdk.client.write.chooseFurniture(slot);
    const standing = () => this.sdk.client.read.getNearbyLocs().find((loc) => at(loc) && !had.has(loc.id));
    try {
      const built = await this.sdk.client.actions.waitForCondition(() => standing() ?? null, timeoutTicks);
      return ok(`Built ${built.name}`, { built: { x: built.x, y: built.y, id: built.id, name: built.name }, space: spot });
    } catch {
      if (this.sdk.client.read.isInterfaceOpen(group)) this.sdk.client.write.closeModal();
      return fail("not_built", `Nothing was built on the ${spot.name}`, { space: spot, slot, message: this._lastGameLine(since) });
    }
  }

  /** In your own house in building mode: Remove a built piece (a loc {x, y, id} or a name) and answer "Really remove it?" Yes. */
  async removeFurniture(piece, { timeoutTicks = 20 } = {}) {
    const loc = this._loc(piece, "Remove");
    if (!loc) return fail("not_found", `No ${piece?.name ?? piece} to remove nearby`);
    const since = this._chatSerial();
    this.sdk.client.write.interactLoc(loc.x, loc.y, loc.id, "Remove");
    const asked = await this.navigateDialog(["Yes"], { timeoutTicks });
    const gone = () => !this.sdk.client.read.getNearbyLocs().some((each) => each.x === loc.x && each.y === loc.y && each.id === loc.id);
    try {
      await this.sdk.client.actions.waitForCondition(() => gone() || null, timeoutTicks);
      return ok(`Removed ${loc.name}`, { removed: loc });
    } catch {
      return fail("not_removed", `${loc.name} is still there`, { piece: loc, dialog: asked, message: this._lastGameLine(since) });
    }
  }

  /**
   * In your own house in building mode: a new room of type `roomId` (the cache's poh_room room_type) through the nearest empty doorway.
   * Build on a door space opens the room list; the room is picked and built from the chat menu as it is first turned (to meet a
   * doorway). A doorway into a built room asks to remove it: No, and the next doorway is tried. A refusal (level, coins, the house's
   * size) ends it with the game's words. Judged by the room's cost leaving the bag.
   */
  async buildRoom(roomId, { door = /door/i, tries = 6, timeoutTicks = 20 } = {}) {
    const group = this.sdk.data.cache.interface("poh_add_room");
    if (group == null) return fail("no_menu", "This cache has no room list");
    const coins = () => this.sdk.client.read.getInventory().filter((item) => /^coins$/i.test(item.name)).reduce((sum, item) => sum + item.count, 0);
    const optionsOf = (dialog) => (dialog?.options ?? []).map((option) => String(option?.text ?? option));
    const doors = this.sdk.client.read.getNearbyLocs().filter((loc) => door.test(loc.name ?? "") && this._hasOption(loc, "Build")).sort((a, b) => a.distance - b.distance);
    if (!doors.length) return fail("no_space", "No doorway to build from nearby");
    const tried = [];
    for (const doorway of doors.slice(0, tries)) {
      const since = this._chatSerial();
      this.sdk.client.write.interactLoc(doorway.x, doorway.y, doorway.id, "Build");
      let opened;
      try {
        opened = await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.isInterfaceOpen(group) ? "list"
          : optionsOf(sdk.client.read.getDialog()).some((o) => /^no$/i.test(o)) ? "remove" : this._cantReach(since) ? CANT_REACH : null, timeoutTicks);
      } catch { tried.push("no list"); continue; }
      if (opened === CANT_REACH) { tried.push("cant reach"); continue; }
      if (opened === "remove") { await this.navigateDialog(["No"], { timeoutTicks: 5 }); tried.push("a built room"); continue; }
      const before = coins();
      this.sdk.client.write.chooseRoom(roomId);
      let answer;
      try {
        answer = await this.sdk.client.actions.waitForCondition((sdk) => {
          const dialog = sdk.client.read.getDialog();
          if (optionsOf(dialog).some((o) => /^build$/i.test(o))) return "menu";
          if (dialog && !optionsOf(dialog).length) return "refused";
          return this._lastGameLine(since) ? "said" : null;
        }, timeoutTicks);
      } catch { answer = "timeout"; }
      if (answer !== "menu") {
        const why = this.sdk.client.read.getDialog()?.text ?? this._lastGameLine(since) ?? "the room was not offered";
        if (this.sdk.client.read.isInterfaceOpen(group)) this.sdk.client.write.closeModal();
        await this.dismissBlockingUI?.();
        // A doorway on the house's edge, or onto a room already there: another doorway may do.
        if (/outside your house|already a room|maximum length|no room to support/i.test(String(why))) { tried.push(String(why)); continue; }
        return fail("refused", String(why), { roomId, doorway });
      }
      await this.navigateDialog(["Build"], { timeoutTicks: 5 });
      try {
        await this.sdk.client.actions.waitForCondition(() => coins() < before || null, timeoutTicks);
        return ok("Built the room", { roomId, doorway, paid: before - coins() });
      } catch {
        return fail("not_built", this._lastGameLine(since) ?? "The room was not built", { roomId, doorway });
      }
    }
    return fail("no_doorway", "No doorway took the room", { roomId, tried });
  }

  /** The newest game message since chat line `since`, or null. */
  _lastGameLine(since) {
    return (this.sdk.client.read.getChat?.({ types: ["game"], limit: 5 }) ?? []).filter((line) => (line.serial ?? 0) > since).at(-1)?.text ?? null;
  }
}

module.exports = { Actions: ActionsActionsSkilling };
