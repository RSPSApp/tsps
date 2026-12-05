import assert from "node:assert/strict";

import { StatusBarsPlugin } from "../game/plugins/statusbars/StatusBarsPlugin";

// RuneLite's Status Bars plugin is off by default; the tall HP and prayer bars beside the
// inventory were on for every fresh profile here. A saved choice is kept either way.
assert.equal(StatusBarsPlugin.descriptor.enabledByDefault, false, "off by default");

console.log("status-bars-default: ok");
