const path = require("node:path");
const Assets = require("../cache-editor/Assets.CacheEditor.cjs");
const { HttpError } = require("./Http.WorldAdmin");
const ROOT = path.resolve(__dirname, "../../..");

function spriteRoutes(request, response, url) {
  if (url.pathname !== "/api/sprites") return false;
  if (request.method !== "GET") throw new HttpError(405, "Method not allowed");
  const id = Number(url.searchParams.get("id"));
  if (!Number.isSafeInteger(id) || id < Assets.ASSET_KINDS.sprite.start) throw new HttpError(400, "Invalid custom sprite ID.");
  const image = Assets.sprite(ROOT, id);
  if (!image) throw new HttpError(404, "Sprite not found.");
  response.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  response.end(Buffer.from(image.png, "base64"));
  return true;
}
module.exports = { spriteRoutes };
