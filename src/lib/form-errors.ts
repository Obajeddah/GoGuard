/**
 * One place that turns whatever went wrong into a sentence a school can act on.
 *
 * The rule: only a known, fixable problem is described in its own words. Server,
 * database and auth internals never reach the screen — those become a calm
 * "please try again" so nobody is left reading "duplicate key value violates…".
 */

const GENERIC = "Something went wrong on our side. Please try again.";
const RETRY_CONNECTION = "No connection. Check your internet and try again.";

/** The handful of passwords that are guessed first; worth naming, not enforcing. */
const COMMON_PASSWORDS = new Set([
  "password",
  "password1",
  "password12",
  "password123",
  "passw0rd",
  "12345678",
  "123456789",
  "1234567890",
  "qwertyui",
  "qwerty123",
  "iloveyou",
  "abc12345",
  "admin123",
  "letmein1",
  "welcome1",
  "welcome123",
  "1q2w3e4r",
  "school123",
  "goguard1",
  "goguard123",
]);

/** A password problem said in words, or null when it looks fine. */
export function passwordProblem(password: string): string | null {
  if (!password) return "Enter a password.";
  if (password.length < 8) return "Use at least 8 characters.";
  if (/^(.)\1+$/.test(password)) return "That is one character repeated. Mix in a few different ones.";
  if (COMMON_PASSWORDS.has(password.trim().toLowerCase()))
    return "That password is one of the first anyone tries. Add a number or a capital letter.";
  return null;
}

function rawMessage(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  if (typeof error === "object") {
    const e = error as { message?: unknown; error_description?: unknown; error?: unknown };
    if (typeof e.message === "string" && e.message.trim()) return e.message;
    if (typeof e.error_description === "string") return e.error_description;
    if (typeof e.error === "string") return e.error;
  }
  return "";
}

/** Server-fn validation errors arrive as JSON text; pull the first real sentence out. */
function firstFieldMessage(raw: string): string | null {
  const text = raw.trim();
  if (!text.startsWith("[") && !text.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        const message = (item as { message?: unknown })?.message;
        if (typeof message === "string" && message.trim()) return message;
      }
    }
  } catch {
    // Not JSON after all; fall through to the plain text.
  }
  return null;
}

/** Wording that only makes sense to whoever wrote the database or the server. */
function isInternal(text: string): boolean {
  return /duplicate key|violates|constraint|relation "|column "|syntax error|permission denied|row-level security|jwt|pgrst|schema cache|invalid input syntax|undefined is not|null value in column|unexpected token|econnrefused|stack|at \w+ \(/i.test(
    text,
  );
}

function tidy(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.endsWith(".") || clean.endsWith("!") || clean.endsWith("?") ? clean : `${clean}.`;
}

/**
 * The sentence to show a person. Pass anything: an Error, a Supabase error, a
 * server-fn failure, a string.
 */
export function friendlyError(error: unknown): string {
  const raw = rawMessage(error);
  if (!raw) return GENERIC;
  const message = firstFieldMessage(raw) ?? raw;
  const text = message.toLowerCase();

  if (/weak|easy to guess|known to be|compromised|pwned|too common/.test(text))
    return "That password is too easy to guess. Use a mix of letters, numbers and a symbol.";
  const minLength = text.match(/at least (\d+) character/);
  if (minLength) return `Use at least ${minLength[1]} characters.`;
  if (/already (registered|exists|been registered)|user already|email exists/.test(text))
    return "An account with this email already exists. Try signing in instead.";
  if (/invalid login credentials|invalid email or password|invalid credentials/.test(text))
    return "That email and password don't match. Please try again.";
  if (/email not confirmed|confirm your email|not verified/.test(text))
    return "Please confirm your email first. Check your inbox for the link.";
  if (/rate limit|too many|security purposes|only request this/.test(text))
    return "Too many attempts. Wait a minute, then try again.";
  if (/school domain|official school domain/.test(text))
    return "Please use your school's official email address.";
  if (/unable to validate email|invalid.*email|email.*invalid/.test(text))
    return "That email address doesn't look right. Check it and try again.";
  if (/expired|invalid.*token|token.*invalid|one-time|otp/.test(text))
    return "That link has expired or was already used. Ask for a new one.";
  if (/fetch failed|failed to fetch|network|offline|load failed|timed out|timeout/.test(text))
    return RETRY_CONNECTION;
  if (/database error saving new user/.test(text))
    return "We couldn't finish creating that account. Refresh the page and try again.";

  // Anything left that reads like plumbing is replaced, never shown.
  if (isInternal(text) || text.length > 240) return GENERIC;
  return tidy(message);
}
