import assert from "node:assert/strict";
import { TRANSMIT_VARPS } from "../common/vars";

// Mobile hotkey assignments (4504-4507) and All Settings 408/414/415 (varp 3053) are written
// by cache scripts in the client. The server keeps them only if the whole varp reaches it.
for (const id of [3053, 4504, 4505, 4506, 4507, 3416, 4660]) {
    assert.ok(TRANSMIT_VARPS.has(id), `hotkey varp ${id} must reach the server`);
}
console.log("Mobile hotkey varp transmission whitelist: ok");
