import { useEffect, useState } from "react";
import { apiFetch } from "../config/api";
import { startSession } from "../auth/session";
import { offersSetPassword, passwordProblem } from "../utils/accountPassword";

// For accounts made with Google: they have no password of their own, and deleting the account asks for one. A code is emailed to the account's
// address first (the session alone must not be enough to add a password), then the person chooses the password. Shows nothing for other accounts.
export default function SetPasswordCard() {
  const [me, setMe] = useState(null);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    apiFetch("/api/account/me").then((r) => r.json().catch(() => ({}))).then((d) => { if (live && d && d.user) setMe(d.user); }).catch(() => {});
    return () => { live = false; };
  }, []);

  if (!offersSetPassword(me)) return null;

  const send = async () => {
    setBusy(true); setNote("");
    try {
      const r = await apiFetch("/api/account/set-password/request", { method: "POST", body: JSON.stringify({}) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { setSent(true); setNote("We sent a code to your email. It is valid for 30 minutes."); }
      else setNote(d.message || "Could not send the code. Please try again later.");
    } catch { setNote("You seem to be offline. Please try again when you are connected."); } finally { setBusy(false); }
  };
  const save = async (e) => {
    e.preventDefault();
    const problem = passwordProblem(pw);
    if (problem) return setNote(problem);
    setBusy(true); setNote("");
    try {
      const r = await apiFetch("/api/account/set-password", { method: "POST", body: JSON.stringify({ code: code.trim(), newPassword: pw }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return setNote(d.message || "That did not work.");
      startSession(d.token);   // the server signed every older session out, including this one: keep the fresh token it sent back
      setSent(false); setCode(""); setPw(""); setMe({ ...me, hasPassword: true });
      setNote("Password set. You can now use it to sign in with your email, and to delete your account.");
    } catch { setNote("You seem to be offline. Please try again when you are connected."); } finally { setBusy(false); }
  };

  return (
    <form className="account-form verify-card" onSubmit={save} aria-label="Set a password">
      <h2>{me.hasPassword ? "Set or reset your password" : "Set a password"}</h2>
      <p className="card-description">You sign in with Google, so this account may have no password of its own. A password lets you sign in with your email too, and it is needed to delete your account. We email a code to {me.email || "your address"} to confirm it is you.</p>
      {!sent ? (
        <div className="data-actions"><button className="secondary-button" type="button" disabled={busy} onClick={send}>Email me a code</button></div>
      ) : (
        <div className="data-actions">
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="8-character code" autoComplete="one-time-code" maxLength={20} aria-label="Code from your email" />
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password (min 8 characters)" autoComplete="new-password" aria-label="New password" />
          <button className="primary-button" type="submit" disabled={busy || !code.trim() || !pw}>Set password</button>
          <button className="secondary-button" type="button" disabled={busy} onClick={send}>Send a new code</button>
        </div>
      )}
      {note && <p className="card-description" role="status">{note}</p>}
    </form>
  );
}
