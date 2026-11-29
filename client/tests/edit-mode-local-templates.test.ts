import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createEditorTemplateLibrary } from "../game/plugins/editmode/EditorTemplates";
import { parseAreaStamp, planAreaStamp, stampSize } from "../game/plugins/editmode/AreaStamp";

const bundledDirectory = path.resolve(__dirname, "../game/plugins/editmode/generation/templates");
const directoryContext = (directory: string) => Object.assign((key: string) => JSON.parse(fs.readFileSync(path.join(directory, key), "utf8")), {
    keys: () => fs.readdirSync(directory).filter(name => name.endsWith(".json")).map(name => `./${name}`),
});
const bundled = createEditorTemplateLibrary(directoryContext(bundledDirectory));
const loadEditorTemplateCatalog = () => bundled.catalog();
const loadEditorTemplate = (name: string) => bundled.load(name);

test("built-in templates load and stamp offline on every rotation", async () => {
    const fetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("Offline: templates must be bundled with the editor"); };
    try {
        const catalog = await loadEditorTemplateCatalog();
        assert.deepEqual(catalog.map(({ name }) => name), ["varrock-house-a", "varrock-house-west", "varrock-tent"]);
        const destination = { tileX: 4096, tileY: 4096, plane: 0 };
        for (const entry of catalog) {
            const area = parseAreaStamp(await loadEditorTemplate(entry.name));
            assert.equal(area.width, entry.width);
            assert.equal(area.height, entry.height);
            assert.ok(area.objects.length && area.floors.length, "captured objects and terrain remain available");
            for (let turns = 0; turns < 4; turns++) {
                const plan = planAreaStamp(area, destination, { turns, terrain: "floors", interactive: true }, () => ({
                    sizeX: 1, sizeY: 1, interactive: false,
                }));
                const [width, height] = stampSize(area, turns);
                const placements = plan.edits.filter(edit => edit.kind === "place");
                assert.ok(placements.length > 0);
                assert.ok(placements.every(edit => edit.tileX >= destination.tileX && edit.tileX < destination.tileX + width &&
                    edit.tileY >= destination.tileY && edit.tileY < destination.tileY + height), "rotated template stays inside its footprint");
            }
        }
    } finally {
        globalThis.fetch = fetch;
    }
});

test("template instances are independent and unknown names cannot escape the bundled library", async () => {
    const first = await loadEditorTemplate("varrock-tent") as { objects: { id: number }[] };
    const original = first.objects[0].id;
    first.objects[0].id = -1;
    const second = await loadEditorTemplate("varrock-tent") as typeof first;
    assert.equal(second.objects[0].id, original, "editing one loaded template does not corrupt the preset");
    const catalog = await loadEditorTemplateCatalog();
    const planes = [...catalog[0].source.planes];
    catalog[0].source.planes.length = 0;
    assert.deepEqual((await loadEditorTemplateCatalog())[0].source.planes, planes);
    for (const name of ["../world", "__proto__", "missing-template"]) {
        await assert.rejects(loadEditorTemplate(name), /No template/);
    }
});

test("a fourth committed capture is discovered from the template directory without a manual import", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "editor-templates-"));
    try {
        for (const file of fs.readdirSync(bundledDirectory)) fs.copyFileSync(path.join(bundledDirectory, file), path.join(directory, file));
        fs.copyFileSync(path.join(bundledDirectory, "varrock-tent.json"), path.join(directory, "new-captured-template.json"));
        const library = createEditorTemplateLibrary(directoryContext(directory));
        assert.equal((await library.catalog()).length, 4);
        assert.ok((await library.catalog()).some(entry => entry.name === "new-captured-template"));
        assert.ok(parseAreaStamp(await library.load("new-captured-template")).objects.length > 0);
    } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test("development captures merge over bundled templates and load by name, with an offline fallback", async () => {
    const template = JSON.parse(fs.readFileSync(path.join(bundledDirectory, "varrock-tent.json"), "utf8"));
    const requests: (string | undefined)[] = [];
    let offline = false;
    let captureAvailable = false;
    const captured = { ...template, name: "runtime-capture", about: "A newly captured template" };
    const library = createEditorTemplateLibrary(directoryContext(bundledDirectory), async name => {
        requests.push(name);
        if (offline) throw new Error("Development server offline");
        if (name) return captured;
        return [
            ...(captureAvailable ? [{ ...captured, objects: captured.objects.length, tiles: captured.tiles.length }] : []),
            { name: "varrock-tent", width: 7, height: 7, about: "Updated server capture", objects: 1, tiles: 1, source: template.source },
        ];
    });
    assert.equal((await library.catalog()).length, 3);
    captureAvailable = true;
    const catalog = await library.catalog();
    assert.equal(catalog.length, 4, "server captures supplement rather than replace bundled templates");
    assert.equal(catalog.find(entry => entry.name === "varrock-tent")?.about, "Updated server capture", "runtime captures override the matching bundled name");
    assert.equal((await library.load("runtime-capture") as typeof captured).about, captured.about);
    assert.deepEqual(requests, [undefined, undefined, "runtime-capture"], "reopening the library refreshes development captures without a page rebuild");
    offline = true;
    assert.deepEqual((await library.catalog()).map(entry => entry.name), (await bundled.catalog()).map(entry => entry.name));
    assert.ok(parseAreaStamp(await library.load("varrock-tent")).objects.length > 0, "bundled templates still place when the dev API is unavailable");
    await assert.rejects(library.load("runtime-capture"), /No template/);
    const count = requests.length;
    await assert.rejects(library.load("../invalid"), /No template/);
    assert.equal(requests.length, count, "invalid names never reach the development endpoint");
});
