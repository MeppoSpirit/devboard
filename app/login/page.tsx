"use client";
import { useState } from "react";

export default function Login() {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: pw }) });
    setBusy(false);
    if (r.ok) location.href = "/";
    else setErr("Nope, try again");
  }
  return (
    <main className="login">
      <form onSubmit={submit} className="login-box pop-in">
        <div className="login-title">Dev Board</div>
        <input autoFocus type="password" placeholder="Board password" value={pw} onChange={(e) => { setPw(e.target.value); setErr(""); }} />
        <button className="btn primary" disabled={busy || !pw}>Enter</button>
        {err && <div className="login-err">{err}</div>}
      </form>
    </main>
  );
}
