import * as fs from "fs";
import * as path from "path";

/**
 * Loads the addins in addins/installed (addins/README.md). Server.ts imports this before anything else, because an addin can
 * extend any file that comes after it. Only the server itself starts them: a test or a script that loads a part of the server
 * runs main as it is, unless TSPS_ADDINS=on. TSPS_ADDINS=off starts the server without addins.
 */
const isServer = /[\\/]Server\.[jt]s$/.test(require.main?.filename ?? "");
const wanted = process.env.TSPS_ADDINS ?? (isServer ? "on" : "off");
const engine = path.resolve(__dirname, __filename.endsWith(".ts") ? "../../../../../addins/engine/start.cjs" : "../../addins/engine/start.cjs");

if (wanted !== "off" && fs.existsSync(engine)) {
    require(engine).start({ compiled: !__filename.endsWith(".ts") });
}
