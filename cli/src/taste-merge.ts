// Near-duplicate taste.md lines: find them and propose one merged line. Deterministic, no model calls,
// and nothing is written: callers decide what to do with a proposal.
//
// Similarity is a token-set score (Jaccard: shared words / all distinct words) over the instruction text,
// lowercased, with the learned suffix "(learned … · from cards #3 · p12)", the pN id and filler words removed.

/** Pairs scoring at or above this are flagged. Measured on the test fixtures: true duplicates score 0.42–0.44, the must-not-merge pair 0.125. */
export const MERGE_THRESHOLD = 0.4;

const SUFFIX = /\s+\((?:learned|from your history|merged)[^)]*\)\s*$/;
const STOP = new Set(
  'a an the and or for with to in on of at by as is are be it its this that then too my their your our me i so'.split(' '),
);

export interface TasteLine {
  /** Instruction text without the bullet or the learned suffix. */
  text: string;
  /** Preference ids (pN) on the line. */
  ids: string[];
  /** Card refs like "#31" from the learned suffix. */
  cards: string[];
}

export interface NearDuplicate {
  /** Indexes into the input lines, a < b. */
  a: number;
  b: number;
  score: number;
}

export interface MergeProposal extends TasteLine {
  /** The merged line, ready to show (not written anywhere). */
  line: string;
}

/** Parse one taste.md bullet. Null for headings, comments, blanks and anything not a "- " bullet. */
export function parseTasteLine(raw: string): TasteLine | null {
  const m = raw.match(/^\s*[-*]\s+(.+)$/);
  const body = m?.[1];
  if (!body) return null;
  const suffix = body.match(SUFFIX)?.[0] ?? '';
  const text = body.slice(0, body.length - suffix.length).trim();
  if (!text) return null;
  return {
    text,
    ids: [...new Set(suffix.match(/\bp\d+\b/g) ?? [])],
    cards: [...new Set(suffix.match(/#\d+/g) ?? [])],
  };
}

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/\bp\d+\b/g, ' ')
      .split(/[^a-z0-9]+/)
      .filter((t) => t && !STOP.has(t)),
  );
}

/** Token-set (Jaccard) similarity of two instruction texts, 0..1. */
export function similarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}

/** Every pair of bullet lines scoring at or above the threshold, highest score first. */
export function findNearDuplicates(lines: string[], threshold = MERGE_THRESHOLD): NearDuplicate[] {
  const parsed = lines.map(parseTasteLine);
  const out: NearDuplicate[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const pi = parsed[i];
    if (!pi) continue;
    for (let j = i + 1; j < parsed.length; j++) {
      const pj = parsed[j];
      if (!pj) continue;
      const score = similarity(pi.text, pj.text);
      if (score >= threshold) out.push({ a: i, b: j, score });
    }
  }
  return out.sort((x, y) => y.score - x.score || x.a - y.a || x.b - y.b);
}

const byNumber = (x: string, y: string) => Number(x.replace(/\D/g, '')) - Number(y.replace(/\D/g, ''));

/**
 * One merged line for two near-duplicates. Keeps the longer instruction (it usually carries more of the
 * rule) and the union of both lines' pN ids and card refs, so no evidence is lost.
 */
export function proposeMerge(a: string, b: string): MergeProposal {
  const pa = parseTasteLine(a);
  const pb = parseTasteLine(b);
  if (!pa || !pb) throw new Error('proposeMerge needs two taste.md bullet lines');
  const text = pb.text.length > pa.text.length ? pb.text : pa.text;
  const ids = [...new Set([...pa.ids, ...pb.ids])].sort(byNumber);
  const cards = [...new Set([...pa.cards, ...pb.cards])].sort(byNumber);
  const parts = ['merged', ...(cards.length ? [`from cards ${cards.join(', ')}`] : []), ...(ids.length ? [ids.join(' + ')] : [])];
  return { text, ids, cards, line: `- ${text}  (${parts.join(' · ')})` };
}
