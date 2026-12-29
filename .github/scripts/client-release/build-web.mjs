import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const protocolSource = readFileSync(new URL("../../../client/network/serverConnection/protocolCompatibility.ts", import.meta.url), "utf8");
const protocolVersion = Number(protocolSource.match(/^export const WIRE_PROTOCOL_VERSION = (\d+);/m)?.[1]);
if (!(protocolVersion > 0)) throw new Error("Could not read the client's wire protocol version");
// Login refuses a client on another cache revision, so releases are matched on both.
const cacheRevision = Number(readFileSync(new URL("../../../server/target.txt", import.meta.url), "utf8").match(/^osrs-(\d+)_/)?.[1]);
if (!(cacheRevision > 0)) throw new Error("Could not read the cache revision");
const result = spawnSync("yarn", ["build"], {
    cwd: fileURLToPath(new URL("../../../client/", import.meta.url)),
    env: {
        ...process.env,
        PUBLIC_URL: "/",
        REACT_APP_SERVERS_JSON: "[]",
        REACT_APP_DEFAULT_WS_URL: "",
        REACT_APP_DEFAULT_SERVER_ADDRESS: "",
        REACT_APP_DEFAULT_SERVER_NAME: "",
        REACT_APP_DEFAULT_SERVER_SECURE: "",
    },
    stdio: "inherit",
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
// Keep the release's cache selection, without putting game cache data in the bundle.
const output = new URL("../../../client/build/caches/", import.meta.url);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
cpSync(new URL("../../../server/caches/caches.json", import.meta.url), new URL("caches.json", output));

writeFileSync(new URL("../../../client/build/client-release.json", import.meta.url), JSON.stringify({ protocolVersion, cacheRevision }) + "\n");
