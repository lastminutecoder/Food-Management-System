import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  ArrowRight,
  KeyRound,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react';
import { useFest } from '../context/FestContext';
import { CREDENTIAL_ROLES, PASSWORD_RESET_ROLES, ROLE_PERMISSIONS, UserRole } from '../types/fest';
import {
  getEffectiveEventLogo,
  getEffectiveEventName,
  getEffectiveEventSubtitle,
} from '../utils/eventBranding';
import { OfflineStatusBadge, PWAInstallButton } from './PwaControls';

export const LoginView: React.FC = () => {
  const {
    currentUser,
    logout,
    loginWithGoogle,
    loginWithCredentials,
    bootstrapSuperAdmin,
    requestAdminPasswordReset,
    verifyPasswordResetToken,
    completePasswordReset,
    pendingResetToken,
    clearPendingResetToken,
    authStatus,
    authError,
    settings,
  } = useFest();

  const eventName = getEffectiveEventName(settings);
  const eventSubtitle = getEffectiveEventSubtitle(settings);
  const eventLogo = getEffectiveEventLogo(settings);

  const [authView, setAuthView] = useState<'login' | 'forgot'>('login');
  const [selectedRole, setSelectedRole] = useState<UserRole>('Super Admin');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [bootstrapId, setBootstrapId] = useState('BAUST-SA-01');
  const [bootstrapPassword, setBootstrapPassword] = useState('');
  const [bootstrapConfirm, setBootstrapConfirm] = useState('');
  const [showBootstrapPassword, setShowBootstrapPassword] = useState(false);

  // Forgot Password state (Super Admin & Admin only)
  const [forgotRole, setForgotRole] = useState<UserRole>('Super Admin');
  const [forgotLoginId, setForgotLoginId] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);

  // Reset Password from Gmail link (?resetToken=...)
  const [tokenChecking, setTokenChecking] = useState(false);
  const [resetTokenMeta, setResetTokenMeta] = useState<{
    role: 'Super Admin' | 'Admin';
    displayName: string;
    loginId: string;
  } | null>(null);
  const [resetTokenError, setResetTokenError] = useState<string | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetSubmitting, setResetSubmitting] = useState(false);

  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [crestError, setCrestError] = useState(false);

  useEffect(() => {
    setCrestError(false);
  }, [eventLogo]);

  useEffect(() => {
    if (!pendingResetToken) {
      setResetTokenMeta(null);
      setResetTokenError(null);
      return;
    }
    let cancelled = false;
    setTokenChecking(true);
    setResetTokenError(null);
    setResetTokenMeta(null);
    setLocalError(null);
    setLocalSuccess(null);

    void verifyPasswordResetToken(pendingResetToken).then((res) => {
      if (cancelled) return;
      setTokenChecking(false);
      if (res.ok && res.role && res.loginId && res.displayName) {
        setResetTokenMeta({
          role: res.role,
          loginId: res.loginId,
          displayName: res.displayName,
        });
      } else {
        setResetTokenError(res.error || 'This password reset link is invalid or has expired.');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [pendingResetToken, verifyPasswordResetToken]);

  const needsBootstrap = Boolean(authStatus?.needsBootstrap);
  const isResetEligibleRole = PASSWORD_RESET_ROLES.includes(selectedRole);

  const selectedRoleStatus = useMemo(
    () => authStatus?.roles.find((r) => r.role === selectedRole),
    [authStatus, selectedRole]
  );

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setLocalSuccess(null);

    const cleanId = bootstrapId.trim();
    if (cleanId.length < 3) {
      setLocalError('Super Admin ID must be at least 3 characters.');
      return;
    }
    if (bootstrapPassword.length < 8) {
      setLocalError('Password must be at least 8 characters.');
      return;
    }
    if (bootstrapPassword !== bootstrapConfirm) {
      setLocalError('Password and confirmation do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await bootstrapSuperAdmin({ loginId: cleanId, password: bootstrapPassword });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCredentialLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setLocalSuccess(null);

    const cleanId = loginId.trim();
    if (!cleanId) {
      setLocalError('Enter your assigned Operator / Role ID.');
      return;
    }
    if (!password) {
      setLocalError('Enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const ok = await loginWithCredentials(selectedRole, cleanId, password);
      if (ok) {
        setPassword('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setLocalSuccess(null);

    if (!PASSWORD_RESET_ROLES.includes(forgotRole)) {
      setLocalError('Forgot password is only available for Super Admin and Admin accounts.');
      return;
    }

    const cleanEmail = forgotEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setLocalError('Enter your registered recovery Gmail address.');
      return;
    }

    setForgotBusy(true);
    try {
      const res = await requestAdminPasswordReset({
        role: forgotRole,
        loginId: forgotLoginId.trim() || undefined,
        email: cleanEmail,
      });
      if (!res.ok) {
        setLocalError(res.error || 'Could not send reset link.');
        return;
      }
      setLocalSuccess(
        res.message ||
          'If the entered Gmail matches a registered Super Admin or Admin recovery email, a password reset link has been sent.'
      );
    } finally {
      setForgotBusy(false);
    }
  };

  const handleCompletePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingResetToken) return;
    setLocalError(null);
    setLocalSuccess(null);

    if (resetNewPassword.length < 8) {
      setLocalError('New password must be at least 8 characters.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setLocalError('New password and confirmation do not match.');
      return;
    }

    setResetSubmitting(true);
    try {
      const res = await completePasswordReset({
        token: pendingResetToken,
        newPassword: resetNewPassword,
      });
      if (!res.ok) {
        setLocalError(res.error || 'Could not update password.');
        return;
      }
      if (currentUser) {
        await logout();
      }
      if (res.role) setSelectedRole(res.role);
      if (res.loginId) setLoginId(res.loginId);
      setPassword('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      clearPendingResetToken();
      setAuthView('login');
      setLocalSuccess(
        `Password updated for ${res.role || 'Account'} (${res.loginId || ''}). Sign in below with your new password.`
      );
    } finally {
      setResetSubmitting(false);
    }
  };

  const openForgotPasswordView = () => {
    setLocalError(null);
    setLocalSuccess(null);
    setForgotRole(PASSWORD_RESET_ROLES.includes(selectedRole) ? selectedRole : 'Super Admin');
    setForgotLoginId(loginId);
    setAuthView('forgot');
  };

  const activeError = localError || (authView === 'login' && !pendingResetToken ? authError : null);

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
              <p className="font-mono text-2xl font-semibold text-white tabular-nums">3</p>
              <p className="text-xs text-slate-400 mt-1">ID-Locked Access Roles</p>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-3">
            <span>Role ID &amp; Password Protection</span>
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

      {/* Right Authentication & Role Portal */}
      <div className="flex-1 flex items-center justify-center p-6 lg:p-14">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-8">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-slate-900">
              {pendingResetToken
                ? 'Set New Password'
                : authView === 'forgot'
                ? 'Admin Password Reset via Gmail'
                : needsBootstrap
                ? 'Initialize Super Admin Access'
                : 'Operator & Admin Sign In'}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {pendingResetToken
                ? 'Create a new password for your Super Admin or Admin account.'
                : authView === 'forgot'
                ? 'Available exclusively for Super Admin and Admin accounts. We will send a one-time link to your registered Gmail.'
                : needsBootstrap
                ? 'Create the first Super Admin ID and password to secure all role workspaces.'
                : 'Sign in with Google Workspace or your assigned Role ID and password.'}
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

          {pendingResetToken ? (
            <div className="space-y-4">
              {tokenChecking ? (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600">
                  Verifying password reset link...
                </div>
              ) : resetTokenError || !resetTokenMeta ? (
                <div className="space-y-4">
                  <div
                    role="alert"
                    className="p-3.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 leading-relaxed"
                  >
                    {resetTokenError || 'This password reset link is invalid or has expired.'}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        clearPendingResetToken();
                        setAuthView('forgot');
                      }}
                      className="flex-1 px-4 py-2.5 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      Request New Reset Link
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (currentUser) await logout();
                        clearPendingResetToken();
                        setAuthView('login');
                      }}
                      className="px-4 py-2.5 border border-slate-300 text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      Back to Sign In
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={(e) => void handleCompletePasswordReset(e)} className="space-y-4">
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 space-y-1">
                    <div>
                      <span className="text-slate-500">Role:</span>{' '}
                      <span className="font-semibold text-slate-900">{resetTokenMeta.role}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Account:</span>{' '}
                      <span className="font-medium text-slate-900">{resetTokenMeta.displayName}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Login ID:</span>{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {resetTokenMeta.loginId}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="reset-new-password"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      New Password (minimum 8 characters)
                    </label>
                    <div className="relative">
                      <input
                        id="reset-new-password"
                        type={showResetPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={resetNewPassword}
                        onChange={(e) => {
                          setResetNewPassword(e.target.value);
                          setLocalError(null);
                        }}
                        placeholder="Enter new strong password"
                        className="w-full pl-3 pr-10 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowResetPassword((p) => !p)}
                        aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                        className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-slate-700 cursor-pointer"
                      >
                        {showResetPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="reset-confirm-password"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Confirm New Password
                    </label>
                    <input
                      id="reset-confirm-password"
                      type={showResetPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={resetConfirmPassword}
                      onChange={(e) => {
                        setResetConfirmPassword(e.target.value);
                        setLocalError(null);
                      }}
                      placeholder="Re-enter new password"
                      className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={resetSubmitting}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-700 text-white text-sm font-medium rounded-md hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {resetSubmitting ? 'Updating Password...' : 'Save New Password'}
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      if (currentUser) await logout();
                      clearPendingResetToken();
                      setAuthView('login');
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Sign In
                  </button>
                </form>
              )}
            </div>
          ) : authView === 'forgot' ? (
            <form onSubmit={(e) => void handleForgotPasswordSubmit(e)} className="space-y-4">
              <div
                className={`p-3 rounded-md border text-xs leading-relaxed ${
                  authStatus?.emailConfigured
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {authStatus?.emailConfigured
                  ? 'Live Gmail delivery is active. Reset links expire in 15 minutes and work once.'
                  : 'Live Gmail delivery requires GMAIL_USER and GMAIL_APP_PASSWORD configured in server secrets.'}
              </div>

              <div>
                <label
                  htmlFor="forgot-role-selector"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Account Role (Super Admin &amp; Admin Only)
                </label>
                <select
                  id="forgot-role-selector"
                  value={forgotRole}
                  onChange={(e) => {
                    setForgotRole(e.target.value as UserRole);
                    setLocalError(null);
                  }}
                  className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                >
                  {PASSWORD_RESET_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="forgot-login-id"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Operator / Role ID (Optional if multiple accounts exist)
                </label>
                <input
                  id="forgot-login-id"
                  type="text"
                  value={forgotLoginId}
                  onChange={(e) => {
                    setForgotLoginId(e.target.value);
                    setLocalError(null);
                  }}
                  placeholder="e.g. BAUST-SA-01 or BAUST-ADM-01"
                  className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-md text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>

              <div>
                <label
                  htmlFor="forgot-email-input"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Registered Recovery Gmail Address
                </label>
                <input
                  id="forgot-email-input"
                  type="email"
                  autoComplete="email"
                  value={forgotEmail}
                  onChange={(e) => {
                    setForgotEmail(e.target.value);
                    setLocalError(null);
                  }}
                  placeholder="your.admin@gmail.com"
                  className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>

              <button
                type="submit"
                disabled={forgotBusy}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-700 text-white text-sm font-medium rounded-md hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Mail className="w-4 h-4" />
                {forgotBusy ? 'Sending Gmail Reset Link...' : 'Send Reset Link to Gmail'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setLocalError(null);
                  setLocalSuccess(null);
                  setAuthView('login');
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Sign In
              </button>
            </form>
          ) : (
            <>
              {/* Primary Google Sign-In */}
              <button
                type="button"
                onClick={() => void loginWithGoogle()}
                className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 bg-[#0A192F] text-white text-sm font-medium rounded-md hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <KeyRound className="w-4 h-4 text-emerald-400" />
                Sign in with Google (BAUST Firebase Auth)
              </button>

              <div className="relative my-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-3 text-slate-500">
                    {needsBootstrap
                      ? 'First-run Super Admin credential setup'
                      : 'Or sign in with Role ID & Password'}
                  </span>
                </div>
              </div>

              {needsBootstrap ? (
                <form onSubmit={(e) => void handleBootstrapSubmit(e)} className="space-y-4">
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 leading-relaxed">
                    No Super Admin password is set yet. Claim this account once; afterward you can
                    assign individual IDs and passwords for Super Admin, Admin, and Event Manager
                    (including multiple people per role) in{' '}
                    <span className="font-semibold text-slate-900">
                      Settings &rarr; Role Credentials
                    </span>
                    .
                  </div>

                  <div>
                    <label
                      htmlFor="bootstrap-login-id"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Super Admin ID
                    </label>
                    <input
                      id="bootstrap-login-id"
                      type="text"
                      autoComplete="username"
                      value={bootstrapId}
                      onChange={(e) => {
                        setBootstrapId(e.target.value);
                        setLocalError(null);
                      }}
                      placeholder="BAUST-SA-01"
                      className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-md text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="bootstrap-password"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      New Password (minimum 8 characters)
                    </label>
                    <div className="relative">
                      <input
                        id="bootstrap-password"
                        type={showBootstrapPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={bootstrapPassword}
                        onChange={(e) => {
                          setBootstrapPassword(e.target.value);
                          setLocalError(null);
                        }}
                        placeholder="Enter strong password"
                        className="w-full pl-3 pr-10 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBootstrapPassword((prev) => !prev)}
                        aria-label={showBootstrapPassword ? 'Hide password' : 'Show password'}
                        className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-slate-700 cursor-pointer"
                      >
                        {showBootstrapPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="bootstrap-confirm"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Confirm Password
                    </label>
                    <input
                      id="bootstrap-confirm"
                      type={showBootstrapPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={bootstrapConfirm}
                      onChange={(e) => {
                        setBootstrapConfirm(e.target.value);
                        setLocalError(null);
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
                    {submitting ? 'Securing Super Admin...' : 'Initialize Super Admin & Sign In'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleCredentialLogin(e)} className="space-y-4">
                  <div>
                    <label
                      htmlFor="role-selector"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Operational Role (RBAC)
                    </label>
                    <select
                      id="role-selector"
                      value={selectedRole}
                      onChange={(e) => {
                        setSelectedRole(e.target.value as UserRole);
                        setLocalError(null);
                      }}
                      className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    >
                      {CREDENTIAL_ROLES.map((role) => {
                        const status = authStatus?.roles.find((r) => r.role === role);
                        const stateSuffix = status
                          ? status.configured
                            ? ''
                            : ' (Locked — Password Not Set)'
                          : '';
                        return (
                          <option key={role} value={role}>
                            {role}
                            {stateSuffix}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md">
                    <p className="text-xs font-semibold text-slate-900">{selectedRole} Clearance</p>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      {ROLE_PERMISSIONS[selectedRole].summary}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-2">
                      <span className="font-mono tabular-nums">
                        {ROLE_PERMISSIONS[selectedRole].allowedPages.length} modules
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {selectedRoleStatus?.configured
                          ? selectedRoleStatus.source === 'env'
                            ? 'Credentials active (server secret)'
                            : 'Credentials active'
                          : 'Locked — ask Super Admin to set ID & password'}
                      </span>
                    </div>
                  </div>

                  {selectedRoleStatus && !selectedRoleStatus.configured && (
                    <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900">
                      <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        {selectedRole} has no assigned password yet. Sign in as Super Admin and set
                        credentials under Settings &rarr; Role Credentials.
                      </span>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="login-id-input"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Operator / Role ID
                    </label>
                    <input
                      id="login-id-input"
                      type="text"
                      autoComplete="username"
                      value={loginId}
                      onChange={(e) => {
                        setLoginId(e.target.value);
                        setLocalError(null);
                      }}
                      placeholder="Enter assigned Login ID"
                      className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-md text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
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
                      {isResetEligibleRole && (
                        <button
                          type="button"
                          onClick={openForgotPasswordView}
                          className="text-xs font-medium text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        id="login-password-input"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setLocalError(null);
                        }}
                        placeholder="Enter role password"
                        className="w-full pl-3 pr-10 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-700 text-white text-sm font-medium rounded-md hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {submitting ? 'Verifying Credentials...' : 'Verify ID & Sign In'}
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <p className="text-xs text-slate-500 leading-relaxed pt-1">
                    {isResetEligibleRole ? (
                      <>
                        Super Admin &amp; Admin accounts with a registered recovery Gmail can reset
                        forgotten passwords via{' '}
                        <button
                          type="button"
                          onClick={openForgotPasswordView}
                          className="font-medium text-emerald-700 hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>{' '}
                        or inside{' '}
                        <span className="font-medium text-slate-700">
                          Settings &rarr; Role Credentials
                        </span>
                        .
                      </>
                    ) : (
                      <>
                        Event Manager credentials are managed by Super Admin inside{' '}
                        <span className="font-medium text-slate-700">
                          Settings &rarr; Role Credentials
                        </span>
                        .
                      </>
                    )}
                  </p>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
