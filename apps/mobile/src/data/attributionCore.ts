/**
 * Atribusi UTM first-touch (brief top-of-funnel 1 Jan 2027, doc 84).
 * Landing di /landing/ menyimpan utm_source/medium/campaign pertama
 * ke localStorage origin yang sama; learner web membacanya saat
 * register dan mengirimnya ke API. Modul ini murni (tanpa DOM) agar
 * bisa diuji node; pembungkus localStorage ada di attribution.ts.
 * Nilai dibatasi pola token pendek yang sama dengan validasi server
 * (auth.go cleanAttribution): nilai kotor dibuang, tidak disimpan.
 */

export interface Attribution {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
}

export const ATTRIBUTION_STORAGE_KEY = 'lerivo.utm.firstTouch';

const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export function cleanAttributionValue(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const v = raw.trim();
  return TOKEN_RE.test(v) ? v : '';
}

/** Ambil UTM dari query string (tanpa '?' pun boleh). */
export function attributionFromSearch(search: string): Attribution | null {
  const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return attributionFromRecord({
    utmSource: q.get('utm_source'),
    utmMedium: q.get('utm_medium'),
    utmCampaign: q.get('utm_campaign'),
  });
}

/** Normalisasi objek tersimpan/mentah; null bila tidak ada nilai valid. */
export function attributionFromRecord(raw: unknown): Attribution | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const out: Attribution = {};
  const source = cleanAttributionValue(rec.utmSource);
  const medium = cleanAttributionValue(rec.utmMedium);
  const campaign = cleanAttributionValue(rec.utmCampaign);
  if (source) out.utmSource = source;
  if (medium) out.utmMedium = medium;
  if (campaign) out.utmCampaign = campaign;
  return Object.keys(out).length ? out : null;
}

/**
 * First-touch menang: yang sudah tersimpan tidak pernah ditimpa UTM
 * kunjungan berikutnya. Mengembalikan atribusi efektif + apakah
 * pemanggil perlu menyimpannya (baru pertama kali terlihat).
 */
export function resolveFirstTouch(
  stored: Attribution | null,
  fromUrl: Attribution | null,
): { attribution: Attribution | null; shouldStore: boolean } {
  if (stored) return { attribution: stored, shouldStore: false };
  if (fromUrl) return { attribution: fromUrl, shouldStore: true };
  return { attribution: null, shouldStore: false };
}
