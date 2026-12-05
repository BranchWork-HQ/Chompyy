// Stand-in for the `strip-ansi` package (MIT, Sindre Sorhus): the same regex as ansi-regex, so codeburn's files need
// no npm dependency in Chompyy.
const ANSI = /[\u001B\u009B][[\]()#;?]*(?:(?:(?:(?:;[-a-zA-Z\d/#&.:=?%@~_]+)*|[a-zA-Z\d]+(?:;[-a-zA-Z\d/#&.:=?%@~_]*)*)?\u0007)|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g;

export default function stripAnsi(text: string): string {
  return typeof text === 'string' ? text.replace(ANSI, '') : text;
}
