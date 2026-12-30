const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/pvp-mode-on.cjs");
const H = require("./between-a-rock-harness.cjs");
const { CommandPacketListener } = require("../dist/net/packet/impl/CommandPacketListener");
const { COMPONENT, GROUP_ID, uid } = require("../plugins/modes/pvp/PresetsWidget.PvpMode");

let core;
before(async () => { core = await H.boot(); });
after(() => H.shutdown());

for (const [name, savedKey, replacementKey, outgoingKey, target, outgoingSlot] of [
  ["Crab claw", "CRAB_CLAW", "LEATHER_GLOVES", "DRAGON_CLAWS", "HANDS_SLOT", "WEAPON_SLOT"],
  ["Saradomin cape", "SARADOMIN_CAPE", "BLACK_CAPE", "GUTHIX_STAFF", "CAPE_SLOT", "WEAPON_SLOT"],
  ["Defensive shield", "DEFENSIVE_SHIELD", "WOODEN_SHIELD", "BRONZE_SHORTSWORD", "SHIELD_SLOT", "WEAPON_SLOT"],
  ["Leather gloves", "LEATHER_GLOVES", "CRAB_CLAW", "PLAGUE_JACKET", "HANDS_SLOT", "BODY_SLOT"],
]) {
  test(name + " loads when the previous outfit is replaced", async (t) => {
    const { ItemIdentifiers: I, Equipment: E } = core;
    const saved = I[savedKey], replacement = I[replacementKey], outgoing = I[outgoingKey], slot = E[target];
    const at = saved === I.DEFENSIVE_SHIELD ? [2842, 3545, 1] : [3222, 3218, 0];
    const f = H.actor(t, { at, items: [saved, replacement, outgoing] });
    const { player } = f, gear = player.getEquipment(), pack = player.getInventory();
    for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
    async function send(packet) {
      await f.connection.dispatch([packet]);
      H.ticks(f, 2);
    }
    async function wear(itemId, target, option = "Wear") {
      await send({ type: "inventory_action", widgetId: core.Inventory.INTERFACE_ID, slot: pack.getSlotForItemId(itemId), itemId, option });
      assert.equal(gear.get(target)?.getId(), itemId);
    }
    const press = (childId) => send({ type: "widget_action", widgetId: uid(childId), groupId: GROUP_ID, childId, buttonNum: 1, slot: -1, itemId: -1 });

    await wear(saved, slot, slot === E.SHIELD_SLOT ? "Wield" : "Wear");
    CommandPacketListener.execute(player, "::presets");
    await press(COMPONENT.SAVE_BUTTON);
    assert.ok(player.getPacketSender().hasInputPrompt());
    await send({ type: "dialogue_input", value: "Outfit" });
    await send({ type: "interface_close" });

    await wear(replacement, slot, slot === E.SHIELD_SLOT ? "Wield" : "Wear");
    await wear(outgoing, E[outgoingSlot], E[outgoingSlot] === E.WEAPON_SLOT ? "Wield" : "Wear");
    CommandPacketListener.execute(player, "::presets");
    assert.equal(player.getAttribute("pvp:current-preset").getEquipment()[0].getId(), saved);
    await press(COMPONENT.LOAD_BUTTON);
    assert.equal(gear.get(slot)?.getId(), saved);
    assert.equal(gear.get(E[outgoingSlot])?.getId(), -1);
    assert.equal(pack.getAmount(outgoing), 1);
  });
}
