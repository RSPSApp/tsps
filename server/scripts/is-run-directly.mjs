import fs from "node:fs";
import { fileURLToPath } from "node:url";

/** Whether the module at `url` is the script node was started with, also when its path goes through a linked folder. */
export function isRunDirectly(url) {
  if (!process.argv[1]) return false;
  try {
    const [started, module] = [process.argv[1], fileURLToPath(url)].map((file) => fs.realpathSync.native(file));
    return started === module;
  } catch {
    return false;
  }
}
