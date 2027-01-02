// A lesson is recorded sentence by sentence. The page plays a sentence only
// when it matches the words on screen, so the voice can never say something else.
export const sentences = text => String(text ?? "").replace(/\s+/g, " ").trim()
  .split(/(?<=[.?!][”"')]?)\s+(?=[A-Z0-9“"'(])/).filter(Boolean);

// Recordings sent to an open page: one for each sentence of the text, and nothing else.
const CLIP_BYTES = 4e6;
export function spokenClips(text, clips) {
  const own = clips && typeof clips === "object" ? clips : {};
  return Object.fromEntries(sentences(text).filter(s => Object.hasOwn(own, s)).map(s => [s, own[s]]).filter(([, c]) =>
    c && /^audio\/(mp4|wav)$/.test(c.type) && Number.isFinite(c.duration) && c.duration > 0 && c.duration <= 120 &&
    typeof c.audio === "string" && c.audio.length <= CLIP_BYTES && /^[A-Za-z0-9+/]+={0,2}$/.test(c.audio)));
}

// How far into a sentence the voice is. Digits and commas take longer to say
// than to write. The weights were fitted to word times heard in real recordings.
const weight = c => /\d/.test(c) ? 7 : c === "%" ? 9 : /[,;:]/.test(c) ? 5 : 1;
export function reached(text, share) {
  if (share >= 1) return text.length;
  let left = Math.max(0, share) * [...text].reduce((sum, c) => sum + weight(c), 0), i = 0;
  while (i < text.length && (left -= weight(text[i])) >= 0) i++;
  return i;
}

// Where each cue starts. A phrase said twice belongs to the cue whose turn it is.
export function placeCues(text, cues) {
  let from = 0;
  return cues.flatMap(cue => {
    const at = text.indexOf(cue.say, from);
    if (at < 0) return [];
    from = at + 1;
    return [{ ...cue, at }];
  });
}

// Links and their question, or the rows and verdict of a comparison, in the order they are said.
export const chainWords = (question, links) => [question, ...links];
// What the guide says after an answer: the learner's own mistake, then the reason.
export const answerWords = (choice, index) => [choice.whyNot?.[index], choice.explanation].filter(Boolean).join(" ");
