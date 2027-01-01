import assert from "node:assert/strict";
import { test } from "node:test";
import { Angle } from "@runelite/api/coords/Angle";
import { WorldArea } from "@runelite/api/coords/WorldArea";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { EquipmentInventorySlot } from "@runelite/api/EquipmentInventorySlot";
import { Experience } from "@runelite/api/Experience";
import { ItemContainer } from "@runelite/api/Item";
import { MenuAction } from "@runelite/api/MenuAction";
import { LinkBrowser } from "@runelite/client/util/LinkBrowser";
import { QuantityFormatter } from "@runelite/client/util/QuantityFormatter";
import { Text } from "@runelite/client/util/Text";
import { WildcardMatcher } from "@runelite/client/util/WildcardMatcher";
import { Inventory } from "../rs/inventory/Inventory";

// RuneLite's small helpers, with the answers its Java gives.

test("WildcardMatcher compares the whole text, in any case", () => {
    const { matches } = WildcardMatcher;
    assert.ok(matches("goblin", "Goblin") && matches("*dragon", "Blue dragon") && matches("b*n", "Blue dragon") && matches("**", "") && matches("a.b*", "A.bc"));
    assert.ok(!matches("goblin", "Goblins") && !matches("dragon", "Blue dragon") && !matches("a.b", "axb") && !matches("(a", "a") && !matches("*a", "a\nb"));
});

test("QuantityFormatter", () => {
    const { quantityToStackSize, quantityToRSDecimalStack, parseQuantity, formatNumber } = QuantityFormatter;
    for (const [quantity, text] of [[0, "0"], [9450, "9,450"], [10_000, "10K"], [12_345, "12.3K"], [100_000, "100K"], [123_456, "123K"],
        [1_234_567, "1.23M"], [2_140_000_000, "2.14B"], [-12_345, "-12.3K"],
        [1_069_500, "1.06M"], [1_100_500, "1.10M"], [-0, "0"]] as const) assert.equal(quantityToStackSize(quantity), text);
    for (const [quantity, text, precise] of [[9450, "9450", "9450"], [10_000, "10K", "10K"], [12_999, "12.9K", "12.9K"], [8_329_999, "8.3M", "8.329M"],
        [2_147_483_647, "2.1B", "2.147B"], [-12_345, "-12,345", "-12,345"]] as const) {
        assert.deepEqual([quantityToRSDecimalStack(quantity), quantityToRSDecimalStack(quantity, true)], [text, precise]);
    }
    for (const [text, quantity] of [["1,234", 1234], ["20K", 20_000], ["1.5m", 1_500_000], ["-2B", -2_000_000_000], ["0.3K", 300]] as const) assert.equal(parseQuantity(text), quantity);
    for (const text of ["", "K", "5T", "1 000", ","]) assert.throws(() => parseQuantity(text), /properly formatted/);
    assert.deepEqual([formatNumber(10_123_351), formatNumber(5.6125), formatNumber(5.6135), formatNumber(-3)], ["10,123,351", "5.612", "5.614", "-3"]);
    assert.deepEqual([formatNumber(0.0005), formatNumber(0.0055), formatNumber(0.1875), formatNumber(0.5625)], ["0.001", "0.005", "0.188", "0.562"], "the exact value, not the shortest text");
});

test("Text", () => {
    assert.equal(Text.toCSV(["a", "b c", ""]), "a,b c,");
    assert.equal(Text.toCSV(new Set(["x"])), "x");
    assert.deepEqual([Text.sanitize("<img=2>Iron\u00A0Man"), Text.sanitize("Iron\u00A0Man"), Text.sanitize("<col=ff>x</col>")], ["Iron Man", "Iron Man", "<col=ff>x</col>"]);
    assert.equal(Text.unescapeJagex("<constructor><lt>x"), "<x");
    assert.deepEqual(["TOP_LEFT", "HEAD", "BELOW_8_TILES"].map(Text.titleCase), ["Top Left", "Head", "Below 8 Tiles"]);
    assert.equal(Text.unescapeJagex("<col=ff0000>a<lt>b<gt><at>c<nbh>d<br>e<n>f</col>"), "a<b>@c-d\ne\nf");
    assert.equal(Text.removeFormattingTags("<col=ff0000>a<lt>b<gt><at>c<nbh>d<br>e</col>"), "a<lt>b<gt><at>c<nbh>de");
    assert.equal(Text.toJagexName(" Iron\u00A0Man_a-b\u00E9 "), "Iron Man a b");
});

