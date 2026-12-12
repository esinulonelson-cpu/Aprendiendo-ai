export interface PasswordCheckResult {
  valid: boolean;
  error: string | null;
  checks: {
    minLength: boolean;
    hasUppercase: boolean;
    hasLowercase: boolean;
    hasNumber: boolean;
    noOuterSpaces: boolean;
    notCommon: boolean;
  };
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

export function validatePasswordStrength(
  password: string,
  context?: { email?: string; fullName?: string }
): PasswordCheckResult {
  const minLength = password.length >= 8 && password.length <= 128;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const noOuterSpaces = password.length > 0 && password === password.trim();

  const normalized = password.toLowerCase().trim();
  const notCommon =
    normalized.length > 0 &&
    !COMMON_WEAK_PASSWORDS.has(normalized) &&
    !/^(.)\1{5,}$/.test(normalized);

  const checks = {
    minLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    noOuterSpaces,
    notCommon,
  };

  if (password.length < 8) {
    return {
      valid: false,
      error: "Password must be at least 8 characters long.",
      checks,
    };
  }
  if (password.length > 128) {
    return {
      valid: false,
      error: "Password must be 128 characters or fewer.",
      checks,
    };
  }
  if (!noOuterSpaces) {
    return {
      valid: false,
      error: "Password cannot start or end with spaces.",
      checks,
    };
  }
  if (!hasUppercase || !hasLowercase || !hasNumber) {
    return {
      valid: false,
      error:
        "Password must include at least one uppercase letter, one lowercase letter, and one number.",
      checks,
    };
  }
  if (!notCommon) {
    return {
      valid: false,
      error: "Please choose a less common, harder-to-guess password.",
      checks,
    };
  }

  if (context?.email) {
    const localPart = context.email.split("@")[0]?.trim().toLowerCase() ?? "";
    if (localPart.length >= 3 && normalized.includes(localPart)) {
      return {
        valid: false,
        error: "Password cannot contain your email address.",
        checks,
      };
    }
  }

  if (context?.fullName) {
    const parts = context.fullName
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((part) => part.length >= 3);
    if (parts.some((part) => normalized.includes(part))) {
      return {
        valid: false,
        error: "Password cannot contain your name.",
        checks,
      };
    }
  }

  return { valid: true, error: null, checks };
}
