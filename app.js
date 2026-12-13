// === KBI SINGLE SOURCE OF TRUTH (SUPABASE) ===
function kbiIsVerifiedStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  return ['terverifikasi', 'verified', 'disetujui', 'approved', 'selesai', 'completed', 'lunas', 'valid'].includes(s);
}

function kbiNormalizeSavingType(rawType, rawKind) {
  const v = String(rawType || rawKind || '').trim().toLowerCase();
  if (v.includes('pokok')) return 'Simpanan Pokok';
  if (v.includes('wajib')) return 'Simpanan Wajib';
  if (v.includes('sukarela')) return 'Simpanan Sukarela';
  const k = String(rawKind || '').trim().toLowerCase();
  if (k.includes('pokok')) return 'Simpanan Pokok';
  if (k.includes('wajib')) return 'Simpanan Wajib';
  if (k.includes('sukarela')) return 'Simpanan Sukarela';
  return rawType && !['setoran', 'penarikan'].includes(v) ? rawType : (rawKind || 'Simpanan Wajib');
}

(function kbiCleanLegacyCache() {
  try {
    const rawState = localStorage.getItem('kbi_state_v2');
    if (rawState && rawState.includes('3200003')) {
      localStorage.removeItem('kbi_state_v2');
    }
    const rawMembers = localStorage.getItem('kbi_members');
    if (rawMembers && rawMembers.includes('3200003')) {
      localStorage.removeItem('kbi_members');
      localStorage.removeItem('kbi_savings');
      localStorage.removeItem('kbi_loans');
      localStorage.removeItem('kbi_installments');
      localStorage.removeItem('kbi_cash');
    }
  } catch (_) {}
})();

const LOGO_SVG = `<svg viewBox="0 0 200 200" width="200" height="200" xmlns="http://www.w3.org/2000/svg">
  <rect width="200" height="200" rx="36" fill="#112a18"/>
  <path d="M36 96 C48 48, 92 32, 156 32 C158 58, 134 96, 68 96 C54 96, 44 96, 36 96 Z" fill="#f3efe2"/>
  <path d="M40 96 C70 90, 100 76, 128 52" stroke="#112a18" stroke-width="6" stroke-linecap="round" fill="none"/>
  <path d="M64 104 C86 103, 106 100, 122 92 C131 110, 134 130, 131 150 C112 130, 90 114, 64 104 Z" fill="#f3efe2"/>
  <path d="M42 108 C54 110, 62 120, 70 128 C78 134, 82 144, 82 166 C56 155, 39 133, 42 108 Z" fill="#f3efe2"/>
  <path d="M158 68 C169 90, 168 118, 152 138 C144 133, 139 124, 135 115 C140 100, 147 84, 158 68 Z" fill="#f3efe2"/>
  <path d="M92 169 C96 154, 105 143, 118 137 C127 145, 136 152, 149 154 C134 169, 114 174, 92 169 Z" fill="#f3efe2"/>
</svg>`;

const PHOTO_DOC_GROUPS = {
  simpanan: {
    label: 'Dokumen Simpanan Anggota',
    types: [
      'Bukti setoran simpanan pokok',
      'Bukti setoran simpanan wajib',
      'Bukti simpanan sukarela',
      'Bukti penarikan simpanan',
      'Rekonsiliasi saldo simpanan'
    ]
  },
  pinjaman: {
    label: 'Dokumen Pinjaman dan Angsuran',
    types: [
      'Bukti pencairan pinjaman',
      'Bukti pembayaran angsuran',
      'Bukti pelunasan pinjaman'
    ]
  },
  kas: {
    label: 'Dokumen Kas dan Keuangan',
    types: [
      'Bukti kas masuk',
      'Bukti kas keluar',
      'Bukti transfer bank',
      'Bukti biaya operasional'
    ]
  }
};

const ALL_PHOTO_DOC_TYPES = [
  ...PHOTO_DOC_GROUPS.simpanan.types,
  ...PHOTO_DOC_GROUPS.pinjaman.types,
  ...PHOTO_DOC_GROUPS.kas.types
];

window._pendingPhotoProofs = [];

function resetPendingPhotos(existingList = []) {
  window._pendingPhotoProofs = Array.isArray(existingList) ? [...existingList].slice(0, 3) : [];
}

function compressPhotoFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid.'));
      img.onload = () => {
        try {
          const maxDim = 960;
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.72));
        } catch (err) {
          resolve(reader.result);
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function handlePhotoProofSelect(inputEl) {
  const files = Array.from(inputEl.files || []);
  if (!files.length) return;
  const remaining = 3 - window._pendingPhotoProofs.length;
  if (remaining <= 0) {
    inputEl.value = '';
    return toast('Maksimal 3 bukti foto per dokumen.');
  }
  const toProcess = files.slice(0, remaining);
  if (files.length > remaining) {
    toast('Maksimal 3 foto. Hanya ' + remaining + ' foto tambahan yang diproses.');
  }
  for (const f of toProcess) {
    if (!f.type.startsWith('image/')) continue;
    try {
      const dataUrl = await compressPhotoFile(f);
      window._pendingPhotoProofs.push(dataUrl);
    } catch (_) {}
  }
  inputEl.value = '';
  renderPendingPhotoThumbs();
}

function removePendingPhoto(idx) {
  window._pendingPhotoProofs.splice(idx, 1);
  renderPendingPhotoThumbs();
}

function renderPendingPhotoThumbs() {
  const wrap = document.getElementById('pendingPhotoThumbs');
  const countBadge = document.getElementById('pendingPhotoCount');
  const list = window._pendingPhotoProofs || [];
  if (countBadge) {
    countBadge.textContent = `${list.length}/3 Foto (Min 1, Max 3)`;
    countBadge.style.background = list.length >= 1 ? '#dcfce7' : '#fef3c7';
    countBadge.style.color = list.length >= 1 ? '#166534' : '#92400e';
  }
  if (!wrap) return;
  wrap.innerHTML = list.map((src, i) => `
    <div class="photo-thumb-item">
      <img src="${src}" alt="Bukti Foto ${i + 1}">
      <button type="button" class="photo-thumb-del" onclick="removePendingPhoto(${i})" title="Hapus foto">×</button>
    </div>
  `).join('');
}

function buildPhotoUploadFieldHTML(labelText = 'Lampiran Bukti Foto') {
  return `
    <div class="field full">
      <div class="photo-upload-box">
        <div class="photo-upload-head">
          <label>📷 ${labelText} <span style="color:#dc2626">*</span></label>
          <span class="photo-rule-badge" id="pendingPhotoCount">0/3 Foto (Min 1, Max 3)</span>
        </div>
        <input type="file" accept="image/*" multiple onchange="handlePhotoProofSelect(this)" style="background:#fff;padding:7px">
        <div class="sub" style="margin-top:4px">Unggah minimal 1 foto dan maksimal 3 foto (struk transfer, kwitansi, nota, atau dokumen).</div>
        <div class="photo-thumbs-row" id="pendingPhotoThumbs"></div>
      </div>
    </div>
  `;
}

function validatePhotoProofCount() {
  const list = window._pendingPhotoProofs || [];
  if (list.length < 1) {
    toast('Wajib melampirkan minimal 1 bukti foto!');
    return false;
  }
  if (list.length > 3) {
    toast('Maksimal 3 bukti foto per transaksi/dokumen!');
    return false;
  }
  return true;
}

function registerPhotoProofArchive({ title, category, docProofType, owner, date, refId, photos }) {
  if (!Array.isArray(photos) || !photos.length) return;
  if (!Array.isArray(db.documents)) db.documents = [];
  const docNo = `BKT-${String(db.documents.length + 1).padStart(3, '0')}/KBI/${(date || today()).slice(0, 4)}`;
  db.documents.unshift({
    id: 'doc-bkt-' + Date.now() + '-' + Math.floor(Math.random() * 100),
    refId: refId || '',
    number: docNo,
    date: date || today(),
    title,
    owner: owner || 'Umum / Organisasi',
    category,
    docProofType: docProofType || title,
    photos: [...photos].slice(0, 3),
    status: 'Terlampir'
  });
}

function openPhotoProofViewer(title, photosJsonEncoded) {
  let photos = [];
  try { photos = JSON.parse(decodeURIComponent(photosJsonEncoded)); } catch (_) {}
  if (!photos.length) return toast('Tidak ada lampiran bukti foto.');
  openModal(`Bukti Foto (${photos.length} Lampiran)`, `
    <div class="notice-box" style="margin-bottom:8px"><b>${title}</b><br>Total terlampir: <b>${photos.length} foto</b> (Ketentuan: minimal 1, maksimal 3 foto).</div>
    <div class="photo-gallery-grid">
      ${photos.map((src, idx) => `
        <div class="photo-gallery-card">
          <img src="${src}" alt="Bukti ${idx + 1}" onclick="window.open('${src}','_blank')">
          <div class="photo-gallery-cap"><span>Foto #${idx + 1}</span><a href="${src}" download="bukti-foto-${idx + 1}.jpg" style="color:#6d28d9;text-decoration:none">⬇ Unduh</a></div>
        </div>
      `).join('')}
    </div>
    <div class="modal-actions">
      <button type="button" class="btn" onclick="closeModal()">Tutup</button>
    </div>
  `);
}

function renderPhotoBadgeButton(title, photos) {
  const list = Array.isArray(photos) ? photos : [];
  if (!list.length) return `<span class="sub">-</span>`;
  const encoded = encodeURIComponent(JSON.stringify(list));
  return `<button type="button" class="tiny photo-btn" onclick="openPhotoProofViewer('${String(title || 'Bukti Foto').replace(/'/g, "\\'")}', '${encoded}')">🖼 ${list.length} Foto</button>`;
}

function renderBrandLogos() {
  const heroLogo = document.getElementById('heroLogo');
  const sideLogo = document.getElementById('sideLogo');
  if (heroLogo) heroLogo.innerHTML = LOGO_SVG;
  if (sideLogo) sideLogo.innerHTML = LOGO_SVG;
}

function setupShortcutIcons() {
  try {
    const svgDataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(LOGO_SVG);
    const fav = document.getElementById('faviconLink');
    const apple = document.getElementById('appleTouchIconLink');
    const man = null; // menggunakan manifest.json eksternal
    if (fav) fav.href = svgDataUrl;
    if (apple) apple.href = svgDataUrl;

    const img = new Image();
    img.onload = () => {
      try {
        const toPng = (size) => {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#112a18';
          ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, 0, 0, size, size);
          return canvas.toDataURL('image/png');
        };
        const png192 = toPng(192);
        const png512 = toPng(512);
        if (fav) fav.href = png192;
        if (apple) apple.href = png192;
        if (man) {
          const manifestObj = {
            name: 'Koperasi Bumi Impact',
            short_name: 'KBI Koperasi',
            start_url: '.',
            display: 'standalone',
            background_color: '#112a18',
            theme_color: '#6d28d9',
            icons: [
              { src: png192, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
              { src: png512, sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
            ]
          };
          man.href = 'data:application/manifest+json;charset=utf-8,' + encodeURIComponent(JSON.stringify(manifestObj));
        }
      } catch (_) {}
    };
    img.src = svgDataUrl;
  } catch (_) {}
}

const money = n => new Intl.NumberFormat('id-ID', {style:'currency', currency:'IDR', maximumFractionDigits:0}).format(Number(n)||0);
const today = () => new Date().toISOString().slice(0,10);

function normalizeRole(roleRaw) {
  const r = String(roleRaw || '').trim().toLowerCase();
  if (r === 'super admin' || r === 'super_admin' || r === 'superadmin') return 'Super Admin';
  if (r === 'ketua' || r === 'ketua koperasi') return 'Ketua';
  if (r === 'admin') return 'Admin';
  if (r === 'sekretaris' || r === 'sekertaris') return 'Sekretaris';
  if (r === 'bendahara') return 'Bendahara';
  return 'Anggota';
}

const ALL_PAGES = ['dashboard','members','savings','loans','installments','cash','shu','neraca','phu','reports','approvals','documents','settings','notifications'];

const ROLE_ACCESS = {
  'Super Admin': ALL_PAGES,
  'Ketua': ALL_PAGES,
  'Admin': ['dashboard','members','savings','loans','installments','cash','approvals','settings','notifications'],
  'Sekretaris': ['dashboard','members','approvals','documents','settings','notifications'],
  'Bendahara': ['dashboard','members','savings','loans','installments','cash','shu','neraca','phu','reports','approvals','settings','notifications'],
  'Anggota': ['dashboard','members','savings','loans','installments','shu','approvals','documents','settings','notifications']
};

const ROLE_PERMISSIONS = {
  'Super Admin': {
    dashboard: 'Semua Akses', members: 'Kelola Penuh', memberReg: 'Kelola & Setujui',
    savings: 'Kelola Penuh', financeTx: 'Kelola & Setujui', reports: 'Semua Laporan',
    documents: 'Kelola Penuh', settings: 'Penuh', approvals: 'Semua Kewenangan'
  },
  'Ketua': {
    dashboard: 'Semua Akses', members: 'Lihat', memberReg: 'Setujui',
    savings: 'Pantau', financeTx: 'Setujui', reports: 'Lihat',
    documents: 'Lihat', settings: 'Otorisasi', approvals: 'Semua Sesuai Kewenangan'
  },
  'Admin': {
    dashboard: 'Administrasi', members: 'Kelola', memberReg: 'Kelola',
    savings: 'Lihat', financeTx: 'Kelola', reports: 'Tidak Ada Akses',
    documents: 'Tidak Ada Akses', settings: 'Terbatas', approvals: 'Administrasi'
  },
  'Sekretaris': {
    dashboard: 'Organisasi', members: 'Lihat', memberReg: 'Dokumen',
    savings: 'Tidak Ada Akses', financeTx: 'Tidak Ada Akses', reports: 'Tidak Ada Akses',
    documents: 'Kelola', settings: 'Tidak Ada Akses', approvals: 'Dokumen'
  },
  'Bendahara': {
    dashboard: 'Keuangan', members: 'Lihat', memberReg: 'Tidak Ada Akses',
    savings: 'Kelola', financeTx: 'Kelola', reports: 'Buat',
    documents: 'Tidak Ada Akses', settings: 'Tidak Ada Akses', approvals: 'Keuangan'
  },
  'Anggota': {
    dashboard: 'Pribadi', members: 'Pribadi', memberReg: 'Ajukan',
    savings: 'Pribadi', financeTx: 'Pribadi', reports: 'Ringkasan',
    documents: 'Dokumen Pribadi', settings: 'Tidak Ada Akses', approvals: 'Pengajuan'
  }
};

function isSuperAdmin() {
  return normalizeRole(getActiveUser().role) === 'Super Admin';
}

function hasPerm(permKey, allowedValues) {
  if (isSuperAdmin()) return true;
  const role = normalizeRole(getActiveUser().role);
  const p = (ROLE_PERMISSIONS[role] && ROLE_PERMISSIONS[role][permKey]) || 'Tidak Ada Akses';
  return allowedValues.includes(p);
}

const ROLE_META = {
  'Super Admin': { icon: '🛡', desc: 'Akses penuh seluruh sistem, persetujuan, dan pengaturan pengguna', descEn: 'Full access to all systems, approvals, and user settings' },
  'Ketua': { icon: '👑', desc: 'Dashboard Semua Akses • Setujui Pendaftaran & Transaksi • Otorisasi', descEn: 'Full Dashboard • Approve Registrations & Transactions • Authorization' },
  'Admin': { icon: '💻', desc: 'Dashboard Administrasi • Kelola Data & Pendaftaran Anggota • Pengaturan Terbatas', descEn: 'Admin Dashboard • Manage Members & Registrations • Limited Settings' },
  'Sekretaris': { icon: '📋', desc: 'Dashboard Organisasi • Dokumen Pendaftaran • Kelola Surat & Dokumen', descEn: 'Organization Dashboard • Registration Docs • Manage Letters & Documents' },
  'Bendahara': { icon: '💼', desc: 'Dashboard Keuangan • Kelola Simpanan & Transaksi • Buat Laporan Keuangan', descEn: 'Finance Dashboard • Manage Savings & Transactions • Create Financial Reports' },
  'Anggota': { icon: '👤', desc: 'Akses Data Pribadi • Ajukan Pendaftaran/Pinjaman • Ringkasan & Dokumen Pribadi', descEn: 'Personal Data • Submit Applications • Personal Summary & Documents' }
};

const DEFAULT_DASHBOARD_CONFIGS = {
  'Super Admin': {
    eyebrow: 'DASHBOARD SUPER ADMIN',
    eyebrowEn: 'SUPER ADMIN DASHBOARD',
    title: 'Selamat datang, {name}',
    titleEn: 'Welcome, {name}',
    subtitle: 'Ringkasan aktivitas dan tata kelola Koperasi Bumi Impact secara real-time.',
    subtitleEn: 'Real-time activity and governance overview of Koperasi Bumi Impact.',
    bannerColor: 'linear-gradient(125deg,#7c3aed 0%,#6d28d9 58%,#5b21b6 100%)',
    showWelcome: true,
    showTotalUsers: true,
    showActiveMembers: true,
    showTotalSavings: true,
    showCashBalance: true,
    showQuickActions: true,
    showCashChart: true,
    showRoleDist: true
  },
  'Admin': {
    eyebrow: 'DASHBOARD ADMINISTRASI',
    eyebrowEn: 'ADMINISTRATION DASHBOARD',
    title: 'Selamat datang, {name}',
    titleEn: 'Welcome, {name}',
    subtitle: 'Kelola data anggota, administrasi pendaftaran anggota, serta pemantauan transaksi harian.',
    subtitleEn: 'Manage member records, registration administration, and daily transaction monitoring.',
    bannerColor: 'linear-gradient(125deg,#2563eb 0%,#1d4ed8 58%,#1e40af 100%)',
    showWelcome: true,
    showTotalUsers: true,
    showActiveMembers: true,
    showTotalSavings: true,
    showCashBalance: false,
    showQuickActions: true,
    showCashChart: false,
    showRoleDist: false
  },
  'Ketua': {
    eyebrow: 'DASHBOARD KETUA KOPERASI (SEMUA AKSES)',
    eyebrowEn: 'CHAIRPERSON DASHBOARD (FULL ACCESS)',
    title: 'Selamat datang, {name}',
    titleEn: 'Welcome, {name}',
    subtitle: 'Pantau seluruh operasional, setujui pendaftaran anggota & transaksi keuangan, serta otorisasi sistem.',
    subtitleEn: 'Monitor all operations, approve member registrations & financial transactions, and authorize systems.',
    bannerColor: 'linear-gradient(125deg,#0f766e 0%,#115e59 58%,#134e4a 100%)',
    showWelcome: true,
    showTotalUsers: true,
    showActiveMembers: true,
    showTotalSavings: true,
    showCashBalance: true,
    showQuickActions: true,
    showCashChart: true,
    showRoleDist: true
  },
  'Bendahara': {
    eyebrow: 'DASHBOARD KEUANGAN (BENDAHARA)',
    eyebrowEn: 'FINANCE DASHBOARD (TREASURER)',
    title: 'Selamat datang, {name}',
    titleEn: 'Welcome, {name}',
    subtitle: 'Kelola simpanan anggota, arus kas masuk/keluar, angsuran, dan penyusunan laporan keuangan.',
    subtitleEn: 'Manage member savings, cash inflows/outflows, installments, and financial reporting.',
    bannerColor: 'linear-gradient(125deg,#059669 0%,#047857 58%,#065f46 100%)',
    showWelcome: true,
    showTotalUsers: false,
    showActiveMembers: true,
    showTotalSavings: true,
    showCashBalance: true,
    showQuickActions: true,
    showCashChart: true,
    showRoleDist: false
  },
  'Sekretaris': {
    eyebrow: 'DASHBOARD ORGANISASI (SEKRETARIS)',
    eyebrowEn: 'ORGANIZATION DASHBOARD (SECRETARY)',
    title: 'Selamat datang, {name}',
    titleEn: 'Welcome, {name}',
    subtitle: 'Kelola surat menyurat, dokumen pendaftaran anggota, dan arsip administrasi organisasi.',
    subtitleEn: 'Manage correspondence, member registration documents, and organizational archives.',
    bannerColor: 'linear-gradient(125deg,#4f46e5 0%,#4338ca 58%,#3730a3 100%)',
    showWelcome: true,
    showTotalUsers: true,
    showActiveMembers: true,
    showTotalSavings: false,
    showCashBalance: false,
    showQuickActions: true,
    showCashChart: false,
    showRoleDist: true
  },
  'Anggota': {
    eyebrow: 'DASHBOARD PRIBADI ANGGOTA',
    eyebrowEn: 'MEMBER SELF-SERVICE PORTAL',
    title: 'Selamat datang, {name}',
    titleEn: 'Welcome, {name}',
    subtitle: 'Pantau data keanggotaan pribadi, simpanan, riwayat transaksi, dan pengajuan Anda.',
    subtitleEn: 'Track your personal membership details, savings, loan applications, and installment history.',
    bannerColor: 'linear-gradient(125deg,#7c3aed 0%,#6d28d9 58%,#5b21b6 100%)',
    showWelcome: true,
    showTotalUsers: false,
    showActiveMembers: false,
    showTotalSavings: true,
    showCashBalance: true,
    showQuickActions: false,
    showCashChart: false,
    showRoleDist: false
  }
};

const DEFAULT_SUPABASE_URL = 'https://alwdfaubachvinjrksaq.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_2e_gbZeeRALsD0nMuewHpQ_x5NhRsOO';
const DEFAULT_SHEETS_URL = 'https://script.google.com/macros/s/AKfycbzYGL_Dwl-dnsfxhIXNVzID3FX4xBmTkLn95g91sJMLJ7aqdM1RH16WOHJUQCuqM/exec';
const DEFAULT_SHEETS_SECRET = 'kbi-rahasia-2026';

const sbConfig = { url: DEFAULT_SUPABASE_URL, anonKey: DEFAULT_SUPABASE_ANON_KEY };
const sheetsConfig = { url: DEFAULT_SHEETS_URL, secret: DEFAULT_SHEETS_SECRET, autoSync: true, lastSync: '' };
try {
  localStorage.removeItem('kbi_supabase_cfg');
  localStorage.removeItem('kbi_sheets_cfg');
} catch (_) {}

const DEFAULT_SETTINGS_SECTIONS = {
  matrix: true,
  roleDash: true,
  connections: true
};
let settingsSections = JSON.parse(JSON.stringify(DEFAULT_SETTINGS_SECTIONS));
try {
  const savedSec = JSON.parse(localStorage.getItem('kbi_settings_sections_v1') || 'null');
  if (savedSec && typeof savedSec === 'object') {
    settingsSections = { ...DEFAULT_SETTINGS_SECTIONS, ...savedSec };
  }
} catch (_) {}

function toggleSettingsSection(secKey) {
  settingsSections[secKey] = !settingsSections[secKey];
  try {
    localStorage.setItem('kbi_settings_sections_v1', JSON.stringify(settingsSections));
  } catch (_) {}
  render();
}

function getSectionToggleLabel(isOpen) {
  if (appLang === 'en') {
    return isOpen ? '🙈 Hide' : '👁 Show';
  }
  return isOpen ? '🙈 Sembunyikan' : '👁 Lihat';
}

let sb = null;
let currentUser = null;
let usingDemo = false;
let page = 'dashboard';
let previewDocKey = 'all';
let selectedDashRoleTab = 'Anggota';
let chartRange = '6m';
let appLang = localStorage.getItem('kbi_lang') || 'id';
let readNotifIds = [];
try { readNotifIds = JSON.parse(localStorage.getItem('kbi_read_notifs') || '[]'); } catch (_) {}

const defaultDb = {
  settings: {
    name: 'KOPERASI BUMI IMPACT',
    email: 'admin@koperasi.id',
    phone: '021-5551234',
    year: '2026',
    address: 'Tanjung Burung, Teluk Naga, Tangerang',
    ketuaName: 'Ketua Koperasi',
    bendaharaName: 'Bendahara Koperasi',
    sekretarisName: 'Sekretaris Koperasi',
    asetTetap: 0,
    modalDisetor: 0,
    cadanganUmum: 0,
    hutangLancar: 0
  },
  shuConfig: {
    year: '2026',
    jasaModalPct: 40,
    jasaUsahaPct: 35,
    cadanganPct: 15,
    pengurusSosialPct: 10
  },
  roleDashboardConfigs: JSON.parse(JSON.stringify(DEFAULT_DASHBOARD_CONFIGS)),
  localUsers: [],
  failedLoginAttempts: {},
  lockedUserAlerts: [],
  passwordResetRequests: [],
  remoteNotifications: [],
  deletedUsers: [],
  members: [],
  savings: [],
  loans: [],
  payments: [],
  cash: [],
  shu: [],
  approvals: [],
  documents: [],
  audit: []
};

function mapLegacyMemberName(name) {
  return String(name || '').trim();
}

function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function isValidUuid(v) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v || '').trim());
}

