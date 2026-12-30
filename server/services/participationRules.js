// Pure rules. No model and no score: each outcome names the evidence behind it.

// Share of the asker's audio that decoded cleanly. A placeholder until it is
// tuned on pilot meetings.
export const clearAudio = 0.9;

// Called once, when the reply window closes without a reply. Silence is only
// recorded as "no response" when every delivery check passed.
export function decide({ spoken, evidence }) {
  if (!evidence.ack) return { state: "unreachable", reason: "not_received" };
  if (evidence.dropped) return { state: "uncertain", reason: "dropped" };
  if (!evidence.shown) return { state: "uncertain", reason: "not_shown" };
  // They may have answered aloud. Nobody has confirmed it, so it stays open to review.
  if (evidence.spoke) return { state: "uncertain", reason: "spoke" };
  if (spoken && !(evidence.audio >= clearAudio)) return { state: "uncertain", reason: "audio" };
  return { state: "no_response" };
}

const acknowledgements = new Set(
  ("yes yeah yep yup ya sure ok okay k fine alright right got it will do done noted thanks thank you cool " +
    "great good sounds perfect absolutely definitely of course no problem hmm haan ji theek hai").split(" "),
);
const asksForHelp =
  /\b(repeat|rephrase|clarify|pardon|come again|say (that|it) again|what do you mean|(did ?n[o']?t|could ?n[o']?t|can ?[n']?o?t) (catch|hear|get|understand|follow))\b/;
const givesReason = /\b(because|since|so that|due to|that way|the reason)\b/;
const yesNoQuestion = /^(did|do|does|is|are|am|was|were|has|have|had)\b/;

// Host-facing label for a written reply. The host can always change it.
export function classify(text, { question = "", kind = "answer" } = {}) {
  const plain = text.toLowerCase().replace(/[’`]/g, "'");
  const words = plain.match(/[\p{L}\p{N}']+/gu) || [];
  if (asksForHelp.test(plain)) return "clarification";
  if (words.every((word) => acknowledgements.has(word))) {
    const settles = kind === "answer" && words.length && yesNoQuestion.test(question.trim().toLowerCase());
    return settles ? "answered" : "acknowledged";
  }
  if (kind !== "task" && words.length > 3 && givesReason.test(plain)) return "reasoned";
  if (plain.trim().endsWith("?")) return "clarification";
  return kind === "task" ? "readback" : "answered";
}
