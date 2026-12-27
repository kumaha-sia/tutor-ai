import { Field } from "../../../shared/components/ui";

/* Input kode MFA bersama (layar verifikasi + modal Keamanan):
   mode "totp" 6 digit dari aplikasi autentikator, mode "recovery"
   kode pemulihan sekali pakai. Keduanya one-time-code agar
   autofill OS/password manager bekerja. */
export function MfaCodeField({
  mode, value, onChange, autoFocus, disabled,
}: {
  mode: "totp" | "recovery";
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  if (mode === "recovery") {
    return (
      <Field
        label="Kode pemulihan"
        hint="Format XXXX-XXXX-XXXX-XXXX. Setiap kode hanya bisa dipakai sekali."
      >
        {(id) => (
          <input
            id={id} className="input mfa-code-input" type="text"
            autoComplete="one-time-code" autoCapitalize="characters"
            autoCorrect="off" spellCheck={false}
            placeholder="XXXX-XXXX-XXXX-XXXX" required
            autoFocus={autoFocus} disabled={disabled}
            value={value}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
          />
        )}
      </Field>
    );
  }
  return (
    <Field label="Kode MFA" hint="6 digit dari aplikasi autentikator.">
      {(id) => (
        <input
          id={id} className="input mfa-code-input" type="text"
          autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]*"
          placeholder="123456" required maxLength={6}
          autoFocus={autoFocus} disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
        />
      )}
    </Field>
  );
}
