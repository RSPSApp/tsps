/**
 * The raids megarare voucher (data/league-combo-drops.json `voucher`): used on the league's tutor
 * (Raging Echoes' Sage, Demonic Pacts' Leagues Tutor), it is traded for the Twisted bow, the Scythe
 * of vitur or Tumeken's shadow, as recorded (rsprox 227/01757 ticks 26310-26333).
 */
const Common = require("./Common.LeagueMode");
const { voucher: DATA } = require("../data/league-combo-drops.json");

let core = null;

function useVoucher(event) {
  const { player, itemId, npcId } = event;
  const league = Common.leagueOf(player);
  const tutor = DATA.npcs[league];
  const voucher = core.CacheDefinitions.getObjId(DATA.item);
  if (!tutor || itemId !== voucher || npcId !== core.CacheDefinitions.getNpcId(tutor)) return;
  event.handled = true;

  const { DialogueChainBuilder, ItemStatementDialogue, NpcDialogue, OptionDialogue, ActionDialogue, EndDialogue } = core;
  const manager = player.getDialogueManager();
  const name = core.CacheDefinitions.getNpc(npcId)?.name.replace(/^The /, "");
  const line = (text, item = "") => text.replace("{npc}", name).replace("{item}", item);
  const chain = (...entries) => manager.startDialogues(new DialogueChainBuilder().add(...entries));
  const menu = (index, options, choose) => {
    const entry = new OptionDialogue(index, { executeOption: (option) => {
      if (manager.getCurrent() !== entry) return;
      player.getPacketSender().sendInterfaceRemoval();
      choose(option - 1);
    } }, ...options);
    return entry;
  };

  const trade = (id) => {
    const inventory = player.getInventory();
    if (!inventory.contains(voucher)) return;
    const item = core.ItemDefinition.forId(id).getName();
    chain(new ItemStatementDialogue(0, id, line(DATA.takes, item)), new ActionDialogue(1, { execute: () => {
      const slot = inventory.getSlotForItemId(voucher);
      if (slot < 0) return;
      inventory.setItem(slot, new core.Item(id, 1));
      inventory.refreshItems();
      chain(new NpcDialogue(0, npcId, DATA.enjoy), new EndDialogue(1));
    } }));
  };

  const confirm = (choice) => {
    const id = core.CacheDefinitions.getObjId(DATA.options[choice]?.[1]);
    if (!(id >= 0)) return;
    const item = core.ItemDefinition.forId(id).getName().replace(" (uncharged)", "");
    chain(new ItemStatementDialogue(0, id, line(DATA.picked, item)),
      menu(1, [DATA.no, line(DATA.yes, item)], (answer) => { if (answer === 1) trade(id); }));
  };

  chain(new ItemStatementDialogue(0, voucher, line(DATA.present)),
    new NpcDialogue(1, npcId, DATA.rare, undefined, 588),
    new NpcDialogue(2, npcId, DATA.trade, undefined, 589),
    menu(3, DATA.options.map(([label]) => label), confirm));
}

module.exports = function attach(api) {
  core = api.core;
  api.onItemOnNpc(useVoucher);
};
