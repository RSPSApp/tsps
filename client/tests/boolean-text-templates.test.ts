import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveTextTemplates, resolveTextTemplatesKeepingEscapes } from "../rs/font/textTemplates";

test("revision 243 boolean declarations do not appear on remembered-login labels", () => {
    for (const label of ["Play Now", "Log out"]) {
        for (const flag of [0, 1]) {
            const text = `<bool_m=${flag}>${label}`;
            assert.equal(resolveTextTemplates(text), label);
            assert.equal(resolveTextTemplatesKeepingEscapes(text), label);
        }
    }
});
test("boolean context does not damage adjacent text, numeric templates or normal markup", () => {
    assert.equal(resolveTextTemplates("<bool_m=0><bool_member=1><col=ff0000>Log out</col>"), "<col=ff0000>Log out</col>");
    assert.equal(resolveTextTemplates("<bool_m=1><int_count=1000><int_count:spacer> coins"), "1,000 coins");
    assert.equal(resolveTextTemplates("<bool_m=0><str_user=Tester>Welcome, <str_user>!"), "Welcome, Tester!");
    assert.equal(resolveTextTemplates("Log out"), "Log out");
});
