# Migration Note --- Master Technical Design v1.0 to Go Implementation Pack v1.0

Dokumen master sebelumnya menggunakan Laravel sebagai core backend.
Keputusan tersebut **digantikan** oleh Go modular monolith sebagaimana
didefinisikan pada Implementation Pack v1.0.

## Perubahan wajib

-   Laravel diganti Go untuk seluruh core business API dan worker.
-   Diagram C4, repository layout, deployment, CI/CD, API middleware,
    queue/outbox, database access, dan testing harus mengikuti standar
    Go.
-   Python FastAPI hanya internal AI workload service.
-   Data bisnis tetap dimiliki Go; Python tidak menjadi sumber
    kebenaran.
-   React Native, PostgreSQL, Redis, object storage, WebRTC, provider
    abstraction, CEFR-oriented curriculum, dan cost governance tetap
    dipertahankan sebagai baseline, dengan detail yang disempurnakan
    pada domain docs.

## Aturan konflik

Jika ada konflik antara master v1.0 dan paket ini, gunakan
Implementation Pack Go v1.0. Master lama hanya referensi product scope
dan konteks historis sampai diperbarui menjadi master v2.0.
