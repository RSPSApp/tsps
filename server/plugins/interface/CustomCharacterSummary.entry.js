module.exports = {
  name: "CustomCharacterSummary",
  description: "Adds the custom Character Summary and combat XP toggle to the side journal.",
  dependsOn: ["SideJournalDefaults"],
  register: require("./sidejournaldefaults/Summary.SideJournalDefaults"),
};
