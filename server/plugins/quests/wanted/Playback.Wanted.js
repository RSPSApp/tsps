/**
 * The CommOrb's dossier playbacks (Wanted!).
 *
 * The generated transcript dump carries each dossier (Transcript:Wanted!, CommOrb Files > Playback)
 * as message steps, one per Wiki paragraph, its `<br/>` breaks as "\n". No recording or cache
 * interface shows how live draws a dossier, so (ours) each paragraph plays as message boxes: its
 * Wiki lines kept as drawn lines, up to a chatbox page (ChatTextLayout.LINES_PER_PAGE) per box, a
 * paragraph always starting a new box. The observation records keep playing from the dump.
 */
module.exports = function createWantedPlayback(api, { startTranscript, page, savantNpcId, variants }) {
  const LINES_PER_BOX = api.core?.ChatTextLayout?.LINES_PER_PAGE ?? 4;

  /** One message-box step per box; `styled` (the lines joined as drawn lines) is what the runtime draws. */
  function dossierSteps(steps) {
    const boxes = [];
    for (const step of steps) {
      if (step?.type !== "message") continue;
      const plain = String(step.text).split("\n");
      const drawn = String(step.styled ?? step.text).split("\n");
      for (let first = 0; first < drawn.length; first += LINES_PER_BOX) {
        boxes.push({
          type: "message",
          text: plain.slice(first, first + LINES_PER_BOX).join(" "),
          styled: drawn.slice(first, first + LINES_PER_BOX).join("<br>"),
          commorbDossier: true,
        });
      }
    }
    return boxes;
  }

  function playDossier(player, kind) {
    const variant = variants[kind];
    if (!variant) return false;
    return startTranscript(api, player, savantNpcId, page, variant, dossierSteps);
  }

  return { LINES_PER_BOX, dossierSteps, playDossier };
};
