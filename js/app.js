/* ============================================================
   APP WEB SDIT ANNIHAYAH — Frontend SPA Logic
   Prinsip gas-instant-ux diterapkan:
   1) Navigasi 100% client-side (navigateTo), tidak ada reload.
   2) Data publik di-cache di window.AppState setelah 1x fetch.
   3) Form disimpan optimistic di UI lalu sinkron ke server.
   4) Tidak ada window.location.* (aman untuk iframe Blogger).
   ============================================================ */

// Penyimpanan aman: localStorage bisa DIBLOKIR di dalam iframe (Blogger) / mode incognito.
// Tanpa pengaman ini seluruh script mati dan layar macet di "Memuat...".
const Store = {
  _m: {},
  get(k) { try { return localStorage.getItem(k); } catch (e) { return this._m[k] || null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { this._m[k] = v; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { delete this._m[k]; } }
};

const AppState = {
  token: Store.get('sdit_token') || null,
  user: null,
  config: {},
  menu: [],
  fasilitas: [],
  beritaHome: [],
  beritaCache: {},   // key: `${kategori}_${page}` -> hasil
  beritaDetailCache: {},
  galeriAlbums: null,
  galeriItemsCache: {},
  currentView: 'public',   // 'public' | 'admin'
  currentPublicPage: 'beranda',
  currentAdminPage: 'dashboard',
  chartInstances: {}
};

const ADMIN_MENU = [
  { section: 'Menu Utama' },
  { page: 'dashboard', label: 'Dashboard Overview', icon: 'bi-grid-1x2-fill', roles: ['admin','pmb','superadmin'] },
  { page: 'berita', label: 'Kelola Berita & Kegiatan', icon: 'bi-newspaper', roles: ['admin','pmb','superadmin'] },
  { page: 'galeri', label: 'Manajemen Galeri', icon: 'bi-images', roles: ['admin','pmb','superadmin'] },
  { page: 'pmb', label: 'Kelola PMB (PPDB)', icon: 'bi-person-vcard', roles: ['admin','pmb','superadmin'] },
  { section: 'Integrasi & Pengguna' },
  { page: 'sheets', label: 'Integrasi Google Sheets', icon: 'bi-file-earmark-spreadsheet', roles: ['admin','pmb','superadmin'] },
  { page: 'users', label: 'Kelola Pengguna', icon: 'bi-people-fill', roles: ['admin','superadmin'] },
  { page: 'pengaturan', label: 'Pengaturan Umum', icon: 'bi-gear-fill', roles: ['admin','pmb','superadmin'] },
  { section: 'Platform' },
  { page: 'superadmin', label: 'Super Admin Panel', icon: 'bi-diagram-3-fill', roles: ['superadmin'] }
];

// ════════════════════════════════════════════════════════
// INISIALISASI
// ════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  const savedTheme = Store.get('sdit_theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);

  if (typeof google === 'undefined' || !google.script) {
    hideLoadingOverlay();
    document.body.insertAdjacentHTML('afterbegin',
      '<div style="padding:40px;text-align:center;font-family:sans-serif;">Aplikasi ini harus dibuka lewat URL deployment Apps Script (.../exec), bukan sebagai file HTML biasa.</div>');
    return;
  }

  // Pengaman: overlay loading tidak boleh menggantung selamanya
  const loadingGuard = setTimeout(() => {
    hideLoadingOverlay();
    showPublicRoot();
    navigateTo('beranda');
    showToast('Perhatian', 'Server lambat merespons. Coba muat ulang halaman.', 'warning');
  }, 20000);

  google.script.run
    .withSuccessHandler(res => {
      clearTimeout(loadingGuard);
      try {
        if (res && res.success && res.data) {
          AppState.config = res.data.config || {};
          AppState.menu = res.data.menu || [];
          AppState.fasilitas = res.data.fasilitas || [];
          AppState.beritaHome = res.data.berita || [];
          applyBrandingToDom();
          renderPublicMenu();
          renderPublicFooter();
        } else {
          showToast('Perhatian', (res && res.message) ? res.message : 'Data awal kosong. Pastikan setupAppEnvironment() sudah dijalankan.', 'warning');
        }
      } catch (err) {
        console.error(err);
        showToast('Error', 'Gagal menampilkan data awal: ' + err.message, 'danger');
      } finally {
        hideLoadingOverlay();
        if (AppState.token) restoreSessionThenGo();
        else { showPublicRoot(); navigateTo('beranda'); }
      }
    })
    .withFailureHandler(err => {
      clearTimeout(loadingGuard);
      hideLoadingOverlay();
      showPublicRoot();
      navigateTo('beranda');
      showToast('Perhatian', 'Gagal memuat sebagian data: ' + err.message, 'warning');
    })
    .getPublicBootstrapData();
});

function restoreSessionThenGo() {
  google.script.run
    .withSuccessHandler(res => {
      if (res.valid) {
        AppState.user = res.session;
        showAdminRoot();
        navigateTo('dashboard');
      } else {
        Store.del('sdit_token');
        AppState.token = null;
        showPublicRoot();
        navigateTo('beranda');
      }
    })
    .withFailureHandler(() => { showPublicRoot(); navigateTo('beranda'); })
    .validateSession(AppState.token);
}

function hideLoadingOverlay() {
  window.__appBooted = true;
  const el = document.getElementById('loadingOverlay');
  if (el) el.style.display = 'none';
}

function applyBrandingToDom() {
  const c = AppState.config;
  document.getElementById('brandName').textContent = (c.namaSekolah || 'SDIT ANNIHAYAH').toUpperCase();
  document.getElementById('brandTagline').textContent = c.tagline || '';
  document.getElementById('adminBrand').textContent = (c.namaSekolah || 'SDIT Admin');
  const bi = document.querySelector('.brand-icon');
  if (bi && c.logoUrl) {
    bi.innerHTML = mediaBox(c.logoUrl, 'Logo', 120, '1/1');
    const logoImg = bi.querySelector('img');
    if (logoImg) { logoImg.style.width = '36px'; logoImg.style.height = '36px'; logoImg.style.objectFit = 'contain'; logoImg.style.background = 'transparent'; }
  }
}

// ════════════════════════════════════════════════════════
// ROUTER SPA — TIDAK PERNAH mengubah URL / reload halaman
// ════════════════════════════════════════════════════════
const PUBLIC_PAGES = ['beranda','profil','berita','beritaDetail','galeri','galeriAlbum','pmb','kontak','adminLogin'];
const ADMIN_PAGES  = ['dashboard','berita','galeri','pmb','sheets','pengaturan','users','superadmin'];

function navigateTo(page, params) {
  params = params || {};
  window.scrollTo(0, 0);

  if (page === 'adminLogin') {
    document.getElementById('loginOverlay').style.display = 'flex';
    return;
  }
  document.getElementById('loginOverlay').style.display = 'none';

  if (AppState.currentView === 'admin' && ADMIN_PAGES.includes(page)) {
    AppState.currentAdminPage = page;
    renderAdminNav();
    document.getElementById('adminPageTitle').textContent = adminPageLabel(page);
    renderAdminPage(page, params);
    closeAdminSidebarMobile();
    return;
  }

  if (PUBLIC_PAGES.includes(page)) {
    AppState.currentPublicPage = page;
    highlightPublicMenu(page);
    renderPublicPage(page, params);
    closeMobileMenu();
  }
}

function showPublicRoot() {
  AppState.currentView = 'public';
  document.getElementById('publicRoot').style.display = 'block';
  document.getElementById('adminRoot').style.display = 'none';
}

function showAdminRoot() {
  AppState.currentView = 'admin';
  document.getElementById('publicRoot').style.display = 'none';
  document.getElementById('adminRoot').style.display = 'flex';
  document.getElementById('adminUserName').textContent = AppState.user.nama;
  document.getElementById('adminUserRole').textContent = roleLabel(AppState.user.role);
  document.getElementById('adminAvatarInitial').textContent = (AppState.user.nama || '?').charAt(0).toUpperCase();
  document.getElementById('adminRoleLabel').textContent = roleLabel(AppState.user.role);
  renderAdminNav();
}

function roleLabel(role) {
  return { admin: 'Admin', pmb: 'Tim PMB', superadmin: 'Super Admin' }[role] || role;
}
function adminPageLabel(page) {
  const item = ADMIN_MENU.find(m => m.page === page);
  return item ? item.label : page;
}

// ── Menu Publik ──
function renderPublicMenu() {
  const items = AppState.menu.map(m =>
    `<a href="javascript:void(0)" data-page="${m.Halaman}" onclick="navigateTo('${m.Halaman}')">${m.Label}</a>`
  ).join('');
  document.getElementById('publicMenu').innerHTML = items;
  document.getElementById('publicMenuMobile').innerHTML = items;
}
function highlightPublicMenu(page) {
  document.querySelectorAll('.public-menu a, .public-menu-mobile a').forEach(a => {
    a.classList.toggle('active', a.dataset.page === page);
  });
}
function toggleMobileMenu() {
  document.getElementById('publicMenuMobile').classList.toggle('show');
}
function closeMobileMenu() {
  document.getElementById('publicMenuMobile').classList.remove('show');
}

// ── Sidebar Admin ──
function renderAdminNav() {
  const role = AppState.user.role;
  let html = '';
  ADMIN_MENU.forEach(item => {
    if (item.section) { html += `<li class="admin-nav-section">${item.section}</li>`; return; }
    if (!item.roles.includes(role)) return;
    const active = AppState.currentAdminPage === item.page ? 'active' : '';
    html += `<li><a href="javascript:void(0)" class="admin-nav-link ${active}" onclick="navigateTo('${item.page}')">
      <i class="bi ${item.icon}"></i> <span>${item.label}</span></a></li>`;
  });
  document.getElementById('adminNav').innerHTML = html;
}
function toggleAdminSidebar() { document.getElementById('adminSidebar').classList.toggle('show'); }
function closeAdminSidebarMobile() { document.getElementById('adminSidebar').classList.remove('show'); }

function toggleDarkMode() {
  const cur = document.documentElement.getAttribute('data-theme');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  Store.set('sdit_theme', next);
}

// ════════════════════════════════════════════════════════
// UI UTIL — Toast, Loading, Modal, Confirm Delete
// ════════════════════════════════════════════════════════
function showToast(title, message, type) {
  const toastEl = document.getElementById('appToast');
  document.getElementById('toastTitle').textContent = title;
  document.getElementById('toastBody').textContent = message;
  toastEl.className = 'toast text-bg-' + (type === 'danger' ? 'danger' : type === 'warning' ? 'warning' : type === 'success' ? 'success' : 'light');
  new bootstrap.Toast(toastEl, { delay: 3500 }).show();
}

function skeletonBlock(height) {
  return `<div class="skeleton" style="height:${height || 120}px;width:100%;"></div>`;
}

function confirmDelete(text, onConfirm) {
  document.getElementById('deleteModalText').textContent = text || 'Apakah Anda yakin ingin menghapus data ini?';
  const modalEl = document.getElementById('deleteModal');
  const modal = new bootstrap.Modal(modalEl);
  const btn = document.getElementById('confirmDeleteBtn');
  const clone = btn.cloneNode(true); btn.parentNode.replaceChild(clone, btn); // reset listener lama
  clone.addEventListener('click', () => { onConfirm(); modal.hide(); });
  modal.show();
}

function openFormModal(title, bodyHtml, onSave) {
  document.getElementById('formModalTitle').textContent = title;
  document.getElementById('formModalBody').innerHTML = bodyHtml;
  const modal = new bootstrap.Modal(document.getElementById('formModal'));
  const btn = document.getElementById('formModalSaveBtn');
  const clone = btn.cloneNode(true); btn.parentNode.replaceChild(clone, btn);
  clone.addEventListener('click', () => onSave(modal));
  modal.show();
  return modal;
}

function previewImage(url, title) {
  document.querySelector('#previewModal .modal-title').textContent = title || 'Pratinjau';
  document.getElementById('previewContent').innerHTML = url
    ? `<img src="${imgUrl(url,1600)}" referrerpolicy="no-referrer" class="img-fluid rounded" style="max-height:70vh;">`
    : `<div class="text-muted py-5"><i class="bi bi-image fs-1"></i><p>Belum ada gambar</p></div>`;
  new bootstrap.Modal(document.getElementById('previewModal')).show();
}

function fmtDate(d) {
  if (!d) return '-';
  try { return new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }); }
  catch (e) { return d; }
}
function fmtDateShort(d) {
  if (!d) return '-';
  try { return new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }); }
  catch (e) { return d; }
}
// ── Helper Gambar (thumbnail Google Drive) ──
function escAttr(v) {
  return String(v == null ? '' : v).split('&').join('&amp;').split('"').join('&quot;').split('<').join('&lt;');
}
function driveId(u) {
  if (!u) return '';
  const str = String(u);
  let m = str.match(/[?&]id=([A-Za-z0-9_-]+)/);
  if (!m) m = str.match(/[/]d[/]([A-Za-z0-9_-]+)/);
  return m ? m[1] : '';
}
function imgUrl(u, w) {
  if (!u) return '';
  const id = driveId(u);
  return id ? 'https://drive.google.com/thumbnail?id=' + id + '&sz=w' + (w || 800) : u;
}
// mediaBox dibangun lewat DOM (bukan string HTML) supaya aman & rapi
function mediaBox(url, alt, w, aspect) {
  const a = aspect || '16/10';
  let el;
  if (!url) {
    el = document.createElement('div');
    el.className = 'media-ph';
    el.setAttribute('style', 'aspect-ratio:' + a + ';');
    const ic = document.createElement('i');
    ic.className = 'bi bi-image';
    el.appendChild(ic);
    return el.outerHTML;
  }
  el = document.createElement('img');
  el.className = 'media-img';
  el.setAttribute('style', 'aspect-ratio:' + a + ';');
  el.setAttribute('loading', 'lazy');
  el.setAttribute('referrerpolicy', 'no-referrer');
  el.setAttribute('src', imgUrl(url, w));
  el.setAttribute('alt', alt || '');
  const id = driveId(url);
  if (id) {
    el.setAttribute('onerror', "this.onerror=null;this.src='https://lh3.googleusercontent.com/d/" + id + "=w" + (w || 800) + "'");
  }
  return el.outerHTML;
}
function compressImage(file, maxDim, quality) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        let w = img.width, h = img.height;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        w = Math.round(w * scale); h = Math.round(h * scale);
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        const dataUrl = c.toDataURL('image/jpeg', quality);
        resolve({ base64: dataUrl.split(',')[1], mime: 'image/jpeg', name: file.name.replace(/[.][^.]+$/, '') + '.jpg' });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
function imageField(inputId, value, folderKey) {
  return `
    <input class="form-control form-control-sm mb-1" id="${inputId}" value="${escAttr(value || '')}" placeholder="Tempel link gambar / Google Drive, atau unggah di bawah" oninput="document.getElementById('${inputId}Prev').innerHTML = mediaBox(this.value,'',400,'16/10')">
    <input type="file" accept="image/*" class="form-control form-control-sm" onchange="uploadImageToField(this,'${inputId}','${folderKey}')">
    <div class="img-field-preview" id="${inputId}Prev">${mediaBox(value, '', 400, '16/10')}</div>`;
}
function uploadImageToField(inputEl, targetId, folderKey) {
  const file = inputEl.files[0];
  if (!file) return;
  const prev = document.getElementById(targetId + 'Prev');
  prev.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Mengunggah...';
  compressImage(file, 1600, 0.85).then(img => {
    google.script.run
      .withSuccessHandler(res => {
        if (res && res.success) {
          document.getElementById(targetId).value = res.data.fileUrl;
          prev.innerHTML = mediaBox(res.data.fileUrl, '', 400, '16/10');
          showToast('Berhasil', 'Gambar diunggah. Klik Simpan untuk menerapkan.', 'success');
        } else { prev.innerHTML = ''; showToast('Gagal', (res && res.message) || 'Upload gagal', 'danger'); }
      })
      .withFailureHandler(err => { prev.innerHTML = ''; showToast('Error', err.message, 'danger'); })
      .uploadFileToDrive(AppState.token, img.base64, img.name, img.mime, folderKey);
  }).catch(() => { prev.innerHTML = ''; showToast('Error', 'File gambar tidak bisa dibaca.', 'danger'); });
}
function refreshPublicData() {
  if (typeof google === 'undefined' || !google.script) return;
  google.script.run.withSuccessHandler(res => {
    if (res && res.success && res.data) {
      AppState.config = res.data.config || {};
      AppState.menu = res.data.menu || [];
      AppState.fasilitas = res.data.fasilitas || [];
      AppState.beritaHome = res.data.berita || [];
      applyBrandingToDom(); renderPublicMenu(); renderPublicFooter();
    }
  }).getPublicBootstrapData(true);
}

function statusClass(s) {
  return 'status-' + String(s || '').toLowerCase().replace(/\s+/g, '-');
}

// ════════════════════════════════════════════════════════
// AUTH
// ════════════════════════════════════════════════════════
function handleLoginSubmit(e) {
  e.preventDefault();
  const username = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value;
  const btn = document.getElementById('loginSubmitBtn');
  const errBox = document.getElementById('loginError');
  errBox.style.display = 'none';
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-inline"></span> Memproses...';

  google.script.run
    .withSuccessHandler(res => {
      btn.disabled = false;
      btn.innerHTML = '<i class="bi bi-box-arrow-in-right"></i> Masuk';
      if (res.success) {
        AppState.token = res.data.token;
        AppState.user = res.data.user;
        Store.set('sdit_token', AppState.token);
        document.getElementById('loginForm').reset();
        showAdminRoot();
        navigateTo('dashboard');
        showToast('Selamat datang', 'Login berhasil sebagai ' + roleLabel(res.data.user.role), 'success');
      } else {
        errBox.textContent = res.message;
        errBox.style.display = 'block';
      }
    })
    .withFailureHandler(err => {
      btn.disabled = false;
      btn.innerHTML = '<i class="bi bi-box-arrow-in-right"></i> Masuk';
      errBox.textContent = 'Error: ' + err.message;
      errBox.style.display = 'block';
    })
    .doLogin(username, password);
}

