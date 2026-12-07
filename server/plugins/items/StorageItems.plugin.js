"use strict";

/**
 * Storage items (docs/storage-items.md): containers whose contents are kept on the player; gathering skills fill the
 * open ones through `storage:gather`, and smelting, Construction and fishing bait use them through `storage:amount` /
 * `storage:take`. Each container lives in ./storage/. This plugin loads on every world with the events they share and
 * the Forestry kit, a free-to-play item (Wiki: Free-to-play); StorageItemsMembers.plugin.js adds the members ones.
 */
const Storage = require("./storage/Common.StorageItems");

module.exports = {
  name: "StorageItems",
  description: "Adds the Forestry kit and what every storage item shares.",
  register(api) {
    Storage.init(api);
    require("./storage/Events.StorageItems")(api);
    require("./storage/ForestryKit.StorageItems")(api);
  },
};
