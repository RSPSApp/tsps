// Type-14 broadcast text: flatten curly punctuation, then refuse anything the packet would damage.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  BROADCAST_TEXT_ERROR,
  prepareBroadcastMessage,
} = require("../plugins/commands/BroadcastText.AdminCommands");

test("broadcast text flattens curly quotes and long dashes", () => {
  assert.deepEqual(
    prepareBroadcastMessage("This week\u2019s update \u2014 click here"),
    { message: "This week's update - click here", error: null },
  );
  assert.deepEqual(
    prepareBroadcastMessage("The poll is open!", "|p"),
    { message: "The poll is open!|p", error: null },
  );
  assert.deepEqual(
    prepareBroadcastMessage("The poll is open!|p", "|p"),
    { message: "The poll is open!|p", error: null },
  );
});

test("broadcast text refuses control characters, high characters and a middle pipe", () => {
  assert.equal(prepareBroadcastMessage("Hi \u0100bc there|4").error, BROADCAST_TEXT_ERROR);
  assert.equal(prepareBroadcastMessage("Quest | raid poll is open!", "|p").error, BROADCAST_TEXT_ERROR);
  assert.equal(prepareBroadcastMessage("Week one \u0001 feedback").error, BROADCAST_TEXT_ERROR);
  assert.equal(prepareBroadcastMessage("Week one \u0019 feedback").error, BROADCAST_TEXT_ERROR);
});
