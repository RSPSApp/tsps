const assert = require("node:assert/strict");
const { PluginManager } = require("../../dist/plugins/PluginManager");
const { MultiChatboxPrompt } = require("../../dist/game/model/menu/MultiChatboxPrompt");

// Check where the stale packet stops as well as what happens to the replacement.
module.exports = function drainStaleReply(t, connection, group) {
  const emit = t.mock.method(PluginManager, "emitCustomEvent");
  const menu = t.mock.method(MultiChatboxPrompt, "handleInterfaceActionClick");
  try {
    connection.processTurnPackets();
    const inputs = emit.mock.calls.filter(call => call.arguments[0] === "player:input");
    assert.equal(inputs.length, 1);
    const input = inputs[0].arguments[1];
    assert.equal(input.clickedMount.groupId, group);
    assert.equal(input.handled, group === 229);
    if (group === 219) {
      assert.equal(menu.mock.callCount(), 1);
      const [click] = menu.mock.calls;
      assert.equal(click.arguments[0].clickedMount, input.clickedMount);
      assert.equal(click.result, true);
    }
  } finally {
    menu.mock.restore();
    emit.mock.restore();
  }
};
