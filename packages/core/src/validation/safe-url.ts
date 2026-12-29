const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/**
 * The URL, if following or embedding it cannot run script: http, https, mailto
 * or relative. Otherwise undefined. Use it wherever a URL that an agent or model
 * wrote becomes a link or an embedded page. React does not check this.
 */
export function safeUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    // Parsed as a browser would, so that "java\nscript:" and leading spaces are seen for what they are
    return SAFE_PROTOCOLS.has(new URL(url, 'https://relative.invalid').protocol) ? url : undefined;
  } catch {
    return undefined;
  }
}
