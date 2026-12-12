import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const CHUNK_BYTES = 4 * 1024 * 1024;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

function verifyCacheFile(target, file, message) {
    try {
        const descriptor = fs.openSync(target, "r");
        try {
            if (fs.fstatSync(descriptor).size !== file.size) throw new Error("Unexpected file size");
            const block = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, file.size));
            for (const chunk of file.chunks) {
                if (fs.readSync(descriptor, block, 0, chunk.size, chunk.offset) !== chunk.size ||
                    hash(block.subarray(0, chunk.size)) !== chunk.sha256) throw new Error("Chunk verification failed");
            }
        } finally { fs.closeSync(descriptor); }
    } catch (error) {
        throw new Error(message + file.path, { cause: error });
    }
}

export function prepareCache(sourceDirectory, outputDirectory, translations, loginScenes) {
    const names = fs.readdirSync(sourceDirectory).filter(name => /^main_file_cache\.(?:dat2|idx\d+)$/.test(name)).sort();
    if (!names.includes("main_file_cache.dat2") || !names.includes("main_file_cache.idx255")) throw new Error("A complete DAT2 cache is required");
    const inputs = names.map(name => ({ source: path.join(sourceDirectory, name), path: "cache/" + name }));
    if (translations) inputs.push(
        { source: path.resolve(translations), path: "translations.json.gz" },
        { source: fileURLToPath(new URL("../LICENSE.runelite", import.meta.url)), path: "LICENSE.runelite" },
    );
    if (loginScenes) inputs.push({ source: path.resolve(loginScenes), path: "login-scenes.json" });
    const files = inputs.map(input => {
        const source = input.source, name = path.basename(source);
        const size = fs.statSync(source).size;
        if (!size || input.path.startsWith("cache/") && name !== "main_file_cache.dat2" && size % 6) throw new Error("Invalid cache file: " + name);
        const descriptor = fs.openSync(source, "r"), digest = createHash("sha256"), chunks = [];
        const block = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, size));
        try {
            for (let offset = 0; offset < size;) {
                const bytes = fs.readSync(descriptor, block, 0, Math.min(block.length, size - offset), offset);
                if (!bytes) throw new Error("Truncated cache file: " + name);
                const data = block.subarray(0, bytes);
                digest.update(data); chunks.push({ offset, size: bytes, sha256: hash(data) }); offset += bytes;
            }
        } finally { fs.closeSync(descriptor); }
        return { path: input.path, size, sha256: digest.digest("hex"), chunks };
    });
    const version = hash(Buffer.from(JSON.stringify(files.map(file => [file.path, file.size, file.sha256]))));
    const destination = path.join(outputDirectory, "hdps", version);
    const manifest = { format: 1, pluginId: "hdps", version, label: "HDPS native cache",
        bytes: files.reduce((total, file) => total + file.size, 0), files };
    const encoded = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
    if (!fs.existsSync(destination)) {
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        const staging = fs.mkdtempSync(path.join(path.dirname(destination), ".hdps-cache-"));
        try {
            fs.mkdirSync(path.join(staging, "cache"));
            for (const [index, file] of files.entries()) {
                const target = path.join(staging, file.path);
                // A separate snapshot survives later updates to the installed HDOS cache.
                fs.copyFileSync(inputs[index].source, target, fs.constants.COPYFILE_FICLONE);
                verifyCacheFile(target, file, "Source changed while preparing: ");
                fs.chmodSync(target, 0o444);
            }
            fs.writeFileSync(path.join(staging, "manifest.json"), encoded, { flag: "wx" });
            fs.renameSync(staging, destination);
        } finally { fs.rmSync(staging, { recursive: true, force: true }); }
    } else {
        if (!fs.readFileSync(path.join(destination, "manifest.json")).equals(encoded)) {
            throw new Error("The existing cache snapshot does not match its manifest");
        }
        for (const file of files) verifyCacheFile(path.join(destination, file.path), file, "Damaged cache snapshot: ");
    }
    return { directory: destination, manifest, manifestSha256: hash(encoded) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [source, output, translations, loginScenes] = process.argv.slice(2);
    if (!source || !output) throw new Error("Usage: node prepare-cache.mjs /absolute/native-cache /absolute/plugin-assets-output [translations.json.gz [login-scenes.json]]");
    const result = prepareCache(path.resolve(source), path.resolve(output), translations, loginScenes);
    console.log(JSON.stringify({ directory: result.directory, bytes: result.manifest.bytes,
        files: result.manifest.files.length, manifestSha256: result.manifestSha256 }, null, 2));
}
