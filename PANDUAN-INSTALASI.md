# Panduan Instalasi SDIT Annihayah (Frontend GitHub Pages + API Apps Script)

Arsitektur: **frontend** (folder ini) di GitHub Pages, **backend** (`Api.gs` + `Kode.gs`) di Google Apps Script.

## Bagian A — Backend di Apps Script

1. Buka project Apps Script yang sudah berisi `Kode.gs`.
2. Di `Kode.gs`, cari fungsi `doGet` lama (yang memanggil `HtmlService.createTemplateFromFile('Index')`) lalu **hapus seluruh fungsinya**. Nama `doGet` sekarang ada di `Api.gs`, jadi kalau tidak dihapus akan terjadi error "duplicate function".
3. Klik **+** di sebelah Files → pilih **Script** → beri nama `Api` → tempel isi `Api.gs` (berkas terpisah dari panduan ini) → Simpan.
4. Klik **Deploy → New deployment** → ikon roda gigi → pilih **Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Klik **Deploy**, lalu salin URL yang berakhiran `/exec`.
5. Buka URL `/exec` tersebut di browser. Harus tampil teks seperti `{"ok":true,...,"status":"running"}`.

> Setiap kali mengubah kode `.gs`, lakukan **Deploy → Manage deployments → Edit → New version → Deploy**. Tanpa ini, perubahan tidak aktif.

## Bagian B — Isi alamat API di frontend

Buka `js/config.js`, ganti `GANTI_DENGAN_ID_DEPLOYMENT` dengan bagian dari URL `/exec` tadi, sehingga URL lengkapnya tersimpan di `GAS_URL`. Lakukan ini **sebelum** push.

## Bagian C — Upload ke GitHub

Ikuti panduan Git yang sama dengan skill deploy GitHub Pages. Folder yang di-`git init` adalah **folder yang berisi `index.html`** (folder ini), bukan folder induknya.

1. Cek dulu: `dir` (Windows) atau `ls` (Mac/Linux) harus menampilkan `index.html` di daftar.
2. `git init`
3. `git add .`
4. `git commit -m "Versi awal SDIT Annihayah"`
5. `git branch -M main`
6. `git remote add origin https://github.com/USERNAME/NAMA-REPO.git`
7. `git push -u origin main` (password = Personal Access Token)
8. Di GitHub: **Settings → Pages → Deploy from a branch → main / (root) → Save**.

Jangan pernah upload lewat tombol "Upload files" di web GitHub karena struktur folder `css/` dan `js/` akan rusak.

## Bagian D — Uji

Buka situs GitHub Pages, lalu tekan **Ctrl+Shift+R**. Jika data beranda tidak muncul, buka F12 → tab Console dan cek pesannya.

## Catatan keamanan

- Ganti password akun default (`123456`) segera setelah akun dibuat.
- Jangan memasukkan token atau password ke dalam berkas frontend. Hanya `GAS_URL` yang boleh ada di sana.

## Bagian E — Aktifkan Reset Password

1. Di Apps Script, tambahkan file `.gs` baru bernama `Password` dan tempel isi `Password.gs`.
2. Di `Kode.gs`, ganti fungsi `doLogin` dan `requireRole_` dengan versi dari `KodeGs-patch.gs`. Hapus versi lama agar tidak ada nama fungsi ganda.
3. Ganti isi `Api.gs` dengan versi terbaru (ada dua rute baru).
4. Deploy ulang: **Deploy → Manage deployments → Edit → New version → Deploy**.
5. Di situs, Super Admin membuka **Kelola Pengguna → Ubah** pada akun lain, lalu klik **Reset Password**. Password sementara ditampilkan sekali; berikan kepada pengguna.
6. Pengguna login dengan password sementara, lalu wajib membuat password baru sebelum bisa memakai menu admin.

Catatan: sesi lama pengguna yang di-reset tetap aktif sampai masa berlakunya habis (6 jam). Untuk memutusnya segera, nonaktifkan akun (Status Akun: Nonaktif) lalu aktifkan kembali.

## Catatan Gambar
Gambar sekarang ditampilkan utuh tanpa dipotong (letterbox dengan bingkai). Di Dashboard → Desain → Ukuran Gambar, kolom rasio hanya mengatur bentuk bingkai; gambar tetap utuh di dalamnya.
