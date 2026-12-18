import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { prepareCache } from "./prepare-cache.mjs";

test("a complete source snapshot is immutable, deterministic and owned by the plugin asset output", () => {
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "hdps-cache-package-"));
    try {
        const source = path.join(temporary, "source"), output = path.join(temporary, "assets");
        fs.mkdirSync(source);
        fs.writeFileSync(path.join(source, "main_file_cache.dat2"), Buffer.alloc(4 * 1024 * 1024 + 5, 7));
        fs.writeFileSync(path.join(source, "main_file_cache.idx255"), Buffer.from([0, 0, 1, 0, 0, 1]));
        fs.writeFileSync(path.join(source, "main_file_cache.dat2v"), "temporary journal");
        const translations = path.join(temporary, "translations.json.gz");
        fs.writeFileSync(translations, "translated references");
        const first = prepareCache(source, output, translations);
        const second = prepareCache(source, output, translations);
        assert.equal(first.directory, second.directory);
        assert.deepEqual(first.manifest.files.map(file => file.path), [
            "cache/main_file_cache.dat2", "cache/main_file_cache.idx255", "translations.json.gz", "LICENSE.runelite",
        ]);
        assert.equal(first.manifest.files.find(file => file.path.endsWith(".dat2")).chunks.length, 2);
        assert.equal(fs.existsSync(path.join(first.directory, "cache/main_file_cache.dat2v")), false);
        const snapshotIndex = path.join(first.directory, "cache/main_file_cache.idx255");
        const correctIndex = fs.readFileSync(snapshotIndex);
        fs.chmodSync(snapshotIndex, 0o644);
        fs.writeFileSync(snapshotIndex, Buffer.alloc(correctIndex.length));
        assert.throws(() => prepareCache(source, output, translations), /Damaged cache snapshot: cache\/main_file_cache.idx255/);
        fs.rmSync(snapshotIndex);
        assert.throws(() => prepareCache(source, output, translations), /Damaged cache snapshot: cache\/main_file_cache.idx255/);
        fs.writeFileSync(snapshotIndex, correctIndex, { mode: 0o444 });
        const loginScenes = path.join(temporary, "desktop-scenes.json");
        const sceneData = '{"format":1,"tracks":[]}';
        fs.writeFileSync(loginScenes, sceneData);
        const withLogin = prepareCache(source, output, translations, loginScenes);
        assert.notEqual(withLogin.directory, first.directory);
        const sceneFile = withLogin.manifest.files.find(file => file.path === "login-scenes.json");
        assert.equal(sceneFile.sha256, createHash("sha256").update(sceneData).digest("hex"));
        assert.equal(fs.readFileSync(path.join(withLogin.directory, sceneFile.path), "utf8"), sceneData);
        const original = fs.readFileSync(path.join(source, "main_file_cache.dat2"));
        fs.writeFileSync(path.join(source, "main_file_cache.dat2"), "updated source");
        const snapshot = fs.readFileSync(path.join(first.directory, "cache/main_file_cache.dat2"));
        assert.deepEqual(snapshot, original, "updating the original installation cannot mutate a published snapshot");
        assert.equal(createHash("sha256").update(snapshot).digest("hex"), first.manifest.files.find(file => file.path.endsWith(".dat2")).sha256);
    } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
});
