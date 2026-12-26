// Honest user copy for server error codes (docs/bmad/21 §5), in the
// current app language (docs/bmad/53). Kept dependency-light so it is
// unit-testable under plain node; default language is English.
import { RepositoryError } from './repository';
import { formatDateTime } from '../domain/format';
import { t, tPhrase } from '../i18n/strings';

/**
 * Honest learner copy for the server's error codes. In particular the
 * three "not configured yet" states must never read as a missing
 * endpoint or a fake success (doc 21 §4–5).
 */
export function errorMessage(e: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (e instanceof RepositoryError) {
    switch (e.code) {
      case 'EMAIL_NOT_CONFIGURED':
        return t('errEmailNotConfigured');
      case 'PAYMENT_NOT_CONFIGURED':
        // Gateway not switched on by the operator yet (503): honest
        // "not configured", never a fake checkout or generic failure.
        return t('errPaymentNotConfigured');
      case 'PAYMENT_GATEWAY_ERROR':
        return t('errPaymentGateway');
      case 'CONSENT_REQUIRED':
        return t('errConsentRequired');
      case 'PRO_REQUIRED':
        return t('errProRequired');
      case 'PROVIDER_BUDGET_EXHAUSTED':
        return t('errProviderBudget');
      case 'NETWORK_TIMEOUT':
        // Our abort fired: server slow/waking, not proof the user is offline.
        return t('errNetworkTimeout');
      case 'SERVER_WAKING':
        return t('errServerWaking');
      case 'NETWORK_OFFLINE':
        return t('errNetworkOffline');
      case 'SERVICE_UNAVAILABLE':
      case 'PROVIDER_UNAVAILABLE':
        return t('errServiceUnavailable');
      case 'INVALID_CREDENTIALS':
        return t('errInvalidCredentials');
      case 'INVALID_CODE':
        return t('errInvalidCode');
      case 'CONFLICT':
        return t('errConflict');
      case 'RATE_LIMITED':
        // Export-specific 429 must say so (audit S2), not a generic lockout.
        return /ekspor|export/i.test(e.message)
          ? t('errExportRateLimited')
          : t('errRateLimited');
      case 'NOT_FOUND':
        return t('errNotFound');
      case 'UNAUTHENTICATED':
      case 'SESSION_EXPIRED':
      case 'TOKEN_REUSE_DETECTED':
        return t('errSessionEnded');
      case 'QUOTA_EXHAUSTED':
        return t('errQuotaExhausted');
      case 'PROVIDER_ERROR':
        return t('errProviderError');
      case 'SESSION_ALREADY_ACTIVE':
        return t('errSessionAlreadyActive');
      case 'FORBIDDEN':
        return t('errForbidden');
      case 'UNPROCESSABLE':
        return t('errUnprocessable');
      case 'INTERNAL':
        return t('errInternal');
      case 'GONE':
        return t('errGone');
      case 'RETAKE_NOT_ALLOWED': {
        const availableAt = e.details?.availableAt;
        return typeof availableAt === 'string'
          ? t('errRetakeFrom', { v0: formatDateTime(availableAt) })
          : e.message;
      }
      case 'VALIDATION_ERROR': {
        const fields = fieldErrors(e);
        const first = Object.values(fields)[0];
        return first ?? t('errValidationCheck');
      }
      default:
        // Never surface a raw server message in another language.
        return looksIndonesian(e.message) ? tPhrase(fallback) : e.message;
    }
  }
  return e instanceof Error ? e.message : tPhrase(fallback);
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
        out[key] = tPhrase(FIELD_COPY[value] ?? (looksIndonesian(value) ? 'Check this field and try again.' : value));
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
