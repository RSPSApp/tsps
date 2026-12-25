/** What Thieving's units share: the plugin api and its core, handed over once when the plugin registers. */
let bound = null;

function bind(api) {
  bound = api;
}

module.exports = {
  bind,
  get api() { return bound; },
  get core() { return bound.core; },
};
