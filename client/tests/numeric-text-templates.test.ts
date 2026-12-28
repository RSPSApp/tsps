import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveTextTemplates, resolveTextTemplatesKeepingEscapes } from "../rs/font/textTemplates";

test("revision 243 Wilderness K/D labels expand before measuring or drawing", () => {
    const text = "<int_0=9><int_1=2><int_kd=45>Kills: <int_0:spacer><br>Deaths: <int_1:spacer><br>K/D Ratio: <int_kd:spacer_1_z>";
    assert.equal(resolveTextTemplates(text), "Kills: 9<br>Deaths: 2<br>K/D Ratio: 4.5");
    assert.equal(resolveTextTemplatesKeepingEscapes(text), resolveTextTemplates(text));
});
test("fixed-point output matches RuneLite 1.13.10's native integer formatter", () => {
    for (const [value, format, expected] of [
        ["0", "spacer_1_z", "0.0"], ["9", "spacer_1", "0.9"], ["-45", "spacer_1_z", "-4.5"],
        ["1000", "spacer_1", "100"], ["1000", "spacer_1_z", "100.0"],
        ["123456789", "spacer_2", "1,234,567.89"], ["9", "spacer_2_z", "0.09"],
        ["1000", "percent", "1000%"], ["1000", "comma", "1000"],
    ]) assert.equal(resolveTextTemplates(`<int_n=${value}><int_n:${format}>`), expected);
});
test("long values retain precision, values are local, and ordinary markup survives", () => {
    assert.equal(resolveTextTemplates("<long_n=9223372036854775807><col=ff0000><long_n:spacer></col>"), "<col=ff0000>9,223,372,036,854,775,807</col>");
    assert.equal(resolveTextTemplates("<long_n>"), "-1");
    assert.equal(resolveTextTemplates("<int_n=9223372036854775808><int_n>"), "0");
    assert.equal(resolveTextTemplates("<str_label=Value: ><int_n=45><str_label><int_n:spacer_1_z>"), "Value: 4.5");
});
test("a name defined twice is read from its closest definition (skill tooltip, script 395)", () => {
    const text = "Thieving XP:|Next level at:|Remaining XP:" +
        "<int_0=167490><int_0:spacer>|<int_0=184040><int_0:spacer>|<int_1=16550><int_1:spacer>";
    assert.equal(resolveTextTemplates(text), "Thieving XP:|Next level at:|Remaining XP:167,490|184,040|16,550");
    // No look-ahead: a reference before any definition reads -1 (r241 TextTemplateVariables.getInt).
    assert.equal(resolveTextTemplates("<int_n:spacer><int_n=1000>|<int_n:spacer>"), "-1|1,000");
    assert.equal(resolveTextTemplates("<int_n:percent><int_n=5>"), "-1%");
});
