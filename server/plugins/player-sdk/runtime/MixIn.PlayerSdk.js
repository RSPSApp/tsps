"use strict";

// Puts the methods of topic classes on a class's prototype: one class (PlayerSDK, ClientQueries, PlayerActions) whose methods
// live in files by group and topic (client/read, client/queries, client/write, client/actions, data, admin). A name defined
// twice is an error, so a method has exactly one home.

function install(target, mixins) {
  for (const mixin of mixins) {
    for (const name of Reflect.ownKeys(mixin.prototype)) {
      if (name === "constructor") continue;
      if (Object.hasOwn(target.prototype, name)) throw new Error(`${target.name}.${String(name)} is defined twice (${mixin.name})`);
      Object.defineProperty(target.prototype, name, Object.getOwnPropertyDescriptor(mixin.prototype, name));
    }
  }
}

module.exports = { install };
