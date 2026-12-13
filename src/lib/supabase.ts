import { createClient, type SupabaseClient } from "@supabase/supabase-js";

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

const supabaseUrl = normalizeSupabaseUrl(
  import.meta.env.VITE_SUPABASE_URL ?? ""
);
const supabasePublishableKey = stripSurroundingQuotes(
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ""
);

export const isSupabaseConfigured = Boolean(
  supabaseUrl && supabasePublishableKey
);

// Keep access tokens strictly in JS memory (never localStorage or sessionStorage).
let inMemoryAccessToken: string | null = null;
let sessionRefreshHandler: (() => Promise<boolean>) | null = null;
let inflightRefreshPromise: Promise<boolean> | null = null;
const memoryAuthStorageMap = new Map<string, string>();

const memoryStorageAdapter = {
  getItem: (key: string): string | null => memoryAuthStorageMap.get(key) ?? null,
  setItem: (key: string, value: string): void => {
    memoryAuthStorageMap.set(key, value);
  },
  removeItem: (key: string): void => {
    memoryAuthStorageMap.delete(key);
  },
};

export function setInMemoryAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getInMemoryAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function registerSessionRefreshHandler(
  handler: (() => Promise<boolean>) | null
): void {
  sessionRefreshHandler = handler;
}

export async function refreshInMemoryAccessToken(): Promise<boolean> {
  if (!sessionRefreshHandler) return false;
  if (!inflightRefreshPromise) {
    inflightRefreshPromise = sessionRefreshHandler()
      .catch(() => false)
      .finally(() => {
        inflightRefreshPromise = null;
      });
  }
  return inflightRefreshPromise;
}

// Used exclusively for OAuth redirect/URL hash parsing and initiating Google OAuth URLs.
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        storage: memoryStorageAdapter,
        autoRefreshToken: false,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null;

// Used for Postgres queries with RLS, authenticated strictly via in-memory Bearer token.
export const supabaseDb: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      accessToken: async () => inMemoryAccessToken ?? "",
    })
  : null;

export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      "Authentication service is not configured."
    );
  }
  return supabase;
}