function handleLogout() {
  google.script.run.doLogout(AppState.token);
  Store.del('sdit_token');
  AppState.token = null; AppState.user = null;
  showPublicRoot();
  navigateTo('beranda');
  showToast('Sampai jumpa', 'Anda telah keluar.', 'success');
}

// ════════════════════════════════════════════════════════
// ══════════════ RENDER HALAMAN PUBLIK ══════════════════
// ════════════════════════════════════════════════════════
function renderPublicPage(page, params) {
  const el = document.getElementById('publicContent');
  el.classList.remove('full-bleed-hero');
  const fns = {
    beranda: renderBeranda, profil: renderProfil, berita: renderBeritaList,
    beritaDetail: () => renderBeritaDetail(params.id), galeri: renderGaleriAlbums,
    galeriAlbum: () => renderGaleriAlbumDetail(params.albumId, params.albumNama),
    pmb: renderPMBForm, kontak: renderKontak
  };
  (fns[page] || renderBeranda)();
}

function renderBeranda() {
  const c = AppState.config;
  const el = document.getElementById('publicContent');
  el.classList.add('full-bleed-hero');
  el.innerHTML = `
    <section class="hero-section">
      <div class="hero-inner">
        <div>
          <span class="hero-badge"><i class="bi bi-stars"></i> Penerimaan Peserta Didik Baru Dibuka</span>
          <h1 class="hero-title">${c.heroTitle || ''}</h1>
          <p class="hero-subtitle">${c.heroSubtitle || ''}</p>
          <div class="d-flex gap-2 flex-wrap">
            <button class="btn btn-cta" onclick="navigateTo('pmb')"><i class="bi bi-person-plus"></i> Daftar Sekarang</button>
            <button class="btn btn-outline-light" onclick="navigateTo('profil')" style="border-radius:.5rem;">Jelajahi Program</button>
          </div>
        </div>
        <div class="hero-image-wrap">${mediaBox(c.heroImage, 'Sekolah', 1200, '4/3')}</div>
      </div>
    </section>
    <div class="stats-bar"><div class="stats-bar-inner">
      <div class="stat-card"><div class="stat-value">${c.statSiswa || '-'}</div><div class="stat-label">Siswa Aktif</div></div>
      <div class="stat-card"><div class="stat-value">Akreditasi ${c.statAkreditasi || '-'}</div><div class="stat-label">BAN-S/M</div></div>
      <div class="stat-card"><div class="stat-value">${c.statGuru || '-'}</div><div class="stat-label">Guru Berpengalaman</div></div>
    </div></div>

    <div style="max-width:1280px;margin:0 auto;padding:0 24px;">
      <section class="section-pad">
        <h2 class="section-title">Visi &amp; Misi Kami</h2>
        <div class="row g-3 mt-1">
          <div class="col-md-6">
            <div class="card-surface card-pad h-100">
              <h5><i class="bi bi-eye text-primary-brand"></i> Visi</h5>
              <p class="text-muted mb-0">${c.visi || ''}</p>
            </div>
          </div>
          <div class="col-md-6">
            <div class="card-surface card-pad h-100">
              <h5><i class="bi bi-flag text-primary-brand"></i> Misi Utama</h5>
              <ul class="mb-0 text-muted">${(c.misi || '').split('|').map(m => `<li>${m}</li>`).join('')}</ul>
            </div>
          </div>
        </div>
      </section>

      <section class="section-pad pt-0">
        <div class="d-flex justify-content-between align-items-end flex-wrap gap-2">
          <div><h2 class="section-title mb-0">Berita &amp; Kegiatan Terbaru</h2></div>
          <a href="javascript:void(0)" onclick="navigateTo('berita')" class="fw-semibold text-primary-brand">Lihat Semua Berita <i class="bi bi-arrow-right"></i></a>
        </div>
        <div class="row g-3 mt-1">
          ${AppState.beritaHome.length ? AppState.beritaHome.map(b => newsCardHtml(b, true)).join('') : `<p class="text-muted">Belum ada berita.</p>`}
        </div>
      </section>

      <section class="section-pad pt-0">
        <div class="cta-band">
          <h3 class="fw-bold">Bergabung Bersama Kami Membangun Masa Depan</h3>
          <p class="mb-3 opacity-75">Pendaftaran Siswa Baru telah dibuka. Kuota terbatas, daftarkan putra-putri Anda segera.</p>
          <button class="btn btn-cta" onclick="navigateTo('pmb')">Mulai Pendaftaran <i class="bi bi-arrow-right"></i></button>
        </div>
      </section>
    </div>
  `;
}

function newsCardHtml(b, popup) {
  const clickJs = popup === true ? "openNewsPopup('" + b.ID + "')" : "navigateTo('beritaDetail',{id:'" + b.ID + "'})";
  return `
    <div class="col-md-4">
      <div class="card-surface news-card h-100" style="cursor:pointer;" onclick="${clickJs}">
        ${mediaBox(b.GambarUrl, b.Judul, 900, '19/9')}
        <div class="card-pad">
          <span class="news-tag">${b.Kategori || 'Umum'}</span>
          <div class="small text-muted mb-1"><i class="bi bi-calendar3"></i> ${fmtDateShort(b.TanggalPublish)}</div>
          <h6 class="fw-bold">${b.Judul}</h6>
          <p class="text-muted small mb-0">${b.Ringkasan ? (b.Ringkasan.length > 100 ? b.Ringkasan.slice(0, 100) + '...' : b.Ringkasan) : ''}</p>
        </div>
      </div>
    </div>`;
}

function renderProfil() {
  const c = AppState.config;
  document.getElementById('publicContent').innerHTML = `
    <section class="section-pad">
      <h1 class="section-title text-center">Profil ${c.namaSekolah || ''}</h1>
      <p class="section-subtitle text-center mx-auto" style="max-width:60ch;">Mengenal lebih dekat institusi pendidikan yang berdedikasi mencetak generasi Islami yang cerdas, berakhlak mulia, dan berwawasan global.</p>

      <div class="row g-4 align-items-center">
        <div class="col-lg-6">
          <h4><i class="bi bi-clock-history text-primary-brand"></i> Sejarah Sekolah</h4>
          <p class="text-muted">${c.sejarah || ''}</p>
        </div>
        <div class="col-lg-6"><div style="border-radius:1rem;overflow:hidden;">${mediaBox(c.profilImage, 'Profil sekolah', 1000, '16/10')}</div></div>
      </div>

      <div class="row g-3 mt-4">
        <div class="col-md-6"><div class="card-surface card-pad h-100"><h5><i class="bi bi-eye text-primary-brand"></i> Visi Kami</h5><p class="text-muted fst-italic mb-0">"${c.visi || ''}"</p></div></div>
        <div class="col-md-6"><div class="card-surface card-pad h-100"><h5><i class="bi bi-flag text-primary-brand"></i> Misi Kami</h5><ul class="text-muted mb-0">${(c.misi || '').split('|').map(m => `<li>${m}</li>`).join('')}</ul></div></div>
      </div>

      <h4 class="text-center mt-5 mb-3">Fasilitas Sekolah</h4>
      <div class="row g-3">
        ${AppState.fasilitas.map(f => `
          <div class="col-md-4">
            <div class="card-surface card-pad h-100 text-center">
              <div class="mb-2" style="border-radius:.75rem;overflow:hidden;">${mediaBox(f.IconUrl, f.Nama, 800, '19/9')}</div>
              <h6 class="fw-bold">${f.Nama}</h6>
              <p class="text-muted small mb-0">${f.Deskripsi}</p>
            </div>
          </div>`).join('')}
      </div>
    </section>
  `;
}

function renderBeritaList() {
  const el = document.getElementById('publicContent');
  el.innerHTML = `
    <section class="section-pad">
      <h1 class="section-title">Berita &amp; Kegiatan</h1>
      <p class="section-subtitle">Kumpulan informasi terbaru, kegiatan sekolah, dan prestasi siswa-siswi.</p>
      <div class="d-flex gap-2 flex-wrap mb-4" id="beritaKategoriChips">
        ${['Semua','Pendidikan','Kegiatan Siswa','Prestasi'].map((k,i) => `<span class="chip ${i===0?'active':''}" data-k="${k}" onclick="filterBeritaKategori('${k}')">${k}</span>`).join('')}
      </div>
      <div class="row g-3" id="beritaListGrid">${skeletonBlock(200)}</div>
      <div class="d-flex justify-content-center gap-2 mt-4" id="beritaPagination"></div>
    </section>
  `;
  loadBeritaList('Semua', 1);
}

function filterBeritaKategori(k) {
  document.querySelectorAll('#beritaKategoriChips .chip').forEach(c => c.classList.toggle('active', c.dataset.k === k));
  loadBeritaList(k, 1);
}

function loadBeritaList(kategori, page) {
  const cacheKey = kategori + '_' + page;
  if (AppState.beritaCache[cacheKey]) { renderBeritaGrid(AppState.beritaCache[cacheKey]); return; }
  google.script.run
    .withSuccessHandler(res => {
      if (res.success) { AppState.beritaCache[cacheKey] = res.data; renderBeritaGrid(res.data); }
    })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .getBeritaList(kategori, page, 6);
}

function renderBeritaGrid(data) {
  const grid = document.getElementById('beritaListGrid');
  if (!grid) return;
  grid.innerHTML = data.items.length ? data.items.map(newsCardHtml).join('') : `<p class="text-muted">Belum ada berita pada kategori ini.</p>`;
  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const pag = document.getElementById('beritaPagination');
  let html = '';
  for (let i = 1; i <= totalPages; i++) {
    html += `<button class="btn btn-sm ${i === data.page ? 'btn-primary-brand' : 'btn-outline-secondary'}" onclick="loadBeritaList('${document.querySelector('#beritaKategoriChips .chip.active').dataset.k}', ${i})">${i}</button>`;
  }
  pag.innerHTML = html;
}

function renderBeritaDetail(id) {
  const el = document.getElementById('publicContent');
  el.innerHTML = skeletonBlock(400);
  if (AppState.beritaDetailCache[id]) { paintBeritaDetail(AppState.beritaDetailCache[id]); return; }
  google.script.run
    .withSuccessHandler(res => {
      if (res.success) { AppState.beritaDetailCache[id] = res.data; paintBeritaDetail(res.data); }
      else { el.innerHTML = `<p class="text-muted py-5 text-center">${res.message}</p>`; }
    })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .getBeritaDetail(id);
}

function paintBeritaDetail(data) {
  const b = data.item;
  document.getElementById('publicContent').innerHTML = `
    <section class="section-pad">
      <a href="javascript:void(0)" onclick="navigateTo('berita')" class="text-primary-brand fw-semibold"><i class="bi bi-arrow-left"></i> Kembali ke Berita</a>
      <span class="news-tag d-inline-block mt-3">${b.Kategori}</span>
      <h1 class="fw-bold mt-2">${b.Judul}</h1>
      <div class="text-muted small mb-3"><i class="bi bi-calendar3"></i> ${fmtDate(b.TanggalPublish)}</div>
      ${b.GambarUrl ? `<div class="mb-4" style="border-radius:1rem;overflow:hidden;">${mediaBox(b.GambarUrl, b.Judul, 1400, '19/9')}</div>` : ''}
      <p style="white-space:pre-line;line-height:1.8;">${b.Isi}</p>
      ${data.related.length ? `
      <h5 class="fw-bold mt-5">Artikel Terkait</h5>
      <div class="row g-3">${data.related.map(newsCardHtml).join('')}</div>` : ''}
    </section>
  `;
}

function renderGaleriAlbums() {
  const el = document.getElementById('publicContent');
  el.innerHTML = `
    <section class="section-pad">
      <h1 class="section-title">Galeri Foto &amp; Video Kegiatan</h1>
      <p class="section-subtitle">Menelusuri jejak langkah santri berdoa, beradab, dan berqurani melalui arsip visual kegiatan.</p>
      <div class="row g-3" id="galeriAlbumGrid">${skeletonBlock(220)}</div>
    </section>
  `;
  if (AppState.galeriAlbums) { renderAlbumGrid(AppState.galeriAlbums); return; }
  google.script.run
    .withSuccessHandler(res => { if (res.success) { AppState.galeriAlbums = res.data; renderAlbumGrid(res.data); } })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .getGaleriAlbums();
}

function renderAlbumGrid(albums) {
  const grid = document.getElementById('galeriAlbumGrid');
  if (!grid) return;
  grid.innerHTML = albums.length ? albums.map(a => `
    <div class="col-md-4">
      <div class="card-surface gallery-album-card h-100" style="cursor:pointer;overflow:hidden;" onclick="navigateTo('galeriAlbum',{albumId:'${a.ID}',albumNama:'${(a.NamaAlbum||'').replace(/'/g,"\\'")}'})">
        ${mediaBox(a.coverUrl, a.NamaAlbum, 900, '19/9')}
        <div class="card-pad">
          <span class="news-tag">${a.Kategori || 'Umum'}</span>
          <h6 class="fw-bold mb-1">${a.NamaAlbum}</h6>
          <div class="small text-muted"><i class="bi bi-image"></i> ${a.jumlahFoto} foto &middot; ${fmtDateShort(a.TanggalKegiatan)}</div>
        </div>
      </div>
    </div>`).join('') : `<p class="text-muted">Belum ada album galeri yang diterbitkan.</p>`;
}

function renderGaleriAlbumDetail(albumId, albumNama) {
  const el = document.getElementById('publicContent');
  el.innerHTML = `
    <section class="section-pad">
      <a href="javascript:void(0)" onclick="navigateTo('galeri')" class="text-primary-brand fw-semibold"><i class="bi bi-arrow-left"></i> Kembali ke Galeri</a>
      <h1 class="section-title mt-2">${albumNama || 'Album'}</h1>
      <div class="photo-grid mt-3" id="galeriItemGrid">${skeletonBlock(160)}</div>
    </section>
  `;
  if (AppState.galeriItemsCache[albumId]) { renderGaleriItemGrid(AppState.galeriItemsCache[albumId]); return; }
  google.script.run
    .withSuccessHandler(res => { if (res.success) { AppState.galeriItemsCache[albumId] = res.data; renderGaleriItemGrid(res.data); } })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .getGaleriItemsByAlbum(albumId);
}

function renderGaleriItemGrid(items) {
  const grid = document.getElementById('galeriItemGrid');
  if (!grid) return;
  grid.innerHTML = items.length ? items.map(i => `
    <div class="photo-card" style="cursor:pointer;" onclick="previewImage('${i.FileUrl}','${(i.Caption||'').replace(/'/g,"\\'")}')">
      ${mediaBox(i.FileUrl, i.AltText || i.Caption, 800, '19/9')}
      <div class="photo-card-body"><p class="small mb-0 text-muted">${(i.Caption||'').slice(0,60)}</p></div>
    </div>`).join('') : `<p class="text-muted">Belum ada foto di album ini.</p>`;
}

function renderPMBForm() {
  const c = AppState.config;
  document.getElementById('publicContent').innerHTML = `
    <section class="section-pad">
      <h1 class="section-title">Penerimaan Siswa Baru</h1>
      <p class="section-subtitle">Mari bergabung bersama ${c.namaSekolah || 'kami'} untuk mewujudkan generasi yang berakhlak mulia dan berprestasi.</p>
      <div class="row g-4">
        <div class="col-lg-7">
          <div class="card-surface card-pad">
            <h5 class="fw-bold mb-3">Formulir Pendaftaran Online</h5>
            <form id="pmbForm" onsubmit="handleSubmitPMB(event)">
              <div class="text-primary-brand fw-bold small mb-2">DATA CALON SISWA</div>
              <div class="form-field-group"><label>Nama Lengkap</label><input class="form-control" name="namaCalonSiswa" required></div>
              <div class="row">
                <div class="col-6 form-field-group"><label>Tempat Lahir</label><input class="form-control" name="tempatLahir" required></div>
                <div class="col-6 form-field-group"><label>Tanggal Lahir</label><input type="date" class="form-control" name="tanggalLahir" required></div>
              </div>
              <div class="form-field-group"><label>Jalur Pendaftaran</label>
                <select class="form-select" name="jalurPendaftaran">
                  <option>Reguler</option><option>Prestasi</option><option>Afirmasi</option>
                </select>
              </div>
              <div class="text-primary-brand fw-bold small mb-2 mt-3">DATA ORANG TUA / WALI</div>
              <div class="form-field-group"><label>Nama Ayah</label><input class="form-control" name="namaAyah" required></div>
              <div class="form-field-group"><label>Nama Ibu</label><input class="form-control" name="namaIbu"></div>
              <div class="form-field-group"><label>Alamat</label><textarea class="form-control" name="alamat" rows="2"></textarea></div>
              <div class="form-field-group"><label>Nomor WhatsApp Aktif</label><input class="form-control" name="noWhatsapp" placeholder="08xx-xxxx-xxxx" required></div>
              <button type="submit" class="btn btn-primary-brand w-100" id="pmbSubmitBtn"><i class="bi bi-send"></i> Kirim Formulir</button>
            </form>
          </div>
        </div>
        <div class="col-lg-5">
          <div class="card-surface card-pad mb-3">
            <h6 class="fw-bold"><i class="bi bi-signpost-split text-primary-brand"></i> Alur Pendaftaran</h6>
            <ol class="text-muted small ps-3 mb-0">
              <li>Isi formulir online.</li>
              <li>Pembayaran formulir sebesar ${c.biayaPendaftaran || '-'}.</li>
              <li>Observasi &amp; wawancara — jadwal diinformasikan via WhatsApp.</li>
            </ol>
          </div>
          <div class="pmb-syarat-box">
            <h6 class="fw-bold text-white">Syarat Pendaftaran</h6>
            <ul>${(c.syaratPendaftaran||'').split('|').map(s => `<li><i class="bi bi-check-circle-fill"></i> ${s}</li>`).join('')}</ul>
          </div>
        </div>
      </div>
    </section>
  `;
}

