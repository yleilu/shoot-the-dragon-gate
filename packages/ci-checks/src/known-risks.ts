const HEADING = '## Known risks';

/**
 * Returns the text of the Known risks section of a README.
 *
 * @param readme - The README text.
 * @returns The lines from `## Known risks` up to the next line that starts with `## `.
 */
export const knownRisksText = (readme: string): string => {
  const lines = readme.split('\n');
  const start = lines.indexOf(HEADING);
  if (start === -1) {
    throw new Error('The README has no "Known risks" heading');
  }

  const rest = lines.slice(start);
  const end = rest.findIndex((line, index) => index > 0 && line.startsWith('## '));

  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
};
