"use strict";

// The `actions` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Clicking things

const { CANT_REACH, fail, ok } = require("../../runtime/PlayerActions.PlayerSdk").shared;
const { Messages, toRegex } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerActions by PlayerActions.PlayerSdk.js, which holds the class, its state and its shared helpers.
class ActionsActionsClickingThings {
  /** Click an option on a map object and wait until the player settles. */
  async interactLoc(target, option, { timeoutTicks = 30 } = {}) {
    const loc = this._loc(target, option);
    if (!loc) return fail("not_found", `No ${target} with "${option}" nearby`);
    this.sdk.client.write.interactLoc(loc.x, loc.y, loc.id, option);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    if (settled.result === "cant_reach") return fail("cant_reach", "I can't reach that!", { loc });
    return ok(`${option} ${loc.name}: ${settled.result}`, { loc, result: settled.result });
  }

  /** Click an option on an NPC and wait until the player settles. */
  async interactNpc(target, option, { timeoutTicks = 30 } = {}) {
    const npc = this._npc(target, option);
    if (!npc) return fail("not_found", `No ${target} with "${option}" nearby`);
    this.sdk.client.write.interactNpc(npc.index, option);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    if (settled.result === "cant_reach") return fail("cant_reach", "I can't reach that!", { npc });
    return ok(`${option} ${npc.name}: ${settled.result}`, { npc, result: settled.result });
  }

