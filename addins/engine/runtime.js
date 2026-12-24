"use strict";

// What one extended file uses while it runs, on the server and in the client. code.cjs puts the calls into main's code:
// `fn` for a function, `value` for a variable, `members` for a class and `finish` for what the file exports.

/**
 * `layers`: [{ addin, make, keys }], in the order they apply; `make` is what the addin's extend file exports and `keys` the names
 * that this addin may change (a clash leaves some out). `live`: { name: () => value }, the file's own names.
 */
function create(target, layers, live, api, onError) {
  const report = onError ?? ((addin, error) => console.error(`[addins] ${addin}: ${target}: ${error?.stack ?? error}`));
  const active = [];
  for (const layer of layers) {
    const below = {};
    const main = new Proxy({}, {
      get: (_, name) => name === "super" ? below : name === "addin" ? { name: layer.addin, ...api } : live[name]?.(),
      has: (_, name) => name === "super" || name === "addin" || Object.hasOwn(live, name),
      set: (_, name) => { throw new Error(`main.${String(name)} can't be assigned. Return "${String(name)}" from the extend file instead.`); },
    });
    try {
      const made = layer.make(main);
      if (!made || typeof made !== "object") throw new Error("the extend file must return an object");
      active.push({ ...layer, below, made });
    } catch (error) {
      report(layer.addin, error);
    }
  }

  /** The value of `key` after every layer; each layer sees the one below it as main.super[key]. */
  function apply(key, original, check) {
    let current = original;
    for (const layer of active) {
      if (!layer.keys.includes(key)) continue;
      const property = Object.getOwnPropertyDescriptor(layer.made, key);
      if (!property) continue;
      layer.below[key] = current;
      try {
        const next = property.get ? property.get.call(layer.made) : property.value;
        check?.(next);
        current = next;
      } catch (error) {
        report(layer.addin, error);
      }
    }
    return current;
  }

  const mustBeFunction = (key) => (value) => {
    if (typeof value !== "function") throw new Error(`"${key}" is a function in main, so it must be one here`);
  };

  return {
    fn: (key, original) => apply(key, original, mustBeFunction(key)),
    value: (key, original) => apply(key, original),
    /** Methods and accessors of a class: `keys` are "Class.member". */
    members(name, type, keys) {
      for (const key of keys) {
        const member = key.slice(name.length + 1);
        const owner = Object.hasOwn(type.prototype ?? {}, member) ? type.prototype : type;
        const property = Object.getOwnPropertyDescriptor(owner, member);
        if (!property) continue;
        if (property.get) property.get = apply(key, property.get, mustBeFunction(key));
        else property.value = apply(key, property.value, typeof property.value === "function" ? mustBeFunction(key) : undefined);
        Object.defineProperty(owner, member, property);
      }
    },
    /** "exports.name": a property of what the file exports, such as a plugin's register. */
    finish(exported, keys) {
      for (const key of keys) {
        const name = key.slice("exports.".length);
        exported[name] = apply(key, exported[name], typeof exported[name] === "function" ? mustBeFunction(key) : undefined);
      }
    },
  };
}

module.exports = { create };
