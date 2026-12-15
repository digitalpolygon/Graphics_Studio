import { COOKIE, authEnabled, checkPassword, newSession } from "@/lib/auth";

export const runtime = "nodejs";

// POST { password }: sign in for 7 days. Wrong passwords are answered slowly, to make guessing impractical.
export async function POST(req: Request) {
  if (!authEnabled) return Response.json({ ok: true });
  const { password } = (await req.json().catch(() => ({}))) as { password?: string };
  if (!password || !checkPassword(password)) {
    await new Promise((r) => setTimeout(r, 1500));
    return Response.json({ error: "Wrong password" }, { status: 401 });
  }
  const { value, maxAge } = newSession();
  const res = Response.json({ ok: true });
  res.headers.append("Set-Cookie", `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${new URL(req.url).protocol === "https:" ? "; Secure" : ""}`);
  return res;
}

// GET: whether this app asks for a password (shows "Sign out" in the menu).
export async function GET() {
  return Response.json({ enabled: authEnabled });
}
