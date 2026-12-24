// Honest user copy for server error codes (docs/bmad/21 §5).
// Kept dependency-light so it is unit-testable under plain node.
import { RepositoryError } from './repository';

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
      case 'SERVICE_UNAVAILABLE':
        return e.status === 503
          ? 'The AI tutor is not available right now — the provider is not configured yet. '
            + 'Lessons and reviews stay available.'
          : e.message;
      case 'RETAKE_NOT_ALLOWED': {
        const availableAt = e.details?.availableAt;
        return typeof availableAt === 'string'
          ? `You can retake this assessment from ${new Date(availableAt).toLocaleString()}.`
          : e.message;
      }
      case 'VALIDATION_ERROR': {
        const fields = fieldErrors(e);
        const first = Object.values(fields)[0];
        return first ?? e.message;
      }
      default:
        return e.message;
    }
  }
  return e instanceof Error ? e.message : fallback;
}

/** Per-field validation messages from a VALIDATION_ERROR, if present. */
export function fieldErrors(e: unknown): Record<string, string> {
  if (e instanceof RepositoryError && e.details && typeof e.details.fields === 'object' && e.details.fields) {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(e.details.fields as Record<string, unknown>)) {
      if (typeof value === 'string') out[key] = value;
    }
    return out;
  }
  return {};
}

/** True when the error is the AI-processing consent gate (403). */
export function isConsentRequired(e: unknown): e is RepositoryError {
  return e instanceof RepositoryError && e.code === 'CONSENT_REQUIRED';
}
