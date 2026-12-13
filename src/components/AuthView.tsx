import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Loader2, ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabase";
import {
  ApiError,
  type AuthChallengeResponse,
  type AuthSessionResponse,
  fetchAuthChallenge,
  getGoogleAuthUrl,
  loginAccount,
  refreshSessionFromCookie,
  requestPasswordReset,
  resendConfirmationEmail,
  signupAccount,
  updateRecoveredPassword,
} from "../utils/api";
import { validatePasswordStrength } from "../utils/passwordPolicy";

export type AuthMode = "signup" | "login" | "forgot" | "recovery";

interface AuthViewProps {
  initialMode?: AuthMode;
  onAuthSuccess: (session: AuthSessionResponse) => void;
  onContinueWithoutAccount: () => void;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: "light" | "dark" | "auto";
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

function stripControlChars(value: string): string {
  return value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
}

function isAllowedOAuthUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    if (parsed.origin === "https://accounts.google.com") return true;
    const rawSupabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? "")
      .trim()
      .replace(/\/rest\/v1\/?$/i, "")
      .replace(/\/+$/, "");
    if (rawSupabaseUrl) {
      return parsed.origin === new URL(rawSupabaseUrl).origin;
    }
    return false;
  } catch {
    return false;
  }
}

function isValidAuthSessionPayload(value: unknown): value is AuthSessionResponse {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.accessToken !== "string" ||
    candidate.accessToken.length === 0 ||
    candidate.accessToken.length > 4096 ||
    typeof candidate.expiresAt !== "number" ||
    !Number.isFinite(candidate.expiresAt) ||
    candidate.expiresAt <= 0 ||
    !candidate.user ||
    typeof candidate.user !== "object"
  ) {
    return false;
  }
  const user = candidate.user as Record<string, unknown>;
  return typeof user.id === "string" && user.id.length > 0 && typeof user.email === "string";
}

