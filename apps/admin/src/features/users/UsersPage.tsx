import { useEffect, useState } from "react";
import type { AdminUser } from "../../domain/types";
import {
  EmptyView, ErrorView, Field, LoadingView, Modal, PlanBadge, UserCell,
} from "../../shared/components/ui";
import { fmtDate, fmtDateTime, fmtNum, pick } from "../../shared/lib/format";
import { USERS_PAGE_SIZE, useUsers } from "./useUsers";

type ModalState = { kind: "grant" | "revoke"; user: AdminUser } | null;

export function UsersPage({ initialQuery }: { initialQuery: string }) {
  const users = useUsers(initialQuery);
  const [input, setInput] = useState(initialQuery);
  const [modal, setModal] = useState<ModalState>(null);
  const [grantDays, setGrantDays] = useState("30");
  const [reason, setReason] = useState("");

  useEffect(() => {
    setInput(initialQuery);
  }, [initialQuery]);

  const { items, total, offset, loading, error } = users;
  const from = items.length ? offset + 1 : 0;
  const to = offset + items.length;
  const modalName = modal
    ? String(pick(modal.user, ["name", "displayName"]) ?? pick(modal.user, ["email"]) ?? modal.user.id)
    : "";
  const modalEmail = modal ? String(pick(modal.user, ["email"]) ?? modal.user.id) : "";

  const openModal = (kind: "grant" | "revoke", user: AdminUser) => {
    setReason("");
    setGrantDays("30");
    setModal({ kind, user });
  };

  return (
    <>
      <div className="card-head">
        <div className="grow">
          <h2>Users</h2>
          <p>Cari pengguna, filter plan, beri atau cabut Premium (teraudit di server).</p>
        </div>
      </div>
      <section className="card">
        <div className="toolbar">
          <Field label="Pencarian">
            {(id) => (
              <input
                id={id} className="input" type="search" placeholder="Nama atau email…"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  users.search(e.target.value);
                }}
              />
            )}
          </Field>
          <Field label="Plan" narrow>
            {(id) => (
              <select
                id={id} className="input" value={users.plan}
                onChange={(e) => users.filterPlan(e.target.value)}
              >
                <option value="">Semua plan</option>
                <option value="free">Free</option>
                <option value="premium">Premium</option>
              </select>
            )}
          </Field>
        </div>

        {loading ? (
          <LoadingView label="Memuat pengguna…" />
        ) : error ? (
          <ErrorView error={error} onRetry={users.reload} />
        ) : (
          <>
            {!items.length ? (
              <EmptyView
                title="Tidak ada pengguna"
                text={
                  users.q || users.plan
                    ? "Tidak ada yang cocok dengan pencarian/filter ini."
                    : "API tidak mengembalikan pengguna."
                }
              />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>User</th><th>Plan</th><th>Role</th><th>Voice Total</th>
                      <th>Last Active</th><th>Joined</th><th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((u) => {
                      const vm = pick(u, ["voiceMinutesTotal", "voiceMinutes"]);
                      return (
                        <tr key={u.id}>
                          <td><UserCell user={u} /></td>
                          <td><PlanBadge plan={pick(u, ["plan", "planSlug", "planId"])} /></td>
                          <td className="muted">{String(pick(u, ["role"]) ?? "learner")}</td>
                          <td>
                            {vm !== undefined
                              ? fmtNum(Math.round(Number(vm) * 10) / 10) + " min"
                              : "—"}
                          </td>
                          <td className="muted">{fmtDateTime(pick(u, ["lastActiveAt"]))}</td>
                          <td className="muted">{fmtDate(pick(u, ["joinedAt", "createdAt"]))}</td>
                          <td>
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                              <button type="button" className="btn btn-sm"
                                onClick={() => openModal("grant", u)}>
                                Grant Premium
                              </button>
                              <button type="button" className="btn btn-sm btn-danger"
                                onClick={() => openModal("revoke", u)}>
                                Revoke
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="pagination">
              <span>
                {total !== undefined
                  ? `Menampilkan ${from}–${to} dari ${fmtNum(total)} pengguna`
                  : `Menampilkan ${from}–${to} pengguna`}
              </span>
              <span className="spacer" />
              <button type="button" className="btn btn-sm" disabled={offset <= 0}
                onClick={users.prevPage}>
                ← Sebelumnya
              </button>
              <button
                type="button" className="btn btn-sm"
                disabled={total !== undefined ? to >= total : items.length < USERS_PAGE_SIZE}
                onClick={users.nextPage}
              >
                Berikutnya →
              </button>
            </div>
          </>
        )}
      </section>

      {modal?.kind === "grant" ? (
        <Modal
          title="Grant Premium"
          bodyText={`Beri plan Premium ke ${modalName} (${modalEmail}). Tindakan ini tercatat di audit log.`}
          submitLabel="Grant Premium"
          onClose={() => setModal(null)}
          onSubmit={async () => {
            if (!reason.trim()) throw new Error("Alasan wajib diisi.");
            await users.grantPremium(modal.user, Number(grantDays), reason.trim());
          }}
        >
          <Field label="Durasi">
            {(id) => (
              <select id={id} className="input" value={grantDays}
                onChange={(e) => setGrantDays(e.target.value)}>
                {[30, 90, 180, 365].map((d) => (
                  <option key={d} value={d}>{d} hari</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Alasan (wajib, teraudit)">
            {(id) => (
              <input id={id} className="input" type="text" required
                placeholder="mis. kompensasi gangguan / promo" value={reason}
                onChange={(e) => setReason(e.target.value)} />
            )}
          </Field>
        </Modal>
      ) : null}

      {modal?.kind === "revoke" ? (
        <Modal
          title="Revoke Premium"
          bodyText={`Cabut entitlement berbayar aktif milik ${modalName} (${modalEmail}). Tindakan ini tercatat di audit log.`}
          submitLabel="Ya, cabut"
          danger
          onClose={() => setModal(null)}
          onSubmit={async () => {
            if (!reason.trim()) throw new Error("Alasan wajib diisi.");
            await users.revokePremium(modal.user, reason.trim());
          }}
        >
          <Field label="Alasan (wajib, teraudit)">
            {(id) => (
              <input id={id} className="input" type="text" required
                placeholder="mis. refund / penyalahgunaan" value={reason}
                onChange={(e) => setReason(e.target.value)} />
            )}
          </Field>
        </Modal>
      ) : null}
    </>
  );
}