function normKey(v) {
  return String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function matchesMemberRecord(record, memberObj) {
  if (!record || !memberObj) return false;
  const recMId = normKey(record.memberId || record.member_id);
  const recName = normKey(record.memberName || record.member_name);
  const memId = normKey(memberObj.id);
  const memNo = normKey(memberObj.no || memberObj.member_no);
  const memName = normKey(memberObj.name || memberObj.full_name);

  if (memId && recMId && recMId === memId) return true;
  if (memNo && recMId && recMId === memNo) return true;
  if (memName && recName && recName === memName) return true;
  return false;
}

let db = JSON.parse(JSON.stringify(defaultDb));
try {
  const rawState = JSON.parse(localStorage.getItem('kbi_state_v2') || 'null');
  if (rawState && typeof rawState === 'object') {
    db = {
      ...defaultDb,
      ...rawState,
      settings: { ...defaultDb.settings, ...(rawState.settings || {}) },
      shuConfig: { ...defaultDb.shuConfig, ...(rawState.shuConfig || {}) },
      roleDashboardConfigs: { ...DEFAULT_DASHBOARD_CONFIGS, ...(rawState.roleDashboardConfigs || {}) },
      remoteNotifications: Array.isArray(rawState.remoteNotifications) ? rawState.remoteNotifications : [],
      deletedUsers: Array.isArray(rawState.deletedUsers) ? rawState.deletedUsers : []
    };
  }
} catch (_) {}

function normalizeLoadedRecords() {
  db.members = (db.members || []).map(m => ({
    ...m,
    name: mapLegacyMemberName(m.name)
  }));

  db.savings = (db.savings || []).map(s => {
    const cleanName = mapLegacyMemberName(s.memberName || s.member_name || '');
    const matchedMem = (db.members || []).find(m =>
      (s.memberId && normKey(m.id) === normKey(s.memberId)) ||
      (s.memberId && normKey(m.no) === normKey(s.memberId)) ||
      (cleanName && normKey(m.name) === normKey(cleanName))
    );
    const normType = kbiNormalizeSavingType(s.type || s.savings_type, s.kind);
    return {
      ...s,
      memberId: matchedMem ? matchedMem.id : (s.memberId || ''),
      memberName: matchedMem ? matchedMem.name : (cleanName || 'Anggota'),
      type: normType,
      docProofType: s.docProofType || (String(s.transaction_type || '').toLowerCase() === 'penarikan' ? 'Bukti penarikan simpanan' : 'Bukti setoran ' + normType.toLowerCase()),
      photos: Array.isArray(s.photos) ? s.photos : [],
      status: s.status || 'Terverifikasi'
    };
  });

  db.loans = (db.loans || []).map(l => ({
    ...l,
    memberName: mapLegacyMemberName(l.memberName),
    docProofType: l.docProofType || 'Bukti pencairan pinjaman',
    photos: Array.isArray(l.photos) ? l.photos : []
  }));

  db.payments = (db.payments || []).map((p, idx) => {
    const linkedLoan = (db.loans || []).find(l => l.id === p.loanId || l.id === p.loan_id || l.code === p.loanCode || l.code === p.loan_code);
    const resolvedMember = mapLegacyMemberName(p.memberName || p.member_name || (linkedLoan ? linkedLoan.memberName : 'Anggota'));
    return {
      ...p,
      id: p.id || ('p-' + idx + '-' + Date.now()),
      loanId: p.loanId || p.loan_id || (linkedLoan ? linkedLoan.id : ''),
      loanCode: p.loanCode || p.loan_code || (linkedLoan ? linkedLoan.code : 'PNJ-00' + (idx + 1)),
      memberName: resolvedMember,
      ke: Number(p.ke ?? p.installment_no ?? p.installmentNo) || (idx + 1),
      amount: Number(p.amount) || 0,
      date: p.date || p.paid_at || today(),
      method: p.method || p.payment_method || 'Transfer Bank',
      docProofType: p.docProofType || 'Bukti pembayaran angsuran',
      photos: Array.isArray(p.photos) ? p.photos : []
    };
  });

  db.cash = (db.cash || []).map(c => ({
    ...c,
    desc: String(c.desc || '-'),
    docProofType: c.docProofType || (c.type === 'Masuk' ? 'Bukti kas masuk' : 'Bukti kas keluar'),
    photos: Array.isArray(c.photos) ? c.photos : []
  }));

  db.shu = (db.shu || []).map(s => ({
    ...s,
    memberName: mapLegacyMemberName(s.memberName)
  }));

  db.approvals = (db.approvals || [])
    .filter(ap => String(ap.applicant || '').trim().toLowerCase() !== 'rizky pratama')
    .map(ap => ({
      ...ap,
      applicant: mapLegacyMemberName(ap.applicant)
    }));

  db.documents = (db.documents || []).map(d => ({
    ...d,
    owner: mapLegacyMemberName(d.owner),
    photos: Array.isArray(d.photos) ? d.photos : []
  }));

  db.localUsers = (db.localUsers || []).map((u, idx) => {
    const mappedName = mapLegacyMemberName(u.fullName || u.full_name || u.name || u.email || 'Pengguna');
    return {
      ...u,
      id: u.id || ('u-' + idx + '-' + Date.now()),
      fullName: mappedName,
      email: u.email || ('user' + (idx + 1) + '@koperasi.id'),
      role: normalizeRole(u.role),
      status: u.status || 'Aktif'
    };
  });

  saveLocal();
}
normalizeLoadedRecords();

if (!Array.isArray(db.localUsers) || !db.localUsers.some(u => (u.email || '').toLowerCase() === 'admin')) {
  db.localUsers = [...defaultDb.localUsers, ...(Array.isArray(db.localUsers) ? db.localUsers : [])];
}

function saveLocal() {
  try {
    localStorage.setItem('kbi_state_v2', JSON.stringify(db));
  } catch (_) {}
}

function countAllPhotosInDb() {
  let total = 0;
  ['savings', 'loans', 'payments', 'cash', 'documents'].forEach(col => {
    (db[col] || []).forEach(item => {
      if (Array.isArray(item.photos)) total += item.photos.length;
    });
  });
  return total;
}

function downloadBackupJSON() {
  const snapshot = {
    app: 'KOPERASI BUMI IMPACT',
    version: 'index_4_json_backup_v1',
    exportedAt: new Date().toISOString(),
    cooperativeName: (db.settings && db.settings.name) || 'KOPERASI BUMI IMPACT',
    data: {
      settings: db.settings,
      shuConfig: db.shuConfig,
      roleDashboardConfigs: db.roleDashboardConfigs,
      localUsers: db.localUsers,
      failedLoginAttempts: db.failedLoginAttempts,
      lockedUserAlerts: db.lockedUserAlerts,
      passwordResetRequests: db.passwordResetRequests,
      remoteNotifications: db.remoteNotifications,
      deletedUsers: db.deletedUsers,
      members: db.members,
      savings: db.savings,
      loans: db.loans,
      payments: db.payments,
      cash: db.cash,
      shu: db.shu,
      approvals: db.approvals,
      documents: db.documents,
      audit: db.audit
    }
  };

  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `backup_koperasi_bumi_impact_${today()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  const photoCount = countAllPhotosInDb();
  writeAudit('Backup JSON', `Mengunduh backup JSON lengkap (${photoCount} lampiran foto bukti)`);
  toast(`Backup JSON berhasil diunduh (termasuk ${photoCount} foto bukti).`);
}

function triggerRestoreBackupInput() {
  const inp = document.getElementById('restoreJsonFileInput');
  if (inp) {
    inp.value = '';
    inp.click();
  }
}

function handleRestoreBackupFile(inputEl) {
  const file = inputEl && inputEl.files && inputEl.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onerror = () => toast('Gagal membaca file backup JSON.');
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || '{}'));
      const payload = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
      if (!payload || typeof payload !== 'object') {
        return toast('Format file backup JSON tidak valid.');
      }

      const mergeWithPhotos = (incomingArr, currentArr) => {
        if (!Array.isArray(incomingArr)) return Array.isArray(currentArr) ? currentArr : [];
        const currMap = new Map((currentArr || []).map(x => [x.id, x]));
        return incomingArr.map(item => {
          const prev = currMap.get(item.id);
          const photos = Array.isArray(item.photos) && item.photos.length
            ? item.photos.slice(0, 3)
            : (Array.isArray(prev && prev.photos) ? prev.photos.slice(0, 3) : []);
          return { ...item, photos };
        });
      };

      db = {
        ...db,
        settings: payload.settings ? { ...db.settings, ...payload.settings } : db.settings,
        shuConfig: payload.shuConfig ? { ...db.shuConfig, ...payload.shuConfig } : db.shuConfig,
        roleDashboardConfigs: payload.roleDashboardConfigs
          ? { ...db.roleDashboardConfigs, ...payload.roleDashboardConfigs }
          : db.roleDashboardConfigs,
        localUsers: Array.isArray(payload.localUsers) && payload.localUsers.length
          ? payload.localUsers
          : db.localUsers,
        failedLoginAttempts: payload.failedLoginAttempts || db.failedLoginAttempts,
        lockedUserAlerts: Array.isArray(payload.lockedUserAlerts) ? payload.lockedUserAlerts : db.lockedUserAlerts,
        passwordResetRequests: Array.isArray(payload.passwordResetRequests) ? payload.passwordResetRequests : db.passwordResetRequests,
        remoteNotifications: Array.isArray(payload.remoteNotifications) ? payload.remoteNotifications : db.remoteNotifications,
        deletedUsers: Array.isArray(payload.deletedUsers) ? payload.deletedUsers : db.deletedUsers,
        members: Array.isArray(payload.members) ? payload.members : db.members,
        savings: mergeWithPhotos(payload.savings, db.savings),
        loans: mergeWithPhotos(payload.loans, db.loans),
        payments: mergeWithPhotos(payload.payments, db.payments),
        cash: mergeWithPhotos(payload.cash, db.cash),
        shu: Array.isArray(payload.shu) ? payload.shu : db.shu,
        approvals: Array.isArray(payload.approvals) ? payload.approvals : db.approvals,
        documents: mergeWithPhotos(payload.documents, db.documents),
        audit: Array.isArray(payload.audit) ? payload.audit : db.audit
      };

      normalizeLoadedRecords();
      saveLocal();
      triggerAutoSheetSync();
      const restoredPhotos = countAllPhotosInDb();
      writeAudit('Restore JSON', `Memulihkan backup dari ${file.name} (${restoredPhotos} foto bukti)`);
      render();
      toast(`Restore JSON berhasil! ${restoredPhotos} foto bukti ikut ter-restore.`);
    } catch (err) {
      toast('Gagal memproses file restore JSON: ' + (err.message || err));
    }
  };
  reader.readAsText(file, 'utf-8');
}

function toast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

const I18N = {
  id: {
    brandSubTag: 'TATA KELOLA',
    navGroupMain: 'UTAMA',
    navGroupFinance: 'KEUANGAN',
    navGroupOps: 'OPERASIONAL',
    navDashboard: 'Dashboard',
    navMembers: 'Manajemen Anggota',
    navSavings: 'Simpanan',
    navLoans: 'Pinjaman',
    navInstallments: 'Pembayaran Angsuran',
    navCash: 'Kas & Akuntansi',
    navShu: 'Manajemen SHU',
    navNeraca: 'Neraca Keuangan',
    navPhu: 'Laporan PHU',
    navReports: 'Laporan & Ekspor',
    navApprovals: 'Approval Center',
    navDocuments: 'Surat & Dokumen',
    navSettings: 'Pengaturan',
    navLogout: 'Keluar (Logout)',
    totalUsers: 'Total Akun Pengguna',
    activeMembers: 'Anggota Aktif',
    totalSavings: 'Total Simpanan',
    cashBalance: 'Saldo Kas Koperasi',
    cashChartTitle: 'Arus Kas Koperasi',
    cashChartSub: 'Perbandingan kas masuk & kas keluar bulanan secara real-time',
    cashIn: 'Kas Masuk',
    cashOut: 'Kas Keluar',
    roleDistTitle: 'Struktur & Hak Akses Akun',
    roleDistSub: 'Distribusi role pengurus dan anggota terdaftar',
    btnAddMember: '+ Tambah / Kelola Anggota',
    btnReqMember: '+ Ajukan Pendaftaran Anggota',
    btnAddSaving: '+ Setoran / Dokumen Simpanan',
    btnAddLoan: '+ Input / Ajukan Pinjaman',
    btnAddInstallment: '+ Input Pembayaran Angsuran',
    btnAddCash: '+ Input Transaksi Kas',
    btnClearData: '🗑 Bersihkan Data',
    lblDate: 'Tanggal',
    lblStatus: 'Status',
    lblAction: 'Aksi',
    lblMemberName: 'Nama Anggota',
    lblAmount: 'Nominal',
    lblNote: 'Keterangan',
    lblMethod: 'Metode',
    lblLoanCode: 'Kode Pinjaman',
    lblInstallmentKe: 'Angsuran Ke',
    lblType: 'Jenis',
    lblCategory: 'Kategori',
    lblDesc: 'Uraian Transaksi',
    lblTotalCashIn: 'TOTAL KAS MASUK',
    lblTotalCashOut: 'TOTAL KAS KELUAR',
    lblNetCash: 'SALDO BERSIH KAS',
    settingsSubtitle: 'Hak Akses Pengaturan Sistem',
    matrixTitle: 'Matriks Pembagian Hak Akses Jabatan Koperasi',
    matrixSub: 'Pembagian kewenangan operasional setiap role di dalam sistem.',
    roleDashEditorTitle: 'Pengaturan Tampilan Dashboard per Role',
    roleDashEditorSub: 'Atur banner sapaan, warna tema banner, dan komponen kartu/grafik yang tampil saat masing-masing role login.',
    userMgmtTitle: 'Manajemen Akun Anggota, Admin & Pengurus Koperasi',
    userMgmtSub: 'Kelola jabatan pengurus/anggota, ubah password, atau aktifkan kembali akun terkunci.',
    clearDataTitle: 'Pembersihan & Reset Data Operasional',
    clearDataSub: 'Hapus data transaksi/modul tertentu di lokal, Supabase, dan Google Sheets secara bersih.'
  },
  en: {
    brandSubTag: 'GOVERNANCE',
    navGroupMain: 'MAIN',
    navGroupFinance: 'FINANCE',
    navGroupOps: 'OPERATIONS',
    navDashboard: 'Dashboard',
    navMembers: 'Member Management',
    navSavings: 'Savings',
    navLoans: 'Loans',
    navInstallments: 'Installment Payments',
    navCash: 'Cash & Accounting',
    navShu: 'SHU Management',
    navNeraca: 'Balance Sheet',
    navPhu: 'Income Statement (PHU)',
    navReports: 'Reports & Export',
    navApprovals: 'Approval Center',
    navDocuments: 'Letters & Documents',
    navSettings: 'Settings',
    navLogout: 'Sign Out (Logout)',
    totalUsers: 'Total User Accounts',
    activeMembers: 'Active Members',
    totalSavings: 'Total Savings',
    cashBalance: 'Cooperative Cash Balance',
    cashChartTitle: 'Cooperative Cash Flow',
    cashChartSub: 'Real-time monthly cash inflow vs outflow comparison',
    cashIn: 'Cash Inflow',
    cashOut: 'Cash Outflow',
    roleDistTitle: 'Account Roles & Permissions',
    roleDistSub: 'Distribution of registered board & member roles',
    btnAddMember: '+ Add / Manage Member',
    btnReqMember: '+ Submit Member Registration',
    btnAddSaving: '+ Record Savings / Proof',
    btnAddLoan: '+ New Loan Entry',
    btnAddInstallment: '+ Record Installment',
    btnAddCash: '+ Record Cash Entry',
    btnClearData: '🗑 Clear Data',
    lblDate: 'Date',
    lblStatus: 'Status',
    lblAction: 'Action',
    lblMemberName: 'Member Name',
    lblAmount: 'Amount',
    lblNote: 'Description',
    lblMethod: 'Method',
    lblLoanCode: 'Loan Code',
    lblInstallmentKe: 'Installment #',
    lblType: 'Type',
    lblCategory: 'Category',
    lblDesc: 'Transaction Description',
    lblTotalCashIn: 'TOTAL CASH INFLOW',
    lblTotalCashOut: 'TOTAL CASH OUTFLOW',
    lblNetCash: 'NET CASH BALANCE',
    settingsSubtitle: 'System Settings Access Level',
    matrixTitle: 'Cooperative Role Access Matrix',
    matrixSub: 'Operational authority distribution across cooperative roles.',
    roleDashEditorTitle: 'Dashboard Display Settings per Role',
    roleDashEditorSub: 'Customize welcome banners, theme colors, and visible widgets when each role logs in.',
    userMgmtTitle: 'Member, Admin & Board Account Management',
    userMgmtSub: 'Manage board/member roles, reset passwords, or reactivate locked accounts.',
    clearDataTitle: 'Operational Data Cleanup & Reset',
    clearDataSub: 'Safely clear selected module records across local storage, Supabase, and Google Sheets.'
  }
};

function t(key) {
  return (I18N[appLang] && I18N[appLang][key]) || I18N.id[key] || key;
}

function getPageTitleByKey(p) {
  const mapTitle = {
    dashboard: t('navDashboard'),
    members: t('navMembers'),
    savings: t('navSavings'),
    loans: t('navLoans'),
    installments: t('navInstallments'),
    cash: t('navCash'),
    shu: t('navShu'),
    neraca: t('navNeraca'),
    phu: t('navPhu'),
    reports: t('navReports'),
    approvals: t('navApprovals'),
    documents: t('navDocuments'),
    settings: t('navSettings')
  };
  return mapTitle[p] || t('navDashboard');
}

function updateLangSwitchUI() {
  const pill = document.getElementById('langPill');
  const lblId = document.getElementById('langLabelId');
  const lblEn = document.getElementById('langLabelEn');
  if (pill) pill.classList.toggle('en', appLang === 'en');
  if (lblId) {
    lblId.classList.toggle('active', appLang === 'id');
    lblId.classList.toggle('muted', appLang !== 'id');
  }
  if (lblEn) {
    lblEn.classList.toggle('active', appLang === 'en');
    lblEn.classList.toggle('muted', appLang !== 'en');
  }
  const subTag = document.getElementById('brandSubTag');
  if (subTag) subTag.textContent = t('brandSubTag');
  const gMain = document.getElementById('navGroupMain');
  const gFin = document.getElementById('navGroupFinance');
  const gOps = document.getElementById('navGroupOps');
  if (gMain) gMain.textContent = t('navGroupMain');
  if (gFin) gFin.textContent = t('navGroupFinance');
  if (gOps) gOps.textContent = t('navGroupOps');
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const k = el.getAttribute('data-i18n');
    if (k) el.textContent = t(k);
  });
  const titleEl = document.getElementById('pageTitle');
  if (titleEl) titleEl.textContent = getPageTitleByKey(page);
  updateConnectionStatusUI();
}

function toggleAppLang() {
  appLang = appLang === 'id' ? 'en' : 'id';
  localStorage.setItem('kbi_lang', appLang);
  updateLangSwitchUI();
  render();
  toast(appLang === 'en' ? 'Language switched to English' : 'Bahasa diubah ke Bahasa Indonesia');
}

function getActiveUser() {
  const raw = currentUser || { id: 'guest', fullName: 'Super Admin', email: 'admin', role: 'Super Admin', memberNo: 'ADM-001', status: 'Aktif' };
  return { ...raw, fullName: mapLegacyMemberName(raw.fullName), role: normalizeRole(raw.role) };
}

function canApproveItem(item) {
  const role = normalizeRole(getActiveUser().role);
  if (isSuperAdmin()) return false;
  return role === 'Ketua';
}

function canApprove() {
  const r = normalizeRole(getActiveUser().role);
  return r === 'Ketua';
}

function getAllowedPages(role) {
  const norm = normalizeRole(role);
  if (norm === 'Super Admin') return ALL_PAGES;
  return ROLE_ACCESS[norm] || ROLE_ACCESS['Anggota'];
}

function getRoleDashboardConfig(role) {
  const norm = normalizeRole(role);
  const saved = (db.roleDashboardConfigs && db.roleDashboardConfigs[norm]) || {};
  const def = DEFAULT_DASHBOARD_CONFIGS[norm] || DEFAULT_DASHBOARD_CONFIGS['Anggota'];
  return { ...def, ...saved };
}

function toggleSidebar(forceState) {
  const sbEl = document.getElementById('appSidebar');
  const bdEl = document.getElementById('sidebarBackdrop');
  if (!sbEl) return;
  const open = typeof forceState === 'boolean' ? forceState : !sbEl.classList.contains('open');
  sbEl.classList.toggle('open', open);
  if (bdEl) bdEl.classList.toggle('show', open);
}

function openModal(title, html) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = html;
  document.getElementById('modalBackdrop').classList.add('show');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.remove('show');
}

function writeAudit(action, detail) {
  const u = getActiveUser();
  db.audit.unshift({ id: 'aud-' + Date.now(), time: new Date().toLocaleString('id-ID'), actor: u.fullName, role: u.role, action, detail });
  if (db.audit.length > 80) db.audit.length = 80;
  saveLocal();
}

function initSupabaseClient() {
  try {
    if (window.supabase && sbConfig.url && sbConfig.anonKey && sbConfig.url.startsWith('http')) {
      sb = window.supabase.createClient(sbConfig.url, sbConfig.anonKey);
      usingDemo = false;
    } else {
      sb = null;
      usingDemo = true;
    }
  } catch (_) {
    sb = null;
    usingDemo = true;
  }
  updateConnectionStatusUI();
}

function updateConnectionStatusUI() {
  const foot = document.getElementById('sidebarStatus');
  if (foot) {
    const sbTxt = !usingDemo ? (appLang === 'en' ? 'Supabase online' : 'Supabase aktif') : (appLang === 'en' ? 'Local mode' : 'Mode lokal');
    const shTxt = sheetsConfig.url ? (appLang === 'en' ? 'Sheets online' : 'Sheets aktif') : 'Sheets off';
    foot.textContent = `● ${sbTxt} • ${shTxt}`;
  }
}

async function callEdgeFunction(fnName, payload, extraHeaders = {}) {
  if (!sb) initSupabaseClient();
  if (!sb || usingDemo) {
    throw new Error('Koneksi Supabase belum aktif. Periksa URL dan Publishable Key pada konfigurasi app.js.');
  }

  let sessionData;
  try {
    const sessionResult = await sb.auth.getSession();
    if (sessionResult.error) throw sessionResult.error;
    sessionData = sessionResult.data;
  } catch (err) {
    throw new Error('Gagal membaca sesi login Supabase: ' + (err?.message || err));
  }

  const accessToken = sessionData?.session?.access_token;
  if (fnName === 'create-user' && !accessToken) {
    throw new Error('Sesi login tidak ditemukan/kedaluwarsa. Keluar lalu masuk kembali menggunakan akun Admin, Super Admin, atau Ketua.');
  }

  const headers = {
    'Content-Type': 'application/json',
    'apikey': sbConfig.anonKey,
    ...extraHeaders
  };
  if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;

  const endpoint = `${sbConfig.url.replace(/\/$/, '')}/functions/v1/${encodeURIComponent(fnName)}`;
  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      mode: 'cors',
      headers,
      body: JSON.stringify(payload),
      cache: 'no-store'
    });
  } catch (err) {
    const detail = String(err?.message || err || 'NetworkError');
    throw new Error(`Tidak dapat terhubung ke Edge Function '${fnName}'. Periksa apakah fungsi dengan nama persis '${fnName}' sudah Deploy, lalu periksa CORS dan koneksi internet. Detail browser: ${detail}`);
  }

  const rawText = await res.text();
  let json = {};
  try { json = rawText ? JSON.parse(rawText) : {}; }
  catch (_) { json = { raw: rawText }; }

  if (!res.ok) {
    const serverMessage = json.error || json.message || json.msg || json.raw;
    throw new Error(serverMessage || `Edge Function '${fnName}' mengembalikan HTTP ${res.status}.`);
  }
  return { ok: true, data: json, status: res.status };
}

async function pushRecordToEdgeSheets(type, table, record) {
  if (!sheetsConfig.autoSync) return;
  try {
    await callEdgeFunction(
      'sync-to-sheet',
      { type, table, record },
      { 'x-kbi-sync-secret': sheetsConfig.secret || '' }
    );
  } catch (err) {
    console.warn('Fallback sinkronisasi Apps Script langsung:', err.message);
    triggerAutoSheetSync(`${table}_${type}`);
  }
}

async function syncAdminUsersFromEdge() {
  if (!sb || usingDemo || !isSuperAdmin()) return;
  try {
    const res = await callEdgeFunction('admin-user', { action: 'list' });
    if (res.ok && Array.isArray(res.data?.users)) {
      res.data.users.forEach(u => {
        const idx = db.localUsers.findIndex(
          x => x.id === u.id || (x.email && x.email.toLowerCase() === (u.email || '').toLowerCase())
        );
        const mapped = {
          id: u.id,
          memberNo: u.username || 'USR',
          fullName: mapLegacyMemberName(u.full_name || u.email || 'Pengguna'),
          email: u.email || '',
          password: idx >= 0 ? db.localUsers[idx].password : '',
          role: normalizeRole(u.role || 'Anggota'),
          status: idx >= 0 ? (db.localUsers[idx].status || 'Aktif') : 'Aktif',
          isRemote: true
        };
        if (idx >= 0) db.localUsers[idx] = { ...db.localUsers[idx], ...mapped };
        else db.localUsers.push(mapped);
      });
      saveLocal();
    }
  } catch (err) {
    console.warn('admin-user list skip:', err.message);
  }
}


async function syncAllToGoogleSheets(silent = false, extraAction = 'sync_all') {
  if (!sheetsConfig.url) {
    if (!silent) toast(appLang === 'en' ? 'Google Sheets Apps Script URL is not configured.' : 'URL Google Sheets Apps Script belum terpasang.');
    return false;
  }
  try {
    const payload = {
      action: extraAction,
      secret: sheetsConfig.secret || '',
      'x-kbi-sync-secret': sheetsConfig.secret || '',
      cooperative: db.settings.name,
      synced_at: new Date().toISOString(),
      data: {
        members: db.members,
        savings: db.savings,
        loans: db.loans,
        payments: db.payments,
        cash: db.cash,
        approvals: db.approvals,
        documents: db.documents,
        shu: db.shu,
        password_reset_requests: db.passwordResetRequests,
        locked_user_alerts: db.lockedUserAlerts,
        notifications: db.remoteNotifications || [],
        users: (db.localUsers || []).map(u => ({
          id: u.id,
          memberNo: u.memberNo,
          fullName: u.fullName,
          email: u.email,
          role: normalizeRole(u.role),
          status: u.status
        }))
      }
    };
    const sep = sheetsConfig.url.includes('?') ? '&' : '?';
    const targetUrl = sheetsConfig.secret
      ? `${sheetsConfig.url}${sep}secret=${encodeURIComponent(sheetsConfig.secret)}`
      : sheetsConfig.url;

    await fetch(targetUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    sheetsConfig.lastSync = new Date().toLocaleString('id-ID');
    if (!silent) toast(appLang === 'en' ? 'Data successfully synced to Google Sheets!' : 'Data berhasil dikirim ke Google Sheets!');
    if (page === 'settings') render();
    return true;
  } catch (err) {
    if (!silent) toast('Gagal menyinkronkan ke Google Sheets: ' + (err.message || err));
    return false;
  }
}

async function syncEventToGoogleSheets(actionName, eventPayload) {
  if (!sheetsConfig.url) return false;
  try {
    const payload = {
      action: actionName,
      secret: sheetsConfig.secret || '',
      'x-kbi-sync-secret': sheetsConfig.secret || '',
      cooperative: db.settings.name,
      synced_at: new Date().toISOString(),
      payload: eventPayload,
      data: {
        members: db.members,
        savings: db.savings,
        loans: db.loans,
        payments: db.payments,
        cash: db.cash,
        approvals: db.approvals,
        documents: db.documents,
        shu: db.shu,
        password_reset_requests: db.passwordResetRequests,
        locked_user_alerts: db.lockedUserAlerts,
        notifications: db.remoteNotifications || [],
        users: (db.localUsers || []).map(u => ({
          id: u.id,
          memberNo: u.memberNo,
          fullName: u.fullName,
          email: u.email,
          role: normalizeRole(u.role),
          status: u.status
        }))
      }
    };
    const sep = sheetsConfig.url.includes('?') ? '&' : '?';
    const targetUrl = sheetsConfig.secret
      ? `${sheetsConfig.url}${sep}secret=${encodeURIComponent(sheetsConfig.secret)}`
      : sheetsConfig.url;

    await fetch(targetUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    sheetsConfig.lastSync = new Date().toLocaleString('id-ID');
    return true;
  } catch (_) {
    return false;
  }
}

function triggerAutoSheetSync(actionName = 'sync_all', eventPayload = null) {
  if (sheetsConfig.autoSync && sheetsConfig.url) {
    if (eventPayload) {
      syncEventToGoogleSheets(actionName, eventPayload);
    } else {
      syncAllToGoogleSheets(true, actionName);
    }
  }
}

let _realtimeChannel = null;
let _crossRolePollTimer = null;
let _lastKnownNotifFingerprint = '';

function getNotifFingerprint() {
  try {
    return getSystemNotifications().map(n => n.id + ':' + (n.title || '')).join('|');
  } catch (_) {
    return '';
  }
}

async function pullNotificationsFromSheets() {
  if (!sheetsConfig.url) return false;
  try {
    const sep = sheetsConfig.url.includes('?') ? '&' : '?';
    const url = `${sheetsConfig.url}${sep}action=get_notifications&secret=${encodeURIComponent(sheetsConfig.secret || '')}&t=${Date.now()}`;
    const res = await fetch(url, { method: 'GET', cache: 'no-store' });
    if (!res.ok) return false;
    const json = await res.json();
    const list = Array.isArray(json)
      ? json
      : (Array.isArray(json?.notifications)
        ? json.notifications
        : (Array.isArray(json?.data?.notifications) ? json.data.notifications : []));
    if (list.length) {
      db.remoteNotifications = Array.isArray(db.remoteNotifications) ? db.remoteNotifications : [];
      list.forEach(item => {
        const nid = String(item.id || item.notif_id || ('sh-' + (item.title || '') + '-' + (item.date || item.created_at || '')));
        if (!db.remoteNotifications.some(x => x.id === nid)) {
          db.remoteNotifications.unshift({
            id: nid,
            type: item.type || 'info',
            title: item.title || 'Notifikasi Sistem',
            meta: item.message || item.meta || '',
            date: item.date || (item.created_at ? new Date(item.created_at).toLocaleString('id-ID') : today()),
            targetRole: item.target_role ? normalizeRole(item.target_role) : 'ALL',
            recipientName: item.recipient_name || '',
            refId: item.ref_id || '',
            status: 'unread'
          });
        }
      });
      saveLocal();
      return true;
    }
  } catch (_) {}
  return false;
}

async function publishCrossDeviceNotification({ id, type, title, message, targetRole = 'ALL', recipientName = '', refId = '' }) {
  const notifId = (id && isValidUuid(id)) ? id : generateUuid();
  const createdAt = new Date().toISOString();
  const normTarget = targetRole === 'ALL' ? 'ALL' : normalizeRole(targetRole);
  const localItem = {
    id: notifId,
    type: type || 'info',
    title: title || 'Notifikasi Sistem',
    meta: message || '',
    date: new Date(createdAt).toLocaleString('id-ID'),
    targetRole: normTarget,
    recipientName: recipientName || '',
    refId: refId || '',
    status: 'unread'
  };

  db.remoteNotifications = Array.isArray(db.remoteNotifications) ? db.remoteNotifications : [];
  if (!db.remoteNotifications.some(x => x.id === notifId)) {
    db.remoteNotifications.unshift(localItem);
    saveLocal();
  }

  if (sb && !usingDemo) {
    try {
      await sb.from('notifications').upsert({
        id: notifId,
        type: localItem.type,
        title: localItem.title,
        message: localItem.meta,
        target_role: normTarget,
        recipient_name: localItem.recipientName,
        sender_name: getActiveUser().fullName || 'Sistem',
        ref_id: localItem.refId,
        status: 'unread',
        created_at: createdAt
      });
    } catch (_) {}
  }

  try {
    await syncEventToGoogleSheets('push_notification', {
      id: notifId,
      type: localItem.type,
      title: localItem.title,
      message: localItem.meta,
      target_role: normTarget,
      recipient_name: localItem.recipientName,
      ref_id: localItem.refId,
      created_at: createdAt
    });
  } catch (_) {}

  updateNotifDot();
}

function handleIncomingRealtimeUpdate() {
  const prevFp = _lastKnownNotifFingerprint;
  loadProfileAndData(true).then(() => {
    const nextFp = getNotifFingerprint();
    if (nextFp && nextFp !== prevFp && currentUser) {
      _lastKnownNotifFingerprint = nextFp;
      updateNotifDot();
      const newest = getSystemNotifications()[0];
      if (newest && !readNotifIds.includes(newest.id)) {
        toast('🔔 ' + newest.title);
      }
    }
  });
}


// ============================================================
// PUSH NOTIFIKASI & REGISTRASI DEVICE PER ROLE (SUPABASE + SW)
// ============================================================
const ROLE_PENGURUS = ["super_admin", "admin", "ketua", "bendahara", "sekertaris"];
const ROLE_KEUANGAN_ADMIN = ["super_admin", "admin", "bendahara"];
let _roleNotifRealtimeChannel = null;

function toSnakeRole(roleRaw) {
  const norm = normalizeRole(roleRaw);
  if (norm === 'Super Admin') return 'super_admin';
  if (norm === 'Ketua') return 'ketua';
  if (norm === 'Admin') return 'admin';
  if (norm === 'Bendahara') return 'bendahara';
  if (norm === 'Sekretaris') return 'sekertaris';
  return 'anggota';
}

function resolveMemberUserId(memberId, memberName) {
  const targetName = normKey(memberName);
  const foundUser = (db.localUsers || []).find(
    u => (memberId && String(u.id) === String(memberId)) ||
         (memberId && u.memberNo && normKey(u.memberNo) === normKey(memberId)) ||
         (targetName && normKey(u.fullName) === targetName)
  );
  return foundUser ? foundUser.id : (memberId || null);
}

// Daftarkan perangkat HP saat login / ganti role / buka aplikasi
const KBI_VAPID_PUBLIC_KEY = "BFExqrYxAhuvPYah6tqlerYcc-6n5eA0rSntBpsJ1WRNNGzfCAC_TrUEW9y8AUUukH4XbUZC7IOz6xqEcEVHCz4";

function kbiUrlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map(ch => ch.charCodeAt(0)));
}

// Daftarkan perangkat menggunakan Web Push subscription yang valid.

async function registerDeviceForRole(
  supabaseClient,
  currentUser,
  activeRole
) {
  if (!supabaseClient || usingDemo || !currentUser || !activeRole) {
    return false;
  }

  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    console.error("Browser tidak mendukung Web Push.");
    return false;
  }

  if (Notification.permission !== "granted") {
    console.warn("Izin notifikasi belum diberikan.");
    return false;
  }

  try {
    // Ambil ID asli dari sesi Supabase Auth
    const { data: authData, error: authError } =
      await supabaseClient.auth.getUser();

    if (authError) throw authError;

    const authUser = authData?.user;

    if (!authUser?.id) {
      throw new Error("Sesi login Supabase tidak ditemukan.");
    }

    await navigator.serviceWorker.register("./sw.js");

    const registration = await navigator.serviceWorker.ready;

    let subscription =
      await registration.pushManager.getSubscription();

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey:
          kbiUrlBase64ToUint8Array(KBI_VAPID_PUBLIC_KEY)
      });
    }

    const serialized = subscription.toJSON();

    if (
      !serialized.endpoint ||
      !serialized.keys?.p256dh ||
      !serialized.keys?.auth
    ) {
      throw new Error("Data subscription perangkat tidak lengkap.");
    }

    const row = {
      user_id: authUser.id,
      username: authUser.email || currentUser.fullName || "",
      role: toSnakeRole(activeRole),
      endpoint: serialized.endpoint,
      p256dh: serialized.keys.p256dh,
      auth: serialized.keys.auth,
      is_active: true,
      updated_at: new Date().toISOString()
    };

    const { error } = await supabaseClient
      .from("push_subscriptions")
      .upsert(row, { onConflict: "endpoint" });

    if (error) throw error;

    localStorage.setItem("bumi_push_registered", "1");

    console.log("Perangkat berhasil terdaftar:", authUser.id);

    return true;

  } catch (err) {
    console.error(
      "Gagal mendaftarkan Web Push:",
      err?.message || err
    );

    return false;
  }
}


  

async function kirimNotifikasiKoperasi(supabaseClient, {
  kategori,
  judul,
  pesan,
  targetRoles = ROLE_KEUANGAN_ADMIN,
  targetUserId = null,
  referensiId = null
}) {
  if (!supabaseClient || usingDemo) return null;
  const { data, error } = await supabaseClient
    .from("notifikasi")
    .insert({
      kategori,
      judul,
      pesan,
      target_roles: targetRoles,
      target_user_id: targetUserId,
      referensi_id: referensiId
    })
    .select()
    .single();

  if (error) {
    console.error("Gagal menyimpan notifikasi:", error.message);
    return null;
  }

  // Panggil Edge Function untuk push notifikasi ke HP sesuai target_roles & target_user_id
  const pushBody = {
    event_type: kategori || "general",
    title: judul,
    body: pesan,
    target_roles: targetRoles.map(toSnakeRole),
    user_ids: targetUserId ? [targetUserId] : [],
    url: "./index.html",
    data: { notifikasi_id: data.id, referensi_id: referensiId }
  };
  supabaseClient.functions
    .invoke("push-notifikasi-role", { body: pushBody })
    .then(({ data: pushData, error: pushError }) => {
      if (pushError) console.warn("Push Edge Function gagal:", pushError.message);
      else if (pushData?.matched_subscriptions === 0) console.warn("Belum ada perangkat yang berlangganan push untuk role tujuan.");
    })
    .catch((err) => console.warn("Push Edge Function belum aktif/gagal:", err));

  return data;
}

// 1. SIMPANAN
async function onSimpananCreated(supabaseClient, trx) {
  await kirimNotifikasiKoperasi(supabaseClient, {
    kategori: "simpanan",
    judul: `Simpanan Baru - ${trx.namaAnggota}`,
    pesan: `${trx.jenisSimpanan} sebesar Rp ${Number(trx.nominal).toLocaleString("id-ID")} telah dicatat.`,
    targetRoles: ["super_admin", "admin", "bendahara", "anggota"],
    targetUserId: trx.userIdAnggota || null,
    referensiId: trx.id
  });
}

// 2. PENGAJUAN PINJAMAN -> masuk ke Ketua, Admin/Super Admin, & Anggota pengaju
async function onPengajuanPinjamanCreated(supabaseClient, pinjaman) {
  await kirimNotifikasiKoperasi(supabaseClient, {
    kategori: "pinjaman",
    judul: `Pengajuan Pinjaman ${pinjaman.kode}`,
    pesan: `${pinjaman.namaAnggota} mengajukan pinjaman Rp ${Number(pinjaman.nominal).toLocaleString("id-ID")}. Menunggu approval Ketua.`,
    targetRoles: ["super_admin", "admin", "ketua", "anggota"],
    targetUserId: pinjaman.userIdAnggota || null,
    referensiId: pinjaman.kode
  });
}

// 3. APPROVAL PINJAMAN (hanya oleh Ketua) -> masuk ke Anggota pemohon, Bendahara, Admin/Super Admin
async function onApprovalPinjamanUpdated(supabaseClient, pinjaman, statusApproval, catatan = "") {
  await kirimNotifikasiKoperasi(supabaseClient, {
    kategori: "approval",
    judul: `Status Pinjaman ${pinjaman.kode}: ${statusApproval}`,
    pesan: `Diproses oleh Ketua untuk ${pinjaman.namaAnggota} (Rp ${Number(pinjaman.nominal).toLocaleString("id-ID")})${catatan ? ` - Catatan: ${catatan}` : ""}.`,
    targetRoles: ["super_admin", "admin", "bendahara", "anggota"],
    targetUserId: pinjaman.userIdAnggota || null,
    referensiId: pinjaman.kode
  });
}

// 4. PEMBAYARAN ANGSURAN
async function onPembayaranAngsuranCreated(supabaseClient, angsuran) {
  await kirimNotifikasiKoperasi(supabaseClient, {
    kategori: "angsuran",
    judul: `Angsuran ${angsuran.kodePinjaman} - ${angsuran.namaAnggota}`,
    pesan: `Pembayaran angsuran${angsuran.keBulan ? ` ke-${angsuran.keBulan}` : ""} sebesar Rp ${Number(angsuran.nominal).toLocaleString("id-ID")} diterima.`,
    targetRoles: ["super_admin", "admin", "bendahara", "anggota"],
    targetUserId: angsuran.userIdAnggota || null,
    referensiId: angsuran.kodePinjaman
  });
}

// 5. KAS MASUK
async function onKasMasukCreated(supabaseClient, kas) {
  await kirimNotifikasiKoperasi(supabaseClient, {
    kategori: "kas_masuk",
    judul: `Kas Masuk: ${kas.sumber || "Penerimaan Kas"}`,
    pesan: `Kas masuk Rp ${Number(kas.nominal).toLocaleString("id-ID")}${kas.keterangan ? ` (${kas.keterangan})` : ""}.`,
    targetRoles: ["super_admin", "admin", "ketua", "bendahara"],
    referensiId: kas.id
  });
}

// 6. KAS KELUAR
async function onKasKeluarCreated(supabaseClient, kas) {
  await kirimNotifikasiKoperasi(supabaseClient, {
    kategori: "kas_keluar",
    judul: `Kas Keluar: ${kas.keperluan || "Pengeluaran Kas"}`,
    pesan: `Kas keluar Rp ${Number(kas.nominal).toLocaleString("id-ID")}${kas.keterangan ? ` (${kas.keterangan})` : ""}.`,
    targetRoles: ["super_admin", "admin", "ketua", "bendahara"],
    referensiId: kas.id
  });
}

// 7. BERITA
async function onBeritaPublished(supabaseClient, berita) {
  await kirimNotifikasiKoperasi(supabaseClient, {
    kategori: "berita",
    judul: `Berita Koperasi: ${berita.judul}`,
    pesan: berita.ringkasan || "Ada informasi berita terbaru dari Koperasi Bumi Impact.",
    targetRoles: ["super_admin", "admin", "ketua", "bendahara", "sekertaris", "anggota"],
    referensiId: berita.id
  });
}

function subscribeNotifikasiRealtime(supabaseClient, currentUser, activeRole, onNewNotif) {
  if (!supabaseClient || usingDemo || !currentUser || !activeRole) return null;

  if (_roleNotifRealtimeChannel) {
    try { supabaseClient.removeChannel(_roleNotifRealtimeChannel); } catch (_) {}
    _roleNotifRealtimeChannel = null;
  }

  const snakeRole = toSnakeRole(activeRole);
  const channel = supabaseClient
    .channel(`notif-role-${snakeRole}-${currentUser.id}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "notifikasi" },
      async (payload) => {
        const n = payload.new;
        const roles = Array.isArray(n.target_roles) ? n.target_roles : [];

        // Cek apakah notifikasi ini memang untuk role HP ini atau user ini
        const cocokRole = roles.includes(snakeRole);
        const cocokUser = n.target_user_id && String(n.target_user_id) === String(currentUser.id);

        if (!cocokRole && !cocokUser) return;

        // Perbarui UI lonceng / daftar notifikasi
        if (typeof onNewNotif === "function") {
          onNewNotif(n);
        }

        // Tampilkan notifikasi HP jika izin diberikan & halaman tidak sedang aktif difokuskan
        if ("Notification" in window && Notification.permission === "granted") {
          if (document.hidden && "serviceWorker" in navigator) {
            const reg = await navigator.serviceWorker.ready;
            reg.showNotification(n.judul, {
              body: n.pesan,
              tag: n.id,
              data: { url: "/" }
            });
          } else if (document.hidden) {
            new Notification(n.judul, { body: n.pesan });
          }
        }
      }
    )
    .subscribe();

  _roleNotifRealtimeChannel = channel;
  return channel;
}


// ============================================================
// NOTIFIKASI LINTAS HP (public.notifications Realtime + Izin Sistem HP)
// ============================================================
let _publicNotifChannel = null;

function getPhoneNotifPermissionStatus() {
  if (!("Notification" in window)) return "unsupported";
  return Notification.permission; // 'default', 'granted', 'denied'
}

async function requestPhoneSystemNotification() {
  if (!("Notification" in window)) {
    toast(appLang === 'en' ? 'This browser does not support system notifications.' : 'Browser/HP ini tidak mendukung notifikasi sistem.');
    return false;
  }
  try {
    const perm = await Notification.requestPermission();
    if ("serviceWorker" in navigator) {
      try {
        await navigator.serviceWorker.register("./sw.js");
      } catch (_) {}
    }
    if (perm === "granted") {
      let pushRegistered = false;
      if (sb && !usingDemo && currentUser) {
        pushRegistered = await registerDeviceForRole(sb, currentUser, currentUser.role);
      }
      if ("serviceWorker" in navigator) {
        try {
          const reg = await navigator.serviceWorker.ready;
          await reg.showNotification("KOPERASI BUMI IMPACT", {
            body: "Notifikasi Lintas HP aktif! Anda akan menerima pemberitahuan real-time di perangkat ini.",
            tag: "kbi-notif-active",
            icon: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(LOGO_SVG),
            badge: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(LOGO_SVG),
            data: { url: "./index.html" }
          });
        } catch (_) {
          new Notification("KOPERASI BUMI IMPACT", {
            body: "Notifikasi Lintas HP aktif!"
          });
        }
      }
      toast(pushRegistered
        ? (appLang === 'en' ? 'Push notifications are active on this device.' : 'Notifikasi lintas HP berhasil diaktifkan pada perangkat ini.')
        : (appLang === 'en' ? 'Browser permission is enabled, but device registration failed. Check Supabase connection and push_subscriptions table.' : 'Izin browser aktif, tetapi perangkat belum terdaftar. Periksa koneksi Supabase dan tabel push_subscriptions.'));
      if (document.getElementById('modalBackdrop')?.classList.contains('show')) {
        openNotificationCenter();
      }
      return true;
    } else if (perm === "denied") {
      toast(appLang === 'en' ? 'Notification permission blocked in browser settings.' : 'Izin notifikasi diblokir. Aktifkan izin notifikasi di pengaturan browser/HP Anda.');
    } else {
      toast(appLang === 'en' ? 'Notification permission dismissed.' : 'Permintaan izin notifikasi belum disetujui.');
    }
  } catch (err) {
    toast('Gagal meminta izin notifikasi HP: ' + (err && err.message ? err.message : err));
  }
  return false;
}

async function showPhoneSystemPush(title, body, tagId) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const iconUrl = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(LOGO_SVG);
  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && reg.showNotification) {
        await reg.showNotification(title || "KOPERASI BUMI IMPACT", {
          body: body || "Ada pembaruan baru di Koperasi Bumi Impact.",
          tag: tagId || ("kbi-" + Date.now()),
          icon: iconUrl,
          badge: iconUrl,
          vibrate: [200, 100, 200],
          data: { url: "./index.html" }
        });
        return;
      }
    }
    new Notification(title || "KOPERASI BUMI IMPACT", {
      body: body || "Ada pembaruan baru di Koperasi Bumi Impact.",
      icon: iconUrl,
      tag: tagId || ("kbi-" + Date.now())
    });
  } catch (_) {}
}

function subscribePublicNotificationsRealtime() {
  if (!sb || usingDemo || !currentUser) return;
  if (_publicNotifChannel) {
    try { sb.removeChannel(_publicNotifChannel); } catch (_) {}
    _publicNotifChannel = null;
  }

  _publicNotifChannel = sb
    .channel("public-notifications-cross-phone-" + (currentUser.id || "guest"))
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "notifications" },
      async (payload) => {
        const n = payload && payload.new;
        if (!n) return;
        const u = getActiveUser();
        const role = normalizeRole(u.role);
        const targetRole = n.target_role ? (n.target_role === "ALL" ? "ALL" : normalizeRole(n.target_role)) : "ALL";
        const matchRole = targetRole === "ALL" || targetRole === role || ((role === "Super Admin" || role === "Admin") && (targetRole === "Admin" || targetRole === "Ketua"));
        const matchUser = n.recipient_name && normKey(n.recipient_name) === normKey(u.fullName);

        if (!matchRole && !matchUser) return;

        const nid = String(n.id || ("notif-" + Date.now()));
        db.remoteNotifications = Array.isArray(db.remoteNotifications) ? db.remoteNotifications : [];
        if (!db.remoteNotifications.some(x => x.id === nid)) {
          db.remoteNotifications.unshift({
            id: nid,
            type: n.type || "info",
            title: n.title || "Notifikasi Koperasi",
            meta: n.message || "",
            date: n.created_at ? new Date(n.created_at).toLocaleString("id-ID") : today(),
            targetRole: targetRole,
            recipientName: n.recipient_name || "",
            refId: n.ref_id || "",
            status: n.status || "unread"
          });
          saveLocal();
        }
        updateNotifDot();
        toast("🔔 " + (n.title || "Notifikasi Baru"));
        await showPhoneSystemPush(n.title || "KOPERASI BUMI IMPACT", n.message || "", nid);
      }
    )
    .subscribe();
}