export const AuthView: React.FC<AuthViewProps> = ({
  initialMode = "signup",
  onAuthSuccess,
  onContinueWithoutAccount,
}) => {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Sign-up fields
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Login fields
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState<string | null>(
    null
  );

  // Forgot password / recovery fields
  const [resetEmail, setResetEmail] = useState("");
  const [recoveryUserEmail, setRecoveryUserEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Bot & abuse protection state
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileFailed, setTurnstileFailed] = useState(false);
  const [challenge, setChallenge] = useState<AuthChallengeResponse["challenge"] | null>(
    null
  );
  const [challengeAnswer, setChallengeAnswer] = useState("");
  const [honeypotWebsite, setHoneypotWebsite] = useState("");
  const [isLoadingChallenge, setIsLoadingChallenge] = useState(false);
  const [challengeError, setChallengeError] = useState(false);
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);

  const loadChallenge = useCallback(async (keepFallback = false) => {
    setIsLoadingChallenge(true);
    setChallengeError(false);
    try {
      const data = await fetchAuthChallenge();
      setTurnstileSiteKey(data.turnstileSiteKey ?? null);
      setChallenge(data.challenge ?? null);
      setChallengeAnswer("");
      setTurnstileToken("");
      if (!keepFallback) {
        setTurnstileFailed(false);
      }
    } catch {
      setChallengeError(true);
    } finally {
      setIsLoadingChallenge(false);
    }
  }, []);

  const resetBotVerification = useCallback(() => {
    if (
      turnstileSiteKey &&
      !turnstileFailed &&
      window.turnstile &&
      turnstileWidgetIdRef.current
    ) {
      try {
        window.turnstile.reset(turnstileWidgetIdRef.current);
      } catch {
        // Ignore widget reset errors
      }
      setTurnstileToken("");
      return;
    }
    void loadChallenge(true);
  }, [loadChallenge, turnstileSiteKey, turnstileFailed]);

  useEffect(() => {
    setMode(initialMode);
    setError(null);
    setNotice(null);
  }, [initialMode]);

  useEffect(() => {
    if (mode === "recovery") return;
    void loadChallenge(turnstileFailed);
  }, [mode, loadChallenge, turnstileFailed]);

  // Dynamically load and render Cloudflare Turnstile when site key is configured
  useEffect(() => {
    if (!turnstileSiteKey || turnstileFailed || mode === "recovery") {
      return;
    }

    let cancelled = false;

    const mountWidget = () => {
      if (cancelled || !turnstileContainerRef.current || !window.turnstile) return;
      if (turnstileWidgetIdRef.current) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // Ignore removal errors
        }
        turnstileWidgetIdRef.current = null;
      }
      turnstileWidgetIdRef.current = window.turnstile.render(
        turnstileContainerRef.current,
        {
          sitekey: turnstileSiteKey,
          theme: "dark",
          callback: (token: string) => {
            if (!cancelled) {
              setTurnstileToken(token);
              setTurnstileFailed(false);
            }
          },
          "expired-callback": () => {
            if (!cancelled) setTurnstileToken("");
          },
          "error-callback": () => {
            if (!cancelled) {
              setTurnstileToken("");
              setTurnstileFailed(true);
            }
          },
        }
      );
    };

    const handleScriptError = () => {
      if (!cancelled) {
        setTurnstileToken("");
        setTurnstileFailed(true);
      }
    };

    if (window.turnstile) {
      mountWidget();
    } else {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src^="https://challenges.cloudflare.com/turnstile/"]'
      );
      if (existingScript) {
        existingScript.addEventListener("load", mountWidget, { once: true });
        existingScript.addEventListener("error", handleScriptError, { once: true });
      } else {
        const script = document.createElement("script");
        script.src =
          "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.addEventListener("load", mountWidget, { once: true });
        script.addEventListener("error", handleScriptError, { once: true });
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      if (turnstileWidgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // Ignore cleanup errors
        }
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [turnstileSiteKey, turnstileFailed, mode]);

  useEffect(() => {
    if (mode !== "recovery" || !supabase) return;
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (active && data.user?.email) {
        setRecoveryUserEmail(data.user.email);
      }
    });
    return () => {
      active = false;
    };
  }, [mode]);

  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) {
        return;
      }
      if (event.data?.type === "SUPABASE_OAUTH_COMPLETE") {
        setIsSubmitting(true);
        setError(null);
        try {
          if (isValidAuthSessionPayload(event.data.session)) {
            onAuthSuccess(event.data.session);
            return;
          }
          const refreshed = await refreshSessionFromCookie();
          if (!refreshed.authenticated) {
            setError("Could not complete Google sign-in. Please try again.");
            return;
          }
          onAuthSuccess({
            accessToken: refreshed.accessToken,
            expiresAt: refreshed.expiresAt,
            user: refreshed.user,
          });
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not complete Google sign-in."
          );
        } finally {
          setIsSubmitting(false);
        }
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [onAuthSuccess]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
    setPendingConfirmEmail(null);
    setPassword("");
    setLoginPassword("");
    setNewPassword("");
    setShowPassword(false);
    setShowLoginPassword(false);
    setShowNewPassword(false);
    setChallengeAnswer("");
    setTurnstileToken("");
  };

  const signupPwCheck = validatePasswordStrength(password, { email, fullName });
  const resetPwCheck = validatePasswordStrength(newPassword, {
    email: resetEmail || recoveryUserEmail,
  });

  const getBotPayloadOrError = ():
    | { ok: true; payload: { turnstileToken?: string; challengeToken?: string; challengeAnswer?: string; website: string } }
    | { ok: false; error: string } => {
    if (turnstileSiteKey && !turnstileFailed) {
      if (!turnstileToken) {
        return { ok: false, error: "Please complete the security verification widget." };
      }
      return {
        ok: true,
        payload: {
          turnstileToken,
          website: honeypotWebsite,
        },
      };
    }

    const trimmedAnswer = challengeAnswer.trim();
    if (!challenge?.token || !/^\d{1,3}$/.test(trimmedAnswer)) {
      return {
        ok: false,
        error: "Please answer the quick security check question.",
      };
    }
    return {
      ok: true,
      payload: {
        challengeToken: challenge.token,
        challengeAnswer: trimmedAnswer,
        website: honeypotWebsite,
      },
    };
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setNotice(null);

    const cleanName = stripControlChars(fullName).trim();
    const cleanPhone = stripControlChars(phone).trim();
    const cleanEmail = stripControlChars(email).trim().toLowerCase();

    if (cleanName.length < 2 || cleanName.length > 100) {
      setError("Please enter your full name (2 to 100 characters).");
      return;
    }
    const digits = cleanPhone.replace(/\D/g, "");
    if (!/^[+\d\s().-]+$/.test(cleanPhone) || digits.length < 7 || digits.length > 15) {
      setError("Please enter a valid phone number (7 to 15 digits).");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail) || cleanEmail.length > 160) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!signupPwCheck.valid) {
      setError(signupPwCheck.error || "Please choose a stronger password.");
      return;
    }

    const bot = getBotPayloadOrError();
    if (!bot.ok) {
      setError(bot.error);
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await signupAccount({
        fullName: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        password,
        ...bot.payload,
      });
      if (
        "requiresEmailConfirmation" in result &&
        result.requiresEmailConfirmation
      ) {
        setMode("login");
        setLoginEmail(result.email);
        setPendingConfirmEmail(result.email);
        setNotice(result.message);
      } else {
        onAuthSuccess(result as AuthSessionResponse);
      }
    } catch (err) {
      resetBotVerification();
      if (err instanceof ApiError && err.status === 409) {
        setLoginEmail(cleanEmail);
      }
      setError(
        err instanceof Error ? err.message : "Could not create your account."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setNotice(null);
    setPendingConfirmEmail(null);

    const cleanEmail = stripControlChars(loginEmail).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!loginPassword) {
      setError("Please enter your password.");
      return;
    }

    const bot = getBotPayloadOrError();
    if (!bot.ok) {
      setError(bot.error);
      return;
    }

    setIsSubmitting(true);
    try {
      const session = await loginAccount({
        email: cleanEmail,
        password: loginPassword,
        ...bot.payload,
      });
      onAuthSuccess(session);
    } catch (err) {
      resetBotVerification();
      if (
        err instanceof ApiError &&
        err.data?.requiresEmailConfirmation === true
      ) {
        setPendingConfirmEmail(cleanEmail);
      }
      setError(
        err instanceof Error
          ? err.message
          : "Invalid email address or password."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!pendingConfirmEmail || isSubmitting) return;
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    try {
      await resendConfirmationEmail(pendingConfirmEmail);
      setNotice(
        `A confirmation email was resent to ${pendingConfirmEmail}. Please check your inbox.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not resend confirmation email."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleContinue = async () => {
    if (isSubmitting) return;
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    try {
      const url = await getGoogleAuthUrl();
      if (!isAllowedOAuthUrl(url)) {
        setError("Unexpected Google Sign-In URL returned by authentication provider.");
        return;
      }
      const popup = window.open(
        url,
        "supabase_google_oauth",
        "width=520,height=640"
      );
      if (!popup) {
        setError("Please allow popups in your browser to continue with Google.");
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Google Sign-In is unavailable right now."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setNotice(null);

    const cleanEmail = stripControlChars(resetEmail).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    const bot = getBotPayloadOrError();
    if (!bot.ok) {
      setError(bot.error);
      return;
    }

    setIsSubmitting(true);
    try {
      await requestPasswordReset(cleanEmail, bot.payload);
      setNotice(
        "If an account exists for that email address, a password reset link has been sent to your inbox."
      );
      resetBotVerification();
    } catch (err) {
      resetBotVerification();
      setError(
        err instanceof Error
          ? err.message
          : "Could not send password reset email."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRecoveryUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setNotice(null);

    if (!resetPwCheck.valid) {
      setError(resetPwCheck.error || "Please choose a stronger password.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (!supabase) {
        setError("Authentication service is not configured.");
        return;
      }
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      const refreshToken = data.session?.refresh_token;
      if (!accessToken) {
        setError(
          "Your password recovery link has expired or is invalid. Please request a new reset email."
        );
        return;
      }
      const session = await updateRecoveredPassword(
        newPassword,
        accessToken,
        refreshToken
      );
      onAuthSuccess(session);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update your password."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const heading =
    mode === "signup"
      ? "Create your account"
      : mode === "login"
        ? "Log in to your account"
        : mode === "recovery"
          ? "Set a new password"
          : "Reset your password";

  const subtitle =
    mode === "signup"
      ? "Join to build courses and save your progress in the cloud."
      : mode === "login"
        ? "Sign in to continue building courses and tracking your progress."
        : mode === "recovery"
          ? "Choose a new strong password for your account."
          : "Enter your registered email address to receive a password reset link.";

  const inputClass =
    "w-full rounded-xl border border-[#2F2F2C] bg-[#181816] px-4 py-3.5 text-base sm:text-sm text-[#F5F5F2] placeholder:text-[#8E8E87] focus:border-[#4FD1B5] focus:outline-none transition-colors";

  const renderBotProtectionBlock = () => (
    <div className="space-y-2">
      {/* Hidden honeypot field to catch automated form-fillers */}
      <div className="sr-only" aria-hidden="true">
        <label htmlFor={`website-field-${mode}`}>Website</label>
        <input
          id={`website-field-${mode}`}
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={honeypotWebsite}
          onChange={(e) => setHoneypotWebsite(e.target.value)}
        />
      </div>

      {turnstileSiteKey && !turnstileFailed ? (
        <div className="space-y-1.5">
          <div
            ref={turnstileContainerRef}
            className="flex min-h-[65px] items-center justify-center rounded-xl border border-[#2B2B28] bg-[#141412] p-2"
          />
          {challenge && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setTurnstileToken("");
                  setTurnstileFailed(true);
                }}
                className="text-[11px] text-[#8E8E87] hover:text-[#54D8BC] transition-colors cursor-pointer"
              >
                Having trouble loading verification? Use quick check instead
              </button>
            </div>
          )}
        </div>
      ) : challenge ? (
        <div className="rounded-xl border border-[#2F2F2C] bg-[#141412] px-4 py-3">
          {turnstileSiteKey && turnstileFailed && (
            <p className="mb-2 text-[11px] text-[#8E8E87]">
              Cloudflare check couldn&apos;t connect in this window — using built-in verification instead.
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`human-check-${mode}`}
              className="flex items-center gap-1.5 text-xs font-medium text-[#D6D6CE]"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#54D8BC]" aria-hidden="true" />
              <span>{challenge.prompt}</span>
            </label>
            <button
              type="button"
              onClick={() => void loadChallenge(true)}
              disabled={isSubmitting}
              className="text-[11px] font-medium text-[#54D8BC] hover:underline cursor-pointer"
            >
              New check
            </button>
          </div>
          <input
            id={`human-check-${mode}`}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={3}
            required
            value={challengeAnswer}
            onChange={(e) =>
              setChallengeAnswer(e.target.value.replace(/[^\d]/g, ""))
            }
            placeholder="Enter answer"
            disabled={isSubmitting}
            className="mt-2 min-h-[44px] w-full rounded-lg border border-[#2F2F2C] bg-[#181816] px-3 py-2 text-base sm:text-sm text-[#F5F5F2] placeholder:text-[#8E8E87] focus:border-[#4FD1B5] focus:outline-none"
          />
        </div>
      ) : isLoadingChallenge ? (
        <div className="rounded-xl border border-[#2F2F2C] bg-[#141412] px-4 py-3 text-xs text-[#A5A59E] flex items-center gap-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4FD1B5]" aria-hidden="true" />
          <span>Loading security verification...</span>
        </div>
      ) : challengeError ? (
        <div className="rounded-xl border border-[#2F2F2C] bg-[#141412] px-4 py-3 flex items-center justify-between gap-3">
          <span className="text-xs text-[#A5A59E]">
            Security verification could not connect.
          </span>
          <button
            type="button"
            onClick={() => void loadChallenge(true)}
            className="min-h-[36px] text-xs font-medium text-[#54D8BC] hover:underline cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#121211] text-[#F5F5F2]">
      {/* Minimal Top Bar */}
      <header className="flex items-center justify-between px-4 py-3 sm:px-8 sm:py-4">
        <button
          type="button"
          onClick={onContinueWithoutAccount}
          className="inline-flex min-h-[44px] items-center font-editorial text-xl font-semibold tracking-tight cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4FD1B5] rounded-sm"
        >
          <span className="text-[#F5F5F2]">aprendiendo</span>
          <span className="text-[#4FD1B5]">.AI</span>
        </button>

        <button
          type="button"
          onClick={onContinueWithoutAccount}
          className="inline-flex min-h-[44px] items-center text-xs font-medium text-[#A1A19A] hover:text-[#F5F5F2] transition-colors cursor-pointer"
        >
          Continue as guest
        </button>
      </header>

      {/* Centered Auth Container */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-6 sm:px-5 sm:py-8">
        <div className="w-full max-w-[540px]">
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-center text-[#F5F5F2] tracking-tight">
            {heading}
          </h1>
          <p className="mt-2.5 text-center text-sm text-[#A5A59E]">
            {subtitle}
          </p>

          <div className="mt-6 sm:mt-7 rounded-2xl border border-[#2B2B28] bg-[#181816] p-5 sm:p-8">
            {error && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-3 text-xs leading-relaxed text-red-200"
              >
                <p>{error}</p>
                {pendingConfirmEmail && (
                  <button
                    type="button"
                    onClick={handleResendConfirmation}
                    disabled={isSubmitting}
                    className="mt-2 font-medium text-[#54D8BC] hover:underline cursor-pointer"
                  >
                    Resend confirmation email
                  </button>
                )}
              </div>
            )}

            {notice && (
              <div className="mb-4 rounded-xl border border-[#4FD1B5]/40 bg-[#152A25] px-4 py-3 text-xs leading-relaxed text-[#A7F3E2]">
                <p>{notice}</p>
                {pendingConfirmEmail && (
                  <button
                    type="button"
                    onClick={handleResendConfirmation}
                    disabled={isSubmitting}
                    className="mt-2 font-medium text-[#54D8BC] hover:underline cursor-pointer"
                  >
                    Resend confirmation email
                  </button>
                )}
              </div>
            )}

            {mode === "signup" && (
              <form onSubmit={handleSignup} className="space-y-4">
                <div>
                  <input
                    id="signup-fullname"
                    type="text"
                    required
                    maxLength={100}
                    value={fullName}
                    onChange={(e) => setFullName(stripControlChars(e.target.value))}
                    placeholder="Full name"
                    autoComplete="name"
                    disabled={isSubmitting}
                    className={inputClass}
                  />
                </div>

                <div>
                  <input
                    id="signup-phone"
                    type="tel"
                    required
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(stripControlChars(e.target.value))}
                    placeholder="Phone number"
                    autoComplete="tel"
                    disabled={isSubmitting}
                    className={inputClass}
                  />
                </div>

                <div>
                  <input
                    id="signup-email"
                    type="email"
                    required
                    maxLength={160}
                    value={email}
                    onChange={(e) => setEmail(stripControlChars(e.target.value))}
                    placeholder="Email address"
                    autoComplete="email"
                    disabled={isSubmitting}
                    className={inputClass}
                  />
                </div>

                <div>
                  <div className="relative">
                    <input
                      id="signup-password"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      maxLength={128}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password (at least 8 characters)"
                      autoComplete="new-password"
                      disabled={isSubmitting}
                      className={`${inputClass} pr-20`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex min-h-[38px] min-w-[56px] items-center justify-center rounded-full bg-[#1D3B35] px-3.5 py-1.5 text-xs font-medium text-[#56DEC0] hover:bg-[#244841] transition-colors cursor-pointer"
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>

                  {password.length > 0 && (
                    <PasswordRulesHint checks={signupPwCheck.checks} />
                  )}
                </div>

                {renderBotProtectionBlock()}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="mt-2 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#54D8BC] py-3.5 text-sm font-semibold text-[#0C211D] transition-colors hover:bg-[#44C7AA] disabled:opacity-60 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Creating account...</span>
                    </>
                  ) : (
                    <span>Sign up</span>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleGoogleContinue}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl border border-[#2F2F2C] bg-[#181816] py-3.5 text-sm font-medium text-[#F5F5F2] transition-colors hover:bg-[#22221F] disabled:opacity-60 cursor-pointer"
                >
                  <GoogleIcon />
                  <span>Continue with Google</span>
                </button>

                <div className="pt-3 flex justify-center">
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="inline-flex min-h-[44px] items-center rounded-full bg-[#162925] px-5 py-2 text-xs font-medium text-[#4FD1B5] hover:bg-[#1D3530] transition-colors cursor-pointer"
                  >
                    Already have an account? Log in
                  </button>
                </div>
              </form>
            )}

            {mode === "login" && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <input
                    id="login-email"
                    type="email"
                    required
                    maxLength={160}
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(stripControlChars(e.target.value))}
                    placeholder="Email address"
                    autoComplete="email"
                    disabled={isSubmitting}
                    className={inputClass}
                  />
                </div>

                <div className="relative">
                  <input
                    id="login-password"
                    type={showLoginPassword ? "text" : "password"}
                    required
                    maxLength={128}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Password"
                    autoComplete="current-password"
                    disabled={isSubmitting}
                    className={`${inputClass} pr-20`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex min-h-[38px] min-w-[56px] items-center justify-center rounded-full bg-[#1D3B35] px-3.5 py-1.5 text-xs font-medium text-[#56DEC0] hover:bg-[#244841] transition-colors cursor-pointer"
                  >
                    {showLoginPassword ? "Hide" : "Show"}
                  </button>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmail(loginEmail);
                      switchMode("forgot");
                    }}
                    className="inline-flex min-h-[44px] items-center text-xs font-medium text-[#4FD1B5] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>

                {renderBotProtectionBlock()}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#54D8BC] py-3.5 text-sm font-semibold text-[#0C211D] transition-colors hover:bg-[#44C7AA] disabled:opacity-60 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Logging in...</span>
                    </>
                  ) : (
                    <span>Log in</span>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleGoogleContinue}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl border border-[#2F2F2C] bg-[#181816] py-3.5 text-sm font-medium text-[#F5F5F2] transition-colors hover:bg-[#22221F] disabled:opacity-60 cursor-pointer"
                >
                  <GoogleIcon />
                  <span>Continue with Google</span>
                </button>

                <div className="pt-3 flex justify-center">
                  <button
                    type="button"
                    onClick={() => switchMode("signup")}
                    className="inline-flex min-h-[44px] items-center rounded-full bg-[#162925] px-5 py-2 text-xs font-medium text-[#4FD1B5] hover:bg-[#1D3530] transition-colors cursor-pointer"
                  >
                    Don&apos;t have an account? Sign up
                  </button>
                </div>
              </form>
            )}

            {mode === "forgot" && (
              <form onSubmit={handleForgotRequest} className="space-y-4">
                <div>
                  <input
                    id="reset-email"
                    type="email"
                    required
                    maxLength={160}
                    value={resetEmail}
                    onChange={(e) => setResetEmail(stripControlChars(e.target.value))}
                    placeholder="Registered email address"
                    autoComplete="email"
                    disabled={isSubmitting}
                    className={inputClass}
                  />
                </div>

                {renderBotProtectionBlock()}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#54D8BC] py-3.5 text-sm font-semibold text-[#0C211D] transition-colors hover:bg-[#44C7AA] disabled:opacity-60 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Sending reset link...</span>
                    </>
                  ) : (
                    <span>Send reset link</span>
                  )}
                </button>

                <div className="pt-3 flex justify-center">
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="inline-flex min-h-[44px] items-center rounded-full bg-[#162925] px-5 py-2 text-xs font-medium text-[#4FD1B5] hover:bg-[#1D3530] transition-colors cursor-pointer"
                  >
                    Back to Log in
                  </button>
                </div>
              </form>
            )}

            {mode === "recovery" && (
              <form onSubmit={handleRecoveryUpdate} className="space-y-4">
                <div>
                  <div className="relative">
                    <input
                      id="reset-new-password"
                      type={showNewPassword ? "text" : "password"}
                      required
                      minLength={8}
                      maxLength={128}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password (at least 8 characters)"
                      autoComplete="new-password"
                      disabled={isSubmitting}
                      className={`${inputClass} pr-20`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex min-h-[38px] min-w-[56px] items-center justify-center rounded-full bg-[#1D3B35] px-3.5 py-1.5 text-xs font-medium text-[#56DEC0] hover:bg-[#244841] transition-colors cursor-pointer"
                    >
                      {showNewPassword ? "Hide" : "Show"}
                    </button>
                  </div>

                  {newPassword.length > 0 && (
                    <PasswordRulesHint checks={resetPwCheck.checks} />
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#54D8BC] py-3.5 text-sm font-semibold text-[#0C211D] transition-colors hover:bg-[#44C7AA] disabled:opacity-60 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Updating password...</span>
                    </>
                  ) : (
                    <span>Update password</span>
                  )}
                </button>

                <div className="pt-3 flex justify-center">
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="inline-flex min-h-[44px] items-center rounded-full bg-[#162925] px-5 py-2 text-xs font-medium text-[#4FD1B5] hover:bg-[#1D3530] transition-colors cursor-pointer"
                  >
                    Back to Log in
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};

const PasswordRulesHint: React.FC<{
  checks: {
    minLength: boolean;
    hasUppercase: boolean;
    hasLowercase: boolean;
    hasNumber: boolean;
  };
}> = ({ checks }) => {
  const items = [
    { label: "8+ characters", ok: checks.minLength },
    { label: "Uppercase", ok: checks.hasUppercase },
    { label: "Lowercase", ok: checks.hasLowercase },
    { label: "Number", ok: checks.hasNumber },
  ];

  return (
    <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
      {items.map((item) => (
        <span
          key={item.label}
          className={`inline-flex items-center gap-1 ${
            item.ok ? "text-[#54D8BC]" : "text-[#8E8E87]"
          }`}
        >
          <Check className="h-3 w-3" aria-hidden="true" />
          <span>{item.label}</span>
        </span>
      ))}
    </div>
  );
};

const GoogleIcon: React.FC = () => (
  <svg
    className="h-4 w-4 shrink-0"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path
      fill="#EA4335"
      d="M12 5c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.19 14.97 0 12 0 7.31 0 3.25 2.69 1.29 6.61l3.66 2.84C5.84 6.86 8.67 5 12 5z"
    />
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.73 2.9c2.18-2.01 3.69-4.97 3.69-8.72z"
    />
    <path
      fill="#FBBC05"
      d="M4.95 14.55c-.24-.72-.38-1.49-.38-2.28s.14-1.56.38-2.28L1.29 7.15C.47 8.77 0 10.58 0 12.27s.47 3.5 1.29 5.12l3.66-2.84z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.73-2.9c-1.08.72-2.45 1.16-4.2 1.16-3.33 0-6.16-2.24-7.05-5.27l-3.66 2.84C3.25 21.31 7.31 24 12 24z"
    />
  </svg>
);
