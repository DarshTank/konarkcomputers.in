"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import { useSearchParams } from 'next/navigation';
import { getSupabaseBrowser } from '@/lib/supabase/browser';
import { ArrowLeft, Cpu, FileText, Loader2, Lock, Package, ShieldCheck } from 'lucide-react';
import styles from './login.module.css';

/*
 * Sign-in uses Google Identity Services (the "Sign in with Google" button), then
 * hands Google's ID token to Supabase with signInWithIdToken. The browser talks to
 * Google directly, so Google's account chooser names this site
 * ("to continue to konarkcomputers.in") instead of the Supabase project address
 * that a redirect-based OAuth flow shows.
 */

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleIdentity {
  accounts: {
    id: {
      initialize(config: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
        nonce?: string;
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
        context?: 'signin' | 'signup' | 'use';
        ux_mode?: 'popup' | 'redirect';
        use_fedcm_for_button?: boolean;
      }): void;
      renderButton(
        parent: HTMLElement,
        options: {
          type?: 'standard' | 'icon';
          theme?: 'outline' | 'filled_blue' | 'filled_black';
          size?: 'large' | 'medium' | 'small';
          text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
          shape?: 'rectangular' | 'pill' | 'circle' | 'square';
          logo_alignment?: 'left' | 'center';
          width?: number;
        }
      ): void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

const ERRORS = {
  denied: 'Access denied: that Google account is not an authorized administrator.',
  failed: 'Google sign-in could not be completed. Please try again.',
  notConfigured:
    'Sign-in is not configured: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and NEXT_PUBLIC_GOOGLE_CLIENT_ID must be set.',
  scriptFailed: 'Could not load Google sign-in. Check your connection or disable blockers for this page.',
};

/** Only same-site admin paths, so the login page cannot be used as an open redirect. */
function safeRedirect(value: string | null): string {
  return value && /^\/admin(\/|$|\?)/.test(value) && !value.startsWith('//') ? value : '/admin';
}

/**
 * A fresh nonce per attempt: Google embeds the hashed value in the ID token and
 * Supabase checks it against the raw one, so a captured token cannot be replayed.
 */
async function createNonce(): Promise<{ raw: string; hashed: string }> {
  const raw = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { raw, hashed };
}

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const IS_CONFIGURED = Boolean(
  GOOGLE_CLIENT_ID && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

function LoginForm() {
  const searchParams = useSearchParams();
  const redirectPath = safeRedirect(searchParams.get('redirect'));

  const buttonRef = useRef<HTMLDivElement>(null);
  const [scriptReady, setScriptReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(IS_CONFIGURED ? null : ERRORS.notConfigured);

  /** Draws Google's button to fit the slot (Google allows 200–400px). */
  const renderGoogleButton = useCallback(() => {
    const google = window.google;
    const slot = buttonRef.current;
    if (!google || !slot) return;
    const width = Math.max(200, Math.min(320, Math.floor(slot.clientWidth) || 320));
    slot.replaceChildren();
    google.accounts.id.renderButton(slot, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'signin_with',
      shape: 'pill',
      logo_alignment: 'center',
      width,
    });
  }, []);

  const setupButton = useCallback(async () => {
    const google = window.google;
    if (!IS_CONFIGURED || !google || !buttonRef.current) return;

    const nonce = await createNonce();
    google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID!,
      nonce: nonce.hashed,
      context: 'signin',
      ux_mode: 'popup',
      auto_select: false,
      use_fedcm_for_button: true,
      callback: async ({ credential }) => {
        if (!credential) {
          setError(ERRORS.failed);
          return;
        }
        setError(null);
        setLoading(true);
        const supabase = getSupabaseBrowser();
        const { error: signInError } = await supabase.auth.signInWithIdToken({
          provider: 'google',
          token: credential,
          nonce: nonce.raw,
        });
        if (signInError) {
          console.error('Google sign-in error:', signInError);
          setError(ERRORS.failed);
          setLoading(false);
          void setupButton(); // a nonce is single-use: arm the button with a new one
          return;
        }

        // The server decides who is an admin (allowlist + verified token); the
        // same check guards every admin page and API request.
        const check = await fetch('/api/admin/auth/session', { cache: 'no-store' }).catch(() => null);
        if (!check?.ok) {
          await supabase.auth.signOut();
          setError(check?.status === 401 ? ERRORS.denied : ERRORS.failed);
          setLoading(false);
          void setupButton();
          return;
        }

        // A full navigation, so the middleware sees the new session cookie.
        window.location.assign(redirectPath);
      },
    });

    renderGoogleButton();
  }, [redirectPath, renderGoogleButton]);

  // Google's button is a fixed-width iframe, so redraw it whenever the slot
  // changes width (rotation, resize) instead of letting it overflow the card.
  useEffect(() => {
    const slot = buttonRef.current;
    if (!scriptReady || !slot || typeof ResizeObserver === 'undefined') return;
    let lastWidth = slot.clientWidth;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      const width = slot.clientWidth;
      if (width === lastWidth) return;
      lastWidth = width;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(renderGoogleButton);
    });
    observer.observe(slot);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [scriptReady, renderGoogleButton]);

  // Covers a script already loaded by an earlier visit to this page in the same tab.
  useEffect(() => {
    if (window.google) setScriptReady(true);
  }, []);

  useEffect(() => {
    if (scriptReady) void setupButton();
  }, [scriptReady, setupButton]);

  return (
    <div className={styles.loginPage}>
      {IS_CONFIGURED && (
        <Script
          src="https://accounts.google.com/gsi/client"
          strategy="afterInteractive"
          onReady={() => setScriptReady(true)}
          onError={() => setError(ERRORS.scriptFailed)}
        />
      )}
      <div className={styles.backdropGrid} aria-hidden="true" />
      <div className={`${styles.glow} ${styles.glowAccent}`} aria-hidden="true" />
      <div className={`${styles.glow} ${styles.glowTeal}`} aria-hidden="true" />

      <div className={styles.loginCard}>
        {/* Brand panel */}
        <aside className={styles.brandPanel}>
          <div className={styles.brandTop}>
            <div className={styles.logoTile}>
              <img src="/kon.webp" alt="Konark Computers emblem" />
            </div>
            <div>
              <span className={styles.eyebrow}>Est. 1999 · Rajkot</span>
              <h1 className={styles.brandName}>Konark Computers</h1>
            </div>
          </div>

          <p className={styles.brandIntro}>
            The back office for your website: quotations, catalog, pricing and PC build rules in one place.
          </p>

          <ul className={styles.featureList}>
            <li className={styles.featureItem}>
              <span className={styles.featureIcon}><FileText size={17} /></span>
              Quotations &amp; customer requests
            </li>
            <li className={styles.featureItem}>
              <span className={styles.featureIcon}><Package size={17} /></span>
              Products, brands &amp; categories
            </li>
            <li className={styles.featureItem}>
              <span className={styles.featureIcon}><Cpu size={17} /></span>
              Compatibility rules &amp; PC builds
            </li>
          </ul>

          <p className={styles.tagline}>To win your smile.</p>
        </aside>

        {/* Sign-in panel */}
        <section className={styles.signInPanel}>
          <span className={styles.signInEyebrow}>
            <ShieldCheck size={14} /> Admin access
          </span>
          <h2 className={styles.signInTitle}>Welcome back</h2>
          <p className={styles.signInText}>Sign in with your authorised Google account to open the admin console.</p>

          {error && <div className={styles.errorAlert} role="alert">{error}</div>}

          <div className={styles.buttonArea}>
            {loading ? (
              <div className={styles.status}>
                <Loader2 size={18} className="animate-spin" />
                <span>Signing in...</span>
              </div>
            ) : (
              !scriptReady && IS_CONFIGURED && !error && (
                <div className={styles.status}>
                  <Loader2 size={18} className="animate-spin" />
                  <span>Loading Google sign-in...</span>
                </div>
              )
            )}
            {/* Google draws its button here; kept mounted so it can be re-armed after an error. */}
            <div ref={buttonRef} className={styles.googleSlot} style={{ display: loading ? 'none' : 'flex' }} />
          </div>

          <p className={styles.notice}>
            <Lock size={14} />
            <span>Restricted to authorised Konark Computers staff. Every sign-in is checked on the server.</span>
          </p>

          <Link href="/" className={styles.backLink}>
            <ArrowLeft size={16} /> Back to website
          </Link>
        </section>
      </div>
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <React.Suspense fallback={<div className={styles.loginPage} />}>
      <LoginForm />
    </React.Suspense>
  );
}
