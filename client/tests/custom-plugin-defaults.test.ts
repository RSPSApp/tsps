import assert from "node:assert/strict";

import { ExitGuardPlugin } from "../game/plugins/exitguard/ExitGuardPlugin";
import { MonsterExaminePlugin } from "../game/plugins/monsterexamine/MonsterExaminePlugin";
import { TouchControlsPlugin } from "../game/plugins/touchcontrols/TouchControlsPlugin";
import { VoiceChatPlugin } from "../game/plugins/voice/VoiceChatPlugin";

// Plugins RuneLite does not have are a choice: listed under Plugins and off until turned on.
const stillOn = [ExitGuardPlugin, MonsterExaminePlugin, TouchControlsPlugin, VoiceChatPlugin]
    .filter((plugin) => plugin.descriptor.enabledByDefault !== false || plugin.descriptor.hidden === true)
    .map((plugin) => plugin.descriptor.name);
assert.deepEqual(stillOn, []);

console.log("custom-plugin-defaults: ok");
