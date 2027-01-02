# Landing LERIVO

Halaman publik statis (satu `index.html` + `assets/`), disajikan nginx
di **`/landing/`** dalam image web yang sama dengan learner (`/`) dan
admin (`/admin/`) — lihat `deploy/Dockerfile.web` dan
`deploy/nginx.conf`. Tanpa build step, tanpa dependensi.

Desain: struktur Praktika + metode 3 langkah Speak yang disetujui
Juragan 1 Januari 2027 (hero Leri 3D mengoreksi kalimat, skor
pelafalan 83 + sub-skor, harga Rp49.000/bulan sesudah trial 7 hari
disebut di hero, light violet-coral, tanpa testimoni/angka karangan).
Responsif: media query ≤760px untuk mobile.

CTA menunjuk aplikasi learner di `/`. Atribusi UTM first-touch:
`utm_source/medium/campaign` pertama disimpan di localStorage
`lerivo.utm.firstTouch` (origin sama dengan learner), diteruskan ke
CTA sebagai query, lalu dikirim learner saat register dan disimpan
di kolom `users.utm_*` (migrasi 0034); agregatnya tampil di admin
Analytics. Contoh link kampanye:

```
/landing/?utm_source=threads&utm_medium=social&utm_campaign=launch
```

Root `/` tetap aplikasi learner (pengguna lama/bookmark tidak
digeser); landing hidup di `/landing/` sampai ada keputusan domain/
root tersendiri menjelang rilis.