function handleSubmitPMB(e) {
  e.preventDefault();
  const form = document.getElementById('pmbForm');
  if (!form.checkValidity()) { form.reportValidity(); return; }
  const data = Object.fromEntries(new FormData(form));
  const btn = document.getElementById('pmbSubmitBtn');
  btn.disabled = true; btn.innerHTML = '<span class="spinner-inline"></span> Mengirim...';

  google.script.run
    .withSuccessHandler(res => {
      btn.disabled = false; btn.innerHTML = '<i class="bi bi-send"></i> Kirim Formulir';
      if (res.success) {
        form.reset();
        document.getElementById('publicContent').innerHTML = `
          <section class="section-pad text-center">
            <i class="bi bi-check-circle-fill text-primary-brand" style="font-size:4rem;"></i>
            <h3 class="fw-bold mt-3">Pendaftaran Berhasil Dikirim!</h3>
            <p class="text-muted">Nomor registrasi Anda: <strong>${res.data.noReg}</strong></p>
            <p class="text-muted">Tim PMB akan menghubungi Anda via WhatsApp untuk jadwal observasi.</p>
            <button class="btn btn-primary-brand" onclick="navigateTo('beranda')">Kembali ke Beranda</button>
          </section>`;
      } else {
        showToast('Gagal', res.message, 'danger');
      }
    })
    .withFailureHandler(err => {
      btn.disabled = false; btn.innerHTML = '<i class="bi bi-send"></i> Kirim Formulir';
      showToast('Error', err.message, 'danger');
    })
    .submitPMB(data);
}

function renderKontak() {
  const c = AppState.config;
  document.getElementById('publicContent').innerHTML = `
    <section class="section-pad">
      <h1 class="section-title">Kontak &amp; Lokasi</h1>
      <div class="row g-4">
        <div class="col-md-5">
          <div class="card-surface card-pad">
            <p><i class="bi bi-geo-alt-fill text-primary-brand"></i> ${c.alamat || '-'}</p>
            <p><i class="bi bi-telephone-fill text-primary-brand"></i> ${c.telepon || '-'}</p>
            <p class="mb-0"><i class="bi bi-envelope-fill text-primary-brand"></i> ${c.email || '-'}</p>
          </div>
        </div>
        <div class="col-md-7"><div class="skeleton" style="height:260px;border-radius:1rem;"></div></div>
      </div>
    </section>
  `;
}

function renderPublicFooter() {
  const c = AppState.config;
  document.getElementById('publicFooter').innerHTML = `
    <div class="public-footer-inner">
      <div>
        <h5 class="fw-bold text-white">${c.namaSekolah || ''}</h5>
        <p class="small">${c.heroSubtitle ? c.heroSubtitle.slice(0,90)+'...' : ''}</p>
      </div>
      <div>
        <h6 class="fw-bold text-white">Kontak Kami</h6>
        <p class="small mb-1"><i class="bi bi-geo-alt"></i> ${c.alamat || ''}</p>
        <p class="small mb-1"><i class="bi bi-telephone"></i> ${c.telepon || ''}</p>
        <p class="small"><i class="bi bi-envelope"></i> ${c.email || ''}</p>
      </div>
      <div>
        <h6 class="fw-bold text-white">Tautan Cepat</h6>
        <p class="small"><a href="javascript:void(0)" onclick="navigateTo('profil')">Profil Sekolah</a></p>
        <p class="small"><a href="javascript:void(0)" onclick="navigateTo('berita')">Berita &amp; Kegiatan</a></p>
        <p class="small"><a href="javascript:void(0)" onclick="navigateTo('pmb')">Pendaftaran PMB</a></p>
      </div>
      <div>
        <h6 class="fw-bold text-white">Sosial Media</h6>
        <p class="small">${c.instagram ? `<a href="${c.instagram}" target="_blank">Instagram</a>` : 'Instagram'}</p>
        <p class="small">${c.facebook ? `<a href="${c.facebook}" target="_blank">Facebook</a>` : 'Facebook'}</p>
        <p class="small">${c.youtube ? `<a href="${c.youtube}" target="_blank">Youtube</a>` : 'Youtube'}</p>
      </div>
    </div>
    <div class="public-footer-bottom">&copy; ${new Date().getFullYear()} ${c.namaSekolah || ''}. Seluruh Hak Cipta Dilindungi.</div>
  `;
}

// ════════════════════════════════════════════════════════
// ══════════════ RENDER HALAMAN ADMIN ═══════════════════
// ════════════════════════════════════════════════════════
function renderAdminPage(page, params) {
  const fns = {
    dashboard: renderAdminDashboard, berita: renderAdminBerita, galeri: renderAdminGaleri,
    pmb: renderAdminPMB, sheets: renderAdminSheets, pengaturan: renderAdminPengaturan,
    users: renderAdminUsers, superadmin: renderSuperAdminPanel
  };
  (fns[page] || renderAdminDashboard)();
}

function renderAdminDashboard() {
  const el = document.getElementById('adminContent');
  el.innerHTML = `
    <div class="section-header-admin"><h3 class="fw-bold mb-0">Dashboard Overview</h3></div>
    <div class="row g-3 mb-4" id="kpiRow">
      ${skeletonBlock(100)}
    </div>
    <div class="row g-3">
      <div class="col-lg-7">
        <div class="table-admin">
          <div class="p-3 fw-bold border-bottom">Data Calon Pendaftar Terbaru</div>
          <div class="table-responsive"><table><thead><tr><th>No. Reg</th><th>Nama</th><th>Tanggal</th><th>Status</th></tr></thead>
          <tbody id="dashPmbBody"><tr><td colspan="4" class="text-center text-muted py-3">Memuat...</td></tr></tbody></table></div>
        </div>
      </div>
      <div class="col-lg-5">
        <div class="card-surface card-pad">
          <h6 class="fw-bold">Status Pendaftar</h6>
          <canvas id="dashStatusChart" height="200"></canvas>
        </div>
      </div>
    </div>
  `;
  google.script.run
    .withSuccessHandler(res => {
      if (!res.success) { showToast('Error', res.message, 'danger'); return; }
      const d = res.data;
      document.getElementById('kpiRow').innerHTML = `
        <div class="col-md-4"><div class="kpi-card d-flex justify-content-between align-items-start">
          <div><div class="text-muted small">Total Pendaftar Baru</div><div class="kpi-value">${d.totalPendaftar}</div></div>
          <div class="kpi-icon" style="background:#e8f5e9;color:var(--primary);"><i class="bi bi-person-plus-fill"></i></div>
        </div></div>
        <div class="col-md-4"><div class="kpi-card d-flex justify-content-between align-items-start">
          <div><div class="text-muted small">Berita Aktif</div><div class="kpi-value">${d.beritaAktif}</div></div>
          <div class="kpi-icon" style="background:#e8eaf6;color:var(--secondary);"><i class="bi bi-newspaper"></i></div>
        </div></div>
        <div class="col-md-4"><div class="kpi-card d-flex justify-content-between align-items-start">
          <div><div class="text-muted small">Total Kunjungan</div><div class="kpi-value">${d.totalKunjungan}</div></div>
          <div class="kpi-icon" style="background:#fff8e1;color:var(--tertiary);"><i class="bi bi-eye-fill"></i></div>
        </div></div>`;

      document.getElementById('dashPmbBody').innerHTML = d.pendaftarTerbaru.length ? d.pendaftarTerbaru.map(p => `
        <tr><td class="fw-semibold">${p.NoReg}</td><td>${p.NamaCalonSiswa}</td><td>${fmtDateShort(p.TanggalDaftar)}</td>
        <td><span class="status-badge ${statusClass(p.Status)}">${p.Status}</span></td></tr>`).join('')
        : '<tr><td colspan="4" class="text-center text-muted py-3">Belum ada pendaftar.</td></tr>';

      renderStatusChart(d.statusCounts);
    })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .getDashboardData(AppState.token);
}

function renderStatusChart(counts) {
  const ctx = document.getElementById('dashStatusChart');
  if (!ctx) return;
  if (AppState.chartInstances.status) AppState.chartInstances.status.destroy();
  AppState.chartInstances.status = new Chart(ctx, {
    type: 'doughnut',
    data: { labels: Object.keys(counts), datasets: [{ data: Object.values(counts), backgroundColor: ['#f8bb00','#4c56af','#1b5e20','#ba1a1a'], borderWidth: 0 }] },
    options: { responsive: true, plugins: { legend: { position: 'bottom' } } }
  });
}

// ── Kelola Berita ──
function renderAdminBerita() {
  const el = document.getElementById('adminContent');
  el.innerHTML = `
    <div class="section-header-admin">
      <h3 class="fw-bold mb-0">Kelola Berita &amp; Kegiatan</h3>
      <button class="btn btn-primary-brand" onclick="openBeritaForm()"><i class="bi bi-plus-lg"></i> Tambah Berita</button>
    </div>
    <div class="table-admin"><div class="table-responsive"><table>
      <thead><tr><th>Judul</th><th>Kategori</th><th>Tanggal</th><th>Status</th><th></th></tr></thead>
      <tbody id="beritaAdminBody"><tr><td colspan="5" class="text-center text-muted py-3">Memuat...</td></tr></tbody>
    </table></div></div>
  `;
  google.script.run
    .withSuccessHandler(res => {
      if (!res.success) { showToast('Error', res.message, 'danger'); return; }
      document.getElementById('beritaAdminBody').innerHTML = res.data.length ? res.data.map(b => `
        <tr>
          <td class="fw-semibold">${b.Judul}</td><td>${b.Kategori}</td><td>${fmtDateShort(b.TanggalPublish)}</td>
          <td><span class="status-badge ${statusClass(b.Status)}">${b.Status}</span></td>
          <td class="text-end">
            <button class="btn btn-sm btn-outline-secondary" onclick='openBeritaForm(${JSON.stringify(b)})'><i class="bi bi-pencil"></i></button>
            <button class="btn btn-sm btn-outline-danger" onclick="deleteBeritaConfirm('${b.ID}','${(b.Judul||'').replace(/'/g,"\\'")}')"><i class="bi bi-trash"></i></button>
          </td>
        </tr>`).join('') : '<tr><td colspan="5" class="text-center text-muted py-3">Belum ada berita.</td></tr>';
    })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .getAllData('Berita');
}

function openBeritaForm(b) {
  b = b || {};
  const body = `
    <div class="form-field-group"><label>Judul</label><input class="form-control" id="fJudul" value="${b.Judul||''}"></div>
    <div class="form-field-group"><label>Gambar / Foto Berita</label>${imageField('fGambar', b.GambarUrl, 'beritaFolderId')}</div>
    <div class="row">
      <div class="col-6 form-field-group"><label>Kategori</label>
        <select class="form-select" id="fKategori">
          ${['Pendidikan','Kegiatan Siswa','Prestasi'].map(k => `<option ${b.Kategori===k?'selected':''}>${k}</option>`).join('')}
        </select></div>
      <div class="col-6 form-field-group"><label>Status</label>
        <select class="form-select" id="fStatus"><option ${b.Status==='Draft'?'selected':''}>Draft</option><option ${b.Status==='Publish'?'selected':''}>Publish</option></select></div>
    </div>
    <div class="form-field-group"><label>Ringkasan</label><textarea class="form-control" id="fRingkasan" rows="2">${b.Ringkasan||''}</textarea></div>
    <div class="form-field-group"><label>Isi Lengkap</label><textarea class="form-control" id="fIsi" rows="5">${b.Isi||''}</textarea></div>
  `;
  openFormModal(b.ID ? 'Edit Berita' : 'Tambah Berita', body, (modal) => {
    const payload = {
      ID: b.ID, Judul: document.getElementById('fJudul').value, Kategori: document.getElementById('fKategori').value,
      Status: document.getElementById('fStatus').value, Ringkasan: document.getElementById('fRingkasan').value,
      Isi: document.getElementById('fIsi').value, GambarUrl: document.getElementById('fGambar').value
    };
    google.script.run
      .withSuccessHandler(res => {
        modal.hide();
        if (res.success) { showToast('Berhasil', res.message, 'success'); AppState.beritaCache = {}; AppState.beritaDetailCache = {}; refreshPublicData(); renderAdminBerita(); }
        else showToast('Gagal', res.message, 'danger');
      })
      .withFailureHandler(err => showToast('Error', err.message, 'danger'))
      .saveBerita(AppState.token, payload);
  });
}

function deleteBeritaConfirm(id, judul) {
  confirmDelete(`Hapus berita "${judul}"?`, () => {
    google.script.run
      .withSuccessHandler(res => {
        if (res.success) { showToast('Berhasil', res.message, 'success'); AppState.beritaCache = {}; AppState.beritaDetailCache = {}; refreshPublicData(); renderAdminBerita(); }
        else showToast('Gagal', res.message, 'danger');
      })
      .withFailureHandler(err => showToast('Error', err.message, 'danger'))
      .deleteBerita(AppState.token, id);
  });
}

// ── Manajemen Galeri ──
function renderAdminGaleri() {
  const el = document.getElementById('adminContent');
  el.innerHTML = `
    <div class="section-header-admin">
      <h3 class="fw-bold mb-0">Manajemen Galeri</h3>
      <button class="btn btn-primary-brand" onclick="openAlbumForm()"><i class="bi bi-plus-lg"></i> Buat Album</button>
    </div>
    <div class="photo-grid" id="albumAdminGrid">${skeletonBlock(180)}</div>
  `;
  google.script.run
    .withSuccessHandler(res => {
      if (!res.success) { showToast('Error', res.message, 'danger'); return; }
      document.getElementById('albumAdminGrid').innerHTML = res.data.length ? res.data.map(a => `
        <div class="photo-card">
          <div style="cursor:pointer;" onclick="openAlbumItemManager('${a.ID}','${(a.NamaAlbum||'').replace(/'/g,"\\'")}')">${mediaBox(a.coverUrl, a.NamaAlbum, 500, '4/3')}</div>
          <div class="photo-card-body">
            <span class="status-badge ${statusClass(a.Status)}">${a.Status}</span>
            <h6 class="fw-bold mt-1 mb-1">${a.NamaAlbum}</h6>
            <div class="d-flex gap-1 mt-2">
              <button class="btn btn-sm btn-outline-secondary flex-fill" onclick="openAlbumItemManager('${a.ID}','${(a.NamaAlbum||'').replace(/'/g,"\\'")}')"><i class="bi bi-images"></i> Kelola Foto</button>
              <button class="btn btn-sm btn-outline-secondary" onclick='openAlbumForm(${JSON.stringify(a)})'><i class="bi bi-pencil"></i></button>
              <button class="btn btn-sm btn-outline-danger" onclick="deleteAlbumConfirm('${a.ID}','${(a.NamaAlbum||'').replace(/'/g,"\\'")}')"><i class="bi bi-trash"></i></button>
            </div>
          </div>
        </div>`).join('') : '<p class="text-muted">Belum ada album.</p>';
    })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .getGaleriAlbumsAdmin(AppState.token);
}

function openAlbumForm(a) {
  a = a || {};
  const body = `
    <div class="form-field-group"><label>Nama Album</label><input class="form-control" id="fNamaAlbum" value="${a.NamaAlbum||''}"></div>
    <div class="row">
      <div class="col-6 form-field-group"><label>Kategori</label><input class="form-control" id="fKategoriAlbum" value="${a.Kategori||''}"></div>
      <div class="col-6 form-field-group"><label>Status</label>
        <select class="form-select" id="fStatusAlbum"><option ${a.Status==='Draft'?'selected':''}>Draft</option><option ${a.Status==='Terbit'?'selected':''}>Terbit</option></select></div>
    </div>
    <div class="form-field-group"><label>Tanggal Kegiatan</label><input type="date" class="form-control" id="fTanggalAlbum" value="${a.TanggalKegiatan ? new Date(a.TanggalKegiatan).toISOString().slice(0,10) : ''}"></div>
  `;
  openFormModal(a.ID ? 'Edit Album' : 'Buat Album Baru', body, (modal) => {
    const payload = { ID: a.ID, NamaAlbum: document.getElementById('fNamaAlbum').value, Kategori: document.getElementById('fKategoriAlbum').value,
      Status: document.getElementById('fStatusAlbum').value, TanggalKegiatan: document.getElementById('fTanggalAlbum').value };
    google.script.run
      .withSuccessHandler(res => {
        modal.hide();
        if (res.success) { showToast('Berhasil', res.message, 'success'); AppState.galeriAlbums = null; renderAdminGaleri(); }
        else showToast('Gagal', res.message, 'danger');
      })
      .withFailureHandler(err => showToast('Error', err.message, 'danger'))
      .saveGaleriAlbum(AppState.token, payload);
  });
}

