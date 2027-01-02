// Reads the figures in a sentence, a table or a passage, however the author or the page wrote them.
const UNITS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const WORDS = { ...UNITS, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, ...TENS };
const SCALE = { hundred: 1e2, thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
const FRACTIONS = { "½": ".5", "¼": ".25", "¾": ".75", "⅛": ".125" };
const RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const any = names => Object.keys(names).join("|");

// One way of writing for spaces, fractions and raised powers of ten. A raised unit, as in m², stays.
const plain = text => String(text).replace(/[\u00a0\u2007\u2009\u202f]/g, " ")
  .replace(/(\d?)([½¼¾⅛])/g, (_, whole, part) => (whole || "0") + FRACTIONS[part])
  .replace(/(?<![\d.])10([⁻⁺]?)([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, sign, digits) => "10^" + (sign === "⁻" ? "-" : "") + [...digits].map(d => RAISED.indexOf(d)).join(""));

const COMPOUND = new RegExp(`\\b(${any(TENS)})[- ](${any(UNITS)})\\b`, "gi");
const compound = text => text.replace(COMPOUND, (_, tens, unit) => String(TENS[tens.toLowerCase()] + UNITS[unit.toLowerCase()]));

// A sign belongs to a number when it stands apart from the word or figure before it, so 3-240 is a range.
const SIGN = String.raw`((?<![\w.)])[-−–]|\b(?:minus|negative)\s+)?`;
const FIGURE = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?(?:e[+-]?\d+)?|(?<!\d)\.\d+|\b(?:${any(WORDS)})\b|\ban?(?=\s+(?:${any(SCALE)})\b))`;
const POWER = String.raw`(?:\s*[×x*·]\s*10\s*\^?\s*([-−–+]?\s?(?!0)\d+)(?![.\d]))?`;
const STATED = new RegExp(SIGN + FIGURE + POWER + `(?:\\s+(${any(SCALE)})\\b)?(?:\\s+(thousand|million|billion|trillion)\\b)?`, "g");
// Standards bodies leave a space between groups of three digits, as in 299 792 458 and 9.806 65.
const SPACED = /(?<![\d.,])\d{1,3}(?: \d{3})+(?:\.\d+)?(?![\d.,])|(?<![\d.,])\d+\.\d{3}(?: \d{3})*(?: \d{2,3})(?![\d.,])/g;

/** The numbers a passage states, in figures or in words, with signs, powers of ten and words such as million applied. */
export function statedNumbers(text) {
  const read = compound(plain(text).toLowerCase());
  return [...read.matchAll(STATED)].map(([, sign, raw, power, scale, more]) => {
    const size = WORDS[raw] ?? (/^an?$/.test(raw) ? 1 : Number(raw.replaceAll(",", "")));
    const shift = power ? Number("1e" + power.replace(/[−–]/, "-").replace(/\s/g, "")) : 1;
    return (sign ? -1 : 1) * size * shift * (SCALE[scale] ?? 1) * (SCALE[more] ?? 1);
  }).concat([...read.matchAll(SPACED)].map(([raw]) => Number(raw.replaceAll(" ", ""))));
}

const LONG = [[/\bdegrees? (?:celsius|centigrade)\b/gi, "°C"], [/\bdegrees? fahrenheit\b/gi, "°F"], [/ °/g, "°"],
  ...Object.entries({ milli: "m", micro: "µ", nano: "n" }).flatMap(([name, short]) => [[new RegExp(`\\b${name}seconds?\\b`, "gi"), short + "s"], [new RegExp(`\\b${name}grams?\\b`, "gi"), short + "g"]]),
  ...Object.entries({ kilo: "k", mega: "M", giga: "G", "": "" }).flatMap(([name, short]) => [[new RegExp(`\\b${name}hertz\\b`, "gi"), short + "Hz"], [new RegExp(`\\b${name}watts?\\b`, "gi"), short + "W"], [new RegExp(`\\b${name}pascals?\\b`, "gi"), short + "Pa"]]),
  [/\bkilomet(?:re|er)s?\b/gi, "km"], [/\bcentimet(?:re|er)s?\b/gi, "cm"], [/\bmillimet(?:re|er)s?\b/gi, "mm"]];
const WORD = new RegExp(`\\b(${any(WORDS)})\\b`, "gi");

/** The same sentence with its numbers in digits and its units in symbols, so "ten milliseconds" reads as 10 ms. */
export function shortened(text) {
  let short = compound(plain(text)).replace(SPACED, raw => raw.replaceAll(" ", "")).replace(WORD, word => WORDS[word.toLowerCase()]);
  for (const [long, symbol] of LONG) short = short.replace(long, symbol);
  return short;
}
