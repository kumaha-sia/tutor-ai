/* Kartu konfigurasi satu provider. Form state lokal; simpan/key lewat
   callback props dari hook (tidak ada fetch di komponen ini).
   Kill switch (enabled -> off) wajib konfirmasi modal.
   Form sinkron ke props server sesudah reload bila tidak ada edit
   lokal; edit lokal tidak ditimpa — peringatan tampil bila server
   berubah di belakang form (audit 47 M9).
   API key write-only: field password, dikosongkan setelah kirim
   (sukses maupun gagal), yang tampil hanya masked dari API. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Provider, UpdateProviderBody } from "../../../domain/types";
import {
  providerFormEqual,
  providerFormFrom,
  providerFormSyncDecision,
  providerLabel,
  providerStatus,
  type ProviderFormState,
} from "../../../domain/providers";
import { Icon } from "../../../shared/components/Icon";
import { Field, Modal } from "../../../shared/components/ui";
import { errMessage, fmtUsdFromMicro } from "../../../shared/lib/format";

export function ProviderCard({
  capability, provider: p, onSave, onSetApiKey,
}: {
  capability: string;
  provider: Provider;
  onSave: (capability: string, providerKey: string, body: UpdateProviderBody) => Promise<void>;
  onSetApiKey: (capability: string, providerKey: string, apiKey: string) => Promise<void>;
}) {
  const st = providerStatus(capability, p);
  const isText = capability === "text_generation";
  const [baseline, setBaseline] = useState<ProviderFormState>(() => providerFormFrom(p));
  const [model, setModel] = useState(baseline.model);
  const [voice, setVoice] = useState(baseline.voice);
  const [priority, setPriority] = useState(baseline.priority);
  const [cost, setCost] = useState(baseline.cost);
  const [budget, setBudget] = useState(baseline.budget);
  const [onBudget, setOnBudget] = useState(baseline.onBudget);
  const [enabled, setEnabled] = useState(baseline.enabled);
  const [serverChanged, setServerChanged] = useState(false);
  const current: ProviderFormState = { model, voice, priority, cost, budget, onBudget, enabled };
  const currentRef = useRef(current);
  currentRef.current = current;
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;
  const dirty = !providerFormEqual(current, baseline);

  const applyServer = (server: ProviderFormState) => {
    setBaseline(server);
    setModel(server.model);
    setVoice(server.voice);
    setPriority(server.priority);
    setCost(server.cost);
    setBudget(server.budget);
    setOnBudget(server.onBudget);
    setEnabled(server.enabled);
    setServerChanged(false);
  };

  // Props berubah sesudah reload/simpan/admin lain: sinkronkan form
  // kecuali ada edit lokal yang belum disimpan (jangan ditimpa).
  const serverForm = providerFormFrom(p);
  const serverKey = JSON.stringify(serverForm);
  useEffect(() => {
    const server = JSON.parse(serverKey) as ProviderFormState;
    const decision = providerFormSyncDecision({
      baseline: baselineRef.current,
      current: currentRef.current,
      server,
    });
    if (decision === "sync") applyServer(server);
    else if (decision === "keep-dirty-server-changed") setServerChanged(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmKill, setConfirmKill] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [keyError, setKeyError] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);

  const spent = Number(p.spentTodayMicroUsd || 0);
  const reserved = Number(p.reservedTodayMicroUsd || 0);
  const budgetMicro = Number(p.dailyBudgetMicroUsd || 0);

  const buildBody = (): UpdateProviderBody => {
    const prio = Number(priority);
    const costUsd = Number(cost);
    const budgetUsd = Number(budget);
    if (!Number.isInteger(prio) || prio < 1) throw new Error("Priority harus bilangan bulat ≥ 1.");
    if (cost.trim() === "" || Number.isNaN(costUsd) || costUsd < 0)
      throw new Error("Cost harus angka USD ≥ 0.");
    if (budget.trim() === "" || Number.isNaN(budgetUsd) || budgetUsd < 0)
      throw new Error("Daily budget harus angka USD ≥ 0.");
    if (enabled && (costUsd <= 0 || budgetUsd <= 0 || !model.trim()))
      throw new Error(
        "Provider yang enabled wajib punya cost > 0, daily budget > 0, dan model. Matikan dulu (kill switch) bila mau meng-nol-kan.",
      );
    return {
      priority: prio,
      enabled,
      model: model.trim(),
      voice: voice.trim(),
      costPerMinuteMicroUsd: Math.round(costUsd * 1e6),
      dailyBudgetMicroUsd: Math.round(budgetUsd * 1e6),
      onBudgetExceeded: onBudget,
    };
  };

  const doSave = async () => {
    const body = buildBody();
    setSaving(true);
    try {
      await onSave(capability, p.providerKey, body);
    } finally {
      setSaving(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const turningOff = p.enabled !== false && !enabled;
    if (turningOff) {
      try {
        buildBody();
      } catch (err) {
        setError(errMessage(err));
        return;
      }
      setConfirmKill(true);
      return;
    }
    try {
      await doSave();
    } catch (err) {
      setError(errMessage(err));
    }
  };

  const submitKey = async (e: FormEvent) => {
    e.preventDefault();
    setKeyError("");
    const val = apiKey.trim();
    if (val.length < 8) {
      setKeyError("API key terlalu pendek (minimal 8 karakter).");
      return;
    }
    setKeyBusy(true);
    try {
      await onSetApiKey(capability, p.providerKey, val);
    } catch (err) {
      setKeyError(errMessage(err));
    } finally {
      setApiKey("");
      setKeyBusy(false);
    }
  };

  const masked = p.apiKeyMasked
    ? `Terpasang: ${p.apiKeyMasked}`
    : p.apiKeyConfigured
      ? "Terpasang dari konfigurasi server"
      : "Belum ada API key";

  return (
    <article className="card provider-card">
      <div className="head">
        <div className="health-ico">{providerLabel(p.providerKey).charAt(0)}</div>
        <div className="grow">
          <h3>{providerLabel(p.providerKey)}</h3>
          <span className="tiny mono">
            {p.providerKey} · prioritas {p.priority}
          </span>
        </div>
        <span className={"badge " + st.cls}>{st.text}</span>
      </div>
      {p.adapterRegistered === false && capability !== "text_generation" ? (
        <p className="small muted">
          Adapter provider ini belum dibangun di server, jadi belum bisa dipakai sebagai
          fallback live walaupun key diatur.
        </p>
      ) : null}
      {p.budgetWarning ? (
        <div className="warn-strip">
          <Icon name="warn" />
          <span>Pemakaian hari ini sudah ≥80% budget harian.</span>
        </div>
      ) : null}

      <div style={{ marginTop: 12 }}>
        <div className="small muted">
          Hari ini: terpakai {fmtUsdFromMicro(spent)} · ter-reserve {fmtUsdFromMicro(reserved)} ·
          budget {fmtUsdFromMicro(budgetMicro)}
        </div>
        <div className={"budget-bar" + (p.budgetWarning ? " hot" : "")}>
          <div
            style={{
              width: (budgetMicro > 0 ? Math.min(100, ((spent + reserved) / budgetMicro) * 100) : 0) + "%",
            }}
          />
        </div>
      </div>

      {serverChanged ? (
        <div className="warn-strip" role="alert">
          <Icon name="warn" />
          <span>
            Konfigurasi di server berubah sejak form ini dimuat, dan ada edit lokal belum
            disimpan. Menyimpan akan menimpa perubahan server itu.{" "}
            <button type="button" className="btn btn-sm" onClick={() => applyServer(serverForm)}>
              Buang edit, muat nilai server
            </button>
          </span>
        </div>
      ) : dirty ? (
        <p className="small muted">Ada perubahan belum disimpan.</p>
      ) : null}

      <form className="form-grid" noValidate onSubmit={submit}>
        <Field label="Model">
          {(id) => (
            <input id={id} className="input" type="text" placeholder="nama-model" autoComplete="off"
              spellCheck={false} value={model} onChange={(e) => setModel(e.target.value)} />
          )}
        </Field>
        <Field label="Voice">
          {(id) => (
            <input id={id} className="input" type="text" placeholder="(kosong bila tidak ada)"
              autoComplete="off" spellCheck={false} value={voice}
              onChange={(e) => setVoice(e.target.value)} />
          )}
        </Field>
        <Field label="Priority (1 = utama)">
          {(id) => (
            <input id={id} className="input" type="number" min="1" step="1" value={priority}
              onChange={(e) => setPriority(e.target.value)} />
          )}
        </Field>
        <Field label={isText ? "Cost per request (USD)" : "Cost per minute (USD)"}>
          {(id) => (
            <input id={id} className="input" type="number" min="0" step="any" value={cost}
              onChange={(e) => setCost(e.target.value)} />
          )}
        </Field>
        <Field label="Daily budget (USD)">
          {(id) => (
            <input id={id} className="input" type="number" min="0" step="any" value={budget}
              onChange={(e) => setBudget(e.target.value)} />
          )}
        </Field>
        <Field label="Saat budget habis (onBudgetExceeded)">
          {(id) => (
            <select id={id} className="input" value={onBudget}
              onChange={(e) => setOnBudget(e.target.value)}>
              <option value="fallback">fallback — pakai provider berikutnya</option>
              <option value="reject">reject — tolak permintaan</option>
            </select>
          )}
        </Field>
        {error ? (
          <div className="alert error full" role="alert">{error}</div>
        ) : null}
        <div className="card-actions full">
          <label className="switch">
            <input type="checkbox" checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)} />
            <span className="track" />
            <span>Enabled (kill switch)</span>
          </label>
          <span className="spacer" />
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
            Simpan konfigurasi
          </button>
        </div>
      </form>

      <form className="key-row" noValidate onSubmit={submitKey}>
        <Field label={"API key — " + masked}>
          {(id) => (
            <input id={id} className="input" type="password" autoComplete="new-password"
              placeholder="API key baru (tidak akan ditampilkan lagi)" value={apiKey}
              onChange={(e) => setApiKey(e.target.value)} />
          )}
        </Field>
        <button type="submit" className="btn btn-sm" disabled={keyBusy}>
          <Icon name="key" />
          <span>Set API key</span>
        </button>
        {keyError ? (
          <div className="alert error" role="alert" style={{ flexBasis: "100%" }}>{keyError}</div>
        ) : null}
      </form>

      {confirmKill ? (
        <Modal
          title={"Matikan " + providerLabel(p.providerKey) + "?"}
          bodyText={
            "Ini kill switch: provider berhenti dipakai. Bila tidak ada provider enabled lain " +
            "untuk capability " + capability + ", sesi/reservasi aktif capability itu akan diputus server."
          }
          submitLabel="Ya, matikan & simpan"
          danger
          onClose={() => setConfirmKill(false)}
          onSubmit={async () => {
            try {
              await doSave();
            } catch (err) {
              setError(errMessage(err));
              throw err;
            }
          }}
        />
      ) : null}
    </article>
  );
}
