import { useEffect, useState } from "react";
import { apiFetch } from "../config/api";

// Proves the email address is yours. Until it is verified the app sends no weekly summary or backup email to it, and "Continue with Google"
// will not join it to an account. Shows nothing once the address is verified (or while we cannot tell, e.g. offline).
export default function EmailVerifyCard() {
  const [verified, setVerified] = useState(true);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    apiFetch("/api/account/me").then((r) => r.json().catch(() => ({}))).then((d) => { if (live && d && d.user) { setVerified(d.user.emailVerified === true); setEmail(d.user.email || ""); } }).catch(() => {});
    return () => { live = false; };
  }, []);

  if (verified) return null;

  const send = async () => {
    setBusy(true); setNote("");
    try {
      const r = await apiFetch("/api/auth/resend-verification", { method: "POST", body: JSON.stringify({}) });
      const d = await r.json().catch(() => ({}));
      setNote(r.ok ? (d.emailVerified ? "Your email is already verified." : "We sent a code to your email. It is valid for 30 minutes.") : d.message || "Could not send the code. Please try again later.");
      if (r.ok && d.emailVerified) setVerified(true);
    } catch { setNote("You seem to be offline. Please try again when you are connected."); } finally { setBusy(false); }
  };
  const confirm = async (e) => {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true); setNote("");
    try {
      const r = await apiFetch("/api/auth/verify-email", { method: "POST", body: JSON.stringify({ code: code.trim() }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { setVerified(true); try { const u = JSON.parse(localStorage.getItem("mydailyos_user") || "null"); if (u) localStorage.setItem("mydailyos_user", JSON.stringify({ ...u, emailVerified: true })); } catch { /* ignore */ } }
      else setNote(d.message || "That code did not work.");
    } catch { setNote("You seem to be offline. Please try again when you are connected."); } finally { setBusy(false); }
  };

  return (
    <form className="account-form verify-card" onSubmit={confirm} aria-label="Verify your email">
      <h2>Verify your email</h2>
      <p className="card-description">Confirm that {email || "this address"} is yours. Until then FlexFit will not send weekly summaries or backups to it.</p>
      <div className="data-actions">
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="8-character code" autoComplete="one-time-code" maxLength={20} aria-label="Verification code" />
        <button className="secondary-button" type="submit" disabled={busy || !code.trim()}>Verify</button>
        <button className="secondary-button" type="button" disabled={busy} onClick={send}>Send me a code</button>
      </div>
      {note && <p className="card-description" role="status">{note}</p>}
    </form>
  );
}