function deleteAlbumConfirm(id, nama) {
  confirmDelete(`Hapus album "${nama}" beserta seluruh fotonya?`, () => {
    google.script.run
      .withSuccessHandler(res => {
        if (res.success) { showToast('Berhasil', res.message, 'success'); AppState.galeriAlbums = null; renderAdminGaleri(); }
        else showToast('Gagal', res.message, 'danger');
      })
      .withFailureHandler(err => showToast('Error', err.message, 'danger'))
      .deleteGaleriAlbum(AppState.token, id);
  });
}

function openAlbumItemManager(albumId, albumNama) {
  const el = document.getElementById('adminContent');
  el.innerHTML = `
    <a href="javascript:void(0)" onclick="navigateTo('galeri')" class="text-primary-brand fw-semibold"><i class="bi bi-arrow-left"></i> Kembali</a>
    <div class="section-header-admin mt-2">
      <h3 class="fw-bold mb-0">Kelola Item Foto — ${albumNama}</h3>
      <label class="btn btn-primary-brand mb-0"><i class="bi bi-upload"></i> Unggah Foto
        <input type="file" accept="image/*" multiple style="display:none;" onchange="handleUploadGaleriItem(event,'${albumId}')">
      </label>
    </div>
    <div class="photo-grid" id="itemAdminGrid">${skeletonBlock(160)}</div>
  `;
  loadAlbumItems(albumId);
}

function loadAlbumItems(albumId) {
  google.script.run
    .withSuccessHandler(res => {
      if (!res.success) { showToast('Error', res.message, 'danger'); return; }
      document.getElementById('itemAdminGrid').innerHTML = res.data.length ? res.data.map(i => `
        <div class="photo-card">
          ${mediaBox(i.FileUrl, i.AltText || i.Caption, 500, '4/3')}
          <div class="photo-card-body">
            <textarea class="form-control form-control-sm mb-1" rows="2" placeholder="Caption" onchange="updateItemCaption('${i.ID}',this.value)">${i.Caption||''}</textarea>
            <button class="btn btn-sm btn-outline-danger w-100" onclick="deleteItemConfirm('${i.ID}','${albumId}')"><i class="bi bi-trash"></i> Hapus</button>
          </div>
        </div>`).join('') : '<p class="text-muted">Belum ada foto. Unggah foto pertama Anda.</p>';
    })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .getGaleriItemsByAlbum(albumId);
}

function handleUploadGaleriItem(e, albumId) {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  e.target.value = '';
  let done = 0, ok = 0;
  const next = () => {
    if (done >= files.length) {
      AppState.galeriAlbums = null; AppState.galeriItemsCache = {};
      showToast(ok === files.length ? 'Berhasil' : 'Selesai', ok + ' dari ' + files.length + ' foto diunggah.', ok === files.length ? 'success' : 'warning');
      loadAlbumItems(albumId);
      return;
    }
    const idx = done;
    showToast('Mengunggah', 'Foto ' + (idx + 1) + ' dari ' + files.length + '...', 'light');
    const skip = () => { done++; next(); };
    compressImage(files[idx], 1600, 0.85).then(img => {
      google.script.run
        .withSuccessHandler(res => {
          if (!res || !res.success) { skip(); return; }
          google.script.run
            .withSuccessHandler(r2 => { if (r2 && r2.success) ok++; skip(); })
            .withFailureHandler(skip)
            .saveGaleriItem(AppState.token, { AlbumID: albumId, FileUrl: res.data.fileUrl, FileId: res.data.fileId, Tipe: 'foto', Caption: '', Urutan: Date.now() + idx });
        })
        .withFailureHandler(skip)
        .uploadFileToDrive(AppState.token, img.base64, img.name, img.mime, 'galeriFolderId');
    }).catch(skip);
  };
  next();
}

function updateItemCaption(id, caption) {
  google.script.run.withFailureHandler(err => showToast('Error', err.message, 'danger')).saveGaleriItem(AppState.token, { ID: id, Caption: caption });
}

function deleteItemConfirm(id, albumId) {
  confirmDelete('Hapus foto ini?', () => {
    google.script.run
      .withSuccessHandler(res => { if (res.success) { AppState.galeriItemsCache = {}; loadAlbumItems(albumId); } })
      .withFailureHandler(err => showToast('Error', err.message, 'danger'))
      .deleteGaleriItem(AppState.token, id);
  });
}

// ── Kelola PMB ──
function renderAdminPMB() {
  const el = document.getElementById('adminContent');
  el.innerHTML = `
    <div class="section-header-admin">
      <h3 class="fw-bold mb-0">Kelola PMB (PPDB)</h3>
      <select class="form-select" style="max-width:200px;" onchange="loadPMBTable(this.value)">
        ${['Semua','Baru','Diproses','Diterima','Ditolak'].map(s => `<option>${s}</option>`).join('')}
      </select>
    </div>
    <div class="table-admin"><div class="table-responsive"><table>
      <thead><tr><th>No. Reg</th><th>Nama Calon Siswa</th><th>WhatsApp</th><th>Tgl Daftar</th><th>Status</th><th></th></tr></thead>
      <tbody id="pmbAdminBody"><tr><td colspan="6" class="text-center text-muted py-3">Memuat...</td></tr></tbody>
    </table></div></div>
  `;
  loadPMBTable('Semua');
}

function loadPMBTable(status) {
  google.script.run
    .withSuccessHandler(res => {
      if (!res.success) { showToast('Error', res.message, 'danger'); return; }
      document.getElementById('pmbAdminBody').innerHTML = res.data.length ? res.data.map(p => `
        <tr>
          <td class="fw-semibold">${p.NoReg}</td><td>${p.NamaCalonSiswa}</td><td>${p.NoWhatsapp}</td><td>${fmtDateShort(p.TanggalDaftar)}</td>
          <td><select class="form-select form-select-sm" style="width:130px;" onchange="updatePMBStatusUI('${p.ID}',this.value)">
            ${['Baru','Diproses','Diterima','Ditolak'].map(s => `<option ${p.Status===s?'selected':''}>${s}</option>`).join('')}
          </select></td>
          <td class="text-end"><button class="btn btn-sm btn-outline-secondary" onclick='alert(${JSON.stringify(JSON.stringify(p)).replace(/</g,'\\u003c')})'><i class="bi bi-eye"></i></button></td>
        </tr>`).join('') : '<tr><td colspan="6" class="text-center text-muted py-3">Belum ada pendaftar.</td></tr>';
    })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .getPMBList(AppState.token, status);
}

function updatePMBStatusUI(id, status) {
  google.script.run
    .withSuccessHandler(res => { if (res.success) showToast('Berhasil', 'Status diperbarui.', 'success'); else showToast('Gagal', res.message, 'danger'); })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .updatePMBStatus(AppState.token, id, status);
}

// ── Integrasi Google Sheets ──
function renderAdminSheets() {
  const c = AppState.config;
  const el = document.getElementById('adminContent');
  el.innerHTML = `
    <h3 class="fw-bold mb-3">Integrasi Google Sheets</h3>
    <p class="text-muted">Sinkronkan data pendaftar PMB secara otomatis ke Google Sheets eksternal (mis. milik Tim PMB) via endpoint Google Apps Script (Web App URL yang menerima POST JSON).</p>
    <div class="row g-3">
      <div class="col-lg-7">
        <div class="card-surface card-pad">
          <h6 class="fw-bold">Konfigurasi Endpoint</h6>
          <div class="form-field-group"><label>Google Apps Script Web App URL</label>
            <input class="form-control" id="sheetsUrl" placeholder="https://script.google.com/macros/s/xxx/exec" value="${c.sheetIntegrasiUrl||''}"></div>
          <div class="form-field-group"><label>Nama Sheet Target</label>
            <input class="form-control" id="sheetsNama" value="${c.sheetIntegrasiNama||''}"></div>
          <div class="d-flex gap-2">
            <button class="btn btn-primary-brand" onclick="saveSheetsConfig()"><i class="bi bi-save"></i> Simpan Konfigurasi</button>
            <button class="btn btn-outline-secondary" onclick="testSheetsConnection()"><i class="bi bi-plug"></i> Test Koneksi</button>
            <button class="btn btn-outline-secondary" onclick="syncSheetsNow()"><i class="bi bi-arrow-repeat"></i> Sync Manual</button>
          </div>
        </div>
      </div>
      <div class="col-lg-5">
        <div class="card-surface card-pad">
          <h6 class="fw-bold">Spreadsheet Database Aplikasi</h6>
          <p class="text-muted small">Semua data (PMB, Berita, Galeri) tersimpan native di Spreadsheet berikut. Ini adalah database utama — tidak perlu integrasi tambahan untuk melihat data ini.</p>
          <a href="https://docs.google.com/spreadsheets/d/${c.spreadsheetId}/edit" target="_blank" class="btn btn-outline-secondary w-100"><i class="bi bi-box-arrow-up-right"></i> Buka Spreadsheet Database</a>
        </div>
      </div>
    </div>
  `;
}

function saveSheetsConfig() {
  const url = document.getElementById('sheetsUrl').value.trim();
  const nama = document.getElementById('sheetsNama').value.trim();
  google.script.run
    .withSuccessHandler(res => { if (res.success) { showToast('Berhasil', res.message, 'success'); AppState.config.sheetIntegrasiUrl = url; AppState.config.sheetIntegrasiNama = nama; } else showToast('Gagal', res.message, 'danger'); })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .saveSheetIntegrationConfig(AppState.token, url, nama);
}

function testSheetsConnection() {
  const url = document.getElementById('sheetsUrl').value.trim();
  if (!url) { showToast('Peringatan', 'Isi URL terlebih dahulu.', 'warning'); return; }
  google.script.run
    .withSuccessHandler(res => showToast(res.success ? 'Terhubung' : 'Gagal', res.message, res.success ? 'success' : 'danger'))
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .testSheetIntegrationConnection(url);
}

function syncSheetsNow() {
  google.script.run
    .withSuccessHandler(res => showToast(res.success ? 'Berhasil' : 'Gagal', res.message, res.success ? 'success' : 'danger'))
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .syncAllPendingToExternalSheet(AppState.token);
}

// ── Pengaturan Umum ──
function renderAdminPengaturan() {
  const c = AppState.config;
  document.getElementById('adminContent').innerHTML = `
    <h3 class="fw-bold mb-3">Pengaturan Umum</h3>
    <div class="card-surface card-pad" style="max-width:720px;">
      <div class="row">
        <div class="col-6 form-field-group"><label>Nama Sekolah</label><input class="form-control" id="sNama" value="${c.namaSekolah||''}"></div>
        <div class="col-6 form-field-group"><label>Tagline</label><input class="form-control" id="sTagline" value="${c.tagline||''}"></div>
      </div>
      <div class="form-field-group"><label>Alamat</label><textarea class="form-control" id="sAlamat" rows="2">${c.alamat||''}</textarea></div>
      <div class="row">
        <div class="col-6 form-field-group"><label>Telepon</label><input class="form-control" id="sTelepon" value="${c.telepon||''}"></div>
        <div class="col-6 form-field-group"><label>Email</label><input class="form-control" id="sEmail" value="${c.email||''}"></div>
      </div>
      <div class="row">
        <div class="col-4 form-field-group"><label>Instagram URL</label><input class="form-control" id="sIg" value="${c.instagram||''}"></div>
        <div class="col-4 form-field-group"><label>Facebook URL</label><input class="form-control" id="sFb" value="${c.facebook||''}"></div>
        <div class="col-4 form-field-group"><label>Youtube URL</label><input class="form-control" id="sYt" value="${c.youtube||''}"></div>
      </div>
      <div class="row">
        <div class="col-md-4 form-field-group"><label>Foto Hero Beranda</label>${imageField('sHero', c.heroImage, 'logoFolderId')}</div>
        <div class="col-md-4 form-field-group"><label>Foto Profil / Sejarah</label>${imageField('sProfil', c.profilImage, 'logoFolderId')}</div>
        <div class="col-md-4 form-field-group"><label>Logo Sekolah</label>${imageField('sLogo', c.logoUrl, 'logoFolderId')}</div>
      </div>
      <div class="form-field-group"><label>Biaya Formulir Pendaftaran</label><input class="form-control" id="sBiaya" value="${c.biayaPendaftaran||''}"></div>
      <button class="btn btn-primary-brand" onclick="saveSettingsUI()"><i class="bi bi-save"></i> Simpan Pengaturan</button>
    </div>
  `;
}

function saveSettingsUI() {
  const payload = {
    namaSekolah: document.getElementById('sNama').value, tagline: document.getElementById('sTagline').value,
    alamat: document.getElementById('sAlamat').value, telepon: document.getElementById('sTelepon').value,
    email: document.getElementById('sEmail').value, instagram: document.getElementById('sIg').value,
    facebook: document.getElementById('sFb').value, youtube: document.getElementById('sYt').value,
    biayaPendaftaran: document.getElementById('sBiaya').value,
    heroImage: document.getElementById('sHero').value, profilImage: document.getElementById('sProfil').value, logoUrl: document.getElementById('sLogo').value
  };
  google.script.run
    .withSuccessHandler(res => {
      if (res.success) { showToast('Berhasil', res.message, 'success'); Object.assign(AppState.config, payload); applyBrandingToDom(); }
      else showToast('Gagal', res.message, 'danger');
    })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .saveSettings(AppState.token, payload);
}

// ── Kelola Pengguna ──
function renderAdminUsers() {
  document.getElementById('adminContent').innerHTML = `
    <div class="section-header-admin">
      <h3 class="fw-bold mb-0">Kelola Pengguna</h3>
      <button class="btn btn-primary-brand" onclick="openUserForm()"><i class="bi bi-plus-lg"></i> Tambah Akun</button>
    </div>
    <div class="table-admin"><div class="table-responsive"><table>
      <thead><tr><th>Nama</th><th>Username</th><th>Role</th><th>Status</th></tr></thead>
      <tbody id="usersBody"><tr><td colspan="4" class="text-center text-muted py-3">Memuat...</td></tr></tbody>
    </table></div></div>
  `;
  google.script.run
    .withSuccessHandler(res => {
      if (!res.success) { showToast('Error', res.message, 'danger'); return; }
      document.getElementById('usersBody').innerHTML = res.data.map(u => `
        <tr><td class="fw-semibold">${u.Nama}</td><td>${u.Username}</td><td>${roleLabel(u.Role)}</td>
        <td><span class="status-badge ${u.Aktif !== false ? 'status-active' : 'status-inactive'}">${u.Aktif !== false ? 'Aktif' : 'Nonaktif'}</span></td></tr>`).join('');
    })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .getUsers();
}

function openUserForm() {
  const body = `
    <div class="form-field-group"><label>Nama Lengkap</label><input class="form-control" id="uNama"></div>
    <div class="form-field-group"><label>Username</label><input class="form-control" id="uUsername"></div>
    <div class="form-field-group"><label>Password Awal</label><input type="password" class="form-control" id="uPassword"></div>
    <div class="form-field-group"><label>Role</label>
      <select class="form-select" id="uRole"><option value="admin">Admin</option><option value="pmb">Tim PMB</option></select></div>
  `;
  openFormModal('Tambah Akun Staf', body, (modal) => {
    const payload = { Nama: document.getElementById('uNama').value, Username: document.getElementById('uUsername').value,
      Password: document.getElementById('uPassword').value, Role: document.getElementById('uRole').value };
    google.script.run
      .withSuccessHandler(res => { modal.hide(); if (res.success) { showToast('Berhasil', res.message, 'success'); renderAdminUsers(); } else showToast('Gagal', res.message, 'danger'); })
      .withFailureHandler(err => showToast('Error', err.message, 'danger'))
      .addUser(AppState.token, payload);
  });
}

// ── Super Admin Panel (registry tenant — lihat catatan arsitektur di Kode.gs) ──
function renderSuperAdminPanel() {
  document.getElementById('adminContent').innerHTML = `
    <h3 class="fw-bold mb-1">Super Admin Panel</h3>
    <p class="text-muted small">Registry sekolah/tenant yang memakai template aplikasi ini. <em>Catatan: setiap tenant tetap butuh deployment GAS &amp; Spreadsheet sendiri — lihat komentar arsitektur di Kode.gs.</em></p>
    <div class="section-header-admin">
      <div></div>
      <button class="btn btn-primary-brand" onclick="openTenantForm()"><i class="bi bi-plus-lg"></i> Tambah Tenant</button>
    </div>
    <div class="table-admin"><div class="table-responsive"><table>
      <thead><tr><th>Nama Sekolah</th><th>Subdomain</th><th>Tgl Daftar</th><th>Status</th></tr></thead>
      <tbody id="tenantsBody"><tr><td colspan="4" class="text-center text-muted py-3">Memuat...</td></tr></tbody>
    </table></div></div>
  `;
  loadTenants();
}

function loadTenants() {
  google.script.run
    .withSuccessHandler(res => {
      if (!res.success) { showToast('Error', res.message, 'danger'); return; }
      document.getElementById('tenantsBody').innerHTML = res.data.length ? res.data.map(t => `
        <tr><td class="fw-semibold">${t.NamaSekolah}</td><td>${t.Subdomain}</td><td>${fmtDateShort(t.TanggalDaftar)}</td>
        <td><select class="form-select form-select-sm" style="width:120px;" onchange="updateTenantStatusUI('${t.ID}',this.value)">
          <option ${t.Status==='Active'?'selected':''}>Active</option><option ${t.Status==='Inactive'?'selected':''}>Inactive</option>
        </select></td></tr>`).join('') : '<tr><td colspan="4" class="text-center text-muted py-3">Belum ada tenant.</td></tr>';
    })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .getTenants(AppState.token);
}

