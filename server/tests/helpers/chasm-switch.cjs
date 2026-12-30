const assert = require("node:assert/strict");
const path = require("node:path");
require("./clean-hook-log.cjs");
const h = require("../quest-capture-harness.cjs");
const { encodeWidgetOpenSub, encodeWidgetCloseSub } = require("../../dist/net/protocol/ClientProtocol");

const SLOT = (161 << 16) | 1;
const JUNA = [3251, 9516, 2];
const WEST = [3250, 9516, 2];
const LUMBRIDGE = [3222, 3218, 0];

// Each switch combination runs in a separate test file so it gets a fresh plugin loader.
module.exports = async function chasmSwitch(t, darkness) {
  const load = h.PM.loadPluginSwitches.bind(h.PM);
  t.mock.method(h.PM, "loadPluginSwitches", (...args) => {
    const config = load(...args);
    config.switches.set("darkness", darkness);
    config.switches.set("tearsofguthix", !darkness);
    return config;
  });
  await h.setup([JUNA, WEST, LUMBRIDGE], { definitions: true });
  const dir = path.resolve(__dirname, "../../plugins");
  const files = h.PM.getLoadedPluginFiles(dir);
  assert.equal(files.has(path.join(dir, "world/Darkness.plugin.js")), darkness);
  assert.equal(files.has(path.join(dir, "minigames/TearsOfGuthix.plugin.js")), !darkness);

  const f = h.actor(t, { at: JUNA });
  t.after(h.teardown);
  const { player } = f;
  const sender = player.getPacketSender();
  const bits = t.mock.method(sender, "sendVarbit");
  const wire = t.mock.method(player.getSession(), "sendClientPacket");
  const count = packet => wire.mock.calls.filter(c => packet.equals(c.arguments[0])).length;
  h.PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });
  for (const [step, at] of [JUNA, WEST, JUNA, LUMBRIDGE].entries()) {
    const closes = count(encodeWidgetCloseSub(SLOT));
    if (step > 0) player.moveTo(new h.core.Location(...at));
    h.ticks(f, 2);
    const dim = darkness && at !== LUMBRIDGE;
    assert.equal(sender.getVarbit(278) ?? 0, dim ? 2 : 0, String(at));
    assert.equal(sender.getSubInterfaceAt(SLOT)?.groupId, dim ? 98 : undefined, String(at));
    assert.equal(count(encodeWidgetOpenSub(SLOT, 98, 1)), darkness ? 1 : 0);
    // Login can reset the atmosphere slot independently of darkness.
    if (step > 0) assert.equal(count(encodeWidgetCloseSub(SLOT)) - closes, darkness && !dim ? 1 : 0);
  }
  const levels = bits.mock.calls.filter(c => c.arguments[0] === 278).map(c => c.arguments[1]);
  assert.deepEqual(levels, darkness ? [2, 0] : []);
};
