// An invite link opened while signed out: the token waits in localStorage through sign-in / sign-up, then the
// invite reopens (SPEC: Groups). localStorage (not sessionStorage) because the email-confirmation link opens a NEW
// tab; the token expires after a day. Joining always needs the person's own tap on "Join".

export const JOIN_KEY = "groupy.join";

/** Invite tokens are short URL-safe strings; anything else is ignored. */
export function cleanToken(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  return t && t.length <= 200 && /^[A-Za-z0-9_-]+$/.test(t) ? t : null;
}

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function savePendingJoin(token: string) {
  try {
    localStorage.setItem(JOIN_KEY, JSON.stringify({ token, at: Date.now() }));
  } catch {
    /* storage blocked: the link still works if opened again after signing in */
  }
}

export function readPendingJoin(): string | null {
  try {
    const raw = localStorage.getItem(JOIN_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { token?: string; at?: number };
    if (typeof saved.at !== "number" || Date.now() - saved.at > MAX_AGE_MS) {
      localStorage.removeItem(JOIN_KEY);
      return null;
    }
    return cleanToken(saved.token);
  } catch {
    return null;
  }
}

export function clearPendingJoin() {
  try {
    localStorage.removeItem(JOIN_KEY);
    sessionStorage.removeItem(JOIN_KEY); // tokens saved by earlier versions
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
