/** QUESTIONS.md, read into questions with options the app can show as a pick list. */

export interface QuestionOption {
  /** First line of the option, without markdown emphasis or the "(Recommended)" tag. */
  label: string;
  /** Any further lines of the option. */
  detail: string;
  recommended: boolean;
}

export interface Question {
  title: string;
  /** Everything between the heading and "Options:", as markdown. */
  context: string;
  /** Empty when the question has no "Options:" list: the app shows a text box instead. */
  options: QuestionOption[];
}

const ITEM = /^(\d+[.)]|[-*])\s+/;
// A run told to write in Chinese may still translate the markers: accept 選項 and （推薦）/（建議） too.
const RECOMMENDED = /\(?\brecommended\b\)?:?|[（(]\s*(?:推薦|建議)\s*[）)]/i;

function option(lines: string[]): QuestionOption {
  const raw = lines.map((l) => l.trim()).join('\n').replace(ITEM, '');
  const recommended = RECOMMENDED.test(raw.split('\n')[0] ?? '');
  const text = raw.replace(/\*\*\s*\(?recommended\)?:?\s*\*\*\s*/i, '').replace(RECOMMENDED, '').trim();
  const flat = text.replace(/\s*\n\s*/g, ' ').replace(/\*\*|__/g, '').replace(/^[\s:–—-]+/, '');
  // The label is the first sentence; "e.g." and "i.e." don't end one.
  const end = /(?<!\b(?:e\.g|i\.e|etc|vs))[.?!]`?(?=\s)|[。？！]/.exec(flat);
  const cut = end ? end.index + end[0].length : flat.length;
  return { label: flat.slice(0, cut).trim(), detail: flat.slice(cut).trim(), recommended };
}

/** Join hard-wrapped lines into one line per paragraph; list items keep their own line. */
function unwrap(lines: string[]): string {
  const out: string[] = [];
  for (const line of lines) {
    const t = line.trim();
    const prev = out[out.length - 1];
    if (t && prev && !ITEM.test(t) && !ITEM.test(prev)) out[out.length - 1] = `${prev} ${t}`;
    else out.push(t);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function question(title: string, body: string[]): Question {
  const at = body.findIndex((l) => /^\s*\**(?:options|選項)\**[:：]?\**\s*$/i.test(l));
  const before = at === -1 ? body : body.slice(0, at);
  const options: QuestionOption[] = [];
  if (at !== -1) {
    let cur: string[] | null = null;
    for (const line of body.slice(at + 1)) {
      if (ITEM.test(line)) {
        if (cur) options.push(option(cur));
        cur = [line];
      } else if (cur && /^\s+\S/.test(line)) cur.push(line); // continuation of the item
      else if (cur && line.trim()) {
        options.push(option(cur));
        cur = null;
      }
    }
    if (cur) options.push(option(cur));
  }
  return { title, context: unwrap(before), options: options.length >= 2 ? options : [] };
}

/** Each "## " heading is one question. A file without headings is one question titled by its first line. */
export function parseQuestions(markdown: string): Question[] {
  const lines = markdown.split('\n').filter((l) => !/^#\s/.test(l)); // drop the "# Questions for task" title
  const out: Question[] = [];
  let title: string | null = null;
  let body: string[] = [];
  for (const line of lines) {
    const h = /^#{2,3}\s+(.*)$/.exec(line);
    if (h) {
      if (title !== null || body.some((l) => l.trim())) out.push(question(title ?? '', body));
      title = (h[1] ?? '').replace(/\*\*|__/g, '').trim();
      body = [];
    } else body.push(line);
  }
  if (title !== null || body.some((l) => l.trim())) out.push(question(title ?? '', body));
  return out.filter((q) => q.title || q.context || q.options.length);
}