function startCrossRoleRealtimeSync() {
  subscribePublicNotificationsRealtime();
  _lastKnownNotifFingerprint = getNotifFingerprint();
  if (_crossRolePollTimer) clearInterval(_crossRolePollTimer);
  _crossRolePollTimer = setInterval(async () => {
    if (!currentUser || document.hidden) return;
    const prevFp = _lastKnownNotifFingerprint;
    if (sb && !usingDemo) {
      await loadProfileAndData(true);
    }
    await pullNotificationsFromSheets();
    const nextFp = getNotifFingerprint();
    if (nextFp && nextFp !== prevFp) {
      _lastKnownNotifFingerprint = nextFp;
      updateNotifDot();
      const newest = getSystemNotifications()[0];
      if (newest && !readNotifIds.includes(newest.id)) {
        toast('🔔 ' + newest.title);
      }
    }
  }, 8000);

  if (!sb || usingDemo || _realtimeChannel) return;
  try {
    _realtimeChannel = sb.channel('kbi-cross-role-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'password_reset_requests' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'approvals' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'savings_transactions' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'loans' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'installment_payments' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_transactions' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shu_distributions' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'financial_reports' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cooperative_settings' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifikasi' }, () => handleIncomingRealtimeUpdate())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'device_tokens' }, () => handleIncomingRealtimeUpdate())
      .subscribe();
  } catch (_) {}
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && currentUser) {
    manualRefreshAll(false);
  }
});
window.addEventListener('focus', () => {
  if (currentUser) {
    manualRefreshAll(false);
  }
});

async function loadProfileAndData(forceRefresh = false) {
  if (!sb || usingDemo) return;
  try {
    const [mRes, sRes, lRes, pRes, cRes, aRes, profRes, fpRes, notifRes, shuRes, finRepRes, cfgRes] = await Promise.all([
      sb.from('members').select('*').order('created_at', { ascending: false }),
      sb.from('savings_transactions').select('*').order('created_at', { ascending: false }),
      sb.from('loans').select('*').order('created_at', { ascending: false }),
      sb.from('installment_payments').select('*').order('created_at', { ascending: false }),
      sb.from('cash_transactions').select('*').order('created_at', { ascending: false }),
      sb.from('approvals').select('*').order('created_at', { ascending: false }),
      sb.from('profiles').select('*'),
      sb.from('password_reset_requests').select('*').order('created_at', { ascending: false }),
      sb.from('notifications').select('*').order('created_at', { ascending: false }),
      sb.from('shu_distributions').select('*').order('created_at', { ascending: false }),
      sb.from('financial_reports').select('*').order('updated_at', { ascending: false }),
      sb.from('cooperative_settings').select('*').limit(1)
    ]);

    if (!mRes.error && Array.isArray(mRes.data)) {
      db.members = mRes.data.map(r => ({
        id: r.id,
        no: r.member_number || r.member_no || r.no || '-',
        name: mapLegacyMemberName(r.full_name || r.name || 'Anggota'),
        nik: r.nik || '-',
        phone: r.phone || '-',
        address: r.address || '-',
        joinDate: r.joined_at || r.join_date || r.joined || today(),
        status: r.status || 'Aktif',
        role: normalizeRole(r.role || 'Anggota')
      }));
    }
    if (!sRes.error && Array.isArray(sRes.data)) {
      const localMap = new Map((db.savings || []).map(x => [x.id, x]));
      db.savings = sRes.data.map(r => {
        const loc = localMap.get(r.id) || {};
        const normType = kbiNormalizeSavingType(r.savings_type || r.type, r.kind);
        const isWithdraw = String(r.transaction_type || r.type || '').toLowerCase() === 'penarikan';
        return {
          id: r.id,
          memberId: r.member_id || r.memberId || '',
          memberName: mapLegacyMemberName(r.member_name || r.memberName || 'Anggota'),
          type: normType,
          docProofType: r.doc_proof_type || loc.docProofType || (isWithdraw ? 'Bukti penarikan simpanan' : 'Bukti setoran ' + normType.toLowerCase()),
          amount: Number(r.amount) || 0,
          date: r.transaction_date || r.date || r.tx_date || today(),
          note: r.description || r.note || '-',
          photos: Array.isArray(r.photos) && r.photos.length ? r.photos : (loc.photos || []),
          status: r.status || 'Terverifikasi'
        };
      });
    }
    if (!lRes.error && Array.isArray(lRes.data)) {
      const localMap = new Map((db.loans || []).map(x => [x.id, x]));
      db.loans = lRes.data.map(r => {
        const loc = localMap.get(r.id) || {};
        return {
          id: r.id,
          code: r.loan_number || r.no || r.loan_code || r.code || 'PNJ',
          memberId: r.member_id || '',
          memberName: mapLegacyMemberName(r.member_name || 'Anggota'),
          amount: Number(r.principal_amount ?? r.principal ?? r.amount) || 0,
          tenor: Number(r.tenor_months ?? r.term_months ?? r.tenor) || 6,
          margin: Number(r.interest_rate ?? r.rate ?? r.margin) || 1.5,
          purpose: r.purpose || '-',
          docProofType: r.doc_proof_type || loc.docProofType || 'Bukti pencairan pinjaman',
          date: r.loan_date || r.date || r.created_at?.slice(0,10) || today(),
          photos: Array.isArray(r.photos) && r.photos.length ? r.photos : (loc.photos || []),
          status: r.status || 'Menunggu Persetujuan'
        };
      });
    }
    if (!pRes.error && Array.isArray(pRes.data)) {
      const localMap = new Map((db.payments || []).map(x => [x.id, x]));
      db.payments = pRes.data.map((r, idx) => {
        const loc = localMap.get(r.id) || {};
        const amt = Number(r.paid_amount ?? r.amount) || 0;
        return {
          id: r.id,
          loanId: r.loan_id || r.loanId || '',
          loanCode: r.loan_no || r.loan_code || r.loanCode || r.code || 'PNJ-00' + (idx + 1),
          memberName: mapLegacyMemberName(r.member_name || r.memberName || 'Anggota'),
          ke: Number(r.installment_number ?? r.installment_no ?? r.ke ?? r.installmentNo) || (idx + 1),
          amount: amt,
          date: r.payment_date || r.date || r.paid_at || today(),
          method: r.method || r.payment_method || 'Transfer Bank',
          docProofType: r.doc_proof_type || loc.docProofType || 'Bukti pembayaran angsuran',
          photos: Array.isArray(r.photos) && r.photos.length ? r.photos : (loc.photos || []),
          status: r.status || (amt > 0 ? 'Terverifikasi' : 'Belum Lunas')
        };
      });
    }
    if (!cRes.error && Array.isArray(cRes.data)) {
      const localMap = new Map((db.cash || []).map(x => [x.id, x]));
      db.cash = cRes.data.map(r => {
        const loc = localMap.get(r.id) || {};
        const dir = r.direction || r.transaction_type || r.type || 'Masuk';
        const normDir = String(dir).toLowerCase().includes('keluar') || String(dir).toLowerCase() === 'out' ? 'Keluar' : 'Masuk';
        return {
          id: r.id,
          date: r.transaction_date || r.date || r.tx_date || today(),
          type: normDir,
          category: r.category || 'Operasional',
          docProofType: r.doc_proof_type || loc.docProofType || (normDir === 'Masuk' ? 'Bukti kas masuk' : 'Bukti kas keluar'),
          desc: r.description || r.desc || '-',
          amount: Number(r.amount) || 0,
          photos: Array.isArray(r.photos) && r.photos.length ? r.photos : (loc.photos || [])
        };
      });
    }
    if (!aRes.error && Array.isArray(aRes.data)) {
      db.approvals = aRes.data
        .filter(r => String(r.applicant || '').trim().toLowerCase() !== 'rizky pratama')
        .map(r => ({
          id: r.id,
          refId: r.ref_id || '',
          category: r.category || 'Keuangan',
          date: r.date || r.created_at?.slice(0,10) || today(),
          type: r.type || 'Pengajuan',
          applicant: mapLegacyMemberName(r.applicant || 'Anggota'),
          amount: Number(r.amount) || 0,
          note: r.note || '-',
          status: r.status || 'Menunggu',
          decidedBy: r.decided_by || ''
        }));
    }
    if (!profRes.error && Array.isArray(profRes.data) && profRes.data.length) {
      const remoteEmails = new Set(profRes.data.map(p => String(p.email || '').trim().toLowerCase()));
      const keptLocal = (db.localUsers || []).filter(u => !u.isRemote || remoteEmails.has(String(u.email || '').trim().toLowerCase()));
      const merged = [...keptLocal];
      profRes.data.forEach(p => {
        const em = String(p.email || '').trim().toLowerCase();
        const idx = merged.findIndex(x => String(x.email || '').trim().toLowerCase() === em || x.id === p.id);
        const mapped = {
          id: p.id,
          memberNo: p.member_no || 'USR',
          fullName: mapLegacyMemberName(p.full_name || p.email || 'Pengguna'),
          email: p.email || '',
          password: idx >= 0 ? merged[idx].password : '',
          role: normalizeRole(p.role || 'Anggota'),
          status: p.status || 'Aktif',
          isRemote: true
        };
        if (idx >= 0) merged[idx] = { ...merged[idx], ...mapped };
        else merged.push(mapped);
      });
      db.localUsers = merged;

      if (currentUser) {
        const me = merged.find(x => String(x.email || '').toLowerCase() === String(currentUser.email || '').toLowerCase() || x.id === currentUser.id);
        if (me && (me.status === 'Nonaktif' || me.status === 'Dihapus')) {
          logoutUser();
          toast('Akun Anda telah dinonaktifkan/dihapus oleh pengurus.');
          return;
        }
        if (me && normalizeRole(me.role) !== normalizeRole(currentUser.role)) {
          currentUser.role = normalizeRole(me.role);
          document.getElementById('userRoleDisplay').textContent = currentUser.role;
          try { sessionStorage.setItem('kbi_active_session', JSON.stringify(currentUser)); } catch (_) {}
        }
      }
    }
    if (fpRes && !fpRes.error && Array.isArray(fpRes.data)) {
      const mergedFp = [];
      const seenFp = new Set();
      fpRes.data.forEach(r => {
        const keyFp = String(r.id || '');
        if (keyFp) seenFp.add(keyFp);
        mergedFp.push({
          id: r.id,
          time: r.created_at ? new Date(r.created_at).toLocaleString('id-ID') : today(),
          date: r.created_at ? String(r.created_at).slice(0, 10) : today(),
          identifier: r.identifier || r.member_id || '-',
          fullName: mapLegacyMemberName(r.full_name || r.identifier || r.member_id || 'Anggota'),
          role: normalizeRole(r.role || 'Anggota'),
          note: r.note || r.reason || '-',
          targetRole: normalizeRole(r.target_role || 'Super Admin'),
          status: (r.status === 'pending' || !r.status) ? 'Menunggu' : (r.status === 'resolved' ? 'Selesai' : r.status)
        });
      });
      (db.passwordResetRequests || []).forEach(loc => {
        if (!seenFp.has(String(loc.id))) mergedFp.push(loc);
      });
      db.passwordResetRequests = mergedFp;
    }
    if (notifRes && !notifRes.error && Array.isArray(notifRes.data)) {
      const mergedNotifs = [];
      const seenNotifs = new Set();
      notifRes.data.forEach(n => {
        const nid = String(n.id || '');
        if (nid) seenNotifs.add(nid);
        mergedNotifs.push({
          id: n.id,
          type: n.type || 'info',
          title: n.title || 'Notifikasi Sistem',
          meta: n.message || '',
          date: n.created_at ? new Date(n.created_at).toLocaleString('id-ID') : today(),
          targetRole: n.target_role ? (n.target_role === 'ALL' ? 'ALL' : normalizeRole(n.target_role)) : 'ALL',
          recipientName: n.recipient_name || '',
          refId: n.ref_id || '',
          status: n.status || 'unread'
        });
      });
      (db.remoteNotifications || []).forEach(locN => {
        if (!seenNotifs.has(String(locN.id))) mergedNotifs.push(locN);
      });
      db.remoteNotifications = mergedNotifs;
    }
    if (shuRes && !shuRes.error && Array.isArray(shuRes.data)) {
      db.shu = shuRes.data.map(r => ({
        id: r.id,
        year: String(r.fiscal_year || r.year || db.settings.year || '2026'),
        memberId: r.member_id || '',
        memberName: mapLegacyMemberName(r.member_name || 'Anggota'),
        simpananTotal: Number(r.total_savings ?? r.simpanan_total) || 0,
        pinjamanTotal: Number(r.total_loans ?? r.pinjaman_total) || 0,
        jasaModal: Number(r.jasa_modal) || 0,
        jasaUsaha: Number(r.jasa_usaha) || 0,
        total: Number(r.total_shu ?? r.total) || 0,
        status: r.status || 'Siap Dibagikan'
      }));
    }
    if (cfgRes && !cfgRes.error && Array.isArray(cfgRes.data) && cfgRes.data.length) {
      const cfgRow = cfgRes.data[0];
      if (cfgRow.cooperative_name) db.settings.name = cfgRow.cooperative_name;
      if (cfgRow.fiscal_year) db.settings.year = String(cfgRow.fiscal_year);
      if (cfgRow.email) db.settings.email = cfgRow.email;
      if (cfgRow.phone) db.settings.phone = cfgRow.phone;
      if (cfgRow.address) db.settings.address = cfgRow.address;
      if (cfgRow.ketua_name) db.settings.ketuaName = cfgRow.ketua_name;
      if (cfgRow.bendahara_name) db.settings.bendaharaName = cfgRow.bendahara_name;
      if (cfgRow.sekretaris_name) db.settings.sekretarisName = cfgRow.sekretaris_name;
      if (cfgRow.aset_tetap != null) db.settings.asetTetap = Number(cfgRow.aset_tetap) || 0;
      if (cfgRow.hutang_lancar != null) db.settings.hutangLancar = Number(cfgRow.hutang_lancar) || 0;
      if (cfgRow.shu_jasa_modal_pct != null) db.shuConfig.jasaModalPct = Number(cfgRow.shu_jasa_modal_pct) || 40;
      if (cfgRow.shu_jasa_usaha_pct != null) db.shuConfig.jasaUsahaPct = Number(cfgRow.shu_jasa_usaha_pct) || 35;
      if (cfgRow.fiscal_year) db.shuConfig.year = String(cfgRow.fiscal_year);
    }
    if (finRepRes && !finRepRes.error && Array.isArray(finRepRes.data)) {
      db.financialSnapshots = finRepRes.data;
    }
    await syncAdminUsersFromEdge();
    normalizeLoadedRecords();
    saveLocal();
    updateNotifDot();
    if (forceRefresh) render();
  } catch (_) {}
}

function showAppForUser(userObj) {
  const normRole = normalizeRole(userObj.role);
  currentUser = { ...userObj, fullName: mapLegacyMemberName(userObj.fullName), role: normRole };
  try { sessionStorage.setItem('kbi_active_session', JSON.stringify(currentUser)); } catch (_) {}
  document.getElementById('loginScreen').classList.remove('show');
  document.getElementById('appShell').style.display = 'block';

  const initials = (currentUser.fullName || 'U').split(' ').map(s => s[0]).join('').slice(0,2).toUpperCase();
  document.getElementById('userAvatar').textContent = initials || 'U';
  document.getElementById('userNameDisplay').textContent = currentUser.fullName || currentUser.email;
  document.getElementById('userRoleDisplay').textContent = currentUser.role;

  const allowed = getAllowedPages(currentUser.role);
  document.querySelectorAll('.sidebar .nav[data-page]').forEach(btn => {
    const p = btn.getAttribute('data-page');
    btn.style.display = allowed.includes(p) ? 'flex' : 'none';
  });
  if (!allowed.includes(page)) page = allowed[0] || 'dashboard';
  updateLangSwitchUI();
  updateNotifDot();
  startCrossRoleRealtimeSync();
  if (sb && !usingDemo) {
    registerDeviceForRole(sb, currentUser, currentUser.role);
    subscribeNotifikasiRealtime(sb, currentUser, currentUser.role, (n) => {
      db.remoteNotifications = Array.isArray(db.remoteNotifications) ? db.remoteNotifications : [];
      if (!db.remoteNotifications.some(x => x.id === n.id)) {
        db.remoteNotifications.unshift({
          id: n.id,
          type: n.kategori || 'info',
          title: n.judul,
          meta: n.pesan,
          date: new Date(n.created_at || Date.now()).toLocaleString('id-ID'),
          targetRole: 'ALL',
          refId: n.referensi_id || '',
          status: 'unread'
        });
        saveLocal();
      }
      updateNotifDot();
      toast('🔔 ' + n.judul);
      showPhoneSystemPush(n.judul, n.pesan, n.id);
    });
  }
  render();
  manualRefreshAll(false);
}

function logoutUser() {
  currentUser = null;
  try { sessionStorage.removeItem('kbi_active_session'); } catch (_) {}
  if (sb && !usingDemo) {
    if (_roleNotifRealtimeChannel) {
      try { sb.removeChannel(_roleNotifRealtimeChannel); } catch (_) {}
      _roleNotifRealtimeChannel = null;
    }
    try { sb.auth.signOut(); } catch (_) {}
  }
  document.getElementById('appShell').style.display = 'none';
  document.getElementById('loginScreen').classList.add('show');
  const pwEl = document.getElementById('loginPassword');
  if (pwEl) pwEl.value = '';
}

window.handleLogin = async function(e) {
  try {
    return await window._handleLoginCore(e);
  } catch (err) {
    const errBox = document.getElementById('loginError');
    if (errBox) {
      errBox.textContent = 'Terjadi kendala saat masuk: ' + (err && err.message ? err.message : err);
      errBox.style.display = 'block';
    }
    return false;
  }
};

window._handleLoginCore = async function(e) {
  if (e && e.preventDefault) e.preventDefault();
  const identRaw = (document.getElementById('loginIdentifier')?.value || '').trim();
  const passRaw = document.getElementById('loginPassword')?.value || '';
  const errBox = document.getElementById('loginError');
  const submitBtn = document.querySelector('#loginForm button[type="submit"]');
  const showErr = (msg) => {
    if (errBox) {
      errBox.textContent = msg;
      errBox.style.display = 'block';
    }
  };
  if (errBox) errBox.style.display = 'none';

  if (!identRaw || !passRaw) {
    showErr('Masukkan Email / ID dan Password Anda.');
    return false;
  }

  const key = identRaw.toLowerCase();
  const deletedList = Array.isArray(db.deletedUsers) ? db.deletedUsers : [];
  const isDeleted = deletedList.some(d =>
    (d.email && String(d.email).trim().toLowerCase() === key) ||
    (d.memberNo && String(d.memberNo).trim().toLowerCase() === key)
  );
  if (isDeleted) {
    showErr('Akun Anda telah dihapus oleh Super Admin dan tidak dapat lagi masuk ke website Koperasi Bumi Impact.');
    return false;
  }

  const localMatch = (db.localUsers || []).find(u =>
    (u.email && String(u.email).trim().toLowerCase() === key) ||
    (u.memberNo && String(u.memberNo).trim().toLowerCase() === key) ||
    (u.fullName && String(u.fullName).trim().toLowerCase() === key)
  );

  if (localMatch && localMatch.status === 'Nonaktif') {
    showErr('Akun Anda telah dinonaktifkan dan tidak dapat masuk ke website Koperasi Bumi Impact. Hubungi Super Admin.');
    return false;
  }

  if (key.includes('demo')) {
    showErr('Akun demo tidak diizinkan. Gunakan akun yang terdaftar di Supabase.');
    return false;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Memeriksa akun...';
  }

  const withTimeout = (promise, ms = 6000) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))
  ]);

  let authNetworkError = false;
  let invalidCredentials = false;

  try {
    if (sb && !usingDemo && identRaw.includes('@')) {
      try {
        const lockCheck = await withTimeout(sb.rpc('check_login_lockout', { p_email: key }), 3500);
        if (!lockCheck.error && lockCheck.data && lockCheck.data.is_locked) {
          showErr('Akun terkunci (Nonaktif) karena 3x kesalahan password. Hubungi Super Admin.');
          return false;
        }
      } catch (_) {}

      try {
        const { data, error } = await withTimeout(sb.auth.signInWithPassword({ email: key, password: passRaw }), 6500);
        if (!error && data && data.user) {
          let prof = null;
          try {
            const pRes = await withTimeout(sb.from('profiles').select('*').eq('id', data.user.id).maybeSingle(), 3500);
            if (!pRes.error) prof = pRes.data;
          } catch (_) {}

          const sbEmailKey = String(data.user.email || key).trim().toLowerCase();
          const isSbDeleted = (Array.isArray(db.deletedUsers) ? db.deletedUsers : []).some(d =>
            (d.email && String(d.email).trim().toLowerCase() === sbEmailKey) ||
            (d.id && String(d.id) === String(data.user.id))
          );
          if (isSbDeleted || (prof && prof.status === 'Dihapus')) {
            try { await sb.auth.signOut(); } catch (_) {}
            showErr('Akun Anda telah dihapus oleh Super Admin dan tidak dapat lagi masuk ke website Koperasi Bumi Impact.');
            return false;
          }
          if (prof && prof.status === 'Nonaktif') {
            try { await sb.auth.signOut(); } catch (_) {}
            showErr('Akun Anda berstatus Nonaktif dan tidak dapat masuk ke website Koperasi Bumi Impact. Hubungi Super Admin.');
            return false;
          }

          const userObj = {
            id: data.user.id,
            memberNo: (prof && prof.member_no) || 'USR-01',
            fullName: mapLegacyMemberName((prof && prof.full_name) || data.user.user_metadata?.full_name || key.split('@')[0]),
            email: data.user.email || key,
            role: normalizeRole((prof && prof.role) || (key === 'laporanharian1234@gmail.com' ? 'Super Admin' : 'Anggota')),
            status: 'Aktif',
            isRemote: true
          };
          db.failedLoginAttempts = db.failedLoginAttempts || {};
          db.failedLoginAttempts[key] = 0;
          saveLocal();
          showAppForUser(userObj);
          toast('Berhasil masuk sebagai ' + userObj.fullName);
          return false;
        }

        if (error) {
          const errMsgLower = String(error.message || '').toLowerCase();
          const isNet = errMsgLower.includes('fetch') || errMsgLower.includes('network') || errMsgLower.includes('failed to fetch') || Number(error.status) >= 500 || Number(error.status) === 0;
          if (isNet) authNetworkError = true;
          else invalidCredentials = true;
        }
      } catch (netErr) {
        const m = String((netErr && netErr.message) || netErr || '').toLowerCase();
        if (m.includes('fetch') || m.includes('network') || m.includes('timeout') || !navigator.onLine) {
          authNetworkError = true;
        } else {
          invalidCredentials = true;
        }
      }
    } else {
      invalidCredentials = true;
    }

    if (authNetworkError) {
      showErr('Koneksi ke server Supabase lambat atau terputus. Pastikan internet stabil lalu coba tekan Masuk kembali.');
      return false;
    }

    if (invalidCredentials || !localMatch || String(localMatch.password || '') !== passRaw) {
      db.failedLoginAttempts = db.failedLoginAttempts || {};
      db.lockedUserAlerts = Array.isArray(db.lockedUserAlerts) ? db.lockedUserAlerts : [];
      const attempts = (db.failedLoginAttempts[key] || 0) + 1;
      db.failedLoginAttempts[key] = attempts;

      if (sb && !usingDemo && identRaw.includes('@')) {
        try { await withTimeout(sb.rpc('record_failed_login', { p_email: key }), 2500); } catch (_) {}
      }

      if (attempts >= 3) {
        if (localMatch && normalizeRole(localMatch.role) !== 'Super Admin') {
          localMatch.status = 'Nonaktif';
        }
        if (sb && !usingDemo && identRaw.includes('@')) {
          try { await withTimeout(sb.from('profiles').update({ status: 'Nonaktif' }).ilike('email', key), 2500); } catch (_) {}
        }
        const lockObj = {
          id: 'lock-' + Date.now(),
          identifier: identRaw,
          fullName: localMatch ? localMatch.fullName : identRaw,
          role: localMatch ? localMatch.role : 'Anggota',
          time: new Date().toLocaleString('id-ID'),
          resolved: false
        };
        db.lockedUserAlerts.unshift(lockObj);
        saveLocal();
        await publishCrossDeviceNotification({
          id: lockObj.id,
          type: 'account_locked',
          title: 'Akun Terkunci (3x Salah Sandi): ' + lockObj.fullName,
          message: `Email/ID: ${lockObj.identifier} (${lockObj.role}) otomatis dinonaktifkan.`,
          targetRole: 'Super Admin',
          refId: lockObj.id
        });
        try { await syncEventToGoogleSheets('account_locked', lockObj); } catch (_) {}
        showErr('Akun dinonaktifkan otomatis karena 3 kali salah memasukkan password. Notifikasi telah dikirim ke Super Admin.');
      } else {
        saveLocal();
        const sisa = 3 - attempts;
        showErr(`Email/ID atau password tidak sesuai. Sisa percobaan: ${sisa} kali sebelum akun dinonaktifkan.`);
      }
    }
    return false;
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Masuk →';
    }
  }
};

function openForgotPasswordModal() {
  openModal('Lupa Password Masuk', `
    <div class="notice-box">Masukkan Email atau ID Anggota Anda. Permintaan reset sandi akan dikirim ke Super Admin untuk dibuatkan kata sandi baru.</div>
    <div class="field" style="margin-bottom:10px"><label>Email / ID Anggota</label><input id="fpIdentifier" placeholder="contoh: anggota@gmail.com"></div>
    <div class="field"><label>Catatan / No. WhatsApp</label><input id="fpNote" placeholder="Nomor HP aktif untuk konfirmasi"></div>
    <div class="modal-actions">
      <button type="button" class="btn" onclick="closeModal()">Batal</button>
      <button type="button" class="btn primary" onclick="submitForgotPassword()">Kirim Permintaan</button>
    </div>
  `);
}

async function submitForgotPassword() {
  const ident = (document.getElementById('fpIdentifier')?.value || '').trim();
  const note = (document.getElementById('fpNote')?.value || '').trim();
  if (!ident) return toast('Masukkan Email atau ID Anggota.');
  const found = (db.localUsers || []).find(u =>
    (u.email || '').toLowerCase() === ident.toLowerCase() ||
    (u.memberNo || '').toLowerCase() === ident.toLowerCase() ||
    (u.fullName || '').toLowerCase() === ident.toLowerCase()
  );
  const reqObj = {
    id: generateUuid(),
    time: new Date().toISOString(),
    date: today(),
    identifier: ident,
    fullName: found ? found.fullName : ident,
    role: found ? normalizeRole(found.role) : 'Anggota',
    note: note || '-',
    targetRole: 'Super Admin',
    status: 'Menunggu'
  };
  db.passwordResetRequests = Array.isArray(db.passwordResetRequests) ? db.passwordResetRequests : [];
  db.passwordResetRequests.unshift(reqObj);
  saveLocal();

  if (sb && !usingDemo) {
    try {
      await sb.from('password_reset_requests').insert({
        id: reqObj.id,
        identifier: reqObj.identifier,
        member_id: found ? (found.memberNo || ident) : ident,
        full_name: reqObj.fullName,
        role: reqObj.role,
        note: reqObj.note,
        target_role: 'Super Admin',
        status: 'Menunggu',
        created_at: reqObj.time
      });
    } catch (_) {}
  }

  await publishCrossDeviceNotification({
    id: 'notif-' + reqObj.id,
    type: 'password_reset',
    title: 'Permintaan Reset Sandi: ' + reqObj.fullName,
    message: `Akun: ${reqObj.identifier} (${reqObj.role}) • Catatan: ${reqObj.note}`,
    targetRole: 'Super Admin',
    refId: reqObj.id
  });

  try {
    await syncEventToGoogleSheets('password_reset', reqObj);
  } catch (_) {}

  updateNotifDot();
  closeModal();
  toast('Permintaan reset password terkirim ke semua perangkat Super Admin & Admin.');
}

function getSystemNotifications() {
  const u = getActiveUser();
  const role = normalizeRole(u.role);
  const list = [];

  if (role === 'Super Admin' || role === 'Admin') {
    (db.lockedUserAlerts || []).filter(a => !a.resolved).forEach(a => {
      list.push({
        id: a.id,
        title: `Akun Terkunci (3x Salah Sandi): ${a.fullName}`,
        meta: `Email/ID: ${a.identifier} (${a.role}) otomatis dinonaktifkan.`,
        date: a.time,
        actionLabel: role === 'Super Admin' ? (appLang === 'en' ? 'Reactivate' : 'Aktifkan Kembali') : '',
        actionFn: role === 'Super Admin' ? `reactivateLockedAccount('${String(a.identifier || '').replace(/'/g, "\\'")}', '${a.id}')` : ''
      });
    });

    (db.passwordResetRequests || []).filter(r => r.status === 'Menunggu' || r.status === 'pending').forEach(r => {
      list.push({
        id: r.id,
        title: `Permintaan Reset Sandi: ${r.fullName}`,
        meta: `Akun: ${r.identifier} (${r.role || 'Anggota'}) • Catatan: ${r.note}`,
        date: r.time || r.date,
        actionLabel: role === 'Super Admin' ? (appLang === 'en' ? 'Reset Password' : 'Reset Sandi') : '',
        actionFn: role === 'Super Admin' ? `closeModal();go('settings')` : ''
      });
    });
  }

  (db.approvals || []).forEach(ap => {
    if (ap.status === 'Menunggu') {
      if (role === 'Ketua' || role === 'Super Admin' || role === 'Admin' ||
          (role === 'Bendahara' && ap.category === 'Keuangan') ||
          (role === 'Sekretaris' && (ap.category === 'Dokumen' || ap.category === 'Administrasi')) ||
          (role === 'Anggota' && normKey(ap.applicant) === normKey(u.fullName))) {
        list.push({
          id: ap.id,
          title: `Menunggu Approval: ${ap.type}`,
          meta: `${ap.applicant} mengajukan ${ap.amount ? money(ap.amount) : ''} — ${ap.note}`,
          date: ap.date,
          actionLabel: role === 'Ketua' ? (appLang === 'en' ? 'Review Approval' : 'Tinjau Approval') : '',
          actionFn: role === 'Ketua' ? `closeModal();go('approvals')` : ''
        });
      }
    } else if (role === 'Anggota' && normKey(ap.applicant) === normKey(u.fullName)) {
      list.push({
        id: ap.id + '-' + ap.status,
        title: `Status Pengajuan (${ap.status}): ${ap.type}`,
        meta: `${ap.note}${ap.decidedBy ? ' • Oleh: ' + ap.decidedBy : ''}`,
        date: ap.date,
        actionLabel: appLang === 'en' ? 'View' : 'Lihat',
        actionFn: `closeModal();go('approvals')`
      });
    }
  });

  (db.remoteNotifications || []).forEach(rn => {
    if (list.some(x => x.id === rn.id || (rn.refId && x.id === rn.refId))) return;
    const matchRole = rn.targetRole === 'ALL' || rn.targetRole === role || ((role === 'Super Admin' || role === 'Admin') && (rn.targetRole === 'Admin' || rn.targetRole === 'Ketua'));
    const matchUser = rn.recipientName && normKey(rn.recipientName) === normKey(u.fullName);
    if (matchRole || matchUser) {
      list.push({
        id: rn.id,
        title: rn.title,
        meta: rn.meta,
        date: rn.date,
        actionLabel: '',
        actionFn: ''
      });
    }
  });

  return list;
}

function updateNotifDot() {
  const dot = document.getElementById('notifDot');
  if (!dot) return;
  const items = getSystemNotifications();
  const hasUnread = items.some(it => !readNotifIds.includes(it.id));
  dot.style.display = hasUnread ? 'block' : 'none';
}

async function openNotificationCenter() {
  if (sb && !usingDemo) {
    await loadProfileAndData(false);
  }
  await pullNotificationsFromSheets();
  const items = getSystemNotifications();
  items.forEach(it => { if (!readNotifIds.includes(it.id)) readNotifIds.push(it.id); });
  localStorage.setItem('kbi_read_notifs', JSON.stringify(readNotifIds));
  updateNotifDot();

  const html = items.length ? items.map(it => `
    <div class="notif-card-item unread">
      <div>
        <div class="notif-card-title">${it.title} <span class="notif-pill-new">${appLang === 'en' ? 'New' : 'Baru'}</span></div>
        <div class="notif-card-meta">${it.meta}</div>
        <div class="notif-card-date">${it.date}</div>
      </div>
      ${it.actionLabel && it.actionFn ? `<button type="button" class="tiny" onclick="${it.actionFn}">${it.actionLabel}</button>` : ''}
    </div>
  `).join('') : `<div class="empty">${appLang === 'en' ? 'No new notifications at the moment.' : 'Belum ada notifikasi baru saat ini.'}</div>`;

  const permStatus = getPhoneNotifPermissionStatus();
  const notifBannerHtml = `
    <div class="notice-box" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;border-color:${permStatus === 'granted' ? '#86efac' : '#c4b5fd'};background:${permStatus === 'granted' ? '#f0fdf4' : '#faf8ff'}">
      <div style="flex:1;min-width:190px">
        <b style="color:var(--ink)">${permStatus === 'granted' ? '✅ Notifikasi Sistem HP Aktif' : '📲 Notifikasi Lintas HP (Supabase Realtime)'}</b><br>
        <span>${permStatus === 'granted'
          ? (appLang === 'en' ? 'This device receives real-time push alerts from public.notifications even when switching phones.' : 'Perangkat ini terhubung ke tabel public.notifications dan menerima notifikasi sistem HP secara real-time.')
          : (appLang === 'en' ? 'Enable phone system notifications so you get instant alerts across different devices.' : 'Aktifkan izin notifikasi HP agar pemberitahuan tetap masuk di HP anggota yang berbeda-beda.')}</span>
      </div>
      ${permStatus === 'granted'
        ? `<span class="status" style="background:#dcfce7;color:#166534">● Aktif</span>`
        : `<button type="button" class="btn primary" onclick="requestPhoneSystemNotification()">🔔 Aktifkan Notif HP</button>`}
    </div>
  `;
  openModal(appLang === 'en' ? 'Notification & Security Center' : 'Pusat Notifikasi & Keamanan Lintas Perangkat', `${notifBannerHtml}${html}<div class="modal-actions"><button type="button" class="btn" onclick="manualRefreshAll(true)">↻ Sinkronkan</button><button type="button" class="btn" onclick="closeModal()">${appLang === 'en' ? 'Close' : 'Tutup'}</button></div>`);
}

async function reactivateLockedAccount(identifier, alertId) {
  const key = (identifier || '').toLowerCase();
  db.failedLoginAttempts[key] = 0;
  const u = db.localUsers.find(x => (x.email || '').toLowerCase() === key || (x.memberNo || '').toLowerCase() === key);
  if (u) u.status = 'Aktif';
  if (alertId) {
    const al = db.lockedUserAlerts.find(x => x.id === alertId);
    if (al) al.resolved = true;
  } else {
    db.lockedUserAlerts.forEach(x => { if ((x.identifier || '').toLowerCase() === key) x.resolved = true; });
  }
  saveLocal();

  if (sb && !usingDemo && key.includes('@')) {
    try { await sb.rpc('super_admin_reactivate_user', { p_email: key }); } catch (_) {}
    try { await sb.from('profiles').update({ status: 'Aktif', failed_login_attempts: 0, locked_at: null }).ilike('email', key); } catch (_) {}
  }
  writeAudit('Aktivasi Akun', `Mengaktifkan kembali akun ${identifier}`);
  updateNotifDot();
  render();
  toast(`Akun ${identifier} berhasil diaktifkan kembali.`);
}

function generateStrongRandomPassword(len = 12) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const nums = '23456789';
  const syms = '@#$%&*!?';
  const all = upper + lower + nums + syms;
  let res = [
    upper[Math.floor(Math.random() * upper.length)],
    lower[Math.floor(Math.random() * lower.length)],
    nums[Math.floor(Math.random() * nums.length)],
    syms[Math.floor(Math.random() * syms.length)]
  ];
  for (let i = res.length; i < len; i++) {
    res.push(all[Math.floor(Math.random() * all.length)]);
  }
  return res.sort(() => Math.random() - 0.5).join('');
}

