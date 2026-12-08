import { startSession, signInExtras, newPkceChallenge } from '../auth/session';
import { useEffect, useState } from 'react';
import { API_URL } from '../config';
import '../auth/auth.css';
import ForgotPassword from './ForgotPassword';
import { useT } from "../i18n";

async function readResponse(response) {
  const text = await response.text();
  let data = {};

  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }

  if (!response.ok) {
    throw new Error(
      data.message || `Request failed (${response.status})`
    );
  }

  return data;
}

export default function AuthPage({ onAuthenticated, notice = '' }) {
  const { t } = useT();

  const [mode, setMode] = useState('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState(notice);
  const [busy, setBusy] = useState(false);
  const [adult, setAdult] = useState(false);   // "I am 18 or older": needed to create an account (also the first time with Google)

  async function submit(event) {
    event.preventDefault();
    setError('');

    if (mode === 'signup' && password !== confirm) {
      setError('Passwords do not match');
      return;
    }
    if (mode === 'signup' && !adult) {
      setError('Please confirm that you are 18 or older. FlexFit is for adults.');
      return;
    }

    setBusy(true);

    try {
      const response = await fetch(
        `${API_URL}/api/auth/${mode === 'login' ? 'login' : 'signup'}`,
        {
          method: 'POST',
          ...(signInExtras().credentials ? { credentials: signInExtras().credentials } : {}),
          headers: { 'Content-Type': 'application/json', ...signInExtras().headers },
          body: JSON.stringify({
            name,
            email,
            password,
            ...(mode === 'signup' ? { ageConfirmed: adult === true } : {}),
          }),
        }
      );

      const data = await readResponse(response);

      // A different person on this browser must not see the previous person's saved dashboard.
      localStorage.removeItem('mydailyos_dash_v1');
      startSession(data.token);          // cookie mode: only a harmless marker is kept; the token stays in the httpOnly cookie
      localStorage.setItem(
        'mydailyos_user',
        JSON.stringify(data.user)
      );

      onAuthenticated(data.user);
    } catch (requestError) {
      setError(requestError.message || 'Unable to continue');
    } finally {
      setBusy(false);
    }
  }

  function switchMode(nextMode) {
    setMode(nextMode);
    setError('');
  }

  if (mode === 'forgot') return <ForgotPassword onBack={() => switchMode('login')} />;

  return (
    <div className="auth-shell" data-mode={mode}>
      <div className="auth-card">
        <div className="auth-brand">
          <div className="auth-logo">F</div>
          <div>
            <h1>{t("ui.authpage.flexfit")}</h1>
            <p>{t("ui.authpage.your-daily-operating-system")}</p>
          </div>
        </div>

        <div className="auth-heading">
          <h2>{mode === 'signup' ? 'Create your account' : 'Welcome back'}</h2>
          <p>
            {mode === 'signup'
              ? 'One account works across web and mobile.'
              : 'Sign in to continue to FlexFit.'}
          </p>
        </div>

        <form onSubmit={submit}>
          {mode === 'signup' && (
            <label>
              {t("ui.authpage.name")}
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                required
              />
            </label>
          )}

          <label>
            {t("ui.authpage.email")}
            <input
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              type="email"
              autoComplete="email"
              required
            />
          </label>

          <label>
            {t("ui.authpage.password")}
            <input
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              minLength={8}
              required
            />
          </label>

          {mode === 'signup' && (
            <label>
              {t("ui.authpage.confirm-password")}
              <input
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
              />
            </label>
          )}

          {mode === 'signup' && (
            <label className="auth-check">
              <input type="checkbox" checked={adult} onChange={(event) => setAdult(event.target.checked)} required />
              {' '}I am 18 or older. FlexFit is for adults, and I have read the <a href="/privacy" target="_blank" rel="noreferrer">{t("ui.authpage.privacy-policy")}</a>.
            </label>
          )}

          {error && <div className="auth-error">{error}</div>}

          <button type="submit" disabled={busy}>
            {busy
              ? mode === 'signup'
                ? 'Creating…'
                : 'Signing in…'
              : mode === 'signup'
                ? 'Create account'
                : 'Login'}
          </button>
        </form>

        {mode !== 'forgot' && (
          <button
            type="button"
            className="auth-google"
            onClick={async () => {
              // PKCE: keep a secret here, send the server only its hash. `age18` carries the tick so a NEW account made through Google also has the 18+ confirmation.
              const challenge = await newPkceChallenge();
              window.location.href = `${API_URL}/api/google/start?returnTo=${encodeURIComponent(`${window.location.origin}/`)}&challenge=${challenge}${adult ? '&age18=1' : ''}`;
            }}
          >
            {t("ui.authpage.continue-with-google")}
          </button>
        )}

        {mode === 'login' && (
          <label className="auth-check auth-check-small">
            <input type="checkbox" checked={adult} onChange={(event) => setAdult(event.target.checked)} />
            {' '}I am 18 or older (needed only the first time you use Google)
          </label>
        )}

        <p className="auth-hint">{t("ui.authpage.already-have-an-account-google")}</p>

        {mode === 'login' && (
          <button type="button" className="auth-switch" onClick={() => switchMode('forgot')}>
            {t("ui.authpage.forgot-password")}
          </button>
        )}

        <button
          type="button"
          className="auth-switch"
          onClick={() => switchMode(mode === 'signup' ? 'login' : 'signup')}
        >
          {mode === 'signup'
            ? 'Already have an account? Login'
            : 'Need an account? Create one'}
        </button>

        <p className="auth-legal">
          By continuing you agree to how we handle your data in our{' '}
          <a href="/privacy" target="_blank" rel="noopener noreferrer">{t("ui.authpage.privacy-policy-2")}</a>.
        </p>
      </div>
    </div>
  );
}
