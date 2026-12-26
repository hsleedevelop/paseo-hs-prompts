/** Turns the model's reply into prompts the user could plausibly send as they are. */

const MAX_ITEMS = 3;
const MAX_CHARS = 100;

const WRAPPING_QUOTES = /^(["'`“‘「『])([\s\S]*)(["'`”’」』])$/;
const NOTHING = /^(none|nothing|n\/a|no suggestions?|없음|제안 없음)[.!]*$/i;
const AGENT_VOICE = /^(i'll|i will|let me|here's|here is|i can|i've|제가)(?![a-z])|(하겠습니다|드리겠습니다|드릴게요|할까요|드릴까요)[.!?]*$/i;
const PRAISE = /^(thanks|thank you|looks good|sounds good|great|perfect|nice|awesome|well done|좋아요?|좋네요?|좋습니다|좋음|고마워요?|고맙습니다|감사합니다|감사해요|수고했어요?|수고하셨습니다|완벽해요?)[.!~]*$/i;
/** Thanks the agent before asking; the user can add their own. */
const THANKS = /^(thanks|thank you|고마워요?|고맙습니다|감사합니다|감사해요)(?![가-힣a-z])/i;
const FORMATTING = /\n|\*\*|^[-•#]\s|^```/;

/**
 * A Korean sentence that ends in the past tense reports something as done, such as "등록했어".
 * The user may not have done it, so it must not be put in their mouth. The past tense is a final
 * ㅆ before the ending; 있다 and 겠 have one too and are not past.
 */
function claimsDone(text: string): boolean {
  // A question such as "커밋했어?" asks instead of claiming. Each other clause is checked, because
  // "확인했어, 다음 단계 해줘" claims just as much.
  return (text.match(/[^,.!?~;]+[,.!?~;]*/g) ?? []).some((clause) => !clause.includes("?") && isPastClaim(clause.replace(/[,.!~;\s]+$/, "")));
}

/** Whether a syllable ends in the past tense's ㅆ. */
const isPast = (syllable: string) => (syllable.charCodeAt(0) - 0xac00) % 28 === 20 && syllable !== "있" && syllable !== "겠";

function isPastClaim(clause: string): boolean {
  // "확인했는데 맞아" reports a check too.
  if ([...clause.matchAll(/([가-힣])(?:는데|더니)(?=\s|$)/g)].some(([, syllable]) => isPast(syllable!))) return true;
  const last = clause.split(/\s+/).at(-1) ?? "";
  const stem = /^(.*[가-힣])(?:어요|습니다|어|다|음|네요|네|지)$/.exec(last)?.[1];
  if (!stem) return /\b(i|i've|we|we've) (have )?(already )?(did|done|finished|added|fixed|registered|completed)\b/i.test(clause);
  return isPast(stem.at(-1)!);
}

function clean(value: string): string | null {
  let text = value.trim().normalize("NFC");
  const quoted = WRAPPING_QUOTES.exec(text);
  if (quoted) text = quoted[2]!.trim();
  if (!text || text.length > MAX_CHARS) return null;
  if (NOTHING.test(text) || FORMATTING.test(text) || AGENT_VOICE.test(text) || PRAISE.test(text) || THANKS.test(text) || claimsDone(text)) return null;
  return text;
}

/** Reads the JSON array the model was asked for; a single plain line counts as one suggestion. */
export function parseSuggestions(raw: string, avoid: readonly string[] = []): string[] {
  const reply = raw.trim();
  let values: unknown[] = [];
  const start = reply.indexOf("[");
  const end = reply.lastIndexOf("]");
  if (start >= 0 && end > start) {
    try {
      const parsed: unknown = JSON.parse(reply.slice(start, end + 1));
      if (Array.isArray(parsed)) values = parsed;
    } catch { /* Not the JSON that was asked for, so there is nothing safe to offer. */ }
  } else if (!/[\n[\]]/.test(reply)) values = [reply];
  const seen = new Set(avoid);
  const items: string[] = [];
  for (const value of values) {
    const text = typeof value === "string" ? clean(value) : null;
    if (!text || seen.has(text)) continue;
    seen.add(text);
    items.push(text);
  }
  return items.slice(0, MAX_ITEMS);
}
