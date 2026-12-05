// Stand-in for the `chalk` package, so codeburn's files need no npm dependency in Chompyy (whose CLI has none).
// Chompyy only reads codeburn's numbers, never prints its coloured reports, so every style returns the text as is.
// Covers what codeburn uses: chalk.dim / .bold / .cyan / .yellowBright / .hex(c), chained (chalk.bold.hex(c)(s)).
type Style = ((text: unknown) => string) & { [k: string]: any };

function style(): Style {
  const fn = ((text: unknown) => String(text)) as Style;
  return new Proxy(fn, {
    get(target, prop) {
      if (prop === 'hex' || prop === 'rgb' || prop === 'bgHex') return () => style();
      if (typeof prop === 'string' && !(prop in target)) return style();
      return (target as any)[prop];
    },
  });
}

const chalk: any = style();
export default chalk;
