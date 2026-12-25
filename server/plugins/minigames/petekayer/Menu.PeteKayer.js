/**
 * Pete's menu, interface 970 (pvptut_ui). The client draws every page, tick and padlock itself from the completion
 * varbits; the server opens it and answers Start, whose sub is the challenge's index in enum 6013.
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Entering = require("../../combat/EnteringInCombat");

const { data } = Common;
const MENU = "pvptut_ui";
const START_BUTTON = "pvptut_ui:tutorial_btn_start";
const MODAL = "toplevel_osrs_stretch:mainmodal";
const OP1 = 1 << 1;

/** What starts each challenge that is built, by its row's name. */
const starters = new Map();

const component = (name) => Common.core.CacheDefinitions.getComponentId(name);
const menuId = () => Common.core.CacheDefinitions.getInterfaceId(MENU);

function open(player) {
  const sender = player.getPacketSender();
  sender.sendSubInterface(component(MODAL), menuId(), 0);
  sender.sendInterfaceFlagsRange(component(START_BUTTON), 0, Common.menuRows().length - 1, OP1);
}

/** The client's own padlock rule (pvptut_ui_draw_mainmenu_entry), checked here because a click can be sent without it. */
function locked(player, row) {
  const { locks } = data;
  const medium = Common.readVarbit(player, locks.medium) > 0;
  const done = locks.count.reduce((sum, name) => sum + Common.readVarbit(player, name), 0);
  if (row.type === locks.type && done < (medium ? locks.basicsAfterMedium : locks.basics)) return true;
  return row.name === locks.needsMedium && !medium;
}

function onStart({ player, slot }) {
  const sender = player.getPacketSender();
  if (!sender.isSubInterfaceOpen(menuId()) || !Session.besidePete(player)) return true;
  const name = Common.menuRows()[slot];
  const starter = starters.get(name);
  const row = starter ? Common.row(name) : null;
  if (!row || locked(player, row) || Entering.refused(player)) return true;
  sender.sendInterfaceRemoval();
  Session.start(player, row, starter);
  return true;
}

function openFromPete({ player }) {
  open(player);
}

function attachMenu(api) {
  api.onNpcInteraction("Pete Kayer", { Challenges: openFromPete });
  api.onInterfaceActionButton(component(START_BUTTON), onStart);
}

module.exports = { attachMenu, starters, open, locked, START_BUTTON };
