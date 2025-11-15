export class CookieJar {
  private readonly jar = new Map<string, string>();

  absorb(rawCookies: string[] | undefined) {
    if (!rawCookies) return;
    for (const raw of rawCookies) {
      const [pair] = raw.split(";");
      if (!pair) continue;
      const eqIndex = pair.indexOf("=");
      if (eqIndex === -1) continue;
      const key = pair.slice(0, eqIndex).trim();
      const value = pair.slice(eqIndex + 1).trim();
      if (!key) continue;
      this.jar.set(key, value);
    }
  }

  header(): string | undefined {
    if (!this.jar.size) return undefined;
    return Array.from(this.jar.entries())
      .map(([key, value]) => `${key}=${value}`)
      .join("; ");
  }
}
