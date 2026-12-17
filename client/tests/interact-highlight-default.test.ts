import assert from "node:assert/strict";

import { InteractHighlightPlugin } from "../game/plugins/interacthighlight/InteractHighlightPlugin";

// The outlines are not part of the native client's look: the plugin stays off until the player
// turns it on. A saved choice is kept either way.
assert.equal(InteractHighlightPlugin.descriptor.enabledByDefault, false, "off by default");

console.log("interact-highlight-default: ok");
