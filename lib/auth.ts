export const SESSION_COOKIE = "devboard_session";

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Cookie value derived from the board password, so changing the password logs everyone out. */
export async function sessionToken() {
  return sha256(`devboard:${process.env.BOARD_PASSWORD ?? ""}`);
}

export function authEnabled() {
  return Boolean(process.env.BOARD_PASSWORD);
}

export function apiKeyOk(key: string | null | undefined) {
  const k = process.env.API_KEY;
  return Boolean(k && key && key === k);
}
