/**
 * One line of agent text for a human to check. Control, invisible and
 * text-reordering characters could disguise a value, fake a line or rewrite a
 * terminal, so they are shown escaped.
 */
export function visibleText(text: string): string {
  return text.replace(
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u2065\u115F\u1160\u3164\uFFA0]/gu,
    (c) => {
      const hex = (c.codePointAt(0) as number).toString(16);
      return hex.length > 4 ? `\\u{${hex}}` : `\\u${hex.padStart(4, '0')}`;
    },
  );
}

/** Indented JSON for a human to check, with the same characters escaped. */
export function visibleJson(value: unknown): string {
  // JSON escapes line breaks inside strings, so each '\n' here is formatting
  return JSON.stringify(value, null, 2).split('\n').map(visibleText).join('\n');
}