function openTenantForm() {
  const body = `
    <div class="form-field-group"><label>Nama Sekolah</label><input class="form-control" id="tNama"></div>
    <div class="form-field-group"><label>Subdomain</label><input class="form-control" id="tSubdomain" placeholder="namasekolah.sekolah.id"></div>
  `;
  openFormModal('Tambah Tenant', body, (modal) => {
    const payload = { NamaSekolah: document.getElementById('tNama').value, Subdomain: document.getElementById('tSubdomain').value };
    google.script.run
      .withSuccessHandler(res => { modal.hide(); if (res.success) { showToast('Berhasil', res.message, 'success'); loadTenants(); } else showToast('Gagal', res.message, 'danger'); })
      .withFailureHandler(err => showToast('Error', err.message, 'danger'))
      .addTenant(AppState.token, payload);
  });
}

function updateTenantStatusUI(id, status) {
  google.script.run
    .withSuccessHandler(res => { if (res.success) showToast('Berhasil', 'Status tenant diperbarui.', 'success'); })
    .withFailureHandler(err => showToast('Error', err.message, 'danger'))
    .updateTenantStatus(AppState.token, id, status);
}

/* ============================================================
   UPGRADE — Halaman Open Access
   (1) Popup Berita & Kegiatan + CTA menyala
   (2) Musik latar (YouTube, diatur Super Admin, bisa di-mute)
   (3) Kupu-kupu interaktif pengikut kursor
   Semua ditambahkan di sini tanpa mengubah logika yang sudah ada.
   ============================================================ */

// ── (1) Popup berita ──
function openNewsPopup(id) {
  const b = (AppState.beritaHome || []).find(x => x.ID === id) || (AppState.beritaDetailCache[id] && AppState.beritaDetailCache[id].item);
  if (!b) { navigateTo('beritaDetail', { id: id }); return; }
  const imgWrap = document.getElementById('newsPopupImage');
  imgWrap.innerHTML = '';
  if (b.GambarUrl) {
    const im = document.createElement('img');
    im.className = 'news-popup-img';
    im.setAttribute('referrerpolicy', 'no-referrer');
    im.setAttribute('alt', b.Judul || '');
    im.setAttribute('src', imgUrl(b.GambarUrl, 1600));
    const did = driveId(b.GambarUrl);
    if (did) im.setAttribute('onerror', "this.onerror=null;this.src='https://lh3.googleusercontent.com/d/" + did + "=w1600'");
    imgWrap.appendChild(im);
  }
  document.getElementById('newsPopupTag').textContent = b.Kategori || 'Umum';
  document.getElementById('newsPopupDate').textContent = fmtDate(b.TanggalPublish);
  document.getElementById('newsPopupTitle').textContent = b.Judul || '';
  document.getElementById('newsPopupBody').textContent = b.Isi || b.Ringkasan || '';
  const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('newsPopupModal'));
  document.getElementById('newsPopupCta').onclick = function () { modal.hide(); navigateTo('pmb'); };
  document.getElementById('newsPopupMore').onclick = function () { modal.hide(); navigateTo('beritaDetail', { id: id }); };
  modal.show();
}

// ── (2) Musik latar YouTube ──
const Music = { parsed: null, key: '', player: null, ready: false, wantPlay: false, started: false, playing: false, volume: 40, ytLoading: false, fab: null, hintTimer: null };

function ytParse(url) {
  if (!url) return null;
  const s = String(url).trim();
  let list = (s.match(/[?&]list=([A-Za-z0-9_-]+)/) || [])[1] || '';
  let video = (s.match(/[?&]v=([A-Za-z0-9_-]{11})/) || [])[1]
           || (s.match(/youtu[.]be[/]([A-Za-z0-9_-]{11})/) || [])[1]
           || (s.match(/[/](?:embed|shorts|live)[/]([A-Za-z0-9_-]{11})/) || [])[1] || '';
  if (!video && !list) return null;
  return { video: video, list: list && !video ? list : (list || '') };
}

function musicCfg() {
  const c = AppState.config || {};
  const enabled = String(c.musicEnabled).toLowerCase() === 'true' && !!c.musicUrl;
  return { enabled: enabled, parsed: enabled ? ytParse(c.musicUrl) : null, volume: Math.max(0, Math.min(100, Number(c.musicVolume) || 40)) };
}

function musicBuildFab() {
  if (Music.fab) return;
  const fab = document.createElement('div');
  fab.className = 'music-fab';
  fab.id = 'musicFab';
  const hint = document.createElement('span');
  hint.className = 'music-hint';
  hint.id = 'musicHint';
  hint.textContent = 'Ketuk layar untuk memutar musik latar';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'musicBtn';
  btn.setAttribute('aria-label', 'Nyalakan atau bisukan musik latar');
  btn.onclick = musicToggle;
  const ic = document.createElement('i');
  ic.id = 'musicIcon';
  ic.className = 'bi bi-volume-up-fill';
  const eq = document.createElement('span');
  eq.className = 'music-eq';
  eq.appendChild(document.createElement('span')); eq.appendChild(document.createElement('span')); eq.appendChild(document.createElement('span'));
  btn.appendChild(ic); btn.appendChild(eq);
  fab.appendChild(btn); fab.appendChild(hint);
  document.body.appendChild(fab);
  Music.fab = fab;
}

function musicIsMutedPref() { return Store.get('sdit_music_muted') === '1'; }

function musicRenderUi() {
  if (!Music.fab) return;
  const show = !!Music.parsed && AppState.currentView === 'public';
  Music.fab.classList.toggle('show', show);
  const muted = musicIsMutedPref();
  Music.fab.classList.toggle('playing', Music.playing && !muted);
  const ic = document.getElementById('musicIcon');
  if (ic) ic.className = 'bi ' + ((Music.playing && !muted) ? 'bi-volume-up-fill' : 'bi-volume-mute-fill');
  const hint = document.getElementById('musicHint');
  if (hint) hint.style.display = Music.playing ? 'none' : 'inline-block';
}

function musicLoadApi(cb) {
  if (window.YT && window.YT.Player) { cb(); return; }
  Music._cbs = Music._cbs || [];
  Music._cbs.push(cb);
  if (Music.ytLoading) return;
  Music.ytLoading = true;
  const prev = window.onYouTubeIframeAPIReady;
  window.onYouTubeIframeAPIReady = function () {
    if (typeof prev === 'function') prev();
    (Music._cbs || []).forEach(function (f) { try { f(); } catch (e) { console.error(e); } });
    Music._cbs = [];
  };
  const tag = document.createElement('script');
  tag.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(tag);
}

function musicDestroyPlayer() {
  try { if (Music.player && Music.player.destroy) Music.player.destroy(); } catch (e) {}
  Music.player = null; Music.ready = false; Music.playing = false;
  const old = document.getElementById('ytMusicWrap');
  if (old) old.remove();
}

function musicCreatePlayer() {
  const p = Music.parsed;
  if (!p) return;
  const wrap = document.createElement('div');
  wrap.id = 'ytMusicWrap';
  // Pemutar resmi YouTube tetap dirender (tidak diblok / tidak dimanipulasi), hanya tidak terlihat.
  wrap.setAttribute('style', 'position:fixed;bottom:0;left:0;width:200px;height:200px;opacity:0.01;pointer-events:none;z-index:-1;overflow:hidden;');
  const host = document.createElement('div');
  host.id = 'ytMusicHost';
  wrap.appendChild(host);
  document.body.appendChild(wrap);
  const vars = { autoplay: 0, controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, loop: 1, modestbranding: 1 };
  const opts = { width: '200', height: '200', playerVars: vars, events: { onReady: musicOnReady, onStateChange: musicOnState } };
  if (p.list) { vars.listType = 'playlist'; vars.list = p.list; } else { opts.videoId = p.video; vars.playlist = p.video; }
  Music.player = new YT.Player('ytMusicHost', opts);
}

function musicOnReady() {
  Music.ready = true;
  try {
    const ifr = Music.player.getIframe && Music.player.getIframe();
    if (ifr) ifr.setAttribute('allow', 'autoplay; encrypted-media');
    Music.player.setVolume(Music.volume);
    if (Music.player.setLoop) Music.player.setLoop(true);
    if (musicIsMutedPref()) Music.player.mute(); else Music.player.unMute();
  } catch (e) {}
  if (Music.wantPlay) musicPlay();
  musicRenderUi();
}

function musicOnState(ev) {
  if (!window.YT) return;
  if (ev.data === YT.PlayerState.PLAYING) { Music.playing = true; Music.started = true; musicDropGestureListeners(); }
  else if (ev.data === YT.PlayerState.PAUSED) { Music.playing = false; }
  else if (ev.data === YT.PlayerState.ENDED) { try { Music.player.playVideo(); } catch (e) {} }
  musicRenderUi();
}

function musicPlay() {
  Music.wantPlay = true;
  if (Music.ready && Music.player && AppState.currentView === 'public') { try { Music.player.playVideo(); } catch (e) {} }
}
function musicPause() {
  try { if (Music.ready && Music.player) Music.player.pauseVideo(); } catch (e) {}
  Music.playing = false; musicRenderUi();
}

function musicToggle() {
  if (!Music.player || !Music.ready) { Music.wantPlay = true; return; }
  if (!Music.playing) {
    Store.set('sdit_music_muted', '0');
    try { Music.player.unMute(); } catch (e) {}
    musicPlay();
    return;
  }
  if (musicIsMutedPref()) { Store.set('sdit_music_muted', '0'); try { Music.player.unMute(); } catch (e) {} }
  else { Store.set('sdit_music_muted', '1'); try { Music.player.mute(); } catch (e) {} }
  musicRenderUi();
}

function musicGesture() { if (AppState.currentView === 'public' && Music.parsed) musicPlay(); }
function musicDropGestureListeners() {
  ['pointerdown', 'keydown', 'touchend'].forEach(function (t) { document.removeEventListener(t, musicGesture, true); });
}

function musicApplyConfig() {
  musicBuildFab();
  const cfg = musicCfg();
  const key = cfg.parsed ? JSON.stringify(cfg.parsed) : '';
  Music.volume = cfg.volume;
  if (key === Music.key) {
    try { if (Music.ready && Music.player) Music.player.setVolume(Music.volume); } catch (e) {}
    musicRenderUi();
    return;
  }
  Music.key = key;
  Music.parsed = cfg.parsed;
  musicDestroyPlayer();
  musicDropGestureListeners();
  if (!Music.parsed) { musicRenderUi(); return; }
  ['pointerdown', 'keydown', 'touchend'].forEach(function (t) { document.addEventListener(t, musicGesture, true); });
  Music.wantPlay = true; // coba putar otomatis; jika diblok browser, mulai pada ketukan pertama
  musicLoadApi(musicCreatePlayer);
  musicRenderUi();
  clearTimeout(Music.hintTimer);
  Music.hintTimer = setTimeout(function () { const h = document.getElementById('musicHint'); if (h && !Music.playing) h.style.display = 'none'; }, 15000);
}

// ── Panel musik khusus Super Admin (ditambahkan ke Super Admin Panel) ──
function renderMusicPanelInto(el) {
  const c = AppState.config || {};
  const on = String(c.musicEnabled).toLowerCase() === 'true';
  const html = `
    <div class="card-surface card-pad mb-4" id="musicAdminCard">
      <h5 class="fw-bold"><i class="bi bi-music-note-beamed text-primary-brand"></i> Musik Latar Landing Page</h5>
      <p class="text-muted small">Tempel link video atau playlist YouTube. Hanya suaranya yang diputar di halaman publik; pengunjung dapat membisukannya kapan saja.</p>
      <div class="form-field-group"><label>Link YouTube (video atau playlist)</label>
        <input class="form-control" id="musicUrlInput" placeholder="https://www.youtube.com/watch?v=..." value="${escAttr(c.musicUrl || '')}"></div>
      <div class="row">
        <div class="col-md-6 form-field-group"><label>Volume awal: <span id="musicVolLabel">${Number(c.musicVolume) || 40}</span>%</label>
          <input type="range" class="form-range" id="musicVolInput" min="0" max="100" value="${Number(c.musicVolume) || 40}" oninput="document.getElementById('musicVolLabel').textContent=this.value"></div>
        <div class="col-md-6 form-field-group"><label>Status</label>
          <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="musicEnabledInput" ${on ? 'checked' : ''}><label class="form-check-label" for="musicEnabledInput">Aktifkan musik latar</label></div></div>
      </div>
      <div class="d-flex gap-2 flex-wrap">
        <button class="btn btn-primary-brand" onclick="saveMusicSettingsUI()"><i class="bi bi-save"></i> Simpan</button>
        <button class="btn btn-outline-secondary" onclick="testMusicLink()"><i class="bi bi-play-circle"></i> Uji Putar</button>
      </div>
      <p class="small text-muted mt-3 mb-0">Catatan: musik berjalan lewat pemutar resmi YouTube sehingga iklan (jika ada) tidak diblok atau dimanipulasi. Pilih video yang mengizinkan penyematan (embed).</p>
    </div>`;
  el.insertAdjacentHTML('afterbegin', html);
}

function saveMusicSettingsUI() {
  const url = document.getElementById('musicUrlInput').value.trim();
  if (url && !ytParse(url)) { showToast('Peringatan', 'Link YouTube tidak dikenali.', 'warning'); return; }
  const payload = { url: url, enabled: document.getElementById('musicEnabledInput').checked, volume: Number(document.getElementById('musicVolInput').value) };
  google.script.run
    .withSuccessHandler(function (res) {
      if (res && res.success) {
        AppState.config.musicUrl = payload.url;
        AppState.config.musicEnabled = payload.enabled ? 'true' : 'false';
        AppState.config.musicVolume = String(payload.volume);
        showToast('Berhasil', res.message, 'success');
      } else showToast('Gagal', (res && res.message) || 'Gagal menyimpan', 'danger');
    })
    .withFailureHandler(function (err) { showToast('Error', err.message, 'danger'); })
    .saveMusicSettings(AppState.token, payload);
}

function testMusicLink() {
  const url = document.getElementById('musicUrlInput').value.trim();
  const parsed = ytParse(url);
  if (!parsed) { showToast('Peringatan', 'Link YouTube tidak dikenali.', 'warning'); return; }
  const prev = { url: AppState.config.musicUrl, en: AppState.config.musicEnabled, vol: AppState.config.musicVolume };
  AppState.config.musicUrl = url; AppState.config.musicEnabled = 'true';
  AppState.config.musicVolume = document.getElementById('musicVolInput').value;
  Store.set('sdit_music_muted', '0');
  const origView = AppState.currentView;
  AppState.currentView = 'public'; // izinkan putar sementara untuk uji
  musicApplyConfig();
  Music.wantPlay = true;
  setTimeout(function () { try { Music.player && Music.player.playVideo(); } catch (e) {} }, 800);
  AppState.currentView = origView;
  showToast('Uji putar', 'Memutar contoh musik. Jika tidak terdengar, klik tombol lagi atau cek izin penyematan video.', 'light');
  setTimeout(function () { AppState.config.musicUrl = prev.url; AppState.config.musicEnabled = prev.en; AppState.config.musicVolume = prev.vol; }, 100);
}

// ── Sambungkan ke alur yang sudah ada (tanpa mengubah fungsi aslinya) ──
(function () {
  const _applyBranding = applyBrandingToDom;
  applyBrandingToDom = function () { _applyBranding(); try { musicApplyConfig(); } catch (e) { console.error(e); } };

  const _showAdmin = showAdminRoot;
  showAdminRoot = function () { _showAdmin(); musicPause(); musicRenderUi(); butterflyVisibility(); };

  const _showPublic = showPublicRoot;
  showPublicRoot = function () { _showPublic(); musicRenderUi(); butterflyVisibility(); if (Music.started && Music.parsed) musicPlay(); };

  const _superPanel = renderSuperAdminPanel;
  renderSuperAdminPanel = function () { _superPanel(); renderMusicPanelInto(document.getElementById('adminContent')); };
})();

// ── (3) Kupu-kupu interaktif ──
const Butterfly = { el: null, x: 0, y: 0, tx: 0, ty: 0, angle: 0, t: 0, still: 0, started: false };

function butterflyBuild() {
  const NS = 'http://www.w3.org/2000/svg';
  const box = document.createElement('div');
  box.id = 'butterfly';
  box.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64'); svg.setAttribute('width', '44'); svg.setAttribute('height', '44');
  function path(parent, d, fill) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('fill', fill); parent.appendChild(p); }
  function wing(mirror) {
    const outer = document.createElementNS(NS, 'g');
    if (mirror) outer.setAttribute('transform', 'translate(64,0) scale(-1,1)');
    const inner = document.createElementNS(NS, 'g');
    inner.setAttribute('class', 'bf-wing');
    path(inner, 'M31 30 C 16 4, 1 10, 4 28 C 6 40, 20 44, 31 34 Z', '#f8bb00');
    path(inner, 'M31 36 C 18 38, 9 52, 19 58 C 27 61, 31 47, 31 38 Z', '#1b5e20');
    path(inner, 'M17 20 a4 4 0 1 0 0.1 0 Z', '#ffffff');
    outer.appendChild(inner);
    svg.appendChild(outer);
  }
  wing(false); wing(true);
  const body = document.createElementNS(NS, 'ellipse');
  body.setAttribute('cx', '32'); body.setAttribute('cy', '34'); body.setAttribute('rx', '2.4'); body.setAttribute('ry', '13'); body.setAttribute('fill', '#2d322c');
  svg.appendChild(body);
  const ant = document.createElementNS(NS, 'path');
  ant.setAttribute('d', 'M31 22 Q 27 12 22 9 M33 22 Q 37 12 42 9'); ant.setAttribute('stroke', '#2d322c'); ant.setAttribute('stroke-width', '1.6'); ant.setAttribute('fill', 'none'); ant.setAttribute('stroke-linecap', 'round');
  svg.appendChild(ant);
  box.appendChild(svg);
  document.body.appendChild(box);
  Butterfly.el = box;
}

