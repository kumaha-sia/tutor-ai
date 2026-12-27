import { recoveryCodesFileText } from "../../../domain/mfa";
import { useToast } from "../../../shared/components/toast";

/* Daftar kode pemulihan sekali tampil: salin/unduh + centang wajib
   "sudah disimpan" yang menggerbangi tombol selesai di modal induk
   (preventClose selama belum dicentang). Kode tidak pernah
   disimpan di state global/storage — hanya prop sesaat ini. */
export function RecoveryCodesView({
  codes, saved, onSavedChange,
}: {
  codes: string[];
  saved: boolean;
  onSavedChange: (saved: boolean) => void;
}) {
  const toast = useToast();

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      toast("Semua kode pemulihan disalin.", "ok");
    } catch {
      toast("Gagal menyalin otomatis. Salin kode di atas secara manual.", "err");
    }
  };

  const download = () => {
    const blob = new Blob([recoveryCodesFileText(codes, new Date())], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "lerivo-kode-pemulihan-mfa.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast("File kode pemulihan diunduh.", "ok");
  };

  return (
    <div className="recovery-box">
      <div className="alert info" role="note">
        Kode ini hanya ditampilkan <b>sekali</b>. Simpan di tempat aman
        (password manager / cetak) — tanpa kode ini dan tanpa aplikasi
        autentikator, akun admin tidak bisa dibuka lagi.
      </div>
      <ol className="recovery-grid" aria-label="Kode pemulihan MFA">
        {codes.map((code) => (
          <li key={code} className="mono">{code}</li>
        ))}
      </ol>
      <div className="row-actions recovery-actions">
        <button type="button" className="btn btn-sm" onClick={() => void copyAll()}>
          Salin semua kode
        </button>
        <button type="button" className="btn btn-sm" onClick={download}>
          Unduh file (.txt)
        </button>
      </div>
      <label className="checkbox-row">
        <input
          type="checkbox" checked={saved} autoFocus
          onChange={(e) => onSavedChange(e.target.checked)}
        />
        <span>Saya sudah menyimpan kode pemulihan ini di tempat aman.</span>
      </label>
    </div>
  );
}
