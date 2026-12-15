"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, Lock } from "lucide-react";

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

function Login() {
  const next = useSearchParams().get("next");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const r = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
    if (r.ok) {
      // only paths inside this app
      window.location.href = next?.startsWith("/") && !next.startsWith("//") ? next : "/";
      return;
    }
    setBusy(false);
    setPassword("");
    setError(r.status === 401 ? "That password isn't right." : "Couldn't sign in. Try again.");
  }

  return (
    <div className="grid min-h-screen place-items-center bg-navy p-6">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-xl">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.svg" alt="" className="mb-4 h-12 w-12" />
        <h1 className="text-xl font-bold text-navy">Graphics Studio</h1>
        <p className="mb-6 text-sm text-slate-500">Enter the team password. You&apos;ll stay signed in on this browser for 7 days.</p>
        <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          autoFocus
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand focus:outline-none"
        />
        {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
        <button disabled={busy || !password} className="mt-5 flex w-full items-center justify-center gap-2 rounded-md bg-accent py-2.5 font-semibold text-white disabled:opacity-50">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Lock size={16} />} Sign in
        </button>
      </form>
    </div>
  );
}