function butterflyVisibility() {
  if (!Butterfly.el) return;
  Butterfly.el.classList.toggle('on', AppState.currentView === 'public');
}

function butterflyInit() {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  butterflyBuild();
  Butterfly.x = Butterfly.tx = window.innerWidth * 0.75;
  Butterfly.y = Butterfly.ty = 140;
  document.addEventListener('pointermove', function (e) { Butterfly.tx = e.clientX + 10; Butterfly.ty = e.clientY - 6; }, { passive: true });
  document.addEventListener('pointerdown', function (e) { Butterfly.tx = e.clientX + 10; Butterfly.ty = e.clientY - 6; }, { passive: true });
  butterflyVisibility();
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(50, now - last); last = now;
    Butterfly.t += dt;
    if (AppState.currentView === 'public') {
      const dx = Butterfly.tx - Butterfly.x, dy = Butterfly.ty - Butterfly.y;
      const dist = Math.hypot(dx, dy);
      const k = 1 - Math.pow(0.0015, dt / 1000); // easing berbasis waktu
      Butterfly.x += dx * k; Butterfly.y += dy * k;
      const moving = dist > 6;
      Butterfly.still = moving ? 0 : Butterfly.still + dt;
      const amp = Math.min(dist / 5, 14);
      const wx = Math.sin(Butterfly.t / 140) * amp, wy = Math.cos(Butterfly.t / 170) * amp * 0.8;
      const bob = Butterfly.still > 400 ? Math.sin(Butterfly.t / 500) * 2 : 0;
      const targetAngle = moving ? (Math.atan2(dy, dx) * 180 / Math.PI + 90) : 0;
      let da = targetAngle - Butterfly.angle; while (da > 180) da -= 360; while (da < -180) da += 360;
      Butterfly.angle += da * Math.min(1, dt / 160);
      Butterfly.el.classList.toggle('resting', Butterfly.still > 400);
      Butterfly.el.style.transform = 'translate3d(' + (Butterfly.x + wx - 22) + 'px,' + (Butterfly.y + wy + bob - 22) + 'px,0) rotate(' + Butterfly.angle + 'deg)';
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
butterflyInit();
// bila konfigurasi sudah termuat sebelum blok ini jalan, terapkan musik sekarang
if (AppState.config && AppState.config.musicUrl) { try { musicApplyConfig(); } catch (e) {} }

/* ============================================================
   UPGRADE — Desain & Konten Situs (khusus Super Admin)
   1) Atur layout Beranda & Profil (urutan + tampil/sembunyi)
   2) Ubah kata/kalimat Hero, Visi, Misi, Sejarah, Statistik, judul bagian
   3) Atur ukuran gambar publik (rasio, pas gambar, lebar)
   4) Kelola Program Unggulan, Data Guru, Data Siswa (ringkasan per kelas)
   Ditambahkan tanpa mengubah kode yang sudah ada.
   ============================================================ */

const LAYOUT_DEFAULT = {
  beranda: [
    { id: 'hero', show: true }, { id: 'statistik', show: true }, { id: 'visimisi', show: true },
    { id: 'program', show: false }, { id: 'berita', show: true }, { id: 'guru', show: false }, { id: 'cta', show: true }
  ],
  profil: [
    { id: 'header', show: true }, { id: 'sejarah', show: true }, { id: 'visimisi', show: true },
    { id: 'program', show: false }, { id: 'fasilitas', show: true }, { id: 'guru', show: false }, { id: 'siswa', show: false }
  ]
};
const LAYOUT_LABEL = {
  hero: 'Hero (banner utama)', statistik: 'Statistik (siswa / akreditasi / guru)', visimisi: 'Visi & Misi',
  program: 'Program Unggulan', berita: 'Berita & Kegiatan', guru: 'Guru & Tenaga Pendidik', cta: 'Ajakan Bergabung (CTA)',
  header: 'Judul Halaman', sejarah: 'Sejarah Sekolah', fasilitas: 'Fasilitas Sekolah', siswa: 'Data Siswa (ringkasan per kelas)'
};
const IMG_SLOTS = {
  hero:      { label: 'Foto Hero Beranda',        sel: '#publicContent .hero-image-wrap', ratio: '4/3' },
  profil:    { label: 'Foto Profil / Sejarah',    sel: '#publicContent .col-lg-6 > div[style*=overflow]', ratio: '16/10' },
  berita:    { label: 'Thumbnail Berita',         sel: '#publicContent .news-card', ratio: '19/9' },
  detail:    { label: 'Gambar Detail Berita',     sel: '#publicContent section.section-pad > div.mb-4[style*=overflow]', ratio: '19/9' },
  album:     { label: 'Sampul Album Galeri',      sel: '#publicContent .gallery-album-card', ratio: '19/9' },
  foto:      { label: 'Foto di dalam Album',      sel: '#publicContent #galeriItemGrid .photo-card', ratio: '19/9' },
  fasilitas: { label: 'Foto Fasilitas',           sel: '#publicContent .card-surface.text-center', ratio: '19/9' },
  program:   { label: 'Gambar Program Unggulan',  sel: '#publicContent .program-card', ratio: '19/9' },
  guru:      { label: 'Foto Guru',                sel: '#publicContent .guru-card', ratio: '3/4' }
};
const RATIO_OPTIONS = ['19/9', '16/9', '16/10', '3/2', '4/3', '1/1', '3/4', '9/16'];

function getLayout(page) {
  const def = LAYOUT_DEFAULT[page];
  let saved = null;
  try { saved = JSON.parse((AppState.config || {})[page === 'beranda' ? 'layoutBeranda' : 'layoutProfil'] || 'null'); } catch (e) { saved = null; }
  if (!Array.isArray(saved)) return def.map(function (x) { return Object.assign({}, x); });
  const known = {};
  def.forEach(function (d) { known[d.id] = true; });
  const out = [];
  saved.forEach(function (s) { if (s && known[s.id] && !out.some(function (o) { return o.id === s.id; })) out.push({ id: s.id, show: s.show !== false }); });
  def.forEach(function (d) { if (!out.some(function (o) { return o.id === d.id; })) out.push(Object.assign({}, d)); });
  return out;
}

// ── Data publik tambahan (Program, Guru, Siswa) ──
function loadSiteContent(cb) {
  if (AppState.siteContent) { cb && cb(); return; }
  google.script.run
    .withSuccessHandler(function (res) {
      AppState.siteContent = (res && res.success && res.data) ? res.data : { program: [], guru: [], siswa: [] };
      cb && cb();
    })
    .withFailureHandler(function () { AppState.siteContent = { program: [], guru: [], siswa: [] }; cb && cb(); })
    .getSiteContent();
}

function layoutNeedsData(page) {
  return getLayout(page).some(function (s) { return s.show && (s.id === 'program' || s.id === 'guru' || s.id === 'siswa'); });
}

function buildContentSection(kind, page) {
  const c = AppState.config || {};
  const data = AppState.siteContent || { program: [], guru: [], siswa: [] };
  const titles = { program: c.judulProgram || 'Program Unggulan', guru: c.judulGuru || 'Guru & Tenaga Pendidik', siswa: c.judulSiswa || 'Data Siswa' };
  let inner = '';
  if (kind === 'program') {
    inner = data.program.length ? data.program.map(function (p) {
      return `<div class="col-md-4"><div class="card-surface program-card h-100">${mediaBox(p.GambarUrl, p.Judul, 800, '19/9')}
        <div class="card-pad"><h6 class="fw-bold">${escAttr(p.Judul)}</h6><p class="text-muted small mb-0" style="white-space:pre-line;">${escAttr(p.Deskripsi)}</p></div></div></div>`;
    }).join('') : '<p class="text-muted">Belum ada data program.</p>';
    inner = '<div class="row g-3">' + inner + '</div>';
  } else if (kind === 'guru') {
    inner = data.guru.length ? data.guru.map(function (g) {
      return `<div class="col-6 col-md-3"><div class="card-surface guru-card h-100">${mediaBox(g.FotoUrl, g.Nama, 500, '3/4')}
        <div class="guru-info"><div class="fw-bold">${escAttr(g.Nama)}</div><div class="small text-muted">${escAttr(g.Jabatan)}</div></div></div></div>`;
    }).join('') : '<p class="text-muted">Belum ada data guru.</p>';
    inner = '<div class="row g-3">' + inner + '</div>';
  } else {
    let tl = 0, tp = 0;
    const rows = data.siswa.map(function (s) {
      const l = Number(s.JumlahLaki) || 0, p = Number(s.JumlahPerempuan) || 0; tl += l; tp += p;
      return `<tr><td class="fw-semibold">${escAttr(s.Kelas)}</td><td>${l}</td><td>${p}</td><td class="fw-bold">${l + p}</td><td class="text-muted small">${escAttr(s.Keterangan)}</td></tr>`;
    }).join('');
    inner = data.siswa.length
      ? `<div class="card-surface table-responsive"><table class="table mb-0"><thead><tr><th>Kelas</th><th>Laki-laki</th><th>Perempuan</th><th>Jumlah</th><th>Keterangan</th></tr></thead><tbody>${rows}
         <tr class="fw-bold"><td>Total</td><td>${tl}</td><td>${tp}</td><td>${tl + tp}</td><td></td></tr></tbody></table></div>`
      : '<p class="text-muted">Belum ada data siswa.</p>';
  }
  const box = document.createElement('div');
  if (page === 'beranda') {
    box.innerHTML = `<section class="section-pad"><h2 class="section-title">${escAttr(titles[kind])}</h2><div class="mt-3">${inner}</div></section>`;
    return box.firstElementChild;
  }
  box.innerHTML = `<div class="sec-block"><h4 class="text-center mb-3">${escAttr(titles[kind])}</h4>${inner}</div>`;
  return box.firstElementChild;
}

function wrapContained(el) {
  const w = document.createElement('div');
  w.className = 'sec-wrap';
  w.setAttribute('style', 'max-width:1280px;margin:0 auto;padding:0 24px;');
  w.appendChild(el);
  return w;
}

function applyLayout(page) {
  const root = document.getElementById('publicContent');
  const L = getLayout(page);
  const c = AppState.config || {};
  if (page === 'beranda') {
    const hero = root.querySelector('.hero-section');
    const stats = root.querySelector('.stats-bar');
    const wrap = Array.from(root.children).filter(function (ch) { return ch !== hero && ch !== stats; })[0];
    const secs = wrap ? Array.from(wrap.children).filter(function (ch) { return ch.tagName === 'SECTION'; }) : [];
    if (!hero || !stats || secs.length !== 3) return; // struktur tak dikenali: biarkan apa adanya
    const h2a = secs[0].querySelector('h2.section-title'); if (h2a && c.judulVisiMisi) h2a.textContent = c.judulVisiMisi;
    const h2b = secs[1].querySelector('h2.section-title'); if (h2b && c.judulBerita) h2b.textContent = c.judulBerita;
    const parts = { hero: hero, statistik: stats, visimisi: wrapContained(secs[0]), berita: wrapContained(secs[1]), cta: wrapContained(secs[2]) };
    if (L.some(function (s) { return s.show && s.id === 'program'; })) parts.program = wrapContained(buildContentSection('program', 'beranda'));
    if (L.some(function (s) { return s.show && s.id === 'guru'; })) parts.guru = wrapContained(buildContentSection('guru', 'beranda'));
    while (root.firstChild) root.removeChild(root.firstChild);
    L.forEach(function (s) { if (s.show && parts[s.id]) root.appendChild(parts[s.id]); });
    return;
  }
  const sec = root.querySelector(':scope > section.section-pad');
  if (!sec) return;
  const kids = Array.from(sec.children);
  if (kids.length !== 6) return;
  function block(nodes) { const d = document.createElement('div'); d.className = 'sec-block'; nodes.forEach(function (n) { d.appendChild(n); }); return d; }
  const parts2 = { header: block([kids[0], kids[1]]), sejarah: block([kids[2]]), visimisi: block([kids[3]]), fasilitas: block([kids[4], kids[5]]) };
  ['program', 'guru', 'siswa'].forEach(function (id) {
    if (L.some(function (s) { return s.show && s.id === id; })) parts2[id] = buildContentSection(id, 'profil');
  });
  while (sec.firstChild) sec.removeChild(sec.firstChild);
  L.forEach(function (s) { if (s.show && parts2[s.id]) sec.appendChild(parts2[s.id]); });
}

function applyImageStyles() {
  let st = {};
  try { st = JSON.parse((AppState.config || {}).imgStyle || '{}') || {}; } catch (e) { st = {}; }
  let css = '';
  Object.keys(IMG_SLOTS).forEach(function (key) {
    const o = st[key]; if (!o) return;
    const decl = [];
    if (o.ratio && /^[0-9]{1,2}[/][0-9]{1,2}$/.test(o.ratio)) decl.push('aspect-ratio:' + o.ratio + ' !important');
    if (o.fit === 'cover' || o.fit === 'contain') decl.push('object-fit:' + o.fit + ' !important');
    const w = Number(o.w);
    if (w >= 30 && w < 100) decl.push('width:' + w + '% !important;margin-left:auto !important;margin-right:auto !important');
    if (!decl.length) return;
    const sel = IMG_SLOTS[key].sel;
    css += sel + ' .media-img,' + sel + ' .media-ph{' + decl.join(';') + '}\n';
  });
  let tag = document.getElementById('imgStyleDyn');
  if (!tag) { tag = document.createElement('style'); tag.id = 'imgStyleDyn'; document.head.appendChild(tag); }
  tag.textContent = css;
}

// ── Panel Super Admin: Desain & Konten Situs ──
const Desain = { tab: 'layout', layout: { beranda: [], profil: [] }, img: {}, items: {} };

function renderDesainPanel() {
  const tabs = [['layout', 'Layout Halaman'], ['teks', 'Teks & Visi-Misi'], ['gambar', 'Ukuran Gambar'], ['Program', 'Program'], ['Guru', 'Data Guru'], ['SiswaStat', 'Data Siswa']];
  document.getElementById('adminContent').innerHTML = `
    <div class="section-header-admin">
      <div><h3 class="fw-bold mb-0">Desain & Konten Situs</h3><small class="text-muted">Khusus Super Admin</small></div>
      <button class="btn btn-outline-secondary" onclick="desainPreview()"><i class="bi bi-eye"></i> Lihat Hasil di Situs</button>
    </div>
    <div class="d-flex flex-wrap gap-2 mb-3" id="desainTabs">${tabs.map(function (t) { return `<button class="desain-tab" data-tab="${t[0]}" onclick="desainTab('${t[0]}')">${t[1]}</button>`; }).join('')}</div>
    <div id="desainBody"></div>`;
  desainTab(Desain.tab || 'layout');
}

function desainPreview() {
  showPublicRoot();
  navigateTo('beranda');
}

function desainTab(name) {
  Desain.tab = name;
  document.querySelectorAll('#desainTabs .desain-tab').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === name); });
  if (name === 'layout') desainRenderLayout();
  else if (name === 'teks') desainRenderTeks();
  else if (name === 'gambar') desainRenderGambar();
  else desainRenderContent(name);
}

function desainSave(payload, okMsg) {
  google.script.run
    .withSuccessHandler(function (res) {
      if (res && res.success) {
        Object.assign(AppState.config, payload);
        applyImageStyles();
        refreshPublicData();
        showToast('Berhasil', okMsg || res.message, 'success');
      } else showToast('Gagal', (res && res.message) || 'Gagal menyimpan', 'danger');
    })
    .withFailureHandler(function (err) { showToast('Error', err.message, 'danger'); })
    .saveSiteDesign(AppState.token, payload);
}

// — Tab Layout —
function desainRenderLayout() {
  Desain.layout = { beranda: getLayout('beranda'), profil: getLayout('profil') };
  document.getElementById('desainBody').innerHTML = `
    <div class="row g-3">
      <div class="col-lg-6"><div class="card-surface card-pad"><h6 class="fw-bold">Halaman Beranda</h6><p class="text-muted small">Atur urutan dengan tombol panah, lalu tampilkan atau sembunyikan tiap bagian.</p><div id="layoutList_beranda"></div></div></div>
      <div class="col-lg-6"><div class="card-surface card-pad"><h6 class="fw-bold">Halaman Profil Sekolah</h6><p class="text-muted small">Bagian Program, Guru, dan Siswa baru tampil jika diaktifkan dan datanya sudah diisi.</p><div id="layoutList_profil"></div></div></div>
    </div>
    <div class="d-flex gap-2 mt-3">
      <button class="btn btn-primary-brand" onclick="desainSaveLayout()"><i class="bi bi-save"></i> Simpan Layout</button>
      <button class="btn btn-outline-secondary" onclick="desainResetLayout()">Kembalikan ke Bawaan</button>
    </div>`;
  desainDrawList('beranda'); desainDrawList('profil');
}
function desainDrawList(page) {
  const list = Desain.layout[page];
  document.getElementById('layoutList_' + page).innerHTML = list.map(function (s, i) {
    return `<div class="layout-row ${s.show ? '' : 'off'}">
      <span class="grow">${escAttr(LAYOUT_LABEL[s.id] || s.id)}</span>
      <button class="btn btn-sm btn-outline-secondary" ${i === 0 ? 'disabled' : ''} onclick="desainMove('${page}',${i},-1)"><i class="bi bi-arrow-up"></i></button>
      <button class="btn btn-sm btn-outline-secondary" ${i === list.length - 1 ? 'disabled' : ''} onclick="desainMove('${page}',${i},1)"><i class="bi bi-arrow-down"></i></button>
      <div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" ${s.show ? 'checked' : ''} onchange="desainToggle('${page}',${i},this.checked)"></div>
    </div>`;
  }).join('');
}
function desainMove(page, i, dir) {
  const list = Desain.layout[page], j = i + dir;
  if (j < 0 || j >= list.length) return;
  const t = list[i]; list[i] = list[j]; list[j] = t;
  desainDrawList(page);
}
function desainToggle(page, i, on) { Desain.layout[page][i].show = !!on; desainDrawList(page); }
function desainResetLayout() {
  Desain.layout = { beranda: LAYOUT_DEFAULT.beranda.map(function (x) { return Object.assign({}, x); }), profil: LAYOUT_DEFAULT.profil.map(function (x) { return Object.assign({}, x); }) };
  desainDrawList('beranda'); desainDrawList('profil');
  showToast('Info', 'Layout dikembalikan ke bawaan. Klik Simpan Layout untuk menerapkan.', 'light');
}
function desainSaveLayout() {
  desainSave({ layoutBeranda: JSON.stringify(Desain.layout.beranda), layoutProfil: JSON.stringify(Desain.layout.profil) }, 'Layout tersimpan.');
}

