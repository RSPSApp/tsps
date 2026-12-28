import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { before, beforeEach, test } from "node:test";
import { CacheIndexDat2 } from "../rs/cache/CacheIndex";
import { CacheSystem } from "../rs/cache/CacheSystem";
import type { CacheInfo } from "../rs/cache/CacheInfo";
import { Dat2CacheLoaderFactory } from "../rs/cache/loader/Dat2CacheLoaderFactory";
import type { ArchivedDefinitionBundle } from "../rs/config/ArchivedDefinitionRegistry";
import { DbRepository } from "../rs/config/db/DbRepository";
import { replaceDefinitionArchives } from "../custom/archives/ArchivedDefinitionStore";
import { ClientScriptLoader } from "../game/cs2/ClientScriptLoader";

// The shipped bundles against the shipped cache: what the 2026 Christmas event carries besides definitions.
const serverRoot = resolve(__dirname, "../../server");
process.chdir(serverRoot);
require(serverRoot + "/dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require(serverRoot + "/dist/game/cache/CachePipeline");
const read = (file: string) => JSON.parse(readFileSync(resolve(serverRoot, file), "utf8"));
const additions: ArchivedDefinitionBundle = read("data/definitions/cache-additions.json").bundles[0];
const event: ArchivedDefinitionBundle = read("plugins/world/seasonal/data/christmas-2026-archive.json").bundle;
const PAPER = 35084, PAPER_MODEL = 63085, LOCK = 17370, ITEM_TRANSMOG = 34, DIANGO_ENUM = 708, DIANGO_SCRIPT = 450, MAIN_VARBIT = 17000;
let factory: Dat2CacheLoaderFactory, system: CacheSystem;

before(async () => {
    await CachePipeline.initialize(serverRoot);
    const active = CachePipeline.getActive();
    const info: CacheInfo = { name: active.name, game: "oldschool", environment: "live", revision: active.revision, timestamp: active.timestamp, size: 0 };
    const indices = [];
    for (const id of [0, 1, 2, 3, 7, 8, 9, 12, 22]) indices[id] = CacheIndexDat2.fromStore(id, CachePipeline.getStore());
    system = new CacheSystem(indices);
    factory = new Dat2CacheLoaderFactory(info, "dat2", system);
});
beforeEach(() => replaceDefinitionArchives([]));

test("an item the cache lacks is drawn from the model its bundle carries", () => {
    const models = factory.getModelLoader(), items = factory.getObjTypeLoader();
    assert.equal(models.getModel(PAPER_MODEL), undefined);
    replaceDefinitionArchives([additions]);
    items.clearCache();
    const paper = items.load(PAPER);
    assert.equal(paper.name, "Wrapping paper");
    assert.ok(models.getModel(paper.model), "the inventory model");
    assert.ok(models.getModel(paper.maleModel), "the worn model");
});

test("a carried enum and DB row replace or join the cache's own until the bundle goes", () => {
    const enums = factory.getEnumTypeLoader()!, slots = () => enums.load(DIANGO_ENUM).outputCount;
    const db = new DbRepository(system, () => factory.getArchivedDbRows());
    const native = slots(), styles = db.getRows(ITEM_TRANSMOG).length;
    assert.equal(db.getRowById(LOCK), undefined);
    replaceDefinitionArchives([additions, event]);
    enums.clearCache();
    assert.equal(slots(), native + 3, "Diango lists the paper and both pyjamas");
    assert.equal(db.getRows(ITEM_TRANSMOG).length, styles + 4, "the paper's four styles");
    assert.ok(db.getRowById(LOCK), "the event's lock");
    replaceDefinitionArchives([]);
    enums.clearCache();
    assert.equal(slots(), native);
    assert.equal(db.getRows(ITEM_TRANSMOG).length, styles);
    assert.equal(db.getRowById(LOCK), undefined);
});

test("an event's varbit is defined only while its bundle is installed", () => {
    const varbits = factory.getVarBitTypeLoader();
    const bits = () => { const { baseVar, startBit, endBit } = varbits.load(MAIN_VARBIT); return [baseVar, startBit, endBit]; };
    const native = bits();
    replaceDefinitionArchives([additions, event]);
    assert.deepEqual(bits(), [6276, 0, 7]);
    replaceDefinitionArchives([]);
    assert.deepEqual(bits(), native);
    assert.notEqual(native[0], 6276);
});

test("a carried client script runs in place of the cache's, also one parsed before", () => {
    const loader = new ClientScriptLoader({ getCacheSystem: () => system, getArchivedScript: (id: number) => factory.getArchivedFile("script", id) } as never);
    const constants = () => [...loader.load(DIANGO_SCRIPT)!.intOperands];
    const native = constants();
    assert.ok(native.includes(231) && !native.includes(234), "the cache draws Diango's slots up to 231");
    replaceDefinitionArchives([additions]);
    assert.ok(constants().includes(234), "the bundle's draws up to 234");
    replaceDefinitionArchives([]);
    assert.deepEqual(constants(), native);
});
