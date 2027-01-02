/**
 * `parseArgs` answers a mistyped flag with a long hint about positional arguments.
 * Say it the way an unknown command is said instead; every other error passes through unchanged.
 */
export function plainOptionError(err: unknown): unknown {
  if (!(err instanceof Error) || (err as NodeJS.ErrnoException).code !== 'ERR_PARSE_ARGS_UNKNOWN_OPTION') return err;
  const option = /^Unknown option '([^']+)'/.exec(err.message)?.[1];
  return new Error(option ? `Unknown option "${option}". Run \`chompyy help\`.` : 'Unknown option. Run `chompyy help`.');
}

/** Runs `parse` (a `parseArgs` call) and rethrows a mistyped flag in the plain form. */
export function plainOptions<T>(parse: () => T): T {
  try {
    return parse();
  } catch (err) {
    throw plainOptionError(err);
  }
}
