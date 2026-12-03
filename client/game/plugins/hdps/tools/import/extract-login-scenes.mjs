import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [clientJar, output] = process.argv.slice(2);
if (!clientJar || !output) throw new Error("Usage: extract-login-scenes.mjs /absolute/client-main.jar /absolute/login-scenes.json");

const classes = fs.mkdtempSync(path.join(os.tmpdir(), "hdps-login-scenes-"));
try {
    const jar = path.resolve(clientJar);
    const extractor = fileURLToPath(new URL("./ExtractLoginScenes.java", import.meta.url));
    const npcs = fileURLToPath(new URL("./ExtractLoginNpcs.java", import.meta.url));
    execFileSync("javac", ["--release", "17", "-cp", jar, "-d", classes, extractor, npcs], { stdio: "inherit" });
    const json = execFileSync("java", ["-cp", classes + path.delimiter + jar, "hdos.ExtractLoginScenes"], { encoding: "utf8" });
    const source = JSON.parse(json);
    if (!source.tracks.length) throw new Error("No usable desktop login camera tracks were captured");
    fs.writeFileSync(output, json);
    console.log(`Captured ${source.tracks.length} desktop login camera tracks.`);
} finally {
    fs.rmSync(classes, { recursive: true, force: true });
}
