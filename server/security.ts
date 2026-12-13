import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import type { NextFunction, Request, Response } from "express";

export const ALLOWED_LEVELS = new Set(["Beginner", "Intermediate", "Advanced"]);
export const ALLOWED_DEPTHS = new Set(["Crash Course", "Comprehensive", "Deep Mastery"]);
export const ALLOWED_EXAM_TRACKS = new Set(["JAMB", "WAEC", "NECO"]);

const CSRF_COOKIE_NAME = "aprendiendo_csrf";
export const REFRESH_COOKIE_NAME = "aprendiendo_rt";
const CSRF_TTL_MS = 12 * 60 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

// Persistent HMAC signing key across restarts and stateless Vercel serverless invocations.
const SIGNING_SECRET = (() => {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 32) {
    return configured;
  }
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    const seed = [
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
      process.env.GEMINI_API_KEY,
      process.env.SUPABASE_URL,
      process.env.VITE_SUPABASE_URL,
      process.env.SUPABASE_PUBLISHABLE_KEY,
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    ]
      .filter(Boolean)
      .join("|");
    return crypto
      .createHmac("sha256", "aprendiendo-vercel-hmac-v1")
      .update(seed || "aprendiendo-vercel-fallback")
      .digest("hex");
  }
  const secretFile = path.join(os.tmpdir(), ".aprendiendo_hmac_secret");
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, "utf8").trim();
      if (/^[a-f0-9]{64}$/i.test(existing)) {
        return existing;
      }
    }
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString("hex");
  }
})();

const usedChallengeNonces = new Map<string, number>();

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function stripControlChars(value: string): string {
  return value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
}

export function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return stripControlChars(value).trim().slice(0, maxLen);
}

export function sanitizeSingleLine(value: unknown, maxLen: number): string {
  return sanitizeText(value, maxLen).replace(/[\r\n]+/g, " ").trim();
}

export function validateEmailAddress(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = stripControlChars(raw).trim().toLowerCase();
  if (!cleaned || cleaned.length > 160) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned)) return null;
  return cleaned;
}

export function validatePhoneNumber(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = sanitizeSingleLine(raw, 30);
  if (!/^[+\d\s().-]+$/.test(cleaned)) return null;
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return cleaned;
}

export function validateFullName(raw: unknown): string | null {
  const cleaned = sanitizeSingleLine(raw, 100).replace(/\s+/g, " ");
  if (cleaned.length < 2 || cleaned.length > 100) return null;
  return cleaned;
}

const COMMON_WEAK_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "12345678",
  "123456789",
  "1234567890",
  "qwerty123",
  "qwertyui",
  "admin123",
  "welcome1",
  "letmein1",
  "iloveyou",
  "changeme",
  "aprendiendo",
  "aprendiendo1",
  "aaaaaaaa",
  "00000000",
]);

export function validateServerPasswordStrength(
  password: unknown,
  context?: { email?: string; fullName?: string }
): { valid: boolean; error?: string } {
  if (typeof password !== "string") {
    return { valid: false, error: "Password is required." };
  }
  if (password.length < 8) {
    return { valid: false, error: "Password must be at least 8 characters long." };
  }
  if (password.length > 128) {
    return { valid: false, error: "Password must be 128 characters or fewer." };
  }
  if (password !== password.trim()) {
    return { valid: false, error: "Password cannot start or end with spaces." };
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
    return {
      valid: false,
      error: "Password must include at least one uppercase letter, one lowercase letter, and one number.",
    };
  }
  const normalized = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(normalized) || /^(.)\1{5,}$/.test(normalized)) {
    return {
      valid: false,
      error: "Please choose a less common, harder-to-guess password.",
    };
  }
  if (context?.email) {
    const localPart = context.email.split("@")[0]?.trim().toLowerCase() ?? "";
    if (localPart.length >= 3 && normalized.includes(localPart)) {
      return { valid: false, error: "Password cannot contain your email address." };
    }
  }
  if (context?.fullName) {
    const parts = context.fullName
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((p) => p.length >= 3);
    if (parts.some((p) => normalized.includes(p))) {
      return { valid: false, error: "Password cannot contain your name." };
    }
  }
  return { valid: true };
}

export function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.get("x-forwarded-proto");
  if (!proto) return false;
  return proto.split(",")[0]?.trim().toLowerCase() === "https";
}

