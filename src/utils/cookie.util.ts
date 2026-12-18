/**
 * The cookies of a `Cookie` request header, by name: `name=value` pairs separated by `;`.
 * - Spaces and tabs around names and values are dropped; double quotes around a value are kept, as RFC 6265 makes
 *   them part of it.
 * - The first cookie of a name wins, as browsers send the most specific one first.
 * - A value with `%` is percent-decoded, and kept as written when it is not valid percent-encoding.
 * - A pair without `=` is skipped.
 *
 * The object has no prototype, so that a cookie named like a member of `Object.prototype`, such as `__proto__` or
 * `constructor`, is a cookie like any other.
 */
export function parseCookieHeader(header: string): Record<string, string> {
  const cookies = Object.create(null) as Record<string, string>;
  for (const pair of header.split(';')) {
    const separator = pair.indexOf('=');
    if (separator === -1) continue;
    const name = trimSpaces(pair.slice(0, separator));
    if (name in cookies) continue;
    cookies[name] = decodeValue(trimSpaces(pair.slice(separator + 1)));
  }
  return cookies;
}

/**
 * The text without the spaces and tabs at its ends. A loop rather than a regular expression, whose backtracking over
 * a long run of spaces would take time quadratic in the length of the header.
 */
function trimSpaces(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isSpaceOrTab(text.charCodeAt(start))) start++;
  while (end > start && isSpaceOrTab(text.charCodeAt(end - 1))) end--;
  return text.slice(start, end);
}

function isSpaceOrTab(code: number): boolean {
  return code === 0x20 || code === 0x09;
}

function decodeValue(value: string): string {
  if (!value.includes('%')) return value;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
