import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  ArrowRight,
  KeyRound,
  Eye,
  EyeOff,
  Mail,
  ArrowLeft,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { useFest } from '../context/FestContext';
import {
  getEffectiveEventLogo,
  getEffectiveEventName,
  getEffectiveEventSubtitle,
} from '../utils/eventBranding';
import { isValidEmail, validateSuperAdminSetupForm } from '../utils/authUtils';
import { OfflineStatusBadge, PWAInstallButton } from './PwaControls';

export const LoginView: React.FC = () => {
  const {
    superAdminExists,
    superAdminCheckError,
    refreshSuperAdminStatus,
    registerSuperAdmin,
    loginWithEmailPassword,
    loginWithGoogle,
    sendPasswordReset,
    authError,
    clearAuthError,
    settings,
  } = useFest();

  const eventName = getEffectiveEventName(settings);
  const eventSubtitle = getEffectiveEventSubtitle(settings);
  const eventLogo = getEffectiveEventLogo(settings);

  const [authView, setAuthView] = useState<'login' | 'forgot'>('login');

  // First-time Super Admin Sign-Up fields
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);

  // Standard Email/Password Login fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Forgot Password field
  const [forgotEmail, setForgotEmail] = useState('');

  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [crestError, setCrestError] = useState(false);

  useEffect(() => {
    setCrestError(false);
  }, [eventLogo]);

  const handleSuperAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setLocalSuccess(null);
    clearAuthError();

    const validation = validateSuperAdminSetupForm({
      email: setupEmail,
      password: setupPassword,
      confirmPassword: setupConfirmPassword,
    });
    if (!validation.valid) {
      setLocalError(validation.error || 'Please check your Super Admin details.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await registerSuperAdmin({
        email: setupEmail,
        password: setupPassword,
        confirmPassword: setupConfirmPassword,
      });
      if (!res.ok && res.error) {
        setLocalError(res.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setLocalSuccess(null);
    clearAuthError();

    if (!isValidEmail(loginEmail)) {
      setLocalError('Enter a valid registered email address.');
      return;
    }
    if (!loginPassword) {
      setLocalError('Enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginWithEmailPassword(loginEmail, loginPassword);
      if (res.ok) {
        setLoginPassword('');
      } else if (res.error) {
        setLocalError(res.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLocalError(null);
    setLocalSuccess(null);
    clearAuthError();
    setGoogleBusy(true);
    try {
      const res = await loginWithGoogle();
      if (!res.ok && res.error) {
        setLocalError(res.error);
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setLocalSuccess(null);
    clearAuthError();

    if (!isValidEmail(forgotEmail)) {
      setLocalError('Enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await sendPasswordReset(forgotEmail);
      if (!res.ok) {
        setLocalError(res.error || 'Could not send password reset email.');
        return;
      }
      setLocalSuccess(
        res.message ||
          'Password reset email sent! Please check your inbox and spam folder for the official Firebase password reset link.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const activeError = localError || authError;

  const isInitialSetup = superAdminExists === false;
  const isCheckingSetup = superAdminExists === null;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Institutional Command Panel */}
      <div className="lg:w-[46%] bg-[#0A192F] text-white p-8 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-4 mb-10">
            {!crestError ? (
              <img
                src={eventLogo}
                alt={`${eventName} Logo`}
                referrerPolicy="no-referrer"
                onError={() => setCrestError(true)}
                className="w-14 h-14 rounded-md bg-white p-1 object-contain border border-white/15 shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-md bg-emerald-800/40 border border-emerald-500/40 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-7 h-7 text-emerald-400" />
              </div>
            )}
            <div>
              <p className="text-xs font-medium tracking-wide text-emerald-400">
                Bangladesh Army University of Science &amp; Technology
              </p>
              <p className="text-sm font-medium text-slate-300 mt-0.5">
                {eventSubtitle} · Date {settings.eventDate}
              </p>
            </div>
          </div>

          <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-white leading-tight [text-wrap:balance] mb-5">
            {eventName} — {eventSubtitle}
          </h1>
          <p className="text-slate-300 text-base leading-relaxed max-w-lg mb-10">
            Centralized meal token verification, duplicate collection prevention, VIP &amp; judge
            fast-track clearance, and offline-ready multi-counter logistics for festival
            attendees.
          </p>

          <div className="border-t border-white/10 pt-6 grid grid-cols-3 gap-6 max-w-lg">
            <div>
              <p className="font-mono text-2xl font-semibold text-white tabular-nums">1x</p>
              <p className="text-xs text-slate-400 mt-1">Single-Use QR Lock</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-emerald-400 tabular-nums">&lt;50ms</p>
              <p className="text-xs text-slate-400 mt-1">Offline-Ready Verify</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-white tabular-nums">7</p>
              <p className="text-xs text-slate-400 mt-1">RBAC Access Roles</p>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-3">
            <span>Firebase Authentication &amp; Firestore RBAC</span>
            <span aria-hidden="true">·</span>
            <span>HTML5 Camera Scanner</span>
            <span aria-hidden="true">·</span>
            <span>Offline Cache Ready</span>
          </div>
          <div className="flex items-center gap-2">
            <OfflineStatusBadge />
            <PWAInstallButton compact />
          </div>
        </div>
      </div>

      {/* Right Authentication & Initial Setup Portal */}
      <div className="flex-1 flex items-center justify-center p-6 lg:p-14">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-8">
          {isCheckingSetup ? (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Verifying System Setup</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Checking Firestore authorization status...
                </p>
              </div>
              {superAdminCheckError ? (
                <div className="space-y-3">
                  <div
                    role="alert"
                    className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 leading-relaxed"
                  >
                    {superAdminCheckError}
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshSuperAdminStatus()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry Connection
                  </button>
                </div>
              ) : (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600">
                  Connecting to Firebase Authentication &amp; Cloud Firestore...
                </div>
              )}
            </div>
          ) : isInitialSetup ? (
            <>
              <div className="mb-6">
                <h2 className="text-xl font-bold text-slate-900">Create Super Admin Account</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Initial Setup: Register the primary Super Admin account. Once created, this setup
                  screen is permanently locked.
                </p>
              </div>

              {activeError && (
                <div
                  role="alert"
                  className="mb-5 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800"
                >
                  {activeError}
                </div>
              )}

              <form onSubmit={(e) => void handleSuperAdminSetup(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="setup-email-input"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Email
                  </label>
                  <input
                    id="setup-email-input"
                    type="email"
                    autoComplete="email"
                    required
                    value={setupEmail}
                    onChange={(e) => {
                      setSetupEmail(e.target.value);
                      setLocalError(null);
                      clearAuthError();
                    }}
                    placeholder="superadmin@institution.edu"
                    className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>

                <div>
                  <label
                    htmlFor="setup-password-input"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Password (minimum 6 characters)
                  </label>
                  <div className="relative">
                    <input
                      id="setup-password-input"
                      type={showSetupPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={setupPassword}
                      onChange={(e) => {
                        setSetupPassword(e.target.value);
                        setLocalError(null);
                        clearAuthError();
                      }}
                      placeholder="Minimum 6 characters"
                      className="w-full pl-3 pr-10 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSetupPassword((prev) => !prev)}
                      aria-label={showSetupPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      {showSetupPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="setup-confirm-password-input"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="setup-confirm-password-input"
                    type={showSetupPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={setupConfirmPassword}
                    onChange={(e) => {
                      setSetupConfirmPassword(e.target.value);
                      setLocalError(null);
                      clearAuthError();
                    }}
                    placeholder="Re-enter password"
                    className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-700 text-white text-sm font-medium rounded-md hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {submitting ? 'Creating Super Admin...' : 'Create Super Admin Account'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </>
          ) : authView === 'forgot' ? (
            <>
              <div className="mb-6">
                <h2 className="text-xl font-bold text-slate-900">Reset Password</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Enter your registered email address to receive an official Firebase password reset
                  link.
                </p>
              </div>

              {activeError && (
                <div
                  role="alert"
                  className="mb-5 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800"
                >
                  {activeError}
                </div>
              )}

              {localSuccess && (
                <div
                  role="status"
                  className="mb-5 p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900 flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{localSuccess}</span>
                </div>
              )}

              <form onSubmit={(e) => void handleForgotPasswordSubmit(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="forgot-email-input"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Registered Email Address
                  </label>
                  <input
                    id="forgot-email-input"
                    type="email"
                    autoComplete="email"
                    required
                    value={forgotEmail}
                    onChange={(e) => {
                      setForgotEmail(e.target.value);
                      setLocalError(null);
                      setLocalSuccess(null);
                      clearAuthError();
                    }}
                    placeholder="user@institution.edu"
                    className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-700 text-white text-sm font-medium rounded-md hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Mail className="w-4 h-4" />
                  {submitting ? 'Sending Reset Email...' : 'Send Password Reset Email'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setLocalError(null);
                    setLocalSuccess(null);
                    clearAuthError();
                    setAuthView('login');
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Sign In
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="mb-6">
                <h2 className="text-xl font-bold text-slate-900">Sign In</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Sign in with your registered email and password or an authorized Google account.
                </p>
              </div>

              {activeError && (
                <div
                  role="alert"
                  className="mb-5 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800"
                >
                  {activeError}
                </div>
              )}

              {localSuccess && (
                <div
                  role="status"
                  className="mb-5 p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900 flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{localSuccess}</span>
                </div>
              )}

              <form onSubmit={(e) => void handleEmailLogin(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-email-input"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Email Address
                  </label>
                  <input
                    id="login-email-input"
                    type="email"
                    autoComplete="email"
                    required
                    value={loginEmail}
                    onChange={(e) => {
                      setLoginEmail(e.target.value);
                      setLocalError(null);
                      clearAuthError();
                    }}
                    placeholder="user@institution.edu"
                    className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="login-password-input"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setLocalError(null);
                        setLocalSuccess(null);
                        clearAuthError();
                        setForgotEmail(loginEmail);
                        setAuthView('forgot');
                      }}
                      className="text-xs font-medium text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer"
                    >
                      Forgot Password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="login-password-input"
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={loginPassword}
                      onChange={(e) => {
                        setLoginPassword(e.target.value);
                        setLocalError(null);
                        clearAuthError();
                      }}
                      placeholder="Enter your password"
                      className="w-full pl-3 pr-10 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      {showLoginPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || googleBusy}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-700 text-white text-sm font-medium rounded-md hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {submitting ? 'Signing In...' : 'Sign In with Email'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="relative my-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-3 text-slate-500">Or continue with</span>
                </div>
              </div>

              <button
                type="button"
                disabled={submitting || googleBusy}
                onClick={() => void handleGoogleSignIn()}
                className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 bg-[#0A192F] text-white text-sm font-medium rounded-md hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <KeyRound className="w-4 h-4 text-emerald-400" />
                {googleBusy ? 'Connecting Google Account...' : 'Sign in with Google'}
              </button>

              <p className="text-xs text-slate-500 leading-relaxed mt-5">
                Access is restricted to accounts explicitly registered in Firestore. Contact the
                Super Admin to request role provisioning.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
