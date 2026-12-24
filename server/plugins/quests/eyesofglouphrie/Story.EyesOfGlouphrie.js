/**
 * Hangs scenes on the steps of Hazelmere's story. The transcript tells what they show in lines of its own, which are left out
 * once the scene has been played. `scenes`: { begin, end?, play(player, done) }, by the transcript's step ids; without
 * `end` the story goes on with the next step.
 */
function createStory({ page, isNarrator, scenes }) {
  /** The step the story is skipping to, by player. */
  const skippingTo = new WeakMap();
  const inStory = (event) => isNarrator(event.npcId) && event.playing?.page === page;

  function action(event) {
    if (!inStory(event)) return;
    const { player, stepId } = event;
    const end = skippingTo.get(player);
    if (end) {
      event.handled = true;
      if (stepId === end) skippingTo.delete(player);
      return;
    }
    const scene = scenes.find(({ begin }) => begin === stepId);
    if (!scene) return;
    event.handled = true;
    event.wait = (resume) => scene.play(player, () => {
      if (scene.end) skippingTo.set(player, scene.end);
      resume();
    });
  }

  function line(request) {
    if (inStory(request) && skippingTo.has(request.player)) request.skip = true;
  }

  return { action, line };
}

module.exports = { createStory };
