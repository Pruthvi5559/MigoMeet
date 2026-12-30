// Finds questions, decisions and commitments in typed or transcribed words.
// Everything here is a suggestion for a person to confirm. Words said in a
// meeting are content: they never grant a permission or run an action.

const words = (text) => [...text.matchAll(/[\p{L}\p{N}']+/gu)];
export const plain = (text) => words(String(text).toLowerCase()).map(([word]) => word).join(" ");

const filler = new Set(
  ("the and for with from this that these those your our their about into onto over will would should could have has had " +
    "are was were been being can did does done any all some just not but now then than there here what which when where who why how " +
    "work working task team please a an of to in on is it we i you").split(" "),
);
const stem = (word) => word.replace(/'s$/, "").replace(/(ations|ation|ing|ies|es|s)$/, "") || word;
export const significant = (text) =>
  words(String(text).toLowerCase()).map(([word]) => word).filter((w) => w.length > 2 && !filler.has(w)).map(stem);

const questionWords = "what what's which who who's where where's when when's why how how's".split(" ");
const helpers = "can could would should do does did is are was were have has any will".split(" ");
const openers = new Set([...questionWords, ...helpers, "please", "your", "tell", "give"]);
const interrogative = new Set([...questionWords, ...helpers]);

// Speech engines often miss a letter in names. Short names must match exactly.
function sameName(word, name) {
  if (word === name) return true;
  if (name.length < 5 || Math.abs(word.length - name.length) > 1) return false;
  let row = Array.from({ length: name.length + 1 }, (_, i) => i);
  for (let i = 1; i <= word.length; i++) {
    const next = [i];
    for (let j = 1; j <= name.length; j++)
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (word[i - 1] === name[j - 1] ? 0 : 1));
    row = next;
  }
  return row[name.length] <= 1;
}

function tidy(question) {
  const text = question.replace(/^[\s,.:;!-]+|[\s,.:;!-]+$/g, "");
  const ends = text.endsWith("?") || !interrogative.has(words(text.toLowerCase())[0]?.[0]);
  return (text[0]?.toUpperCase() || "") + text.slice(1) + (ends ? "" : "?");
}

const sentences = (text) => text.match(/[^.?!]+[.?!]*/g) || [];

// A question put to someone by name. Two people sharing the name are both
// returned, so the host has to choose.
export function spotQuestion(text, people) {
  for (const sentence of sentences(text)) {
    const found = words(sentence);
    for (const [i, match] of found.entries()) {
      const word = match[0].toLowerCase();
      const targets = people.filter((p) => sameName(word, plain(p.userName).split(" ")[0])).map((p) => p.userId);
      if (!targets.length) continue;
      const after = sentence.slice(match.index + match[0].length);
      if (openers.has(found[i + 1]?.[0].toLowerCase())) return { targets, question: tidy(after).slice(0, 300) };
      const before = sentence.slice(0, match.index);
      if (i === found.length - 1 && i > 1 && interrogative.has(found[0][0].toLowerCase()))
        return { targets, question: tidy(before).slice(0, 300) };
    }
  }
  return null;
}

// In an interview every direct question is for the person being interviewed.
export function spotOpenQuestion(text) {
  const sentence = sentences(text).find((s) => words(s).length > 2 && questionWords.concat(helpers).includes(words(s)[0][0].toLowerCase()));
  return sentence ? tidy(sentence).slice(0, 300) : null;
}

const agreed =
  /\b(?:we(?:'ve| have)? (?:decided|agreed) (?:on|to use|to go with)|we(?:'re| are) (?:going with|switching to|moving to)|we(?:'ll| will) (?:go with|use|switch to)|let's (?:go with|use|switch to))\s+(?:the )?(.+?)(?:\s+for (?:the |our )?(.+?))?\s*[.!]*$/i;

// "Let's go with PostgreSQL for the database." Without a topic the host fills it in.
export function spotDecision(text) {
  for (const sentence of sentences(text.replace(/[’`]/g, "'"))) {
    const found = !sentence.trim().endsWith("?") && sentence.trim().match(agreed);
    if (found && words(found[1]).length <= 6) return { choice: found[1].trim().slice(0, 160), topic: (found[2] || "").trim().slice(0, 60) };
  }
  return null;
}

const promised = /^\s*(?:okay|ok|so|yes|sure|and)?[\s,]*i(?:'ll| will| can) (.+?) by (.+?)\s*[.!]*$/i;

// "I'll fix the login bug by Friday." A deadline is what makes it a commitment.
export function spotCommitment(text) {
  for (const sentence of sentences(text.replace(/[’`]/g, "'"))) {
    const found = sentence.match(promised);
    if (!found || words(found[1]).length < 2 || words(found[2]).length > 4) continue;
    return { task: (found[1][0].toUpperCase() + found[1].slice(1)).slice(0, 300), due: found[2].slice(0, 40) };
  }
  return null;
}

// Whether a chat message could plausibly answer something. The sender confirms.
export const couldAnswer = (text) => /[\p{L}\p{N}]/u.test(text);
