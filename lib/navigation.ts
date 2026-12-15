/**
 * Routes a deep link may open before onboarding: they show a specific thing someone shared, or,
 * for "who", the "Who does what?" page the login screen links to.
 */
export const ONBOARDING_EXEMPT = ["claim", "pool", "token", "position", "pot", "who"] as const;

export function isOnboardingExempt(firstSegment: string | undefined): boolean {
  return firstSegment !== undefined && (ONBOARDING_EXEMPT as readonly string[]).includes(firstSegment);
}

/**
 * A `next` path is honoured only when it is an in-app path: one leading slash, no scheme,
 * no protocol-relative "//host", and never back to onboarding itself.
 */
export function safeNext(next: string | string[] | undefined | null): string | null {
  const value = Array.isArray(next) ? next[0] : next;
  if (!value || typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  if (/^\/onboarding(\/|\?|$)/.test(value)) return null;
  if (value === "/") return null;
  return value;
}
