// Full-screen welcome / login shown on startup when cloud sync is configured and
// the user is neither signed in nor has chosen to continue as a guest. Skippable:
// "Continue without signing in" drops straight into the local-only app.

const GOOGLE_G = `
  <svg class="gsi-logo" viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/>
    <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/>
    <path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z"/>
    <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/>
  </svg>`;

// A lightweight splash shown while Firebase resolves the persisted auth session,
// so a returning signed-in user sees a spinner rather than a flash of the login.
export function renderAuthSplash(root) {
  root.innerHTML = `
    <div class="welcome">
      <div class="welcome-card">
        <div class="welcome-mark">த</div>
        <div class="reader-spinner" aria-hidden="true"></div>
        <p class="welcome-sub">Loading…</p>
      </div>
    </div>`;
}

export function renderWelcome(root, { onSignIn, onGuest }) {
  root.innerHTML = `
    <div class="welcome">
      <div class="welcome-card">
        <div class="welcome-mark">த</div>
        <h1 class="welcome-title">Colloquial Tamil</h1>
        <p class="welcome-sub">Learn spoken Tamil from Asher &amp; Annamalai — flashcards, audio, and the book.</p>
        <button class="gsi-btn" id="welcome-signin" type="button">
          ${GOOGLE_G}<span>Sign in with Google</span>
        </button>
        <button class="welcome-guest" id="welcome-guest" type="button">Continue without signing in →</button>
        <p class="welcome-note">Sign in to sync your progress &amp; notes across devices. You can always do this later from Settings.</p>
        <p class="welcome-err" id="welcome-err" hidden></p>
      </div>
    </div>`;

  const signin = root.querySelector("#welcome-signin");
  const err = root.querySelector("#welcome-err");
  signin.onclick = async () => {
    err.hidden = true;
    signin.disabled = true;
    signin.querySelector("span").textContent = "Signing in…";
    try {
      await onSignIn();
      // On success the auth-state handler swaps to the app; if the popup was just
      // closed without completing, re-enable the button below.
    } catch (e) {
      err.textContent = "Sign-in didn't complete. Please try again.";
      err.hidden = false;
    }
    signin.disabled = false;
    signin.querySelector("span").textContent = "Sign in with Google";
  };

  root.querySelector("#welcome-guest").onclick = onGuest;
}
