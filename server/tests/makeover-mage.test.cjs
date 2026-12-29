// node --test tests/makeover-mage.test.cjs
// Talk-to stays the transcript. Agreeing opens the designer, and Confirm resumes the remark.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Makeover = require("../plugins/npcs/MakeOverMage.plugin");

const talks = new Map();
const dialogueActions = [];
const clicks = [];
let openMakeoverEvent = null;
Makeover.register({
  core: {
    Appearance: {
      PRONOUNS_ATTRIBUTE: "appearance:pronouns",
      SKIN_UNLOCKS: [],
      RED_SKIN_UNLOCK: { attribute: "appearance:league-6-red-skin", varbit: "league_6_red_skin_unlocked" },
    },
  },
  log() {},
  persistAttribute() {},
  onPlayerLogin() {},
  onCustomEvent(name, handler) {
    if (name === "npc-dialogue:action") dialogueActions.push(handler);
    if (name === "makeover-mage:open") openMakeoverEvent = handler;
  },
  onInterfaceActionButton(uid, handler) { clicks.push([uid, handler]); },
  onNpcInteraction(name, actions) { talks.set(name, actions); },
  onNpcDialogueCondition() {},
  onNpcDialogueVariant() {},
  onItemAction() {},
  registerCommand() {},
  getCombatFactory: () => ({ inCombat: () => false }),
});

function player() {
  let interfaceId = -1;
  const sent = [];
  const appearance = {
    pronouns: 0,
    canChange: false,
    getPronouns: () => appearance.pronouns,
    setPronouns(value) { appearance.pronouns = value; },
    setCanChangeAppearance(value) { appearance.canChange = value; },
    getCanChangeAppearance: () => appearance.canChange,
  };
  const attributes = new Map();
  return {
    sent,
    messages: [],
    appearance,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage(message) { this.messages.push(message); },
    getInterfaceId: () => interfaceId,
    setInterfaceId(id) { interfaceId = id; },
    getAppearance: () => appearance,
    getPacketSender: () => ({
      sendInterfaceRemoval() { interfaceId = -1; },
      sendSubInterface() {},
      sendInterfaceFlagsRange() {},
      sendVarbit(...args) { sent.push(args); },
    }),
  };
}

test("Talk-to starts the transcript, the designer opens, and Confirm plays the remark", () => {
  const talk = talks.get("Makeover Mage")["Talk-to"];
  assert.equal(talk({}), false, "Talk-to lets the transcript play");
  const mage = player();
  let resumed = 0;
  const event = { stepId: "lWVTBy", player: mage, handled: false };
  for (const handler of dialogueActions) handler(event);
  assert.equal(event.handled, true);
  event.wait(() => { resumed++; });
  assert.equal(mage.getInterfaceId(), 679);
  assert.equal(mage.appearance.canChange, true);
  const confirm = clicks.find(([uid]) => (uid & 0xffff) === 74 || (Array.isArray(uid) && uid.some((id) => (id & 0xffff) === 74)));
  assert.ok(confirm, "Confirm is a designer button");
  const handled = confirm[1]({ player: mage, buttonId: (679 << 16) | 74 });
  assert.equal(handled, true);
  assert.deepEqual(mage.messages, ["Your changes have been applied!"], 'the makeover confirm answers with the applied line (rsprox 1552 t51)');
  assert.equal(mage.getInterfaceId(), -1);
  assert.equal(resumed, 1, "Confirm continues into the transcript's remark");
});

test("makeover-mage:open honours its purpose: creation confirms silently, makeover answers", () => {
  assert.ok(openMakeoverEvent, "the open event is registered");
  const confirm = clicks.find(([uid]) => (uid & 0xffff) === 74 || (Array.isArray(uid) && uid.some((id) => (id & 0xffff) === 74)));
  assert.ok(confirm, "Confirm is a designer button");

  const created = player();
  openMakeoverEvent({ player: created, purpose: "creation" });
  assert.equal(created.getAttribute("makeover-mage:design-purpose"), "creation");
  assert.equal(created.getInterfaceId(), 679);
  confirm[1]({ player: created, buttonId: (679 << 16) | 74 });
  assert.deepEqual(created.messages, [], "a creation-purpose confirm sends no applied line");

  const madeOver = player();
  openMakeoverEvent({ player: madeOver, purpose: "makeover" });
  assert.equal(madeOver.getAttribute("makeover-mage:design-purpose"), "makeover");
  confirm[1]({ player: madeOver, buttonId: (679 << 16) | 74 });
  assert.deepEqual(madeOver.messages, ["Your changes have been applied!"]);
});
