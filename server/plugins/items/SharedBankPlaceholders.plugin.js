/**
 * Items with no bank placeholder of their own that use another form's, as seen on live
 * (docs/bank-placeholders.md). The cache does not record the link.
 */
const FAMILIES = require("./data/shared-bank-placeholders.json");

const BY_ITEM = new Map();
for (const { placeholderOf, items } of FAMILIES) {
  const family = { placeholderId: placeholderOf, itemIds: [placeholderOf, ...items] };
  for (const id of family.itemIds) BY_ITEM.set(id, family);
}

function placeholderIdentity(event) {
  const family = BY_ITEM.get(event.itemId);
  if (!family) return;
  event.placeholderId = family.placeholderId;
  event.itemIds = [...family.itemIds];
}

module.exports = {
  name: "SharedBankPlaceholders",
  members: true,
  description: "Bank placeholders that several forms of an item share: charged, empty, locked and part-built forms.",
  register(api) {
    api.onCustomEvent(api.core.Bank.PLACEHOLDER_IDENTITY_EVENT, placeholderIdentity);
  },
};
