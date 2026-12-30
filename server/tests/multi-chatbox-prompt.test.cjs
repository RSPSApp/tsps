const assert = require("node:assert/strict");
const { test } = require("node:test");
const { MultiChatboxPrompt: Prompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

function chatbox() {
  let mount;
  const choices = [];
  const sender = {
    sendInterfaceScript() {},
    sendClientScript() {},
    sendInterfaceFlagsRange() {},
    sendChatboxInterface(groupId) { mount = { groupId }; },
    sendInterfaceRemoval() { mount = undefined; },
    isChatboxInterface(groupId) { return mount?.groupId === groupId; },
    getSubInterfaceAt(uid) { return uid === ((162 << 16) | 568) ? mount : undefined; },
  };
  const player = { getPacketSender: () => sender };
  function show(title) {
    Prompt.showPrompt("test", player, title, ["Yes", () => choices.push(title)]);
    return mount;
  }
  function reply(clickedMount) {
    return Prompt.handleInterfaceActionClick({ player, buttonId: Prompt.OPTIONS_WIDGET_ID, slot: 1, clickedMount });
  }
  return { player, sender, choices, show, reply, current: () => mount };
}

test("a different owner of group 219 receives its reply and keeps its mount", () => {
  const f = chatbox();
  f.show("Old");
  f.sender.sendChatboxInterface(219);
  const replacement = f.current();
  if (!f.reply(replacement)) f.choices.push("Replacement");
  assert.deepEqual(f.choices, ["Replacement"]);
  assert.equal(f.current(), replacement);
  assert.equal(Prompt.getPending(f.player), null);
});

test("a queued answer cannot select the next prompt, which can still be answered and hand off", () => {
  const f = chatbox();
  const previous = f.show("First");
  const next = f.show("Next");
  assert.equal(f.reply(previous), true);
  assert.deepEqual(f.choices, []);
  assert.equal(f.current(), next);
  assert.equal(Prompt.getPending(f.player).title, "Next");
  assert.equal(f.reply(next), true);
  assert.deepEqual(f.choices, ["Next"]);

  const abandoned = f.show("Last");
  f.sender.sendChatboxInterface(219);
  const replacement = f.current();
  assert.equal(Prompt.getPending(f.player), null);
  assert.equal(f.reply(abandoned), false);
  assert.equal(f.current(), replacement);
  assert.deepEqual(f.choices, ["Next"]);
});

test("a click queued without a mount cannot answer a later prompt, but a direct reply can", () => {
  const f = chatbox();
  const current = f.show("Current");
  assert.equal(f.reply(null), true);
  assert.equal(f.current(), current);
  assert.deepEqual(f.choices, []);
  assert.equal(f.reply(undefined), true);
  assert.deepEqual(f.choices, ["Current"]);
});