function accountModal() {
  const u = getActiveUser();
  const initialRandom = generateStrongRandomPassword(12);
  openModal(appLang === 'en' ? 'Account & Password Privacy Settings' : 'Pengaturan Akun & Privasi Sandi', `
    <div class="notice-box">
      ${appLang === 'en'
        ? 'You can update your display name and change your own account password (custom or auto-generated) to protect your privacy.'
        : 'Anda dapat mengubah nama tampilan serta mengganti kata sandi akun Anda sendiri (tulis manual maupun acak otomatis) untuk menjaga privasi akun dari Admin.'}
    </div>
    <div class="form-grid">
      <div class="field"><label>${appLang === 'en' ? 'Full Name' : 'Nama Lengkap'}</label><input id="selfFullName" value="${u.fullName || ''}"></div>
      <div class="field"><label>${appLang === 'en' ? 'Role / Position' : 'Role / Jabatan'}</label><input value="${u.role || 'Anggota'}" disabled></div>
      <div class="field full"><label>Email / ID Login</label><input value="${u.email || '-'}" disabled></div>
    </div>

    <div style="margin-top:14px;padding:14px;border:1px solid var(--line);border-radius:16px;background:#faf8ff">
      <div style="font-size:12px;font-weight:800;color:var(--ink);margin-bottom:8px">${appLang === 'en' ? 'New Password Mode' : 'Mode Kata Sandi Baru'}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
        <button type="button" id="btnModeCustom" class="btn primary" style="padding:7px 12px;font-size:11px" onclick="switchSelfPassMode('custom')">✍️ ${appLang === 'en' ? 'Custom Password' : 'Tulis Password Sendiri'}</button>
        <button type="button" id="btnModeRandom" class="btn" style="padding:7px 12px;font-size:11px" onclick="switchSelfPassMode('random')">🎲 ${appLang === 'en' ? 'Random Auto Password' : 'Password Acak Otomatis'}</button>
      </div>

      <div id="customPassBox">
        <div class="field" style="margin-bottom:10px">
          <label>${appLang === 'en' ? 'New Password (Min. 6 characters)' : 'Password Baru (Minimal 6 karakter)'}</label>
          <div style="display:flex;gap:6px">
            <input id="selfCustomPass" type="password" placeholder="${appLang === 'en' ? 'Enter your new password' : 'Ketik password baru yang Anda inginkan'}">
            <button type="button" class="tiny" onclick="const inp=document.getElementById('selfCustomPass');inp.type=inp.type==='password'?'text':'password'">👁</button>
          </div>
        </div>
        <div class="field">
          <label>${appLang === 'en' ? 'Confirm New Password' : 'Konfirmasi Password Baru'}</label>
          <input id="selfCustomPassConfirm" type="password" placeholder="${appLang === 'en' ? 'Repeat your new password' : 'Ulangi password baru Anda'}">
        </div>
      </div>

      <div id="randomPassBox" style="display:none">
        <div class="field">
          <label>${appLang === 'en' ? 'Strong Random Password (Copy before saving)' : 'Password Acak Kuat (Simpan/Salin sebelum menyimpan)'}</label>
          <div style="display:flex;gap:6px">
            <input id="selfRandomPass" type="text" value="${initialRandom}" readonly style="font-family:monospace;font-weight:800;letter-spacing:.6px;background:#fff">
            <button type="button" class="tiny" onclick="document.getElementById('selfRandomPass').value=generateStrongRandomPassword(12)">🎲 ${appLang === 'en' ? 'Regenerate' : 'Acak Ulang'}</button>
            <button type="button" class="tiny" onclick="copySelfRandomPass()">📋 ${appLang === 'en' ? 'Copy' : 'Salin'}</button>
          </div>
        </div>
      </div>
    </div>

    <div class="modal-actions">
      <button type="button" class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button type="button" class="btn primary" onclick="saveSelfAccountChanges()">${appLang === 'en' ? 'Save Account Changes' : 'Simpan Perubahan Akun'}</button>
    </div>
  `);
  window._selfPassMode = 'custom';
}

function switchSelfPassMode(mode) {
  window._selfPassMode = mode;
  const cBox = document.getElementById('customPassBox');
  const rBox = document.getElementById('randomPassBox');
  const bC = document.getElementById('btnModeCustom');
  const bR = document.getElementById('btnModeRandom');
  if (cBox) cBox.style.display = mode === 'custom' ? 'block' : 'none';
  if (rBox) rBox.style.display = mode === 'random' ? 'block' : 'none';
  if (bC) bC.className = mode === 'custom' ? 'btn primary' : 'btn';
  if (bR) bR.className = mode === 'random' ? 'btn primary' : 'btn';
}

function copySelfRandomPass() {
  const inp = document.getElementById('selfRandomPass');
  if (!inp) return;
  inp.select();
  try { document.execCommand('copy'); } catch (_) {}
  toast(appLang === 'en' ? 'Random password copied to clipboard!' : 'Password acak disalin ke clipboard!');
}

async function saveSelfAccountChanges() {
  const u = getActiveUser();
  const newName = (document.getElementById('selfFullName')?.value || '').trim();
  const mode = window._selfPassMode || 'custom';
  let newPass = '';

  if (mode === 'custom') {
    const p1 = document.getElementById('selfCustomPass')?.value || '';
    const p2 = document.getElementById('selfCustomPassConfirm')?.value || '';
    if (p1 || p2) {
      if (p1.length < 6) return toast('Password baru minimal 6 karakter.');
      if (p1 !== p2) return toast('Konfirmasi password tidak cocok.');
      newPass = p1;
    }
  } else {
    newPass = (document.getElementById('selfRandomPass')?.value || '').trim();
    if (!newPass) return toast('Password acak tidak boleh kosong.');
  }

  if (newName) {
    u.fullName = newName;
    currentUser.fullName = newName;
    document.getElementById('userNameDisplay').textContent = newName;
  }

  const localRec = db.localUsers.find(x => (x.email || '').toLowerCase() === (u.email || '').toLowerCase() || x.id === u.id);
  if (localRec) {
    if (newName) localRec.fullName = newName;
    if (newPass) localRec.password = newPass;
  }

  if (sb && !usingDemo) {
    try {
      if (newPass) {
        const { error } = await sb.auth.updateUser({ password: newPass });
        if (error) return toast('Gagal memperbarui sandi di server: ' + error.message);
      }
      if (newName && u.id) {
        await sb.from('profiles').update({ full_name: newName }).eq('id', u.id);
      }
    } catch (_) {}
  }

  try { sessionStorage.setItem('kbi_active_session', JSON.stringify(currentUser)); } catch (_) {}
  saveLocal();
  writeAudit('Ubah Akun Mandiri', `${u.email} memperbarui profil/sandi pribadinya`);
  closeModal();
  render();
  toast(newPass ? 'Profil dan kata sandi baru Anda berhasil disimpan!' : 'Nama profil berhasil diperbarui.');
}

async function manualRefreshAll(showToastMsg = false) {
  if (sb && !usingDemo) {
    await loadProfileAndData(true);
  }
  await pullNotificationsFromSheets();
  updateNotifDot();
  render();
  if (showToastMsg) toast(appLang === 'en' ? 'Latest data & notifications synced across devices.' : 'Data & notifikasi lintas perangkat berhasil dimuat ulang.');
}

async function go(p) {
  const allowed = getAllowedPages(getActiveUser().role);
  if (!allowed.includes(p)) {
    toast(appLang === 'en' ? 'You do not have permission to access that page.' : 'Anda tidak memiliki akses ke halaman tersebut.');
    return;
  }
  page = p;
  document.querySelectorAll('.sidebar .nav[data-page]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-page') === p);
  });
  const titleEl = document.getElementById('pageTitle');
  if (titleEl) titleEl.textContent = getPageTitleByKey(p);
  toggleSidebar(false);
  render();
  if (sb && !usingDemo) {
    await loadProfileAndData(true);
  }
}

document.querySelectorAll('.sidebar .nav[data-page]').forEach(btn => {
  btn.addEventListener('click', () => go(btn.getAttribute('data-page')));
});

function getRealTimeCashSeries(rangeMode = '6m') {
  const monthNamesId = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const monthNamesEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mNames = appLang === 'en' ? monthNamesEn : monthNamesId;
  const now = new Date();
  const buckets = [];

  if (rangeMode === 'all') {
    const map = new Map();
    (db.cash || []).forEach(c => {
      const ym = String(c.date || today()).slice(0, 7);
      if (!map.has(ym)) map.set(ym, { ym, inVal: 0, outVal: 0 });
      const b = map.get(ym);
      if (c.type === 'Masuk') b.inVal += Number(c.amount) || 0;
      else if (c.type === 'Keluar') b.outVal += Number(c.amount) || 0;
    });
    const sorted = Array.from(map.values()).sort((a, b) => a.ym.localeCompare(b.ym));
    if (!sorted.length) {
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        buckets.push({ label: mNames[d.getMonth()], inVal: 0, outVal: 0 });
      }
    } else {
      sorted.slice(-12).forEach(item => {
        const parts = item.ym.split('-');
        const mIdx = Math.max(0, Math.min(11, (parseInt(parts[1], 10) || 1) - 1));
        buckets.push({ label: `${mNames[mIdx]} '${parts[0].slice(2)}`, inVal: item.inVal, outVal: item.outVal });
      });
    }
    return buckets;
  }

  const count = rangeMode === '12m' ? 12 : 6;
  const activeDates = (db.cash || []).map(c => String(c.date || '')).filter(Boolean).sort();
  let anchorDate = now;
  if (activeDates.length) {
    const latestStr = activeDates[activeDates.length - 1];
    const parsed = new Date(latestStr + 'T00:00:00');
    if (!isNaN(parsed.getTime())) anchorDate = parsed;
  }

  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(anchorDate.getFullYear(), anchorDate.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    let inVal = 0;
    let outVal = 0;
    (db.cash || []).forEach(c => {
      if (String(c.date || '').startsWith(ym)) {
        if (c.type === 'Masuk') inVal += Number(c.amount) || 0;
        else if (c.type === 'Keluar') outVal += Number(c.amount) || 0;
      }
    });
    buckets.push({
      label: rangeMode === '12m' ? `${mNames[d.getMonth()]}` : `${mNames[d.getMonth()]} ${d.getFullYear()}`,
      inVal,
      outVal
    });
  }
  return buckets;
}