export function getAllowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();
  const forwardedHost = req.get("x-forwarded-host");
  const rawHost = forwardedHost || req.get("host");
  if (rawHost) {
    const cleanHost = rawHost.split(",")[0].trim();
    const isValidHostHeader =
      /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(cleanHost) ||
      /^\[[0-9a-fA-F:]+\](?::\d{1,5})?$/.test(cleanHost);
    if (isValidHostHeader) {
      const proto = isHttpsRequest(req) ? "https" : req.protocol;
      allowed.add(`${proto}://${cleanHost}`);
      if (
        forwardedHost &&
        !cleanHost.startsWith("localhost") &&
        !cleanHost.startsWith("127.0.0.1")
      ) {
        allowed.add(`https://${cleanHost}`);
      }
    }
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && /^https?:\/\//i.test(appUrl)) {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // Ignore malformed APP_URL
    }
  }
  for (const vercelHost of [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]) {
    const clean = vercelHost?.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    if (clean && /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(clean)) {
      allowed.add(`https://${clean}`);
    }
  }
  const extra = process.env.ALLOWED_ORIGINS?.trim();
  if (extra) {
    for (const candidate of extra.split(",")) {
      const trimmed = candidate.trim();
      if (/^https?:\/\//i.test(trimmed)) {
        try {
          allowed.add(new URL(trimmed).origin);
        } catch {
          // Ignore malformed entry
        }
      }
    }
  }
  return allowed;
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function buildCookieString(
  name: string,
  value: string,
  options: {
    https: boolean;
    maxAgeSeconds?: number;
    httpOnly?: boolean;
  }
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/"];
  if (options.httpOnly !== false) {
    parts.push("HttpOnly");
  }
  if (typeof options.maxAgeSeconds === "number") {
    parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`);
  }
  if (options.https) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  return parts.join("; ");
}

export function appendSetCookie(res: Response, cookieStr: string): void {
  const prev = res.getHeader("Set-Cookie");
  if (!prev) {
    res.setHeader("Set-Cookie", cookieStr);
  } else if (Array.isArray(prev)) {
    res.setHeader("Set-Cookie", [...prev, cookieStr]);
  } else {
    res.setHeader("Set-Cookie", [String(prev), cookieStr]);
  }
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac("sha256", SIGNING_SECRET)
    .update(payloadB64)
    .digest("base64url");
}

export function createCsrfToken(): string {
  const payload = {
    nonce: crypto.randomBytes(16).toString("hex"),
    exp: Date.now() + CSRF_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${payloadB64}.${signPayload(payloadB64)}`;
}

export function verifyCsrfToken(token: string): boolean {
  if (!token || typeof token !== "string") return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const payloadB64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expectedSig = signPayload(payloadB64);
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    return typeof parsed?.exp === "number" && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

export function issueCsrfResponse(req: Request, res: Response): string {
  const token = createCsrfToken();
  const cookie = buildCookieString(CSRF_COOKIE_NAME, token, {
    https: isHttpsRequest(req),
    maxAgeSeconds: Math.floor(CSRF_TTL_MS / 1000),
    httpOnly: true,
  });
  appendSetCookie(res, cookie);
  return token;
}

export function csrfAndCorsMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const origin = req.headers.origin;
  const allowedOrigins = getAllowedOrigins(req);

  if (typeof origin === "string" && origin.length > 0) {
    if (!allowedOrigins.has(origin)) {
      res.status(403).json({ error: "Origin not permitted." });
      return;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-CSRF-Token, X-Requested-With"
    );
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  }

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (
    req.method === "POST" ||
    req.method === "PUT" ||
    req.method === "PATCH" ||
    req.method === "DELETE"
  ) {
    const contentType = (req.headers["content-type"] ?? "").toLowerCase();
    if (contentType.includes("multipart/form-data")) {
      res.status(415).json({ error: "File uploads and multipart payloads are not supported." });
      return;
    }
    if (contentType && !contentType.includes("application/json")) {
      res.status(415).json({ error: "Content-Type must be application/json." });
      return;
    }

    const referer = req.headers.referer;
    if (!origin && typeof referer === "string" && referer.length > 0) {
      try {
        const refOrigin = new URL(referer).origin;
        if (!allowedOrigins.has(refOrigin)) {
          res.status(403).json({ error: "Cross-origin request rejected." });
          return;
        }
      } catch {
        res.status(403).json({ error: "Invalid request referer." });
        return;
      }
    }

    const xRequestedWith = req.get("x-requested-with");
    const headerToken = req.get("x-csrf-token") ?? "";
    if (xRequestedWith !== "XMLHttpRequest" || !verifyCsrfToken(headerToken)) {
      res.status(403).json({ error: "Invalid or missing security token. Please refresh and try again." });
      return;
    }

    const cookies = parseCookies(req);
    const cookieToken = cookies[CSRF_COOKIE_NAME];
    if (cookieToken) {
      const hBuf = Buffer.from(headerToken, "utf8");
      const cBuf = Buffer.from(cookieToken, "utf8");
      if (hBuf.length !== cBuf.length || !crypto.timingSafeEqual(hBuf, cBuf)) {
        res.status(403).json({ error: "Security token mismatch. Please refresh and try again." });
        return;
      }
    }
  }

  next();
}

export function securityHeadersMiddleware(
  supabaseOrigin: string,
  turnstileEnabled: boolean
) {
  const isProd = process.env.NODE_ENV === "production";
  const strictFrameDenied = process.env.STANDALONE_STRICT_HEADERS === "true";

  return (req: Request, res: Response, next: NextFunction): void => {
    const https = isHttpsRequest(req);
    const host = (req.get("x-forwarded-host") || req.get("host") || "").split(",")[0].trim();
    const isLocalhost =
      host.startsWith("localhost") ||
      host.startsWith("127.0.0.1") ||
      host.startsWith("[::1]");

    // Redirect plain HTTP to HTTPS in deployed environments (308 preserves POST method & body)
    if (isProd && !https && !isLocalhost && host) {
      const status = req.method === "GET" || req.method === "HEAD" ? 301 : 308;
      res.redirect(status, `https://${host}${req.originalUrl}`);
      return;
    }

    if (https) {
      res.setHeader(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains; preload"
      );
    }

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
    );
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");

    if (strictFrameDenied) {
      res.setHeader("X-Frame-Options", "DENY");
    }

    const scriptSources = ["'self'"];
    if (!isProd) {
      scriptSources.push("'unsafe-inline'");
    }
    if (turnstileEnabled) {
      scriptSources.push("https://challenges.cloudflare.com");
    }

    const connectSources = ["'self'"];
    if (supabaseOrigin) {
      connectSources.push(supabaseOrigin);
      connectSources.push(supabaseOrigin.replace(/^https?:/, "wss:"));
    }
    if (turnstileEnabled) {
      connectSources.push("https://challenges.cloudflare.com");
    }
    if (!isProd) {
      connectSources.push("ws:", "wss:");
    }

    const frameAncestors = strictFrameDenied
      ? "'none'"
      : "'self' https://aistudio.google.com https://*.aistudio.google.com https://makersuite.google.com";

    const cspDirectives = [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "form-action 'self'",
      `frame-ancestors ${frameAncestors}`,
      `script-src ${scriptSources.join(" ")}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob:",
      `connect-src ${connectSources.join(" ")}`,
      turnstileEnabled
        ? "frame-src 'self' https://challenges.cloudflare.com"
        : "frame-src 'self'",
      ...(https ? ["upgrade-insecure-requests"] : []),
    ];

    res.setHeader("Content-Security-Policy", cspDirectives.join("; "));
    next();
  };
}

// Sliding-window rate limiters + progressive account lockout
const rateLimitBuckets = new Map<string, number[]>();
const failedLoginBuckets = new Map<string, { count: number; lockedUntil: number; lastAttempt: number }>();

const LOCKOUT_THRESHOLD = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

export function getClientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || "unknown";
}

export function checkSlidingRateLimit(
  req: Request,
  res: Response,
  scope: string,
  maxRequests: number,
  windowMs: number,
  customMessage?: string,
  identitySuffix?: string
): boolean {
  const now = Date.now();
  const key = `${scope}:${identitySuffix || getClientIp(req)}`;
  const recent = (rateLimitBuckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxRequests) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    res.setHeader("Retry-After", String(retryAfterSec));
    res.status(429).json({
      error: customMessage || "Too many requests. Please wait a few minutes and try again.",
    });
    return false;
  }
  recent.push(now);
  rateLimitBuckets.set(key, recent);
  if (rateLimitBuckets.size > 10_000) {
    const oldestKey = rateLimitBuckets.keys().next().value;
    if (oldestKey) rateLimitBuckets.delete(oldestKey);
  }
  return true;
}

export function isAccountLocked(email: string): { locked: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = failedLoginBuckets.get(email.toLowerCase());
  if (!entry) return { locked: false, retryAfterSec: 0 };
  if (entry.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
    };
  }
  if (now - entry.lastAttempt > LOCKOUT_WINDOW_MS) {
    failedLoginBuckets.delete(email.toLowerCase());
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordFailedLoginAttempt(email: string): { lockedNow: boolean; retryAfterSec: number } {
  const now = Date.now();
  const key = email.toLowerCase();
  const existing = failedLoginBuckets.get(key);
  const withinWindow = existing && now - existing.lastAttempt <= LOCKOUT_WINDOW_MS;
  const nextCount = withinWindow ? existing.count + 1 : 1;
  const lockedUntil = nextCount >= LOCKOUT_THRESHOLD ? now + LOCKOUT_DURATION_MS : 0;

  failedLoginBuckets.set(key, {
    count: nextCount,
    lockedUntil,
    lastAttempt: now,
  });

  if (failedLoginBuckets.size > 10_000) {
    const oldestKey = failedLoginBuckets.keys().next().value;
    if (oldestKey) failedLoginBuckets.delete(oldestKey);
  }

  return {
    lockedNow: lockedUntil > now,
    retryAfterSec: lockedUntil > now ? Math.ceil(LOCKOUT_DURATION_MS / 1000) : 0,
  };
}

export function clearFailedLoginAttempts(email: string): void {
  failedLoginBuckets.delete(email.toLowerCase());
}

// Bot protection: Cloudflare Turnstile (when configured) or signed single-use human challenge
export function isTurnstileConfigured(): boolean {
  return Boolean(
    process.env.TURNSTILE_SECRET_KEY?.trim() &&
      process.env.VITE_TURNSTILE_SITE_KEY?.trim()
  );
}

export function createHumanChallenge(): { token: string; prompt: string } {
  const a = crypto.randomInt(2, 10);
  const b = crypto.randomInt(2, 10);
  const nonce = crypto.randomBytes(12).toString("hex");
  const answerHash = crypto
    .createHmac("sha256", SIGNING_SECRET)
    .update(`${nonce}:${a + b}`)
    .digest("hex");

  const payload = {
    nonce,
    answerHash,
    exp: Date.now() + CHALLENGE_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return {
    token: `${payloadB64}.${signPayload(payloadB64)}`,
    prompt: `Security check: What is ${a} + ${b}?`,
  };
}

export async function verifyBotProtection(
  req: Request,
  body: Record<string, unknown>
): Promise<{ ok: boolean; error?: string }> {
  // Honeypot field must always remain empty
  if (typeof body.website === "string" && body.website.trim().length > 0) {
    return { ok: false, error: "Automated submission rejected." };
  }

  const secretKey = process.env.TURNSTILE_SECRET_KEY?.trim();
  const turnstileToken =
    typeof body.turnstileToken === "string" ? body.turnstileToken.trim() : "";
  const hasFallbackChallenge =
    typeof body.challengeToken === "string" &&
    body.challengeToken.trim().length > 0 &&
    typeof body.challengeAnswer === "string" &&
    body.challengeAnswer.trim().length > 0;

  if (isTurnstileConfigured() && secretKey && (turnstileToken || !hasFallbackChallenge)) {
    if (!turnstileToken || turnstileToken.length > 4096) {
      return { ok: false, error: "Please complete the security verification check." };
    }
    try {
      const form = new URLSearchParams({
        secret: secretKey,
        response: turnstileToken,
        remoteip: getClientIp(req),
      });
      const verifyRes = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: form.toString(),
        }
      );
      const data = (await verifyRes.json().catch(() => ({}))) as { success?: boolean };
      if (!data.success) {
        return { ok: false, error: "Security verification failed. Please try again." };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: "Unable to verify security check right now." };
    }
  }

  // Fallback: verify signed single-use challenge
  const challengeToken =
    typeof body.challengeToken === "string" ? body.challengeToken.trim() : "";
  const challengeAnswer =
    typeof body.challengeAnswer === "string" ? body.challengeAnswer.trim() : "";

  if (!challengeToken || !challengeAnswer || !/^\d{1,3}$/.test(challengeAnswer)) {
    return { ok: false, error: "Please complete the security check answer." };
  }

  const dot = challengeToken.indexOf(".");
  if (dot <= 0) {
    return { ok: false, error: "Invalid security check. Please refresh and try again." };
  }
  const payloadB64 = challengeToken.slice(0, dot);
  const sig = challengeToken.slice(dot + 1);
  const expectedSig = signPayload(payloadB64);
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { ok: false, error: "Invalid security check. Please refresh and try again." };
  }

  let parsed: { nonce?: string; answerHash?: string; exp?: number };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return { ok: false, error: "Invalid security check. Please refresh and try again." };
  }

  const now = Date.now();
  if (
    !parsed.nonce ||
    !parsed.answerHash ||
    typeof parsed.exp !== "number" ||
    parsed.exp <= now
  ) {
    return { ok: false, error: "Security check expired. Please try again." };
  }

  if (usedChallengeNonces.has(parsed.nonce)) {
    return { ok: false, error: "Security check already used. Please try again." };
  }

  const candidateHash = crypto
    .createHmac("sha256", SIGNING_SECRET)
    .update(`${parsed.nonce}:${Number(challengeAnswer)}`)
    .digest("hex");

  const aBuf = Buffer.from(candidateHash, "hex");
  const bBuf = Buffer.from(parsed.answerHash, "hex");
  if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
    return { ok: false, error: "Incorrect security check answer. Please try again." };
  }

  // Prune expired nonces and mark this nonce single-use
  for (const [k, exp] of usedChallengeNonces.entries()) {
    if (exp <= now) usedChallengeNonces.delete(k);
  }
  usedChallengeNonces.set(parsed.nonce, parsed.exp);
  if (usedChallengeNonces.size > 10_000) {
    const oldest = usedChallengeNonces.keys().next().value;
    if (oldest) usedChallengeNonces.delete(oldest);
  }

  return { ok: true };
}