// — Tab Teks —
function desainRenderTeks() {
  const c = AppState.config || {};
  const misi = String(c.misi || '').split('|').join('\n');
  function f(id, label, val, rows) {
    return rows
      ? `<div class="form-field-group"><label>${label}</label><textarea class="form-control" id="${id}" rows="${rows}">${escAttr(val)}</textarea></div>`
      : `<div class="form-field-group"><label>${label}</label><input class="form-control" id="${id}" value="${escAttr(val)}"></div>`;
  }
  document.getElementById('desainBody').innerHTML = `
    <div class="card-surface card-pad" style="max-width:860px;">
      <h6 class="fw-bold">Beranda</h6>
      ${f('tHeroTitle', 'Judul Hero', c.heroTitle, 0)}
      ${f('tHeroSub', 'Kalimat Hero', c.heroSubtitle, 3)}
      <div class="row">
        <div class="col-md-4">${f('tStatSiswa', 'Statistik: Siswa Aktif', c.statSiswa, 0)}</div>
        <div class="col-md-4">${f('tStatAkre', 'Statistik: Akreditasi', c.statAkreditasi, 0)}</div>
        <div class="col-md-4">${f('tStatGuru', 'Statistik: Guru', c.statGuru, 0)}</div>
      </div>
      <hr><h6 class="fw-bold">Visi & Misi</h6>
      ${f('tVisi', 'Visi', c.visi, 3)}
      ${f('tMisi', 'Misi (satu poin per baris)', misi, 6)}
      ${f('tSejarah', 'Sejarah Sekolah (halaman Profil)', c.sejarah, 5)}
      <hr><h6 class="fw-bold">Judul Bagian (opsional, kosongkan untuk bawaan)</h6>
      <div class="row">
        <div class="col-md-6">${f('tJVisi', 'Judul Visi & Misi (Beranda)', c.judulVisiMisi, 0)}</div>
        <div class="col-md-6">${f('tJBerita', 'Judul Berita (Beranda)', c.judulBerita, 0)}</div>
        <div class="col-md-4">${f('tJProgram', 'Judul Program', c.judulProgram, 0)}</div>
        <div class="col-md-4">${f('tJGuru', 'Judul Guru', c.judulGuru, 0)}</div>
        <div class="col-md-4">${f('tJSiswa', 'Judul Data Siswa', c.judulSiswa, 0)}</div>
      </div>
      <button class="btn btn-primary-brand" onclick="desainSaveTeks()"><i class="bi bi-save"></i> Simpan Teks</button>
    </div>`;
}
function desainSaveTeks() {
  const v = function (id) { return document.getElementById(id).value; };
  const misi = v('tMisi').split('\n').map(function (x) { return x.split('|').join(' ').trim(); }).filter(Boolean).join('|');
  desainSave({
    heroTitle: v('tHeroTitle'), heroSubtitle: v('tHeroSub'), statSiswa: v('tStatSiswa'), statAkreditasi: v('tStatAkre'), statGuru: v('tStatGuru'),
    visi: v('tVisi'), misi: misi, sejarah: v('tSejarah'),
    judulVisiMisi: v('tJVisi'), judulBerita: v('tJBerita'), judulProgram: v('tJProgram'), judulGuru: v('tJGuru'), judulSiswa: v('tJSiswa')
  }, 'Teks tersimpan.');
}

// — Tab Ukuran Gambar —
function desainRenderGambar() {
  let st = {};
  try { st = JSON.parse((AppState.config || {}).imgStyle || '{}') || {}; } catch (e) { st = {}; }
  Desain.img = st;
  const rows = Object.keys(IMG_SLOTS).map(function (k) {
    const s = IMG_SLOTS[k], o = st[k] || {};
    const ratioOpts = ['<option value="">(bawaan ' + s.ratio.replace('/', ':') + ')</option>'].concat(RATIO_OPTIONS.map(function (r) { return `<option value="${r}" ${o.ratio === r ? 'selected' : ''}>${r.replace('/', ':')}</option>`; })).join('');
    const fitOpts = [['', '(bawaan)'], ['cover', 'Penuhi bingkai (potong)'], ['contain', 'Tampil utuh (tanpa potong)']].map(function (x) { return `<option value="${x[0]}" ${(o.fit || '') === x[0] ? 'selected' : ''}>${x[1]}</option>`; }).join('');
    const wOpts = [['', 'Lebar 100% (bawaan)'], ['90', 'Lebar 90%'], ['80', 'Lebar 80%'], ['70', 'Lebar 70%'], ['60', 'Lebar 60%'], ['50', 'Lebar 50%']].map(function (x) { return `<option value="${x[0]}" ${String(o.w || '') === x[0] ? 'selected' : ''}>${x[1]}</option>`; }).join('');
    return `<div class="img-slot-row">
      <div class="fw-bold">${s.label}</div>
      <div class="row g-2">
        <div class="col-md-4"><select class="form-select form-select-sm" onchange="desainImg('${k}','ratio',this.value)">${ratioOpts}</select></div>
        <div class="col-md-4"><select class="form-select form-select-sm" onchange="desainImg('${k}','fit',this.value)">${fitOpts}</select></div>
        <div class="col-md-4"><select class="form-select form-select-sm" onchange="desainImg('${k}','w',this.value)">${wOpts}</select></div>
      </div>
      <div id="imgPrev_${k}"></div>
    </div>`;
  }).join('');
  document.getElementById('desainBody').innerHTML = `
    <p class="text-muted">Atur bentuk dan ukuran tiap jenis gambar yang tampil di halaman publik. Pilihan "(bawaan)" memakai ukuran semula.</p>
    ${rows}
    <button class="btn btn-primary-brand" onclick="desainSaveGambar()"><i class="bi bi-save"></i> Simpan Ukuran Gambar</button>`;
  Object.keys(IMG_SLOTS).forEach(desainDrawImgPrev);
}
function desainImg(k, prop, val) {
  const o = Desain.img[k] || (Desain.img[k] = {});
  if (val === '') delete o[prop]; else o[prop] = (prop === 'w') ? Number(val) : val;
  if (!Object.keys(o).length) delete Desain.img[k];
  desainDrawImgPrev(k);
}
function desainDrawImgPrev(k) {
  const el = document.getElementById('imgPrev_' + k);
  if (!el) return;
  const o = Desain.img[k] || {};
  const c = AppState.config || {};
  const sample = c.heroImage || c.profilImage || '';
  el.innerHTML = '<div style="width:150px;margin:0 auto;">' + mediaBox(sample, '', 300, o.ratio || IMG_SLOTS[k].ratio) + '</div>';
  const im = el.querySelector('.media-img, .media-ph');
  if (im) { if (o.fit) im.style.objectFit = o.fit; if (o.w) { im.style.width = o.w + '%'; im.style.margin = '0 auto'; } }
}
function desainSaveGambar() {
  desainSave({ imgStyle: JSON.stringify(Desain.img) }, 'Ukuran gambar tersimpan.');
}

// — Tab Program / Guru / Siswa —
const CONTENT_DEFS = {
  Program:   { title: 'Program Unggulan', cols: [['Judul', 'Judul'], ['Urutan', 'Urutan']] },
  Guru:      { title: 'Guru & Tenaga Pendidik', cols: [['Nama', 'Nama'], ['Jabatan', 'Jabatan'], ['Urutan', 'Urutan']] },
  SiswaStat: { title: 'Data Siswa per Kelas', cols: [['Kelas', 'Kelas'], ['JumlahLaki', 'Laki-laki'], ['JumlahPerempuan', 'Perempuan'], ['Urutan', 'Urutan']] }
};
function isShown(v) { return v !== false && String(v).toUpperCase() !== 'FALSE'; }

function desainRenderContent(name) {
  const def = CONTENT_DEFS[name];
  document.getElementById('desainBody').innerHTML = `
    <div class="section-header-admin"><h5 class="fw-bold mb-0">${def.title}</h5>
      <button class="btn btn-primary-brand" onclick="desainEditItem('${name}',-1)"><i class="bi bi-plus-lg"></i> Tambah</button></div>
    ${name === 'SiswaStat' ? '<p class="text-muted small">Yang ditampilkan ke publik hanya jumlah siswa per kelas (ringkasan), bukan data pribadi masing-masing siswa.</p>' : ''}
    <div class="table-admin"><div class="table-responsive"><table>
      <thead><tr>${def.cols.map(function (c) { return '<th>' + c[1] + '</th>'; }).join('')}<th>Tampil</th><th></th></tr></thead>
      <tbody id="contentBody"><tr><td colspan="9" class="text-center text-muted py-3">Memuat...</td></tr></tbody>
    </table></div></div>`;
  google.script.run
    .withSuccessHandler(function (res) {
      if (!res || !res.success) { showToast('Error', (res && res.message) || 'Gagal memuat', 'danger'); return; }
      Desain.items[name] = res.data;
      document.getElementById('contentBody').innerHTML = res.data.length ? res.data.map(function (r, i) {
        return '<tr>' + def.cols.map(function (c) { return '<td>' + escAttr(r[c[0]]) + '</td>'; }).join('') +
          `<td><span class="status-badge ${isShown(r.Tampil) ? 'status-active' : 'status-inactive'}">${isShown(r.Tampil) ? 'Ya' : 'Tidak'}</span></td>
          <td class="text-end"><button class="btn btn-sm btn-outline-secondary" onclick="desainEditItem('${name}',${i})"><i class="bi bi-pencil"></i></button>
          <button class="btn btn-sm btn-outline-danger" onclick="desainDeleteItem('${name}',${i})"><i class="bi bi-trash"></i></button></td></tr>`;
      }).join('') : '<tr><td colspan="9" class="text-center text-muted py-3">Belum ada data.</td></tr>';
    })
    .withFailureHandler(function (err) { showToast('Error', err.message, 'danger'); })
    .getContentItems(AppState.token, name);
}

function contentFormBody(name, o) {
  const v = function (k) { return escAttr(o[k] == null ? '' : o[k]); };
  const shown = (o.ID === undefined) ? true : isShown(o.Tampil);
  const tail = `<div class="row"><div class="col-6 form-field-group"><label>Urutan</label><input type="number" class="form-control" id="cUrutan" value="${v('Urutan')}"></div>
    <div class="col-6 form-field-group"><label>Tampil di situs</label><div class="form-check form-switch mt-2"><input class="form-check-input" type="checkbox" id="cTampil" ${shown ? 'checked' : ''}></div></div></div>`;
  if (name === 'Program') {
    return `<div class="form-field-group"><label>Judul Program</label><input class="form-control" id="cJudul" value="${v('Judul')}"></div>
      <div class="form-field-group"><label>Deskripsi</label><textarea class="form-control" id="cDeskripsi" rows="4">${v('Deskripsi')}</textarea></div>
      <div class="form-field-group"><label>Gambar</label>${imageField('cGambar', o.GambarUrl, 'galeriFolderId')}</div>${tail}`;
  }
  if (name === 'Guru') {
    return `<div class="form-field-group"><label>Nama</label><input class="form-control" id="cNama" value="${v('Nama')}"></div>
      <div class="form-field-group"><label>Jabatan</label><input class="form-control" id="cJabatan" value="${v('Jabatan')}"></div>
      <div class="form-field-group"><label>Foto</label>${imageField('cFoto', o.FotoUrl, 'galeriFolderId')}</div>${tail}`;
  }
  return `<div class="form-field-group"><label>Kelas</label><input class="form-control" id="cKelas" value="${v('Kelas')}" placeholder="Contoh: Kelas 1A"></div>
    <div class="row"><div class="col-6 form-field-group"><label>Jumlah Laki-laki</label><input type="number" class="form-control" id="cL" value="${v('JumlahLaki')}"></div>
    <div class="col-6 form-field-group"><label>Jumlah Perempuan</label><input type="number" class="form-control" id="cP" value="${v('JumlahPerempuan')}"></div></div>
    <div class="form-field-group"><label>Keterangan (opsional)</label><input class="form-control" id="cKet" value="${v('Keterangan')}"></div>${tail}`;
}
function contentFormRead(name, o) {
  const g = function (id) { return document.getElementById(id).value; };
  const out = { ID: o.ID, Urutan: Number(g('cUrutan')) || 0, Tampil: document.getElementById('cTampil').checked };
  if (name === 'Program') { out.Judul = g('cJudul'); out.Deskripsi = g('cDeskripsi'); out.GambarUrl = g('cGambar'); }
  else if (name === 'Guru') { out.Nama = g('cNama'); out.Jabatan = g('cJabatan'); out.FotoUrl = g('cFoto'); }
  else { out.Kelas = g('cKelas'); out.JumlahLaki = Number(g('cL')) || 0; out.JumlahPerempuan = Number(g('cP')) || 0; out.Keterangan = g('cKet'); }
  return out;
}
function desainEditItem(name, idx) {
  const o = idx >= 0 ? (Desain.items[name] || [])[idx] || {} : {};
  openFormModal(idx >= 0 ? 'Edit ' + CONTENT_DEFS[name].title : 'Tambah ' + CONTENT_DEFS[name].title, contentFormBody(name, o), function (modal) {
    const payload = contentFormRead(name, o);
    google.script.run
      .withSuccessHandler(function (res) {
        modal.hide();
        if (res && res.success) { AppState.siteContent = null; showToast('Berhasil', res.message, 'success'); desainRenderContent(name); }
        else showToast('Gagal', (res && res.message) || 'Gagal menyimpan', 'danger');
      })
      .withFailureHandler(function (err) { showToast('Error', err.message, 'danger'); })
      .saveContentItem(AppState.token, name, payload);
  });
}
function desainDeleteItem(name, idx) {
  const o = (Desain.items[name] || [])[idx];
  if (!o) return;
  confirmDelete('Hapus data ini?', function () {
    google.script.run
      .withSuccessHandler(function (res) {
        if (res && res.success) { AppState.siteContent = null; showToast('Berhasil', res.message, 'success'); desainRenderContent(name); }
        else showToast('Gagal', (res && res.message) || 'Gagal menghapus', 'danger');
      })
      .withFailureHandler(function (err) { showToast('Error', err.message, 'danger'); })
      .deleteContentItem(AppState.token, name, o.ID);
  });
}

// ── Tombol "Kembali ke Panel Admin" saat Super Admin melihat situs publik ──
function backBarRender() {
  let b = document.getElementById('adminBackBar');
  if (!b) {
    b = document.createElement('button');
    b.id = 'adminBackBar'; b.type = 'button'; b.className = 'admin-back-bar';
    const ic = document.createElement('i'); ic.className = 'bi bi-arrow-left-circle-fill';
    b.appendChild(ic); b.appendChild(document.createTextNode(' Kembali ke Panel Admin'));
    b.onclick = function () { showAdminRoot(); navigateTo(AppState.currentAdminPage || 'dashboard'); };
    document.body.appendChild(b);
  }
  b.classList.toggle('show', AppState.currentView === 'public' && !!AppState.user);
}

// ── Sambungkan ke alur yang sudah ada (tanpa mengubah fungsi aslinya) ──
(function () {
  // menu & halaman baru khusus Super Admin
  ADMIN_MENU.push({ page: 'desain', label: 'Desain & Konten Situs', icon: 'bi-brush', roles: ['superadmin'] });
  ADMIN_PAGES.push('desain');

  const _rap = renderAdminPage;
  renderAdminPage = function (page, params) { if (page === 'desain') { renderDesainPanel(); return; } _rap(page, params); };

  const _rb = renderBeranda;
  renderBeranda = function () {
    _rb(); try { applyLayout('beranda'); } catch (e) { console.error(e); }
    if (layoutNeedsData('beranda') && !AppState.siteContent) {
      loadSiteContent(function () {
        if (AppState.currentView === 'public' && AppState.currentPublicPage === 'beranda') { _rb(); try { applyLayout('beranda'); } catch (e) { console.error(e); } }
      });
    }
  };

  const _rp = renderProfil;
  renderProfil = function () {
    _rp(); try { applyLayout('profil'); } catch (e) { console.error(e); }
    if (layoutNeedsData('profil') && !AppState.siteContent) {
      loadSiteContent(function () {
        if (AppState.currentView === 'public' && AppState.currentPublicPage === 'profil') { _rp(); try { applyLayout('profil'); } catch (e) { console.error(e); } }
      });
    }
  };

  const _ab = applyBrandingToDom;
  applyBrandingToDom = function () { _ab(); try { applyImageStyles(); } catch (e) { console.error(e); } };

  const _sa = showAdminRoot;
  showAdminRoot = function () { _sa(); backBarRender(); };
  const _sp = showPublicRoot;
  showPublicRoot = function () { _sp(); backBarRender(); };
})();
try { applyImageStyles(); } catch (e) { console.error(e); }