test("Text.matchesSearchTerms wants every term, and forgives a typo", () => {
    const keywords = ["dragon", "slayer", "quest"];
    assert.ok(Text.matchesSearchTerms(["drag", "quest"], keywords) && Text.matchesSearchTerms([], keywords));
    assert.ok(!Text.matchesSearchTerms(["drag", "cook"], keywords));
    assert.ok(Text.matchesSearchTerms(["dragno"], keywords), "two letters swapped");
    assert.ok(!Text.matchesSearchTerms(["nogard"], keywords) && !Text.matchesSearchTerms(["xyz"], keywords));
    assert.ok(Text.matchesSearchTerms(["ming"], ["mining"]), "the same start counts extra");
    assert.ok(!Text.matchesSearchTerms(["abba"], ["aaaa"]), "a letter counts once");
    assert.ok(!Text.matchesSearchTerms(["consructaon"], ["construction"]), "a long word's start counts less");
    assert.ok(Text.matchesSearchTerms(["dcecbce"], ["dcecbad"]), "the whole shared start counts");
    // The textbook pair: 0.961.
    assert.ok(Text.matchesSearchTerms(["marhta"], ["martha"]));
    // And one that stays under 0.9: 0.813.
    assert.ok(!Text.matchesSearchTerms(["dicksonx"], ["dixon"]));
});

test("LinkBrowser opens web pages only", () => {
    const opened: unknown[][] = [];
    const before = (globalThis as any).window;
    (globalThis as any).window = { open: (...args: unknown[]) => opened.push(args) };
    try {
        LinkBrowser.browse("https://oldschool.runescape.wiki/w/Bank");
        assert.deepEqual(opened, [["https://oldschool.runescape.wiki/w/Bank", "_blank", "noopener,noreferrer"]]);
        for (const url of ["javascript:alert(1)", "file:///etc", "wiki"]) assert.throws(() => LinkBrowser.browse(url), /Unsupported link/);
        assert.equal(opened.length, 1);
    } finally {
        (globalThis as any).window = before;
    }
});

test("Experience", () => {
    const { getXpForLevel, getLevelForXp, getCombatLevel, getCombatLevelPrecise } = Experience;
    assert.deepEqual([1, 2, 50, 99, 126].map(getXpForLevel), [0, 83, 101_333, 13_034_431, 188_884_740]);
    assert.deepEqual([0, 82, 83, 13_034_430, 13_034_431, 188_884_739, 200_000_000].map(getLevelForXp), [1, 1, 2, 98, 99, 125, 126]);
    for (const level of [0, 127, NaN]) assert.throws(() => getXpForLevel(level), /not a valid level/);
    assert.throws(() => getLevelForXp(-1), /negative/);
    assert.equal(getCombatLevel(99, 99, 99, 99, 99, 99, 99), 126);
    assert.equal(getCombatLevel(1, 1, 1, 10, 1, 1, 1), 3);
    assert.equal(getCombatLevelPrecise(1, 1, 1, 10, 1, 99, 1), 0.25 * 11 + 0.325 * 148);
    assert.equal(getCombatLevelPrecise(1, 1, 1, 10, 99, 1, 3), 0.25 * 12 + 0.325 * 148);
});

