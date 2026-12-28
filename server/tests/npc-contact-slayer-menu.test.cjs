// Run after `npx tsc --build`: node --test tests/npc-contact-slayer-menu.test.cjs
//
// A Slayer master reached with NPC Contact offers no rewards or shop row (rsprox 823, 1142, 1150, 1698, 4056); beside
// them the row is there. Real plugins, dialogue data, Player and packets.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const zigzag = (value) => (value << 1) ^ (value >> 31);
const REWARDS = "Have you any rewards for me, or anything to trade?";

before(() => h.setup([[3165, 3487]]));
after(() => h.teardown());

const menu = () => h.core.MultiChatboxPrompt;

/** The first menu that offers a task. */
async function taskMenu(f, start) {
  await start();
  for (let i = 0; i < 6 && !menu().getPending(f.player); i++) await h.continueLine(f);
  return menu().getPending(f.player)?.options ?? [];
}

for (const [contactId, npc] of [[8, "slayer_master_3"], [9, "slayer_master_4"], [10, "slayer_master_nieve"], [11, "slayer_master_5_duradel"]]) {
  test(`${npc}: the rewards row is there face to face and not through the spell`, async (t) => {
    const f = h.actor(t, { at: [3165, 3487, 0], done: [] });
    const { player } = f;
    h.tick(f);
    const npcId = h.core.CacheDefinitions.getNpcId(npc);
    const beside = await taskMenu(f, () => h.PM.emitCustomEvent("npc-dialogue:start", { player, npc: null, npcId, handled: false }));
    assert.ok(beside.includes("I need another assignment.") && beside.includes(REWARDS), JSON.stringify(beside));
    player.getPacketSender().sendInterfaceRemoval();
    h.tick(f);

    const { choose, CONTACT_LIST, INTERFACE } = require("../plugins/interface/NpcContact.plugin")._test;
    const contact = () => {
      player.setInterfaceId(INTERFACE);
      choose({ player, scriptTrigger: true, buttonId: CONTACT_LIST, argsData: [zigzag(contactId), zigzag(0)], handled: false });
    };
    const remote = await taskMenu(f, contact);
    assert.deepEqual(remote, beside.filter((option) => option !== REWARDS));
  });
}