// ════════════════════════════════════════════════════════
// UPGRADE — (1) Super Admin ubah akun & password pengguna
//           (2) Admin ubah teks Visi, Misi & Program
// (ditambahkan di akhir; kode lama tidak diubah)
// ════════════════════════════════════════════════════════
(function () {
  const ROLE_OPTS = [['admin', 'Admin'], ['pmb', 'Tim PMB'], ['superadmin', 'Super Admin']];
  let usersCache = [];

  // ── Kelola Pengguna: tambah kolom Aksi (Ubah) khusus Super Admin ──
  renderAdminUsers = function () {
    const isSuper = AppState.user && AppState.user.role === 'superadmin';
    document.getElementById('adminContent').innerHTML = `
      <div class="section-header-admin">
        <h3 class="fw-bold mb-0">Kelola Pengguna</h3>
        <button class="btn btn-primary-brand" onclick="openUserForm()"><i class="bi bi-plus-lg"></i> Tambah Akun</button>
      </div>
      <div class="table-admin"><div class="table-responsive"><table>
        <thead><tr><th>Nama</th><th>Username</th><th>Role</th><th>Status</th>${isSuper ? '<th></th>' : ''}</tr></thead>
        <tbody id="usersBody"><tr><td colspan="5" class="text-center text-muted py-3">Memuat...</td></tr></tbody>
      </table></div></div>`;
    google.script.run
      .withSuccessHandler(res => {
        if (!res.success) { showToast('Error', res.message, 'danger'); return; }
        usersCache = res.data;
        document.getElementById('usersBody').innerHTML = res.data.map((u, i) => `
          <tr><td class="fw-semibold">${escAttr(u.Nama)}</td><td>${escAttr(u.Username)}</td><td>${roleLabel(u.Role)}</td>
          <td><span class="status-badge ${u.Aktif !== false ? 'status-active' : 'status-inactive'}">${u.Aktif !== false ? 'Aktif' : 'Nonaktif'}</span></td>
          ${isSuper ? `<td class="text-end"><button class="btn btn-sm btn-outline-secondary" onclick="openUserEditForm(${i})"><i class="bi bi-pencil"></i> Ubah</button></td>` : ''}</tr>`).join('');
      })
      .withFailureHandler(err => showToast('Error', err.message, 'danger'))
      .getUsers();
  };

  window.openUserEditForm = function (idx) {
    if (!AppState.user || AppState.user.role !== 'superadmin') return;
    const u = usersCache[idx]; if (!u) return;
    const body = `
      <div class="form-field-group"><label>Nama Lengkap</label><input class="form-control" id="ueNama" value="${escAttr(u.Nama)}"></div>
      <div class="form-field-group"><label>Username</label><input class="form-control" id="ueUsername" value="${escAttr(u.Username)}" autocomplete="off"></div>
      <div class="form-field-group"><label>Password Baru</label>
        <input type="password" class="form-control" id="uePassword" placeholder="Kosongkan jika tidak ingin mengganti" autocomplete="new-password">
        <small class="text-muted">Minimal 6 karakter.</small></div>
        ${u.ID !== AppState.user.userId ? `<div class="mb-3"><button type="button" class="btn btn-sm btn-outline-warning" id="ueResetBtn" data-uid="${escAttr(u.ID)}" data-uname="${escAttr(u.Username)}"><i class="bi bi-key"></i> Reset Password (buat sementara)</button></div>` : ''}
      <div class="row">
        <div class="col-md-6 form-field-group"><label>Role</label>
          <select class="form-select" id="ueRole">${ROLE_OPTS.map(r => `<option value="${r[0]}" ${u.Role === r[0] ? 'selected' : ''}>${r[1]}</option>`).join('')}</select></div>
        <div class="col-md-6 form-field-group"><label>Status Akun</label>
          <div class="form-check form-switch mt-2"><input class="form-check-input" type="checkbox" id="ueAktif" ${u.Aktif !== false ? 'checked' : ''}> <label class="form-check-label" for="ueAktif">Aktif (boleh login)</label></div></div>
      </div>`;
    openFormModal('Ubah Akun: ' + u.Username, body, function (modal) {
      const payload = {
        ID: u.ID,
        Nama: document.getElementById('ueNama').value,
        Username: document.getElementById('ueUsername').value,
        Password: document.getElementById('uePassword').value,
        Role: document.getElementById('ueRole').value,
        Aktif: document.getElementById('ueAktif').checked
      };
      google.script.run
        .withSuccessHandler(res => {
          if (res && res.success) {
            modal.hide();
            if (u.ID === AppState.user.userId) { AppState.user.nama = res.data.Nama; AppState.user.username = res.data.Username; applyAdminUserInfo_(); }
            showToast('Berhasil', res.message, 'success'); renderAdminUsers();
          } else showToast('Gagal', (res && res.message) || 'Gagal menyimpan', 'danger');
        })
        .withFailureHandler(err => showToast('Error', err.message, 'danger'))
        .updateUser(AppState.token, payload);
    });
  };

  function applyAdminUserInfo_() {
    document.getElementById('adminUserName').textContent = AppState.user.nama;
    document.getElementById('adminAvatarInitial').textContent = (AppState.user.nama || '?').charAt(0).toUpperCase();
  }

  // ── Halaman baru: Visi, Misi & Program (Admin & Super Admin) ──
  const K = { items: [] };

  window.renderAdminKonten = function () {
    document.getElementById('adminContent').innerHTML = `
      <div class="section-header-admin">
        <div><h3 class="fw-bold mb-0">Visi, Misi &amp; Program</h3><small class="text-muted">Ubah teks yang tampil di situs publik</small></div>
      </div>
      <div class="d-flex flex-wrap gap-2 mb-3" id="kontenTabs">
        <button class="desain-tab" data-tab="visimisi" onclick="kontenTab('visimisi')">Visi &amp; Misi</button>
        <button class="desain-tab" data-tab="program" onclick="kontenTab('program')">Program</button>
      </div>
      <div id="kontenBody"></div>`;
    kontenTab(K.tab || 'visimisi');
  };

  window.kontenTab = function (name) {
    K.tab = name;
    document.querySelectorAll('#kontenTabs .desain-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    if (name === 'visimisi') kontenRenderVisiMisi(); else kontenRenderProgram();
  };

  function kontenRenderVisiMisi() {
    const c = AppState.config || {};
    const misi = String(c.misi || '').split('|').join('\n');
    document.getElementById('kontenBody').innerHTML = `
      <div class="card-surface card-pad" style="max-width:860px;">
        <div class="form-field-group"><label>Visi</label><textarea class="form-control" id="kVisi" rows="4">${escAttr(c.visi)}</textarea></div>
        <div class="form-field-group"><label>Misi (satu poin per baris)</label><textarea class="form-control" id="kMisi" rows="7">${escAttr(misi)}</textarea></div>
        <button class="btn btn-primary-brand" id="kSaveVM" onclick="kontenSaveVisiMisi()"><i class="bi bi-save"></i> Simpan Visi &amp; Misi</button>
      </div>`;
  }

  window.kontenSaveVisiMisi = function () {
    const visi = document.getElementById('kVisi').value;
    const misi = document.getElementById('kMisi').value.split('\n').map(x => x.split('|').join(' ').trim()).filter(Boolean).join('|');
    const btn = document.getElementById('kSaveVM'); if (btn) btn.disabled = true;
    google.script.run
      .withSuccessHandler(res => {
        if (btn) btn.disabled = false;
        if (res && res.success) {
          AppState.config = Object.assign({}, AppState.config, { visi: visi, misi: misi });
          refreshPublicData();
          showToast('Berhasil', res.message, 'success');
        } else showToast('Gagal', (res && res.message) || 'Gagal menyimpan', 'danger');
      })
      .withFailureHandler(err => { if (btn) btn.disabled = false; showToast('Error', err.message, 'danger'); })
      .saveVisiMisi(AppState.token, visi, misi);
  };

  function kontenRenderProgram() {
    document.getElementById('kontenBody').innerHTML = `
      <div class="section-header-admin"><h5 class="fw-bold mb-0">Program Unggulan</h5>
        <button class="btn btn-primary-brand" onclick="kontenEditProgram(-1)"><i class="bi bi-plus-lg"></i> Tambah</button></div>
      <div class="table-admin"><div class="table-responsive"><table>
        <thead><tr><th>Judul</th><th>Urutan</th><th>Tampil</th><th></th></tr></thead>
        <tbody id="kProgBody"><tr><td colspan="4" class="text-center text-muted py-3">Memuat...</td></tr></tbody>
      </table></div></div>`;
    google.script.run
      .withSuccessHandler(res => {
        if (!res || !res.success) { showToast('Error', (res && res.message) || 'Gagal memuat', 'danger'); return; }
        K.items = res.data;
        document.getElementById('kProgBody').innerHTML = res.data.length ? res.data.map((r, i) => `
          <tr><td>${escAttr(r.Judul)}</td><td>${escAttr(r.Urutan)}</td>
          <td><span class="status-badge ${isShown(r.Tampil) ? 'status-active' : 'status-inactive'}">${isShown(r.Tampil) ? 'Ya' : 'Tidak'}</span></td>
          <td class="text-end"><button class="btn btn-sm btn-outline-secondary" onclick="kontenEditProgram(${i})"><i class="bi bi-pencil"></i></button>
          <button class="btn btn-sm btn-outline-danger" onclick="kontenDeleteProgram(${i})"><i class="bi bi-trash"></i></button></td></tr>`).join('')
          : '<tr><td colspan="4" class="text-center text-muted py-3">Belum ada data program.</td></tr>';
      })
      .withFailureHandler(err => showToast('Error', err.message, 'danger'))
      .getProgramAdmin(AppState.token);
  }

  window.kontenEditProgram = function (idx) {
    const o = idx >= 0 ? (K.items[idx] || {}) : {};
    openFormModal(idx >= 0 ? 'Edit Program Unggulan' : 'Tambah Program Unggulan', contentFormBody('Program', o), function (modal) {
      const payload = contentFormRead('Program', o);
      google.script.run
        .withSuccessHandler(res => {
          modal.hide();
          if (res && res.success) { AppState.siteContent = null; showToast('Berhasil', res.message, 'success'); kontenRenderProgram(); }
          else showToast('Gagal', (res && res.message) || 'Gagal menyimpan', 'danger');
        })
        .withFailureHandler(err => showToast('Error', err.message, 'danger'))
        .saveProgramAdmin(AppState.token, payload);
    });
  };

  window.kontenDeleteProgram = function (idx) {
    const o = K.items[idx]; if (!o) return;
    confirmDelete('Hapus program ini?', function () {
      google.script.run
        .withSuccessHandler(res => {
          if (res && res.success) { AppState.siteContent = null; showToast('Berhasil', res.message, 'success'); kontenRenderProgram(); }
          else showToast('Gagal', (res && res.message) || 'Gagal menghapus', 'danger');
        })
        .withFailureHandler(err => showToast('Error', err.message, 'danger'))
        .deleteProgramAdmin(AppState.token, o.ID);
    });
  };

  // ── Daftarkan menu & halaman baru (sebelum bagian "Integrasi & Pengguna") ──
  const secIdx = ADMIN_MENU.findIndex(m => m.section === 'Integrasi & Pengguna');
  const menuItem = { page: 'konten', label: 'Visi, Misi & Program', icon: 'bi-card-text', roles: ['admin', 'superadmin'] };
  if (secIdx >= 0) ADMIN_MENU.splice(secIdx, 0, menuItem); else ADMIN_MENU.push(menuItem);
  ADMIN_PAGES.push('konten');

  const _rap2 = renderAdminPage;
  renderAdminPage = function (page, params) { if (page === 'konten') { renderAdminKonten(); return; } _rap2(page, params); };
})();


// ════════════════════════════════════════════════════════
// UPGRADE — Reset password oleh Super Admin & ganti password wajib saat login
// (ditambahkan di akhir; kode lama tidak diubah)
// ════════════════════════════════════════════════════════
(function () {
  function showModalEl_(html, opts) {
    const wrap = document.createElement('div');
    wrap.className = 'modal fade';
    wrap.tabIndex = -1;
    wrap.innerHTML = html;
    document.body.appendChild(wrap);
    const modal = new bootstrap.Modal(wrap, opts || {});
    wrap.addEventListener('hidden.bs.modal', function () { modal.dispose(); wrap.remove(); });
    modal.show();
    return { el: wrap, modal: modal };
  }

  // Tampilkan password sementara sekali saja
  function showTempPassword_(username, temp) {
    const r = showModalEl_(`
      <div class="modal-dialog modal-dialog-centered"><div class="modal-content">
        <div class="modal-header"><h5 class="modal-title">Password Sementara</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body">
          <p>Berikan password ini kepada <strong>${escAttr(username)}</strong>. Password hanya tampil sekali.</p>
          <div class="input-group mb-2">
            <input class="form-control font-monospace" readonly value="${escAttr(temp)}">
            <button class="btn btn-outline-secondary" type="button" id="tmpPwCopy"><i class="bi bi-clipboard"></i> Salin</button>
          </div>
          <small class="text-muted">Pengguna wajib mengganti password ini saat login berikutnya.</small>
        </div>
        <div class="modal-footer"><button type="button" class="btn btn-primary-brand" data-bs-dismiss="modal">Selesai</button></div>
      </div></div>`);
    r.el.querySelector('#tmpPwCopy').addEventListener('click', function () {
      if (navigator.clipboard) navigator.clipboard.writeText(temp).then(function () { showToast('Disalin', 'Password sementara disalin.', 'success'); });
    });
  }

  // Tombol Reset Password di form ubah akun (Super Admin)
  document.addEventListener('click', function (e) {
    const btn = e.target.closest && e.target.closest('#ueResetBtn');
    if (!btn) return;
    if (!AppState.user || AppState.user.role !== 'superadmin') return;
    const uname = btn.dataset.uname;
    if (!confirm('Buat password sementara untuk "' + uname + '"? Password lama tidak berlaku lagi.')) return;
    btn.disabled = true;
    google.script.run
      .withSuccessHandler(res => {
        btn.disabled = false;
        if (res && res.success) {
          const inst = bootstrap.Modal.getInstance(document.getElementById('formModal'));
          if (inst) inst.hide();
          showTempPassword_(res.data.Username, res.data.TempPassword);
        } else showToast('Gagal', (res && res.message) || 'Gagal reset password', 'danger');
      })
      .withFailureHandler(err => { btn.disabled = false; showToast('Error', err.message, 'danger'); })
      .resetUserPassword(AppState.token, btn.dataset.uid);
  });

  // Modal wajib ganti password (tidak bisa ditutup)
  window.openForcedPasswordChange_ = function () {
    const r = showModalEl_(`
      <div class="modal-dialog modal-dialog-centered"><div class="modal-content">
        <form id="fpForm">
          <div class="modal-header"><h5 class="modal-title">Ganti Password Anda</h5></div>
          <div class="modal-body">
            <p class="small text-muted">Password Anda masih berupa password sementara. Buat password baru untuk melanjutkan.</p>
            <div class="form-field-group"><label>Password Sementara</label>
              <input type="password" class="form-control" id="fpOld" required autocomplete="current-password"></div>
            <div class="form-field-group"><label>Password Baru</label>
              <input type="password" class="form-control" id="fpNew" required minlength="6" autocomplete="new-password">
              <small class="text-muted">Minimal 6 karakter.</small></div>
            <div class="form-field-group"><label>Ulangi Password Baru</label>
              <input type="password" class="form-control" id="fpNew2" required minlength="6" autocomplete="new-password"></div>
            <div id="fpErr" class="alert alert-danger py-2 small" style="display:none;"></div>
          </div>
          <div class="modal-footer">
            <button type="submit" class="btn btn-primary-brand w-100" id="fpBtn">Simpan Password Baru</button>
          </div>
        </form>
      </div></div>`, { backdrop: 'static', keyboard: false });

    r.el.querySelector('#fpForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      const err = r.el.querySelector('#fpErr');
      const btn = r.el.querySelector('#fpBtn');
      const oldP = r.el.querySelector('#fpOld').value;
      const n1 = r.el.querySelector('#fpNew').value;
      const n2 = r.el.querySelector('#fpNew2').value;
      const showErr = function (msg) { err.textContent = msg; err.style.display = 'block'; };
      err.style.display = 'none';
      if (n1 !== n2) return showErr('Konfirmasi password baru tidak sama.');
      btn.disabled = true;
      google.script.run
        .withSuccessHandler(res => {
          btn.disabled = false;
          if (res && res.success) {
            AppState.user.mustChangePassword = false;
            r.modal.hide();
            showToast('Berhasil', res.message, 'success');
          } else showErr((res && res.message) || 'Gagal mengganti password.');
        })
        .withFailureHandler(e2 => { btn.disabled = false; showErr('Error: ' + e2.message); })
        .changeOwnPassword(AppState.token, oldP, n1);
    });
  };

  // Setelah masuk admin, tampilkan modal bila password masih sementara
  const _origShowAdminRoot = showAdminRoot;
  showAdminRoot = function () {
    _origShowAdminRoot.apply(this, arguments);
    if (AppState.user && AppState.user.mustChangePassword) setTimeout(openForcedPasswordChange_, 300);
  };
})();
