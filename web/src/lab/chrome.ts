/** Returns Chrome's major version from a user-agent string, or null when it is not Chrome. */
export function chromeMajor(userAgent: string): number | null {
  const m = /Chrome\/(\d+)/.exec(userAgent);
  return m?.[1] ? Number(m[1]) : null;
}

/** Minimum Chrome Desktop version for hybrid inference, per the Firebase hybrid web get-started page. */
export const MIN_CHROME = 139;