function drawCashFlowChart() {
  const canvas = document.getElementById('cashChart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);

  const series = getRealTimeCashSeries(chartRange);
  const labels = series.map(s => s.label);
  const inVals = series.map(s => s.inVal);
  const outVals = series.map(s => s.outVal);
  const maxV = Math.max(...inVals, ...outVals, 1000000);

  const w = rect.width;
  const h = rect.height;
  const padL = 50, padR = 16, padT = 16, padB = 28;
  const chartW = w - padL - padR;
  const chartH = h - padT - padB;

  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = '#ece8fa';
  ctx.lineWidth = 1;
  ctx.font = '10px Inter, sans-serif';
  ctx.fillStyle = '#8f89ab';
  ctx.textAlign = 'left';

  for (let i = 0; i <= 4; i++) {
    const y = padT + (chartH / 4) * i;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    const rawStep = (maxV * (4 - i)) / 4;
    const lblY = rawStep >= 1000000
      ? (Math.round((rawStep / 1000000) * 10) / 10) + (appLang === 'en' ? 'M' : 'jt')
      : Math.round(rawStep / 1000) + 'k';
    ctx.fillText(lblY, 6, y + 3);
  }

  const groupW = chartW / Math.max(labels.length, 1);
  const barW = Math.min(20, groupW * 0.28);

  labels.forEach((lbl, idx) => {
    const cx = padL + groupW * idx + groupW / 2;
    const hIn = (inVals[idx] / maxV) * chartH;
    const hOut = (outVals[idx] / maxV) * chartH;

    ctx.fillStyle = '#7c3aed';
    if (hIn > 0) {
      ctx.beginPath();
      ctx.roundRect(cx - barW - 3, padT + chartH - hIn, barW, hIn, [5, 5, 0, 0]);
      ctx.fill();
    }

    ctx.fillStyle = '#f59e0b';
    if (hOut > 0) {
      ctx.beginPath();
      ctx.roundRect(cx + 3, padT + chartH - hOut, barW, hOut, [5, 5, 0, 0]);
      ctx.fill();
    }

    ctx.fillStyle = '#6d6988';
    ctx.textAlign = 'center';
    ctx.fillText(lbl, cx, h - 8);
  });
}

function dashboard() {
  const u = getActiveUser();
  const cfg = getRoleDashboardConfig(u.role);
  const rawEyebrow = appLang === 'en'
    ? (cfg.eyebrowEn || (u.role.toUpperCase() + ' DASHBOARD'))
    : (cfg.eyebrow || ('DASHBOARD ' + u.role.toUpperCase()));
  const rawTitle = appLang === 'en'
    ? (cfg.titleEn || 'Welcome, {name}')
    : (cfg.title || 'Selamat datang, {name}');
  const rawSub = appLang === 'en'
    ? (cfg.subtitleEn || cfg.subtitle || '')
    : (cfg.subtitle || '');

  const resolvedTitle = rawTitle.replace(/\{name\}/g, u.fullName || (appLang === 'en' ? 'User' : 'Pengguna'));
  const resolvedSub = rawSub.replace(/\{name\}/g, u.fullName || (appLang === 'en' ? 'User' : 'Pengguna'));

  const isMemberOnly = u.role === 'Anggota';
  const mySavings = isMemberOnly
    ? db.savings.filter(s => normKey(s.memberName) === normKey(u.fullName))
    : db.savings;
  const myLoans = isMemberOnly
    ? db.loans.filter(l => normKey(l.memberName) === normKey(u.fullName) && l.status === 'Disetujui')
    : db.loans.filter(l => l.status === 'Disetujui');

  const verifiedMySavings = mySavings.filter(s => kbiIsVerifiedStatus(s.status));
  const totalSimpanan = verifiedMySavings.reduce((a, b) => {
    const val = Number(b.amount) || 0;
    return b.docProofType === 'Bukti penarikan simpanan' ? a - val : a + val;
  }, 0);
  const totalKasMasuk = db.cash.filter(c => c.type === 'Masuk').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const totalKasKeluar = db.cash.filter(c => c.type === 'Keluar').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const saldoKas = totalKasMasuk - totalKasKeluar;
  const totalPinjamanAktif = myLoans.reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const activeMembersCount = db.members.filter(m => m.status === 'Aktif').length;

  const statCards = [];
  if (cfg.showTotalUsers) {
    statCards.push(`<div class="stat"><div class="stat-top"><span>${t('totalUsers')}</span><div class="stat-icon">👥</div></div><div class="stat-value">${db.localUsers.length}</div><div class="stat-foot">${appLang === 'en' ? 'Active system accounts' : 'Akun terdaftar di sistem'}</div></div>`);
  }
  if (cfg.showActiveMembers) {
    statCards.push(`<div class="stat"><div class="stat-top"><span>${t('activeMembers')}</span><div class="stat-icon">♙</div></div><div class="stat-value">${activeMembersCount}</div><div class="stat-foot">${appLang === 'en' ? 'Verified cooperative members' : 'Anggota aktif terverifikasi'}</div></div>`);
  }
  if (cfg.showTotalSavings) {
    statCards.push(`<div class="stat"><div class="stat-top"><span>${isMemberOnly ? (appLang === 'en' ? 'My Total Savings' : 'Total Simpanan Saya') : t('totalSavings')}</span><div class="stat-icon">▤</div></div><div class="stat-value">${money(totalSimpanan)}</div><div class="stat-foot">${mySavings.length} ${appLang === 'en' ? 'verified entries' : 'transaksi tercatat'}</div></div>`);
  }
  if (cfg.showCashBalance) {
    statCards.push(`<div class="stat"><div class="stat-top"><span>${isMemberOnly ? (appLang === 'en' ? 'My Active Loans' : 'Pinjaman Aktif Saya') : t('cashBalance')}</span><div class="stat-icon">◫</div></div><div class="stat-value">${money(isMemberOnly ? totalPinjamanAktif : saldoKas)}</div><div class="stat-foot">${isMemberOnly ? (myLoans.length + (appLang === 'en' ? ' active loans' : ' pinjaman berjalan')) : (appLang === 'en' ? 'Net cash position' : 'Posisi saldo kas bersih')}</div></div>`);
  }

  const gridColsStyle = statCards.length === 1 ? 'grid-template-columns:1fr' : (statCards.length === 2 ? 'grid-template-columns:repeat(2,minmax(0,1fr))' : '');

  const quickShortcuts = cfg.showQuickActions ? `
    <div class="panel">
      <div class="panel-head"><div><h3>${appLang === 'en' ? 'Quick Actions' : 'Akses Cepat Modul'}</h3><p>${appLang === 'en' ? 'Shortcuts based on your role permissions' : 'Pintasan menu utama sesuai hak akses jabatan Anda'}</p></div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${getAllowedPages(u.role).includes('members') ? `<button class="btn" onclick="go('members')">♙ ${t('navMembers')}</button>` : ''}
        ${getAllowedPages(u.role).includes('savings') ? `<button class="btn" onclick="go('savings')">▤ ${t('navSavings')}</button>` : ''}
        ${getAllowedPages(u.role).includes('loans') ? `<button class="btn" onclick="go('loans')">⇄ ${t('navLoans')}</button>` : ''}
        ${getAllowedPages(u.role).includes('installments') ? `<button class="btn" onclick="go('installments')">▣ ${t('navInstallments')}</button>` : ''}
        ${getAllowedPages(u.role).includes('cash') ? `<button class="btn" onclick="go('cash')">◫ ${t('navCash')}</button>` : ''}
        ${getAllowedPages(u.role).includes('reports') ? `<button class="btn" onclick="go('reports')">▥ ${t('navReports')}</button>` : ''}
      </div>
    </div>` : '';

  const chartPanel = cfg.showCashChart ? `
    <div class="panel">
      <div class="panel-head">
        <div><h3>${t('cashChartTitle')}</h3><p>${t('cashChartSub')}</p></div>
        <select class="period-select" onchange="chartRange=this.value;drawCashFlowChart()">
          <option value="6m" ${chartRange === '6m' ? 'selected' : ''}>${appLang === 'en' ? 'Last 6 Months' : '6 Bulan Terakhir'}</option>
          <option value="12m" ${chartRange === '12m' ? 'selected' : ''}>${appLang === 'en' ? 'Last 12 Months' : '12 Bulan Terakhir'}</option>
          <option value="all" ${chartRange === 'all' ? 'selected' : ''}>${appLang === 'en' ? 'All Recorded Months' : 'Semua Bulan Tercatat'}</option>
        </select>
      </div>
      <div class="chart-wrap"><canvas id="cashChart"></canvas></div>
      <div class="chart-legend">
        <span><i class="dot-in"></i> ${t('cashIn')}: <b>${money(totalKasMasuk)}</b></span>
        <span><i class="dot-out"></i> ${t('cashOut')}: <b>${money(totalKasKeluar)}</b></span>
        <span style="margin-left:auto;font-size:10.5px;color:#059669;font-weight:700">● Real-time (${db.cash.length} ${appLang === 'en' ? 'entries' : 'transaksi'})</span>
      </div>
    </div>` : '';

  const rolePanel = cfg.showRoleDist ? `
    <div class="panel">
      <div class="panel-head"><div><h3>${t('roleDistTitle')}</h3><p>${t('roleDistSub')}</p></div></div>
      <div class="role-list">
        ${Object.keys(ROLE_META).map(r => {
          const cnt = db.localUsers.filter(x => normalizeRole(x.role) === r).length;
          return `<div class="role-item">
            <div class="role-left">
              <div class="role-ico">${ROLE_META[r].icon}</div>
              <div><b>${r}</b><small>${appLang === 'en' ? ROLE_META[r].descEn : ROLE_META[r].desc}</small></div>
            </div>
            <div class="role-count">${cnt} ${appLang === 'en' ? 'account' : 'akun'}</div>
          </div>`;
        }).join('')}
      </div>
    </div>` : '';

  return `
    ${cfg.showWelcome ? `<section class="welcome" style="background:${cfg.bannerColor || 'linear-gradient(125deg,#7c3aed 0%,#6d28d9 58%,#5b21b6 100%)'}">
      <div>
        <div class="eyebrow">${rawEyebrow}</div>
        <h2>${resolvedTitle}</h2>
        <p>${resolvedSub}</p>
      </div>
    </section>` : ''}

    ${statCards.length ? `<div class="stats-col" style="${gridColsStyle}">${statCards.join('')}</div>` : ''}
    ${quickShortcuts}
    ${chartPanel}
    ${rolePanel}
  `;
}

function members() {
  const u = getActiveUser();
  const role = u.role;
  const canManageMembers = hasPerm('members', ['Kelola Penuh', 'Kelola']);
  const canSubmitReg = hasPerm('memberReg', ['Ajukan', 'Kelola', 'Kelola & Setujui']);
  const isPersonalOnly = role === 'Anggota';

  const visibleMembers = isPersonalOnly
    ? db.members.filter(m => normKey(m.name) === normKey(u.fullName) || normKey(m.no) === normKey(u.memberNo))
    : db.members;

  const permBadge = (ROLE_PERMISSIONS[role] && ROLE_PERMISSIONS[role].members) || 'Lihat';

  return `
    <div class="section-head">
      <div>
        <h2>${isPersonalOnly ? (appLang === 'en' ? 'My Membership Data' : 'Data Keanggotaan Pribadi') : t('navMembers')}</h2>
        <p>${appLang === 'en' ? 'Role Access' : 'Hak Akses Jabatan'} (${role}): <b>${permBadge}</b></p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${canManageMembers ? `<button class="btn primary" onclick="memberModal()">${t('btnAddMember')}</button>` : ''}
        ${canSubmitReg && !canManageMembers ? `<button class="btn primary" onclick="memberRegistrationModal()">${t('btnReqMember')}</button>` : ''}
      </div>
    </div>
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>${appLang === 'en' ? 'Member No.' : 'No. Anggota'}</th><th>${appLang === 'en' ? 'Full Name' : 'Nama Lengkap'}</th><th>NIK</th><th>${appLang === 'en' ? 'Phone' : 'No. HP'}</th><th>${appLang === 'en' ? 'Address' : 'Alamat'}</th><th>${appLang === 'en' ? 'Join Date' : 'Tgl Gabung'}</th><th>${t('lblStatus')}</th>${canManageMembers ? `<th>${t('lblAction')}</th>` : ''}</tr></thead>
          <tbody>
            ${visibleMembers.length ? visibleMembers.map(m => `<tr>
              <td><b>${m.no}</b></td>
              <td><b>${m.name}</b></td>
              <td>${m.nik || '-'}</td>
              <td>${m.phone || '-'}</td>
              <td>${m.address || '-'}</td>
              <td>${m.joinDate || '-'}</td>
              <td><span class="status ${m.status === 'Aktif' ? '' : 'bad'}">${m.status}</span></td>
              ${canManageMembers ? `<td><div class="actions">
                <button class="tiny" onclick="memberModal('${m.id}')">${appLang === 'en' ? 'Edit' : 'Edit'}</button>
                <button class="tiny" onclick="deleteMember('${m.id}')">${appLang === 'en' ? 'Delete' : 'Hapus'}</button>
              </div></td>` : ''}
            </tr>`).join('') : `<tr><td colspan="8" class="empty">${appLang === 'en' ? 'No membership records found.' : 'Data keanggotaan tidak ditemukan.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function memberRegistrationModal() {
  const u = getActiveUser();
  openModal(appLang === 'en' ? 'New Member Registration Request' : 'Pengajuan Pendaftaran Anggota Baru', `
    <div class="notice-box">${appLang === 'en' ? 'Member registration requests will be reviewed by Admin and approved by the Chairperson.' : 'Pengajuan pendaftaran anggota akan diteruskan ke Admin untuk verifikasi berkas dan Ketua Koperasi untuk persetujuan resmi.'}</div>
    <div class="form-grid">
      <div class="field"><label>${appLang === 'en' ? 'Applicant Full Name' : 'Nama Calon Anggota'}</label><input id="regName" value="${u.role === 'Anggota' ? u.fullName : ''}" placeholder="Nama lengkap sesuai KTP"></div>
      <div class="field"><label>NIK (16 Digit)</label><input id="regNik" placeholder="3603..."></div>
      <div class="field"><label>${appLang === 'en' ? 'Phone / WhatsApp' : 'No. Telepon / WA'}</label><input id="regPhone" placeholder="0812..."></div>
      <div class="field"><label>${appLang === 'en' ? 'Initial Principal Deposit (Rp)' : 'Setoran Pokok Awal (Rp)'}</label><input id="regDeposit" type="number" value="500000"></div>
      <div class="field full"><label>${appLang === 'en' ? 'Full Address' : 'Alamat Lengkap'}</label><textarea id="regAddr" placeholder="Alamat domisili"></textarea></div>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button class="btn primary" onclick="submitMemberRegistration()">${appLang === 'en' ? 'Submit Registration' : 'Ajukan Pendaftaran'}</button>
    </div>
  `);
}

async function submitMemberRegistration() {
  const name = document.getElementById('regName').value.trim();
  const nik = document.getElementById('regNik').value.trim();
  const phone = document.getElementById('regPhone').value.trim();
  const amount = Number(document.getElementById('regDeposit').value) || 500000;
  const addr = document.getElementById('regAddr').value.trim();
  if (!name || !nik) return toast('Nama lengkap dan NIK wajib diisi.');

  db.approvals.unshift({
    id: generateUuid(),
    refId: generateUuid(),
    date: today(),
    category: 'Administrasi',
    type: 'Pendaftaran Anggota Baru',
    applicant: name,
    amount,
    note: `NIK: ${nik} • HP: ${phone || '-'} • ${addr || '-'}`,
    status: 'Menunggu',
    metaMember: { name, nik, phone, address: addr }
  });
  const apRegObj = db.approvals[0];
  if (sb && !usingDemo && apRegObj) {
    try { await sb.from('approvals').insert({ id: apRegObj.id, ref_id: apRegObj.refId, category: apRegObj.category, date: apRegObj.date, type: apRegObj.type, applicant: apRegObj.applicant, amount: apRegObj.amount, note: apRegObj.note, status: apRegObj.status }); } catch (_) {}
  }
  saveLocal();
  if (apRegObj) {
    await publishCrossDeviceNotification({
      id: 'notif-' + apRegObj.id,
      type: 'member_registration',
      title: 'Pendaftaran Anggota Baru: ' + name,
      message: `NIK: ${nik} • Setoran Pokok ${money(amount)} menunggu persetujuan Ketua.`,
      targetRole: 'Ketua',
      refId: apRegObj.id
    });
    pushRecordToEdgeSheets('INSERT', 'approvals', apRegObj);
  }
  writeAudit('Ajukan Pendaftaran Anggota', `${name} (NIK: ${nik})`);
  closeModal();
  render();
  toast('Pengajuan pendaftaran anggota berhasil dikirim ke semua perangkat.');
}

function memberModal(id) {
  const m = db.members.find(x => x.id === id) || { no: 'AGT-00' + (db.members.length + 1), name: '', nik: '', phone: '', address: '', joinDate: today(), status: 'Aktif' };
  openModal(id ? (appLang === 'en' ? 'Edit Member Data' : 'Edit Data Anggota') : (appLang === 'en' ? 'Add New Member' : 'Tambah Anggota Baru'), `
    <div class="form-grid">
      <div class="field"><label>${appLang === 'en' ? 'Member No.' : 'No. Anggota'}</label><input id="mNo" value="${m.no}"></div>
      <div class="field"><label>${appLang === 'en' ? 'Full Name' : 'Nama Lengkap'}</label><input id="mName" value="${m.name}" placeholder="Nama lengkap anggota"></div>
      <div class="field"><label>NIK</label><input id="mNik" value="${m.nik}" placeholder="16 digit NIK"></div>
      <div class="field"><label>${appLang === 'en' ? 'Phone / WhatsApp' : 'No. Telepon / WA'}</label><input id="mPhone" value="${m.phone}" placeholder="0812..."></div>
      <div class="field"><label>${appLang === 'en' ? 'Join Date' : 'Tanggal Bergabung'}</label><input id="mJoin" type="date" value="${m.joinDate}"></div>
      <div class="field"><label>${appLang === 'en' ? 'Membership Status' : 'Status Keanggotaan'}</label><select id="mStatus"><option ${m.status==='Aktif'?'selected':''}>Aktif</option><option ${m.status==='Nonaktif'?'selected':''}>Nonaktif</option></select></div>
      <div class="field full"><label>${appLang === 'en' ? 'Full Address' : 'Alamat Lengkap'}</label><textarea id="mAddr">${m.address}</textarea></div>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button class="btn primary" onclick="saveMember('${id || ''}')">${appLang === 'en' ? 'Save Member' : 'Simpan Anggota'}</button>
    </div>
  `);
}

async function saveMember(id) {
  const obj = {
    id: (id && isValidUuid(id)) ? id : generateUuid(),
    no: document.getElementById('mNo').value.trim() || 'AGT',
    name: document.getElementById('mName').value.trim(),
    nik: document.getElementById('mNik').value.trim(),
    phone: document.getElementById('mPhone').value.trim(),
    joinDate: document.getElementById('mJoin').value || today(),
    status: document.getElementById('mStatus').value,
    address: document.getElementById('mAddr').value.trim(),
    role: 'Anggota'
  };
  if (!obj.name) return toast('Nama anggota wajib diisi.');

  if (sb && !usingDemo) {
    const payloadPrimary = {
      id: obj.id,
      member_number: obj.no,
      full_name: obj.name,
      nik: obj.nik || null,
      phone: obj.phone || null,
      address: obj.address || null,
      joined_at: obj.joinDate,
      status: obj.status
    };

    let { error } = await sb.from('members').upsert(payloadPrimary, { onConflict: 'id' });

    if (error && /column .* does not exist|Could not find the/i.test(error.message || '')) {
      const payloadAlt = {
        id: obj.id,
        member_no: obj.no,
        name: obj.name,
        nik: obj.nik || null,
        phone: obj.phone || null,
        address: obj.address || null,
        join_date: obj.joinDate,
        status: obj.status
      };
      const retry = await sb.from('members').upsert(payloadAlt, { onConflict: 'id' });
      error = retry.error;
    }

    if (error) {
      console.error('Gagal menyimpan anggota ke Supabase:', error);
      return toast('Gagal simpan ke Supabase: ' + error.message);
    }
  }

  if (id) {
    const idx = db.members.findIndex(x => x.id === id);
    if (idx >= 0) db.members[idx] = obj;
    else db.members.unshift(obj);
  } else {
    db.members.unshift(obj);
  }
  saveLocal();

  pushRecordToEdgeSheets(id ? 'UPDATE' : 'INSERT', 'members', obj);
  writeAudit(id ? 'Edit Anggota' : 'Tambah Anggota', obj.name);
  closeModal();
  render();
  toast('Data anggota berhasil disimpan.');
}

async function deleteMember(id) {
  db.members = db.members.filter(x => x.id !== id);
  saveLocal();
  if (sb && !usingDemo) { try { await sb.from('members').delete().eq('id', id); } catch (_) {} }
  pushRecordToEdgeSheets('DELETE', 'members', { id });
  render();
  toast('Data anggota dihapus.');
}

function getMemberDirectoryForSavings() {
  const map = new Map();
  (db.members || []).forEach(m => {
    const key = normKey(m.id || m.no || m.name);
    if (key) {
      map.set(key, {
        id: m.id || m.no || key,
        no: m.no || '-',
        name: m.name || 'Anggota',
        status: m.status || 'Aktif'
      });
    }
  });
  (db.savings || []).forEach(s => {
    const name = mapLegacyMemberName(s.memberName || s.member_name || '');
    const rawId = String(s.memberId || s.member_id || '').trim();
    const matchExisting = Array.from(map.values()).find(m =>
      (rawId && (normKey(m.id) === normKey(rawId) || normKey(m.no) === normKey(rawId))) ||
      (name && normKey(m.name) === normKey(name))
    );
    if (!matchExisting && (name || rawId)) {
      const k = normKey(rawId || name);
      map.set(k, {
        id: rawId || ('m-auto-' + k),
        no: rawId || '-',
        name: name || rawId,
        status: 'Aktif'
      });
    }
  });
  return Array.from(map.values());
}

function savings() {
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  const canManageSavings = hasPerm('savings', ['Kelola Penuh', 'Kelola']);
  const rows = isMember ? db.savings.filter(s => normKey(s.memberName) === normKey(u.fullName)) : db.savings;

  const memberOptions = getMemberDirectoryForSavings();
  const selectedMemberId = window._selectedSavingMemberId || (memberOptions[0] && memberOptions[0].id) || '';
  const targetMember = isMember
    ? (memberOptions.find(m => normKey(m.name) === normKey(u.fullName)) || { id: u.id, no: u.memberNo || 'AGT', name: u.fullName, status: 'Aktif' })
    : (memberOptions.find(m => normKey(m.id) === normKey(selectedMemberId)) || memberOptions[0]);

  const mSavings = targetMember
    ? (db.savings || []).filter(s => matchesMemberRecord(s, targetMember) && kbiIsVerifiedStatus(s.status))
    : [];

  const pokok = mSavings.filter(s => s.type === 'Simpanan Pokok' && s.docProofType !== 'Bukti penarikan simpanan').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const wajib = mSavings.filter(s => s.type === 'Simpanan Wajib' && s.docProofType !== 'Bukti penarikan simpanan').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const sukarelaNet = mSavings.filter(s => s.type === 'Simpanan Sukarela').reduce((a, b) => {
    const val = Number(b.amount) || 0;
    return b.docProofType === 'Bukti penarikan simpanan' ? a - val : a + val;
  }, 0);
  const totalRek = pokok + wajib + Math.max(0, sukarelaNet);

  return `
    <div class="section-head">
      <div><h2>${isMember ? (appLang === 'en' ? 'My Personal Savings' : 'Simpanan Pribadi Saya') : t('navSavings')}</h2><p>${appLang === 'en' ? 'Access Level' : 'Hak Akses'} (${u.role}): <b>${(ROLE_PERMISSIONS[u.role] && ROLE_PERMISSIONS[u.role].savings) || 'Lihat'}</b></p></div>
      ${canManageSavings ? `<button class="btn primary" onclick="savingModal()">${t('btnAddSaving')}</button>` : ''}
    </div>

    ${targetMember ? `
    <div class="acct-detail-card" style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
        <div class="acct-detail-eyebrow" style="margin:0">${appLang === 'en' ? 'MEMBER SAVINGS ACCOUNT DETAILS' : 'DETAIL REKENING SIMPANAN ANGGOTA'}</div>
        ${!isMember ? `<select class="period-select" onchange="window._selectedSavingMemberId=this.value;render()">
          ${memberOptions.map(m => `<option value="${m.id}" ${normKey(m.id) === normKey(targetMember.id) ? 'selected' : ''}>${m.no} — ${m.name}</option>`).join('')}
        </select>` : ''}
      </div>
      <div class="acct-member-box">
        <b>${targetMember.name}</b>
        <small>${appLang === 'en' ? 'Member No.' : 'No. Anggota'}: ${targetMember.no || '-'} • Status: ${targetMember.status || 'Aktif'}</small>
      </div>
      <div class="acct-row"><span>${appLang === 'en' ? 'Principal Savings (Simpanan Pokok)' : 'Simpanan Pokok'}</span><strong>${money(pokok)}</strong></div>
      <div class="acct-row"><span>${appLang === 'en' ? 'Mandatory Savings (Simpanan Wajib)' : 'Simpanan Wajib'}</span><strong>${money(wajib)}</strong></div>
      <div class="acct-row green"><span>${appLang === 'en' ? 'Voluntary Savings (Simpanan Sukarela)' : 'Simpanan Sukarela'}</span><strong>${money(Math.max(0, sukarelaNet))}</strong></div>
      <div class="acct-total"><span>${appLang === 'en' ? 'Total Savings Balance' : 'Total Saldo Simpanan'}</span><span>${money(totalRek)}</span></div>
      <div class="acct-note">${appLang === 'en' ? 'All savings entries & photo proofs are automatically posted to the cooperative ledger.' : 'Seluruh transaksi simpanan & bukti foto tercatat otomatis pada buku besar dan arsip dokumen.'}</div>
    </div>` : ''}

    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>${t('lblDate')}</th><th>${t('lblMemberName')}</th><th>${appLang === 'en' ? 'Savings & Document Type' : 'Jenis Simpanan & Dokumen'}</th><th>${t('lblAmount')}</th><th>${t('lblNote')}</th><th>Bukti Foto</th><th>${t('lblStatus')}</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map(s => `<tr>
              <td>${s.date}</td>
              <td><b>${s.memberName}</b></td>
              <td><b>${s.type}</b><span class="sub">${s.docProofType || '-'}</span></td>
              <td><b>${money(s.amount)}</b></td>
              <td>${s.note || '-'}</td>
              <td>${renderPhotoBadgeButton(`${s.docProofType || s.type} - ${s.memberName}`, s.photos)}</td>
              <td><span class="status">${s.status}</span></td>
            </tr>`).join('') : `<tr><td colspan="7" class="empty">${appLang === 'en' ? 'No savings transactions recorded.' : 'Belum ada transaksi simpanan.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function syncSavingDocProofFromType() {
  const tVal = document.getElementById('sType')?.value || '';
  const dSel = document.getElementById('sDocProofType');
  if (!dSel) return;
  if (tVal === 'Simpanan Pokok') dSel.value = 'Bukti setoran simpanan pokok';
  else if (tVal === 'Simpanan Wajib') dSel.value = 'Bukti setoran simpanan wajib';
  else if (tVal === 'Simpanan Sukarela') dSel.value = 'Bukti simpanan sukarela';
}

function savingModal() {
  const memberList = getMemberDirectoryForSavings();
  if (!memberList.length) return toast(appLang === 'en' ? 'Please add a member first.' : 'Tambahkan data anggota terlebih dahulu.');
  resetPendingPhotos([]);
  openModal(appLang === 'en' ? 'Record Savings & Photo Proof' : 'Input Simpanan & Dokumen Bukti Foto', `
    <div class="form-grid">
      <div class="field"><label>${appLang === 'en' ? 'Select Member' : 'Pilih Anggota'}</label><select id="sMember">${memberList.map(m => `<option value="${m.id}">${m.no} - ${m.name}</option>`).join('')}</select></div>
      <div class="field"><label>${appLang === 'en' ? 'Savings Type' : 'Jenis Simpanan'}</label><select id="sType" onchange="syncSavingDocProofFromType()"><option>Simpanan Pokok</option><option selected>Simpanan Wajib</option><option>Simpanan Sukarela</option></select></div>
      <div class="field full"><label>Jenis Dokumen Simpanan Anggota</label><select id="sDocProofType">
        ${PHOTO_DOC_GROUPS.simpanan.types.map(tp => `<option value="${tp}" ${tp === 'Bukti setoran simpanan wajib' ? 'selected' : ''}>${tp}</option>`).join('')}
      </select></div>
      <div class="field"><label>${appLang === 'en' ? 'Amount (Rp)' : 'Nominal (Rp)'}</label><input id="sAmount" type="number" value="150000"></div>
      <div class="field"><label>${appLang === 'en' ? 'Deposit / Record Date' : 'Tanggal Transaksi'}</label><input id="sDate" type="date" value="${today()}"></div>
      <div class="field full"><label>${t('lblNote')}</label><input id="sNote" placeholder=""></div>
      ${buildPhotoUploadFieldHTML('Bukti Foto Simpanan Anggota (Min 1 - Max 3)')}
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button class="btn primary" onclick="saveSaving()">${appLang === 'en' ? 'Save Deposit & Photos' : 'Simpan & Lampirkan Foto'}</button>
    </div>
  `);
}

async function saveSaving() {
  if (!validatePhotoProofCount()) return;
  const mId = document.getElementById('sMember').value;
  const memberList = getMemberDirectoryForSavings();
  const mem = memberList.find(m => normKey(m.id) === normKey(mId)) || { id: mId, name: 'Anggota' };
  const docProofType = document.getElementById('sDocProofType')?.value || 'Bukti setoran simpanan wajib';
  const amount = Number(document.getElementById('sAmount').value) || 0;
  if (amount <= 0 && docProofType !== 'Rekonsiliasi saldo simpanan') {
    return toast('Nominal simpanan harus lebih dari 0.');
  }
  const photos = [...(window._pendingPhotoProofs || [])];
  const dateVal = document.getElementById('sDate').value || today();
  const noteVal = document.getElementById('sNote').value.trim() || '-';
  const typeVal = document.getElementById('sType').value;

  const matchedDbMember = (db.members || []).find(
    m => normKey(m.id) === normKey(mem.id) || normKey(m.name) === normKey(mem.name)
  );
  const validMemberUuid = (matchedDbMember && isValidUuid(matchedDbMember.id))
    ? matchedDbMember.id
    : (isValidUuid(mem.id) ? mem.id : null);

  window._selectedSavingMemberId = matchedDbMember ? matchedDbMember.id : mem.id;

  const obj = {
    id: generateUuid(),
    memberId: validMemberUuid || mem.id,
    memberName: mem.name,
    type: typeVal,
    docProofType,
    amount,
    date: dateVal,
    note: noteVal,
    photos,
    status: 'Terverifikasi'
  };

  const kindShort = obj.type.replace('Simpanan ', '');
  const txDir = obj.docProofType === 'Bukti penarikan simpanan' ? 'Penarikan' : 'Setoran';

  if (sb && !usingDemo) {
    const payloadFull = {
      id: obj.id,
      member_id: validMemberUuid,
      member_name: obj.memberName,
      transaction_type: txDir,
      kind: kindShort,
      savings_type: kindShort,
      type: txDir,
      doc_proof_type: obj.docProofType,
      amount: obj.amount,
      transaction_date: obj.date,
      date: obj.date,
      description: obj.note,
      note: obj.note,
      photos: obj.photos,
      status: obj.status
    };

    let { error: savErr } = await sb.from('savings_transactions').insert(payloadFull);

    if (savErr && /column .* does not exist|Could not find the/i.test(savErr.message || '')) {
      const retry = await sb.from('savings_transactions').insert({
        id: obj.id,
        member_id: validMemberUuid,
        member_name: obj.memberName,
        savings_type: kindShort,
        type: txDir,
        amount: obj.amount,
        transaction_date: obj.date,
        description: obj.note,
        status: obj.status
      });
      savErr = retry.error;
    }

    if (savErr) {
      console.error('Gagal menyimpan ke savings_transactions:', savErr);
      toast('Gagal simpan simpanan ke Supabase: ' + savErr.message);
      return;
    }
  }

  db.savings.unshift(obj);

  if (amount > 0 && docProofType !== 'Rekonsiliasi saldo simpanan') {
    const isOut = docProofType === 'Bukti penarikan simpanan';
    const cashEntry = {
      id: generateUuid(),
      date: dateVal,
      type: isOut ? 'Keluar' : 'Masuk',
      category: 'Simpanan Anggota',
      docProofType: isOut ? 'Bukti kas keluar' : 'Bukti kas masuk',
      desc: `${docProofType} (${typeVal}) - ${mem.name}`,
      amount,
      photos
    };
    db.cash.unshift(cashEntry);
    if (sb && !usingDemo) {
      const { error: cashErr } = await sb.from('cash_transactions').insert({
        id: cashEntry.id,
        transaction_date: cashEntry.date,
        date: cashEntry.date,
        direction: cashEntry.type,
        transaction_type: cashEntry.type,
        type: cashEntry.type,
        category: cashEntry.category,
        doc_proof_type: cashEntry.docProofType,
        description: cashEntry.desc,
        amount: cashEntry.amount,
        photos: cashEntry.photos
      });
      if (cashErr) console.warn('Gagal insert cash_transactions:', cashErr.message);
    }
  }

  registerPhotoProofArchive({
    title: `${docProofType} — ${mem.name} (${money(amount)})`,
    category: 'Dokumen Simpanan Anggota',
    docProofType,
    owner: mem.name,
    date: dateVal,
    refId: obj.id,
    photos
  });

  saveLocal();
  pushRecordToEdgeSheets('INSERT', 'savings', obj);
  if (sb && !usingDemo && amount > 0) {
    await onSimpananCreated(sb, {
      id: obj.id,
      namaAnggota: mem.name,
      userIdAnggota: resolveMemberUserId(validMemberUuid || mem.id, mem.name),
      jenisSimpanan: `${docProofType} (${typeVal})`,
      nominal: amount
    });
  }
  writeAudit('Setoran Simpanan', `${mem.name} - ${docProofType} (${money(amount)}, ${photos.length} foto)`);
  closeModal();
  render();
  toast(`Simpanan & ${photos.length} bukti foto berhasil disimpan ke database!`);
}

function loans() {
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  const canInputLoan = isSuperAdmin() || hasPerm('financeTx', ['Kelola Penuh', 'Kelola', 'Setujui', 'Pribadi']) || isMember;
  const canPayInstallment = isSuperAdmin() || hasPerm('financeTx', ['Kelola Penuh', 'Kelola', 'Setujui', 'Pribadi']) || isMember;
  const rows = isMember ? db.loans.filter(l => normKey(l.memberName) === normKey(u.fullName)) : db.loans;
  const activeLoans = rows.filter(l => l.status === 'Disetujui');

  return `
    <div class="section-head">
      <div>
        <h2>${isMember ? (appLang === 'en' ? 'My Personal Loans' : 'Pinjaman Pribadi Saya') : t('navLoans')}</h2>
        <p>${appLang === 'en' ? 'Financial Transaction Access' : 'Hak Akses Transaksi Keuangan'} (${u.role}): <b>${(ROLE_PERMISSIONS[u.role] && ROLE_PERMISSIONS[u.role].financeTx) || 'Lihat'}</b></p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${canInputLoan ? `<button class="btn primary" onclick="loanModal()">${t('btnAddLoan')}</button>` : ''}
        ${canPayInstallment && activeLoans.length ? `<button class="btn" onclick="installmentModal()">${t('btnAddInstallment')}</button>` : ''}
      </div>
    </div>

    ${activeLoans.length ? `
    <div class="installment-cards-grid">
      ${activeLoans.map(l => {
        const paidCount = db.payments.filter(p => p.loanId === l.id || p.loanCode === l.code).length;
        const hasPayoffProof = db.payments.some(p => (p.loanId === l.id || p.loanCode === l.code) && p.docProofType === 'Bukti pelunasan pinjaman');
        const nextKe = paidCount + 1;
        const estAngsuran = Math.round((Number(l.amount) / Number(l.tenor || 1)) + (Number(l.amount) * (Number(l.margin || 1.5) / 100)));
        const lunas = paidCount >= Number(l.tenor) || hasPayoffProof;
        return `
          <div class="loan-progress-card">
            <div>
              <div class="loan-progress-top">
                <span class="loan-code">${l.code}</span>
                <span class="loan-step-badge">${lunas ? (appLang === 'en' ? 'PAID OFF' : 'LUNAS') : (appLang === 'en' ? `Installment #${nextKe} of ${l.tenor}` : `Angsuran ke-${nextKe} dari ${l.tenor}`)}</span>
              </div>
              <div class="loan-member-line" style="margin-top:8px">${l.memberName} <span>• ${l.purpose || 'Pinjaman'}</span></div>
              <div class="loan-pokok-line" style="margin-top:4px">${appLang === 'en' ? 'Principal' : 'Pokok'}: <b>${money(l.amount)}</b> • ${appLang === 'en' ? 'Est./mo' : 'Estimasi/bln'}: <b>${money(estAngsuran)}</b></div>
            </div>
            ${!lunas && canPayInstallment ? `<button type="button" class="btn-pay-installment" onclick="installmentModal('${l.id}')">${appLang === 'en' ? `Pay Installment #${nextKe}` : `Bayar Angsuran ke-${nextKe}`}</button>` : `<span class="status" style="justify-content:center">${lunas ? (appLang === 'en' ? 'Paid Off' : 'Sudah Lunas') : (appLang === 'en' ? 'View Only' : 'Mode Pantau')}</span>`}
          </div>
        `;
      }).join('')}
    </div>` : ''}

    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>${appLang === 'en' ? 'Code' : 'Kode'}</th><th>${appLang === 'en' ? 'Member' : 'Anggota'}</th><th>${appLang === 'en' ? 'Principal' : 'Pokok Pinjaman'}</th><th>Tenor</th><th>${appLang === 'en' ? 'Margin/Mo' : 'Jasa/Bln'}</th><th>${appLang === 'en' ? 'Purpose & Proof' : 'Tujuan & Dokumen'}</th><th>Bukti Foto</th><th>${t('lblStatus')}</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map(l => `<tr>
              <td><b>${l.code}</b></td>
              <td><b>${l.memberName}</b></td>
              <td><b>${money(l.amount)}</b></td>
              <td>${l.tenor} ${appLang === 'en' ? 'Mos' : 'Bulan'}</td>
              <td>${l.margin}%</td>
              <td>${l.purpose || '-'}<span class="sub">${l.docProofType || 'Bukti pencairan pinjaman'}</span></td>
              <td>${renderPhotoBadgeButton(`${l.docProofType || 'Bukti pencairan pinjaman'} - ${l.code}`, l.photos)}</td>
              <td><span class="status ${l.status === 'Disetujui' ? '' : (l.status === 'Ditolak' ? 'bad' : 'wait')}">${l.status}</span></td>
            </tr>`).join('') : `<tr><td colspan="8" class="empty">${appLang === 'en' ? 'No loan records yet.' : 'Belum ada data pinjaman.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function loanModal() {
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  if (!isMember && !db.members.length) return toast(appLang === 'en' ? 'Please add a member first.' : 'Tambahkan data anggota terlebih dahulu.');
  resetPendingPhotos([]);

  openModal(appLang === 'en' ? 'New Loan Application' : 'Pengajuan Pinjaman Baru', `
    <div class="notice-box">${appLang === 'en' ? 'Loan applications are submitted to the approval queue for the Chairperson (Ketua) to review.' : 'Pengajuan pinjaman hanya dikirim ke antrean approval untuk ditinjau dan disetujui oleh Ketua Koperasi.'}</div>
    <div class="form-grid">
      <div class="field"><label>${appLang === 'en' ? 'Applicant Member' : 'Anggota Pemohon'}</label>${isMember ? `<input id="lMemberName" value="${u.fullName}" disabled>` : `<select id="lMember">${db.members.map(m => `<option value="${m.id}">${m.no} - ${m.name}</option>`).join('')}</select>`}</div>
      <div class="field"><label>${appLang === 'en' ? 'Loan Amount (Rp)' : 'Nominal Pinjaman (Rp)'}</label><input id="lAmount" type="number" value="5000000"></div>
      <div class="field"><label>${appLang === 'en' ? 'Tenor (Months)' : 'Tenor (Bulan)'}</label><input id="lTenor" type="number" value="6" min="1" max="36"></div>
      <div class="field"><label>${appLang === 'en' ? 'Margin / Interest (% / mo)' : 'Jasa / Margin (% per bulan)'}</label><input id="lMargin" type="number" step="0.1" value="1.5"></div>
      <div class="field full"><label>Jenis Dokumen Pinjaman</label><select id="lDocProofType">
        ${PHOTO_DOC_GROUPS.pinjaman.types.map(tp => `<option value="${tp}" ${tp === 'Bukti pencairan pinjaman' ? 'selected' : ''}>${tp}</option>`).join('')}
      </select></div>
      <div class="field full"><label>${appLang === 'en' ? 'Loan Purpose' : 'Tujuan Penggunaan Pinjaman'}</label><input id="lPurpose" placeholder=""></div>
      ${buildPhotoUploadFieldHTML('Bukti Foto Pengajuan Pinjaman (Min 1 - Max 3)')}
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button class="btn primary" onclick="saveLoan()">${appLang === 'en' ? 'Send to Approval Queue' : 'Kirim ke Antrean Approval'}</button>
    </div>
  `);
}

async function saveLoan() {
  if (!validatePhotoProofCount()) return;
  const u = getActiveUser();
  let mem = { id: u.id, name: u.fullName };
  if (u.role !== 'Anggota') {
    const mId = document.getElementById('lMember').value;
    mem = db.members.find(m => m.id === mId) || mem;
  }
  const amount = Number(document.getElementById('lAmount').value) || 0;
  const tenor = Number(document.getElementById('lTenor').value) || 6;
  const margin = Number(document.getElementById('lMargin').value) || 1.5;
  const purpose = document.getElementById('lPurpose').value.trim() || 'Kebutuhan produktif';
  const docProofType = document.getElementById('lDocProofType')?.value || 'Bukti pencairan pinjaman';
  const status = 'Menunggu Persetujuan';
  if (amount <= 0) return toast('Nominal pinjaman wajib diisi.');

  const photos = [...(window._pendingPhotoProofs || [])];
  const code = 'PNJ-' + String(db.loans.length + 1).padStart(3, '0');
  const loanId = generateUuid();
  const obj = { id: loanId, code, memberId: mem.id, memberName: mem.name, amount, tenor, margin, purpose, docProofType, date: today(), photos, status };
  db.loans.unshift(obj);

  registerPhotoProofArchive({
    title: `${docProofType} (${code}) — ${mem.name} (${money(amount)})`,
    category: 'Dokumen Pinjaman dan Angsuran',
    docProofType,
    owner: mem.name,
    date: today(),
    refId: loanId,
    photos
  });

  const apObj = { id: generateUuid(), refId: loanId, date: today(), category: 'Keuangan', type: 'Pengajuan Pinjaman', applicant: mem.name, amount, note: `${purpose} (Tenor ${tenor} bln • ${photos.length} bukti foto)`, status: 'Menunggu' };
  db.approvals.unshift(apObj);
  if (sb && !usingDemo) {
    try { await sb.from('approvals').insert({ id: apObj.id, ref_id: apObj.refId, category: apObj.category, date: apObj.date, type: apObj.type, applicant: apObj.applicant, amount: apObj.amount, note: apObj.note, status: apObj.status }); } catch (_) {}
    try { await sb.from('loans').insert({ id: obj.id, loan_number: obj.code, no: obj.code, member_id: obj.memberId, member_name: obj.memberName, principal: obj.amount, principal_amount: obj.amount, amount: obj.amount, tenor: obj.tenor, tenor_months: obj.tenor, term_months: obj.tenor, interest_rate: obj.margin, rate: obj.margin, purpose: obj.purpose, doc_proof_type: obj.docProofType, loan_date: obj.date, date: obj.date, photos: obj.photos, status: obj.status }); } catch (_) {}
  }

  saveLocal();
  await publishCrossDeviceNotification({
    id: 'notif-' + apObj.id,
    type: 'loan_request',
    title: 'Pengajuan Pinjaman Baru: ' + mem.name,
    message: `${code} • Nominal ${money(amount)} (Tenor ${tenor} bln) menunggu persetujuan Ketua.`,
    targetRole: 'Ketua',
    refId: apObj.id
  });
  pushRecordToEdgeSheets('INSERT', 'loans', obj);
  if (sb && !usingDemo) {
    await onPengajuanPinjamanCreated(sb, {
      kode: obj.code,
      namaAnggota: mem.name,
      userIdAnggota: resolveMemberUserId(mem.id, mem.name),
      nominal: obj.amount
    });
  }
  pushRecordToEdgeSheets('INSERT', 'approvals', apObj);
  writeAudit('Ajukan Pinjaman', `${mem.name} (${money(amount)}, ${photos.length} foto) - Menunggu Persetujuan Ketua`);
  closeModal();
  render();
  toast(`Pengajuan pinjaman & ${photos.length} bukti foto dikirim ke semua perangkat Ketua.`);
}

function setInstallmentMemberFilter(val) {
  window._installmentMemberFilter = val || 'ALL';
  render();
}

function installments() {
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  const canInputInstallment = isSuperAdmin() || hasPerm('financeTx', ['Kelola Penuh', 'Kelola', 'Setujui', 'Pribadi']) || isMember;
  const rows = isMember ? db.payments.filter(p => normKey(p.memberName) === normKey(u.fullName)) : db.payments;

  // Data pinjaman disetujui untuk rekap angsuran anggota
  const allApprovedLoans = (db.loans || []).filter(l => l.status === 'Disetujui');
  const visibleLoans = isMember
    ? allApprovedLoans.filter(l => normKey(l.memberName) === normKey(u.fullName))
    : allApprovedLoans;

  // Daftar unik nama anggota yang memiliki pinjaman disetujui atau riwayat pembayaran
  const memberNameMap = new Map();
  visibleLoans.forEach(l => {
    const k = normKey(l.memberName);
    if (k && !memberNameMap.has(k)) memberNameMap.set(k, l.memberName);
  });
  rows.forEach(p => {
    const k = normKey(p.memberName);
    if (k && !memberNameMap.has(k)) memberNameMap.set(k, p.memberName);
  });
  const memberOptions = Array.from(memberNameMap.entries()).map(([key, name]) => ({ key, name }));

  const currentFilter = isMember
    ? normKey(u.fullName)
    : (window._installmentMemberFilter || 'ALL');

  const filteredLoans = currentFilter === 'ALL'
    ? visibleLoans
    : visibleLoans.filter(l => normKey(l.memberName) === currentFilter);

  const summaryRows = filteredLoans.map(l => {
    const loanPayments = (db.payments || []).filter(p => p.loanId === l.id || p.loanCode === l.code);
    const tenor = Math.max(1, Number(l.tenor) || 1);
    const pokok = Number(l.amount) || 0;
    const marginPct = Number(l.margin != null ? l.margin : 1.5);
    const angsuranPerBulan = Math.round((pokok / tenor) + (pokok * (marginPct / 100)));
    const totalKewajiban = angsuranPerBulan * tenor;

    // Hitung pembayaran yang sudah masuk (nominal > 0)
    const paidEntries = loanPayments.filter(p => (Number(p.amount) || 0) > 0);
    const sudahDibayarNominal = paidEntries.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const sudahDibayarKali = paidEntries.length;

    const hasPayoffProof = loanPayments.some(p => p.docProofType === 'Bukti pelunasan pinjaman');
    const sisaNominal = hasPayoffProof ? 0 : Math.max(0, totalKewajiban - sudahDibayarNominal);
    const sisaKali = hasPayoffProof ? 0 : Math.max(0, tenor - sudahDibayarKali);
    const lunas = sisaNominal <= 0 || sisaKali <= 0 || hasPayoffProof;

    return {
      loan: l,
      tenor,
      angsuranPerBulan,
      sudahDibayarNominal,
      sudahDibayarKali,
      sisaNominal,
      sisaKali,
      lunas
    };
  });

  return `
    <div class="section-head">
      <div>
        <h2>${isMember ? (appLang === 'en' ? 'My Personal Installments' : 'Angsuran Pribadi Saya') : t('navInstallments')}</h2>
        <p>${appLang === 'en' ? 'Loan installment payment history' : 'Riwayat pembayaran angsuran pinjaman'} (${(ROLE_PERMISSIONS[u.role] && ROLE_PERMISSIONS[u.role].financeTx) || 'Lihat'})</p>
      </div>
      ${canInputInstallment ? `<button class="btn primary" onclick="installmentModal()">${t('btnAddInstallment')}</button>` : ''}
    </div>
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>${t('lblDate')}</th><th>${t('lblLoanCode')}</th><th>${t('lblMemberName')}</th><th>${t('lblInstallmentKe')}</th><th>${t('lblAmount')}</th><th>${t('lblMethod')} &amp; Dokumen</th><th>Bukti Foto</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map((p, idx) => {
              const linked = db.loans.find(l => l.id === p.loanId || l.code === p.loanCode);
              const safeCode = p.loanCode || (linked ? linked.code : '-');
              const safeMember = p.memberName || (linked ? linked.memberName : '-');
              const safeKe = Number(p.ke) || (idx + 1);
              const safeMethod = p.method || 'Transfer Bank';
              const proofLabel = p.docProofType || 'Bukti pembayaran angsuran';
              return `<tr>
                <td>${p.date || today()}</td>
                <td><b>${safeCode}</b></td>
                <td><b>${safeMember}</b></td>
                <td>${appLang === 'en' ? `#${safeKe}` : `Ke-${safeKe}`}</td>
                <td><b>${money(p.amount)}</b></td>
                <td>${safeMethod}<span class="sub">${proofLabel}</span></td>
                <td>${renderPhotoBadgeButton(`${proofLabel} - ${safeCode} Ke-${safeKe}`, p.photos)}</td>
              </tr>`;
            }).join('') : `<tr><td colspan="7" class="empty">${appLang === 'en' ? 'No installment payments recorded yet.' : 'Belum ada data pembayaran angsuran.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>

    <div class="panel" style="margin-top:16px">
      <div class="section-head" style="margin-bottom:12px">
        <div>
          <h3 style="margin:0;font-size:15px">${appLang === 'en' ? 'Member Installment Summary' : 'Rekap Angsuran Masuk per Anggota'}</h3>
          <p style="margin:2px 0 0">${appLang === 'en' ? 'Monthly installment, paid amount, and remaining balance' : 'Rincian angsuran per bulan, angsuran yang sudah dibayar, dan sisa angsuran'}</p>
        </div>
        ${!isMember ? `
        <div class="field" style="min-width:220px;margin:0">
          <select id="installmentMemberDropdown" onchange="setInstallmentMemberFilter(this.value)">
            <option value="ALL" ${currentFilter === 'ALL' ? 'selected' : ''}>${appLang === 'en' ? 'All Members' : '-- Semua Anggota --'}</option>
            ${memberOptions.map(m => `<option value="${m.key}" ${currentFilter === m.key ? 'selected' : ''}>${m.name}</option>`).join('')}
          </select>
        </div>` : ''}
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${t('lblLoanCode')}</th>
              <th>${t('lblMemberName')}</th>
              <th>${appLang === 'en' ? 'Monthly Installment' : 'Angsuran / Bulan'}</th>
              <th>${appLang === 'en' ? 'Paid Installments' : 'Angsuran Sudah Dibayar'}</th>
              <th>${appLang === 'en' ? 'Remaining Installments' : 'Sisa Angsuran'}</th>
              <th>${t('lblStatus')}</th>
            </tr>
          </thead>
          <tbody>
            ${summaryRows.length ? summaryRows.map(s => `
              <tr>
                <td><b>${s.loan.code || '-'}</b></td>
                <td><b>${s.loan.memberName || '-'}</b><span class="sub">Tenor: ${s.tenor} ${appLang === 'en' ? 'Mos' : 'Bulan'}</span></td>
                <td><b>${money(s.angsuranPerBulan)}</b><span class="sub">/ bulan</span></td>
                <td><b>${money(s.sudahDibayarNominal)}</b><span class="sub">${s.sudahDibayarKali} dari ${s.tenor}x angsuran</span></td>
                <td><b>${money(s.sisaNominal)}</b><span class="sub">${s.sisaKali}x angsuran tersisa</span></td>
                <td><span class="status ${s.lunas ? '' : 'wait'}">${s.lunas ? (appLang === 'en' ? 'Paid Off' : 'Lunas') : (appLang === 'en' ? 'In Progress' : 'Berjalan')}</span></td>
              </tr>
            `).join('') : `<tr><td colspan="6" class="empty">${appLang === 'en' ? 'No active loan installment summary found.' : 'Belum ada data rekap angsuran pinjaman untuk anggota terpilih.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function installmentModal(preLoanId) {
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  const activeLoans = db.loans.filter(l => l.status === 'Disetujui' && (!isMember || normKey(l.memberName) === normKey(u.fullName)));
  if (!activeLoans.length) return toast(appLang === 'en' ? 'No approved active loans available.' : 'Belum ada pinjaman aktif yang disetujui.');
  const selLoan = activeLoans.find(l => l.id === preLoanId) || activeLoans[0];
  const paidCount = db.payments.filter(p => p.loanId === selLoan.id || p.loanCode === selLoan.code).length;
  const est = Math.round((Number(selLoan.amount) / Number(selLoan.tenor || 1)) + (Number(selLoan.amount) * (Number(selLoan.margin || 1.5) / 100)));
  resetPendingPhotos([]);

  openModal(appLang === 'en' ? 'Record Loan Installment Payment' : 'Input Pembayaran Angsuran / Pelunasan', `
    <div class="form-grid">
      <div class="field full"><label>${appLang === 'en' ? 'Select Active Loan' : 'Pilih Pinjaman Aktif'}</label><select id="pLoanId" onchange="updateInstallmentPreset()">
        ${activeLoans.map(l => `<option value="${l.id}" ${l.id === selLoan.id ? 'selected' : ''}>${l.code} - ${l.memberName} (${money(l.amount)})</option>`).join('')}
      </select></div>
      <div class="field full"><label>Jenis Dokumen Pinjaman &amp; Angsuran</label><select id="pDocProofType">
        <option value="Bukti pembayaran angsuran" selected>Bukti pembayaran angsuran</option>
        <option value="Bukti pelunasan pinjaman">Bukti pelunasan pinjaman</option>
      </select></div>
      <div class="field"><label>${appLang === 'en' ? 'Installment Number' : 'Angsuran Ke-'}</label><input id="pKe" type="number" value="${paidCount + 1}" min="1"></div>
      <div class="field"><label>${appLang === 'en' ? 'Amount Paid (Rp)' : 'Nominal Bayar (Rp)'}</label><input id="pAmount" type="number" value="${est}"></div>
      <div class="field"><label>${appLang === 'en' ? 'Payment Date' : 'Tanggal Bayar'}</label><input id="pDate" type="date" value="${today()}"></div>
      <div class="field"><label>${appLang === 'en' ? 'Payment Method' : 'Metode Pembayaran'}</label><select id="pMethod"><option>Transfer Bank</option><option>Tunai Kasir</option><option>QRIS</option></select></div>
      ${buildPhotoUploadFieldHTML('Bukti Foto Pembayaran Angsuran / Pelunasan (Min 1 - Max 3)')}
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button class="btn primary" onclick="saveInstallment()">${appLang === 'en' ? 'Save Payment & Photos' : 'Simpan Pembayaran & Foto'}</button>
    </div>
  `);
}

function updateInstallmentPreset() {
  const id = document.getElementById('pLoanId')?.value;
  const l = db.loans.find(x => x.id === id);
  if (!l) return;
  const paidCount = db.payments.filter(p => p.loanId === l.id || p.loanCode === l.code).length;
  const est = Math.round((Number(l.amount) / Number(l.tenor || 1)) + (Number(l.amount) * (Number(l.margin || 1.5) / 100)));
  document.getElementById('pKe').value = paidCount + 1;
  document.getElementById('pAmount').value = est;
}

async function saveInstallment() {
  if (!validatePhotoProofCount()) return;
  const loanId = document.getElementById('pLoanId').value;
  const l = db.loans.find(x => x.id === loanId);
  if (!l) return;
  const ke = Number(document.getElementById('pKe').value) || 1;
  const amount = Number(document.getElementById('pAmount').value) || 0;
  const date = document.getElementById('pDate').value || today();
  const method = document.getElementById('pMethod').value || 'Transfer Bank';
  const docProofType = document.getElementById('pDocProofType')?.value || 'Bukti pembayaran angsuran';
  if (amount <= 0) return toast('Nominal pembayaran harus lebih dari 0.');

  const photos = [...(window._pendingPhotoProofs || [])];
  const payObj = {
    id: generateUuid(),
    loanId: l.id,
    loanCode: l.code,
    memberName: l.memberName,
    ke,
    amount,
    date,
    method,
    docProofType,
    photos
  };
  const cashObj = {
    id: generateUuid(),
    date,
    type: 'Masuk',
    category: 'Angsuran Pinjaman',
    docProofType: method === 'Transfer Bank' ? 'Bukti transfer bank' : 'Bukti kas masuk',
    desc: `${docProofType} ke-${ke} ${l.code} (${l.memberName})`,
    amount,
    photos
  };

  db.payments.unshift(payObj);
  db.cash.unshift(cashObj);

  registerPhotoProofArchive({
    title: `${docProofType} (${l.code} Ke-${ke}) — ${l.memberName}`,
    category: 'Dokumen Pinjaman dan Angsuran',
    docProofType,
    owner: l.memberName,
    date,
    refId: payObj.id,
    photos
  });

  saveLocal();

  if (sb && !usingDemo) {
    try { await sb.from('installment_payments').insert({ id: payObj.id, loan_id: payObj.loanId, loan_no: payObj.loanCode, member_id: l.memberId || null, member_name: payObj.memberName, installment_number: payObj.ke, amount: payObj.amount, paid_amount: payObj.amount, payment_date: payObj.date, date: payObj.date, description: payObj.method, status: 'Terverifikasi' }); } catch (_) {}
    try { await sb.from('cash_transactions').insert({ id: cashObj.id, transaction_date: cashObj.date, date: cashObj.date, direction: cashObj.type, transaction_type: cashObj.type, type: cashObj.type, category: cashObj.category, doc_proof_type: cashObj.docProofType, description: cashObj.desc, amount: cashObj.amount, photos: cashObj.photos }); } catch (_) {}
  }

  pushRecordToEdgeSheets('INSERT', 'loan_payments', payObj);
  if (sb && !usingDemo) {
    await onPembayaranAngsuranCreated(sb, {
      id: payObj.id,
      kodePinjaman: l.code,
      namaAnggota: l.memberName,
      userIdAnggota: resolveMemberUserId(l.memberId, l.memberName),
      nominal: payObj.amount,
      keBulan: payObj.ke
    });
  }
  pushRecordToEdgeSheets('INSERT', 'cash_transactions', cashObj);
  writeAudit('Pembayaran Angsuran', `${l.code} ke-${ke} (${money(amount)}, ${photos.length} foto)`);
  closeModal();
  render();
  toast(`Pembayaran angsuran & ${photos.length} bukti foto berhasil dicatat.`);
}

function cash() {
  const u = getActiveUser();
  const canManageCash = isSuperAdmin() || hasPerm('financeTx', ['Kelola Penuh', 'Kelola', 'Setujui']);
  const masuk = db.cash.filter(c => c.type === 'Masuk').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const keluar = db.cash.filter(c => c.type === 'Keluar').reduce((a, b) => a + (Number(b.amount) || 0), 0);

  return `
    <div class="section-head">
      <div>
        <h2>${t('navCash')}</h2>
        <p>${appLang === 'en' ? 'Cash inflow & outflow ledger • Access' : 'Jurnal arus kas masuk dan keluar • Hak Akses'} (${u.role}): <b>${(ROLE_PERMISSIONS[u.role] && ROLE_PERMISSIONS[u.role].financeTx) || 'Lihat'}</b></p>
      </div>
      ${canManageCash ? `<button class="btn primary" onclick="cashModal()">${t('btnAddCash')}</button>` : ''}
    </div>
    <div class="subcards">
      <div class="mini-card"><small>${t('lblTotalCashIn')}</small><b>${money(masuk)}</b></div>
      <div class="mini-card"><small>${t('lblTotalCashOut')}</small><b>${money(keluar)}</b></div>
      <div class="mini-card"><small>${t('lblNetCash')}</small><b>${money(masuk - keluar)}</b></div>
    </div>
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>${t('lblDate')}</th><th>${t('lblType')}</th><th>${t('lblCategory')} &amp; Dokumen</th><th>${t('lblDesc')}</th><th>${t('lblAmount')}</th><th>Bukti Foto</th>${canManageCash ? `<th>${t('lblAction')}</th>` : ''}</tr></thead>
          <tbody>
            ${db.cash.length ? db.cash.map(c => {
              const proofLabel = c.docProofType || (c.type === 'Masuk' ? 'Bukti kas masuk' : 'Bukti kas keluar');
              return `<tr>
                <td>${c.date}</td>
                <td><span class="status ${c.type === 'Masuk' ? '' : 'bad'}">${c.type}</span></td>
                <td><b>${c.category}</b><span class="sub">${proofLabel}</span></td>
                <td>${c.desc}</td>
                <td><b>${money(c.amount)}</b></td>
                <td>${renderPhotoBadgeButton(`${proofLabel} - ${c.desc}`, c.photos)}</td>
                ${canManageCash ? `<td><button class="tiny" onclick="deleteCashEntry('${c.id}')">${appLang === 'en' ? 'Delete' : 'Hapus'}</button></td>` : ''}
              </tr>`;
            }).join('') : `<tr><td colspan="7" class="empty">${appLang === 'en' ? 'No cash transactions recorded.' : 'Belum ada mutasi kas tercatat.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function syncCashDocProofFromType() {
  const tVal = document.getElementById('cType')?.value || 'Masuk';
  const catVal = document.getElementById('cCat')?.value || '';
  const dSel = document.getElementById('cDocProofType');
  if (!dSel) return;
  if (catVal === 'Biaya Operasional' || catVal === 'Biaya Administrasi') {
    dSel.value = 'Bukti biaya operasional';
  } else {
    dSel.value = tVal === 'Masuk' ? 'Bukti kas masuk' : 'Bukti kas keluar';
  }
}

function cashModal() {
  resetPendingPhotos([]);
  openModal(appLang === 'en' ? 'Record Cash & Accounting Entry' : 'Input Transaksi Kas & Bukti Foto Keuangan', `
    <div class="form-grid">
      <div class="field"><label>${appLang === 'en' ? 'Cash Flow Type' : 'Jenis Arus Kas'}</label><select id="cType" onchange="syncCashDocProofFromType()"><option value="Masuk">${appLang === 'en' ? 'Masuk (Cash Inflow)' : 'Masuk (Kas Masuk)'}</option><option value="Keluar">${appLang === 'en' ? 'Keluar (Cash Outflow)' : 'Keluar (Kas Keluar)'}</option></select></div>
      <div class="field"><label>${t('lblDate')}</label><input id="cDate" type="date" value="${today()}"></div>
      <div class="field"><label>${t('lblCategory')}</label><select id="cCat" onchange="syncCashDocProofFromType()">
        <option>Operasional Koperasi</option>
        <option>Biaya Operasional</option>
        <option>Simpanan Anggota</option>
        <option>Angsuran Pinjaman</option>
        <option>Pencairan Pinjaman</option>
        <option>Pendapatan Jasa</option>
        <option>Modal &amp; Hibah</option>
        <option>Biaya Administrasi</option>
      </select></div>
      <div class="field"><label>${appLang === 'en' ? 'Amount (Rp)' : 'Nominal (Rp)'}</label><input id="cAmt" type="number" value="250000"></div>
      <div class="field full"><label>Jenis Dokumen Kas &amp; Keuangan</label><select id="cDocProofType">
        ${PHOTO_DOC_GROUPS.kas.types.map(tp => `<option value="${tp}">${tp}</option>`).join('')}
      </select></div>
      <div class="field full"><label>${t('lblDesc')}</label><input id="cDesc" placeholder="Uraian transaksi kas"></div>
      ${buildPhotoUploadFieldHTML('Bukti Foto Kas & Keuangan (Min 1 - Max 3)')}
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button class="btn primary" onclick="saveCash()">${appLang === 'en' ? 'Save Cash & Photos' : 'Simpan Kas & Foto'}</button>
    </div>
  `);
}

async function saveCash() {
  if (!validatePhotoProofCount()) return;
  const amount = Number(document.getElementById('cAmt').value) || 0;
  if (amount <= 0) return toast('Nominal wajib diisi.');
  const photos = [...(window._pendingPhotoProofs || [])];
  const typeVal = document.getElementById('cType').value;
  const dateVal = document.getElementById('cDate').value || today();
  const catVal = document.getElementById('cCat').value.trim() || 'Operasional';
  const descVal = document.getElementById('cDesc').value.trim() || '-';
  const docProofType = document.getElementById('cDocProofType')?.value || (typeVal === 'Masuk' ? 'Bukti kas masuk' : 'Bukti kas keluar');

  const obj = {
    id: generateUuid(),
    type: typeVal,
    date: dateVal,
    category: catVal,
    docProofType,
    desc: descVal,
    amount,
    photos
  };
  db.cash.unshift(obj);

  registerPhotoProofArchive({
    title: `${docProofType} — ${descVal} (${money(amount)})`,
    category: 'Dokumen Kas dan Keuangan',
    docProofType,
    owner: getActiveUser().fullName || 'Bendahara Koperasi',
    date: dateVal,
    refId: obj.id,
    photos
  });

  saveLocal();
  if (sb && !usingDemo) {
    try { await sb.from('cash_transactions').insert({ id: obj.id, transaction_date: obj.date, date: obj.date, direction: obj.type, transaction_type: obj.type, type: obj.type, category: obj.category, doc_proof_type: obj.docProofType, description: obj.desc, amount: obj.amount, photos: obj.photos }); } catch (_) {}
  }
  pushRecordToEdgeSheets('INSERT', 'cash_transactions', obj);
  if (sb && !usingDemo) {
    if (obj.type === 'Masuk') {
      await onKasMasukCreated(sb, {
        id: obj.id,
        sumber: obj.category,
        nominal: obj.amount,
        keterangan: obj.desc
      });
    } else {
      await onKasKeluarCreated(sb, {
        id: obj.id,
        keperluan: obj.category,
        nominal: obj.amount,
        keterangan: obj.desc
      });
    }
  }
  writeAudit('Input Kas', `${obj.type} - ${docProofType} (${money(obj.amount)}, ${photos.length} foto)`);
  closeModal();
  render();
  toast(`Transaksi kas & ${photos.length} bukti foto berhasil dicatat.`);
}

async function deleteCashEntry(id) {
  db.cash = db.cash.filter(c => c.id !== id);
  saveLocal();
  if (sb && !usingDemo) {
    try { await sb.from('cash_transactions').delete().eq('id', id); } catch (_) {}
  }
  pushRecordToEdgeSheets('DELETE', 'cash_transactions', { id });
  render();
  toast(appLang === 'en' ? 'Cash entry deleted.' : 'Transaksi kas dihapus.');
}

function getFinancialMetrics() {
  const totalSimpananPokok = db.savings.filter(s => s.type === 'Simpanan Pokok' && s.docProofType !== 'Bukti penarikan simpanan').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const totalSimpananWajib = db.savings.filter(s => s.type === 'Simpanan Wajib' && s.docProofType !== 'Bukti penarikan simpanan').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const totalSimpananSukarela = Math.max(0, db.savings.filter(s => s.type === 'Simpanan Sukarela').reduce((a, b) => {
    const val = Number(b.amount) || 0;
    return b.docProofType === 'Bukti penarikan simpanan' ? a - val : a + val;
  }, 0));
  const totalSimpanan = totalSimpananPokok + totalSimpananWajib + totalSimpananSukarela;

  const kasMasuk = db.cash.filter(c => c.type === 'Masuk').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const kasKeluar = db.cash.filter(c => c.type === 'Keluar').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const kasSaldo = Math.max(0, kasMasuk - kasKeluar);

  const totalPinjaman = db.loans.filter(l => l.status === 'Disetujui').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const totalAngsuran = db.payments.reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const piutangPinjaman = Math.max(0, totalPinjaman - Math.round(totalAngsuran * 0.85));

  const pendapatanJasa = Math.round(totalAngsuran * 0.15) + db.cash.filter(c => c.type === 'Masuk' && c.category === 'Pendapatan Jasa').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const pendapatanAdmin = db.loans.filter(l => l.status === 'Disetujui').length * 50000;
  const totalPendapatan = pendapatanJasa + pendapatanAdmin;

  const bebanOperasional = db.cash.filter(c => c.type === 'Keluar' && c.category !== 'Pencairan Pinjaman').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const shuBersih = totalPendapatan - bebanOperasional;

  const asetTetap = Number(db.settings.asetTetap) || 15000000;
  const totalAktiva = kasSaldo + piutangPinjaman + asetTetap;
  const simpananSukarelaHutang = totalSimpananSukarela + (Number(db.settings.hutangLancar) || 0);
  const modalEkuitas = totalSimpananPokok + totalSimpananWajib + Math.max(0, totalAktiva - simpananSukarelaHutang - totalSimpananPokok - totalSimpananWajib - Math.max(0, shuBersih));
  const totalPasiva = simpananSukarelaHutang + modalEkuitas + Math.max(0, shuBersih);

  return {
    totalSimpananPokok, totalSimpananWajib, totalSimpananSukarela, totalSimpanan,
    kasMasuk, kasKeluar, kasSaldo, totalPinjaman, totalAngsuran, piutangPinjaman,
    pendapatanJasa, pendapatanAdmin, totalPendapatan, bebanOperasional, shuBersih,
    asetTetap, totalAktiva, simpananSukarelaHutang, modalEkuitas, totalPasiva
  };
}

function shu() {
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  const canManageShu = isSuperAdmin() || u.role === 'Bendahara' || u.role === 'Ketua';
  const m = getFinancialMetrics();
  const cfg = db.shuConfig || defaultDb.shuConfig;
  const poolShu = Math.max(0, m.shuBersih);
  const rows = isMember ? db.shu.filter(s => normKey(s.memberName) === normKey(u.fullName)) : db.shu;

  return `
    <div class="section-head">
      <div><h2>${t('navShu')}</h2><p>Perhitungan pembagian Sisa Hasil Usaha (SHU) anggota tahun buku ${cfg.year}</p></div>
      ${canManageShu ? `<button class="btn primary" onclick="recalculateShuModal()">⚙ Hitung &amp; Distribusikan SHU</button>` : ''}
    </div>
    <div class="subcards">
      <div class="mini-card"><small>ESTIMASI SHU TAHUN BERJALAN</small><b>${money(poolShu)}</b></div>
      <div class="mini-card"><small>ALOKASI JASA MODAL (${cfg.jasaModalPct}%)</small><b>${money(Math.round(poolShu * (cfg.jasaModalPct / 100)))}</b></div>
      <div class="mini-card"><small>ALOKASI JASA USAHA (${cfg.jasaUsahaPct}%)</small><b>${money(Math.round(poolShu * (cfg.jasaUsahaPct / 100)))}</b></div>
    </div>
    <div class="panel">
      <div class="panel-head"><div><h3>Daftar Pembagian SHU Anggota</h3><p>Proporsi berdasarkan akumulasi simpanan dan partisipasi pinjaman anggota</p></div></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Tahun</th><th>Nama Anggota</th><th>Total Simpanan</th><th>Partisipasi Pinjaman</th><th>Jasa Modal</th><th>Jasa Usaha</th><th>Total SHU</th><th>Status</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map(s => `<tr>
              <td><b>${s.year}</b></td>
              <td><b>${s.memberName}</b></td>
              <td>${money(s.simpananTotal)}</td>
              <td>${money(s.pinjamanTotal)}</td>
              <td>${money(s.jasaModal)}</td>
              <td>${money(s.jasaUsaha)}</td>
              <td><b>${money(s.total)}</b></td>
              <td><span class="status">${s.status}</span></td>
            </tr>`).join('') : '<tr><td colspan="8" class="empty">Belum ada data pembagian SHU.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function recalculateShuModal() {
  const cfg = db.shuConfig || defaultDb.shuConfig;
  const m = getFinancialMetrics();
  openModal('Hitung & Distribusikan SHU Anggota', `
    <div class="notice-box">SHU bersih berjalan terdeteksi sebesar <b>${money(Math.max(0, m.shuBersih))}</b>. Atur persentase pembagian sesuai AD/ART Koperasi.</div>
    <div class="form-grid">
      <div class="field"><label>Tahun Buku</label><input id="shuYear" value="${cfg.year}"></div>
      <div class="field"><label>Total Dana SHU Dibagikan (Rp)</label><input id="shuPool" type="number" value="${Math.max(1500000, m.shuBersih)}"></div>
      <div class="field"><label>Jasa Modal Simpanan (%)</label><input id="shuModalPct" type="number" value="${cfg.jasaModalPct}"></div>
      <div class="field"><label>Jasa Usaha Pinjaman (%)</label><input id="shuUsahaPct" type="number" value="${cfg.jasaUsahaPct}"></div>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Batal</button>
      <button class="btn primary" onclick="executeShuDistribution()">Hitung &amp; Simpan SHU</button>
    </div>
  `);
}

async function syncFinanceReportsToSupabase(silent = false) {
  if (!sb || usingDemo) {
    if (!silent) toast('Mode lokal aktif: laporan diperbarui dari data lokal.');
    return false;
  }
  try {
    await loadProfileAndData(false);
    const m = getFinancialMetrics();
    const year = String((db.settings && db.settings.year) || '2026');
    const actor = (getActiveUser() && getActiveUser().fullName) || 'Pengurus';
    const nowIso = new Date().toISOString();

    const neracaPayload = {
      id: 'neraca-' + year,
      report_type: 'neraca',
      fiscal_year: year,
      kas_saldo: m.kasSaldo,
      piutang_pinjaman: m.piutangPinjaman,
      aset_tetap: m.asetTetap,
      total_aktiva: m.totalAktiva,
      simpanan_sukarela: m.totalSimpananSukarela,
      hutang_lancar: Number(db.settings.hutangLancar) || 0,
      simpanan_pokok: m.totalSimpananPokok,
      simpanan_wajib: m.totalSimpananWajib,
      modal_ekuitas: m.modalEkuitas,
      shu_berjalan: Math.max(0, m.shuBersih),
      total_pasiva: m.totalPasiva,
      payload: m,
      updated_by: actor,
      updated_at: nowIso
    };

    const phuPayload = {
      id: 'phu-' + year,
      report_type: 'phu',
      fiscal_year: year,
      pendapatan_jasa: m.pendapatanJasa,
      pendapatan_admin: m.pendapatanAdmin,
      total_pendapatan: m.totalPendapatan,
      beban_operasional: m.bebanOperasional,
      shu_berjalan: m.shuBersih,
      payload: m,
      updated_by: actor,
      updated_at: nowIso
    };

    const rekapPayload = {
      id: 'rekap-' + year,
      report_type: 'rekap_laporan',
      fiscal_year: year,
      total_aktiva: m.totalAktiva,
      total_pasiva: m.totalPasiva,
      total_pendapatan: m.totalPendapatan,
      beban_operasional: m.bebanOperasional,
      shu_berjalan: m.shuBersih,
      payload: {
        metrics: m,
        counts: {
          members: db.members.length,
          savings: db.savings.length,
          loans: db.loans.length,
          payments: db.payments.length,
          cash: db.cash.length,
          shu: db.shu.length
        }
      },
      updated_by: actor,
      updated_at: nowIso
    };

    const { error } = await sb.from('financial_reports').upsert([neracaPayload, phuPayload, rekapPayload], { onConflict: 'id' });
    if (error) {
      if (!silent) toast('Gagal sinkron laporan ke Supabase: ' + error.message);
      return false;
    }
    saveLocal();
    render();
    if (!silent) toast('Neraca, PHU & Laporan berhasil disinkronkan ke Supabase.');
    return true;
  } catch (err) {
    if (!silent) toast('Kendala koneksi Supabase saat sinkron laporan.');
    return false;
  }
}

async function executeShuDistribution() {
  const year = document.getElementById('shuYear').value.trim() || '2026';
  const pool = Number(document.getElementById('shuPool').value) || 0;
  const modalPct = Number(document.getElementById('shuModalPct').value) || 40;
  const usahaPct = Number(document.getElementById('shuUsahaPct').value) || 35;

  db.shuConfig.year = year;
  db.shuConfig.jasaModalPct = modalPct;
  db.shuConfig.jasaUsahaPct = usahaPct;

  const poolModal = pool * (modalPct / 100);
  const poolUsaha = pool * (usahaPct / 100);
  const activeMembers = db.members.filter(m => m.status === 'Aktif');
  const totalAllSimp = activeMembers.reduce((acc, mem) => acc + db.savings.filter(s => normKey(s.memberName) === normKey(mem.name) && s.docProofType !== 'Bukti penarikan simpanan').reduce((a, b) => a + (Number(b.amount) || 0), 0), 0) || 1;
  const totalAllLoan = activeMembers.reduce((acc, mem) => acc + db.loans.filter(l => normKey(l.memberName) === normKey(mem.name) && l.status === 'Disetujui').reduce((a, b) => a + (Number(b.amount) || 0), 0), 0) || 1;

  const newRows = activeMembers.map((mem, idx) => {
    const simp = db.savings.filter(s => normKey(s.memberName) === normKey(mem.name) && s.docProofType !== 'Bukti penarikan simpanan').reduce((a, b) => a + (Number(b.amount) || 0), 0);
    const loan = db.loans.filter(l => normKey(l.memberName) === normKey(mem.name) && l.status === 'Disetujui').reduce((a, b) => a + (Number(b.amount) || 0), 0);
    const jm = Math.round(poolModal * (simp / totalAllSimp));
    const ju = Math.round(poolUsaha * (loan / totalAllLoan));
    return {
      id: generateUuid(),
      year,
      memberId: mem.id || '',
      memberName: mem.name,
      simpananTotal: simp,
      pinjamanTotal: loan,
      jasaModal: jm,
      jasaUsaha: ju,
      total: jm + ju,
      status: 'Siap Dibagikan'
    };
  });

  db.shu = [...newRows, ...db.shu.filter(x => x.year !== year)];
  saveLocal();

  let sbSynced = false;
  if (sb && !usingDemo) {
    try {
      await sb.from('shu_distributions').delete().eq('fiscal_year', year);
      if (newRows.length) {
        const rowsToInsert = newRows.map(r => ({
          id: r.id,
          fiscal_year: r.year,
          member_id: isValidUuid(r.memberId) ? r.memberId : null,
          member_name: r.memberName,
          total_savings: r.simpananTotal,
          total_loans: r.pinjamanTotal,
          jasa_modal: r.jasaModal,
          jasa_usaha: r.jasaUsaha,
          total_shu: r.total,
          status: r.status
        }));
        const { error: insErr } = await sb.from('shu_distributions').insert(rowsToInsert);
        if (!insErr) sbSynced = true;
      } else {
        sbSynced = true;
      }
      await sb.from('cooperative_settings').upsert({
        id: 'default',
        cooperative_name: db.settings.name,
        fiscal_year: year,
        shu_jasa_modal_pct: modalPct,
        shu_jasa_usaha_pct: usahaPct,
        updated_at: new Date().toISOString()
      }, { onConflict: 'id' });
      await syncFinanceReportsToSupabase(true);
    } catch (_) {}
  }

  triggerAutoSheetSync();
  writeAudit('Distribusi SHU', `Tahun buku ${year} • Total SHU ${money(pool)}`);
  closeModal();
  render();
  toast(sbSynced ? 'Perhitungan SHU tersimpan & tersinkron ke Supabase.' : 'Perhitungan SHU diperbarui (lokal).');
}

function neraca() {
  const m = getFinancialMetrics();
  return `
    <div class="section-head">
      <div><h2>${t('navNeraca')}</h2><p>Posisi Aktiva (Aset) dan Pasiva (Kewajiban &amp; Ekuitas) per ${today()}</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn" onclick="syncFinanceReportsToSupabase(false)">↻ Sinkron Supabase</button>
        <button class="btn" onclick="exportBalanceSheetCSV()">⬇ Unduh CSV</button>
        <button class="btn primary" onclick="previewDocKey='neraca';go('reports')">🖨 Cetak PDF Neraca</button>
      </div>
    </div>
    <div class="fin-grid">
      <div class="fin-box">
        <div class="fin-box-head">AKTIVA (ASET KOPERASI)</div>
        <div class="fin-row"><b>1. Aktiva Lancar</b><span></span></div>
        <div class="fin-row sub-row"><span>Kas &amp; Setara Kas</span><b>${money(m.kasSaldo)}</b></div>
        <div class="fin-row sub-row"><span>Piutang Pinjaman Anggota</span><b>${money(m.piutangPinjaman)}</b></div>
        <div class="fin-row"><b>2. Aktiva Tetap</b><span></span></div>
        <div class="fin-row sub-row"><span>Inventaris &amp; Peralatan Kantor</span><b>${money(m.asetTetap)}</b></div>
        <div class="fin-row total-row"><span>TOTAL AKTIVA</span><span>${money(m.totalAktiva)}</span></div>
      </div>
      <div class="fin-box">
        <div class="fin-box-head">PASIVA (KEWAJIBAN &amp; EKUITAS)</div>
        <div class="fin-row"><b>1. Kewajiban Lancar</b><span></span></div>
        <div class="fin-row sub-row"><span>Simpanan Sukarela Anggota</span><b>${money(m.totalSimpananSukarela)}</b></div>
        <div class="fin-row sub-row"><span>Kewajiban / Titipan Lancar</span><b>${money(Number(db.settings.hutangLancar) || 0)}</b></div>
        <div class="fin-row"><b>2. Ekuitas / Modal Koperasi</b><span></span></div>
        <div class="fin-row sub-row"><span>Simpanan Pokok Anggota</span><b>${money(m.totalSimpananPokok)}</b></div>
        <div class="fin-row sub-row"><span>Simpanan Wajib Anggota</span><b>${money(m.totalSimpananWajib)}</b></div>
        <div class="fin-row sub-row"><span>Modal Penyertaan &amp; Cadangan</span><b>${money(m.modalEkuitas - m.totalSimpananPokok - m.totalSimpananWajib)}</b></div>
        <div class="fin-row sub-row"><span>SHU Tahun Berjalan</span><b>${money(Math.max(0, m.shuBersih))}</b></div>
        <div class="fin-row total-row"><span>TOTAL PASIVA</span><span>${money(m.totalPasiva)}</span></div>
      </div>
    </div>
  `;
}

function phu() {
  const m = getFinancialMetrics();
  return `
    <div class="section-head">
      <div><h2>${t('navPhu')}</h2><p>Perhitungan Hasil Usaha (Laba/Rugi Operasional Koperasi) Tahun Buku ${db.settings.year}</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn" onclick="syncFinanceReportsToSupabase(false)">↻ Sinkron Supabase</button>
        <button class="btn" onclick="exportPhuCSV()">⬇ Unduh CSV</button>
        <button class="btn primary" onclick="previewDocKey='phu';go('reports')">🖨 Cetak PDF PHU</button>
      </div>
    </div>
    <div class="panel">
      <div class="fin-box" style="margin-bottom:0">
        <div class="fin-box-head">RINCIAN PENDAPATAN &amp; BEBAN OPERASIONAL</div>
        <div class="fin-row"><b>A. PENDAPATAN USAHA KOPERASI</b><span></span></div>
        <div class="fin-row sub-row"><span>Pendapatan Jasa / Margin Pinjaman</span><b>${money(m.pendapatanJasa)}</b></div>
        <div class="fin-row sub-row"><span>Pendapatan Administrasi &amp; Provisi</span><b>${money(m.pendapatanAdmin)}</b></div>
        <div class="fin-row" style="background:#faf8ff;font-weight:700"><span>Jumlah Pendapatan Usaha</span><span>${money(m.totalPendapatan)}</span></div>

        <div class="fin-row"><b>B. BEBAN OPERASIONAL &amp; ADMINISTRASI</b><span></span></div>
        <div class="fin-row sub-row"><span>Beban Operasional Kantor &amp; Umum</span><b>${money(m.bebanOperasional)}</b></div>
        <div class="fin-row" style="background:#faf8ff;font-weight:700"><span>Jumlah Beban Operasional</span><span>${money(m.bebanOperasional)}</span></div>

        <div class="fin-row total-row"><span>SISA HASIL USAHA (SHU) BERSIH PERIODE BERJALAN</span><span>${money(m.shuBersih)}</span></div>
      </div>
    </div>
  `;
}

function getReportCatalog() {
  const totalSimpanan = db.savings.reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const totalPinjaman = db.loans.reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const totalAngsuran = db.payments.reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const kasMasuk = db.cash.filter(c => c.type === 'Masuk').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const kasKeluar = db.cash.filter(c => c.type === 'Keluar').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const totalShu = db.shu.reduce((a, b) => a + (Number(b.total) || 0), 0);
  const m = getFinancialMetrics();

  return {
    all: { key: 'all', title: 'Laporan Rekap Lengkap', badge: '6 Modul Aktif', code: 'LAP-KBI/REKAP/' + db.settings.year, subtitle: 'Ikhtisar menyeluruh seluruh modul operasional dan keuangan koperasi' },
    members: { key: 'members', title: 'Data Anggota', badge: db.members.length + ' Anggota', code: 'LAP-KBI/AGT/' + db.settings.year, subtitle: 'Daftar resmi keanggotaan aktif dan status registrasi' },
    savings: { key: 'savings', title: 'Laporan Simpanan', badge: money(totalSimpanan), code: 'LAP-KBI/SMP/' + db.settings.year, subtitle: 'Rekapitulasi transaksi simpanan pokok, wajib, dan sukarela' },
    loans: { key: 'loans', title: 'Laporan Pinjaman', badge: money(totalPinjaman), code: 'LAP-KBI/PNJ/' + db.settings.year, subtitle: 'Daftar penyaluran pinjaman anggota beserta tenor dan margin' },
    installments: { key: 'installments', title: 'Laporan Angsuran', badge: money(totalAngsuran), code: 'LAP-KBI/ANG/' + db.settings.year, subtitle: 'Riwayat pembayaran angsuran pokok dan jasa pinjaman' },
    cash: { key: 'cash', title: 'Arus Kas', badge: money(kasMasuk - kasKeluar), code: 'LAP-KBI/KAS/' + db.settings.year, subtitle: 'Laporan mutasi kas masuk, kas keluar, dan saldo bersih kas' },
    shu: { key: 'shu', title: 'Laporan SHU', badge: money(totalShu), code: 'LAP-KBI/SHU/' + db.settings.year, subtitle: 'Laporan pembagian Sisa Hasil Usaha (SHU) kepada anggota' },
    neraca: { key: 'neraca', title: 'Neraca Keuangan', badge: money(m.totalAktiva), code: 'LAP-KBI/NRC/' + db.settings.year, subtitle: 'Laporan posisi keuangan aktiva dan pasiva koperasi' },
    phu: { key: 'phu', title: 'Laporan PHU', badge: money(m.shuBersih), code: 'LAP-KBI/PHU/' + db.settings.year, subtitle: 'Laporan Perhitungan Hasil Usaha (Pendapatan & Beban)' },
    documents: { key: 'documents', title: 'Arsip Dokumen', badge: db.documents.length + ' Dokumen', code: 'LAP-KBI/DOK/' + db.settings.year, subtitle: 'Daftar register surat menyurat, SK, akad, dan dokumen koperasi' }
  };
}

function buildOfficialDocumentHTML(docKey) {
  const cat = getReportCatalog();
  const info = cat[docKey] || cat.all;
  const u = getActiveUser();
  const coopName = db.settings.name || 'KOPERASI BUMI IMPACT';
  const coopAddr = db.settings.address || 'Tanjung Burung, Teluk Naga, Tangerang';
  const coopContact = `Telp: ${db.settings.phone || '021-5551234'} • Email: ${db.settings.email || 'admin@koperasi.id'}`;
  const m = getFinancialMetrics();

  let summaryHTML = '';
  let bodyTableHTML = '';

  if (docKey === 'members') {
    const aktif = db.members.filter(x => x.status === 'Aktif').length;
    summaryHTML = `
      <div class="doc-sum-box"><small>TOTAL ANGGOTA</small><strong>${db.members.length} Orang</strong></div>
      <div class="doc-sum-box"><small>ANGGOTA AKTIF</small><strong>${aktif} Orang</strong></div>
      <div class="doc-sum-box"><small>TAHUN BUKU</small><strong>${db.settings.year}</strong></div>`;
    bodyTableHTML = `<table class="doc-table">
      <thead><tr><th>No</th><th>ID Anggota</th><th>Nama Lengkap</th><th>NIK</th><th>No. HP</th><th>Alamat</th><th>Tgl Gabung</th><th>Status</th></tr></thead>
      <tbody>${db.members.map((x, i) => `<tr><td>${i+1}</td><td><b>${x.no}</b></td><td><b>${x.name}</b></td><td>${x.nik||'-'}</td><td>${x.phone||'-'}</td><td>${x.address||'-'}</td><td>${x.joinDate||'-'}</td><td>${x.status}</td></tr>`).join('')}</tbody>
    </table>`;
  } else if (docKey === 'savings') {
    summaryHTML = `
      <div class="doc-sum-box"><small>SIMPANAN POKOK</small><strong>${money(m.totalSimpananPokok)}</strong></div>
      <div class="doc-sum-box"><small>SIMPANAN WAJIB</small><strong>${money(m.totalSimpananWajib)}</strong></div>
      <div class="doc-sum-box"><small>TOTAL SALDO SIMPANAN</small><strong>${money(m.totalSimpanan)}</strong></div>`;
    bodyTableHTML = `<table class="doc-table">
      <thead><tr><th>No</th><th>Tanggal</th><th>Nama Anggota</th><th>Jenis Simpanan</th><th>Keterangan</th><th>Status</th><th style="text-align:right">Nominal</th></tr></thead>
      <tbody>${db.savings.map((s, i) => `<tr><td>${i+1}</td><td>${s.date}</td><td><b>${s.memberName}</b></td><td>${s.type}</td><td>${s.note||'-'}</td><td>${s.status}</td><td style="text-align:right"><b>${money(s.amount)}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="6">TOTAL AKUMULASI SIMPANAN</td><td style="text-align:right">${money(m.totalSimpanan)}</td></tr></tfoot>
    </table>`;
  } else if (docKey === 'loans') {
    summaryHTML = `
      <div class="doc-sum-box"><small>TOTAL PINJAMAN DISETUJUI</small><strong>${money(m.totalPinjaman)}</strong></div>
      <div class="doc-sum-box"><small>JUMLAH REKENING PINJAMAN</small><strong>${db.loans.length} Pinjaman</strong></div>
      <div class="doc-sum-box"><small>SISA PIUTANG ESTIMASI</small><strong>${money(m.piutangPinjaman)}</strong></div>`;
    bodyTableHTML = `<table class="doc-table">
      <thead><tr><th>No</th><th>Kode</th><th>Nama Anggota</th><th>Tenor</th><th>Margin</th><th>Tujuan</th><th>Status</th><th style="text-align:right">Pokok Pinjaman</th></tr></thead>
      <tbody>${db.loans.map((l, i) => `<tr><td>${i+1}</td><td><b>${l.code}</b></td><td><b>${l.memberName}</b></td><td>${l.tenor} Bln</td><td>${l.margin}%</td><td>${l.purpose||'-'}</td><td>${l.status}</td><td style="text-align:right"><b>${money(l.amount)}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="7">TOTAL PENYALURAN PINJAMAN</td><td style="text-align:right">${money(db.loans.reduce((a,b)=>a+(Number(b.amount)||0),0))}</td></tr></tfoot>
    </table>`;
  } else if (docKey === 'installments') {
    summaryHTML = `
      <div class="doc-sum-box"><small>TOTAL ANGSURAN MASUK</small><strong>${money(m.totalAngsuran)}</strong></div>
      <div class="doc-sum-box"><small>FREKUENSI PEMBAYARAN</small><strong>${db.payments.length} Transaksi</strong></div>
      <div class="doc-sum-box"><small>TAHUN BUKU</small><strong>${db.settings.year}</strong></div>`;
    bodyTableHTML = `<table class="doc-table">
      <thead><tr><th>No</th><th>Tanggal</th><th>Kode Pinjaman</th><th>Nama Anggota</th><th>Angsuran Ke</th><th>Metode</th><th style="text-align:right">Nominal Bayar</th></tr></thead>
      <tbody>${db.payments.map((p, i) => `<tr><td>${i+1}</td><td>${p.date}</td><td><b>${p.loanCode}</b></td><td><b>${p.memberName}</b></td><td>Ke-${p.ke}</td><td>${p.method}</td><td style="text-align:right"><b>${money(p.amount)}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="6">TOTAL PENERIMAAN ANGSURAN</td><td style="text-align:right">${money(m.totalAngsuran)}</td></tr></tfoot>
    </table>`;
  } else if (docKey === 'cash') {
    summaryHTML = `
      <div class="doc-sum-box"><small>TOTAL KAS MASUK</small><strong>${money(m.kasMasuk)}</strong></div>
      <div class="doc-sum-box"><small>TOTAL KAS KELUAR</small><strong>${money(m.kasKeluar)}</strong></div>
      <div class="doc-sum-box"><small>SALDO BERSIH KAS</small><strong>${money(m.kasMasuk - m.kasKeluar)}</strong></div>`;
    bodyTableHTML = `<table class="doc-table">
      <thead><tr><th>No</th><th>Tanggal</th><th>Jenis</th><th>Kategori</th><th>Uraian Transaksi</th><th style="text-align:right">Nominal</th></tr></thead>
      <tbody>${db.cash.map((c, i) => `<tr><td>${i+1}</td><td>${c.date}</td><td><b>${c.type}</b></td><td>${c.category}</td><td>${c.desc}</td><td style="text-align:right"><b>${money(c.amount)}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="5">SALDO AKHIR KAS KOPERASI</td><td style="text-align:right">${money(m.kasMasuk - m.kasKeluar)}</td></tr></tfoot>
    </table>`;
  } else if (docKey === 'shu') {
    const totShu = db.shu.reduce((a, b) => a + (Number(b.total) || 0), 0);
    summaryHTML = `
      <div class="doc-sum-box"><small>TOTAL SHU DIBAGIKAN</small><strong>${money(totShu)}</strong></div>
      <div class="doc-sum-box"><small>PENERIMA SHU</small><strong>${db.shu.length} Anggota</strong></div>
      <div class="doc-sum-box"><small>TAHUN BUKU</small><strong>${db.shuConfig.year}</strong></div>`;
    bodyTableHTML = `<table class="doc-table">
      <thead><tr><th>No</th><th>Tahun</th><th>Nama Anggota</th><th style="text-align:right">Jasa Modal</th><th style="text-align:right">Jasa Usaha</th><th>Status</th><th style="text-align:right">Total SHU</th></tr></thead>
      <tbody>${db.shu.map((s, i) => `<tr><td>${i+1}</td><td>${s.year}</td><td><b>${s.memberName}</b></td><td style="text-align:right">${money(s.jasaModal)}</td><td style="text-align:right">${money(s.jasaUsaha)}</td><td>${s.status}</td><td style="text-align:right"><b>${money(s.total)}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="6">TOTAL DISTRIBUSI SHU</td><td style="text-align:right">${money(totShu)}</td></tr></tfoot>
    </table>`;
  } else if (docKey === 'neraca') {
    summaryHTML = `
      <div class="doc-sum-box"><small>TOTAL AKTIVA</small><strong>${money(m.totalAktiva)}</strong></div>
      <div class="doc-sum-box"><small>TOTAL PASIVA</small><strong>${money(m.totalPasiva)}</strong></div>
      <div class="doc-sum-box"><small>STATUS NERACA</small><strong>SEIMBANG (BALANCE)</strong></div>`;
    bodyTableHTML = `<table class="doc-table">
      <thead><tr><th>Pos Aktiva</th><th style="text-align:right">Nilai (Rp)</th><th>Pos Pasiva</th><th style="text-align:right">Nilai (Rp)</th></tr></thead>
      <tbody>
        <tr><td>Kas &amp; Setara Kas</td><td style="text-align:right">${money(m.kasSaldo)}</td><td>Simpanan Sukarela</td><td style="text-align:right">${money(m.totalSimpananSukarela)}</td></tr>
        <tr><td>Piutang Pinjaman Anggota</td><td style="text-align:right">${money(m.piutangPinjaman)}</td><td>Kewajiban Lancar</td><td style="text-align:right">${money(Number(db.settings.hutangLancar) || 0)}</td></tr>
        <tr><td>Aktiva Tetap &amp; Inventaris</td><td style="text-align:right">${money(m.asetTetap)}</td><td>Simpanan Pokok &amp; Wajib</td><td style="text-align:right">${money(m.totalSimpananPokok + m.totalSimpananWajib)}</td></tr>
        <tr><td></td><td></td><td>Modal Cadangan &amp; SHU Berjalan</td><td style="text-align:right">${money(m.totalPasiva - m.totalSimpananSukarela - (Number(db.settings.hutangLancar) || 0) - m.totalSimpananPokok - m.totalSimpananWajib)}</td></tr>
      </tbody>
      <tfoot><tr><td>TOTAL AKTIVA</td><td style="text-align:right">${money(m.totalAktiva)}</td><td>TOTAL PASIVA</td><td style="text-align:right">${money(m.totalPasiva)}</td></tr></tfoot>
    </table>`;
  } else if (docKey === 'phu') {
    summaryHTML = `
      <div class="doc-sum-box"><small>TOTAL PENDAPATAN</small><strong>${money(m.totalPendapatan)}</strong></div>
      <div class="doc-sum-box"><small>TOTAL BEBAN USAHA</small><strong>${money(m.bebanOperasional)}</strong></div>
      <div class="doc-sum-box"><small>SHU BERSIH BERJALAN</small><strong>${money(m.shuBersih)}</strong></div>`;
    bodyTableHTML = `<table class="doc-table">
      <thead><tr><th>Kode</th><th>Uraian Pos Perhitungan Hasil Usaha</th><th style="text-align:right">Jumlah (Rp)</th></tr></thead>
      <tbody>
        <tr><td>401</td><td>Pendapatan Jasa / Margin Pinjaman</td><td style="text-align:right">${money(m.pendapatanJasa)}</td></tr>
        <tr><td>402</td><td>Pendapatan Administrasi Pinjaman</td><td style="text-align:right">${money(m.pendapatanAdmin)}</td></tr>
        <tr><td>501</td><td>Beban Operasional &amp; Administrasi Kantor</td><td style="text-align:right">(${money(m.bebanOperasional)})</td></tr>
      </tbody>
      <tfoot><tr><td colspan="2">SISA HASIL USAHA (SHU) BERSIH</td><td style="text-align:right">${money(m.shuBersih)}</td></tr></tfoot>
    </table>`;
  } else if (docKey === 'documents') {
    summaryHTML = `
      <div class="doc-sum-box"><small>TOTAL ARSIP SURAT</small><strong>${db.documents.length} Dokumen</strong></div>
      <div class="doc-sum-box"><small>SURAT DISAHKAN</small><strong>${db.documents.filter(d=>d.status==='Disahkan').length} Dokumen</strong></div>
      <div class="doc-sum-box"><small>TAHUN BUKU</small><strong>${db.settings.year}</strong></div>`;
    bodyTableHTML = `<table class="doc-table">
      <thead><tr><th>No</th><th>Nomor Surat</th><th>Tanggal</th><th>Perihal / Judul</th><th>Kategori</th><th>Terkait</th><th>Status</th></tr></thead>
      <tbody>${db.documents.map((d, i) => `<tr><td>${i+1}</td><td><b>${d.number}</b></td><td>${d.date}</td><td><b>${d.title}</b></td><td>${d.category}</td><td>${d.owner}</td><td>${d.status}</td></tr>`).join('')}</tbody>
    </table>`;
  } else {
    summaryHTML = `
      <div class="doc-sum-box"><small>ANGGOTA AKTIF</small><strong>${db.members.filter(x=>x.status==='Aktif').length} Orang</strong></div>
      <div class="doc-sum-box"><small>TOTAL SIMPANAN</small><strong>${money(m.totalSimpanan)}</strong></div>
      <div class="doc-sum-box"><small>SALDO BERSIH KAS</small><strong>${money(m.kasMasuk - m.kasKeluar)}</strong></div>`;
    bodyTableHTML = `<table class="doc-table">
      <thead><tr><th>No</th><th>Modul / Komponen Laporan</th><th>Volume Data</th><th style="text-align:right">Nilai Nominal</th></tr></thead>
      <tbody>
        <tr><td>1</td><td><b>Keanggotaan Koperasi</b></td><td>${db.members.length} Anggota Terdaftar</td><td style="text-align:right">-</td></tr>
        <tr><td>2</td><td><b>Akumulasi Simpanan Anggota</b></td><td>${db.savings.length} Transaksi Setoran</td><td style="text-align:right"><b>${money(m.totalSimpanan)}</b></td></tr>
        <tr><td>3</td><td><b>Penyaluran Pinjaman Anggota</b></td><td>${db.loans.length} Rekening Pinjaman</td><td style="text-align:right"><b>${money(m.totalPinjaman)}</b></td></tr>
        <tr><td>4</td><td><b>Penerimaan Angsuran Pinjaman</b></td><td>${db.payments.length} Kali Angsuran</td><td style="text-align:right"><b>${money(m.totalAngsuran)}</b></td></tr>
        <tr><td>5</td><td><b>Posisi Kas Masuk &amp; Kas Keluar</b></td><td>${db.cash.length} Mutasi Kas</td><td style="text-align:right"><b>${money(m.kasMasuk - m.kasKeluar)}</b></td></tr>
        <tr><td>6</td><td><b>Estimasi SHU Tahun Berjalan</b></td><td>Tahun Buku ${db.settings.year}</td><td style="text-align:right"><b>${money(m.shuBersih)}</b></td></tr>
      </tbody>
    </table>`;
  }

  return `
    <div class="doc-preview">
      <div class="doc-kop">
        <div class="doc-kop-brand">
          <div class="doc-kop-logo">${LOGO_SVG}</div>
          <div>
            <h1>${coopName}</h1>
            <p>${coopAddr}<br>${coopContact}</p>
          </div>
        </div>
        <div class="doc-meta">
          <b>${info.code}</b>
          Tanggal Cetak: ${today()}<br>
          Dicetak oleh: ${u.fullName} (${u.role})
        </div>
      </div>

      <div class="doc-center-head">
        <h2>${info.title}</h2>
        <p>${info.subtitle}</p>
      </div>

      <div class="doc-summary-strip">${summaryHTML}</div>
      ${bodyTableHTML}

      <table class="doc-sign-table">
        <tr>
          <td>
            <div class="doc-sign-role">Mengetahui,<br><b>Ketua ${coopName}</b></div>
            <div class="doc-sign-space"></div>
            <div class="doc-sign-line">${db.settings.ketuaName || 'Ketua Koperasi'}<span class="doc-sign-sub">Ketua Pengurus</span></div>
          </td>
          <td>
            <div class="doc-sign-role">Tangerang, ${today()}<br><b>Bendahara / Administrasi</b></div>
            <div class="doc-sign-space"></div>
            <div class="doc-sign-line">${db.settings.bendaharaName || 'Bendahara Koperasi'}<span class="doc-sign-sub">Bendahara Koperasi</span></div>
          </td>
        </tr>
      </table>

      <div class="doc-foot-note">
        <span>Dokumen resmi diterbitkan melalui Sistem Tata Kelola ${coopName}</span>
        <span>Tahun Buku ${db.settings.year}</span>
      </div>
    </div>
  `;
}

function downloadCSVFile(filename, headers, rows) {
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(','), ...rows.map(r => r.map(esc).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('File CSV berhasil diunduh: ' + filename);
}

function exportReportCSV(key) {
  const m = getFinancialMetrics();
  if (key === 'members') {
    downloadCSVFile(`data_anggota_${today()}.csv`, ['No Anggota', 'Nama Lengkap', 'NIK', 'No HP', 'Alamat', 'Tgl Gabung', 'Status'],
      db.members.map(x => [x.no, x.name, x.nik, x.phone, x.address, x.joinDate, x.status]));
  } else if (key === 'savings') {
    downloadCSVFile(`laporan_simpanan_${today()}.csv`, ['Tanggal', 'Nama Anggota', 'Jenis Simpanan', 'Nominal', 'Keterangan', 'Status'],
      db.savings.map(s => [s.date, s.memberName, s.type, s.amount, s.note, s.status]));
  } else if (key === 'loans') {
    downloadCSVFile(`laporan_pinjaman_${today()}.csv`, ['Kode', 'Nama Anggota', 'Pokok Pinjaman', 'Tenor (Bln)', 'Margin (%)', 'Tujuan', 'Status'],
      db.loans.map(l => [l.code, l.memberName, l.amount, l.tenor, l.margin, l.purpose, l.status]));
  } else if (key === 'installments') {
    downloadCSVFile(`laporan_angsuran_${today()}.csv`, ['Tanggal', 'Kode Pinjaman', 'Nama Anggota', 'Angsuran Ke', 'Nominal', 'Metode'],
      db.payments.map(p => [p.date, p.loanCode, p.memberName, p.ke, p.amount, p.method]));
  } else if (key === 'cash') {
    downloadCSVFile(`laporan_arus_kas_${today()}.csv`, ['Tanggal', 'Jenis', 'Kategori', 'Uraian', 'Nominal'],
      db.cash.map(c => [c.date, c.type, c.category, c.desc, c.amount]));
  } else if (key === 'shu') {
    downloadCSVFile(`laporan_shu_${today()}.csv`, ['Tahun', 'Nama Anggota', 'Total Simpanan', 'Total Pinjaman', 'Jasa Modal', 'Jasa Usaha', 'Total SHU', 'Status'],
      db.shu.map(s => [s.year, s.memberName, s.simpananTotal, s.pinjamanTotal, s.jasaModal, s.jasaUsaha, s.total, s.status]));
  } else if (key === 'neraca') {
    exportBalanceSheetCSV();
  } else if (key === 'phu') {
    exportPhuCSV();
  } else if (key === 'documents') {
    downloadCSVFile(`arsip_dokumen_${today()}.csv`, ['Nomor Surat', 'Tanggal', 'Judul', 'Kategori', 'Terkait', 'Status'],
      db.documents.map(d => [d.number, d.date, d.title, d.category, d.owner, d.status]));
  } else {
    downloadCSVFile(`rekap_lengkap_koperasi_${today()}.csv`, ['Modul', 'Jumlah Data', 'Total Nilai'], [
      ['Anggota Aktif', db.members.filter(x=>x.status==='Aktif').length, 0],
      ['Total Simpanan', db.savings.length, m.totalSimpanan],
      ['Total Pinjaman Disetujui', db.loans.filter(x=>x.status==='Disetujui').length, m.totalPinjaman],
      ['Total Angsuran Masuk', db.payments.length, m.totalAngsuran],
      ['Saldo Bersih Kas', db.cash.length, m.kasMasuk - m.kasKeluar],
      ['Estimasi SHU Berjalan', 1, m.shuBersih]
    ]);
  }
}

function exportBalanceSheetCSV() {
  const m = getFinancialMetrics();
  downloadCSVFile(`neraca_keuangan_${today()}.csv`, ['Kelompok', 'Akun', 'Nilai (Rp)'], [
    ['Aktiva Lancar', 'Kas & Setara Kas', m.kasSaldo],
    ['Aktiva Lancar', 'Piutang Pinjaman Anggota', m.piutangPinjaman],
    ['Aktiva Tetap', 'Inventaris & Peralatan Kantor', m.asetTetap],
    ['Total Aktiva', 'TOTAL AKTIVA', m.totalAktiva],
    ['Kewajiban Lancar', 'Simpanan Sukarela Anggota', m.totalSimpananSukarela],
    ['Kewajiban Lancar', 'Hutang / Titipan Lancar', Number(db.settings.hutangLancar) || 500000],
    ['Ekuitas', 'Simpanan Pokok Anggota', m.totalSimpananPokok],
    ['Ekuitas', 'Simpanan Wajib Anggota', m.totalSimpananWajib],
    ['Total Pasiva', 'TOTAL PASIVA', m.totalPasiva]
  ]);
}

function exportPhuCSV() {
  const m = getFinancialMetrics();
  downloadCSVFile(`laporan_phu_${today()}.csv`, ['Kategori', 'Uraian', 'Jumlah (Rp)'], [
    ['Pendapatan', 'Pendapatan Jasa / Margin Pinjaman', m.pendapatanJasa],
    ['Pendapatan', 'Pendapatan Administrasi Pinjaman', m.pendapatanAdmin],
    ['Pendapatan', 'Total Pendapatan Usaha', m.totalPendapatan],
    ['Beban', 'Beban Operasional & Administrasi', m.bebanOperasional],
    ['Hasil Usaha', 'Sisa Hasil Usaha (SHU) Bersih', m.shuBersih]
  ]);
}

function printOfficialReport(docKey) {
  const key = docKey || previewDocKey || 'all';
  const sheet = document.getElementById('printSheet');
  if (!sheet) return;
  sheet.innerHTML = buildOfficialDocumentHTML(key);
  setTimeout(() => window.print(), 120);
}

function reports() {
  const catalog = getReportCatalog();
  const keys = Object.keys(catalog);
  if (!catalog[previewDocKey]) previewDocKey = 'all';

  return `
    <div class="section-head">
      <div><h2>${t('navReports')}</h2><p>Unduh laporan dalam format spreadsheet CSV atau cetak dokumen PDF resmi dengan kop dan tanda tangan pengurus</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn" onclick="syncFinanceReportsToSupabase(false)">↻ Sinkron Semua Laporan ke Supabase</button>
      </div>
    </div>

    <div class="rep-shell">
      <div class="rep-shell-head">
        <div><h3>Pilih Modul Laporan Koperasi</h3><p>Klik kartu modul untuk menampilkan pratinjau dokumen atau langsung unduh CSV / PDF</p></div>
      </div>
      <div class="rep-cards-3">
        ${keys.map(k => {
          const item = catalog[k];
          return `<div class="rep-item-card ${previewDocKey === k ? 'active' : ''}" onclick="previewDocKey='${k}';render()">
            <div>
              <div class="rep-item-title">${item.title}</div>
              <div class="rep-item-count">${item.badge}</div>
            </div>
            <div class="rep-item-btns" onclick="event.stopPropagation()">
              <button type="button" class="rep-btn-csv" onclick="exportReportCSV('${k}')">⬇ CSV</button>
              <button type="button" class="rep-btn-pdf" onclick="previewDocKey='${k}';printOfficialReport('${k}')">🖨 PDF</button>
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>

    <div class="preview-panel">
      <div class="preview-toolbar">
        <div><h3>Pratinjau Dokumen Resmi Siap Cetak</h3><p>Format A4 dengan kop Koperasi Bumi Impact dan kolom pengesahan Ketua &amp; Bendahara</p></div>
        <div class="preview-controls">
          <select class="preview-select" onchange="previewDocKey=this.value;render()">
            ${keys.map(k => `<option value="${k}" ${previewDocKey === k ? 'selected' : ''}>${catalog[k].title}</option>`).join('')}
          </select>
          <button type="button" class="btn" onclick="exportReportCSV('${previewDocKey}')">⬇ Unduh CSV</button>
          <button type="button" class="btn primary" onclick="printOfficialReport('${previewDocKey}')">🖨 Cetak / Simpan PDF</button>
        </div>
      </div>
      ${buildOfficialDocumentHTML(previewDocKey)}
    </div>
  `;
}

function approvals() {
  const u = getActiveUser();
  const role = u.role;
  const visibleApprovals = role === 'Anggota'
    ? db.approvals.filter(a => normKey(a.applicant) === normKey(u.fullName))
    : db.approvals;

  return `
    <div class="section-head">
      <div>
        <h2>${t('navApprovals')}</h2>
        <p>${appLang === 'en' ? 'Approval Authority' : 'Kewenangan Persetujuan'} (${role}): <b>${role === 'Ketua' ? 'Semua Pengajuan (Ketua Koperasi)' : 'Lihat / Pantau Status (Hanya Ketua yang dapat menyetujui)'}</b></p>
      </div>
    </div>
    ${role !== 'Ketua' ? `<div class="notice-box">⚠️ Sesuai tata kelola koperasi, tombol <b>Setujui</b> dan <b>Tolak</b> hanya aktif untuk akun dengan jabatan <b>Ketua</b>.</div>` : ''}
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>${t('lblDate')}</th><th>${t('lblCategory')}</th><th>${appLang === 'en' ? 'Request Type' : 'Jenis Pengajuan'}</th><th>${appLang === 'en' ? 'Applicant' : 'Pemohon'}</th><th>${t('lblAmount')}</th><th>${t('lblNote')}</th><th>${t('lblStatus')}</th><th>${t('lblAction')}</th></tr></thead>
          <tbody>
            ${visibleApprovals.length ? visibleApprovals.map(a => {
              const allowedThis = canApproveItem(a);
              return `<tr>
                <td>${a.date}</td>
                <td><span class="status">${a.category || 'Umum'}</span></td>
                <td><b>${a.type}</b></td>
                <td>${a.applicant}</td>
                <td><b>${a.amount ? money(a.amount) : '-'}</b></td>
                <td>${a.note || '-'}</td>
                <td><span class="status ${a.status === 'Disetujui' ? '' : (a.status === 'Ditolak' ? 'bad' : 'wait')}">${a.status}</span>${a.decidedBy ? `<span class="sub">${appLang === 'en' ? 'By' : 'Oleh'}: ${a.decidedBy}</span>` : ''}</td>
                <td>${a.status === 'Menunggu' && allowedThis ? `<div class="actions">
                  <button class="tiny" style="background:#dcfce7;border-color:#86efac;color:#166534" onclick="decideApproval('${a.id}','Disetujui')">✓ ${appLang === 'en' ? 'Approve' : 'Setujui'}</button>
                  <button class="tiny" style="background:#fee2e2;border-color:#fca5a5;color:#b91c1c" onclick="decideApproval('${a.id}','Ditolak')">✕ ${appLang === 'en' ? 'Reject' : 'Tolak'}</button>
                </div>` : `<span class="sub">${a.status === 'Menunggu' ? 'Menunggu Persetujuan Ketua' : (appLang === 'en' ? 'Completed' : 'Selesai')}</span>`}</td>
              </tr>`;
            }).join('') : `<tr><td colspan="8" class="empty">${appLang === 'en' ? 'No approval requests in queue.' : 'Tidak ada antrean persetujuan saat ini.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function decideApproval(id, decision) {
  if (normalizeRole(getActiveUser().role) !== 'Ketua') {
    return toast('Hanya Ketua Koperasi yang berwenang menyetujui atau menolak pengajuan.');
  }
  const ap = db.approvals.find(x => x.id === id);
  if (!ap) return;
  const u = getActiveUser();
  ap.status = decision;
  ap.decidedBy = `${u.fullName} (${u.role})`;

  if (ap.refId) {
    const loan = db.loans.find(l => l.id === ap.refId);
    if (loan) {
      loan.status = decision;
      if (sb && !usingDemo) {
        try { await sb.from('loans').update({ status: decision }).eq('id', loan.id); } catch (_) {}
      }
      if (decision === 'Disetujui') {
        const cashDisburse = {
          id: generateUuid(),
          date: today(),
          type: 'Keluar',
          category: 'Pencairan Pinjaman',
          docProofType: 'Bukti pencairan pinjaman',
          desc: `Pencairan ${loan.code} (${loan.memberName})`,
          amount: Number(loan.amount) || 0,
          photos: Array.isArray(loan.photos) ? loan.photos : []
        };
        db.cash.unshift(cashDisburse);
        if (sb && !usingDemo) {
          try { await sb.from('cash_transactions').insert({ id: cashDisburse.id, transaction_date: cashDisburse.date, date: cashDisburse.date, direction: cashDisburse.type, transaction_type: cashDisburse.type, type: cashDisburse.type, category: cashDisburse.category, doc_proof_type: cashDisburse.docProofType, description: cashDisburse.desc, amount: cashDisburse.amount, photos: cashDisburse.photos }); } catch (_) {}
        }
      }
    }
    const doc = db.documents.find(d => d.id === ap.refId);
    if (doc) doc.status = decision === 'Disetujui' ? 'Disahkan' : 'Ditolak';

    if (ap.type === 'Pendaftaran Anggota Baru' && decision === 'Disetujui' && ap.metaMember) {
      const newMem = {
        id: generateUuid(),
        no: 'AGT-' + String(db.members.length + 1).padStart(3, '0'),
        name: ap.metaMember.name,
        nik: ap.metaMember.nik,
        phone: ap.metaMember.phone,
        address: ap.metaMember.address,
        joinDate: today(),
        status: 'Aktif',
        role: 'Anggota'
      };
      if (sb && !usingDemo) {
        let { error: memErr } = await sb.from('members').insert({
          id: newMem.id,
          member_number: newMem.no,
          full_name: newMem.name,
          nik: newMem.nik || null,
          phone: newMem.phone || null,
          address: newMem.address || null,
          joined_at: newMem.joinDate,
          status: newMem.status
        });
        if (memErr && /column .* does not exist|Could not find the/i.test(memErr.message || '')) {
          const retry = await sb.from('members').insert({
            id: newMem.id,
            member_no: newMem.no,
            name: newMem.name,
            nik: newMem.nik || null,
            phone: newMem.phone || null,
            address: newMem.address || null,
            join_date: newMem.joinDate,
            status: newMem.status
          });
          memErr = retry.error;
        }
        if (memErr) {
          console.error('Gagal insert anggota dari approval:', memErr);
          toast('Approval disimpan, namun gagal insert ke tabel members: ' + memErr.message);
        }
      }
      db.members.unshift(newMem);
      pushRecordToEdgeSheets('INSERT', 'members', newMem);
    }
  }

  saveLocal();
  if (sb && !usingDemo) {
    try { await sb.from('approvals').update({ status: decision, decided_by: ap.decidedBy }).eq('id', ap.id); } catch (_) {}
  }

  await publishCrossDeviceNotification({
    id: generateUuid(),
    type: 'approval_decision',
    title: `Pengajuan ${decision}: ${ap.type}`,
    message: `Pengajuan atas nama ${ap.applicant} telah ${decision.toLowerCase()} oleh ${ap.decidedBy}.`,
    targetRole: 'ALL',
    recipientName: ap.applicant,
    refId: ap.id
  });

  if (sb && !usingDemo && ap.type === 'Pengajuan Pinjaman') {
    const loanRef = ap.refId ? db.loans.find(l => l.id === ap.refId) : null;
    await onApprovalPinjamanUpdated(
      sb,
      {
        kode: loanRef ? loanRef.code : (ap.refId || ap.id),
        namaAnggota: loanRef ? loanRef.memberName : ap.applicant,
        userIdAnggota: resolveMemberUserId(loanRef ? loanRef.memberId : null, loanRef ? loanRef.memberName : ap.applicant),
        nominal: loanRef ? loanRef.amount : (ap.amount || 0)
      },
      decision
    );
  }
  pushRecordToEdgeSheets('UPDATE', 'approvals', ap);
  writeAudit(`Approval ${decision}`, `${ap.type} - ${ap.applicant}`);
  updateNotifDot();
  render();
  toast(appLang === 'en' ? `Request marked as ${decision} & broadcasted to all devices.` : `Pengajuan berhasil ${decision.toLowerCase()} & notifikasi dikirim ke semua perangkat.`);
}

function documents() {
  const u = getActiveUser();
  const role = u.role;
  const canManageDocs = isSuperAdmin() || hasPerm('documents', ['Kelola Penuh', 'Kelola']);
  const isPersonal = role === 'Anggota';
  const docCatFilter = window._docCategoryFilter || 'ALL';

  const baseDocs = isPersonal
    ? db.documents.filter(d => normKey(d.owner) === normKey(u.fullName) || d.owner === 'Umum / Organisasi')
    : db.documents;

  const visibleDocs = docCatFilter === 'ALL'
    ? baseDocs
    : baseDocs.filter(d => d.category === docCatFilter);

  const countSimpDocs = baseDocs.filter(d => d.category === 'Dokumen Simpanan Anggota').length;
  const countPinjDocs = baseDocs.filter(d => d.category === 'Dokumen Pinjaman dan Angsuran').length;
  const countKasDocs = baseDocs.filter(d => d.category === 'Dokumen Kas dan Keuangan').length;

  return `
    <div class="section-head">
      <div>
        <h2>${isPersonal ? (appLang === 'en' ? 'My Personal Letters & Documents' : 'Surat & Dokumen Pribadi Saya') : t('navDocuments')}</h2>
        <p>${appLang === 'en' ? 'Document Access Level' : 'Hak Akses Dokumen'} (${role}): <b>${(ROLE_PERMISSIONS[role] && ROLE_PERMISSIONS[role].documents) || 'Lihat'}</b></p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${canManageDocs ? `<button class="btn primary" onclick="documentModal()">+ Buat Arsip / Bukti Foto</button>` : ''}
        ${isPersonal ? `<button class="btn primary" onclick="requestCertificateModal()">+ Ajukan Surat Keterangan</button>` : ''}
      </div>
    </div>

    <div class="subcards">
      <div class="mini-card" style="cursor:pointer" onclick="window._docCategoryFilter=(window._docCategoryFilter==='Dokumen Simpanan Anggota'?'ALL':'Dokumen Simpanan Anggota');render()">
        <small>1. DOKUMEN SIMPANAN ANGGOTA</small>
        <b>${countSimpDocs} Arsip</b>
        <span class="sub">Setoran pokok, wajib, sukarela, penarikan, rekonsiliasi</span>
      </div>
      <div class="mini-card" style="cursor:pointer" onclick="window._docCategoryFilter=(window._docCategoryFilter==='Dokumen Pinjaman dan Angsuran'?'ALL':'Dokumen Pinjaman dan Angsuran');render()">
        <small>2. DOKUMEN PINJAMAN &amp; ANGSURAN</small>
        <b>${countPinjDocs} Arsip</b>
        <span class="sub">Pencairan pinjaman, pembayaran angsuran, pelunasan</span>
      </div>
      <div class="mini-card" style="cursor:pointer" onclick="window._docCategoryFilter=(window._docCategoryFilter==='Dokumen Kas dan Keuangan'?'ALL':'Dokumen Kas dan Keuangan');render()">
        <small>3. DOKUMEN KAS &amp; KEUANGAN</small>
        <b>${countKasDocs} Arsip</b>
        <span class="sub">Kas masuk, kas keluar, transfer bank, biaya operasional</span>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div>
          <h3>Daftar Arsip Surat &amp; Lampiran Bukti Foto</h3>
          <p>Setiap dokumen transaksi melampirkan minimal 1 dan maksimal 3 bukti foto.</p>
        </div>
        <select class="period-select" onchange="window._docCategoryFilter=this.value;render()">
          <option value="ALL" ${docCatFilter === 'ALL' ? 'selected' : ''}>Semua Kategori Dokumen (${baseDocs.length})</option>
          <option value="Dokumen Simpanan Anggota" ${docCatFilter === 'Dokumen Simpanan Anggota' ? 'selected' : ''}>Dokumen Simpanan Anggota (${countSimpDocs})</option>
          <option value="Dokumen Pinjaman dan Angsuran" ${docCatFilter === 'Dokumen Pinjaman dan Angsuran' ? 'selected' : ''}>Dokumen Pinjaman dan Angsuran (${countPinjDocs})</option>
          <option value="Dokumen Kas dan Keuangan" ${docCatFilter === 'Dokumen Kas dan Keuangan' ? 'selected' : ''}>Dokumen Kas dan Keuangan (${countKasDocs})</option>
          <option value="Surat Keputusan" ${docCatFilter === 'Surat Keputusan' ? 'selected' : ''}>Surat Keputusan</option>
          <option value="Akad & Perjanjian" ${docCatFilter === 'Akad & Perjanjian' ? 'selected' : ''}>Akad &amp; Perjanjian</option>
          <option value="Surat Edaran" ${docCatFilter === 'Surat Edaran' ? 'selected' : ''}>Surat Edaran</option>
        </select>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Nomor Dokumen</th><th>Tanggal</th><th>Perihal / Jenis Bukti</th><th>Kategori</th><th>Terkait</th><th>Bukti Foto</th><th>Status</th></tr></thead>
          <tbody>
            ${visibleDocs.length ? visibleDocs.map(d => `<tr>
              <td><b>${d.number}</b></td>
              <td>${d.date}</td>
              <td><b>${d.title}</b>${d.docProofType ? `<span class="sub">${d.docProofType}</span>` : ''}</td>
              <td>${d.category}</td>
              <td>${d.owner}</td>
              <td>${renderPhotoBadgeButton(`${d.number} - ${d.title}`, d.photos)}</td>
              <td><span class="status ${d.status === 'Disahkan' || d.status === 'Terkirim' || d.status === 'Terlampir' ? '' : 'wait'}">${d.status}</span></td>
            </tr>`).join('') : '<tr><td colspan="7" class="empty">Belum ada surat atau dokumen pada kategori ini.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function documentModal() {
  resetPendingPhotos([]);
  openModal('Buat Arsip Surat / Dokumen Bukti Foto', `
    <div class="form-grid">
      <div class="field"><label>Nomor Dokumen</label><input id="docNo" value="00${db.documents.length + 1}/BKT-KBI/${db.settings.year}"></div>
      <div class="field"><label>Tanggal</label><input id="docDate" type="date" value="${today()}"></div>
      <div class="field"><label>Kategori Dokumen</label><select id="docCat" onchange="updateDocProofSubtypeOptions()">
        <option value="Dokumen Simpanan Anggota">Dokumen Simpanan Anggota</option>
        <option value="Dokumen Pinjaman dan Angsuran">Dokumen Pinjaman dan Angsuran</option>
        <option value="Dokumen Kas dan Keuangan">Dokumen Kas dan Keuangan</option>
        <option value="Surat Keputusan">Surat Keputusan</option>
        <option value="Akad & Perjanjian">Akad &amp; Perjanjian</option>
        <option value="Surat Edaran">Surat Edaran</option>
        <option value="Surat Keterangan">Surat Keterangan</option>
      </select></div>
      <div class="field"><label>Jenis Bukti Spesifik</label><select id="docSubProof">
        ${PHOTO_DOC_GROUPS.simpanan.types.map(tp => `<option value="${tp}">${tp}</option>`).join('')}
      </select></div>
      <div class="field"><label>Terkait / Pemilik</label><select id="docOwner">
        <option value="Umum / Organisasi">Umum / Organisasi</option>
        ${db.members.map(m => `<option value="${m.name}">${m.name}</option>`).join('')}
      </select></div>
      <div class="field"><label>Perihal / Keterangan Tambahan</label><input id="docTitle" placeholder=""></div>
      ${buildPhotoUploadFieldHTML('Lampiran Bukti Foto Dokumen (Min 1 - Max 3)')}
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Batal</button>
      <button class="btn primary" onclick="saveDocument()">Simpan Dokumen &amp; Foto</button>
    </div>
  `);
}

function updateDocProofSubtypeOptions() {
  const cat = document.getElementById('docCat')?.value || '';
  const subSel = document.getElementById('docSubProof');
  if (!subSel) return;
  let list = [];
  if (cat === 'Dokumen Simpanan Anggota') list = PHOTO_DOC_GROUPS.simpanan.types;
  else if (cat === 'Dokumen Pinjaman dan Angsuran') list = PHOTO_DOC_GROUPS.pinjaman.types;
  else if (cat === 'Dokumen Kas dan Keuangan') list = PHOTO_DOC_GROUPS.kas.types;
  else list = [cat];
  subSel.innerHTML = list.map(tp => `<option value="${tp}">${tp}</option>`).join('');
}

async function saveDocument() {
  if (!validatePhotoProofCount()) return;
  const subProof = document.getElementById('docSubProof')?.value || '';
  const rawTitle = document.getElementById('docTitle').value.trim();
  const finalTitle = rawTitle ? `${subProof} — ${rawTitle}` : subProof;
  if (!finalTitle) return toast('Perihal dokumen wajib diisi.');

  const photos = [...(window._pendingPhotoProofs || [])];
  const obj = {
    id: generateUuid(),
    number: document.getElementById('docNo').value.trim(),
    date: document.getElementById('docDate').value || today(),
    category: document.getElementById('docCat').value,
    docProofType: subProof,
    owner: document.getElementById('docOwner').value,
    title: finalTitle,
    photos,
    status: 'Terlampir'
  };
  db.documents.unshift(obj);
  saveLocal();
  triggerAutoSheetSync();
  if (sb && !usingDemo && (obj.category === 'Umum / Organisasi' || obj.owner === 'Umum / Organisasi')) {
    await onBeritaPublished(sb, {
      id: obj.id,
      judul: obj.title,
      ringkasan: `Dokumen/Berita nomor ${obj.number || '-'} telah dipublikasikan untuk seluruh anggota.`
    });
  }
  writeAudit('Arsip Dokumen', `${obj.number} - ${obj.title} (${photos.length} foto)`);
  closeModal();
  render();
  toast(`Dokumen & ${photos.length} bukti foto berhasil diarsipkan.`);
}

function requestCertificateModal() {
  openModal('Ajukan Surat Keterangan Anggota', `
    <div class="form-grid">
      <div class="field full"><label>Keperluan Surat Keterangan</label><input id="certPurpose" placeholder=""></div>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Batal</button>
      <button class="btn primary" onclick="submitMemberCertificate()">Kirim Pengajuan</button>
    </div>
  `);
}

async function submitMemberCertificate() {
  const u = getActiveUser();
  const purpose = document.getElementById('certPurpose').value.trim();
  if (!purpose) return toast('Keperluan surat wajib diisi.');
  const docId = generateUuid();
  const docNo = `SK-0${db.documents.length + 1}/KBI/${db.settings.year}`;
  db.documents.unshift({ id: docId, number: docNo, date: today(), title: `Surat Keterangan Anggota (${purpose})`, owner: u.fullName, category: 'Surat Keterangan', photos: [], status: 'Menunggu Pengesahan' });
  db.approvals.unshift({ id: generateUuid(), refId: docId, date: today(), category: 'Dokumen', type: 'Pengesahan Surat Keterangan Anggota', applicant: u.fullName, amount: 0, note: `${docNo} • ${purpose}`, status: 'Menunggu' });
  saveLocal();
  await publishCrossDeviceNotification({
    id: 'notif-' + docId,
    type: 'certificate_request',
    title: 'Pengajuan Surat Keterangan: ' + u.fullName,
    message: `${docNo} • ${purpose} menunggu pengesahan Ketua.`,
    targetRole: 'Ketua',
    refId: docId
  });
  triggerAutoSheetSync();
  closeModal();
  render();
  toast('Pengajuan surat keterangan dikirim ke semua perangkat Ketua.');
}

function getBackupStatsSummary() {
  const photoCount = countAllPhotosInDb();
  return appLang === 'en'
    ? `${db.members.length} members • ${db.savings.length} savings • ${db.loans.length} loans • ${db.cash.length} cash • ${photoCount} attached photos`
    : `${db.members.length} anggota • ${db.savings.length} simpanan • ${db.loans.length} pinjaman • ${db.cash.length} kas • ${photoCount} foto bukti`;
}

function settings() {
  const u = getActiveUser();
  const role = u.role;
  const fullControl = isSuperAdmin() || role === 'Ketua';
  const canEditIdentity = isSuperAdmin();
  const canCustomizeDash = isSuperAdmin() || role === 'Admin' || role === 'Ketua';

  const permBadge = (ROLE_PERMISSIONS[role] && ROLE_PERMISSIONS[role].settings) || 'Tidak Ada Akses';
  const editableDashRoles = ['Anggota', 'Admin', 'Bendahara', 'Sekretaris', 'Ketua', 'Super Admin'];
  if (!editableDashRoles.includes(selectedDashRoleTab)) selectedDashRoleTab = 'Anggota';
  const curDashCfg = getRoleDashboardConfig(selectedDashRoleTab);

  const bannerPresets = [
    { label: 'Ungu Royal (Default)', val: 'linear-gradient(125deg,#7c3aed 0%,#6d28d9 58%,#5b21b6 100%)' },
    { label: 'Hijau Emerald', val: 'linear-gradient(125deg,#059669 0%,#047857 58%,#065f46 100%)' },
    { label: 'Biru Navy', val: 'linear-gradient(125deg,#2563eb 0%,#1d4ed8 58%,#1e40af 100%)' },
    { label: 'Teal Tosca', val: 'linear-gradient(125deg,#0f766e 0%,#115e59 58%,#134e4a 100%)' },
    { label: 'Indigo Malam', val: 'linear-gradient(125deg,#4f46e5 0%,#4338ca 58%,#3730a3 100%)' }
  ];

  const renderPersonalPrivacyPanel = () => `
    <div class="panel" style="border-color:#c4b5fd;background:linear-gradient(180deg,#ffffff 0%,#faf8ff 100%)">
      <div class="panel-head">
        <div>
          <h3>🔐 ${appLang === 'en' ? 'My Account & Password Privacy' : 'Pengaturan Akun & Privasi Sandi Pribadi'}</h3>
          <p>${appLang === 'en' ? 'Change your own login password (manual or random generator) to keep your personal account private.' : 'Ubah nama tampilan atau kata sandi akun Anda sendiri (tulis manual maupun acak otomatis) untuk menjaga privasi akun Anda.'}</p>
        </div>
        <button type="button" class="btn primary" onclick="accountModal()">🔑 ${appLang === 'en' ? 'Change My Password' : 'Ubah Password Saya'}</button>
      </div>
      <div class="form-grid">
        <div class="field"><label>${appLang === 'en' ? 'Account Name' : 'Nama Akun'}</label><input value="${u.fullName || '-'}" disabled></div>
        <div class="field"><label>${appLang === 'en' ? 'Role / Position' : 'Role / Jabatan'}</label><input value="${u.role || 'Anggota'}" disabled></div>
        <div class="field full"><label>Email / ID Login</label><input value="${u.email || '-'}" disabled></div>
      </div>
    </div>
  `;

  if (!fullControl && role !== 'Admin') {
    return `
      <div class="section-head">
        <div><h2>${t('navSettings')}</h2><p>${t('settingsSubtitle')} (${role}): <b>${permBadge}</b></p></div>
      </div>
      ${renderPersonalPrivacyPanel()}
      <div class="panel">
        <div class="panel-head"><div><h3>${appLang === 'en' ? 'Cooperative Identity Information' : 'Informasi Identitas Koperasi'}</h3><p>${appLang === 'en' ? 'System configuration is managed by Super Admin & Chairperson' : 'Konfigurasi sistem dan pengguna dikelola oleh Super Admin & Ketua Koperasi'}</p></div></div>
        <div class="form-grid">
          <div class="field"><label>${appLang === 'en' ? 'Cooperative Name' : 'Nama Koperasi'}</label><input value="${db.settings.name}" disabled></div>
          <div class="field"><label>${appLang === 'en' ? 'Active Book Year' : 'Tahun Buku Aktif'}</label><input value="${db.settings.year}" disabled></div>
          <div class="field full"><label>${appLang === 'en' ? 'Office Address' : 'Alamat Kantor'}</label><input value="${db.settings.address}" disabled></div>
        </div>
      </div>
    `;
  }

  return `
    <div class="section-head">
      <div><h2>${t('navSettings')}</h2><p>${t('settingsSubtitle')} (${role}): <b>${permBadge}</b></p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn" onclick="downloadBackupJSON()">💾 ${appLang === 'en' ? 'Download Backup JSON' : 'Unduh Backup JSON'}</button>
        <button type="button" class="btn" onclick="triggerRestoreBackupInput()">📂 ${appLang === 'en' ? 'Restore JSON' : 'Restore JSON'}</button>
        ${canEditIdentity ? `<button class="btn primary" onclick="saveSettingsForm()">${appLang === 'en' ? 'Save System Settings' : 'Simpan Pengaturan Sistem'}</button>` : ''}
      </div>
    </div>

    ${renderPersonalPrivacyPanel()}

    ${canEditIdentity ? `
    <div class="panel" style="border-color:#c4b5fd">
      <div class="panel-head">
        <div>
          <h3>💾 ${appLang === 'en' ? 'Full JSON Backup & Restore (Includes Photo Proofs)' : 'Backup & Restore Data Lengkap (JSON + Bukti Foto)'}</h3>
          <p>${appLang === 'en' ? 'Download a full JSON snapshot of all cooperative records, accounts, settings, and attached proof photos, or restore from a previous JSON backup file.' : 'Unduh salinan cadangan JSON seluruh data koperasi, akun, pengaturan, serta seluruh lampiran bukti foto (Min 1 - Max 3), atau pulihkan kembali dari file JSON sebelumnya.'}</p>
        </div>
      </div>
      <div class="notice-box" style="margin-bottom:12px">
        <b>${appLang === 'en' ? 'Current Snapshot Contents:' : 'Isi Data Siap Backup Saat Ini:'}</b> ${getBackupStatsSummary()}
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button type="button" class="btn primary" onclick="downloadBackupJSON()">⬇ ${appLang === 'en' ? 'Download Full Backup (.JSON)' : 'Unduh File Backup Lengkap (.JSON)'}</button>
        <button type="button" class="btn" onclick="triggerRestoreBackupInput()">⬆ ${appLang === 'en' ? 'Upload & Restore Backup (.JSON)' : 'Unggah & Pulihkan File Backup (.JSON)'}</button>
      </div>
    </div>
    ` : ''}

    <div class="panel">
      <div class="panel-head">
        <div><h3>${t('matrixTitle')}</h3><p>${t('matrixSub')}</p></div>
        <button type="button" class="tiny" onclick="toggleSettingsSection('matrix')">${getSectionToggleLabel(settingsSections.matrix)}</button>
      </div>
      ${settingsSections.matrix ? `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Modul / Fitur</th><th>Super Admin</th><th>Ketua</th><th>Admin</th><th>Sekretaris</th><th>Bendahara</th><th>Anggota</th></tr></thead>
          <tbody>
            <tr><td><b>Dashboard</b></td><td>Semua Akses</td><td>Semua Akses</td><td>Administrasi</td><td>Organisasi</td><td>Keuangan</td><td>Pribadi</td></tr>
            <tr><td><b>Data Anggota</b></td><td>Kelola Penuh</td><td>Lihat</td><td>Kelola</td><td>Lihat</td><td>Lihat</td><td>Pribadi</td></tr>
            <tr><td><b>Pendaftaran Anggota</b></td><td>Kelola &amp; Setujui</td><td>Setujui</td><td>Kelola</td><td>Dokumen</td><td>-</td><td>Ajukan</td></tr>
            <tr><td><b>Simpanan</b></td><td>Kelola Penuh</td><td>Pantau</td><td>Lihat</td><td>-</td><td>Kelola</td><td>Pribadi</td></tr>
            <tr><td><b>Transaksi Keuangan</b></td><td>Kelola &amp; Setujui</td><td>Setujui</td><td>Kelola</td><td>-</td><td>Kelola</td><td>Pribadi</td></tr>
            <tr><td><b>Laporan Keuangan</b></td><td>Semua Laporan</td><td>Lihat</td><td>-</td><td>-</td><td>Buat</td><td>Ringkasan</td></tr>
            <tr><td><b>Dokumen &amp; Surat</b></td><td>Kelola Penuh</td><td>Lihat</td><td>-</td><td>Kelola</td><td>-</td><td>Dokumen Pribadi</td></tr>
            <tr><td><b>Pengaturan Sistem</b></td><td>Penuh</td><td>Otorisasi</td><td>Terbatas</td><td>-</td><td>-</td><td>-</td></tr>
          </tbody>
        </table>
      </div>` : `<div class="notice-box" style="margin-bottom:0">🔒 ${appLang === 'en' ? 'Role Access Matrix is hidden. Click "Show" to expand.' : 'Matriks Pembagian Hak Akses disembunyikan. Klik "Lihat" untuk menampilkan.'}</div>`}
    </div>

    ${canCustomizeDash ? `
    <div class="panel" style="border-color:#c4b5fd">
      <div class="panel-head">
        <div>
          <h3>🎨 ${t('roleDashEditorTitle')}</h3>
          <p>${t('roleDashEditorSub')}</p>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <select class="period-select" onchange="selectedDashRoleTab=this.value;render()">
            ${editableDashRoles.map(r => `<option value="${r}" ${selectedDashRoleTab === r ? 'selected' : ''}>Role: ${r}</option>`).join('')}
          </select>
          <button type="button" class="tiny" onclick="toggleSettingsSection('roleDash')">${getSectionToggleLabel(settingsSections.roleDash)}</button>
        </div>
      </div>

      ${settingsSections.roleDash ? `
      <div class="notice-box" style="margin-bottom:12px">
        ${appLang === 'en'
          ? `Customizing dashboard layout for role <b>${selectedDashRoleTab}</b>. Use <code>{name}</code> to insert the logged-in user's name automatically.`
          : `Anda sedang mengatur tampilan dashboard saat akun dengan jabatan <b>${selectedDashRoleTab}</b> masuk ke sistem. Gunakan <code>{name}</code> untuk menampilkan nama pengguna secara otomatis.`}
      </div>

      <div class="form-grid">
        <div class="field"><label>${appLang === 'en' ? 'Banner Eyebrow Label (ID)' : 'Label Kecil Atas Banner (ID)'}</label><input id="rdEyebrow" value="${curDashCfg.eyebrow || ''}"></div>
        <div class="field"><label>${appLang === 'en' ? 'Banner Eyebrow Label (EN)' : 'Label Kecil Atas Banner (EN)'}</label><input id="rdEyebrowEn" value="${curDashCfg.eyebrowEn || ''}"></div>
        <div class="field"><label>${appLang === 'en' ? 'Banner Title (ID)' : 'Judul Utama Banner (ID)'}</label><input id="rdTitle" value="${curDashCfg.title || ''}"></div>
        <div class="field"><label>${appLang === 'en' ? 'Banner Title (EN)' : 'Judul Utama Banner (EN)'}</label><input id="rdTitleEn" value="${curDashCfg.titleEn || ''}"></div>
        <div class="field full"><label>${appLang === 'en' ? 'Banner Description (ID)' : 'Deskripsi Subjudul Banner (ID)'}</label><input id="rdSub" value="${curDashCfg.subtitle || ''}"></div>
        <div class="field full"><label>${appLang === 'en' ? 'Banner Description (EN)' : 'Deskripsi Subjudul Banner (EN)'}</label><input id="rdSubEn" value="${curDashCfg.subtitleEn || ''}"></div>
        <div class="field full">
          <label>${appLang === 'en' ? 'Banner Theme Color' : 'Warna Tema Banner Sambutan'}</label>
          <select id="rdColor">
            ${bannerPresets.map(bp => `<option value="${bp.val}" ${curDashCfg.bannerColor === bp.val ? 'selected' : ''}>${bp.label}</option>`).join('')}
          </select>
        </div>
      </div>

      <div style="margin-top:14px">
        <label style="display:block;font-size:11px;font-weight:800;margin-bottom:8px;color:var(--ink)">${appLang === 'en' ? 'Visible Dashboard Widgets for This Role:' : 'Komponen Kartu & Grafik yang Ditampilkan pada Dashboard Role Ini:'}</label>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px">
          <label style="display:flex;align-items:center;gap:8px;background:#faf8ff;border:1px solid var(--line);padding:9px 11px;border-radius:12px;font-size:11.5px;cursor:pointer"><input type="checkbox" id="rdShowWelcome" ${curDashCfg.showWelcome ? 'checked' : ''}> Banner Sambutan</label>
          <label style="display:flex;align-items:center;gap:8px;background:#faf8ff;border:1px solid var(--line);padding:9px 11px;border-radius:12px;font-size:11.5px;cursor:pointer"><input type="checkbox" id="rdShowTotalUsers" ${curDashCfg.showTotalUsers ? 'checked' : ''}> Kartu Total Akun Pengguna</label>
          <label style="display:flex;align-items:center;gap:8px;background:#faf8ff;border:1px solid var(--line);padding:9px 11px;border-radius:12px;font-size:11.5px;cursor:pointer"><input type="checkbox" id="rdShowActiveMembers" ${curDashCfg.showActiveMembers ? 'checked' : ''}> Kartu Anggota Aktif</label>
          <label style="display:flex;align-items:center;gap:8px;background:#faf8ff;border:1px solid var(--line);padding:9px 11px;border-radius:12px;font-size:11.5px;cursor:pointer"><input type="checkbox" id="rdShowTotalSavings" ${curDashCfg.showTotalSavings ? 'checked' : ''}> Kartu Simpanan</label>
          <label style="display:flex;align-items:center;gap:8px;background:#faf8ff;border:1px solid var(--line);padding:9px 11px;border-radius:12px;font-size:11.5px;cursor:pointer"><input type="checkbox" id="rdShowCashBalance" ${curDashCfg.showCashBalance ? 'checked' : ''}> Kartu Saldo Kas / Pinjaman</label>
          <label style="display:flex;align-items:center;gap:8px;background:#faf8ff;border:1px solid var(--line);padding:9px 11px;border-radius:12px;font-size:11.5px;cursor:pointer"><input type="checkbox" id="rdShowQuickActions" ${curDashCfg.showQuickActions ? 'checked' : ''}> Pintasan Menu Cepat</label>
          <label style="display:flex;align-items:center;gap:8px;background:#faf8ff;border:1px solid var(--line);padding:9px 11px;border-radius:12px;font-size:11.5px;cursor:pointer"><input type="checkbox" id="rdShowCashChart" ${curDashCfg.showCashChart ? 'checked' : ''}> Grafik Arus Kas Real-Time</label>
          <label style="display:flex;align-items:center;gap:8px;background:#faf8ff;border:1px solid var(--line);padding:9px 11px;border-radius:12px;font-size:11.5px;cursor:pointer"><input type="checkbox" id="rdShowRoleDist" ${curDashCfg.showRoleDist ? 'checked' : ''}> Ringkasan Distribusi Role</label>
        </div>
      </div>

      <div class="modal-actions" style="margin-top:14px">
        <button type="button" class="btn" onclick="resetRoleDashboardConfig('${selectedDashRoleTab}')">↺ ${appLang === 'en' ? 'Reset Default' : 'Reset Bawaan Role'}</button>
        <button type="button" class="btn primary" onclick="saveRoleDashboardConfig('${selectedDashRoleTab}')">💾 ${appLang === 'en' ? 'Save Role Dashboard' : 'Simpan Tampilan Dashboard ' + selectedDashRoleTab}</button>
      </div>` : `<div class="notice-box" style="margin-bottom:0">🔒 ${appLang === 'en' ? 'Dashboard Display Settings are hidden. Click "Show" to customize.' : 'Pengaturan Tampilan Dashboard per Role disembunyikan. Klik "Lihat" untuk mengatur.'}</div>`}
    </div>` : ''}

    <div class="panel">
      <div class="panel-head">
        <div><h3>${t('userMgmtTitle')}</h3><p>${t('userMgmtSub')}</p></div>
        ${fullControl ? `<button type="button" class="btn primary" onclick="openCreateUserModal()">+ ${appLang === 'en' ? 'Create Account' : 'Buat Akun Baru'}</button>` : ''}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>ID / No</th><th>Nama Lengkap</th><th>Email / Username</th><th>Jabatan (Role)</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>
            ${db.localUsers.map(usr => `<tr>
              <td><b>${usr.memberNo || '-'}</b></td>
              <td><b>${usr.fullName}</b></td>
              <td>${usr.email}</td>
              <td>
                ${fullControl && (usr.email || '').toLowerCase() !== 'admin' ? `<select class="period-select" onchange="changeUserRole('${usr.id}', this.value)">
                  ${Object.keys(ROLE_META).map(r => `<option value="${r}" ${normalizeRole(usr.role) === r ? 'selected' : ''}>${r}</option>`).join('')}
                </select>` : `<b>${normalizeRole(usr.role)}</b>`}
              </td>
              <td><span class="status ${usr.status === 'Aktif' ? '' : 'bad'}">${usr.status || 'Aktif'}</span></td>
              <td><div class="actions">
                ${usr.status === 'Nonaktif' ? `<button class="tiny" style="background:#dcfce7;border-color:#86efac;color:#166534" onclick="reactivateLockedAccount('${String(usr.email || '').replace(/'/g, "\\'")}')">✓ Aktifkan</button>` : ''}
                ${fullControl ? `<button class="tiny" onclick="openAdminResetUserModal('${usr.id}')">🔑 Reset Sandi</button>` : ''}
                ${isSuperAdmin() && (usr.email || '').toLowerCase() !== 'admin' && usr.id !== u.id ? `<button class="tiny" style="background:#fee2e2;border-color:#fca5a5;color:#b91c1c" onclick="openDeleteUserConfirmModal('${usr.id}')">🗑 Hapus Akun</button>` : ''}
              </div></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>

    ${isSuperAdmin() ? `
    <div class="panel" style="border-color:#fecaca">
      <div class="panel-head">
        <div><h3>${t('clearDataTitle')}</h3><p>${t('clearDataSub')}</p></div>
        <button type="button" class="btn danger" onclick="openClearDataModal()">${t('btnClearData')}</button>
      </div>
    </div>` : ''}

    ${canEditIdentity ? `
    <div class="panel">
      <div class="panel-head"><div><h3>Identitas &amp; Struktur Pengurus Koperasi</h3><p>Nama pengurus di bawah ini akan otomatis tampil pada kolom tanda tangan laporan PDF resmi</p></div></div>
      <div class="form-grid">
        <div class="field"><label>Nama Koperasi</label><input id="setName" value="${db.settings.name}"></div>
        <div class="field"><label>Tahun Buku Aktif</label><input id="setYear" value="${db.settings.year}"></div>
        <div class="field"><label>Email Resmi Koperasi</label><input id="setEmail" value="${db.settings.email}"></div>
        <div class="field"><label>Telepon / WhatsApp</label><input id="setPhone" value="${db.settings.phone}"></div>
        <div class="field"><label>Nama Ketua Koperasi (TTD Laporan)</label><input id="setKetua" value="${db.settings.ketuaName || ''}"></div>
        <div class="field"><label>Nama Bendahara Koperasi (TTD Laporan)</label><input id="setBendahara" value="${db.settings.bendaharaName || ''}"></div>
        <div class="field"><label>Nama Sekretaris Koperasi</label><input id="setSekretaris" value="${db.settings.sekretarisName || ''}"></div>
        <div class="field"><label>Nilai Aktiva Tetap Awal (Rp)</label><input id="setAsetTetap" type="number" value="${db.settings.asetTetap || 15000000}"></div>
        <div class="field full"><label>Alamat Lengkap Kantor Koperasi</label><input id="setAddr" value="${db.settings.address}"></div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div><h3>Koneksi Database Supabase &amp; Google Sheets</h3><p>Status koneksi aktif untuk sinkronisasi otomatis ke database dan spreadsheet koperasi</p></div>
        <button type="button" class="tiny" onclick="toggleSettingsSection('connections')">${getSectionToggleLabel(settingsSections.connections)}</button>
      </div>
      ${settingsSections.connections ? `
      <div class="notice-box" style="margin-bottom:12px">
        ● <b>Supabase:</b> ${!usingDemo ? 'Terhubung Aktif' : 'Mode Lokal'} (${sbConfig.url})<br>
        ● <b>Google Sheets Apps Script:</b> ${sheetsConfig.url ? 'Terpasang & Sinkronisasi Otomatis Aktif' : 'Belum terpasang'} ${sheetsConfig.lastSync ? '• Terakhir sync: ' + sheetsConfig.lastSync : ''}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn primary" onclick="syncAllToGoogleSheets(false)">↻ Kirim &amp; Sinkronkan Semua Data ke Google Sheets Sekarang</button>
      </div>` : `<div class="notice-box" style="margin-bottom:0">🔒 ${appLang === 'en' ? 'Database & Google Sheets connection details are hidden. Click "Show" to view.' : 'Detail Koneksi Supabase & Google Sheets disembunyikan. Klik "Lihat" untuk menampilkan.'}</div>`}
    </div>` : ''}
  `;
}

function saveRoleDashboardConfig(roleName) {
  const norm = normalizeRole(roleName);
  db.roleDashboardConfigs = db.roleDashboardConfigs || {};
  db.roleDashboardConfigs[norm] = {
    eyebrow: document.getElementById('rdEyebrow').value.trim() || ('DASHBOARD ' + norm.toUpperCase()),
    eyebrowEn: document.getElementById('rdEyebrowEn').value.trim() || (norm.toUpperCase() + ' DASHBOARD'),
    title: document.getElementById('rdTitle').value.trim() || 'Selamat datang, {name}',
    titleEn: document.getElementById('rdTitleEn').value.trim() || 'Welcome, {name}',
    subtitle: document.getElementById('rdSub').value.trim(),
    subtitleEn: document.getElementById('rdSubEn').value.trim(),
    bannerColor: document.getElementById('rdColor').value,
    showWelcome: !!document.getElementById('rdShowWelcome').checked,
    showTotalUsers: !!document.getElementById('rdShowTotalUsers').checked,
    showActiveMembers: !!document.getElementById('rdShowActiveMembers').checked,
    showTotalSavings: !!document.getElementById('rdShowTotalSavings').checked,
    showCashBalance: !!document.getElementById('rdShowCashBalance').checked,
    showQuickActions: !!document.getElementById('rdShowQuickActions').checked,
    showCashChart: !!document.getElementById('rdShowCashChart').checked,
    showRoleDist: !!document.getElementById('rdShowRoleDist').checked
  };
  saveLocal();
  writeAudit('Kustomisasi Dashboard Role', `Memperbarui tampilan dashboard untuk role ${norm}`);
  render();
  toast(appLang === 'en' ? `Dashboard layout for ${norm} saved!` : `Tampilan dashboard untuk role ${norm} berhasil disimpan!`);
}

function resetRoleDashboardConfig(roleName) {
  const norm = normalizeRole(roleName);
  db.roleDashboardConfigs = db.roleDashboardConfigs || {};
  db.roleDashboardConfigs[norm] = JSON.parse(JSON.stringify(DEFAULT_DASHBOARD_CONFIGS[norm] || DEFAULT_DASHBOARD_CONFIGS['Anggota']));
  saveLocal();
  render();
  toast(appLang === 'en' ? `Dashboard layout for ${norm} restored to default.` : `Tampilan dashboard ${norm} dikembalikan ke pengaturan bawaan.`);
}

function openCreateUserModal() {
  openModal(appLang === 'en' ? 'Create New Cooperative Account' : 'Buat Akun Pengurus / Anggota Baru', `
    <div class="form-grid">
      <div class="field"><label>ID / Nomor Akun</label><input id="nuNo" value="USR-0${db.localUsers.length + 1}" autocomplete="off"></div>
      <div class="field"><label>Jabatan (Role)</label><select id="nuRole">
        ${Object.keys(ROLE_META).filter(r => r !== 'Super Admin').map(r => `<option value="${r}" ${r === 'Anggota' ? 'selected' : ''}>${r}</option>`).join('')}
      </select></div>
      <div class="field full"><label>Nama Lengkap</label><input id="nuName" placeholder="Nama lengkap pengguna" autocomplete="name" required></div>
      <div class="field"><label>Email Login</label><input id="nuEmail" type="email" placeholder="nama@email.com" autocomplete="email" required></div>
      <div class="field"><label>Password Awal (Min. 6 karakter)</label><input id="nuPass" type="password" value="" autocomplete="new-password" minlength="6" required></div>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn" onclick="closeModal()">Batal</button>
      <button type="button" id="saveNewUserBtn" class="btn primary" onclick="saveNewUserAccount()">Simpan Akun</button>
    </div>
    <p style="font-size:11px;color:#6d6988;margin:10px 0 0">Akun akan dibuat di Supabase Auth dan data profil akan disimpan ke database koperasi.</p>
  `);
}

let createUserRequestInProgress = false;

async function saveNewUserAccount() {
  if (createUserRequestInProgress) return;
  const noEl = document.getElementById('nuNo');
  const roleEl = document.getElementById('nuRole');
  const nameEl = document.getElementById('nuName');
  const emailEl = document.getElementById('nuEmail');
  const passEl = document.getElementById('nuPass');
  if (!noEl || !roleEl || !nameEl || !emailEl || !passEl) {
    return toast('Form pembuatan akun tidak termuat sempurna. Tutup lalu buka kembali form.');
  }

  const memberNo = noEl.value.trim() || 'USR';
  const role = normalizeRole(roleEl.value);
  const fullName = nameEl.value.trim();
  const email = emailEl.value.trim().toLowerCase();
  const password = passEl.value;

  if (!fullName || !email || !password) return toast('Nama lengkap, email, dan password wajib diisi.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast('Format email tidak valid. Gunakan contoh nama@email.com.');
  if (password.length < 6) return toast('Password minimal 6 karakter.');
  if (db.localUsers.some(u => (u.email || '').toLowerCase() === email)) return toast('Email tersebut sudah tercatat pada daftar pengguna.');
  if (!sb || usingDemo) return toast('Supabase belum terhubung. Akun tidak dibuat dan tidak disimpan secara lokal.');

  const saveBtn = document.getElementById('saveNewUserBtn');
  createUserRequestInProgress = true;
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Menghubungkan ke Supabase…';
    saveBtn.style.opacity = '.65';
    saveBtn.style.cursor = 'wait';
  }

  try {
    const edgeRes = await callEdgeFunction('create-user', {
      email,
      password,
      full_name: fullName,
      member_no: memberNo,
      role
    });

    if (!edgeRes?.ok || !edgeRes.data?.ok || !edgeRes.data?.user?.id) {
      throw new Error(edgeRes?.data?.error || 'Server tidak mengembalikan ID akun. Periksa log Edge Function create-user.');
    }

    const createdUser = edgeRes.data.user;
    const newId = createdUser.id;
    db.localUsers.push({
      id: newId,
      memberNo: createdUser.member_no || memberNo,
      fullName: createdUser.full_name || fullName,
      email: createdUser.email || email,
      password: '',
      role: normalizeRole(createdUser.role || role),
      status: 'Aktif',
      isRemote: true
    });

    // create-user Edge Function sudah menyimpan profil dan baris anggota.
    // Browser tidak melakukan INSERT kedua agar tidak menimbulkan data ganda.
    if (role === 'Anggota' && !db.members.some(m => String(m.id) === String(newId))) {
      db.members.unshift({
        id: newId,
        no: memberNo,
        name: fullName,
        nik: '-',
        phone: '-',
        address: '-',
        joinDate: today(),
        status: 'Aktif',
        role: 'Anggota'
      });
    }

    saveLocal();
    writeAudit('Buat Akun', `${fullName} (${role})`);
    closeModal();
    render();
    toast('Akun berhasil dibuat di Supabase. Pengguna dapat login menggunakan email dan password yang ditetapkan.');
    if (typeof manualRefreshAll === 'function') {
      try { await manualRefreshAll(false); } catch (refreshErr) { console.warn('Refresh setelah buat akun:', refreshErr); }
    }
  } catch (err) {
    console.error('Create-user gagal:', err);
    toast('Akun gagal dibuat: ' + (err?.message || String(err)));
  } finally {
    createUserRequestInProgress = false;
    const currentBtn = document.getElementById('saveNewUserBtn');
    if (currentBtn) {
      currentBtn.disabled = false;
      currentBtn.textContent = 'Simpan Akun';
      currentBtn.style.opacity = '';
      currentBtn.style.cursor = '';
    }
  }
}

async function changeUserRole(userId, newRole) {
  const usr = db.localUsers.find(u => u.id === userId);
  if (!usr) return;
  const oldRole = usr.role;
  const normNew = normalizeRole(newRole);
  if (!sb || usingDemo) return toast('Perubahan jabatan membutuhkan koneksi Supabase aktif.');
  try {
    await callEdgeFunction('admin-user', {
      action: 'update', user_id: usr.id, role: normNew,
      full_name: usr.fullName, username: usr.memberNo || usr.email
    });
    usr.role = normNew;
    saveLocal();
    triggerAutoSheetSync();
    writeAudit('Ubah Jabatan', `${usr.fullName}: ${oldRole} -> ${normNew}`);
    render();
    if (currentUser && String(currentUser.id) === String(usr.id)) {
      currentUser.role = normNew;
      await registerDeviceForRole(sb, currentUser, normNew);
    }
    toast(`Jabatan ${usr.fullName} berhasil diubah menjadi ${normNew}.`);
  } catch (err) {
    console.error('Perubahan jabatan gagal:', err);
    toast('Jabatan belum diubah: ' + (err?.message || String(err)));
  }
}
function openDeleteUserConfirmModal(userId) {
  const usr = db.localUsers.find(u => u.id === userId);
  if (!usr) return;
  if ((usr.email || '').toLowerCase() === 'admin') {
    return toast('Akun utama Super Admin tidak dapat dihapus.');
  }
  openModal('Konfirmasi Hapus Permanen Akun', `
    <div class="notice-box" style="border-color:#fecaca;background:#fef2f2;color:#991b1b">
      <b>Peringatan Penting:</b> Anda akan menghapus akun berikut secara permanen:<br><br>
      • <b>Nama:</b> ${usr.fullName}<br>
      • <b>Email / ID:</b> ${usr.email} (${usr.memberNo || '-'})<br>
      • <b>Jabatan:</b> ${normalizeRole(usr.role)}<br><br>
      Setelah dihapus, pengguna ini <b>tidak akan bisa lagi masuk (login)</b> ke website Koperasi Bumi Impact.
    </div>
    <div class="modal-actions">
      <button type="button" class="btn" onclick="closeModal()">Batal</button>
      <button type="button" class="btn danger" onclick="confirmDeleteUserAccount('${usr.id}')">🗑 Ya, Hapus Akun Permanen</button>
    </div>
  `);
}

async function confirmDeleteUserAccount(userId) {
  const usr = db.localUsers.find(u => u.id === userId);
  if (!usr) return closeModal();
  if (!sb || usingDemo) return toast('Penghapusan akun membutuhkan koneksi Supabase aktif.');
  const emailLower = String(usr.email || '').trim().toLowerCase();
  const memberNoLower = String(usr.memberNo || '').trim().toLowerCase();
  const fullNameLower = normKey(usr.fullName);
  try {
    await callEdgeFunction('admin-user', { action: 'delete', user_id: usr.id });
    db.deletedUsers = Array.isArray(db.deletedUsers) ? db.deletedUsers : [];
    db.deletedUsers.push({ id: usr.id, email: emailLower, memberNo: memberNoLower, fullName: usr.fullName, deletedAt: new Date().toISOString() });
    db.localUsers = db.localUsers.filter(u => u.id !== userId);
    db.members = db.members.filter(m => normKey(m.name) !== fullNameLower && String(m.no || '').trim().toLowerCase() !== memberNoLower);
    if (db.failedLoginAttempts && emailLower) delete db.failedLoginAttempts[emailLower];
    if (Array.isArray(db.lockedUserAlerts)) db.lockedUserAlerts = db.lockedUserAlerts.filter(a => String(a.identifier || '').trim().toLowerCase() !== emailLower);
    if (Array.isArray(db.passwordResetRequests)) db.passwordResetRequests = db.passwordResetRequests.filter(r => String(r.identifier || '').trim().toLowerCase() !== emailLower);
    saveLocal();
    pushRecordToEdgeSheets('DELETE', 'users', { id: usr.id, email: usr.email, fullName: usr.fullName });
    triggerAutoSheetSync();
    writeAudit('Hapus Akun Permanen', `Menghapus akun ${usr.fullName} (${usr.email})`);
    closeModal();
    render();
    toast(`Akun ${usr.fullName} berhasil dihapus permanen.`);
  } catch (err) {
    console.error('Penghapusan akun gagal:', err);
    toast('Akun belum dihapus: ' + (err?.message || String(err)));
  }
}
function openAdminResetUserModal(userId) {
  const usr = db.localUsers.find(u => u.id === userId);
  if (!usr) return;
  const rnd = generateStrongRandomPassword(10);
  openModal('Reset Password Akun: ' + usr.fullName, `
    <div class="field" style="margin-bottom:10px"><label>Email / ID Login</label><input value="${usr.email}" disabled></div>
    <div class="field"><label>Password Baru untuk Pengguna</label>
      <div style="display:flex;gap:6px">
        <input id="admNewPass" value="${rnd}" style="font-family:monospace;font-weight:700">
        <button type="button" class="tiny" onclick="document.getElementById('admNewPass').value=generateStrongRandomPassword(10)">🎲 Acak</button>
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Batal</button>
      <button class="btn primary" onclick="saveAdminResetPassword('${usr.id}')">Simpan &amp; Aktifkan Akun</button>
    </div>
  `);
}

async function saveAdminResetPassword(userId) {
  const usr = db.localUsers.find(u => u.id === userId);
  const newPass = (document.getElementById('admNewPass')?.value || '').trim();
  if (!usr || newPass.length < 6) return toast('Password minimal 6 karakter.');

  if (!sb || usingDemo) return toast('Reset password hanya dapat dilakukan saat website terhubung ke Supabase.');
  const saveButton = document.querySelector('#modalBody .btn.primary');
  if (saveButton) { saveButton.disabled = true; saveButton.textContent = 'Menyimpan…'; }
  try {
    const result = await callEdgeFunction('admin-reset-password', {
      user_id: usr.id,
      new_password: newPass
    });
    if (!result?.data?.success) throw new Error(result?.data?.error || 'Server tidak mengonfirmasi perubahan password.');

    usr.status = 'Aktif';
    db.failedLoginAttempts[(usr.email || '').toLowerCase()] = 0;
    (db.passwordResetRequests || []).forEach(r => {
      const identifier = (r.identifier || '').toLowerCase();
      if (identifier === (usr.email || '').toLowerCase() || identifier === (usr.memberNo || '').toLowerCase()) r.status = 'Selesai';
    });
    saveLocal();
    try {
      await sb.from('password_reset_requests').update({ status: 'Selesai' }).ilike('identifier', usr.email);
    } catch (err) { console.warn('Status permintaan reset tidak ikut diperbarui:', err?.message || err); }
    triggerAutoSheetSync();
    writeAudit('Reset Password Pengguna', `Reset sandi untuk ${usr.fullName}`);
    updateNotifDot();
    closeModal();
    render();
    toast('Password akun berhasil diperbarui di Supabase.');
  } catch (err) {
    console.error('Reset password gagal:', err);
    toast('Password belum diubah: ' + (err?.message || String(err)));
  } finally {
    if (saveButton) { saveButton.disabled = false; saveButton.textContent = 'Simpan & Aktifkan Akun'; }
  }
}
function openClearDataModal() {
  openModal('Bersihkan & Reset Data Operasional', `
    <div class="notice-box" style="border-color:#fecaca;background:#fef2f2;color:#991b1b">
      <b>Perhatian:</b> Tindakan ini akan menghapus data terpilih secara permanen di perangkat lokal, database Supabase, dan Google Sheets. Akun login Super Admin tetap aman.
    </div>
    <div style="display:flex;flex-direction:column;gap:8px">
      <label style="display:flex;align-items:center;gap:8px;font-size:12px"><input type="checkbox" id="clrCash" checked> Riwayat Transaksi Kas &amp; Akuntansi</label>
      <label style="display:flex;align-items:center;gap:8px;font-size:12px"><input type="checkbox" id="clrSavings"> Data Setoran Simpanan Anggota</label>
      <label style="display:flex;align-items:center;gap:8px;font-size:12px"><input type="checkbox" id="clrLoans"> Data Pinjaman &amp; Angsuran</label>
      <label style="display:flex;align-items:center;gap:8px;font-size:12px"><input type="checkbox" id="clrApprovals"> Antrean Approval Center &amp; Notifikasi</label>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Batal</button>
      <button class="btn danger" onclick="executeClearSelectedData()">🗑 Hapus Data Terpilih</button>
    </div>
  `);
}

async function executeClearSelectedData() {
  const cCash = document.getElementById('clrCash')?.checked;
  const cSav = document.getElementById('clrSavings')?.checked;
  const cLoan = document.getElementById('clrLoans')?.checked;
  const cApp = document.getElementById('clrApprovals')?.checked;
  if (!cCash && !cSav && !cLoan && !cApp) return toast('Pilih minimal satu kategori data untuk dibersihkan.');

  if (cCash) db.cash = [];
  if (cSav) db.savings = [];
  if (cLoan) { db.loans = []; db.payments = []; }
  if (cApp) { db.approvals = []; db.lockedUserAlerts = []; db.passwordResetRequests = []; db.remoteNotifications = []; }

  saveLocal();
  if (sb && !usingDemo) {
    try {
      if (cCash) await sb.from('cash_transactions').delete().neq('id', '0');
      if (cSav) await sb.from('savings_transactions').delete().neq('id', '0');
      if (cLoan) {
        await sb.from('installment_payments').delete().neq('id', '0');
        await sb.from('loans').delete().neq('id', '0');
      }
      if (cApp) {
        await sb.from('approvals').delete().neq('id', '0');
        await sb.from('notifications').delete().neq('id', '0');
      }
    } catch (_) {}
  }
  triggerAutoSheetSync();
  writeAudit('Pembersihan Data', 'Menghapus data modul operasional terpilih');
  updateNotifDot();
  closeModal();
  render();
  toast('Data terpilih berhasil dibersihkan secara menyeluruh.');
}

async function saveSettingsForm() {
  db.settings.name = document.getElementById('setName').value.trim() || db.settings.name;
  db.settings.year = document.getElementById('setYear').value.trim() || db.settings.year;
  db.settings.email = document.getElementById('setEmail').value.trim() || db.settings.email;
  db.settings.phone = document.getElementById('setPhone').value.trim() || db.settings.phone;
  db.settings.ketuaName = document.getElementById('setKetua').value.trim() || db.settings.ketuaName;
  db.settings.bendaharaName = document.getElementById('setBendahara').value.trim() || db.settings.bendaharaName;
  db.settings.sekretarisName = document.getElementById('setSekretaris').value.trim() || db.settings.sekretarisName;
  db.settings.asetTetap = Number(document.getElementById('setAsetTetap').value) || 0;
  db.settings.address = document.getElementById('setAddr').value.trim() || db.settings.address;
  saveLocal();
  if (sb && !usingDemo) {
    try {
      await sb.from('cooperative_settings').upsert({
        id: 'default',
        cooperative_name: db.settings.name,
        fiscal_year: db.settings.year,
        email: db.settings.email,
        phone: db.settings.phone,
        address: db.settings.address,
        ketua_name: db.settings.ketuaName,
        bendahara_name: db.settings.bendaharaName,
        sekretaris_name: db.settings.sekretarisName,
        aset_tetap: db.settings.asetTetap,
        hutang_lancar: Number(db.settings.hutangLancar) || 0,
        shu_jasa_modal_pct: Number(db.shuConfig.jasaModalPct) || 40,
        shu_jasa_usaha_pct: Number(db.shuConfig.jasaUsahaPct) || 35,
        updated_at: new Date().toISOString()
      }, { onConflict: 'id' });
      await syncFinanceReportsToSupabase(true);
    } catch (_) {}
  }
  triggerAutoSheetSync();
  writeAudit('Simpan Pengaturan', db.settings.name);
  render();
  toast('Pengaturan identitas & neraca berhasil disimpan & disinkronkan.');
}

function render() {
  const view = document.getElementById('view');
  if (!view) return;
  const routes = { dashboard, members, savings, loans, installments, cash, shu, neraca, phu, reports, approvals, documents, settings };
  const fn = routes[page] || dashboard;
  view.innerHTML = fn();
  if (page === 'dashboard') {
    setTimeout(drawCashFlowChart, 30);
  }
}

window.addEventListener('resize', () => {
  if (page === 'dashboard') drawCashFlowChart();
});

renderBrandLogos();
setupShortcutIcons();
initSupabaseClient();

(async function bootstrapSession() {
  try {
    const savedSess = JSON.parse(sessionStorage.getItem('kbi_active_session') || 'null');
    if (savedSess && savedSess.email) {
      showAppForUser(savedSess);
      if (sb && !usingDemo) await loadProfileAndData(true);
      return;
    }
    if (sb && !usingDemo) {
      const { data } = await sb.auth.getSession();
      if (data && data.session && data.session.user) {
        const em = (data.session.user.email || '').toLowerCase();
        const isDeleted = (Array.isArray(db.deletedUsers) ? db.deletedUsers : []).some(d =>
          (d.email && String(d.email).trim().toLowerCase() === em) ||
          (d.id && String(d.id) === String(data.session.user.id))
        );
        if (isDeleted) {
          try { await sb.auth.signOut(); } catch (_) {}
          return;
        }
        const { data: prof } = await sb.from('profiles').select('*').eq('id', data.session.user.id).maybeSingle();
        if (prof && (prof.status === 'Nonaktif' || prof.status === 'Dihapus')) {
          try { await sb.auth.signOut(); } catch (_) {}
          return;
        }
        showAppForUser({
          id: data.session.user.id,
          memberNo: (prof && prof.member_no) || 'USR-01',
          fullName: mapLegacyMemberName((prof && prof.full_name) || data.session.user.user_metadata?.full_name || em.split('@')[0]),
          email: data.session.user.email,
          role: normalizeRole((prof && prof.role) || (em === 'laporanharian1234@gmail.com' ? 'Super Admin' : 'Anggota')),
          status: 'Aktif'
        });
        await loadProfileAndData(true);
      }
    }
  } catch (_) {}
})();
