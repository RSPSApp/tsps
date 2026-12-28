/**
 * The Medallion of the Deep (docs/medallion-of-the-deep.md): eight fragments from the Sailing islands, the waterlogged
 * journal that tells how they fit, and putting them together. What it does when worn is with each dive that asks for it.
 */
const State = require("./medallionofthedeep/State.MedallionOfTheDeep");
const Assembly = require("./medallionofthedeep/Assembly.MedallionOfTheDeep");
const Fragments = require("./medallionofthedeep/Fragments.MedallionOfTheDeep");
const Journal = require("./medallionofthedeep/Journal.MedallionOfTheDeep");

module.exports = {
  name: "MedallionOfTheDeep",
  description: "The Medallion of the Deep: its fragments on the Sailing islands, the waterlogged journal in the Pandemonium's crate, and assembling the eight pieces.",
  members: true,
  register(api) {
    State.attach(api);
    Fragments.attach(api);
    Journal.attach(api);
    Assembly.attach(api);
  },
};
