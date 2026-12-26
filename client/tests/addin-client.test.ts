import assert from "node:assert/strict";
import { addinNotice } from "../custom/addins/AddinClient";

const world = { clientHash: "abc", addins: [{ name: "summoning", client: "required" as const }, { name: "shops", client: "none" as const }] };
assert.match(addinNotice(world, "") ?? "", /this client doesn't have.*: summoning\./);
assert.match(addinNotice(world, "older") ?? "", /summoning/);
assert.equal(addinNotice(world, "abc"), undefined, "built with the world's addins");
assert.equal(addinNotice({ clientHash: "", addins: [] }, ""), undefined, "a world without addins");
assert.equal(addinNotice({ clientHash: "", addins: [] }, "abc"), undefined, "a client with more than the world needs");
assert.equal(addinNotice({ clientHash: "abc", addins: [{ name: "looks", client: "optional" }] }, ""), undefined, "optional ones stay silent");
console.log("addin client notice tests passed");
