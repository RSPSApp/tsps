import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveTextTemplates, resolveTextTemplatesKeepingEscapes } from "../rs/font/textTemplates";

// Expected outputs were measured with RuneLite 1.13.10's native formatter.
const fixtures: [string, string][] = [
    ["<bool_m=0><cond,!bool_m,PLAY,PLAY>", "PLAY"],
    ["<bool_m=0><cond,!bool_m,Log out,Log out>", "Log out"],
    ["<bool_m=0><cond,!bool_m,Pressing,Tapping>", "Pressing"],
    ["<bool_m=1><cond,!bool_m,Pressing,Tapping>", "Tapping"],
    ["<bool_0=1><cond,bool_0,YES,NO>", "YES"],
    ["<cond,bool_missing,YES,NO>", "NO"],
    ["<int_0=2147483647><cond,int_0=max_int,Many,<int_0:spacer>>", "Many"],
    ["<int_0=1><cond,int_0=max_int,Many,<int_0:spacer>>", "1"],
    ["<long_0=99999><cond,long_0<100000,<long_0:spacer>,Large>", "99,999"],
    ["<str_num=Ready><cond,str_num,Found,Missing>", "Found"],
    ["<str_num=><cond,str_num,Found,Missing>", "Missing"],
    ["<bool_m=0><cond,!bool_m,<col=ff0000>Press</col>,Tap>", "<col=ff0000>Press</col>"],
    ["<bool_m=0><bool_0=1><cond,!bool_m,<cond,bool_0,Desktop enabled,Desktop disabled>,Mobile>", ""],
    ["<str_num=<col=ff0000>Ready</col>><cond,str_num,Found,Missing>", "Found"],
    ["<int_0=9223372036854775808><cond,int_0>max_long,Yes,No>", "No"],
    ["<long_0=9223372036854775808><cond,long_0>max_long,Yes,No>", "No"],
    ["<int_0=2147483648><cond,int_0=0,Yes,No>", "Yes"],
    ["<long_0=2147483648><cond,long_0>max_int,Yes,No>", "Yes"],
    ["<int_0=broken><cond,int_0=0,YES,NO>", "YES"],
    ["1 > 0", "1 > 0"],
    ["<bool_m=0><cond,!bool_m,First,second,third>", ""],
];
for (const [source, expected] of fixtures) test(source, () => {
    assert.equal(resolveTextTemplates(source), expected);
    assert.equal(resolveTextTemplatesKeepingEscapes(source), expected);
});
test("sibling conditional labels do not share variables or leave markup delimiters", () => {
    assert.equal(resolveTextTemplates("<bool_m=0><cond,!bool_m,Press,Tap> to <cond,!bool_m,play,play>"), "Press to play");
    assert.equal(resolveTextTemplates("<cond,bool_m,YES,NO>"), "NO");
});
test("a condition reads the closest definition before it when a name is defined twice", () => {
    assert.equal(resolveTextTemplates("<int_0=5><cond,int_0>3,Big,Small>|<int_0=1><cond,int_0>3,Big,Small>"), "Big|Small");
    // An int with no definition before the condition compares as -1.
    assert.equal(resolveTextTemplates("<cond,int_0>3,Big,Small><int_0=5>"), "Small");
    assert.equal(resolveTextTemplates("<cond,int_0<3,Lt,Ge><int_0=5>"), "Lt");
    // `!` on a bool with no definition before it, or on a str name, is false (native getBoolean).
    assert.equal(resolveTextTemplates("<cond,!bool_x,T,F><bool_x=1>"), "F");
    assert.equal(resolveTextTemplates("<cond,!bool_x,T,F>"), "F");
    assert.equal(resolveTextTemplates("<str_a=X><cond,!str_a,T,F>"), "F");
    // A definition inside the chosen branch counts from there on.
    assert.equal(resolveTextTemplates("<int_0=1><cond,int_0=1,<int_0=7>,N><int_0>"), "7");
});
