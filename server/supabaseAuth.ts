import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { Router, type Request, type Response } from "express";
import {
  REFRESH_COOKIE_NAME,
  appendSetCookie,
  buildCookieString,
  checkSlidingRateLimit,
  clearFailedLoginAttempts,
  getAllowedOrigins,
  isAccountLocked,
  isHttpsRequest,
  isPlainObject,
  parseCookies,
  recordFailedLoginAttempt,
  sanitizeText,
  validateEmailAddress,
  validateFullName,
  validatePhoneNumber,
  validateServerPasswordStrength,
} from "./security.ts";

export interface PublicAuthUser {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  emailVerified: boolean;
  authProvider: "password" | "google";
  createdAt: string;
}

function stripSurroundingQuotes(value: string): string {
  return value.trim().replace(/^["']+|["']+$/g, "").trim();
}

function normalizeSupabaseUrl(rawUrl: string): string {
  let cleaned = stripSurroundingQuotes(rawUrl)
    .replace(/\/rest\/v1\/?$/i, "")
    .replace(/\/+$/, "");
  if (cleaned && !/^https?:\/\//i.test(cleaned) && cleaned.includes(".")) {
    cleaned = `https://${cleaned}`;
  }
  return cleaned;
}

class AuthConfigError extends Error {
  constructor(message = "Account authentication is not configured on this server yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in your hosting environment variables and redeploy, or click 'Continue as guest'.") {
    super(message);
    this.name = "AuthConfigError";
  }
}

export function getSupabaseServerConfig(): { url: string; key: string } {
  const url = normalizeSupabaseUrl(
    process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? ""
  );
  const key = stripSurroundingQuotes(
    process.env.SUPABASE_PUBLISHABLE_KEY ??
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
      ""
  );
  return { url, key };
}

function createServerSupabaseClient(): SupabaseClient {
  const { url, key } = getSupabaseServerConfig();
  if (!url || !key) {
    throw new AuthConfigError();
  }
  try {
    new URL(url);
  } catch {
    throw new AuthConfigError(
      "VITE_SUPABASE_URL is not a valid URL. Check your environment variables (it should look like https://your-project.supabase.co)."
    );
  }
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function mapSupabaseUser(user: User): PublicAuthUser {
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const appMetadata = (user.app_metadata ?? {}) as Record<string, unknown>;
  const fullNameRaw =
    typeof metadata.full_name === "string"
      ? metadata.full_name
      : typeof metadata.name === "string"
        ? metadata.name
        : user.email?.split("@")[0] ?? "Student";
  const phoneRaw =
    typeof metadata.phone === "string" ? metadata.phone : user.phone ?? "";
  const provider = appMetadata.provider === "google" ? "google" : "password";

  return {
    id: user.id,
    fullName: fullNameRaw.trim() || "Student",
    phone: phoneRaw.trim(),
    email: user.email ?? "",
    emailVerified: Boolean(user.email_confirmed_at || provider === "google"),
    authProvider: provider,
    createdAt: user.created_at ?? new Date().toISOString(),
  };
}

function setRefreshTokenCookie(req: Request, res: Response, refreshToken: string): void {
  const cookie = buildCookieString(REFRESH_COOKIE_NAME, refreshToken, {
    https: isHttpsRequest(req),
    maxAgeSeconds: 30 * 24 * 60 * 60,
    httpOnly: true,
  });
  appendSetCookie(res, cookie);
}

function clearRefreshTokenCookie(req: Request, res: Response): void {
  const cookie = buildCookieString(REFRESH_COOKIE_NAME, "", {
    https: isHttpsRequest(req),
    maxAgeSeconds: 0,
    httpOnly: true,
  });
  appendSetCookie(res, cookie);
}

function resolveSafeRedirectOrigin(req: Request): string {
  const origin = req.headers.origin;
  const allowed = getAllowedOrigins(req);
  if (typeof origin === "string" && allowed.has(origin)) {
    return origin;
  }
  const first = allowed.values().next().value;
  return first || "";
}

export async function verifySupabaseBearerToken(
  req: Request
): Promise<{ user: PublicAuthUser; accessToken: string } | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return null;
  }
  const token = header.slice(7).trim();
  if (!token || token.length > 4096) {
    return null;
  }
  const { url, key } = getSupabaseServerConfig();
  if (!url || !key) return null;

  const client = createServerSupabaseClient();
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) {
    return null;
  }
  return { user: mapSupabaseUser(data.user), accessToken: token };
}