  /** Talk to an NPC (an sdk NPC entry, a name or a pattern), walking to it; returns once its dialogue opens. */
  async talkTo(target, { timeoutTicks = 30 } = {}) {
    const npc = this._npc(target, "Talk-to");
    if (!npc) return fail("not_found", `No ${target} to talk to nearby`);
    const since = this._chatSerial();
    this.sdk.client.write.talkToNpc(npc.index);
    try {
      const dialog = await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getDialog() ?? (this._cantReach(since) ? CANT_REACH : null), timeoutTicks);
      if (dialog === CANT_REACH) return fail("cant_reach", "I can't reach that!", { npc });
      return ok(`Talking to ${npc.name}`, { npc, dialog });
    } catch {
      return fail("timeout", `${npc.name} did not answer`, { npc });
    }
  }

  /**
   * Choose the skill on the experience reward interface a lamp or tome opens (xpreward, 240: "Choose the stat you wish to be
   * advanced!"), as a player clicks the skill and Confirm. The cache's own scripts send only the chosen slot, as a resume on 240:0
   * whose sub is the slot (enum 681: slot + 1 gives the stat); a skill the reward does not offer (varp 262, one bit per stat by
   * enum 81) or one under the reward's level (varp 261, against the skill's base level the client shows) is refused here, as the
   * client's script refuses it, and a skill not yet unlocked (the reward stays open after the click) fails with `locked`. The reward's
   * message box is then clicked through.
   */
  async chooseXpReward(skill, { timeoutTicks = 10 } = {}) {
    const XPREWARD = 240;
    const deadline = this.sdk.client.read.tick() + timeoutTicks;
    while (!this.sdk.client.read.isInterfaceOpen(XPREWARD)) {
      if (this.sdk.client.read.tick() >= deadline) return fail("not-open", "No experience reward to choose");
      await this.sdk.client.actions.waitForTicks(1);
    }
    const { CacheDefinitions, Skill } = this.core;
    const stat = Skill.values().find((s) => String(s.getName()).toLowerCase() === String(skill).toLowerCase());
    if (!stat) return fail("unknown-skill", `No skill '${skill}'`);
    const id = stat.getClientId();
    const bit = CacheDefinitions.getEnumValues(81).get(id);
    if (bit === undefined || !((this.sdk.client.read.getVarp(262) >> Number(bit)) & 1)) return fail("not-offered", `This reward does not offer ${stat.getName()}`);
    const minLevel = this.sdk.client.read.getVarp(261);
    const base = this.sdk.client.read.getSkills().find((s) => String(s.name).toLowerCase() === String(stat.getName()).toLowerCase())?.baseLevel ?? 1;
    if (base < minLevel) return fail("level", `This reward needs level ${minLevel} in ${stat.getName()} (it has ${base})`, { minLevel });
    const key = [...CacheDefinitions.getEnumValues(681)].find(([, value]) => value === id)?.[0];
    if (key === undefined) return fail("not-offered", `No slot for ${stat.getName()}`);
    this.sdk.client.write.send({ type: "dialogue_continue", widgetId: XPREWARD << 16, childIndex: Number(key) - 1 });
    await this.sdk.client.actions.waitForTicks(1);
    // A granted reward closes 240. A skill the player has not unlocked (Herblore before Druidic Ritual, Runecraft before Rune Mysteries,
    // Sailing before Pandemonium, Construction without a house) is refused with 240 left open, as the client's own script refuses it.
    if (this.sdk.client.read.isInterfaceOpen(XPREWARD)) return fail("locked", `${stat.getName()} is not unlocked for this reward`);
    for (let i = 0; i < 5 && this.sdk.client.read.getDialog(); i++) { this.sdk.client.write.continueDialog(); await this.sdk.client.actions.waitForTicks(1); }
    return ok(`Chose ${stat.getName()}`, { skill: String(stat.getName()) });
  }

  /**
   * Work through a dialogue: each choice is an option index (0-based) or text to pick when an
   * options dialogue shows; other dialogues are clicked through in between.
   */
  async navigateDialog(choices = [], { timeoutTicks = 30 } = {}) {
    const queue = [...choices];
    const deadline = this.sdk.client.read.tick() + timeoutTicks * Math.max(1, queue.length + 1);
    while (this.sdk.client.read.tick() < deadline) {
      const dialog = this.sdk.client.read.getDialog();
      if (!dialog) {
        if (!queue.length) return ok("Dialogue finished");
        await this.sdk.client.actions.waitForTicks(1);
        continue;
      }
      if (dialog.kind === "options") {
        if (!queue.length) return ok("Waiting at options", { dialog });
        const choice = queue.shift();
        if (typeof choice === "number") this.sdk.client.write.clickDialog(choice);
        else this.sdk.client.actions.clickDialogByText(choice);
      } else {
        this.sdk.client.write.continueDialog();
      }
      await this.sdk.client.actions.waitForTicks(1);
    }
    return fail("timeout", "The dialogue did not finish", { dialog: this.sdk.client.read.getDialog() });
  }

  /**
   * Answer the open warning screen (queries.getWarning): `proceed` clicks its Yes, false its No. Succeeds once the screen is gone;
   * `not_open` when none asks. What the Yes lets happen (a gate walked through, a ladder climbed) follows: wait for it.
   */
  async answerWarning(proceed = true) {
    const warning = this.sdk.client.queries.getWarning();
    if (!warning?.question) return fail("not_open", "No warning screen is asking");
    this.sdk.client.write.clickComponent(proceed ? warning.yes : warning.no);
    for (let i = 0; i < 5; i++) {
      await this.sdk.client.actions.waitForTicks(1);
      if (this.sdk.client.queries.getWarning()?.warning !== warning.warning) return ok(proceed ? "Went on past the warning" : "Stayed", { warning: warning.warning });
    }
    return fail("timeout", "The warning screen did not close", { warning: warning.warning });
  }

  /** Use an inventory item (a string is its whole name, a RegExp as written) on a map object (a furnace, a range, a door), walking to it. */
  async useItemOnLoc(item, target, { timeoutTicks = 30 } = {}) {
    const held = this._inv(item);
    if (!held) return fail("no_item", `No ${item} in the inventory`);
    const loc = this._loc(target);
    if (!loc) return fail("not_found", `No ${target} nearby`);
    this.sdk.client.write.useItemOnLoc(held.slot, loc.x, loc.y, loc.id);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    if (settled.result === "cant_reach") return fail("cant_reach", "I can't reach that!", { loc });
    return ok(`Used ${held.name} on ${loc.name}: ${settled.result}`, { result: settled.result });
  }

  /** Use an inventory item (a string is its whole name, a RegExp as written) on an NPC, walking to it. */
  async useItemOnNpc(item, target, { timeoutTicks = 30 } = {}) {
    const held = this._inv(item);
    if (!held) return fail("no_item", `No ${item} in the inventory`);
    const npc = this._npc(target);
    if (!npc) return fail("not_found", `No ${target} nearby`);
    this.sdk.client.write.useItemOnNpc(held.slot, npc.index);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    if (settled.result === "cant_reach") return fail("cant_reach", "I can't reach that!", { npc });
    return ok(`Used ${held.name} on ${npc.name}: ${settled.result}`, { result: settled.result });
  }

  /** Use one inventory item on another (a knife on logs, a needle on leather): a string is the whole name, a RegExp as written. */
  async useItemOnItem(item, other, { timeoutTicks = 10 } = {}) {
    const first = this._inv(item);
    const second = first && this._inv(other, (entry) => entry.slot !== first.slot);
    if (!first || !second) return fail("no_item", `Need ${item} and ${other} in the inventory`);
    this.sdk.client.write.useItemOnItem(first.slot, second.slot);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    return ok(`Used ${first.name} on ${second.name}: ${settled.result}`, { result: settled.result });
  }
}

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkActionsClickingThings {
  /** Pick the open dialogue's option whose text matches (exact first, then partial). */
  clickDialogByText(pattern) {
    const dialog = this.getDialog();
    if (dialog?.kind !== "options") throw new Error(dialog ? "This dialogue has no options" : "No dialogue is open");
    const regex = toRegex(pattern);
    const index = dialog.options.findIndex((option) => regex.test(option));
    if (index < 0) throw new Error(`No option matching ${pattern}; options: ${dialog.options.join(" | ")}`);
    return this.send(Messages.chooseDialogueOption(this.core, this.player(), index));
  }
}

module.exports = { Actions: ActionsActionsClickingThings, Sdk: SdkActionsClickingThings };
