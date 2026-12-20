"use strict";

// PlayerActions methods of the `actions` group: Skilling.
// Installed on PlayerActions.prototype by PlayerActions.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { ANVIL_LAYOUT, SMITH_ALL_COMPONENT, fail, ok, toRegex } = require("../../PlayerActions.PlayerSdk").shared;

class PlayerActionsSkilling {
  // ---------------------------------------------------------------------------------------
  // Skilling
  // ---------------------------------------------------------------------------------------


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

  /** Use a gold or silver bar on a nearby furnace, then pick `product` from its menu. */
  async craftJewelry(product, bar = /gold bar|silver bar/i) {
    const held = this._inv(bar);
    const furnace = this._loc(/furnace/i);
    if (!held || !furnace) return fail("no_item", "Need a bar and a furnace nearby");
    this.sdk.client.write.useItemOnLoc(held.slot, furnace.x, furnace.y, furnace.id);
    return this.makeFromMenu(product);
  }
}

module.exports = PlayerActionsSkilling;
