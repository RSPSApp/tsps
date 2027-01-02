import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import * as DBTableID from "@runelite/api/gameval/DBTableID";
import * as InterfaceID from "@runelite/api/gameval/InterfaceID";
import * as ItemID from "@runelite/api/gameval/ItemID";
import * as SpriteID from "@runelite/api/gameval/SpriteID";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { IndexType } from "../rs/cache/IndexType";
import { DbRepository } from "../rs/config/db/DbRepository";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";
import { modules, readConstants } from "../../scripts/gen-gameval";

// RuneLite's names for the game's ids, and the generator that reads them from its Java. The Java below is made up.

test("classes of ids inside a class keep their names", () => {
    const constants = readConstants(`/* Copyright { */
package net.runelite.api.gameval;

@SuppressWarnings("unused")
public final class ThingID
{
	public static final int BANK = 12; // the bank
	public static final int NONE = -1;
	public static final int BANK = 13;

	public static final class Bank
	{
		/**
		 * integer
		 */
		public static final int ITEMS = 0x000c_0003;
		public static final int _0 = 7;
		public static final int TITLE = _0;

		public static final class Row
		{
			public static final int FIRST = 1;
		}
	}
}
`);
    assert.deepEqual([...modules("ThingID", constants, "// Made.\n")], [["ThingID", `// Made.

export const BANK = 12;
export const NONE = -1;
export const Bank = {
    ITEMS: 0x000c_0003,
    _0: 7,
    TITLE: 7,
    Row: {
        FIRST: 1,
    },
} as const;
`]]);
    // Java it can't read is an error, never a name left out or misplaced.
    for (const line of ["public static final long BIG = 1L;", "@Deprecated public static final int OLD = 5;", "{ public static final int X = 5;", "class In {}", "public static final int ALL = 0xffff_ffff;", "{"]) {
        assert.throws(() => readConstants(`public final class ThingID\n{\n${line}\n`), /gen-gameval/, line);
    }
});

test("a large class is a module of its own, so a bundle can leave its ids out", () => {
    const large = new Map(Array.from({ length: 1000 }, (_, id) => [`THING_${id}`, String(id)]));
    const files = modules("ThingID", new Map([["Cert", large]]), "// Made.\n");
    assert.equal(files.get("ThingID"), '// Made.\n\nexport * as Cert from "./ThingID.Cert";\n');
    assert.match(files.get("ThingID.Cert")!, /^\/\/ Made\.\n\nexport const THING_0 = 0;\n/);
    // A database table's ids are mostly in its Row.
    const table = modules("TableID", new Map([["Action", new Map<string, any>([["ID", "5"], ["Row", large]])]]), "// Made.\n");
    assert.deepEqual([...table.keys()], ["TableID.Action.Row", "TableID.Action", "TableID"]);
    assert.equal(table.get("TableID.Action"), '// Made.\n\nexport const ID = 5;\nexport * as Row from "./TableID.Action.Row";\n');
});

test("the ids plugins use", () => {
    assert.equal(InterfaceID.Bankmain.ITEMS >> 16, InterfaceID.BANKMAIN);
    assert.equal(ItemID.Cert.MAGIC_LOGS, ItemID.MAGIC_LOGS + 1);
    assert.equal(SpriteID.Staticons.ATTACK, SpriteID.Staticons._0);
});

const noCache = !fs.existsSync(path.resolve(__dirname, "../../server/caches/caches.json")) && "no server/caches";

test("they are those of our cache", { skip: noCache }, () => {
    const info = loadCacheList(loadCacheInfos()).latest;
    const cache = CacheSystem.fromFiles(info, loadCache(info).files);
    const interfaces = cache.getIndex(IndexType.DAT2.interfaces);
    const db = new DbRepository(cache), tables = db.getTables();
    let known = 0, all = 0;
    const count = (isKnown: boolean) => { all++; if (isKnown) known++; };
    for (const components of Object.values(InterfaceID)) {
        if (typeof components === "number") continue;
        const group = Object.values(components)[0] >> 16;
        const files = interfaces.archiveExists(group) ? new Set(interfaces.getArchive(group)!.fileIds) : undefined;
        for (const component of Object.values(components)) count(component >> 16 === group && files?.has(component & 0xffff) === true);
    }
    for (const { ID, Row, ...columns } of Object.values(DBTableID) as { ID: number; Row?: Record<string, number> }[]) {
        const rows = new Set(db.getRows(ID).map((row) => row.id));
        for (const column of Object.values(columns) as number[]) count(tables.get(ID)?.getColumn(column) !== undefined);
        for (const row of Object.values(Row ?? {})) count(rows.has(row));
    }
    // Not all: the cache may be newer than RuneLite's release.
    assert.ok(all > 40_000 && known > all * 0.95, `${known} of ${all}`);
});
