# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 5

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Image URL Scheme Validation | `src/components/ResilientImage.tsx`, `src/utils/visualCache.ts` | 11, 29 | Image sources from cached course data and IndexedDB were passed to `<img>` without validating URL schemes, which could allow unsafe `data:image/svg+xml` or non-local URLs. | Medium | Fixed | Added `sanitizeSafeImageSrc` and `SAFE_RASTER_DATA_URL_RE` so only base64 raster images (`png`/`jpeg`/`webp`/`gif`), same-origin root paths, or same-origin `blob:` URLs are cached or rendered. |
| SVG Diagram Attribute Sanitization | `src/components/CourseVisualStage.tsx` | 70 | Persisted SVG diagram elements from `localStorage` or synced JSON rendered `d`, `points`, and color strings without client-side re-validation. | Low | Fixed | Added `safeSvgColor`, `safeSvgPath`, and `safeSvgPoints` guards before rendering `<path>`, `<polygon>`, and legend color swatches. |
| Server Error Log Redaction | `server.ts` | 218 | Unexpected server errors logged raw exception messages that could theoretically include upstream API key or bearer substrings. | Medium | Fixed | Added `redactSecretStrings` to mask any `AIza...`, `sk-...`, `Bearer ...`, or `?key=...` patterns before logging. |
| Forwarded Host Header Validation | `server/security.ts` | 159 | `getAllowedOrigins` accepted `x-forwarded-host` / `host` headers without strict hostname character validation. | Medium | Fixed | Added hostname/IPv6 + port format validation before adding request hosts to the allowed-origin set. |
| OAuth Expiry Timestamp Bounds & Session Schema | `server/supabaseAuth.ts`, `src/components/AuthView.tsx` | 654, 68 | `/api/auth/oauth-session` echoed client-supplied `expiresAt` without bounds checking, and popup `postMessage` validation did not verify user `id`/`email` types or token length. | Low | Fixed | Clamped `expiresAt` server-side to finite valid bounds and tightened `isValidAuthSessionPayload` checks. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Gemini & OpenAI API Keys | `server.ts`, `server/visuals.ts`, `vite.config.ts` | `GEMINI_API_KEY` and `OPENAI_API_KEY` are read exclusively from `process.env` inside server handlers. `vite.config.ts` never injects them via `define`, `@google/genai` is never imported in `src/`, and compiled `dist/assets/` bundles contain zero secret keys or env variable references. |
| Refresh Tokens & Sessions | `server/supabaseAuth.ts`, `src/lib/supabase.ts` | Refresh tokens live strictly in `HttpOnly`, `Secure`, `SameSite=None`, `Partitioned` cookies (`aprendiendo_rt`). Access tokens stay in JS memory only (`memoryStorageAdapter`), never `localStorage` or `sessionStorage`. |
| CSRF & Origin Protection | `server/security.ts`, `src/utils/api.ts` | All `/api/*` mutations enforce exact Origin/Referer allowlists (never `*`), `application/json` content-type (rejecting `multipart/form-data` with `415`), `X-Requested-With: XMLHttpRequest`, and HMAC-signed `X-CSRF-Token` validation. |
| Brute-Force & Bot Defense | `server/security.ts`, `server/supabaseAuth.ts` | Auth routes enforce sliding-window rate limits, 5-attempt / 15-minute account lockouts, hidden honeypot checks, and Cloudflare Turnstile or signed single-use challenges. |
| Security Headers & Body Limits | `server/security.ts`, `server.ts` | Express disables `X-Powered-By`, sets HSTS, strict CSP (`object-src 'none'`, `base-uri 'self'`, `img-src 'self' data: blob:`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and a `256kb` JSON size limit. |
| Database Access Control | `supabase/schema.sql`, `src/utils/supabaseCourses.ts` | Row-Level Security (`FORCE ROW LEVEL SECURITY`) restricts `profiles`, `courses`, and `quiz_scores` to `authenticated` rows owned by `auth.uid()`, with payload-size and value `CHECK` constraints. |
| Dependencies | `package.json`, `bun.lock` | `bun audit` scanned all 269 packages and reported 0 known vulnerabilities. |

---

## PoC Verification

### 1. Gemini API Key Isolation Boundary
#### Summary
| Field | Value |
|---|---|
| Issue Type | Client-Side Secret Exposure Check |
| Impact | High |
| Affected Files | `server.ts`, `vite.config.ts`, `src/**`, `dist/**` |
| Test Scenario | Search client source (`src/`), build config (`vite.config.ts`), HTML entry (`index.html`), and production assets (`dist/`) for `GEMINI_API_KEY`, `@google/genai`, or Google AI key prefixes (`AIzaSy`). |

#### How It Was Verified
All AI calls go through authenticated/CSRF-protected backend `/api/*` routes on the Express server, which instantiates `GoogleGenAI` solely from `process.env.GEMINI_API_KEY`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Browser invokes helper in `src/utils/api.ts` (e.g., `generateCourseSyllabus`) | Sends `POST /api/courses/generate` with CSRF + Origin headers |
| 2 | Express server handles request at `server.ts:38` (`getGeminiClient()`) | Reads `process.env.GEMINI_API_KEY` server-side |
| 3 | Vite bundles `src/` via `vite.config.ts` (no `define` or `VITE_GEMINI_*` vars) | **Verified Clean** — Zero matches in browser JS/HTML |

---

### 2. Unsafe Image / SVG Data URL Rendering
#### Summary
| Field | Value |
|---|---|
| Issue Type | Untrusted Image Scheme / SVG Attribute Rendering |
| Impact | Medium |
| Affected File | `src/components/ResilientImage.tsx:11-31`, `src/utils/visualCache.ts:26-57` |
| Test Scenario | A tampered cached course entry sets `imageDataUrl` to `data:image/svg+xml;base64,...` or `javascript:alert(1)`. |

#### How It Was Fixed
`ResilientImage` and `visualCache.ts` validate image URLs with strict allowlist patterns matching only raster base64 data URLs (`png`, `jpeg`, `jpg`, `webp`, `gif`), root-relative paths, or same-origin `blob:` URLs.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unsafe `imageDataUrl` (`data:image/svg+xml;...`) arrives at `ResilientImage` | Passed to `sanitizeSafeImageSrc` |
| 2 | Regex `/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,.../` at `src/components/ResilientImage.tsx:14` fails | Returns `null` |
| 3 | Component guard at `src/components/ResilientImage.tsx:41` renders safe `<BookOpen />` placeholder instead of `<img>` | **Handled Safely** |

---

### 3. Untrusted Forwarded Host Header Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Host Header Validation Bypass |
| Impact | Medium |
| Affected File | `server/security.ts:159-175` |
| Test Scenario | Incoming API request supplies forged header `X-Forwarded-Host: attacker.com/@trusted.example`. |

#### How It Was Fixed
`getAllowedOrigins` validates extracted host headers against a strict hostname/IPv6 + port pattern before constructing origin entries.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `getAllowedOrigins(req)` reads `x-forwarded-host` at `server/security.ts:157` | Extracts `cleanHost` |
| 2 | `isValidHostHeader` regex check at `server/security.ts:161-163` fails on `/` and `@` | Host header ignored; never added to `allowed` Set |
| 3 | Request `Origin` is rejected by `csrfAndCorsMiddleware` at `server/security.ts:306` | **Handled Safely (`403`)** |

---

### 4. Unexpected Error Log Secret Leakage
#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive Credential Logging |
| Impact | Medium |
| Affected File | `server.ts:218-265` |
| Test Scenario | Upstream HTTP error message contains `?key=AIzaSyExampleKeyValue1234567890` or `Authorization: Bearer eyJ...`. |

#### How It Was Fixed
`redactSecretStrings` scrubs Google/OpenAI key prefixes, bearer tokens, and `key=` query strings before logging.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Upstream exception enters `formatApiError(err)` at `server.ts:226` | Falls through to unexpected error branch |
| 2 | `redactSecretStrings` runs at `server.ts:263` | Replaces key/token substrings with `[REDACTED_API_KEY]` / `[REDACTED]` |
| 3 | Server writes clean log and returns generic `500` JSON message to client | **Handled Safely** |
