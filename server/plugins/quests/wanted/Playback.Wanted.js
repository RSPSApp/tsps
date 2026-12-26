/**
 * The CommOrb's dossier playbacks (Wanted!).
 *
 * The generated transcript dump carries the three dossier variants as "unavailable" stubs: their
 * text is a report, not dialogue steps the dump expands. data/commorb-dossiers.json holds the OSRS
 * Wiki's "Transcript:Wanted!" dossier sections line for line, its red name and blue field labels as
 * <col> tags and its paragraph breaks as "". No recording or cache interface shows how live draws a
 * dossier, so (ours) it plays as message boxes over the dump variant's own steps: the Wiki's lines
 * kept as drawn lines, up to a chatbox page (ChatTextLayout.LINES_PER_PAGE) per box, a paragraph
 * break always starting a new box. The observation records keep playing from the dump.
 */
module.exports = function createWantedPlayback(api, { startTranscript, page, savantNpcId, variants }) {
  const DOSSIERS = require("./data/commorb-dossiers.json");
  const LINES_PER_BOX = api.core?.ChatTextLayout?.LINES_PER_PAGE ?? 4;

  const plain = (line) => line.replace(/<\/?col(=[0-9a-f]{6})?>/gi, "");

  /** The dossier's boxes: each a list of Wiki lines, never across a paragraph break. */
  function dossierBoxes(kind) {
    const boxes = [];
    let box = [];
    for (const line of DOSSIERS[kind]?.lines ?? []) {
      if (line === "" || box.length === LINES_PER_BOX) {
        if (box.length) boxes.push(box);
        box = [];
        if (line === "") continue;
      }
      box.push(line);
    }
    if (box.length) boxes.push(box);
    return boxes;
  }

  /** One message-box step per box; `styled` (the coloured lines) is what the runtime draws. */
  function dossierSteps(kind) {
    return dossierBoxes(kind).map((lines) => ({
      type: "message",
      text: lines.map(plain).join(" "),
      styled: lines.join("<br>"),
      commorbDossier: true,
    }));
  }

  function playDossier(player, kind) {
    if (!DOSSIERS[kind]?.lines) return false;
    return startTranscript(api, player, savantNpcId, page, variants[kind], () => dossierSteps(kind));
  }

  return { DOSSIERS, LINES_PER_BOX, dossierBoxes, dossierSteps, playDossier };
};
