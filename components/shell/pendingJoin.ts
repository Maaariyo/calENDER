// An invite link opened while signed out: the token waits in sessionStorage through sign-in / sign-up, then the
// invite reopens (SPEC: Groups). Joining always needs the person's own tap on "Join".

export const JOIN_KEY = "groupy.join";

/** Invite tokens are short URL-safe strings; anything else is ignored. */
export function cleanToken(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  return t && t.length <= 200 && /^[A-Za-z0-9_-]+$/.test(t) ? t : null;
}

export function savePendingJoin(token: string) {
  try {
    sessionStorage.setItem(JOIN_KEY, token);
  } catch {
    /* storage blocked: the link still works if opened again after signing in */
  }
}

export function readPendingJoin(): string | null {
  try {
    return cleanToken(sessionStorage.getItem(JOIN_KEY));
  } catch {
    return null;
  }
}

export function clearPendingJoin() {
  try {
    sessionStorage.removeItem(JOIN_KEY);
  } catch {
    /* nothing kept */
  }
}

/** Reads a token from a pasted invite link (".../groups/?join=TOKEN") or a bare token. */
export function tokenFromInput(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  const m = /[?&]join=([^&#\s]+)/.exec(s);
  if (m) {
    try {
      return cleanToken(decodeURIComponent(m[1]));
    } catch {
      return null;
    }
  }
  return cleanToken(s);
}

export function joinHref(token: string): string {
  return `/groups/?join=${encodeURIComponent(token)}`;
}
