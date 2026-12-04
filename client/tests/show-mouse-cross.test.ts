import assert from "node:assert/strict";

import { ClientState } from "../game/ClientState";
import { Opcodes } from "../rs/cs2/Opcodes";
import { createHandlerMap } from "../rs/cs2/handlers";
import { spawnClickCross } from "../render/render/interact/highlight4";
import { clearClickCross, currentClickCross } from "../ui/ClickCross";

// setshowmousecross(false): a top-level layout turns the click cross off, and a click then draws none.
const handlers = createHandlerMap();
const set = (on: number) => handlers.get(Opcodes.SETSHOWMOUSECROSS)!({ intStack: [on], intStackSize: 1 } as any, 0, null as any);
const click = () => spawnClickCross({} as any, { tileX: 1, tileY: 1 }, { sx: 0, sy: 0 }, "red");

clearClickCross();
set(0);
assert.equal(ClientState.showMouseCross, false);
click();
assert.equal(currentClickCross(), undefined, "no cross is shown while it is off");
set(1);
click();
assert.notEqual(currentClickCross(), undefined, "on again, the cross is shown");
clearClickCross();
ClientState.reset();
assert.equal(ClientState.showMouseCross, true);
console.log("ok");