export function createSupabaseAuthRouter(): Router {
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    next();
  });

  router.post("/signup", async (req: Request, res: Response) => {
    if (
      !checkSlidingRateLimit(
        req,
        res,
        "auth-signup",
        8,
        15 * 60 * 1000,
        "Too many signup attempts. Please wait a few minutes and try again."
      )
    ) {
      return;
    }

    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: "Invalid request payload." });
      return;
    }

    const fullName = validateFullName(req.body.fullName);
    if (!fullName) {
      res.status(400).json({ error: "Please enter your full name (2 to 100 characters)." });
      return;
    }

    const phone = validatePhoneNumber(req.body.phone);
    if (!phone) {
      res.status(400).json({ error: "Please enter a valid phone number (7 to 15 digits)." });
      return;
    }

    const email = validateEmailAddress(req.body.email);
    if (!email) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }

    const passwordCheck = validateServerPasswordStrength(req.body.password, {
      email,
      fullName,
    });
    if (!passwordCheck.valid) {
      res.status(400).json({ error: passwordCheck.error });
      return;
    }

    try {
      const client = createServerSupabaseClient();
      const redirectOrigin = resolveSafeRedirectOrigin(req);
      const { data, error } = await client.auth.signUp({
        email,
        password: req.body.password as string,
        options: {
          ...(redirectOrigin ? { emailRedirectTo: redirectOrigin } : {}),
          data: {
            full_name: fullName,
            phone,
          },
        },
      });

      if (error) {
        const msg = (error.message ?? "").toLowerCase();
        const code = (error as { code?: string }).code ?? "";
        console.warn("[auth/signup] Supabase rejected signup:", error.status ?? 400, code || "unknown");

        if (msg.includes("rate limit") || msg.includes("too many") || error.status === 429) {
          res.status(429).json({
            error: "Too many sign-up or email attempts right now. Please wait a few minutes and try again.",
          });
          return;
        }
        if (
          msg.includes("already registered") ||
          msg.includes("already exists") ||
          code === "user_already_exists"
        ) {
          res.status(409).json({
            error: "An account with this email already exists. Please click 'Already have an account? Log in' below.",
          });
          return;
        }
        if (msg.includes("error sending confirmation") || msg.includes("sending email")) {
          res.status(503).json({
            error: "Confirmation email could not be sent right now (Supabase email limit reached). Wait a few minutes or toggle off Confirm email in Supabase Authentication -> Providers -> Email.",
          });
          return;
        }
        if (msg.includes("signups not allowed") || msg.includes("signup_disabled") || msg.includes("disabled")) {
          res.status(400).json({
            error: "New account sign-ups are disabled in Supabase Authentication settings.",
          });
          return;
        }
        if (msg.includes("password")) {
          res.status(400).json({
            error: "Password does not meet Supabase password rules. Try including a special character (e.g. ! or @).",
          });
          return;
        }
        if (msg.includes("database error")) {
          res.status(500).json({
            error: "Database profile trigger error. Please run supabase/schema.sql in your Supabase Dashboard SQL Editor.",
          });
          return;
        }
        res.status(400).json({
          error: "Could not create your account with the provided details. Please check your email format and password.",
        });
        return;
      }

      if (data.session && data.user) {
        setRefreshTokenCookie(req, res, data.session.refresh_token);
        res.json({
          accessToken: data.session.access_token,
          expiresAt:
            (data.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600) * 1000,
          user: mapSupabaseUser(data.user),
        });
        return;
      }

      if (
        data.user &&
        Array.isArray(data.user.identities) &&
        data.user.identities.length === 0
      ) {
        res.json({
          requiresEmailConfirmation: true,
          email,
          message:
            "If this email is eligible, check your inbox for a confirmation link, or log in if you already have an account.",
        });
        return;
      }

      res.json({
        requiresEmailConfirmation: true,
        email,
        message:
          "Account created. Please check your email for a confirmation link, then log in.",
      });
    } catch (err) {
      if (err instanceof AuthConfigError) {
        res.status(503).json({
          code: "AUTH_NOT_CONFIGURED",
          error: err.message,
        });
        return;
      }
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error("[auth/signup] Unexpected error:", errMsg);
      res.status(503).json({
        error: "Unable to complete registration right now. Please try again shortly, or click 'Continue as guest'.",
      });
    }
  });

  router.post("/login", async (req: Request, res: Response) => {
    if (
      !checkSlidingRateLimit(
        req,
        res,
        "auth-login-ip",
        20,
        15 * 60 * 1000,
        "Too many sign-in attempts from this network. Please wait 15 minutes."
      )
    ) {
      return;
    }

    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: "Invalid request payload." });
      return;
    }

    const email = validateEmailAddress(req.body.email);
    const password = typeof req.body.password === "string" ? req.body.password : "";
    if (!email || !password || password.length > 128) {
      res.status(400).json({ error: "Please enter a valid email address and password." });
      return;
    }

    const lock = isAccountLocked(email);
    if (lock.locked) {
      res.setHeader("Retry-After", String(lock.retryAfterSec));
      res.status(429).json({
        error:
          "Too many failed sign-in attempts for this account. Please wait 15 minutes or reset your password.",
      });
      return;
    }

    try {
      const client = createServerSupabaseClient();
      const { data, error } = await client.auth.signInWithPassword({
        email,
        password,
      });

      if (error || !data.session || !data.user) {
        const msg = (error?.message ?? "").toLowerCase();
        if (msg.includes("email not confirmed")) {
          res.status(401).json({
            error:
              "Please confirm your email address via the confirmation link sent to your inbox before logging in.",
            requiresEmailConfirmation: true,
            email,
          });
          return;
        }
        if (error?.status === 429 || msg.includes("rate limit") || msg.includes("too many")) {
          res.status(429).json({
            error: "Too many sign-in attempts right now. Please wait a few minutes and try again.",
          });
          return;
        }

        const lockResult = recordFailedLoginAttempt(email);
        if (lockResult.lockedNow) {
          res.setHeader("Retry-After", String(lockResult.retryAfterSec));
          res.status(429).json({
            error:
              "Too many failed sign-in attempts. Your account sign-in is temporarily locked for 15 minutes.",
          });
          return;
        }

        res.status(401).json({ error: "Invalid email address or password." });
        return;
      }

      clearFailedLoginAttempts(email);
      setRefreshTokenCookie(req, res, data.session.refresh_token);

      res.json({
        accessToken: data.session.access_token,
        expiresAt:
          (data.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600) * 1000,
        user: mapSupabaseUser(data.user),
      });
    } catch (err) {
      if (err instanceof AuthConfigError) {
        res.status(503).json({
          code: "AUTH_NOT_CONFIGURED",
          error: err.message,
        });
        return;
      }
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error("[auth/login] Unexpected error:", errMsg);
      res.status(503).json({
        error: "Unable to sign in right now. Please try again shortly, or click 'Continue as guest'.",
      });
    }
  });

  router.post("/resend-confirmation", async (req: Request, res: Response) => {
    if (
      !checkSlidingRateLimit(
        req,
        res,
        "auth-resend-ip",
        5,
        15 * 60 * 1000,
        "Too many confirmation email requests. Please wait a few minutes."
      )
    ) {
      return;
    }

    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: "Invalid request payload." });
      return;
    }

    const email = validateEmailAddress(req.body.email);
    if (!email) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }

    if (
      !checkSlidingRateLimit(
        req,
        res,
        "auth-resend-email",
        3,
        15 * 60 * 1000,
        "Too many confirmation requests for this email. Please wait a few minutes.",
        email
      )
    ) {
      return;
    }

    try {
      const client = createServerSupabaseClient();
      const redirectOrigin = resolveSafeRedirectOrigin(req);
      await client.auth.resend({
        type: "signup",
        email,
        options: redirectOrigin ? { emailRedirectTo: redirectOrigin } : undefined,
      });
      res.json({
        message:
          "If this account awaits confirmation, a new link has been sent to your inbox.",
      });
    } catch (err) {
      if (err instanceof AuthConfigError) {
        res.status(503).json({ code: "AUTH_NOT_CONFIGURED", error: err.message });
        return;
      }
      res.status(503).json({ error: "Could not resend confirmation email right now." });
    }
  });

  router.post("/forgot-password", async (req: Request, res: Response) => {
    if (
      !checkSlidingRateLimit(
        req,
        res,
        "auth-forgot-ip",
        5,
        15 * 60 * 1000,
        "Too many password reset requests. Please wait a few minutes."
      )
    ) {
      return;
    }

    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: "Invalid request payload." });
      return;
    }

    const email = validateEmailAddress(req.body.email);
    if (!email) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }

    if (
      !checkSlidingRateLimit(
        req,
        res,
        "auth-forgot-email",
        3,
        15 * 60 * 1000,
        "Too many reset attempts for this email. Please check your inbox or wait 15 minutes.",
        email
      )
    ) {
      return;
    }

    try {
      const client = createServerSupabaseClient();
      const redirectOrigin = resolveSafeRedirectOrigin(req);
      await client.auth.resetPasswordForEmail(
        email,
        redirectOrigin ? { redirectTo: redirectOrigin } : undefined
      );
    } catch {
      // Uniform response prevents user enumeration
    }

    res.json({
      message:
        "If an account exists for that email address, a password reset link has been sent to your inbox.",
    });
  });

  router.post("/update-password", async (req: Request, res: Response) => {
    if (
      !checkSlidingRateLimit(
        req,
        res,
        "auth-update-pw",
        5,
        15 * 60 * 1000,
        "Too many password update attempts. Please wait a few minutes."
      )
    ) {
      return;
    }

    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: "Invalid request payload." });
      return;
    }

    const verified = await verifySupabaseBearerToken(req);
    if (!verified) {
      res.status(401).json({
        error: "Your password recovery link has expired. Please request a new reset email.",
      });
      return;
    }

    const passwordCheck = validateServerPasswordStrength(req.body.newPassword, {
      email: verified.user.email,
      fullName: verified.user.fullName,
    });
    if (!passwordCheck.valid) {
      res.status(400).json({ error: passwordCheck.error });
      return;
    }

    try {
      const { url, key } = getSupabaseServerConfig();
      const updateRes = await fetch(`${url}/auth/v1/user`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          apikey: key,
          Authorization: `Bearer ${verified.accessToken}`,
        },
        body: JSON.stringify({ password: req.body.newPassword }),
      });

      if (!updateRes.ok) {
        res.status(400).json({ error: "Could not update your password. Please request a new reset link." });
        return;
      }

      const updatedUserRaw = (await updateRes.json().catch(() => null)) as User | null;
      const user = updatedUserRaw ? mapSupabaseUser(updatedUserRaw) : verified.user;

      if (typeof req.body.refreshToken === "string" && req.body.refreshToken.trim()) {
        setRefreshTokenCookie(req, res, sanitizeText(req.body.refreshToken, 4096));
      }

      clearFailedLoginAttempts(user.email);
      res.json({
        accessToken: verified.accessToken,
        expiresAt: Date.now() + 55 * 60 * 1000,
        user,
      });
    } catch {
      res.status(503).json({ error: "Unable to update your password right now." });
    }
  });

  router.post("/oauth-session", async (req: Request, res: Response) => {
    if (
      !checkSlidingRateLimit(
        req,
        res,
        "auth-oauth-session",
        20,
        15 * 60 * 1000
      )
    ) {
      return;
    }

    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: "Invalid request payload." });
      return;
    }

    const accessToken = sanitizeText(req.body.accessToken, 4096);
    const refreshToken = sanitizeText(req.body.refreshToken, 4096);
    if (!accessToken || !refreshToken) {
      res.status(400).json({ error: "Missing OAuth session tokens." });
      return;
    }

    try {
      const client = createServerSupabaseClient();
      const { data, error } = await client.auth.getUser(accessToken);
      if (error || !data.user) {
        res.status(401).json({ error: "Could not verify sign-in session." });
        return;
      }

      const now = Date.now();
      const rawExpiresAt = req.body.expiresAt;
      const safeExpiresAt =
        typeof rawExpiresAt === "number" && Number.isFinite(rawExpiresAt)
          ? Math.min(now + 24 * 60 * 60 * 1000, Math.max(now + 60_000, rawExpiresAt))
          : now + 55 * 60 * 1000;

      setRefreshTokenCookie(req, res, refreshToken);
      res.json({
        accessToken,
        expiresAt: safeExpiresAt,
        user: mapSupabaseUser(data.user),
      });
    } catch (err) {
      if (err instanceof AuthConfigError) {
        res.status(503).json({ code: "AUTH_NOT_CONFIGURED", error: err.message });
        return;
      }
      res.status(503).json({ error: "Could not complete sign-in session." });
    }
  });

  router.post("/refresh", async (req: Request, res: Response) => {
    if (
      !checkSlidingRateLimit(
        req,
        res,
        "auth-refresh",
        40,
        15 * 60 * 1000
      )
    ) {
      return;
    }

    const cookies = parseCookies(req);
    const refreshToken = cookies[REFRESH_COOKIE_NAME];
    if (!refreshToken) {
      res.json({ authenticated: false });
      return;
    }

    try {
      const client = createServerSupabaseClient();
      const { data, error } = await client.auth.refreshSession({
        refresh_token: refreshToken,
      });

      if (error || !data.session || !data.user) {
        clearRefreshTokenCookie(req, res);
        res.json({ authenticated: false });
        return;
      }

      setRefreshTokenCookie(req, res, data.session.refresh_token);
      res.json({
        authenticated: true,
        accessToken: data.session.access_token,
        expiresAt:
          (data.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600) * 1000,
        user: mapSupabaseUser(data.user),
      });
    } catch {
      res.json({ authenticated: false });
    }
  });

  router.post("/logout", async (req: Request, res: Response) => {
    if (
      !checkSlidingRateLimit(
        req,
        res,
        "auth-logout",
        30,
        15 * 60 * 1000
      )
    ) {
      return;
    }

    const allDevices = Boolean(isPlainObject(req.body) && req.body.allDevices);
    const header = req.headers.authorization;
    const token = header && header.startsWith("Bearer ") ? header.slice(7).trim() : "";

    clearRefreshTokenCookie(req, res);

    if (token) {
      try {
        const { url, key } = getSupabaseServerConfig();
        if (url && key) {
          await fetch(
            `${url}/auth/v1/logout?scope=${allDevices ? "global" : "local"}`,
            {
              method: "POST",
              headers: {
                apikey: key,
                Authorization: `Bearer ${token}`,
              },
            }
          );
        }
      } catch {
        // Ignore network errors during logout cleanup
      }
    }

    res.json({ ok: true });
  });

  return router;
}
