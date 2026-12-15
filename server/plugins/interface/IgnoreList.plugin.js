// Add and remove are ignore_add / ignore_del in the client, sent as add_ignore and
// remove_ignore. FriendsChatManager.handleRelationAction stores them on the account,
// and PlayerRelations hides that player's public chat, private messages, and friends chat.

module.exports = {
  name: "IgnoreList",
  description: "The ignore list is handled by FriendsChatManager and PlayerRelations.",
  register(api) {},
};
