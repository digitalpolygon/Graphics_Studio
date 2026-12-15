import crypto from "node:crypto";

/**
 * Team password for the live app. Set APP_PASSWORD (e.g. in Vercel's environment variables) and every page and API
 * call needs a sign-in; without it (e.g. on a computer) the app is open as before.
 * Signing in sets a signed cookie that lasts 7 days, then the password is asked again. Changing APP_PASSWORD (or
 * AUTH_SECRET) signs everyone out.
 */
export const authEnabled = !!process.env.APP_PASSWORD;
export const COOKIE = "studio_session";
export const SESSION_DAYS = 7;

const key = () => crypto.createHash("sha256").update(`${process.env.APP_PASSWORD ?? ""}\0${process.env.AUTH_SECRET ?? ""}`).digest();
const sign = (payload: string) => crypto.createHmac("sha256", key()).update(payload).digest("base64url");
const same = (a: string, b: string) => {
  const x = crypto.createHash("sha256").update(a).digest();
  const y = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(x, y);
};

export const checkPassword = (password: string) => authEnabled && same(password, process.env.APP_PASSWORD!);

/** A session cookie value: expiry time + signature. */
export function newSession(): { value: string; maxAge: number } {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  const exp = String(Date.now() + maxAge * 1000);
  return { value: `${exp}.${sign(exp)}`, maxAge };
}

export function validSession(value: string | undefined): boolean {
  if (!value) return false;
  const [exp, sig] = value.split(".");
  return !!exp && !!sig && Number(exp) > Date.now() && same(sig, sign(exp));
}
