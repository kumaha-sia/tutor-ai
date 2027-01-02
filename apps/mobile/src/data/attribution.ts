/**
 * Pembungkus web untuk atribusi UTM first-touch (doc 84): baca yang
 * disimpan landing /landing/ di localStorage origin yang sama, atau
 * tangkap dari URL learner sendiri (link kampanye langsung ke /).
 * Native tidak punya localStorage/URL kampanye: mengembalikan
 * undefined — atribusi native (deep link) belum dibangun, jujur
 * kosong, bukan dikarang.
 */
import { Platform } from 'react-native';
import {
  ATTRIBUTION_STORAGE_KEY,
  attributionFromRecord,
  attributionFromSearch,
  resolveFirstTouch,
  type Attribution,
} from './attributionCore';

const isWeb = () => Platform.OS === 'web' && typeof localStorage !== 'undefined';

/**
 * Atribusi untuk payload register, atau undefined bila tidak ada.
 * Efek samping: UTM dari URL disimpan sebagai first-touch bila belum
 * ada yang tersimpan.
 */
export function registrationAttribution(): Attribution | undefined {
  if (!isWeb()) return undefined;
  let stored: Attribution | null = null;
  try {
    const raw = localStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    stored = raw ? attributionFromRecord(JSON.parse(raw)) : null;
  } catch {
    stored = null;
  }
  const fromUrl =
    typeof location !== 'undefined' ? attributionFromSearch(location.search) : null;
  const { attribution, shouldStore } = resolveFirstTouch(stored, fromUrl);
  if (attribution && shouldStore) {
    try {
      localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(attribution));
    } catch {
      // localStorage penuh/diblokir: atribusi tetap dikirim sekali ini.
    }
  }
  return attribution ?? undefined;
}