test("MenuAction.of, and the worn equipment's slots", () => {
    assert.deepEqual([MenuAction.of(23), MenuAction.of(-5), MenuAction.of(1500)], [MenuAction.WALK, MenuAction.UNKNOWN, MenuAction.RUNELITE]);
    assert.deepEqual([EquipmentInventorySlot.WEAPON, EquipmentInventorySlot.AMMO], [3, 13]);
    const store = new Inventory(4);
    store.setSlot(1, 995, 20);
    store.setSlot(3, 995, 5);
    const container = new ItemContainer(93, store);
    assert.deepEqual([container.find(995), container.find(1), container.count(), container.count(995), container.size()], [1, -1, 2, 25, 4]);
});

test("Angle", () => {
    const nearest = (...angles: number[]) => angles.map((angle) => new Angle(angle).getNearestDirection());
    assert.deepEqual(nearest(0, 512, 1024, 1536), ["SOUTH", "WEST", "NORTH", "EAST"]);
    assert.deepEqual(nearest(255, 256, 767, 768, 1791, 1792, 2047, 2048, -256, -257), ["SOUTH", "WEST", "WEST", "NORTH", "EAST", "SOUTH", "SOUTH", "SOUTH", "SOUTH", "EAST"]);
});

test("WorldArea", () => {
    const area = new WorldArea(10, 20, 3, 2, 1);
    assert.deepEqual([area.getX(), area.getY(), area.getWidth(), area.getHeight(), area.getPlane()], [10, 20, 3, 2, 1]);
    const at = (x: number, y: number, plane = 1) => new WorldPoint(x, y, plane);
    assert.deepEqual([at(10, 20), at(12, 21), at(13, 21), at(9, 19), at(11, 25), at(5, 20)].map((point) => area.distanceTo(point)), [0, 0, 1, 1, 4, 5]);
    assert.deepEqual([area.distanceTo(at(10, 20, 0)), area.distanceTo2D(at(10, 20, 0))], [Number.MAX_SAFE_INTEGER, 0]);
    assert.ok(area.contains(at(12, 21)) && !area.contains(at(13, 21)) && !area.contains(at(12, 21, 0)) && area.contains2D(at(12, 21, 0)));
    assert.ok(area.isInMeleeDistance(at(13, 21)) && !area.isInMeleeDistance(at(13, 22)) && !area.isInMeleeDistance(at(11, 20)) && !area.isInMeleeDistance(at(13, 21, 0)) && !area.isInMeleeDistance(null));
    const other = new WorldArea(at(12, 21), 5, 5);
    assert.ok(area.intersectsWith(other) && !area.intersectsWith(new WorldArea(13, 21, 5, 5, 1)) && !area.intersectsWith(new WorldArea(12, 21, 5, 5, 0)));
    assert.equal(new WorldArea(0, 0, 2, 2, 0).distanceTo(new WorldArea(5, 1, 2, 2, 0)), 4);
    assert.equal(new WorldArea(5, 1, 2, 2, 0).distanceTo(new WorldArea(0, 0, 2, 2, 0)), 4);
    const inside = new WorldPoint(4, 4, 0), room = new WorldArea(0, 0, 5, 5, 0), above = new WorldArea(0, 0, 5, 5, 1);
    assert.deepEqual([inside.distanceTo(room), new WorldPoint(7, 4, 0).distanceTo(room)], [0, 3]);
    assert.deepEqual([inside.isInArea(above, room), inside.isInArea(above), inside.isInArea(), inside.isInArea2D(above), inside.dx(1).isInArea2D(above)], [true, false, false, true, false]);
    assert.ok(area.toWorldPoint().equals(at(10, 20)));
    assert.deepEqual(area.toWorldPointList().map(({ x, y }) => [x, y]), [[10, 20], [10, 21], [11, 20], [11, 21], [12, 20], [12, 21]]);
    assert.ok(at(3, 4).toWorldArea().contains(at(3, 4)));
    assert.equal(at(3, 4).toWorldArea().distanceTo(at(4, 5).toWorldArea()), 1);
});
