// Honest user copy for server error codes (docs/bmad/21 §5).
// Kept dependency-light so it is unit-testable under plain node.
import { RepositoryError } from './repository';
import { formatDateTime } from '../domain/format';

/**
 * Honest learner copy for the server's error codes. In particular the
 * three "not configured yet" states must never read as a missing
 * endpoint or a fake success (doc 21 §4–5).
 */
export function errorMessage(e: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (e instanceof RepositoryError) {
    switch (e.code) {
      case 'EMAIL_NOT_CONFIGURED':
        return 'Email delivery is not set up yet, so no code was sent. '
          + 'Ask the LERIVO operator for a manual recovery code, then enter it here.';
      case 'CONSENT_REQUIRED':
        return 'AI processing consent is needed first: your text is sent to the AI provider to generate tutor replies.';
      case 'PRO_REQUIRED':
        return 'This is a Pro feature. Your current plan does not include it.';
      case 'PROVIDER_BUDGET_EXHAUSTED':
        return 'The AI tutor is paused for today (daily provider budget reached). Lessons stay available.';
      case 'NETWORK_TIMEOUT':
        // Our abort fired: server slow/waking, not proof the user is offline.
        return 'The LERIVO server took too long to respond. It may still be waking up — '
          + 'wait a moment and try again.';
      case 'SERVER_WAKING':
        return 'The LERIVO server is waking up and is not ready yet. '
          + 'Wait a few seconds and try again.';
      case 'NETWORK_OFFLINE':
        return 'Cannot reach the LERIVO server. Check your connection and try again.';
      case 'SERVICE_UNAVAILABLE':
      case 'PROVIDER_UNAVAILABLE':
        return 'That service is not available right now — it is not configured yet. '
          + 'Lessons and reviews stay available.';
      case 'INVALID_CREDENTIALS':
        return 'Email or password is incorrect. Check both and try again.';
      case 'INVALID_CODE':
        return 'That code is invalid or has expired. Request a new one and try again.';
      case 'CONFLICT':
        return 'An account with this email already exists. Sign in instead.';
      case 'RATE_LIMITED':
        // Export-specific 429 must say so (audit S2), not a generic lockout.
        return /ekspor|export/i.test(e.message)
          ? 'You already requested a data export today. One export per day — try again tomorrow. An unused download link stays valid until it expires.'
          : 'Too many attempts. Wait a moment and try again.';
      case 'NOT_FOUND':
        return 'That could not be found. It may have been removed.';
      case 'UNAUTHENTICATED':
      case 'SESSION_EXPIRED':
      case 'TOKEN_REUSE_DETECTED':
        return 'Your session has ended. Please sign in again.';
      case 'QUOTA_EXHAUSTED':
        return 'You have reached today’s limit for this feature. Lessons stay available.';
      case 'PROVIDER_ERROR':
        return 'The AI provider hit a problem. Please try again in a moment.';
      case 'SESSION_ALREADY_ACTIVE':
        return 'That session was already started. Start a new one.';
      case 'FORBIDDEN':
        return 'You do not have access to that.';
      case 'UNPROCESSABLE':
        return 'That request could not be processed. Check your entries and try again.';
      case 'INTERNAL':
        return 'Something went wrong on our side. Please try again.';
      case 'GONE':
        return 'That is no longer available.';
      case 'RETAKE_NOT_ALLOWED': {
        const availableAt = e.details?.availableAt;
        return typeof availableAt === 'string'
          ? `You can retake this assessment from ${formatDateTime(availableAt)}.`
          : e.message;
      }
      case 'VALIDATION_ERROR': {
        const fields = fieldErrors(e);
        const first = Object.values(fields)[0];
        return first ?? 'Check your entries and try again.';
      }
      default:
        // Never surface a raw server message in another language.
        return looksIndonesian(e.message) ? fallback : e.message;
    }
  }
  return e instanceof Error ? e.message : fallback;
}

const ID_WORDS = /\b(tidak|belum|sudah|wajib|harus|gagal|kata sandi|kedaluwarsa|terdaftar|percobaan|permintaan|kuota|layanan|sesi|akun|kode|silakan|coba lagi|terlalu|batas|dikenal|valid atau)\b/i;
export function looksIndonesian(text: string): boolean { return ID_WORDS.test(text); }

const FIELD_COPY: Record<string, string> = {
  'email harus valid': 'Enter a valid email address.',
  'kata sandi minimal 10 karakter': 'Password must be at least 10 characters.',
  'email wajib': 'Enter your email address.',
  'kode wajib': 'Enter the code.',
  'nama tidak boleh kosong': 'Enter your name.',
  'tidak valid': 'That value is not valid.',
  'terlalu panjang': 'That is too long.',
  'harus level CEFR': 'Choose a CEFR level.',
  'harus 1..600': 'Enter a value between 1 and 600.',
};

/** Per-field validation messages from a VALIDATION_ERROR, if present. */
export function fieldErrors(e: unknown): Record<string, string> {
  if (e instanceof RepositoryError && e.details && typeof e.details.fields === 'object' && e.details.fields) {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(e.details.fields as Record<string, unknown>)) {
      if (typeof value === 'string') {
        out[key] = FIELD_COPY[value] ?? (looksIndonesian(value) ? 'Check this field and try again.' : value);
      }
    }
    return out;
  }
  return {};
}

/** True when the error is the AI-processing consent gate (403). */
export function isConsentRequired(e: unknown): e is RepositoryError {
  return e instanceof RepositoryError && e.code === 'CONSENT_REQUIRED';
}
