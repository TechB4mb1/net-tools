/** Text form of a list of rows: one row per line, fields separated by "|". Used for the URL and for "Edit as text". */
export function tableCodec<T extends { [K in keyof T]: string }>(blank: T): { parse: (text: string) => T[]; format: (rows: T[]) => string } {
  const keys = Object.keys(blank) as (keyof T)[];
  return {
    parse: (text) =>
      text
        .split('\n')
        .filter((l) => l.trim())
        .map((line) => {
          const parts = line.split('|').map((p) => p.trim());
          const row = { ...blank };
          keys.forEach((k, i) => {
            if (parts[i] !== undefined) row[k] = parts[i] as T[keyof T];
          });
          return row;
        }),
    format: (rows) =>
      rows
        .map((r) =>
          keys
            .map((k) => r[k].replace(/[|\n]/g, '/').trim())
            .join(' | ')
            .replace(/( \|\s*)+$/, ''),
        )
        .filter(Boolean)
        .join('\n'),
  };
}

/** "1,5" and "1.5" both work. Empty or invalid input gives NaN. */
export const num = (s: string): number => {
  const t = s.trim().replace(',', '.');
  return /^\d+(\.\d*)?$|^\.\d+$/.test(t) ? Number(t) : NaN;
};

/** At most `digits` decimals, with thousands separators. */
export const fmt = (n: number, digits = 1): string => n.toLocaleString('en-US', { maximumFractionDigits: digits });
