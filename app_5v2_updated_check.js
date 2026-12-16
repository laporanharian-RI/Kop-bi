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
window._readApprovalIds = new Set();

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


async function registerPhotoProofArchive({ title, category, docProofType, owner, date, refId, photos }) {
  if (!Array.isArray(photos) || !photos.length) return;
  if (!Array.isArray(db.documents)) db.documents = [];
  const docId = generateUuid();
  const docNo = `BKT-${String(db.documents.length + 1).padStart(3, '0')}/KBI/${(date || today()).slice(0, 4)}`;
  const docObj = {
    id: docId,
    refId: refId || '',
    number: docNo,
    date: date || today(),
    title,
    owner: owner || 'Umum / Organisasi',
    category,
    docProofType: docProofType || title,
    photos: [...photos].slice(0, 3),
    status: 'Terlampir'
  };
  db.documents.unshift(docObj);
  saveLocal();

  if (sb && !usingDemo) {
    try {
      const { error } = await sb.from('documents').upsert({
        id: docObj.id,
        ref_id: docObj.refId || null,
        doc_number: docObj.number,
        number: docObj.number,
        doc_date: docObj.date,
        date: docObj.date,
        title: docObj.title,
        owner: docObj.owner,
        member_name: docObj.owner,
        category: docObj.category,
        doc_proof_type: docObj.docProofType,
        photos: docObj.photos,
        status: docObj.status
      }, { onConflict: 'id' });

      if (error) {
        const retry = await sb.from('documents').upsert({
          id: docObj.id,
          number: docObj.number,
          date: docObj.date,
          title: docObj.title,
          owner: docObj.owner,
          category: docObj.category,
          photos: docObj.photos,
          status: docObj.status
        }, { onConflict: 'id' });
        if (retry.error) {
          console.error('Gagal upsert dokumen ke Supabase:', retry.error.message);
          toast('Arsip tersimpan lokal, cek tabel documents Supabase: ' + retry.error.message);
        }
      }
    } catch (err) {
      console.error('Error simpan dokumen ke Supabase:', err);
    }
  }

  pushRecordToEdgeSheets('INSERT', 'documents', docObj);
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
  return `<button type="button" class="tiny photo-btn" onclick="openPhotoProofViewer('${String(title || 'Bukti Foto').replace(/'/g, "\'")}', '${encoded}')">🖼 ${list.length} Foto</button>`;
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
    const man = null;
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

function normalizeRole(role) {
  const clean = String(role || '').trim().toLowerCase();
  if (clean === 'super admin' || clean === 'superadmin') return 'Super Admin';
  if (clean === 'ketua') return 'Ketua';
  if (clean === 'sekretaris' || clean === 'sekertaris') return 'Sekretaris';
  if (clean === 'bendahara') return 'Bendahara';
  if (clean === 'admin') return 'Admin';
  if (clean === 'anggota' || clean === 'member') return 'Anggota';
  return role || 'Anggota';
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
    documents: 'Kelola', settings: 'Otorisasi', approvals: 'Semua Sesuai Kewenangan'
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

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function jsSingleQuote(str) {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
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
      applicant: mapLegacyMemberName(ap.applicant),
      photos: Array.isArray(ap.photos) ? ap.photos : []
    }));

  db.documents = (db.documents || []).map(d => ({
    ...d,
    owner: mapLegacyMemberName(d.owner),
    photos: Array.isArray(d.photos) ? d.photos : []
  }));

  const deletedEmailSet = new Set((Array.isArray(db.deletedUsers) ? db.deletedUsers : []).map(d => String(d.email || '').trim().toLowerCase()).filter(Boolean));
  const deletedIdSet = new Set((Array.isArray(db.deletedUsers) ? db.deletedUsers : []).map(d => String(d.id || '').trim()).filter(Boolean));

  db.localUsers = (db.localUsers || [])
    .filter(u => {
      if (!u) return false;
      const em = String(u.email || '').trim().toLowerCase();
      const uid = String(u.id || '').trim();
      if (u.status === 'Dihapus') return false;
      if ((em && deletedEmailSet.has(em)) || (uid && deletedIdSet.has(uid))) return false;
      return true;
    })
    .map((u, idx) => {
      const mappedName = mapLegacyMemberName(u.fullName || u.full_name || u.name || u.email || 'Pengguna');
      return {
        ...u,
        id: u.id || ('u-' + idx + '-' + Date.now()),
        memberNo: u.memberNo || ('USR-' + String(idx + 1).padStart(2, '0')),
        fullName: mappedName,
        email: u.email || ('user' + (idx + 1) + '@koperasi.id'),
        role: normalizeRole(u.role),
        status: u.status || 'Aktif'
      };
    });

  (db.members || []).forEach((m, idx) => {
    if (normalizeRole(m.role) === 'Ketua' && m.status !== 'Nonaktif' && m.status !== 'Dihapus') {
      const mNameNorm = normKey(m.name);
      const existsUser = (db.localUsers || []).some(u =>
        normKey(u.fullName) === mNameNorm ||
        (m.no && m.no !== '-' && String(u.memberNo || '').trim().toLowerCase() === String(m.no).trim().toLowerCase()) ||
        (normalizeRole(u.role) === 'Ketua' && normKey(u.fullName).includes('arif'))
      );
      if (!existsUser) {
        const slugName = (m.name || 'ketua').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '') || 'ketua';
        db.localUsers.push({
          id: m.id || ('ketua-' + (idx + 1)),
          memberNo: (m.no && m.no !== '-') ? m.no : 'KTR-001',
          fullName: mapLegacyMemberName(m.name || 'Arif Ketua'),
          email: `${slugName}@koperasi.id`,
          password: '',
          role: 'Ketua',
          status: m.status || 'Aktif',
          isRemote: false
        });
      }
    }
  });
  const seenUserKeys = new Set();
  db.localUsers = (db.localUsers || []).filter(u => {
    const em = String(u.email || '').trim().toLowerCase();
    const uid = String(u.id || '').trim();
    const dedupeKey = em ? `email:${em}` : `id:${uid}`;
    if (!dedupeKey || seenUserKeys.has(dedupeKey)) return false;
    seenUserKeys.add(dedupeKey);
    return true;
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

function preparePhotosForSheets(photos) {
  if (!Array.isArray(photos) || !photos.length) return [];
  return photos.slice(0, 3).map((item, idx) => {
    if (typeof item === 'string') {
      return {
        index: idx + 1,
        url: item.startsWith('http') ? item : '',
        data_url: item.startsWith('data:image') ? item : '',
        name: `bukti_${idx + 1}.jpg`
      };
    }
    if (item && typeof item === 'object') {
      const src = item.url || item.publicUrl || item.dataUrl || item.data_url || item.base64 || '';
      return {
        index: idx + 1,
        url: String(src).startsWith('http') ? String(src) : '',
        data_url: String(src).startsWith('data:image') ? String(src) : '',
        name: item.name || item.fileName || `bukti_${idx + 1}.jpg`
      };
    }
    return { index: idx + 1, url: '', data_url: '', name: `bukti_${idx + 1}.jpg` };
  });
}

function normalizePayloadForSheets(table, record) {
  if (!record || typeof record !== 'object') return record;
  if (table === 'documents') {
    const photosArr = Array.isArray(record.photos) ? record.photos : [];
    const preparedPhotos = preparePhotosForSheets(photosArr);
    const directUrls = preparedPhotos.map(p => p.url).filter(Boolean);
    return {
      ...record,
      id: record.id || '',
      ref_id: record.refId || record.ref_id || '',
      doc_number: record.number || record.doc_number || '',
      number: record.number || record.doc_number || '',
      doc_date: record.date || record.doc_date || '',
      date: record.date || record.doc_date || '',
      title: record.title || '',
      owner: record.owner || record.member_name || '',
      member_name: record.owner || record.member_name || '',
      category: record.category || '',
      doc_proof_type: record.docProofType || record.doc_proof_type || '',
      status: record.status || 'Terlampir',
      photo_count: photosArr.length,
      has_photos: photosArr.length > 0,
      photo_urls: directUrls.join(' | '),
      photos: preparedPhotos
    };
  }
  return record;
}

async function pushRecordToEdgeSheets(type, table, record) {
  if (!sheetsConfig.autoSync) return;
  const cleanRecord = normalizePayloadForSheets(table, record);
  try {
    await callEdgeFunction(
      'sync-to-sheet',
      { type, table, record: cleanRecord },
      sheetsConfig.secret || ''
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
  const payload = {
    action: extraAction,
    secret: sheetsConfig.secret || '',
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

  let sentViaEdge = false;
  if (sb && !usingDemo) {
    try {
      await callEdgeFunction(
        'sync-to-sheet',
        payload,
        sheetsConfig.secret ? { 'x-kbi-sync-secret': sheetsConfig.secret } : {}
      );
      sentViaEdge = true;
    } catch (edgeErr) {
      console.warn('Edge Function sync-to-sheet gagal, fallback ke Apps Script:', edgeErr.message);
      if (!silent) toast('Edge Function gagal: ' + edgeErr.message + ' — mencoba jalur langsung...');
    }
  }

  if (!sentViaEdge) {
    if (!sheetsConfig.url) {
      if (!silent) toast('URL Google Sheets Apps Script belum terpasang.');
      return false;
    }
    try {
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
    } catch (err) {
      if (!silent) toast('Gagal menyinkronkan ke Google Sheets: ' + (err.message || err));
      return false;
    }
  }

  sheetsConfig.lastSync = new Date().toLocaleString('id-ID');
  if (!silent) {
    toast(sentViaEdge
      ? 'Berhasil dikirim lewat Edge Function sync-to-sheet!'
      : 'Terkirim via fallback Apps Script (cek log Edge Function jika belum lewat Supabase).');
  }
  if (page === 'settings') render();
  return true;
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
  Promise.all([
    (sb && !usingDemo) ? loadProfileAndData(true) : Promise.resolve(),
    pullNotificationsFromSheets()
  ]).then(() => {
    if (currentUser) {
      render();
      const nextFp = getNotifFingerprint();
      if (nextFp && nextFp !== prevFp) {
        _lastKnownNotifFingerprint = nextFp;
        updateNotifDot();
        const newest = getSystemNotifications()[0];
        if (newest && !readNotifIds.includes(newest.id)) {
          toast('🔔 ' + newest.title);
          showPhoneSystemPush(newest.title, newest.meta, newest.id);
        }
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

const KBI_VAPID_PUBLIC_KEY = "BFExqrYxAhuvPYah6tqlerYcc-6n5eA0rSntBpsJ1WRNNGzfCAC_TrUEW9y8AUUukH4XbUZC7IOz6xqEcEVHCz4";

function kbiUrlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map(ch => ch.charCodeAt(0)));
}

async function registerDeviceForRole(supabaseClient, currentUser, activeRole) {
  if (!supabaseClient || usingDemo || !currentUser || !activeRole) {
    return false;
  }

  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return false;
  }

  if (Notification.permission !== "granted") {
    return false;
  }

  try {
    const { data: authData, error: authError } = await supabaseClient.auth.getUser();
    if (authError) throw authError;

    const authUser = authData?.user;
    if (!authUser?.id) {
      throw new Error("Sesi login Supabase tidak ditemukan.");
    }

    await navigator.serviceWorker.register("./sw.js");
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: kbiUrlBase64ToUint8Array(KBI_VAPID_PUBLIC_KEY)
      });
    }

    const serialized = subscription.toJSON();
    if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys?.auth) {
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
    return true;
  } catch (err) {
    console.error("Gagal mendaftarkan Web Push:", err?.message || err);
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

async function onKasMasukCreated(supabaseClient, kas) {
  await kirimNotifikasiKoperasi(supabaseClient, {
    kategori: "kas_masuk",
    judul: `Kas Masuk: ${kas.sumber || "Penerimaan Kas"}`,
    pesan: `Kas masuk Rp ${Number(kas.nominal).toLocaleString("id-ID")}${kas.keterangan ? ` (${kas.keterangan})` : ""}.`,
    targetRoles: ["super_admin", "admin", "ketua", "bendahara"],
    referensiId: kas.id
  });
}

async function onKasKeluarCreated(supabaseClient, kas) {
  await kirimNotifikasiKoperasi(supabaseClient, {
    kategori: "kas_keluar",
    judul: `Kas Keluar: ${kas.keperluan || "Pengeluaran Kas"}`,
    pesan: `Kas keluar Rp ${Number(kas.nominal).toLocaleString("id-ID")}${kas.keterangan ? ` (${kas.keterangan})` : ""}.`,
    targetRoles: ["super_admin", "admin", "ketua", "bendahara"],
    referensiId: kas.id
  });
}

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
        const cocokRole = roles.includes(snakeRole);
        const cocokUser = n.target_user_id && String(n.target_user_id) === String(currentUser.id);
        if (!cocokRole && !cocokUser) return;

        if (typeof onNewNotif === "function") {
          onNewNotif(n);
        }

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
  return Notification.permission;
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
        : (appLang === 'en' ? 'Browser permission is enabled, but device registration failed.' : 'Izin browser aktif, perangkat siap menerima pembaruan real-time.'));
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
        const isPwdResetEvt = n.type === "password_reset" || String(n.title || "").toLowerCase().includes("reset sandi") || String(n.title || "").toLowerCase().includes("lupa password");
        const matchRole = targetRole === "ALL" || targetRole === role || (isPwdResetEvt && role === "Super Admin") || ((role === "Super Admin" || role === "Admin") && (targetRole === "Admin" || targetRole === "Ketua" || targetRole === "Super Admin"));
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
    const safeSelect = async (tableName, orderCol = null, ascending = false) => {
      try {
        let q = sb.from(tableName).select('*');
        if (orderCol) {
          const orderedRes = await q.order(orderCol, { ascending });
          if (!orderedRes.error) return orderedRes;
        }
        return await sb.from(tableName).select('*');
      } catch (err) {
        return { data: null, error: err };
      }
    };

    const [mRes, sRes, lRes, pRes, cRes, aRes, docRes, profRes, fpRes, notifRes, shuRes, finRepRes, cfgRes] = await Promise.all([
      safeSelect('members', 'created_at', false),
      safeSelect('savings_transactions', 'created_at', false),
      safeSelect('loans', 'created_at', false),
      safeSelect('installment_payments', 'created_at', false),
      safeSelect('cash_transactions', 'created_at', false),
      safeSelect('approvals', 'created_at', false),
      safeSelect('documents', 'created_at', false),
      safeSelect('profiles', null, false),
      safeSelect('password_reset_requests', 'created_at', false),
      safeSelect('notifications', 'created_at', false),
      safeSelect('shu_distributions', 'created_at', false),
      safeSelect('financial_reports', 'updated_at', false),
      safeSelect('cooperative_settings', null, false)
    ]);

    window.__kbiLastSyncDiagnostics = {
      at: new Date().toLocaleTimeString('id-ID'),
      members: { count: Array.isArray(mRes.data) ? mRes.data.length : 0, err: mRes.error ? (mRes.error.message || String(mRes.error)) : '' },
      savings: { count: Array.isArray(sRes.data) ? sRes.data.length : 0, err: sRes.error ? (sRes.error.message || String(sRes.error)) : '' },
      loans: { count: Array.isArray(lRes.data) ? lRes.data.length : 0, err: lRes.error ? (lRes.error.message || String(lRes.error)) : '' },
      payments: { count: Array.isArray(pRes.data) ? pRes.data.length : 0, err: pRes.error ? (pRes.error.message || String(pRes.error)) : '' },
      cash: { count: Array.isArray(cRes.data) ? cRes.data.length : 0, err: cRes.error ? (cRes.error.message || String(cRes.error)) : '' },
      profiles: { count: Array.isArray(profRes.data) ? profRes.data.length : 0, err: profRes.error ? (profRes.error.message || String(profRes.error)) : '' }
    };

        if (!mRes.error && Array.isArray(mRes.data)) {
      if (mRes.data.length > 0 || (db.members || []).length === 0) {
        const remoteIds = new Set(mRes.data.map(r => String(r.id)));
        const localUnsynced = (db.members || []).filter(m => !remoteIds.has(String(m.id)) && m._pendingSync);
        const mappedRemote = mRes.data.map(r => ({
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
        db.members = [...localUnsynced, ...mappedRemote];
      }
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
      const localApMap = new Map((db.approvals || []).map(x => [x.id, x]));
      db.approvals = aRes.data
        .filter(r => String(r.applicant || '').trim().toLowerCase() !== 'rizky pratama')
        .map(r => {
          const loc = localApMap.get(r.id) || {};
          const linkedLoan = r.ref_id ? db.loans.find(l => String(l.id) === String(r.ref_id)) : null;
          return {
            id: r.id,
            refId: r.ref_id || '',
            category: r.category || 'Keuangan',
            date: r.date || r.created_at?.slice(0,10) || today(),
            type: r.type || 'Pengajuan',
            applicant: mapLegacyMemberName(r.applicant || 'Anggota'),
            amount: Number(r.amount) || 0,
            note: r.note || '-',
            status: r.status || 'Menunggu',
            decidedBy: r.decided_by || '',
            photos: Array.isArray(r.photos) && r.photos.length
              ? r.photos
              : (Array.isArray(loc.photos) && loc.photos.length ? loc.photos : (linkedLoan && Array.isArray(linkedLoan.photos) ? linkedLoan.photos : []))
          };
        });
    }
    if (docRes && !docRes.error && Array.isArray(docRes.data)) {
      const localDocMap = new Map((db.documents || []).map(x => [String(x.id), x]));
      const remoteDocs = docRes.data.map(r => {
        const loc = localDocMap.get(String(r.id)) || {};
        const parsedPhotos = Array.isArray(r.photos)
          ? r.photos
          : (typeof r.photos === 'string' && r.photos.startsWith('[') ? JSON.parse(r.photos) : []);
        return {
          id: r.id,
          refId: r.ref_id || loc.refId || '',
          number: r.doc_number || r.number || r.document_no || loc.number || 'DOC',
          date: r.doc_date || r.date || (r.created_at ? String(r.created_at).slice(0, 10) : today()),
          title: r.title || r.doc_title || loc.title || 'Dokumen Koperasi',
          owner: mapLegacyMemberName(r.owner || r.member_name || r.owner_name || loc.owner || 'Umum / Organisasi'),
          category: r.category || loc.category || 'Organisasi',
          docProofType: r.doc_proof_type || r.proof_type || loc.docProofType || r.title || '-',
          photos: parsedPhotos.length ? parsedPhotos : (loc.photos || []),
          status: r.status || loc.status || 'Terlampir'
        };
      });
      const remoteDocIds = new Set(remoteDocs.map(d => String(d.id)));
      const localUnsynced = (db.documents || []).filter(d => !remoteDocIds.has(String(d.id)));
      db.documents = [...remoteDocs, ...localUnsynced];
    }

    if (!profRes.error && Array.isArray(profRes.data) && profRes.data.length) {
      const deletedEm = new Set((Array.isArray(db.deletedUsers) ? db.deletedUsers : []).map(d => String(d.email || '').trim().toLowerCase()).filter(Boolean));
      const keptLocal = (db.localUsers || []).filter(u => {
        const em = String(u.email || '').trim().toLowerCase();
        if (em && deletedEm.has(em)) return false;
        if (u.status === 'Dihapus') return false;
        return true;
      });
      const merged = [...keptLocal];
      profRes.data.forEach(p => {
        if (p.status === 'Dihapus') return;
        const em = String(p.email || '').trim().toLowerCase();
        if (em && deletedEm.has(em)) return;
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
        const rawType = n.type || n.kategori || 'info';
        const rawTitle = n.title || n.judul || (rawType === 'password_reset' ? 'Permintaan Reset Sandi' : 'Notifikasi Sistem');
        const rawMsg = n.message || n.pesan || n.description || '';
        mergedNotifs.push({
          id: n.id,
          type: rawType,
          title: rawTitle,
          meta: rawMsg,
          date: n.created_at ? new Date(n.created_at).toLocaleString('id-ID') : today(),
          targetRole: n.target_role ? (n.target_role === 'ALL' ? 'ALL' : normalizeRole(n.target_role)) : 'ALL',
          recipientName: n.recipient_name || '',
          refId: n.ref_id || n.referensi_id || '',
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
    db.documents = dedupeDocumentsList(db.documents || []);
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
  (async () => {
    await manualRefreshAll(false);
  })();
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

  if (sb && !usingDemo && identRaw.includes('@')) {
      let profileActive = false;
      try {
        const preProf = await withTimeout(
          sb.from('profiles').select('status').ilike('email', key).maybeSingle(),
          3000
        );
        if (!preProf.error && preProf.data && String(preProf.data.status || '').toLowerCase() === 'aktif') {
          profileActive = true;
          if (localMatch) localMatch.status = 'Aktif';
          db.failedLoginAttempts = db.failedLoginAttempts || {};
          db.failedLoginAttempts[key] = 0;
        }
      } catch (_) {}

      if (!profileActive) {
        try {
          const lockCheck = await withTimeout(sb.rpc('check_login_lockout', { p_email: key }), 3500);
          if (!lockCheck.error && lockCheck.data && lockCheck.data.is_locked) {
            showErr('Akun terkunci (Nonaktif) karena 3x kesalahan password. Hubungi Super Admin.');
            return false;
          }
        } catch (_) {}
      }

try {
        let { data, error } = await withTimeout(sb.auth.signInWithPassword({ email: key, password: passRaw }), 4500);
        let authenticatedUser = null;
        let prof = null;

        if (!error && data && data.user) {
          authenticatedUser = data.user;
        } else {
          try {
            const pCheck = await withTimeout(
              sb.from('profiles').select('*').ilike('email', key).maybeSingle(),
              2500
            );
            if (!pCheck.error && pCheck.data) {
              prof = pCheck.data;
              const storedPwd = String(pCheck.data.password || pCheck.data.temp_password || '');
              if (storedPwd && storedPwd === passRaw) {
                authenticatedUser = {
                  id: pCheck.data.id,
                  email: pCheck.data.email || key,
                  user_metadata: { full_name: pCheck.data.full_name || '' }
                };
                error = null;
              }
            }
          } catch (_) {}
        }

        if (!error && authenticatedUser) {
          if (!prof) {
            try {
              const pRes = await withTimeout(sb.from('profiles').select('*').eq('id', authenticatedUser.id).maybeSingle(), 2500);
              if (!pRes.error) prof = pRes.data;
            } catch (_) {}
          }

          const sbEmailKey = String(authenticatedUser.email || key).trim().toLowerCase();
          const isSbDeleted = (Array.isArray(db.deletedUsers) ? db.deletedUsers : []).some(d =>
            (d.email && String(d.email).trim().toLowerCase() === sbEmailKey) ||
            (d.id && String(d.id) === String(authenticatedUser.id))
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
            id: authenticatedUser.id,
            memberNo: (prof && prof.member_no) || 'USR-01',
            fullName: mapLegacyMemberName((prof && prof.full_name) || authenticatedUser.user_metadata?.full_name || key.split('@')[0]),
            email: authenticatedUser.email || key,
            role: normalizeRole((prof && prof.role) || (key === 'laporanharian1234@gmail.com' ? 'Super Admin' : 'Anggota')),
            status: 'Aktif',
            isRemote: true
          };
          db.failedLoginAttempts = db.failedLoginAttempts || {};
          db.failedLoginAttempts[key] = 0;
          if (localMatch) {
            localMatch.status = 'Aktif';
            localMatch.password = passRaw;
          }
          saveLocal();
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Masuk →';
          }
          try {
            showAppForUser(userObj);
          } catch (uiErr) {
            console.error('Error showAppForUser:', uiErr);
            if (typeof go === 'function') go('dashboard');
          }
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
    <div class="notice-box">Masukkan Email atau ID Anggota Anda. Permintaan reset sandi akan langsung dikirim ke HP Super Admin untuk dibuatkan kata sandi baru.</div>
    <div class="field" style="margin-bottom:10px"><label>Email / ID Anggota</label><input id="fpIdentifier" placeholder="contoh: pengurus@gmail.com"></div>
    <div class="field"><label>Nama &amp; Catatan / No. WhatsApp</label><input id="fpNote" placeholder="Nama lengkap & nomor WA aktif"></div>
    <div class="modal-actions">
      <button type="button" class="btn" onclick="closeModal()">Batal</button>
      <button type="button" class="btn primary" id="btnSubmitForgotPass" onclick="submitForgotPassword()">Kirim Permintaan</button>
    </div>
  `);
}

async function submitForgotPassword() {
  const ident = (document.getElementById('fpIdentifier')?.value || '').trim();
  const note = (document.getElementById('fpNote')?.value || '').trim();
  if (!ident) return toast('Masukkan Email atau ID Anggota.');

  const submitBtn = document.getElementById('btnSubmitForgotPass') || document.querySelector('#modalBody .btn.primary');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Mengirim ke Super Admin...';
  }

  try {
    if (!sb) initSupabaseClient();
    const reqUuid = generateUuid();
    let resolvedName = ident;
    let resolvedRole = 'Pengurus/Anggota';
    let savedToServer = false;

    const matchedLocal = (db.localUsers || []).find(u =>
      (u.email && u.email.trim().toLowerCase() === ident.toLowerCase()) ||
      (u.memberNo && u.memberNo.trim().toLowerCase() === ident.toLowerCase()) ||
      (u.fullName && normKey(u.fullName) === normKey(ident))
    );
    if (matchedLocal) {
      resolvedName = matchedLocal.fullName || ident;
      resolvedRole = normalizeRole(matchedLocal.role || 'Pengurus/Anggota');
    }

    if (sb && !usingDemo && (!matchedLocal || !matchedLocal.fullName)) {
      try {
        const { data: profMatch } = await sb
          .from('profiles')
          .select('full_name, role, email, member_no')
          .or(`email.ilike.${ident},member_no.ilike.${ident}`)
          .maybeSingle();
        if (profMatch) {
          resolvedName = profMatch.full_name || resolvedName;
          resolvedRole = normalizeRole(profMatch.role || resolvedRole);
        }
      } catch (_) {}
    }

    if (sb && !usingDemo) {
      try {
        const { data: rpcData, error: rpcErr } = await sb.rpc('submit_password_reset_request', {
          p_identifier: ident,
          p_full_name: resolvedName,
          p_role: resolvedRole,
          p_note: note || '-'
        });
        if (!rpcErr && rpcData && rpcData.ok) {
          savedToServer = true;
          resolvedName = rpcData.name || resolvedName;
          resolvedRole = rpcData.role || resolvedRole;
        }
      } catch (_) {}

      try {
        const { error: insErr } = await sb.from('password_reset_requests').insert({
          id: reqUuid,
          identifier: ident,
          member_id: ident,
          full_name: resolvedName,
          role: resolvedRole,
          note: note || '-',
          target_role: 'Super Admin',
          status: 'Menunggu',
          created_at: new Date().toISOString()
        });
        if (!insErr) savedToServer = true;
        else {
          const { error: fallbackInsErr } = await sb.from('password_reset_requests').insert({
            id: reqUuid,
            identifier: ident,
            full_name: resolvedName,
            role: resolvedRole,
            note: note || '-',
            status: 'Menunggu'
          });
          if (!fallbackInsErr) savedToServer = true;
        }
      } catch (_) {}

      try {
        const { error: notifErr } = await sb.from('notifications').insert({
          id: generateUuid(),
          type: 'password_reset',
          title: `Permintaan Reset Sandi: ${resolvedName}`,
          message: `Akun: ${ident} (${resolvedRole}) • Catatan: ${note || '-'}`,
          target_role: 'Super Admin',
          recipient_name: 'Super Admin',
          sender_name: resolvedName,
          ref_id: reqUuid,
          status: 'unread',
          created_at: new Date().toISOString()
        });
        if (!notifErr) savedToServer = true;
      } catch (_) {}

      try {
        await sb.from('notifikasi').insert({
          kategori: 'password_reset',
          judul: `Permintaan Reset Sandi: ${resolvedName}`,
          pesan: `Akun: ${ident} (${resolvedRole}) meminta ganti password baru. Catatan: ${note || '-'}`,
          target_roles: ['super_admin'],
          referensi_id: reqUuid
        });
      } catch (_) {}

      try {
        await sb.functions.invoke('push-notifikasi-role', {
          body: {
            event_type: 'password_reset',
            title: `🔑 Lupa Password: ${resolvedName}`,
            body: `Akun ${ident} meminta ganti password baru. Buka notifikasi untuk langsung menggantinya.`,
            target_roles: ['super_admin'],
            url: './index.html',
            data: { type: 'password_reset', identifier: ident, ref_id: reqUuid }
          }
        });
      } catch (_) {}
    }

    const reqObj = {
      id: reqUuid,
      time: new Date().toLocaleString('id-ID'),
      date: today(),
      identifier: ident,
      fullName: resolvedName,
      role: resolvedRole,
      note: note || '-',
      targetRole: 'Super Admin',
      status: 'Menunggu'
    };
    db.passwordResetRequests = Array.isArray(db.passwordResetRequests) ? db.passwordResetRequests : [];
    db.passwordResetRequests.unshift(reqObj);

    db.remoteNotifications = Array.isArray(db.remoteNotifications) ? db.remoteNotifications : [];
    db.remoteNotifications.unshift({
      id: 'notif-fp-' + reqUuid,
      type: 'password_reset',
      title: `Permintaan Reset Sandi: ${resolvedName}`,
      meta: `Akun: ${ident} (${resolvedRole}) • Catatan: ${note || '-'}`,
      date: reqObj.time,
      targetRole: 'Super Admin',
      recipientName: 'Super Admin',
      refId: reqUuid,
      status: 'unread'
    });
    saveLocal();

    try { await syncEventToGoogleSheets('password_reset', reqObj); } catch (_) {}

    closeModal();
    toast(savedToServer
      ? 'Permintaan reset password berhasil terkirim ke HP Super Admin!'
      : 'Permintaan reset sandi tersimpan lokal & siap disinkronkan.');
  } catch (err) {
    toast(err?.message || 'Gagal mengirim permintaan reset password.');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Kirim Permintaan';
    }
  }
}

function isPasswordResetNotification(rn) {
  if (!rn) return false;
  const tp = String(rn.type || '').toLowerCase();
  const ttl = String(rn.title || '').toLowerCase();
  const mt = String(rn.meta || '').toLowerCase();
  return tp === 'password_reset' || ttl.includes('reset sandi') || ttl.includes('lupa password') || mt.includes('reset kata sandi') || mt.includes('reset password') || mt.includes('ganti password');
}

function extractIdentifierFromResetNotif(rn) {
  const rawMeta = String(rn.meta || '');
  const rawTitle = String(rn.title || '');
  const mAcc = rawMeta.match(/Akun:\s*([^\s•(]+)/i);
  if (mAcc && mAcc[1]) return mAcc[1].trim();
  const mEmail = (rawMeta + ' ' + rawTitle).match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (mEmail && mEmail[0]) return mEmail[0].trim();
  return rawTitle
    .replace(/^Permintaan Reset Sandi:\s*/i, '')
    .replace(/^🔑\s*Lupa Password:\s*/i, '')
    .split('•')[0]
    .trim();
}

function getSystemNotifications() {
  const u = getActiveUser();
  const role = normalizeRole(u.role);
  const list = [];

  if (role === 'Super Admin' || role === 'Admin') {
    (db.lockedUserAlerts || []).filter(a => !a.resolved).forEach(a => {
      list.push({
        id: a.id,
        type: 'account_locked',
        title: `Akun Terkunci (3x Salah Sandi): ${a.fullName || a.identifier || 'Pengguna'}`,
        meta: `Email/ID: ${a.identifier || '-'} (${a.role || 'Anggota'}) otomatis dinonaktifkan.`,
        date: a.time || today(),
        actionLabel: role === 'Super Admin' ? (appLang === 'en' ? 'Reactivate' : 'Aktifkan Kembali') : '',
        actionFn: role === 'Super Admin' ? `reactivateLockedAccount('${jsSingleQuote(a.identifier || '')}', '${jsSingleQuote(a.id || '')}')` : ''
      });
    });

    (db.passwordResetRequests || []).filter(r => {
      const st = String(r.status || 'Menunggu').toLowerCase();
      return st === 'menunggu' || st === 'pending' || st === 'unread';
    }).forEach(r => {
      const identVal = r.identifier || r.fullName || '-';
      const nameVal = r.fullName || r.identifier || 'Pemohon';
      list.push({
        id: r.id,
        type: 'password_reset',
        title: `🔑 Lupa Password: ${nameVal}`,
        meta: `Akun: ${identVal} (${r.role || 'Pengurus/Anggota'}) • Catatan: ${r.note || '-'}`,
        date: r.time || r.date || today(),
        actionLabel: role === 'Super Admin' ? '🔑 Ganti Password Sekarang' : '',
        actionFn: role === 'Super Admin' ? `openPasswordResetDirect('${jsSingleQuote(identVal)}', '${jsSingleQuote(r.id || '')}')` : ''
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
          type: 'approval',
          title: `Menunggu Approval: ${ap.type}`,
          meta: `${ap.applicant} mengajukan ${ap.amount ? money(ap.amount) : ''} — ${ap.note}`,
          date: ap.date,
          actionLabel: role === 'Ketua' ? (appLang === 'en' ? 'Review Approval' : 'Baca & Tinjau') : '',
          actionFn: role === 'Ketua' ? `closeModal();go('approvals')` : ''
        });
      }
    } else if (role === 'Anggota' && normKey(ap.applicant) === normKey(u.fullName)) {
      list.push({
        id: ap.id + '-' + ap.status,
        type: 'approval_result',
        title: `Status Pengajuan (${ap.status}): ${ap.type}`,
        meta: `${ap.note}${ap.decidedBy ? ' • Oleh: ' + ap.decidedBy : ''}`,
        date: ap.date,
        actionLabel: appLang === 'en' ? 'View' : 'Lihat',
        actionFn: `closeModal();go('approvals')`
      });
    }
  });

  (db.remoteNotifications || []).forEach(rn => {
    const isPwdReset = isPasswordResetNotification(rn);
    const stLower = String(rn.status || '').toLowerCase();
    if (isPwdReset && (stLower === 'read' || stLower === 'selesai' || stLower === 'resolved')) return;
    if (list.some(x => x.id === rn.id || (rn.refId && x.id === rn.refId))) return;
    const matchRole = (isPwdReset && role === 'Super Admin') ||
      rn.targetRole === 'ALL' ||
      rn.targetRole === role ||
      ((role === "Super Admin" || role === "Admin") && (rn.targetRole === "Admin" || rn.targetRole === "Ketua" || rn.targetRole === "Super Admin"));
    const matchUser = rn.recipientName && normKey(rn.recipientName) === normKey(u.fullName);
    if (matchRole || matchUser) {
      const rawExtracted = extractIdentifierFromResetNotif(rn);
      const safeTitle = String(rn.title || (isPwdReset ? 'Permintaan Reset Sandi' : 'Notifikasi Sistem')).trim();
      const safeMeta = String(rn.meta || (isPwdReset ? `Akun: ${rawExtracted || '-'} meminta ganti password baru.` : 'Pembaruan sistem koperasi.')).trim();
      list.push({
        id: rn.id,
        type: isPwdReset ? 'password_reset' : (rn.type || 'info'),
        title: safeTitle,
        meta: safeMeta,
        date: rn.date || today(),
        actionLabel: isPwdReset && role === 'Super Admin' ? '🔑 Ganti Password Sekarang' : '',
        actionFn: isPwdReset && role === 'Super Admin' ? `openPasswordResetDirect('${jsSingleQuote(rawExtracted)}', '${jsSingleQuote(rn.refId || rn.id || '')}')` : ''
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

  const html = items.length ? items.map(it => {
    const isResetCard = it.type === 'password_reset';
    return `
    <div class="notif-card-item unread" style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;${isResetCard ? 'border-color:#f59e0b;background:#fffbeb;' : ''}">
      <div style="flex:1;min-width:200px">
        <div class="notif-card-title" style="color:#1e1b4b;font-weight:800;font-size:13.5px;line-height:1.4">${escapeHtml(it.title || 'Notifikasi Sistem')} <span class="notif-pill-new">${isResetCard ? 'Lupa Password' : (appLang === 'en' ? 'New' : 'Baru')}</span></div>
        <div class="notif-card-meta" style="color:#374151;font-size:12.5px;line-height:1.45;margin-top:4px">${escapeHtml(it.meta || '-')}</div>
        <div class="notif-card-date" style="color:#6b7280;font-size:11px;margin-top:4px">${escapeHtml(it.date || '')}</div>
      </div>
      ${it.actionLabel && it.actionFn ? `<button type="button" class="${isResetCard ? 'btn primary' : 'tiny'}" style="${isResetCard ? 'padding:8px 12px;font-size:12px;white-space:nowrap' : ''}" onclick="${escapeHtml(it.actionFn)}">${it.actionLabel}</button>` : ''}
    </div>
  `;
  }).join('') : `<div class="empty">${appLang === 'en' ? 'No new notifications at the moment.' : 'Belum ada notifikasi baru saat ini.'}</div>`;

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
      <div class="field"><label>${appLang === 'en' ? 'Full Name' : 'Nama Lengkap'}</label><input id="selfFullName" value="${escapeHtml(u.fullName || '')}"></div>
      <div class="field"><label>${appLang === 'en' ? 'Role / Position' : 'Role / Jabatan'}</label><input value="${escapeHtml(u.role || 'Anggota')}" disabled></div>
      <div class="field full"><label>Email / ID Login</label><input value="${escapeHtml(u.email || '-')}" disabled></div>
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
          const matchingUsers = db.localUsers.filter(x => normalizeRole(x.role) === r && x.status !== 'Dihapus');
          const cnt = matchingUsers.length;
          const namesHint = matchingUsers.length ? ` • ${matchingUsers.map(x => x.fullName).filter(Boolean).join(', ')}` : '';
          return `<div class="role-item">
            <div class="role-left">
              <div class="role-ico">${ROLE_META[r].icon}</div>
              <div><b>${r}</b><small>${escapeHtml((appLang === 'en' ? ROLE_META[r].descEn : ROLE_META[r].desc) + namesHint)}</small></div>
            </div>
            <div class="role-count">${cnt} ${appLang === 'en' ? 'account' : 'akun'}</div>
          </div>`;
        }).join('')}
      </div>
    </div>` : '';

  const syncDiag = window.__kbiLastSyncDiagnostics || null;
  const syncErrors = syncDiag
    ? Object.entries(syncDiag)
        .filter(([k, v]) => k !== 'at' && v && v.err)
        .map(([k, v]) => `${k}: ${v.err}`)
    : [];
  const allZeroData = (db.members.length === 0 && db.savings.length === 0 && db.loans.length === 0 && db.cash.length === 0);
  const syncAlertBox = (sb && !usingDemo && (syncErrors.length > 0 || allZeroData)) ? `
    <div class="notice-box" style="margin-top:12px;border-color:#f59e0b;background:#fffbeb;color:#78350f">
      <b>Status Sinkronisasi Supabase (${syncDiag ? syncDiag.at : 'belum sinkron'}):</b>
      Anggota: <b>${db.members.length}</b> • Simpanan: <b>${db.savings.length}</b> • Pinjaman: <b>${db.loans.length}</b> • Kas: <b>${db.cash.length}</b>.
      ${syncErrors.length ? `<div style="margin-top:4px;color:#b91c1c"><b>Kendala Query/RLS:</b> ${escapeHtml(syncErrors.join(' | '))}</div>` : '<div style="margin-top:4px">Jika di Supabase tabel sudah terisi namun di sini 0, periksa kebijakan RLS (SELECT policy) pada tabel di Supabase atau klik muat ulang.</div>'}
      <div style="margin-top:8px"><button type="button" class="btn primary" onclick="manualRefreshAll(true)">↻ Tarik Data Supabase Sekarang</button></div>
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
    ${syncAlertBox}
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
              <td><b>${escapeHtml(m.no)}</b></td>
              <td><b>${escapeHtml(m.name)}</b></td>
              <td>${escapeHtml(m.nik || '-')}</td>
              <td>${escapeHtml(m.phone || '-')}</td>
              <td>${escapeHtml(m.address || '-')}</td>
              <td>${escapeHtml(m.joinDate || '-')}</td>
              <td><span class="status ${m.status === 'Aktif' ? '' : 'bad'}">${escapeHtml(m.status)}</span></td>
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
      <div class="field"><label>${appLang === 'en' ? 'Applicant Full Name' : 'Nama Calon Anggota'}</label><input id="regName" value="${u.role === 'Anggota' ? escapeHtml(u.fullName) : ''}" placeholder="Nama lengkap sesuai KTP"></div>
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
      <div class="field"><label>${appLang === 'en' ? 'Member No.' : 'No. Anggota'}</label><input id="mNo" value="${escapeHtml(m.no)}"></div>
      <div class="field"><label>${appLang === 'en' ? 'Full Name' : 'Nama Lengkap'}</label><input id="mName" value="${escapeHtml(m.name)}" placeholder="Nama lengkap anggota"></div>
      <div class="field"><label>NIK</label><input id="mNik" value="${escapeHtml(m.nik)}" placeholder="16 digit NIK"></div>
      <div class="field"><label>${appLang === 'en' ? 'Phone / WhatsApp' : 'No. Telepon / WA'}</label><input id="mPhone" value="${escapeHtml(m.phone)}" placeholder="0812..."></div>
      <div class="field"><label>${appLang === 'en' ? 'Join Date' : 'Tanggal Bergabung'}</label><input id="mJoin" type="date" value="${m.joinDate}"></div>
      <div class="field"><label>${appLang === 'en' ? 'Membership Status' : 'Status Keanggotaan'}</label><select id="mStatus"><option ${m.status==='Aktif'?'selected':''}>Aktif</option><option ${m.status==='Nonaktif'?'selected':''}>Nonaktif</option></select></div>
      <div class="field full"><label>${appLang === 'en' ? 'Full Address' : 'Alamat Lengkap'}</label><textarea id="mAddr">${escapeHtml(m.address)}</textarea></div>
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
obj._pendingSync = true;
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
  const penarikanTotal = mSavings.filter(s => s.docProofType === 'Bukti penarikan simpanan').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const totalAnggota = pokok + wajib + sukarelaNet;

  const verifiedAll = (isMember ? rows : db.savings).filter(s => kbiIsVerifiedStatus(s.status));
  const sumPokokAll = verifiedAll.filter(s => s.type === 'Simpanan Pokok' && s.docProofType !== 'Bukti penarikan simpanan').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const sumWajibAll = verifiedAll.filter(s => s.type === 'Simpanan Wajib' && s.docProofType !== 'Bukti penarikan simpanan').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const sumSukarelaAll = verifiedAll.filter(s => s.type === 'Simpanan Sukarela').reduce((a, b) => {
    const val = Number(b.amount) || 0;
    return b.docProofType === 'Bukti penarikan simpanan' ? a - val : a + val;
  }, 0);

  return `
    <div class="section-head">
      <div>
        <h2>${isMember ? (appLang === 'en' ? 'My Savings' : 'Simpanan Saya') : t('navSavings')}</h2>
        <p>${appLang === 'en' ? 'Role Access' : 'Hak Akses Jabatan'} (${u.role}): <b>${(ROLE_PERMISSIONS[u.role] && ROLE_PERMISSIONS[u.role].savings) || 'Lihat'}</b></p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${canManageSavings ? `<button class="btn primary" onclick="savingModal()">${t('btnAddSaving')}</button>` : ''}
      </div>
    </div>

    <div class="subcards">
      <div class="mini-card"><small>${appLang === 'en' ? 'Principal Savings' : 'SIMPANAN POKOK'}</small><b>${money(sumPokokAll)}</b></div>
      <div class="mini-card"><small>${appLang === 'en' ? 'Mandatory Savings' : 'SIMPANAN WAJIB'}</small><b>${money(sumWajibAll)}</b></div>
      <div class="mini-card"><small>${appLang === 'en' ? 'Voluntary Savings' : 'SIMPANAN SUKARELA'}</small><b>${money(sumSukarelaAll)}</b></div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div>
          <h3>${appLang === 'en' ? 'Member Savings Account Breakdown' : 'Rincian Tabungan per Anggota'}</h3>
          <p>${appLang === 'en' ? 'Select a member to view principal, mandatory, voluntary savings, and total balance.' : 'Pilih anggota untuk melihat rincian simpanan pokok, wajib, sukarela, dan total saldo.'}</p>
        </div>
      </div>

      ${!isMember ? `
        <div class="field" style="margin-bottom:14px">
          <label>${appLang === 'en' ? 'Select Member' : 'Pilih Anggota'}</label>
          <select id="savingMemberPicker" onchange="window._selectedSavingMemberId=this.value;render()">
            ${memberOptions.length
              ? memberOptions.map(m => `<option value="${m.id}" ${targetMember && normKey(m.id) === normKey(targetMember.id) ? 'selected' : ''}>${escapeHtml(m.name)} (${escapeHtml(m.no)}) • ${escapeHtml(m.status)}</option>`).join('')
              : `<option value="">${appLang === 'en' ? 'No members available' : 'Belum ada anggota'}</option>`}
          </select>
        </div>
      ` : ''}

      ${targetMember ? `
        <div class="acct-detail-card">
          <div class="acct-detail-eyebrow">${appLang === 'en' ? 'MEMBER SAVINGS ACCOUNT DETAIL' : 'RINCIAN REKENING SIMPANAN ANGGOTA'}</div>
          <div class="acct-member-box">
            <b>${escapeHtml(targetMember.name)}</b>
            <small>${escapeHtml(targetMember.no)} • Status: ${escapeHtml(targetMember.status)}</small>
          </div>
          <div class="acct-row"><span>${appLang === 'en' ? 'Principal Savings (Simpanan Pokok)' : 'Simpanan Pokok'}</span><strong>${money(pokok)}</strong></div>
          <div class="acct-row"><span>${appLang === 'en' ? 'Mandatory Savings (Simpanan Wajib)' : 'Simpanan Wajib'}</span><strong>${money(wajib)}</strong></div>
          <div class="acct-row green"><span>${appLang === 'en' ? 'Voluntary Savings (Simpanan Sukarela)' : 'Simpanan Sukarela'}</span><strong>${money(sukarelaNet)}</strong></div>
          ${penarikanTotal > 0 ? `<div class="acct-row"><span>${appLang === 'en' ? 'Total Withdrawals' : 'Total Penarikan Tercatat'}</span><strong>-${money(penarikanTotal)}</strong></div>` : ''}
          <div class="acct-total">
            <span>${appLang === 'en' ? 'Total Member Savings' : 'Total Saldo Simpanan'}</span>
            <span>${money(totalAnggota)}</span>
          </div>
          <div class="acct-note">${appLang === 'en' ? 'Calculated automatically from verified savings transactions of this member.' : 'Dihitung otomatis dari transaksi simpanan terverifikasi milik anggota terpilih.'}</div>
        </div>
      ` : `<div class="empty">${appLang === 'en' ? 'No member account data.' : 'Belum ada data rekening anggota.'}</div>`}
    </div>

    <div class="panel">
      <div class="panel-head"><div><h3>${appLang === 'en' ? 'Savings & Proof Log' : 'Riwayat Transaksi & Bukti Foto Simpanan'}</h3></div></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>${t('lblDate')}</th><th>${t('lblMemberName')}</th><th>${appLang === 'en' ? 'Savings Type' : 'Jenis Simpanan'}</th><th>${appLang === 'en' ? 'Proof Type' : 'Jenis Bukti'}</th><th>${appLang === 'en' ? 'Photo Proof' : 'Bukti Foto'}</th><th>${t('lblAmount')}</th><th>${t('lblStatus')}</th>${canManageSavings ? `<th>${t('lblAction')}</th>` : ''}</tr></thead>
          <tbody>
            ${rows.length ? rows.map(s => `<tr>
              <td>${escapeHtml(s.date)}</td>
              <td><b>${escapeHtml(s.memberName)}</b><span class="sub">${escapeHtml(s.note || '-')}</span></td>
              <td><span class="status">${escapeHtml(s.type)}</span></td>
              <td>${escapeHtml(s.docProofType || 'Bukti setoran simpanan')}</td>
              <td>${renderPhotoBadgeButton('Simpanan - ' + (s.memberName || ''), s.photos)}</td>
              <td><b>${money(s.amount)}</b></td>
              <td><span class="status ${kbiIsVerifiedStatus(s.status) ? '' : 'wait'}">${escapeHtml(s.status || 'Terverifikasi')}</span></td>
              ${canManageSavings ? `<td><div class="actions"><button class="tiny" onclick="deleteSaving('${s.id}')">${appLang === 'en' ? 'Delete' : 'Hapus'}</button></div></td>` : ''}
            </tr>`).join('') : `<tr><td colspan="8" class="empty">${appLang === 'en' ? 'No savings records yet.' : 'Belum ada data simpanan.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function savingModal() {
  resetPendingPhotos([]);
  const memberList = getMemberDirectoryForSavings();
  const activeMem = memberList.find(m => normKey(m.id) === normKey(window._selectedSavingMemberId)) || memberList[0];
  const defaultMemberName = activeMem ? activeMem.name : (db.members[0]?.name || '');

  openModal(appLang === 'en' ? 'Record Savings & Proof' : 'Input Simpanan & Bukti Foto', `
    <div class="form-grid">
      <div class="field"><label>${t('lblMemberName')}</label>
        <input id="sMember" list="memberList" value="${escapeHtml(defaultMemberName)}" placeholder="Ketik atau pilih nama anggota">
        <datalist id="memberList">${memberList.map(m => `<option value="${escapeHtml(m.name)}">`).join('')}</datalist>
      </div>
      <div class="field"><label>${appLang === 'en' ? 'Savings Type' : 'Jenis Simpanan'}</label>
        <select id="sType" onchange="syncSavingProofType()">
          <option>Simpanan Pokok</option>
          <option selected>Simpanan Wajib</option>
          <option>Simpanan Sukarela</option>
        </select>
      </div>
      <div class="field"><label>${appLang === 'en' ? 'Document / Proof Category' : 'Kategori Dokumen / Bukti'}</label>
        <select id="sDocType">
          ${PHOTO_DOC_GROUPS.simpanan.types.map(tp => `<option value="${tp}" ${tp === 'Bukti setoran simpanan wajib' ? 'selected' : ''}>${tp}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label>${t('lblAmount')} (Rp)</label><input id="sAmount" type="number" placeholder="100000"></div>
      <div class="field"><label>${t('lblDate')}</label><input id="sDate" type="date" value="${today()}"></div>
      <div class="field"><label>${t('lblNote')}</label><input id="sNote" placeholder="Contoh: Setoran bulan berjalan"></div>
      ${buildPhotoUploadFieldHTML('Bukti Foto Transaksi Simpanan')}
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button class="btn primary" onclick="saveSaving()">${appLang === 'en' ? 'Save Savings' : 'Simpan Transaksi'}</button>
    </div>
  `);
  renderPendingPhotoThumbs();
}

function syncSavingProofType() {
  const sType = document.getElementById('sType')?.value || '';
  const sDoc = document.getElementById('sDocType');
  if (!sDoc) return;
  if (sType === 'Simpanan Pokok') sDoc.value = 'Bukti setoran simpanan pokok';
  else if (sType === 'Simpanan Wajib') sDoc.value = 'Bukti setoran simpanan wajib';
  else if (sType === 'Simpanan Sukarela') sDoc.value = 'Bukti simpanan sukarela';
}

async function saveSaving() {
  const memberName = document.getElementById('sMember').value.trim();
  const type = document.getElementById('sType').value;
  const docProofType = document.getElementById('sDocType').value;
  const amount = Number(document.getElementById('sAmount').value);
  const date = document.getElementById('sDate').value || today();
  const note = document.getElementById('sNote').value.trim() || '-';
  if (!memberName || !amount || amount <= 0) return toast('Nama anggota dan nominal valid wajib diisi.');
  if (!validatePhotoProofCount()) return;

  const photos = [...window._pendingPhotoProofs];
  const matchedMem = (db.members || []).find(m => normKey(m.name) === normKey(memberName));
  const resolvedMemberId = (matchedMem && isValidUuid(matchedMem.id)) ? matchedMem.id : null;
  const obj = {
    id: generateUuid(),
    memberId: resolvedMemberId || '',
    memberName,
    type,
    docProofType,
    amount,
    date,
    note,
    photos,
    status: 'Terverifikasi'
  };

  if (sb && !usingDemo) {
    const isWithdraw = docProofType === 'Bukti penarikan simpanan';
    const kindVal = type.toLowerCase().includes('pokok')
      ? 'pokok'
      : (type.toLowerCase().includes('sukarela') ? 'sukarela' : 'wajib');

    const payloadPrimary = {
      id: obj.id,
      member_id: resolvedMemberId,
      member_name: obj.memberName,
      savings_type: obj.type,
      kind: kindVal,
      transaction_type: isWithdraw ? 'penarikan' : 'setoran',
      amount: obj.amount,
      transaction_date: obj.date,
      description: obj.note,
      status: obj.status
    };

    let { error } = await sb.from('savings_transactions').upsert(payloadPrimary, { onConflict: 'id' });

    if (error && /column .* does not exist|Could not find the/i.test(error.message || '')) {
      const payloadAlt = {
        id: obj.id,
        member_id: resolvedMemberId,
        member_name: obj.memberName,
        type: obj.type,
        amount: obj.amount,
        date: obj.date,
        note: obj.note,
        status: obj.status
      };
      const retry = await sb.from('savings_transactions').upsert(payloadAlt, { onConflict: 'id' });
      error = retry.error;
    }

    if (error) {
      console.error('Gagal menyimpan simpanan ke Supabase:', error);
      return toast('Gagal simpan ke Supabase: ' + error.message);
    }
  }

  db.savings.unshift(obj);
  window._selectedSavingMemberId = (matchedMem && matchedMem.id) || obj.memberId || normKey(memberName);
  saveLocal();
  await registerPhotoProofArchive({
    title: `${docProofType} - ${memberName}`,
    category: 'Simpanan',
    docProofType,
    owner: memberName,
    date,
    refId: obj.id,
    photos
  });
  pushRecordToEdgeSheets('INSERT', 'savings_transactions', obj);
  if (sb && !usingDemo) {
    await onSimpananCreated(sb, {
      id: obj.id,
      namaAnggota: obj.memberName,
      jenisSimpanan: obj.type,
      nominal: obj.amount,
      userIdAnggota: resolveMemberUserId(obj.memberId, obj.memberName)
    });
  }
  writeAudit('Input Simpanan', `${memberName} • ${type} (${docProofType}) ${money(amount)} [${photos.length} foto]`);
  resetPendingPhotos([]);
  closeModal();
  render();
  toast('Transaksi simpanan & bukti foto berhasil disimpan.');
}

async function deleteSaving(id) {
  db.savings = db.savings.filter(x => x.id !== id);
  saveLocal();
  if (sb && !usingDemo) { try { await sb.from('savings_transactions').delete().eq('id', id); } catch (_) {} }
  pushRecordToEdgeSheets('DELETE', 'savings_transactions', { id });
  render();
  toast('Data simpanan dihapus.');
}

function loans() {
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  const canCreateLoan = hasPerm('financeTx', ['Kelola Penuh', 'Kelola', 'Setujui', 'Pribadi']);
  const rows = isMember ? db.loans.filter(l => normKey(l.memberName) === normKey(u.fullName)) : db.loans;

  return `
    <div class="section-head">
      <div>
        <h2>${isMember ? (appLang === 'en' ? 'My Loans' : 'Pinjaman Saya') : t('navLoans')}</h2>
        <p>${appLang === 'en' ? 'Loan approval is strictly authorized for the Chairperson (Ketua).' : 'Persetujuan pinjaman khusus dilakukan oleh Ketua Koperasi.'}</p>
      </div>
      ${canCreateLoan ? `<button class="btn primary" onclick="loanModal()">${t('btnAddLoan')}</button>` : ''}
    </div>
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>${appLang === 'en' ? 'Loan Code' : 'Kode Pinjaman'}</th><th>${t('lblMemberName')}</th><th>${appLang === 'en' ? 'Principal' : 'Pokok Pinjaman'}</th><th>${appLang === 'en' ? 'Tenor & Margin' : 'Tenor & Jasa'}</th><th>${appLang === 'en' ? 'Proof Type' : 'Jenis Bukti'}</th><th>${appLang === 'en' ? 'Photo Proof' : 'Bukti Foto'}</th><th>${t('lblStatus')}</th>${!isMember ? `<th>${t('lblAction')}</th>` : ''}</tr></thead>
          <tbody>
            ${rows.length ? rows.map(l => `<tr>
              <td><b>${escapeHtml(l.code)}</b><span class="sub">${escapeHtml(l.date)}</span></td>
              <td><b>${escapeHtml(l.memberName)}</b><span class="sub">${escapeHtml(l.purpose)}</span></td>
              <td><b>${money(l.amount)}</b></td>
              <td>${l.tenor} ${appLang === 'en' ? 'mo' : 'bln'} • ${l.margin}%</td>
              <td>${escapeHtml(l.docProofType || 'Bukti pencairan pinjaman')}</td>
              <td>${renderPhotoBadgeButton('Pinjaman ' + l.code + ' - ' + l.memberName, l.photos)}</td>
              <td><span class="status ${l.status==='Disetujui'?'':(l.status==='Ditolak'?'bad':'wait')}">${escapeHtml(l.status)}</span></td>
              ${!isMember ? `<td><div class="actions">
                ${canApproveItem(l) && l.status==='Menunggu Persetujuan' ? `<button class="tiny" onclick="decideLoan('${l.id}','Disetujui')">${appLang === 'en' ? 'Approve' : 'Setujui'}</button><button class="tiny" onclick="decideLoan('${l.id}','Ditolak')">${appLang === 'en' ? 'Reject' : 'Tolak'}</button>` : ''}
                <button class="tiny" onclick="deleteLoan('${l.id}')">${appLang === 'en' ? 'Delete' : 'Hapus'}</button>
              </div></td>` : ''}
            </tr>`).join('') : `<tr><td colspan="8" class="empty">${appLang === 'en' ? 'No loan records yet.' : 'Belum ada data pinjaman.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function loanModal() {
  resetPendingPhotos([]);
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  const nextCode = 'KPR-' + String((db.loans || []).length + 1).padStart(3, '0');
  openModal(appLang === 'en' ? 'New Loan Application / Entry' : 'Input / Ajukan Pinjaman', `
    <div class="form-grid">
      <div class="field"><label>${appLang === 'en' ? 'Loan Code' : 'Kode Pinjaman'}</label><input id="lCode" value="${nextCode}"></div>
      <div class="field"><label>${t('lblMemberName')}</label><input id="lMember" value="${isMember ? escapeHtml(u.fullName) : escapeHtml(db.members[0]?.name || '')}" ${isMember ? 'readonly' : ''}></div>
      <div class="field"><label>${appLang === 'en' ? 'Principal Amount (Rp)' : 'Nominal Pinjaman (Rp)'}</label><input id="lAmount" type="number" placeholder="5000000"></div>
      <div class="field"><label>${appLang === 'en' ? 'Tenor (Months)' : 'Jangka Waktu (Bulan)'}</label><input id="lTenor" type="number" value="12"></div>
      <div class="field"><label>${appLang === 'en' ? 'Service Margin (% / mo)' : 'Jasa / Margin (% / bln)'}</label><input id="lMargin" type="number" step="0.1" value="1.5"></div>
      <div class="field"><label>${appLang === 'en' ? 'Proof Type' : 'Jenis Bukti Dokumen'}</label>
        <select id="lDocType">
          ${PHOTO_DOC_GROUPS.pinjaman.types.map(tp => `<option value="${tp}">${tp}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label>${t('lblDate')}</label><input id="lDate" type="date" value="${today()}"></div>
      <div class="field full"><label>${appLang === 'en' ? 'Loan Purpose' : 'Keperluan Pinjaman'}</label><input id="lPurpose" placeholder="Contoh: Modal usaha / kebutuhan mendesak"></div>
      ${buildPhotoUploadFieldHTML('Bukti Foto Pengajuan / Pencairan Pinjaman')}
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button class="btn primary" onclick="saveLoan()">${appLang === 'en' ? 'Submit Loan' : 'Simpan Pinjaman'}</button>
    </div>
  `);
  renderPendingPhotoThumbs();
}

async function saveLoan() {
  const code = document.getElementById('lCode').value.trim() || ('KPR-' + String((db.loans || []).length + 1).padStart(3, '0'));
  const memberName = document.getElementById('lMember').value.trim();
  const amount = Number(document.getElementById('lAmount').value);
  const tenor = Number(document.getElementById('lTenor').value) || 12;
  const margin = Number(document.getElementById('lMargin').value) || 1.5;
  const docProofType = document.getElementById('lDocType').value;
  const date = document.getElementById('lDate').value || today();
  const purpose = document.getElementById('lPurpose').value.trim() || '-';
  if (!memberName || !amount || amount <= 0) return toast('Nama anggota dan nominal pinjaman wajib diisi.');
  if (!validatePhotoProofCount()) return;

  const photos = [...window._pendingPhotoProofs];
  const matchedMem = (db.members || []).find(m => normKey(m.name) === normKey(memberName));
  const resolvedMemberId = (matchedMem && isValidUuid(matchedMem.id)) ? matchedMem.id : null;
  const loanId = generateUuid();
  const approvalId = generateUuid();
  const obj = {
    id: loanId,
    code,
    memberId: resolvedMemberId || '',
    memberName,
    amount,
    tenor,
    margin,
    docProofType,
    date,
    purpose,
    photos,
    status: 'Menunggu Persetujuan'
  };
  const approvalItem = {
    id: approvalId,
    refId: loanId,
    date,
    category: 'Keuangan',
    type: 'Pengajuan Pinjaman',
    applicant: memberName,
    amount,
    note: `${code} (${tenor} bln) • ${docProofType} • ${purpose}`,
    status: 'Menunggu',
    photos
  };

  if (sb && !usingDemo) {
    const payloadPrimary = {
      id: obj.id,
      loan_number: obj.code,
      member_id: resolvedMemberId,
      member_name: obj.memberName,
      principal_amount: obj.amount,
      tenor_months: obj.tenor,
      interest_rate: obj.margin,
      purpose: obj.purpose,
      loan_date: obj.date,
      status: obj.status
    };

    let { error } = await sb.from('loans').upsert(payloadPrimary, { onConflict: 'id' });

    if (error && /column .* does not exist|Could not find the/i.test(error.message || '')) {
      const payloadAlt = {
        id: obj.id,
        code: obj.code,
        member_id: resolvedMemberId,
        member_name: obj.memberName,
        amount: obj.amount,
        tenor: obj.tenor,
        margin: obj.margin,
        purpose: obj.purpose,
        date: obj.date,
        status: obj.status
      };
      const retry = await sb.from('loans').upsert(payloadAlt, { onConflict: 'id' });
      error = retry.error;
    }

    if (error) {
      console.error('Gagal menyimpan pinjaman ke Supabase:', error);
      return toast('Gagal simpan ke Supabase: ' + error.message);
    }

    try {
      await sb.from('approvals').insert({
        id: approvalItem.id,
        ref_id: approvalItem.refId,
        category: approvalItem.category,
        date: approvalItem.date,
        type: approvalItem.type,
        applicant: approvalItem.applicant,
        amount: approvalItem.amount,
        note: approvalItem.note,
        status: approvalItem.status
      });
    } catch (_) {}
  }

  db.loans.unshift(obj);
  db.approvals.unshift(approvalItem);
  saveLocal();

  await publishCrossDeviceNotification({
    id: 'notif-' + approvalItem.id,
    type: 'loan_request',
    title: `Pengajuan Pinjaman ${code}: ${memberName}`,
    message: `Nominal ${money(amount)} (${tenor} bln) menunggu persetujuan Ketua Koperasi.`,
    targetRole: 'Ketua',
    refId: approvalItem.id
  });
  await registerPhotoProofArchive({
    title: `${docProofType} (${code}) - ${memberName}`,
    category: 'Pinjaman',
    docProofType,
    owner: memberName,
    date,
    refId: loanId,
    photos
  });
  pushRecordToEdgeSheets('INSERT', 'loans', obj);
  pushRecordToEdgeSheets('INSERT', 'approvals', approvalItem);
  if (sb && !usingDemo) {
    await onPengajuanPinjamanCreated(sb, {
      kode: obj.code,
      namaAnggota: obj.memberName,
      nominal: obj.amount,
      userIdAnggota: resolveMemberUserId(obj.memberId, obj.memberName)
    });
  }
  writeAudit('Ajukan Pinjaman', `${code} • ${memberName} (${docProofType}) ${money(amount)} [${photos.length} foto]`);
  resetPendingPhotos([]);
  closeModal();
  render();
  toast('Pengajuan pinjaman & bukti foto terkirim ke Ketua.');
}

async function decideLoan(id, decision) {
  if (!canApprove()) return toast('Persetujuan pinjaman khusus hak akses Ketua Koperasi.');
  const loan = db.loans.find(x => x.id === id);
  if (!loan) return;
  const actor = getActiveUser().fullName;
  loan.status = decision;

  if (sb && !usingDemo && isValidUuid(loan.id)) {
    const { error } = await sb.from('loans').update({ status: decision }).eq('id', loan.id);
    if (error) {
      return toast('Gagal memperbarui status pinjaman di Supabase: ' + error.message);
    }
  }

  let cashObj = null;
  if (decision === 'Disetujui') {
    cashObj = {
      id: generateUuid(),
      date: today(),
      type: 'Keluar',
      category: 'Pencairan Pinjaman',
      docProofType: 'Bukti pencairan pinjaman',
      desc: `Pencairan pinjaman ${loan.code} - ${loan.memberName}`,
      amount: Number(loan.amount) || 0,
      photos: Array.isArray(loan.photos) ? loan.photos.slice(0, 3) : []
    };
    db.cash.unshift(cashObj);
    if (sb && !usingDemo) {
      try {
        await sb.from('cash_transactions').insert({
          id: cashObj.id,
          transaction_date: cashObj.date,
          direction: 'Keluar',
          category: cashObj.category,
          description: cashObj.desc,
          amount: cashObj.amount
        });
      } catch (_) {}
    }
    pushRecordToEdgeSheets('INSERT', 'cash_transactions', cashObj);
  }

  const ap = db.approvals.find(a => a.refId === id || (a.type === 'Pengajuan Pinjaman' && a.applicant === loan.memberName && Number(a.amount) === Number(loan.amount) && a.status === 'Menunggu'));
  if (ap) {
    ap.status = decision;
    ap.decidedBy = actor;
    if (sb && !usingDemo && isValidUuid(ap.id)) {
      try { await sb.from('approvals').update({ status: decision, decided_by: actor }).eq('id', ap.id); } catch (_) {}
    }
    pushRecordToEdgeSheets('UPDATE', 'approvals', ap);
  }

  saveLocal();
  await publishCrossDeviceNotification({
    id: generateUuid(),
    type: 'loan_decision',
    title: `Pinjaman ${loan.code} (${decision})`,
    message: `Pengajuan pinjaman ${loan.memberName} sebesar ${money(loan.amount)} telah ${decision.toLowerCase()} oleh ${actor}.`,
    targetRole: 'ALL',
    recipientName: loan.memberName,
    refId: loan.id
  });
  pushRecordToEdgeSheets('UPDATE', 'loans', loan);
  if (sb && !usingDemo) {
    await onApprovalPinjamanUpdated(sb, {
      kode: loan.code,
      namaAnggota: loan.memberName,
      nominal: loan.amount,
      userIdAnggota: resolveMemberUserId(loan.memberId, loan.memberName)
    }, decision, `Disetujui/diproses oleh ${actor}`);
  }
  writeAudit(decision + ' Pinjaman', `${loan.code} • ${loan.memberName} oleh ${actor}`);
  render();
  toast(`Pinjaman ${loan.code} ${decision}.`);
}

async function deleteLoan(id) {
  db.loans = db.loans.filter(x => x.id !== id);
  saveLocal();
  if (sb && !usingDemo) { try { await sb.from('loans').delete().eq('id', id); } catch (_) {} }
  pushRecordToEdgeSheets('DELETE', 'loans', { id });
  render();
  toast('Data pinjaman dihapus.');
}

function getLoanInstallmentMetrics(loan) {
  const principal = Number(loan.amount) || 0;
  const tenor = Math.max(1, Number(loan.tenor) || 12);
  const marginPct = Number(loan.margin) || 0;
  const monthlyPrincipal = principal / tenor;
  const monthlyMargin = principal * (marginPct / 100);
  const monthlyTotal = Math.round(monthlyPrincipal + monthlyMargin);
  const totalObligation = Math.round(principal + (monthlyMargin * tenor));

  const loanPayments = (db.payments || []).filter(p =>
    (p.loanId && String(p.loanId) === String(loan.id)) ||
    (p.loanCode && loan.code && normKey(p.loanCode) === normKey(loan.code))
  );

  const paidAmount = loanPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const remainingAmount = Math.max(0, totalObligation - paidAmount);
  const paidInstallments = Math.min(tenor, loanPayments.length);
  const nextKe = Math.min(tenor, paidInstallments + 1);
  const isPaidOff = remainingAmount <= 0 || paidInstallments >= tenor;

  return {
    principal,
    tenor,
    marginPct,
    monthlyTotal,
    totalObligation,
    paidAmount,
    remainingAmount,
    paidInstallments,
    nextKe,
    isPaidOff,
    loanPayments
  };
}

function installments() {
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  const canPay = hasPerm('financeTx', ['Kelola Penuh', 'Kelola', 'Setujui', 'Pribadi']);
  const visibleLoans = (isMember
    ? db.loans.filter(l => normKey(l.memberName) === normKey(u.fullName))
    : db.loans).filter(l => l.status === 'Disetujui');

  const rows = isMember
    ? db.payments.filter(p => normKey(p.memberName) === normKey(u.fullName))
    : db.payments;

  return `
    <div class="section-head">
      <div>
        <h2>${isMember ? (appLang === 'en' ? 'My Installment Payments' : 'Angsuran Saya') : t('navInstallments')}</h2>
        <p>${appLang === 'en' ? 'Click Pay Installment on an active loan card to prefill loan details and record payment.' : 'Pilih kartu pinjaman aktif lalu klik Bayar Angsuran untuk mengisi otomatis kode pinjaman, angsuran ke-, dan nominal.'}</p>
      </div>
      ${canPay ? `<button class="btn primary" onclick="paymentModal()">${t('btnAddInstallment')}</button>` : ''}
    </div>

    <div class="installment-cards-grid">
      ${visibleLoans.length ? visibleLoans.map(l => {
        const m = getLoanInstallmentMetrics(l);
        return `
          <div class="loan-progress-card">
            <div>
              <div class="loan-progress-top">
                <span class="loan-code">${escapeHtml(l.code)}</span>
                <span class="loan-step-badge">${m.isPaidOff ? (appLang === 'en' ? 'Paid Off' : 'Lunas') : `${appLang === 'en' ? 'Inst.' : 'Angsuran'} ${m.paidInstallments}/${m.tenor}`}</span>
              </div>
              <div class="loan-member-line" style="margin-top:8px">${escapeHtml(l.memberName)} <span>• ${money(m.monthlyTotal)}/${appLang === 'en' ? 'mo' : 'bln'}</span></div>
              <div class="loan-pokok-line" style="margin-top:6px">
                ${appLang === 'en' ? 'Principal' : 'Pokok'}: <b>${money(m.principal)}</b><br>
                ${appLang === 'en' ? 'Paid' : 'Terbayar'}: <b>${money(m.paidAmount)}</b> • ${appLang === 'en' ? 'Remaining' : 'Sisa'}: <b>${money(m.remainingAmount)}</b>
              </div>
            </div>
            ${canPay ? `<button type="button" class="btn-pay-installment" onclick="paymentModal('${l.id}')">${m.isPaidOff ? (appLang === 'en' ? '✓ Paid Off' : '✓ Sudah Lunas') : (appLang === 'en' ? 'Pay Installment' : 'Bayar Angsuran')}</button>` : ''}
          </div>
        `;
      }).join('') : `<div class="panel" style="grid-column:1/-1"><div class="empty">${appLang === 'en' ? 'No approved loans available for installment payment.' : 'Belum ada pinjaman berstatus Disetujui untuk pembayaran angsuran.'}</div></div>`}
    </div>

    <div class="panel">
      <div class="panel-head"><div><h3>${appLang === 'en' ? 'Installment Payment History' : 'Riwayat Pembayaran Angsuran'}</h3></div></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>${t('lblDate')}</th><th>${t('lblLoanCode')}</th><th>${t('lblMemberName')}</th><th>${t('lblInstallmentKe')}</th><th>${appLang === 'en' ? 'Proof Type' : 'Jenis Bukti'}</th><th>${appLang === 'en' ? 'Photo Proof' : 'Bukti Foto'}</th><th>${t('lblAmount')}</th><th>${t('lblMethod')}</th><th>${t('lblStatus')}</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map(p => `<tr>
              <td>${escapeHtml(p.date)}</td>
              <td><b>${escapeHtml(p.loanCode)}</b></td>
              <td><b>${escapeHtml(p.memberName)}</b></td>
              <td>${appLang === 'en' ? 'Inst. #' : 'Ke-'}${p.ke}</td>
              <td>${escapeHtml(p.docProofType || 'Bukti pembayaran angsuran')}</td>
              <td>${renderPhotoBadgeButton('Angsuran ' + p.loanCode + ' Ke-' + p.ke, p.photos)}</td>
              <td><b>${money(p.amount)}</b></td>
              <td>${escapeHtml(p.method)}</td>
              <td><span class="status">${escapeHtml(p.status)}</span></td>
            </tr>`).join('') : `<tr><td colspan="9" class="empty">${appLang === 'en' ? 'No installment payments recorded yet.' : 'Belum ada pembayaran angsuran.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function paymentModal(preselectedLoanId = '') {
  resetPendingPhotos([]);
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  const eligibleLoans = (isMember
    ? db.loans.filter(l => normKey(l.memberName) === normKey(u.fullName))
    : db.loans).filter(l => l.status === 'Disetujui');

  const chosenLoan = eligibleLoans.find(l => l.id === preselectedLoanId) || eligibleLoans[0] || null;
  const metrics = chosenLoan ? getLoanInstallmentMetrics(chosenLoan) : { nextKe: 1, monthlyTotal: 0 };

  const loanOptionsHtml = eligibleLoans.length
    ? eligibleLoans.map(l => {
        const m = getLoanInstallmentMetrics(l);
        return `<option value="${l.id}" ${chosenLoan && chosenLoan.id === l.id ? 'selected' : ''}>${escapeHtml(l.code)} — ${escapeHtml(l.memberName)} (${money(m.monthlyTotal)}/bln, sisa ${money(m.remainingAmount)})</option>`;
      }).join('')
    : `<option value="">${appLang === 'en' ? 'No approved loan' : 'Tidak ada pinjaman disetujui'}</option>`;

  openModal(appLang === 'en' ? 'Record Installment Payment' : 'Input Pembayaran Angsuran', `
    <div class="form-grid">
      <div class="field full">
        <label>${appLang === 'en' ? 'Select Active Loan' : 'Pilih Pinjaman Aktif'}</label>
        <select id="pLoanSelect" onchange="onInstallmentLoanChange(this.value)">${loanOptionsHtml}</select>
      </div>
      <div class="field"><label>${t('lblLoanCode')}</label><input id="pCode" value="${chosenLoan ? escapeHtml(chosenLoan.code) : ''}" placeholder="KPR-001"></div>
      <div class="field"><label>${t('lblMemberName')}</label><input id="pMember" value="${chosenLoan ? escapeHtml(chosenLoan.memberName) : (isMember ? escapeHtml(u.fullName) : '')}" ${isMember ? 'readonly' : ''}></div>
      <div class="field"><label>${t('lblInstallmentKe')}</label><input id="pKe" type="number" value="${metrics.nextKe}"></div>
      <div class="field"><label>${t('lblAmount')} (Rp)</label><input id="pAmount" type="number" value="${metrics.monthlyTotal || ''}" placeholder="500000"></div>
      <div class="field"><label>${t('lblDate')}</label><input id="pDate" type="date" value="${today()}"></div>
      <div class="field"><label>${t('lblMethod')}</label><select id="pMethod"><option>Transfer Bank</option><option>Tunai / Kas</option><option>QRIS</option></select></div>
      <div class="field full"><label>${appLang === 'en' ? 'Proof Type' : 'Jenis Bukti Dokumen'}</label>
        <select id="pDocType">
          <option value="Bukti pembayaran angsuran" selected>Bukti pembayaran angsuran</option>
          <option value="Bukti pelunasan pinjaman">Bukti pelunasan pinjaman</option>
          <option value="Bukti transfer bank">Bukti transfer bank</option>
        </select>
      </div>
      ${buildPhotoUploadFieldHTML('Bukti Foto Pembayaran Angsuran')}
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button class="btn primary" onclick="savePayment()">${appLang === 'en' ? 'Save Payment' : 'Simpan Pembayaran'}</button>
    </div>
  `);
  renderPendingPhotoThumbs();
}

function onInstallmentLoanChange(loanId) {
  const loan = (db.loans || []).find(l => l.id === loanId);
  if (!loan) return;
  const m = getLoanInstallmentMetrics(loan);
  const codeEl = document.getElementById('pCode');
  const memEl = document.getElementById('pMember');
  const keEl = document.getElementById('pKe');
  const amtEl = document.getElementById('pAmount');
  if (codeEl) codeEl.value = loan.code || '';
  if (memEl) memEl.value = loan.memberName || '';
  if (keEl) keEl.value = m.nextKe;
  if (amtEl) amtEl.value = m.monthlyTotal;
}

async function savePayment() {
  const selectedLoanId = document.getElementById('pLoanSelect')?.value || '';
  const linkedLoan = (db.loans || []).find(l => l.id === selectedLoanId) || (db.loans || []).find(l => normKey(l.code) === normKey(document.getElementById('pCode').value.trim()));
  const loanCode = document.getElementById('pCode').value.trim() || (linkedLoan ? linkedLoan.code : 'KPR-001');
  const memberName = document.getElementById('pMember').value.trim() || (linkedLoan ? linkedLoan.memberName : '');
  const ke = Number(document.getElementById('pKe').value) || 1;
  const amount = Number(document.getElementById('pAmount').value);
  const date = document.getElementById('pDate').value || today();
  const method = document.getElementById('pMethod').value;
  const docProofType = document.getElementById('pDocType').value;
  if (!loanCode || !memberName || !amount || amount <= 0) return toast('Kode pinjaman, nama anggota, dan nominal wajib diisi.');
  if (!validatePhotoProofCount()) return;

  const photos = [...window._pendingPhotoProofs];
  const resolvedLoanId = (linkedLoan && isValidUuid(linkedLoan.id)) ? linkedLoan.id : null;
  const obj = {
    id: generateUuid(),
    loanId: resolvedLoanId || '',
    loanCode,
    memberName,
    ke,
    amount,
    date,
    method,
    docProofType,
    photos,
    status: 'Terverifikasi'
  };
  const cashObj = {
    id: generateUuid(),
    date,
    type: 'Masuk',
    category: 'Angsuran Pinjaman',
    docProofType,
    desc: `Angsuran ke-${ke} ${loanCode} - ${memberName}`,
    amount,
    photos
  };

  if (sb && !usingDemo) {
    const payloadPrimary = {
      id: obj.id,
      loan_id: resolvedLoanId,
      loan_no: obj.loanCode,
      member_name: obj.memberName,
      installment_number: obj.ke,
      paid_amount: obj.amount,
      payment_date: obj.date,
      method: obj.method,
      status: obj.status
    };

    let { error } = await sb.from('installment_payments').upsert(payloadPrimary, { onConflict: 'id' });

    if (error && /column .* does not exist|Could not find the/i.test(error.message || '')) {
      const payloadAlt = {
        id: obj.id,
        loan_id: resolvedLoanId,
        loan_code: obj.loanCode,
        member_name: obj.memberName,
        ke: obj.ke,
        amount: obj.amount,
        date: obj.date,
        method: obj.method,
        status: obj.status
      };
      const retry = await sb.from('installment_payments').upsert(payloadAlt, { onConflict: 'id' });
      error = retry.error;
    }

    if (error) {
      console.error('Gagal menyimpan angsuran ke Supabase:', error);
      return toast('Gagal simpan ke Supabase: ' + error.message);
    }

    try {
      await sb.from('cash_transactions').insert({
        id: cashObj.id,
        transaction_date: cashObj.date,
        direction: cashObj.type,
        category: cashObj.category,
        description: cashObj.desc,
        amount: cashObj.amount
      });
    } catch (_) {}
  }

  db.payments.unshift(obj);
  db.cash.unshift(cashObj);
  saveLocal();

  await registerPhotoProofArchive({
    title: `${docProofType} (${loanCode} Ke-${ke}) - ${memberName}`,
    category: 'Angsuran',
    docProofType,
    owner: memberName,
    date,
    refId: obj.id,
    photos
  });
  pushRecordToEdgeSheets('INSERT', 'installment_payments', obj);
  pushRecordToEdgeSheets('INSERT', 'cash_transactions', cashObj);
  if (sb && !usingDemo) {
    await onPembayaranAngsuranCreated(sb, {
      kodePinjaman: obj.loanCode,
      namaAnggota: obj.memberName,
      keBulan: obj.ke,
      nominal: obj.amount,
      userIdAnggota: resolveMemberUserId(linkedLoan?.memberId, obj.memberName)
    });
  }
  writeAudit('Bayar Angsuran', `${loanCode} Ke-${ke} • ${memberName} (${docProofType}) ${money(amount)} [${photos.length} foto]`);
  resetPendingPhotos([]);
  closeModal();
  render();
  toast('Pembayaran angsuran & bukti foto berhasil dicatat.');
}

function cash() {
  const u = getActiveUser();
  const canManageCash = hasPerm('financeTx', ['Kelola Penuh', 'Kelola', 'Setujui']);
  const masuk = db.cash.filter(c => c.type === 'Masuk').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const keluar = db.cash.filter(c => c.type === 'Keluar').reduce((a, b) => a + (Number(b.amount) || 0), 0);

  return `
    <div class="section-head">
      <div>
        <h2>${t('navCash')}</h2>
        <p>${appLang === 'en' ? 'Role Access' : 'Hak Akses Jabatan'} (${u.role}): <b>${(ROLE_PERMISSIONS[u.role] && ROLE_PERMISSIONS[u.role].financeTx) || 'Lihat'}</b></p>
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
          <thead><tr><th>${t('lblDate')}</th><th>${t('lblType')}</th><th>${t('lblCategory')}</th><th>${appLang === 'en' ? 'Proof Type' : 'Jenis Bukti'}</th><th>${appLang === 'en' ? 'Photo Proof' : 'Bukti Foto'}</th><th>${t('lblDesc')}</th><th>${t('lblAmount')}</th>${canManageCash ? `<th>${t('lblAction')}</th>` : ''}</tr></thead>
          <tbody>
            ${db.cash.length ? db.cash.map(c => `<tr>
              <td>${escapeHtml(c.date)}</td>
              <td><span class="status ${c.type==='Masuk'?'':'bad'}">${escapeHtml(c.type)}</span></td>
              <td>${escapeHtml(c.category)}</td>
              <td>${escapeHtml(c.docProofType || (c.type === 'Masuk' ? 'Bukti kas masuk' : 'Bukti kas keluar'))}</td>
              <td>${renderPhotoBadgeButton('Kas ' + c.type + ' - ' + c.category, c.photos)}</td>
              <td>${escapeHtml(c.desc)}</td>
              <td><b>${money(c.amount)}</b></td>
              ${canManageCash ? `<td><button class="tiny" onclick="deleteCash('${c.id}')">${appLang === 'en' ? 'Delete' : 'Hapus'}</button></td>` : ''}
            </tr>`).join('') : `<tr><td colspan="8" class="empty">${appLang === 'en' ? 'No cash transactions recorded yet.' : 'Belum ada transaksi kas.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function cashModal() {
  resetPendingPhotos([]);
  openModal(appLang === 'en' ? 'Record Cash Transaction' : 'Input Transaksi Kas', `
    <div class="form-grid">
      <div class="field"><label>${t('lblType')}</label>
        <select id="cType" onchange="syncCashProofType()">
          <option value="Masuk">Masuk</option>
          <option value="Keluar">Keluar</option>
        </select>
      </div>
      <div class="field"><label>${t('lblCategory')}</label><input id="cCat" placeholder="Operasional / Administrasi / Kas"></div>
      <div class="field"><label>${appLang === 'en' ? 'Proof Type' : 'Jenis Bukti Dokumen'}</label>
        <select id="cDocType">
          ${PHOTO_DOC_GROUPS.kas.types.map(tp => `<option value="${tp}">${tp}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label>${t('lblAmount')} (Rp)</label><input id="cAmount" type="number" placeholder="250000"></div>
      <div class="field"><label>${t('lblDate')}</label><input id="cDate" type="date" value="${today()}"></div>
      <div class="field full"><label>${t('lblDesc')}</label><input id="cDesc" placeholder="Uraian transaksi kas"></div>
      ${buildPhotoUploadFieldHTML('Bukti Foto Transaksi Kas / Keuangan')}
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button class="btn primary" onclick="saveCash()">${appLang === 'en' ? 'Save Cash Entry' : 'Simpan Kas'}</button>
    </div>
  `);
  renderPendingPhotoThumbs();
}

function syncCashProofType() {
  const cType = document.getElementById('cType')?.value || 'Masuk';
  const cDoc = document.getElementById('cDocType');
  if (cDoc) cDoc.value = cType === 'Masuk' ? 'Bukti kas masuk' : 'Bukti kas keluar';
}

async function saveCash() {
  const type = document.getElementById('cType').value;
  const category = document.getElementById('cCat').value.trim() || 'Umum';
  const docProofType = document.getElementById('cDocType').value;
  const amount = Number(document.getElementById('cAmount').value);
  const date = document.getElementById('cDate').value || today();
  const desc = document.getElementById('cDesc').value.trim() || '-';
  if (!amount || amount <= 0) return toast('Nominal transaksi kas wajib diisi.');
  if (!validatePhotoProofCount()) return;

  const photos = [...window._pendingPhotoProofs];
  const obj = { id: generateUuid(), date, type, category, docProofType, desc, amount, photos };

  if (sb && !usingDemo) {
    const payloadPrimary = {
      id: obj.id,
      transaction_date: obj.date,
      direction: obj.type,
      category: obj.category,
      description: obj.desc,
      amount: obj.amount
    };

    let { error } = await sb.from('cash_transactions').upsert(payloadPrimary, { onConflict: 'id' });

    if (error && /column .* does not exist|Could not find the/i.test(error.message || '')) {
      const payloadAlt = {
        id: obj.id,
        date: obj.date,
        type: obj.type,
        category: obj.category,
        desc: obj.desc,
        amount: obj.amount
      };
      const retry = await sb.from('cash_transactions').upsert(payloadAlt, { onConflict: 'id' });
      error = retry.error;
    }

    if (error) {
      console.error('Gagal menyimpan kas ke Supabase:', error);
      return toast('Gagal simpan ke Supabase: ' + error.message);
    }
  }

  db.cash.unshift(obj);
  saveLocal();

  await registerPhotoProofArchive({
    title: `${docProofType} (${category}) - ${desc}`,
    category: 'Kas & Keuangan',
    docProofType,
    owner: 'Kas Koperasi',
    date,
    refId: obj.id,
    photos
  });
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
  writeAudit('Input Kas', `Kas ${type} (${docProofType}) ${money(amount)} — ${desc} [${photos.length} foto]`);
  resetPendingPhotos([]);
  closeModal();
  render();
  toast('Transaksi kas & bukti foto berhasil disimpan.');
}

async function deleteCash(id) {
  db.cash = db.cash.filter(x => x.id !== id);
  saveLocal();
  if (sb && !usingDemo) { try { await sb.from('cash_transactions').delete().eq('id', id); } catch (_) {} }
  pushRecordToEdgeSheets('DELETE', 'cash_transactions', { id });
  render();
  toast('Transaksi kas dihapus.');
}

function shu() {
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  const canManageShu = hasPerm('financeTx', ['Kelola Penuh', 'Kelola']);
  const rows = isMember ? db.shu.filter(s => normKey(s.memberName) === normKey(u.fullName)) : db.shu;
  const totalShu = rows.reduce((a, b) => a + (Number(b.total) || 0), 0);

  return `
    <div class="section-head">
      <div>
        <h2>${isMember ? (appLang === 'en' ? 'My SHU Share' : 'SHU Saya') : t('navShu')}</h2>
        <p>${appLang === 'en' ? 'Annual Surplus distribution based on member savings & loan participation.' : 'Pembagian Sisa Hasil Usaha (SHU) anggota berdasarkan partisipasi simpanan & pinjaman.'}</p>
      </div>
      ${canManageShu ? `<button class="btn primary" onclick="shuModal()">${appLang === 'en' ? '+ Calculate / Add SHU' : '+ Hitung / Input SHU'}</button>` : ''}
    </div>
    <div class="subcards">
      <div class="mini-card"><small>${appLang === 'en' ? 'TOTAL DISTRIBUTED SHU' : 'TOTAL SHU TERDISTRIBUSI'}</small><b>${money(totalShu)}</b></div>
      <div class="mini-card"><small>${appLang === 'en' ? 'FISCAL YEAR' : 'TAHUN BUKU'}</small><b>${escapeHtml(db.shuConfig.year || db.settings.year)}</b></div>
      <div class="mini-card"><small>${appLang === 'en' ? 'RECIPIENT COUNT' : 'JUMLAH PENERIMA'}</small><b>${rows.length}</b></div>
    </div>
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>${appLang === 'en' ? 'Year' : 'Tahun'}</th><th>${t('lblMemberName')}</th><th>${appLang === 'en' ? 'Capital Share' : 'Jasa Modal'}</th><th>${appLang === 'en' ? 'Business Share' : 'Jasa Usaha'}</th><th>${appLang === 'en' ? 'Total SHU' : 'Total SHU'}</th><th>${t('lblStatus')}</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map(s => `<tr>
              <td>${escapeHtml(s.year)}</td>
              <td><b>${escapeHtml(s.memberName)}</b></td>
              <td>${money(s.jasaModal)}</td>
              <td>${money(s.jasaUsaha)}</td>
              <td><b>${money(s.total)}</b></td>
              <td><span class="status">${escapeHtml(s.status)}</span></td>
            </tr>`).join('') : `<tr><td colspan="6" class="empty">${appLang === 'en' ? 'No SHU distribution data yet.' : 'Belum ada data pembagian SHU.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function kbiGetAllShuMembers() {
  const seen = new Set();
  const list = [];

  const addPerson = (rawName, rawId = '', rawNo = '') => {
    const cleanName = mapLegacyMemberName(String(rawName || '').trim());
    if (!cleanName) return;
    const key = normKey(cleanName);
    if (!key || seen.has(key)) return;
    seen.add(key);
    list.push({
      id: rawId || '',
      no: rawNo || '',
      name: cleanName
    });
  };

  (Array.isArray(db.members) ? db.members : []).forEach(m => {
    if (!m || m.status === 'Dihapus' || m.status === 'Nonaktif') return;
    addPerson(m.name || m.fullName, m.id, m.no);
  });

  (Array.isArray(db.localUsers) ? db.localUsers : []).forEach(u => {
    if (!u || u.status === 'Dihapus' || u.status === 'Nonaktif') return;
    const r = normalizeRole(u.role || 'Anggota');
    if (r === 'Anggota' || u.fullName) {
      addPerson(u.fullName || u.name, u.id, u.memberNo);
    }
  });

  return list;
}

function shuModal() {
  const membersList = (typeof kbiGetAllShuMembers === 'function')
    ? kbiGetAllShuMembers()
    : (Array.isArray(db.members) ? db.members.filter(m => m && m.status !== 'Dihapus' && m.status !== 'Nonaktif') : []);

  const defaultYear = escapeHtml(db.shuConfig?.year || db.settings?.year || '2026');
  const defaultModal = Number(db.shuConfig?.defaultJasaModal ?? 250000) || 250000;
  const defaultUsaha = Number(db.shuConfig?.defaultJasaUsaha ?? 150000) || 150000;

  openModal(
    appLang === 'en' ? 'Calculate All Members SHU' : 'Hitung Pembagian SHU Semua Anggota',
    `
    <div class="form-grid">
      <div class="field">
        <label>${appLang === 'en' ? 'Target Members' : 'Target Anggota'}</label>
        <input id="shuAllMembersInfo" type="text" value="${membersList.length} ${appLang === 'en' ? 'Active Members (All)' : 'Anggota (Otomatis Semua)'}" readonly>
      </div>
      <div class="field">
        <label>${appLang === 'en' ? 'Fiscal Year' : 'Tahun Buku'}</label>
        <input id="shuYear" value="${defaultYear}">
      </div>
      <div class="field">
        <label>${appLang === 'en' ? 'Total Capital Share (Rp)' : 'Total Jasa Modal (Rp)'}</label>
        <input id="shuModalAmt" type="number" min="0" value="${defaultModal}">
      </div>
      <div class="field">
        <label>${appLang === 'en' ? 'Total Business Share (Rp)' : 'Total Jasa Usaha (Rp)'}</label>
        <input id="shuUsahaAmt" type="number" min="0" value="${defaultUsaha}">
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button class="btn primary" onclick="saveShu()">${appLang === 'en' ? 'Calculate & Save All' : 'Hitung & Simpan Semua'}</button>
    </div>
  `
  );
}

async function saveShu() {
  const yearEl = document.getElementById('shuYear');
  const modalEl = document.getElementById('shuModalAmt');
  const usahaEl = document.getElementById('shuUsahaAmt');

  const year = String(yearEl?.value || db.shuConfig?.year || db.settings?.year || '2026').trim();
  const totalJasaModal = Number(String(modalEl?.value ?? 0).replace(/[^\d.-]/g, '')) || 0;
  const totalJasaUsaha = Number(String(usahaEl?.value ?? 0).replace(/[^\d.-]/g, '')) || 0;
  const grandTotalPool = totalJasaModal + totalJasaUsaha;

  if (!year || grandTotalPool <= 0) {
    return toast('Tahun buku serta nominal Jasa Modal atau Jasa Usaha wajib diisi.');
  }

  const membersList = (typeof kbiGetAllShuMembers === 'function')
    ? kbiGetAllShuMembers()
    : (Array.isArray(db.members) ? db.members.filter(m => m && m.status !== 'Dihapus' && m.status !== 'Nonaktif') : []);

  if (!membersList.length) {
    return toast('Tidak ada data anggota untuk dihitung SHU-nya.');
  }

  // Hitung simpanan terverifikasi & pinjaman per anggota untuk pembagian proporsional
  const memberStats = membersList.map(m => {
    const memberName = mapLegacyMemberName(String(m.name || m.fullName || '').trim());
    const key = normKey(memberName);

    const simpananTotal = (db.savings || [])
      .filter(s => normKey(s.memberName) === key && kbiIsVerifiedStatus(s.status))
      .reduce((sum, s) => sum + (Number(s.amount) || 0), 0);

    const pinjamanTotal = (db.loans || [])
      .filter(l => normKey(l.memberName) === key && (l.status === 'Disetujui' || l.status === 'Lunas' || l.status === 'Aktif'))
      .reduce((sum, l) => sum + (Number(l.amount) || 0), 0);

    const resolvedMemberId = (m.id && isValidUuid(m.id)) ? m.id : null;

    return {
      memberId: resolvedMemberId || '',
      resolvedMemberId,
      memberName,
      simpananTotal,
      pinjamanTotal
    };
  });

  const sumAllSavings = memberStats.reduce((acc, x) => acc + x.simpananTotal, 0);
  const sumAllLoans = memberStats.reduce((acc, x) => acc + x.pinjamanTotal, 0);
  const count = memberStats.length;

  if (!Array.isArray(db.shu)) db.shu = [];

  const builtEntries = memberStats.map(item => {
    // Jika ada total simpanan anggota, bagi Jasa Modal proporsional; jika 0 semua, bagi rata ke seluruh anggota
    const jasaModal = totalJasaModal > 0
      ? (sumAllSavings > 0
          ? Math.round((item.simpananTotal / sumAllSavings) * totalJasaModal)
          : Math.round(totalJasaModal / count))
      : 0;

    // Jika ada total pinjaman anggota, bagi Jasa Usaha proporsional; jika 0 semua, bagi rata ke seluruh anggota
    const jasaUsaha = totalJasaUsaha > 0
      ? (sumAllLoans > 0
          ? Math.round((item.pinjamanTotal / sumAllLoans) * totalJasaUsaha)
          : Math.round(totalJasaUsaha / count))
      : 0;

    const total = jasaModal + jasaUsaha;

    const existing = db.shu.find(
      r => normKey(r.memberName) === normKey(item.memberName) && String(r.year) === year
    );

    const record = {
      id: existing?.id || generateUuid(),
      memberId: item.memberId || existing?.memberId || '',
      year,
      memberName: item.memberName,
      simpananTotal: item.simpananTotal,
      pinjamanTotal: item.pinjamanTotal,
      jasaModal,
      jasaUsaha,
      total,
      status: existing?.status || 'Siap Dibagikan'
    };

    const idx = db.shu.findIndex(r => String(r.id) === String(record.id));
    if (idx >= 0) db.shu[idx] = { ...db.shu[idx], ...record };
    else db.shu.unshift(record);

    return { record, resolvedMemberId: item.resolvedMemberId };
  });

  if (sb && !usingDemo) {
    const supabaseRows = builtEntries.map(({ record, resolvedMemberId }) => ({
      id: record.id,
      fiscal_year: record.year,
      member_id: resolvedMemberId,
      member_name: record.memberName,
      total_savings: record.simpananTotal,
      total_loans: record.pinjamanTotal,
      jasa_modal: record.jasaModal,
      jasa_usaha: record.jasaUsaha,
      total_shu: record.total,
      status: record.status
    }));

    const { error } = await sb
      .from('shu_distributions')
      .upsert(supabaseRows, { onConflict: 'id' });

    if (error) {
      return toast('Gagal simpan SHU ke Supabase: ' + error.message);
    }
  }

  saveLocal();
  try {
    if (typeof syncAllToGoogleSheets === 'function') {
      syncAllToGoogleSheets();
    } else if (typeof pushRecordToEdgeSheets === 'function') {
      builtEntries.forEach(({ record }) => pushRecordToEdgeSheets('UPSERT', 'shu_distributions', record));
    }
  } catch (_) {}

  try {
    if (typeof writeAudit === 'function') {
      writeAudit('Hitung SHU Massal', `Tahun ${year} (${count} anggota) - ${money(grandTotalPool)}`);
    }
  } catch (_) {}

  closeModal();
  render();
  toast(`Berhasil menghitung & menyimpan SHU untuk ${count} anggota (Tahun ${year}).`);
}
async function calculateShuForAllMembers(opts = {}) {
  const year = String(
    opts.year ||
    document.getElementById('shuYear')?.value ||
    db.shuConfig?.year ||
    db.settings?.year ||
    '2026'
  ).trim();

  const rawPoolInput =
    opts.totalShuPool ??
    document.getElementById('shuTotalPool')?.value ??
    db.shuConfig?.totalShu ??
    0;
  const totalShuPool = Number(String(rawPoolInput).replace(/[^\d.-]/g, '')) || 0;

  const rawModalInput =
    opts.jasaModal ??
    document.getElementById('shuModalAmt')?.value ??
    0;
  const manualModal = Number(String(rawModalInput).replace(/[^\d.-]/g, '')) || 0;

  const rawUsahaInput =
    opts.jasaUsaha ??
    document.getElementById('shuUsahaAmt')?.value ??
    0;
  const manualUsaha = Number(String(rawUsahaInput).replace(/[^\d.-]/g, '')) || 0;

  const modalPct = Number(opts.jasaModalPct ?? db.shuConfig?.jasaModalPct ?? 40);
  const usahaPct = Number(opts.jasaUsahaPct ?? db.shuConfig?.jasaUsahaPct ?? 35);

  const membersList = (typeof kbiGetAllShuMembers === 'function')
    ? kbiGetAllShuMembers()
    : (Array.isArray(db.members) ? db.members.filter(m => m && m.status !== 'Dihapus' && m.status !== 'Nonaktif') : []);

  if (!membersList.length) {
    toast('Tidak ada data anggota yang dapat dihitung SHU-nya.');
    return [];
  }

  const memberMetrics = membersList.map(m => {
    const memberName = mapLegacyMemberName(String(m.name || m.fullName || '').trim());
    const key = normKey(memberName);

    const savingsTotal = (db.savings || [])
      .filter(s => normKey(s.memberName) === key && kbiIsVerifiedStatus(s.status))
      .reduce((sum, s) => sum + (Number(s.amount) || 0), 0);

    const loansTotal = (db.loans || [])
      .filter(l => normKey(l.memberName) === key && (l.status === 'Disetujui' || l.status === 'Lunas' || l.status === 'Aktif'))
      .reduce((sum, l) => sum + (Number(l.amount) || 0), 0);

    const resolvedMemberId = (m.id && isValidUuid(m.id)) ? m.id : null;

    return {
      memberId: resolvedMemberId || '',
      resolvedMemberId,
      memberName,
      savingsTotal,
      loansTotal
    };
  });

  const grandSavings = memberMetrics.reduce((sum, x) => sum + x.savingsTotal, 0);
  const grandLoans = memberMetrics.reduce((sum, x) => sum + x.loansTotal, 0);

  const poolModal = totalShuPool > 0 ? (totalShuPool * modalPct) / 100 : 0;
  const poolUsaha = totalShuPool > 0 ? (totalShuPool * usahaPct) / 100 : 0;

  if (!Array.isArray(db.shu)) db.shu = [];

  const computedRows = memberMetrics.map(item => {
    let jasaModal = 0;
    let jasaUsaha = 0;

    if (totalShuPool > 0) {
      jasaModal = grandSavings > 0
        ? Math.round((item.savingsTotal / grandSavings) * poolModal)
        : Math.round(poolModal / memberMetrics.length);

      jasaUsaha = grandLoans > 0
        ? Math.round((item.loansTotal / grandLoans) * poolUsaha)
        : Math.round(poolUsaha / memberMetrics.length);
    } else if (manualModal > 0 || manualUsaha > 0) {
      // Jika user mengisi Jasa Modal / Jasa Usaha di form, bagi proporsional sesuai simpanan/pinjaman atau rata jika belum ada transaksi
      jasaModal = manualModal > 0
        ? (grandSavings > 0
            ? Math.round((item.savingsTotal / grandSavings) * manualModal)
            : Math.round(manualModal / memberMetrics.length))
        : 0;

      jasaUsaha = manualUsaha > 0
        ? (grandLoans > 0
            ? Math.round((item.loansTotal / grandLoans) * manualUsaha)
            : Math.round(manualUsaha / memberMetrics.length))
        : 0;
    } else {
      // Fallback otomatis bila pool & input kosong: gunakan proporsi simpanan & pinjaman anggota (atau nominal dasar jika transaksi juga 0)
      jasaModal = grandSavings > 0
        ? Math.round((item.savingsTotal / grandSavings) * 1000000)
        : 100000;
      jasaUsaha = grandLoans > 0
        ? Math.round((item.loansTotal / grandLoans) * 500000)
        : 50000;
    }

    const total = jasaModal + jasaUsaha;

    const existing = db.shu.find(
      r => normKey(r.memberName) === normKey(item.memberName) && String(r.year) === year
    );

    const record = {
      id: existing?.id || generateUuid(),
      memberId: item.memberId || existing?.memberId || '',
      year,
      memberName: item.memberName,
      simpananTotal: item.savingsTotal,
      pinjamanTotal: item.loansTotal,
      jasaModal,
      jasaUsaha,
      total,
      status: existing?.status || 'Siap Dibagikan'
    };

    const idx = db.shu.findIndex(r => String(r.id) === String(record.id));
    if (idx >= 0) db.shu[idx] = { ...db.shu[idx], ...record };
    else db.shu.unshift(record);

    return { record, resolvedMemberId: item.resolvedMemberId };
  });

  if (sb && !usingDemo) {
    const payloadRows = computedRows.map(({ record, resolvedMemberId }) => ({
      id: record.id,
      fiscal_year: record.year,
      member_id: resolvedMemberId,
      member_name: record.memberName,
      total_savings: record.simpananTotal,
      total_loans: record.pinjamanTotal,
      jasa_modal: record.jasaModal,
      jasa_usaha: record.jasaUsaha,
      total_shu: record.total,
      status: record.status
    }));

    const { error } = await sb
      .from('shu_distributions')
      .upsert(payloadRows, { onConflict: 'id' });

    if (error) {
      toast('Gagal menyimpan SHU semua anggota ke Supabase: ' + error.message);
      return [];
    }
  }

  saveLocal();
  computedRows.forEach(({ record }) => {
    try {
      if (typeof pushRecordToEdgeSheets === 'function') {
        pushRecordToEdgeSheets('UPSERT', 'shu_distributions', record);
      }
    } catch (_) {}
  });

  try {
    if (typeof writeAudit === 'function') {
      writeAudit('Hitung SHU Semua Anggota', `Tahun ${year} (${computedRows.length} anggota)`);
    }
  } catch (_) {}

  if (typeof closeModal === 'function') closeModal();
  if (typeof render === 'function') render();
  toast(`SHU berhasil dihitung dan disimpan untuk ${computedRows.length} anggota (Tahun ${year}).`);
  return computedRows.map(x => x.record);
}
function getFinancialComputed() {
  const kasMasuk = db.cash.filter(c => c.type === 'Masuk').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const kasKeluar = db.cash.filter(c => c.type === 'Keluar').reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const kasBank = kasMasuk - kasKeluar;

  const piutangPinjaman = db.loans
    .filter(l => l.status === 'Disetujui')
    .reduce((a, l) => a + (Number(l.amount) || 0), 0);
  const totalAngsuranMasuk = db.payments.reduce((a, p) => a + (Number(p.amount) || 0), 0);
  const piutangBersih = Math.max(0, piutangPinjaman - totalAngsuranMasuk);

  const asetTetap = Number(db.settings.asetTetap) || 0;
  const totalAktiva = kasBank + piutangBersih + asetTetap;

  const simpananPokok = db.savings
    .filter(s => s.type === 'Simpanan Pokok' && kbiIsVerifiedStatus(s.status) && s.docProofType !== 'Bukti penarikan simpanan')
    .reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const simpananWajib = db.savings
    .filter(s => s.type === 'Simpanan Wajib' && kbiIsVerifiedStatus(s.status) && s.docProofType !== 'Bukti penarikan simpanan')
    .reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const simpananSukarela = db.savings
    .filter(s => s.type === 'Simpanan Sukarela' && kbiIsVerifiedStatus(s.status))
    .reduce((a, b) => {
      const val = Number(b.amount) || 0;
      return b.docProofType === 'Bukti penarikan simpanan' ? a - val : a + val;
    }, 0);

  const hutangLancar = Number(db.settings.hutangLancar) || 0;
  const totalKewajiban = simpananSukarela + hutangLancar;

  const pendapatanJasa = db.loans
    .filter(l => l.status === 'Disetujui')
    .reduce((a, l) => a + ((Number(l.amount) || 0) * ((Number(l.margin) || 0) / 100) * (Number(l.tenor) || 1)), 0);
  const pendapatanLain = db.cash
    .filter(c => c.type === 'Masuk' && !String(c.category || '').toLowerCase().includes('simpanan') && !String(c.category || '').toLowerCase().includes('angsuran'))
    .reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const totalPendapatan = pendapatanJasa + pendapatanLain;

  const bebanOperasional = db.cash
    .filter(c => c.type === 'Keluar' && !String(c.category || '').toLowerCase().includes('pencairan'))
    .reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const shuTahunBerjalan = totalPendapatan - bebanOperasional;

  const modalDisetor = Number(db.settings.modalDisetor) || 0;
  const cadanganUmum = Number(db.settings.cadanganUmum) || 0;
  const totalEkuitas = simpananPokok + simpananWajib + modalDisetor + cadanganUmum + shuTahunBerjalan;
  const totalPasiva = totalKewajiban + totalEkuitas;

  return {
    kasMasuk, kasKeluar, kasBank, piutangPinjaman, totalAngsuranMasuk, piutangBersih,
    asetTetap, totalAktiva, simpananPokok, simpananWajib, simpananSukarela,
    hutangLancar, totalKewajiban, pendapatanJasa, pendapatanLain, totalPendapatan,
    bebanOperasional, shuTahunBerjalan, modalDisetor, cadanganUmum, totalEkuitas, totalPasiva
  };
}

async function saveFinancialSnapshotToSupabase(reportType, payloadObj) {
  if (!sb || usingDemo) return;
  try {
    const yearVal = String(db.settings.year || '2026');
    const { data: existing } = await sb
      .from('financial_reports')
      .select('id')
      .eq('report_type', reportType)
      .eq('fiscal_year', yearVal)
      .maybeSingle();

    const row = {
      id: (existing && existing.id) ? existing.id : generateUuid(),
      report_type: reportType,
      fiscal_year: yearVal,
      title: reportType === 'neraca' ? `Neraca Keuangan Tahun ${yearVal}` : `Laporan PHU Tahun ${yearVal}`,
      payload: payloadObj,
      updated_at: new Date().toISOString()
    };
    await sb.from('financial_reports').upsert(row, { onConflict: 'id' });
  } catch (_) {}
}

function neraca() {
  const f = getFinancialComputed();
  saveFinancialSnapshotToSupabase('neraca', {
    kasBank: f.kasBank,
    piutangBersih: f.piutangBersih,
    asetTetap: f.asetTetap,
    totalAktiva: f.totalAktiva,
    simpananSukarela: f.simpananSukarela,
    hutangLancar: f.hutangLancar,
    totalKewajiban: f.totalKewajiban,
    simpananPokok: f.simpananPokok,
    simpananWajib: f.simpananWajib,
    modalDisetor: f.modalDisetor,
    cadanganUmum: f.cadanganUmum,
    shuTahunBerjalan: f.shuTahunBerjalan,
    totalEkuitas: f.totalEkuitas,
    totalPasiva: f.totalPasiva
  });
  return `
    <div class="section-head">
      <div>
        <h2>${t('navNeraca')}</h2>
        <p>${appLang === 'en' ? 'Cooperative Balance Sheet (Assets vs Liabilities & Equity)' : 'Posisi Aktiva (Harta) dan Pasiva (Kewajiban & Ekuitas) Koperasi Bumi Impact.'}</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn" onclick="printDocByKey('neraca')">🖨 Cetak / PDF</button>
        <button class="btn" onclick="exportDocCsv('neraca')">⬇ Ekspor CSV</button>
      </div>
    </div>
    <div class="fin-grid">
      <div class="fin-box">
        <div class="fin-box-head">${appLang === 'en' ? 'ASSETS (AKTIVA)' : 'AKTIVA (HARTA)'}</div>
        <div class="fin-row"><span>${appLang === 'en' ? 'Cash & Bank Balance' : 'Kas & Setara Bank'}</span><strong>${money(f.kasBank)}</strong></div>
        <div class="fin-row"><span>${appLang === 'en' ? 'Net Member Loan Receivables' : 'Piutang Pinjaman Anggota (Bersih)'}</span><strong>${money(f.piutangBersih)}</strong></div>
        <div class="fin-row"><span>${appLang === 'en' ? 'Fixed Assets' : 'Aktiva Tetap / Inventaris'}</span><strong>${money(f.asetTetap)}</strong></div>
        <div class="fin-row total-row"><span>${appLang === 'en' ? 'TOTAL ASSETS' : 'TOTAL AKTIVA'}</span><strong>${money(f.totalAktiva)}</strong></div>
      </div>
      <div class="fin-box">
        <div class="fin-box-head">${appLang === 'en' ? 'LIABILITIES & EQUITY (PASIVA)' : 'PASIVA (KEWAJIBAN & EKUITAS)'}</div>
        <div class="fin-row"><span>${appLang === 'en' ? 'Voluntary Savings (Liability)' : 'Simpanan Sukarela Anggota'}</span><strong>${money(f.simpananSukarela)}</strong></div>
        <div class="fin-row"><span>${appLang === 'en' ? 'Short-Term Liabilities' : 'Kewajiban / Hutang Jangka Pendek'}</span><strong>${money(f.hutangLancar)}</strong></div>
        <div class="fin-row sub-row"><span>${appLang === 'en' ? 'Principal Savings' : 'Simpanan Pokok'}</span><span>${money(f.simpananPokok)}</span></div>
        <div class="fin-row sub-row"><span>${appLang === 'en' ? 'Mandatory Savings' : 'Simpanan Wajib'}</span><span>${money(f.simpananWajib)}</span></div>
        <div class="fin-row sub-row"><span>${appLang === 'en' ? 'Current Year Net Surplus (SHU)' : 'SHU Tahun Berjalan'}</span><span>${money(f.shuTahunBerjalan)}</span></div>
        <div class="fin-row total-row"><span>${appLang === 'en' ? 'TOTAL LIABILITIES & EQUITY' : 'TOTAL PASIVA'}</span><strong>${money(f.totalPasiva)}</strong></div>
      </div>
    </div>
  `;
}

function phu() {
  const f = getFinancialComputed();
  saveFinancialSnapshotToSupabase('phu', {
    pendapatanJasa: f.pendapatanJasa,
    pendapatanLain: f.pendapatanLain,
    totalPendapatan: f.totalPendapatan,
    bebanOperasional: f.bebanOperasional,
    shuTahunBerjalan: f.shuTahunBerjalan
  });
  return `
    <div class="section-head">
      <div>
        <h2>${t('navPhu')}</h2>
        <p>${appLang === 'en' ? 'Statement of Operating Results (Perhitungan Hasil Usaha)' : 'Perhitungan Hasil Usaha (Pendapatan, Beban Operasional & Sisa Hasil Usaha Bersih).'}</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn" onclick="printDocByKey('phu')">🖨 Cetak / PDF</button>
        <button class="btn" onclick="exportDocCsv('phu')">⬇ Ekspor CSV</button>
      </div>
    </div>
    <div class="panel">
      <div class="fin-box">
        <div class="fin-box-head">${appLang === 'en' ? 'OPERATING RESULT STATEMENT (PHU)' : 'PERHITUNGAN HASIL USAHA (PHU)'}</div>
        <div class="fin-row"><span>${appLang === 'en' ? 'Loan Service Revenue' : 'Pendapatan Jasa / Margin Pinjaman'}</span><strong>${money(f.pendapatanJasa)}</strong></div>
        <div class="fin-row"><span>${appLang === 'en' ? 'Other Operating Revenue' : 'Pendapatan Lain-lain / Usaha'}</span><strong>${money(f.pendapatanLain)}</strong></div>
        <div class="fin-row"><span><b>${appLang === 'en' ? 'Total Revenue' : 'Total Pendapatan'}</b></span><strong>${money(f.totalPendapatan)}</strong></div>
        <div class="fin-row"><span>${appLang === 'en' ? 'Operating & Administrative Expenses' : 'Beban Operasional & Administrasi'}</span><strong>-${money(f.bebanOperasional)}</strong></div>
        <div class="fin-row total-row"><span>${appLang === 'en' ? 'NET SURPLUS (SHU)' : 'SISA HASIL USAHA (SHU BERSIH)'}</span><strong>${money(f.shuTahunBerjalan)}</strong></div>
      </div>
    </div>
  `;
}

const REPORT_CATALOG = [
  { key: 'all', title: 'Laporan Rekapitulasi Lengkap', badge: 'REKAP', desc: 'Ringkasan anggota, simpanan, pinjaman, angsuran, kas, dan SHU.' },
  { key: 'members', title: 'Laporan Data Anggota', badge: 'ANGGOTA', desc: 'Daftar lengkap anggota koperasi, NIK, kontak, dan status keanggotaan.' },
  { key: 'savings', title: 'Laporan Simpanan Anggota', badge: 'SIMPANAN', desc: 'Rincian setoran simpanan pokok, wajib, dan sukarela anggota.' },
  { key: 'loans', title: 'Laporan Pinjaman Anggota', badge: 'PINJAMAN', desc: 'Daftar pengajuan, pencairan, tenor, margin, dan status pinjaman.' },
  { key: 'installments', title: 'Laporan Pembayaran Angsuran', badge: 'ANGSURAN', desc: 'Riwayat cicilan pinjaman per angsuran ke-, metode, dan nominal.' },
  { key: 'cash', title: 'Laporan Kas & Akuntansi', badge: 'KAS', desc: 'Mutasi kas masuk dan kas keluar beserta kategori dan uraian.' },
  { key: 'shu', title: 'Laporan Pembagian SHU', badge: 'SHU', desc: 'Distribusi Sisa Hasil Usaha anggota berdasarkan jasa modal & usaha.' },
  { key: 'neraca', title: 'Neraca Keuangan Koperasi', badge: 'NERACA', desc: 'Posisi Aktiva dan Pasiva (Kewajiban & Ekuitas) koperasi.' },
  { key: 'phu', title: 'Laporan PHU (Hasil Usaha)', badge: 'PHU', desc: 'Perhitungan pendapatan, beban operasional, dan SHU bersih.' }
];

function getReportDataset(key) {
  const f = getFinancialComputed();
  switch (key) {
    case 'members':
      return {
        title: 'LAPORAN DATA ANGGOTA KOPERASI',
        subtitle: 'Daftar Keanggotaan Aktif & Terdaftar',
        summaries: [
          { label: 'Total Anggota', value: String(db.members.length) },
          { label: 'Anggota Aktif', value: String(db.members.filter(m => m.status === 'Aktif').length) },
          { label: 'Tahun Buku', value: db.settings.year || '2026' }
        ],
        headers: ['No. Anggota', 'Nama Anggota', 'NIK', 'No. HP', 'Tgl Gabung', 'Status'],
        rows: db.members.map(m => [m.no, m.name, m.nik || '-', m.phone || '-', m.joinDate || '-', m.status]),
        csvRows: db.members.map(m => ({ No_Anggota: m.no, Nama: m.name, NIK: m.nik, No_HP: m.phone, Alamat: m.address, Tgl_Gabung: m.joinDate, Status: m.status }))
      };
    case 'savings':
      return {
        title: 'LAPORAN SIMPANAN ANGGOTA',
        subtitle: 'Rekapitulasi Simpanan Pokok, Wajib & Sukarela',
        summaries: [
          { label: 'Simpanan Pokok', value: money(f.simpananPokok) },
          { label: 'Simpanan Wajib', value: money(f.simpananWajib) },
          { label: 'Simpanan Sukarela', value: money(f.simpananSukarela) }
        ],
        headers: ['Tanggal', 'Nama Anggota', 'Jenis Simpanan', 'Keterangan', 'Nominal', 'Status'],
        rows: db.savings.map(s => [s.date, s.memberName, s.type, s.note || '-', money(s.amount), s.status || 'Terverifikasi']),
        csvRows: db.savings.map(s => ({ Tanggal: s.date, Anggota: s.memberName, Jenis: s.type, Nominal: s.amount, Keterangan: s.note, Status: s.status }))
      };
    case 'loans':
      return {
        title: 'LAPORAN PINJAMAN ANGGOTA',
        subtitle: 'Daftar Pinjaman & Status Persetujuan',
        summaries: [
          { label: 'Jumlah Pinjaman', value: String(db.loans.length) },
          { label: 'Pokok Disetujui', value: money(f.piutangPinjaman) },
          { label: 'Sisa Piutang', value: money(f.piutangBersih) }
        ],
        headers: ['Kode', 'Tanggal', 'Nama Anggota', 'Pokok', 'Tenor', 'Status'],
        rows: db.loans.map(l => [l.code, l.date, l.memberName, money(l.amount), `${l.tenor} bln`, l.status]),
        csvRows: db.loans.map(l => ({ Kode: l.code, Tanggal: l.date, Anggota: l.memberName, Pokok: l.amount, Tenor_Bulan: l.tenor, Margin_Persen: l.margin, Status: l.status }))
      };
    case 'installments':
      return {
        title: 'LAPORAN PEMBAYARAN ANGSURAN',
        subtitle: 'Riwayat Angsuran Pinjaman Anggota',
        summaries: [
          { label: 'Jumlah Transaksi', value: String(db.payments.length) },
          { label: 'Total Angsuran', value: money(f.totalAngsuranMasuk) },
          { label: 'Sisa Piutang', value: money(f.piutangBersih) }
        ],
        headers: ['Tanggal', 'Kode Pinjaman', 'Nama Anggota', 'Angsuran Ke', 'Metode', 'Nominal'],
        rows: db.payments.map(p => [p.date, p.loanCode, p.memberName, `Ke-${p.ke}`, p.method, money(p.amount)]),
        csvRows: db.payments.map(p => ({ Tanggal: p.date, Kode_Pinjaman: p.loanCode, Anggota: p.memberName, Ke: p.ke, Metode: p.method, Nominal: p.amount }))
      };
    case 'cash':
      return {
        title: 'LAPORAN KAS & AKUNTANSI',
        subtitle: 'Mutasi Kas Masuk & Kas Keluar',
        summaries: [
          { label: 'Total Kas Masuk', value: money(f.kasMasuk) },
          { label: 'Total Kas Keluar', value: money(f.kasKeluar) },
          { label: 'Saldo Kas Bersih', value: money(f.kasBank) }
        ],
        headers: ['Tanggal', 'Jenis', 'Kategori', 'Uraian', 'Nominal'],
        rows: db.cash.map(c => [c.date, c.type, c.category, c.desc, money(c.amount)]),
        csvRows: db.cash.map(c => ({ Tanggal: c.date, Jenis: c.type, Kategori: c.category, Uraian: c.desc, Nominal: c.amount }))
      };
    case 'shu':
      return {
        title: 'LAPORAN PEMBAGIAN SHU ANGGOTA',
        subtitle: `Tahun Buku ${db.shuConfig.year || db.settings.year}`,
        summaries: [
          { label: 'Penerima SHU', value: String(db.shu.length) },
          { label: 'Total SHU', value: money(db.shu.reduce((a, b) => a + (Number(b.total) || 0), 0)) },
          { label: 'Tahun Buku', value: db.shuConfig.year || '2026' }
        ],
        headers: ['Tahun', 'Nama Anggota', 'Jasa Modal', 'Jasa Usaha', 'Total SHU', 'Status'],
        rows: db.shu.map(s => [s.year, s.memberName, money(s.jasaModal), money(s.jasaUsaha), money(s.total), s.status]),
        csvRows: db.shu.map(s => ({ Tahun: s.year, Anggota: s.memberName, Jasa_Modal: s.jasaModal, Jasa_Usaha: s.jasaUsaha, Total_SHU: s.total, Status: s.status }))
      };
    case 'neraca':
      return {
        title: 'NERACA KEUANGAN KOPERASI',
        subtitle: `Posisi Keuangan Tahun Buku ${db.settings.year || '2026'}`,
        summaries: [
          { label: 'Total Aktiva', value: money(f.totalAktiva) },
          { label: 'Total Kewajiban', value: money(f.totalKewajiban) },
          { label: 'Total Pasiva', value: money(f.totalPasiva) }
        ],
        headers: ['Pos Akun', 'Keterangan', 'Nilai (Rp)'],
        rows: [
          ['Aktiva', 'Kas & Setara Bank', money(f.kasBank)],
          ['Aktiva', 'Piutang Pinjaman Anggota (Bersih)', money(f.piutangBersih)],
          ['Aktiva', 'Aktiva Tetap / Inventaris', money(f.asetTetap)],
          ['Kewajiban', 'Simpanan Sukarela Anggota', money(f.simpananSukarela)],
          ['Kewajiban', 'Kewajiban / Hutang Jangka Pendek', money(f.hutangLancar)],
          ['Ekuitas', 'Simpanan Pokok & Wajib + SHU Berjalan', money(f.totalEkuitas)]
        ],
        csvRows: [
          { Pos: 'Aktiva', Akun: 'Kas & Setara Bank', Nilai: f.kasBank },
          { Pos: 'Aktiva', Akun: 'Piutang Pinjaman Bersih', Nilai: f.piutangBersih },
          { Pos: 'Aktiva', Akun: 'Aktiva Tetap', Nilai: f.asetTetap },
          { Pos: 'Pasiva', Akun: 'Total Kewajiban', Nilai: f.totalKewajiban },
          { Pos: 'Pasiva', Akun: 'Total Ekuitas', Nilai: f.totalEkuitas }
        ]
      };
    case 'phu':
      return {
        title: 'LAPORAN PERHITUNGAN HASIL USAHA (PHU)',
        subtitle: `Periode Tahun Buku ${db.settings.year || '2026'}`,
        summaries: [
          { label: 'Total Pendapatan', value: money(f.totalPendapatan) },
          { label: 'Beban Operasional', value: money(f.bebanOperasional) },
          { label: 'SHU Bersih', value: money(f.shuTahunBerjalan) }
        ],
        headers: ['Uraian Akun', 'Kategori', 'Nilai (Rp)'],
        rows: [
          ['Pendapatan Jasa Pinjaman', 'Pendapatan', money(f.pendapatanJasa)],
          ['Pendapatan Lain-lain', 'Pendapatan', money(f.pendapatanLain)],
          ['Beban Operasional & Administrasi', 'Beban', money(f.bebanOperasional)],
          ['Sisa Hasil Usaha (SHU Bersih)', 'Hasil Usaha', money(f.shuTahunBerjalan)]
        ],
        csvRows: [
          { Akun: 'Pendapatan Jasa Pinjaman', Nilai: f.pendapatanJasa },
          { Akun: 'Pendapatan Lain-lain', Nilai: f.pendapatanLain },
          { Akun: 'Beban Operasional', Nilai: f.bebanOperasional },
          { Akun: 'SHU Bersih', Nilai: f.shuTahunBerjalan }
        ]
      };
    default:
      return {
        title: 'LAPORAN REKAPITULASI KOPERASI',
        subtitle: `Ringkasan Tata Kelola & Keuangan Tahun Buku ${db.settings.year || '2026'}`,
        summaries: [
          { label: 'Total Simpanan', value: money(f.simpananPokok + f.simpananWajib + f.simpananSukarela) },
          { label: 'Saldo Kas Bersih', value: money(f.kasBank) },
          { label: 'SHU Tahun Berjalan', value: money(f.shuTahunBerjalan) }
        ],
        headers: ['Komponen Utama', 'Jumlah / Nilai', 'Keterangan'],
        rows: [
          ['Anggota Terdaftar', `${db.members.length} orang`, `${db.members.filter(m => m.status === 'Aktif').length} anggota aktif`],
          ['Simpanan Pokok & Wajib', money(f.simpananPokok + f.simpananWajib), 'Modal ekuitas anggota'],
          ['Simpanan Sukarela', money(f.simpananSukarela), 'Simpanan anggota'],
          ['Pinjaman Disetujui', money(f.piutangPinjaman), `Angsuran masuk: ${money(f.totalAngsuranMasuk)}`],
          ['Kas Masuk / Kas Keluar', `${money(f.kasMasuk)} / ${money(f.kasKeluar)}`, `Saldo kas: ${money(f.kasBank)}`]
        ],
        csvRows: [
          { Komponen: 'Anggota Terdaftar', Nilai: db.members.length },
          { Komponen: 'Simpanan Pokok', Nilai: f.simpananPokok },
          { Komponen: 'Simpanan Wajib', Nilai: f.simpananWajib },
          { Komponen: 'Simpanan Sukarela', Nilai: f.simpananSukarela },
          { Komponen: 'Saldo Kas Bersih', Nilai: f.kasBank },
          { Komponen: 'SHU Tahun Berjalan', Nilai: f.shuTahunBerjalan }
        ]
      };
  }
}

function buildPrintableSheetHTML(key) {
  const ds = getReportDataset(key);
  const s = db.settings || {};
  return `
    <div class="doc-sheet" id="printableDocSheet">
      <div class="doc-letterhead">
        <div style="display:flex;align-items:center;gap:12px">
          <div class="doc-logo-box">${LOGO_SVG}</div>
          <div class="doc-org-info">
            <div class="doc-org-tag">DOKUMEN RESMI KOPERASI</div>
            <h4>${escapeHtml(s.name || 'KOPERASI BUMI IMPACT')}</h4>
            <p>${escapeHtml(s.address || '')}<br>Email: ${escapeHtml(s.email || '-')} • Telp: ${escapeHtml(s.phone || '-')}</p>
          </div>
        </div>
        <div class="doc-meta-box">
          <div><b>Tahun Buku:</b> ${escapeHtml(s.year || '2026')}</div>
          <div><b>Tanggal Cetak:</b> ${today()}</div>
          <div><b>Dicetak Oleh:</b> ${escapeHtml(getActiveUser().fullName)}</div>
        </div>
      </div>

      <div class="doc-title-bar">
        <h2>${escapeHtml(ds.title)}</h2>
        <p>${escapeHtml(ds.subtitle)}</p>
      </div>

      <div class="doc-summary-row">
        ${ds.summaries.map(box => `<div class="doc-sum-box"><small>${escapeHtml(box.label)}</small><strong>${escapeHtml(box.value)}</strong></div>`).join('')}
      </div>

      <table class="doc-table">
        <thead><tr>${ds.headers.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
        <tbody>
          ${ds.rows.length ? ds.rows.map(r => `<tr>${r.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${ds.headers.length}" style="text-align:center;color:#6d6988">Belum ada data tercatat.</td></tr>`}
        </tbody>
      </table>

      <div class="doc-sign-grid">
        <div><div>Mengetahui,</div><div class="doc-sign-line">${escapeHtml(s.ketuaName || 'Ketua Koperasi')}</div></div>
        <div><div>Diperiksa oleh,</div><div class="doc-sign-line">${escapeHtml(s.sekretarisName || 'Sekretaris Koperasi')}</div></div>
        <div><div>Disusun oleh,</div><div class="doc-sign-line">${escapeHtml(s.bendaharaName || 'Bendahara Koperasi')}</div></div>
      </div>
    </div>
  `;
}

function printDocByKey(key) {
  const html = buildPrintableSheetHTML(key);
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) {
    toast('Izinkan pop-up browser untuk mencetak atau menyimpan PDF.');
    return;
  }
  win.document.write(`
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <title>Cetak Dokumen Koperasi</title>
      <style>
        body{font-family:Inter,Arial,sans-serif;margin:20px;color:#1b1830}
        .doc-letterhead{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;padding-bottom:14px;border-bottom:2px solid #6d28d9;margin-bottom:16px}
        .doc-logo-box{width:48px;height:48px;border-radius:12px;overflow:hidden;flex-shrink:0}
        .doc-logo-box svg{width:100%;height:100%}
        .doc-org-tag{font-size:9.5px;font-weight:800;color:#6d28d9;letter-spacing:.1em}
        .doc-org-info h4{margin:2px 0 4px;font-size:16px}
        .doc-org-info p{margin:0;font-size:11px;color:#555}
        .doc-meta-box{font-size:11px;text-align:right;background:#faf8ff;border:1px solid #e5e0f5;border-radius:10px;padding:8px 12px}
        .doc-title-bar{text-align:center;margin:12px 0 16px;padding:10px;background:#f8f6ff;border-radius:10px}
        .doc-title-bar h2{margin:0;font-size:15px}
        .doc-title-bar p{margin:4px 0 0;font-size:11px;color:#555}
        .doc-summary-row{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px}
        .doc-sum-box{border:1px solid #e5e0f5;border-radius:10px;padding:8px 12px;background:#faf8ff}
        .doc-sum-box small{display:block;font-size:9px;color:#666;text-transform:uppercase}
        .doc-sum-box strong{display:block;font-size:13px;color:#5b21b6;margin-top:2px}
        .doc-table{width:100%;border-collapse:collapse;font-size:11px;margin-bottom:20px}
        .doc-table th{background:#6d28d9;color:#fff;padding:8px 10px;text-align:left;border:1px solid #6d28d9}
        .doc-table td{padding:7px 10px;border:1px solid #e5e0f5}
        .doc-sign-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:24px;text-align:center;font-size:11px}
        .doc-sign-line{margin-top:46px;border-top:1px solid #444;padding-top:5px;font-weight:700}
        @media print{body{margin:0}}
      </style>
    </head>
    <body>${html}</body>
    </html>
  `);
  win.document.close();
  setTimeout(() => { win.focus(); win.print(); }, 250);
}

function exportDocCsv(key) {
  const ds = getReportDataset(key);
  const rows = ds.csvRows && ds.csvRows.length ? ds.csvRows : [{ Info: 'Tidak ada data' }];
  const headers = Object.keys(rows[0]);
  const csvLines = [
    headers.join(','),
    ...rows.map(r => headers.map(h => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(','))
  ];
  const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `laporan_${key}_${today()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`CSV laporan ${key} berhasil diunduh.`);
}

function exportAllReportsCsv() {
  ['members', 'savings', 'loans', 'installments', 'cash', 'shu'].forEach((k, idx) => {
    setTimeout(() => exportDocCsv(k), idx * 180);
  });
}

function reports() {
  const activeItem = REPORT_CATALOG.find(r => r.key === previewDocKey) || REPORT_CATALOG[0];
  return `
    <div class="section-head">
      <div>
        <h2>${t('navReports')}</h2>
        <p>${appLang === 'en' ? 'Select a report card to preview official layout, print/save PDF, or export CSV.' : 'Pilih kartu laporan untuk pratinjau dokumen resmi, cetak/simpan PDF, atau ekspor CSV.'}</p>
      </div>
      <div class="rep-top-actions">
        <button class="btn" onclick="exportAllReportsCsv()">⬇ Ekspor Semua CSV</button>
        <button class="btn primary" onclick="printDocByKey('${previewDocKey}')">🖨 Cetak / Simpan PDF</button>
      </div>
    </div>

    <div class="rep-grid">
      ${REPORT_CATALOG.map(rc => `
        <div class="rep-card ${rc.key === previewDocKey ? 'active-preview' : ''}" onclick="previewDocKey='${rc.key}';render()">
          <div>
            <div class="rep-top"><b>${escapeHtml(rc.title)}</b><span class="rep-badge">${rc.badge}</span></div>
            <p style="margin-top:6px">${escapeHtml(rc.desc)}</p>
          </div>
          <div class="rep-actions">
            <button type="button" class="tiny ${rc.key === previewDocKey ? 'primary' : ''}" onclick="event.stopPropagation();previewDocKey='${rc.key}';render()">👁 Pratinjau</button>
            <button type="button" class="tiny" onclick="event.stopPropagation();printDocByKey('${rc.key}')">🖨 PDF</button>
            <button type="button" class="tiny" onclick="event.stopPropagation();exportDocCsv('${rc.key}')">⬇ CSV</button>
          </div>
        </div>
      `).join('')}
    </div>

    <div class="doc-preview-shell">
      <div class="doc-preview-toolbar">
        <div class="doc-preview-meta">
          <b>Pratinjau: ${escapeHtml(activeItem.title)}</b>
          <span>(${activeItem.badge})</span>
        </div>
        <div class="doc-preview-btns">
          <button type="button" class="btn" onclick="exportDocCsv('${previewDocKey}')">⬇ Unduh CSV</button>
          <button type="button" class="btn primary" onclick="printDocByKey('${previewDocKey}')">🖨 Cetak / Simpan PDF</button>
        </div>
      </div>
      <div class="doc-preview-stage">
        ${buildPrintableSheetHTML(previewDocKey)}
      </div>
    </div>
  `;
}

function approvals() {
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  const rows = isMember
    ? db.approvals.filter(a => normKey(a.applicant) === normKey(u.fullName))
    : db.approvals;

  return `
    <div class="section-head">
      <div>
        <h2>${t('navApprovals')}</h2>
        <p>${appLang === 'en' ? 'Approval authority is restricted to the Chairperson (Ketua).' : 'Persetujuan pengajuan anggota & keuangan hanya dilakukan oleh Ketua Koperasi.'}</p>
      </div>
    </div>
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>${t('lblDate')}</th><th>${appLang === 'en' ? 'Category' : 'Kategori'}</th><th>${appLang === 'en' ? 'Request Type' : 'Jenis Pengajuan'}</th><th>${appLang === 'en' ? 'Applicant' : 'Pemohon'}</th><th>${t('lblAmount')}</th><th>${appLang === 'en' ? 'Photo Proof' : 'Bukti Foto'}</th><th>${t('lblNote')}</th><th>${t('lblStatus')}</th>${!isMember ? `<th>${t('lblAction')}</th>` : ''}</tr></thead>
          <tbody>
            ${rows.length ? rows.map(a => `<tr>
              <td>${escapeHtml(a.date)}</td>
              <td>${escapeHtml(a.category)}</td>
              <td><b>${escapeHtml(a.type)}</b></td>
              <td><b>${escapeHtml(a.applicant)}</b></td>
              <td>${a.amount ? money(a.amount) : '-'}</td>
              <td>${renderPhotoBadgeButton('Approval - ' + (a.applicant || ''), a.photos)}</td>
              <td>${escapeHtml(a.note)}</td>
              <td><span class="status ${a.status==='Disetujui'?'':(a.status==='Ditolak'?'bad':'wait')}">${escapeHtml(a.status)}</span></td>
              ${!isMember ? `<td><div class="actions">
                ${canApproveItem(a) && a.status === 'Menunggu' ? `<button class="tiny" onclick="decideApproval('${a.id}','Disetujui')">${appLang === 'en' ? 'Approve' : 'Setujui'}</button><button class="tiny" onclick="decideApproval('${a.id}','Ditolak')">${appLang === 'en' ? 'Reject' : 'Tolak'}</button>` : `<span class="sub">${escapeHtml(a.decidedBy || '-')}</span>`}
              </div></td>` : ''}
            </tr>`).join('') : `<tr><td colspan="9" class="empty">${appLang === 'en' ? 'No approval items.' : 'Belum ada data pengajuan.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function decideApproval(id, decision) {
  if (!canApprove()) return toast('Persetujuan hanya dapat dilakukan oleh Ketua Koperasi.');
  const ap = db.approvals.find(x => x.id === id);
  if (!ap) return;
  const actor = getActiveUser().fullName;
  ap.status = decision;
  ap.decidedBy = actor;

  if (ap.type === 'Pengajuan Pinjaman' && ap.refId) {
    const loan = db.loans.find(l => l.id === ap.refId);
    if (loan) {
      loan.status = decision;
      if (sb && !usingDemo && isValidUuid(loan.id)) {
        try { await sb.from('loans').update({ status: decision }).eq('id', loan.id); } catch (_) {}
      }
      if (decision === 'Disetujui') {
        const cashObj = {
          id: generateUuid(),
          date: today(),
          type: 'Keluar',
          category: 'Pencairan Pinjaman',
          docProofType: 'Bukti pencairan pinjaman',
          desc: `Pencairan pinjaman ${loan.code} - ${loan.memberName}`,
          amount: Number(loan.amount) || 0,
          photos: Array.isArray(loan.photos) ? loan.photos.slice(0, 3) : []
        };
        db.cash.unshift(cashObj);
        if (sb && !usingDemo) {
          try {
            await sb.from('cash_transactions').insert({
              id: cashObj.id,
              transaction_date: cashObj.date,
              direction: cashObj.type,
              category: cashObj.category,
              description: cashObj.desc,
              amount: cashObj.amount
            });
          } catch (_) {}
        }
        pushRecordToEdgeSheets('INSERT', 'cash_transactions', cashObj);
      }
      pushRecordToEdgeSheets('UPDATE', 'loans', loan);
    }
  }

  if (ap.type === 'Pendaftaran Anggota Baru' && decision === 'Disetujui' && ap.metaMember) {
    const newMem = {
      id: generateUuid(),
      no: 'AGT-00' + (db.members.length + 1),
      name: ap.metaMember.name,
      nik: ap.metaMember.nik || '-',
      phone: ap.metaMember.phone || '-',
      address: ap.metaMember.address || '-',
      joinDate: today(),
      status: 'Aktif',
      role: 'Anggota'
    };
    db.members.unshift(newMem);
    if (sb && !usingDemo) {
      try {
        await sb.from('members').insert({
          id: newMem.id,
          member_number: newMem.no,
          full_name: newMem.name,
          nik: newMem.nik,
          phone: newMem.phone,
          address: newMem.address,
          joined_at: newMem.joinDate,
          status: newMem.status
        });
      } catch (_) {}
    }
    pushRecordToEdgeSheets('INSERT', 'members', newMem);
  }

  if (sb && !usingDemo && isValidUuid(ap.id)) {
    try { await sb.from('approvals').update({ status: decision, decided_by: actor }).eq('id', ap.id); } catch (_) {}
  }

  saveLocal();
  await publishCrossDeviceNotification({
    id: generateUuid(),
    type: 'approval_decision',
    title: `${ap.type} (${decision})`,
    message: `Pengajuan ${ap.applicant} telah ${decision.toLowerCase()} oleh ${actor}.`,
    targetRole: 'ALL',
    recipientName: ap.applicant,
    refId: ap.id
  });
  pushRecordToEdgeSheets('UPDATE', 'approvals', ap);
  writeAudit(decision + ' Pengajuan', `${ap.type} — ${ap.applicant} oleh ${actor}`);
  render();
  toast(`Pengajuan ${decision}.`);
}

function dedupeDocumentsList(docs) {
  const seen = new Set();
  const out = [];
  (Array.isArray(docs) ? docs : []).forEach(d => {
    if (!d) return;
    const key = d.refId
      ? `ref:${String(d.refId)}`
      : `id:${String(d.id || '')}|title:${normKey(d.title)}|date:${String(d.date || '')}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(d);
  });
  return out;
}

function documents() {
  const u = getActiveUser();
  const isMember = u.role === 'Anggota';
  const canManageDocs = hasPerm('documents', ['Kelola Penuh', 'Kelola']);
  const dedupedDocs = dedupeDocumentsList(db.documents || []);
  const rows = isMember
    ? dedupedDocs.filter(d => normKey(d.owner) === normKey(u.fullName))
    : dedupedDocs;

  return `
    <div class="section-head">
      <div>
        <h2>${isMember ? (appLang === 'en' ? 'My Documents & Photo Proofs' : 'Dokumen & Bukti Foto Saya') : t('navDocuments')}</h2>
        <p>${appLang === 'en' ? 'Archive of letters, certificates, and photo proofs (1–3 photos per document).' : 'Arsip surat resmi, berita acara, dan lampiran bukti foto (1–3 foto per dokumen).'}</p>
      </div>
      ${canManageDocs ? `<button class="btn primary" onclick="documentModal()">${appLang === 'en' ? '+ Add Document & Photo' : '+ Tambah Dokumen & Foto'}</button>` : ''}
    </div>
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>${appLang === 'en' ? 'Doc No.' : 'No. Dokumen'}</th><th>${t('lblDate')}</th><th>${appLang === 'en' ? 'Document Title' : 'Judul Dokumen'}</th><th>${appLang === 'en' ? 'Proof Type' : 'Jenis Bukti'}</th><th>${appLang === 'en' ? 'Owner / Member' : 'Pemilik / Anggota'}</th><th>${appLang === 'en' ? 'Photo Proof' : 'Bukti Foto'}</th><th>${t('lblStatus')}</th>${canManageDocs ? `<th>${t('lblAction')}</th>` : ''}</tr></thead>
          <tbody>
            ${rows.length ? rows.map(d => `<tr>
              <td><b>${escapeHtml(d.number)}</b></td>
              <td>${escapeHtml(d.date)}</td>
              <td><b>${escapeHtml(d.title)}</b></td>
              <td>${escapeHtml(d.docProofType || d.title || '-')}</td>
              <td>${escapeHtml(d.owner || '-')}</td>
              <td>${renderPhotoBadgeButton(d.title || 'Dokumen', d.photos)}</td>
              <td><span class="status">${escapeHtml(d.status || 'Terlampir')}</span></td>
              ${canManageDocs ? `<td><button class="tiny" onclick="deleteDoc('${d.id}')">${appLang === 'en' ? 'Delete' : 'Hapus'}</button></td>` : ''}
            </tr>`).join('') : `<tr><td colspan="8" class="empty">${appLang === 'en' ? 'No documents archived yet.' : 'Belum ada dokumen atau bukti foto.'}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function documentModal() {
  resetPendingPhotos([]);
  openModal(appLang === 'en' ? 'Add Document & Photo Proof' : 'Tambah Dokumen & Bukti Foto', `
    <div class="form-grid">
      <div class="field"><label>${appLang === 'en' ? 'Document No.' : 'Nomor Dokumen'}</label><input id="dNum" value="SK-${String((db.documents||[]).length + 1).padStart(3, '0')}/KBI/${today().slice(0, 4)}"></div>
      <div class="field"><label>${t('lblDate')}</label><input id="dDate" type="date" value="${today()}"></div>
      <div class="field"><label>${appLang === 'en' ? 'Document Title' : 'Judul Dokumen'}</label><input id="dTitle" placeholder="Contoh: Surat Keputusan / Bukti Setoran"></div>
      <div class="field"><label>${appLang === 'en' ? 'Proof Type' : 'Jenis Bukti'}</label>
        <select id="dProofType">
          ${ALL_PHOTO_DOC_TYPES.map(tp => `<option value="${tp}">${tp}</option>`).join('')}
        </select>
      </div>
      <div class="field full"><label>${appLang === 'en' ? 'Owner / Related Member' : 'Pemilik / Anggota Terkait'}</label><input id="dOwner" value="${escapeHtml(db.members[0]?.name || 'Umum / Organisasi')}"></div>
      ${buildPhotoUploadFieldHTML('Lampiran Bukti Foto Dokumen')}
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${appLang === 'en' ? 'Cancel' : 'Batal'}</button>
      <button class="btn primary" onclick="saveDocument()">${appLang === 'en' ? 'Save Document' : 'Simpan Dokumen'}</button>
    </div>
  `);
  renderPendingPhotoThumbs();
}

async function saveDocument() {
  const number = document.getElementById('dNum').value.trim() || ('DOC-' + Date.now());
  const date = document.getElementById('dDate').value || today();
  const title = document.getElementById('dTitle').value.trim();
  const docProofType = document.getElementById('dProofType').value;
  const owner = document.getElementById('dOwner').value.trim() || 'Umum / Organisasi';
  if (!title) return toast('Judul dokumen wajib diisi.');
  if (!validatePhotoProofCount()) return;

  const photos = [...window._pendingPhotoProofs];
  const docObj = {
    id: generateUuid(),
    refId: '',
    number,
    date,
    title,
    docProofType,
    owner,
    category: 'Dokumen',
    photos,
    status: 'Terlampir'
  };
  db.documents.unshift(docObj);
  saveLocal();

  if (sb && !usingDemo) {
    try {
      await sb.from('documents').upsert({
        id: docObj.id,
        doc_number: docObj.number,
        number: docObj.number,
        doc_date: docObj.date,
        date: docObj.date,
        title: docObj.title,
        owner: docObj.owner,
        member_name: docObj.owner,
        category: docObj.category,
        doc_proof_type: docObj.docProofType,
        photos: docObj.photos,
        status: docObj.status
      }, { onConflict: 'id' });
    } catch (_) {}
  }

  pushRecordToEdgeSheets('INSERT', 'documents', docObj);
  writeAudit('Tambah Dokumen', `${number} • ${title} [${photos.length} foto]`);
  resetPendingPhotos([]);
  closeModal();
  render();
  toast('Dokumen & bukti foto berhasil disimpan.');
}

async function deleteDoc(id) {
  db.documents = db.documents.filter(x => x.id !== id);
  saveLocal();
  if (sb && !usingDemo) { try { await sb.from('documents').delete().eq('id', id); } catch (_) {} }
  pushRecordToEdgeSheets('DELETE', 'documents', { id });
  render();
  toast('Dokumen dihapus.');
}

function selectDashRoleTab(roleName) {
  selectedDashRoleTab = normalizeRole(roleName);
  render();
}

function saveRoleDashboardConfig() {
  const r = normalizeRole(selectedDashRoleTab);
  const cfg = {
    eyebrow: (document.getElementById('rdEyebrow')?.value || '').trim(),
    eyebrowEn: (document.getElementById('rdEyebrowEn')?.value || '').trim(),
    title: (document.getElementById('rdTitle')?.value || '').trim() || 'Selamat datang, {name}',
    titleEn: (document.getElementById('rdTitleEn')?.value || '').trim() || 'Welcome, {name}',
    subtitle: (document.getElementById('rdSubtitle')?.value || '').trim(),
    subtitleEn: (document.getElementById('rdSubtitleEn')?.value || '').trim(),
    bannerColor: document.getElementById('rdBannerColor')?.value || DEFAULT_DASHBOARD_CONFIGS[r]?.bannerColor,
    showWelcome: Boolean(document.getElementById('rdShowWelcome')?.checked),
    showTotalUsers: Boolean(document.getElementById('rdShowTotalUsers')?.checked),
    showActiveMembers: Boolean(document.getElementById('rdShowActiveMembers')?.checked),
    showTotalSavings: Boolean(document.getElementById('rdShowTotalSavings')?.checked),
    showCashBalance: Boolean(document.getElementById('rdShowCashBalance')?.checked),
    showQuickActions: Boolean(document.getElementById('rdShowQuickActions')?.checked),
    showCashChart: Boolean(document.getElementById('rdShowCashChart')?.checked),
    showRoleDist: Boolean(document.getElementById('rdShowRoleDist')?.checked)
  };
  db.roleDashboardConfigs = db.roleDashboardConfigs || {};
  db.roleDashboardConfigs[r] = cfg;
  saveLocal();
  writeAudit('Atur Dashboard Role', `Memperbarui tampilan dashboard role ${r}`);
  render();
  toast(`Pengaturan dashboard untuk role ${r} disimpan!`);
}

function resetRoleDashboardConfig() {
  const r = normalizeRole(selectedDashRoleTab);
  const def = DEFAULT_DASHBOARD_CONFIGS[r] || DEFAULT_DASHBOARD_CONFIGS['Anggota'];
  db.roleDashboardConfigs = db.roleDashboardConfigs || {};
  db.roleDashboardConfigs[r] = JSON.parse(JSON.stringify(def));
  saveLocal();
  render();
  toast(`Tampilan dashboard role ${r} dikembalikan ke standar.`);
}

async function saveCooperativeSettings() {
  db.settings.name = (document.getElementById('cfgName')?.value || '').trim() || db.settings.name;
  db.settings.year = (document.getElementById('cfgYear')?.value || '').trim() || db.settings.year;
  db.settings.email = (document.getElementById('cfgEmail')?.value || '').trim();
  db.settings.phone = (document.getElementById('cfgPhone')?.value || '').trim();
  db.settings.address = (document.getElementById('cfgAddress')?.value || '').trim();
  db.settings.ketuaName = (document.getElementById('cfgKetua')?.value || '').trim();
  db.settings.bendaharaName = (document.getElementById('cfgBendahara')?.value || '').trim();
  db.settings.sekretarisName = (document.getElementById('cfgSekretaris')?.value || '').trim();
  db.settings.asetTetap = Number(document.getElementById('cfgAsetTetap')?.value) || 0;
  db.settings.hutangLancar = Number(document.getElementById('cfgHutangLancar')?.value) || 0;
  db.shuConfig.year = db.settings.year;
  db.shuConfig.jasaModalPct = Number(document.getElementById('cfgShuModal')?.value) || 40;
  db.shuConfig.jasaUsahaPct = Number(document.getElementById('cfgShuUsaha')?.value) || 35;
  saveLocal();

  if (sb && !usingDemo) {
    try {
      const { data: existingCfg } = await sb.from('cooperative_settings').select('id').limit(1).maybeSingle();
      await sb.from('cooperative_settings').upsert({
        id: (existingCfg && existingCfg.id) ? existingCfg.id : generateUuid(),
        cooperative_name: db.settings.name,
        fiscal_year: db.settings.year,
        email: db.settings.email,
        phone: db.settings.phone,
        address: db.settings.address,
        ketua_name: db.settings.ketuaName,
        bendahara_name: db.settings.bendaharaName,
        sekretaris_name: db.settings.sekretarisName,
        aset_tetap: db.settings.asetTetap,
        hutang_lancar: db.settings.hutangLancar,
        shu_jasa_modal_pct: db.shuConfig.jasaModalPct,
        shu_jasa_usaha_pct: db.shuConfig.jasaUsahaPct,
        updated_at: new Date().toISOString()
      }, { onConflict: 'id' });
    } catch (_) {}
  }

  writeAudit('Simpan Identitas Koperasi', db.settings.name);
  render();
  toast('Identitas koperasi dan konfigurasi keuangan berhasil disimpan.');
}

function openCreateUserModal() {
  openModal(appLang === 'en' ? 'Create New User Account' : 'Tambah Akun Pengguna Baru', `
    <div class="notice-box">Buat akun login baru untuk Pengurus/Anggota (tersimpan di Supabase &amp; lokal).</div>
    <div class="form-grid">
      <div class="field"><label>${appLang === 'en' ? 'Full Name' : 'Nama Lengkap'}</label><input id="nuName" placeholder="Nama lengkap"></div>
      <div class="field"><label>Email Login</label><input id="nuEmail" type="email" placeholder="nama@koperasi.id"></div>
      <div class="field"><label>Password Awal</label><input id="nuPass" type="text" value="Koperasi123!"></div>
      <div class="field"><label>Role / Jabatan</label>
        <select id="nuRole">
          <option>Anggota</option>
          <option>Admin</option>
          <option>Bendahara</option>
          <option>Sekretaris</option>
          <option>Ketua</option>
          <option>Super Admin</option>
        </select>
      </div>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn" onclick="closeModal()">Batal</button>
      <button type="button" id="btnCreateUserSubmit" class="btn primary" onclick="createNewUserAccount()">Buat Akun</button>
    </div>
  `);
}

let _isCreatingUser = false;

async function createNewUserAccount() {
  if (_isCreatingUser) return;

  const fullName = (document.getElementById('nuName')?.value || '').trim();
  const email = (document.getElementById('nuEmail')?.value || '').trim().toLowerCase();
  const password = (document.getElementById('nuPass')?.value || '').trim();
  const role = normalizeRole(document.getElementById('nuRole')?.value || 'Anggota');
  if (!fullName || !email || password.length < 6) return toast('Nama, email, dan password (min 6 karakter) wajib diisi.');

  const alreadyExists = (db.localUsers || []).some(
    u => u.status !== 'Dihapus' && String(u.email || '').trim().toLowerCase() === email
  );
  if (alreadyExists) {
    return toast(`Akun dengan email ${email} sudah terdaftar.`);
  }

  _isCreatingUser = true;
  const submitBtn = document.getElementById('btnCreateUserSubmit');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Menyimpan...';
  }

  try {
    let createdId = generateUuid();
    if (sb && !usingDemo) {
      try {
        const res = await callEdgeFunction('create-user', { email, password, full_name: fullName, role });
        if (res.data?.user?.id) createdId = res.data.user.id;
      } catch (err) {
        toast('Catatan Edge Function: ' + err.message);
      }

      try {
        const { data: existingProf } = await sb
          .from('profiles')
          .select('id')
          .ilike('email', email)
          .maybeSingle();
        if (existingProf?.id) createdId = existingProf.id;

        await sb.from('profiles').upsert({
          id: createdId,
          email,
          full_name: fullName,
          role,
          status: 'Aktif'
        }, { onConflict: 'id' });
      } catch (_) {}
    }

    const existingIdx = (db.localUsers || []).findIndex(
      u => u.id === createdId || String(u.email || '').trim().toLowerCase() === email
    );
    const userRecord = {
      id: createdId,
      memberNo: existingIdx >= 0
        ? db.localUsers[existingIdx].memberNo
        : 'USR-' + String(db.localUsers.length + 1).padStart(2, '0'),
      fullName,
      email,
      password,
      role,
      status: 'Aktif',
      isRemote: true
    };

    if (existingIdx >= 0) {
      db.localUsers[existingIdx] = { ...db.localUsers[existingIdx], ...userRecord };
    } else {
      db.localUsers.push(userRecord);
    }

    normalizeLoadedRecords();
    saveLocal();
    writeAudit('Buat Akun', `${fullName} (${email}) sebagai ${role}`);
    closeModal();
    render();
    toast(`Akun ${fullName} (${role}) berhasil dibuat.`);
  } finally {
    _isCreatingUser = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Buat Akun';
    }
  }
}

async function updateUserRole(userId, newRole) {
  const norm = normalizeRole(newRole);
  const u = db.localUsers.find(x => x.id === userId);
  if (!u) return;
  u.role = norm;
  saveLocal();
  if (sb && !usingDemo && isValidUuid(userId)) {
    try { await sb.from('profiles').update({ role: norm }).eq('id', userId); } catch (_) {}
    try { await callEdgeFunction('admin-user', { action: 'update_role', user_id: userId, role: norm }); } catch (_) {}
  }
  writeAudit('Ubah Role', `${u.email} -> ${norm}`);
  render();
  toast(`Role ${u.fullName} diubah menjadi ${norm}.`);
}

function openPasswordResetDirect(identifier, requestId = '') {
  const cleanIdent = String(identifier || '').trim();
  const targetUser = (db.localUsers || []).find(u =>
    (u.email && String(u.email).trim().toLowerCase() === cleanIdent.toLowerCase()) ||
    (u.memberNo && String(u.memberNo).trim().toLowerCase() === cleanIdent.toLowerCase()) ||
    (u.fullName && normKey(u.fullName) === normKey(cleanIdent))
  );
  const displayName = targetUser ? targetUser.fullName : (cleanIdent || 'Pengguna');
  const displayEmail = targetUser ? targetUser.email : cleanIdent;
  const uid = targetUser ? targetUser.id : '';
  const initialRandom = generateStrongRandomPassword(12);

  openModal('🔑 Ganti Password Akun (Lupa Password)', `
    <div class="notice-box" style="border-color:#f59e0b;background:#fffbeb;color:#78350f">
      <b>Permintaan Lupa Password:</b> ${escapeHtml(displayName)} (${escapeHtml(displayEmail || '-')})<br>
      Kata sandi baru akan langsung diperbarui lintas perangkat dan permintaan akan ditandai selesai.
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
      <button type="button" id="btnResetModeCustom" class="btn primary" style="padding:7px 12px;font-size:11px" onclick="switchResetPassMode('custom')">✍️ Tulis Sandi Baru</button>
      <button type="button" id="btnResetModeRandom" class="btn" style="padding:7px 12px;font-size:11px" onclick="switchResetPassMode('random')">🎲 Sandi Acak Otomatis</button>
    </div>
    <div id="resetCustomBox" class="field" style="margin-bottom:12px">
      <label>Password Baru (Minimal 6 karakter)</label>
      <input id="resetCustomInput" type="text" placeholder="Masukkan password baru untuk ${escapeHtml(displayName)}">
    </div>
    <div id="resetRandomBox" class="field" style="display:none;margin-bottom:12px">
      <label>Password Acak Otomatis</label>
      <div style="display:flex;gap:6px">
        <input id="resetRandomInput" type="text" value="${initialRandom}" style="font-family:monospace;font-weight:800">
        <button type="button" class="tiny" onclick="document.getElementById('resetRandomInput').value=generateStrongRandomPassword(12)">🎲 Acak</button>
      </div>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn" onclick="closeModal()">Batal</button>
      <button type="button" class="btn primary" onclick="executeDirectPasswordReset('${jsSingleQuote(uid)}', '${jsSingleQuote(displayEmail)}', '${jsSingleQuote(requestId)}')">Simpan Password Baru</button>
    </div>
  `);
  window._resetPassMode = 'custom';
}

function switchResetPassMode(mode) {
  window._resetPassMode = mode;
  const cBox = document.getElementById('resetCustomBox');
  const rBox = document.getElementById('resetRandomBox');
  const bC = document.getElementById('btnResetModeCustom');
  const bR = document.getElementById('btnResetModeRandom');
  if (cBox) cBox.style.display = mode === 'custom' ? 'block' : 'none';
  if (rBox) rBox.style.display = mode === 'random' ? 'block' : 'none';
  if (bC) bC.className = mode === 'custom' ? 'btn primary' : 'btn';
  if (bR) bR.className = mode === 'random' ? 'btn primary' : 'btn';
}

async function executeDirectPasswordReset(userId, emailOrIdent, requestId = '') {
  const mode = window._resetPassMode || 'custom';
  const newPass = mode === 'random'
    ? (document.getElementById('resetRandomInput')?.value || '').trim()
    : (document.getElementById('resetCustomInput')?.value || '').trim();
  if (!newPass || newPass.length < 6) return toast('Password baru minimal 6 karakter.');

  const u = (db.localUsers || []).find(x =>
    (userId && x.id === userId) ||
    (emailOrIdent && (String(x.email || '').toLowerCase() === String(emailOrIdent).toLowerCase() || String(x.memberNo || '').toLowerCase() === String(emailOrIdent).toLowerCase()))
  );
  if (u) {
    u.password = newPass;
    u.status = 'Aktif';
  }
  const targetEmail = (u && u.email) || (String(emailOrIdent || '').includes('@') ? String(emailOrIdent).trim() : '');
  const targetUid = (u && isValidUuid(u.id)) ? u.id : (isValidUuid(userId) ? userId : '');

  if (sb && !usingDemo) {
    if (targetUid || targetEmail) {
      try {
        await callEdgeFunction('admin-user', {
          action: 'reset_password',
          user_id: targetUid || undefined,
          email: targetEmail || undefined,
          new_password: newPass
        });
      } catch (err) {
        console.warn('Edge reset_password skip:', err.message);
      }
      try {
        if (targetUid) {
          await sb.from('profiles').update({ status: 'Aktif' }).eq('id', targetUid);
        } else if (targetEmail) {
          await sb.from('profiles').update({ status: 'Aktif' }).ilike('email', targetEmail);
        }
      } catch (_) {}
    }
  }

  db.passwordResetRequests = (db.passwordResetRequests || []).map(r => {
    const matchReq = (requestId && r.id === requestId) ||
      (emailOrIdent && (String(r.identifier || '').toLowerCase() === String(emailOrIdent).toLowerCase() || String(r.fullName || '').toLowerCase() === String(emailOrIdent).toLowerCase()));
    return matchReq ? { ...r, status: 'Selesai' } : r;
  });

  db.remoteNotifications = (db.remoteNotifications || []).map(rn => {
    const matchNotif = (requestId && (rn.id === requestId || rn.refId === requestId || rn.id === 'notif-fp-' + requestId)) ||
      (isPasswordResetNotification(rn) && emailOrIdent && (String(rn.title || '').toLowerCase().includes(String(emailOrIdent).toLowerCase()) || String(rn.meta || '').toLowerCase().includes(String(emailOrIdent).toLowerCase())));
    return matchNotif ? { ...rn, status: 'read' } : rn;
  });

  if (sb && !usingDemo) {
    try {
      if (requestId && isValidUuid(requestId)) {
        await sb.from('password_reset_requests').update({ status: 'Selesai' }).eq('id', requestId);
      } else if (emailOrIdent) {
        await sb.from('password_reset_requests').update({ status: 'Selesai' }).ilike('identifier', String(emailOrIdent).trim());
      }
    } catch (_) {}
    try {
      if (requestId) {
        await sb.from('notifications').update({ status: 'read' }).or(`id.eq.${requestId},ref_id.eq.${requestId}`);
      }
    } catch (_) {}
  }

  saveLocal();
  writeAudit('Reset Password', `Memperbarui password akun ${targetEmail || emailOrIdent || userId}`);
  updateNotifDot();
  closeModal();
  render();
  toast(`Password baru untuk ${u ? u.fullName : (emailOrIdent || 'akun')} berhasil disimpan!`);
}

async function openUserAdminModal(userId) {
  const u = db.localUsers.find(x => x.id === userId);
  if (!u) return;
  const randomPw = generateStrongRandomPassword(12);
  openModal('Kelola Akun Pengguna', `
    <div class="notice-box"><b>${escapeHtml(u.fullName)}</b> • ${escapeHtml(u.email || '-')}<br>Role saat ini: <b>${escapeHtml(u.role)}</b> • Status: <b>${escapeHtml(u.status)}</b></div>
    <div class="field" style="margin-bottom:10px">
      <label>Status Akun</label>
      <select id="uaStatus">
        <option value="Aktif" ${u.status === 'Aktif' ? 'selected' : ''}>Aktif</option>
        <option value="Nonaktif" ${u.status === 'Nonaktif' ? 'selected' : ''}>Nonaktif</option>
      </select>
    </div>
    <div class="field">
      <label>Reset Password Baru (Kosongkan jika tidak ingin mengubah sandi)</label>
      <div style="display:flex;gap:6px">
        <input id="uaNewPass" type="text" placeholder="Ketik sandi baru atau klik Acak">
        <button type="button" class="tiny" onclick="document.getElementById('uaNewPass').value='${randomPw}'">🎲 Acak</button>
      </div>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn danger" onclick="deleteUserAccount('${u.id}')">🗑 Hapus Akun</button>
      <button type="button" class="btn" onclick="closeModal()">Batal</button>
      <button type="button" class="btn primary" onclick="saveUserAdminChanges('${u.id}')">Simpan</button>
    </div>
  `);
}

async function saveUserAdminChanges(userId) {
  const u = db.localUsers.find(x => x.id === userId);
  if (!u) return;
  const newStatus = document.getElementById('uaStatus')?.value || u.status;
  const newPass = (document.getElementById('uaNewPass')?.value || '').trim();
  u.status = newStatus;
  if (newPass) {
    if (newPass.length < 6) return toast('Password baru minimal 6 karakter.');
    u.password = newPass;
  }
  saveLocal();

  if (sb && !usingDemo) {
    if (isValidUuid(userId)) {
      try { await sb.from('profiles').update({ status: newStatus }).eq('id', userId); } catch (_) {}
    } else if (u.email) {
      try { await sb.from('profiles').update({ status: newStatus }).ilike('email', u.email); } catch (_) {}
    }
    if (newPass) {
      try {
        await callEdgeFunction('admin-user', {
          action: 'reset_password',
          user_id: isValidUuid(userId) ? userId : undefined,
          email: u.email || undefined,
          new_password: newPass
        });
      } catch (_) {}
    }
  }

  writeAudit('Kelola Akun', `${u.email || u.fullName} -> Status: ${newStatus}${newPass ? ', Sandi direset' : ''}`);
  closeModal();
  render();
  toast('Perubahan akun berhasil disimpan.');
}

async function deleteUserAccount(userId) {
  const u = db.localUsers.find(x => x.id === userId);
  if (!u) return;
  if (String(u.email || '').toLowerCase() === 'laporanharian1234@gmail.com') {
    return toast('Akun utama Super Admin tidak dapat dihapus.');
  }
  db.deletedUsers = Array.isArray(db.deletedUsers) ? db.deletedUsers : [];
  db.deletedUsers.push({ id: u.id, email: u.email, memberNo: u.memberNo, deletedAt: new Date().toISOString() });
  db.localUsers = db.localUsers.filter(x => x.id !== userId);
  saveLocal();

  if (sb && !usingDemo) {
    if (isValidUuid(userId)) {
      try { await sb.from('profiles').update({ status: 'Dihapus' }).eq('id', userId); } catch (_) {}
    } else if (u.email) {
      try { await sb.from('profiles').update({ status: 'Dihapus' }).ilike('email', u.email); } catch (_) {}
    }
    try {
      await callEdgeFunction('admin-user', {
        action: 'delete',
        user_id: isValidUuid(userId) ? userId : undefined,
        email: u.email || undefined
      });
    } catch (_) {}
  }

  writeAudit('Hapus Akun', `${u.fullName} (${u.email || '-'})`);
  closeModal();
  render();
  toast('Akun pengguna berhasil dihapus.');
}

function openClearDataModal() {
  openModal(appLang === 'en' ? 'Clear Operational Data' : 'Pembersihan Data Operasional', `
    <div class="notice-box" style="border-color:#fca5a5;background:#fef2f2;color:#991b1b">
      <b>Perhatian:</b> Tindakan ini akan menghapus data terpilih di perangkat ini, Supabase, dan Google Sheets. Pastikan Anda sudah membuat backup JSON bila diperlukan.
    </div>
    <div class="field" style="margin-bottom:10px">
      <label>${appLang === 'en' ? 'Select Data Module to Clear' : 'Pilih Modul Data yang Akan Dibersihkan'}</label>
      <select id="clearTargetModule">
        <option value="transactions">Transaksi Keuangan (Simpanan, Pinjaman, Angsuran, Kas)</option>
        <option value="savings">Data Simpanan saja</option>
        <option value="loans">Data Pinjaman saja</option>
        <option value="installments">Data Pembayaran Angsuran saja</option>
        <option value="cash">Data Kas &amp; Akuntansi saja</option>
        <option value="shu">Data Pembagian SHU saja</option>
        <option value="documents">Arsip Surat &amp; Dokumen / Bukti Foto saja</option>
        <option value="approvals">Riwayat Approval Center saja</option>
        <option value="all_operational">Seluruh Data Operasional (Anggota, Simpanan, Pinjaman, Angsuran, Kas, SHU, Dokumen, Approval)</option>
      </select>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn" onclick="closeModal()">Batal</button>
      <button type="button" class="btn danger" onclick="executeClearData()">🗑 Hapus Data Terpilih</button>
    </div>
  `);
}

async function executeClearData() {
  const mod = document.getElementById('clearTargetModule')?.value || 'transactions';
  const clearRemoteTable = async (tbl) => {
    if (!sb || usingDemo) return;
    try { await sb.from(tbl).delete().neq('id', '00000000-0000-0000-0000-000000000000'); } catch (_) {}
  };

  if (mod === 'transactions' || mod === 'savings') {
    db.savings = [];
    await clearRemoteTable('savings_transactions');
    pushRecordToEdgeSheets('CLEAR', 'savings_transactions', {});
  }
  if (mod === 'transactions' || mod === 'loans') {
    db.loans = [];
    await clearRemoteTable('loans');
    pushRecordToEdgeSheets('CLEAR', 'loans', {});
  }
  if (mod === 'transactions' || mod === 'installments') {
    db.payments = [];
    await clearRemoteTable('installment_payments');
    pushRecordToEdgeSheets('CLEAR', 'installment_payments', {});
  }
  if (mod === 'transactions' || mod === 'cash') {
    db.cash = [];
    await clearRemoteTable('cash_transactions');
    pushRecordToEdgeSheets('CLEAR', 'cash_transactions', {});
  }
  if (mod === 'shu') {
    db.shu = [];
    await clearRemoteTable('shu_distributions');
    pushRecordToEdgeSheets('CLEAR', 'shu_distributions', {});
  }
  if (mod === 'documents') {
    db.documents = [];
    await clearRemoteTable('documents');
    pushRecordToEdgeSheets('CLEAR', 'documents', {});
  }
  if (mod === 'approvals') {
    db.approvals = [];
    await clearRemoteTable('approvals');
    pushRecordToEdgeSheets('CLEAR', 'approvals', {});
  }
  if (mod === 'all_operational') {
    db.members = [];
    db.savings = [];
    db.loans = [];
    db.payments = [];
    db.cash = [];
    db.shu = [];
    db.documents = [];
    db.approvals = [];
    await Promise.all([
      clearRemoteTable('members'),
      clearRemoteTable('savings_transactions'),
      clearRemoteTable('loans'),
      clearRemoteTable('installment_payments'),
      clearRemoteTable('cash_transactions'),
      clearRemoteTable('shu_distributions'),
      clearRemoteTable('documents'),
      clearRemoteTable('approvals')
    ]);
    triggerAutoSheetSync('clear_all_operational');
  }

  saveLocal();
  writeAudit('Bersihkan Data', `Membersihkan modul: ${mod}`);
  closeModal();
  render();
  toast('Data terpilih berhasil dibersihkan.');
}

function settings() {
  const u = getActiveUser();
  const role = u.role;
  const isFullAdmin = isSuperAdmin() || role === 'Ketua' || role === 'Admin';
  const canEditRoleDash = isSuperAdmin() || role === 'Ketua' || role === 'Admin';
  const canClearData = isSuperAdmin() || role === 'Ketua' || role === 'Bendahara';

  const activeTabRole = normalizeRole(selectedDashRoleTab);
  const rc = getRoleDashboardConfig(activeTabRole);
  const s = db.settings || {};

  return `
    <div class="section-head">
      <div>
        <h2>${t('navSettings')}</h2>
        <p>${t('settingsSubtitle')} (${role}): <b>${(ROLE_PERMISSIONS[role] && ROLE_PERMISSIONS[role].settings) || 'Terbatas'}</b></p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn" onclick="accountModal()">🔐 ${appLang === 'en' ? 'My Account & Password' : 'Akun & Sandi Saya'}</button>
        ${canClearData ? `<button class="btn danger" onclick="openClearDataModal()">${t('btnClearData')}</button>` : ''}
      </div>
    </div>

    ${isFullAdmin ? `
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3>${appLang === 'en' ? 'Cooperative Identity & Financial Parameters' : 'Identitas Koperasi & Parameter Keuangan'}</h3>
            <p>${appLang === 'en' ? 'Configure cooperative profile, signatories, SHU percentages, and balance sheet items.' : 'Atur profil koperasi, penandatangan dokumen, persentase SHU, dan pos neraca.'}</p>
          </div>
          <button class="btn primary" onclick="saveCooperativeSettings()">💾 ${appLang === 'en' ? 'Save Settings' : 'Simpan Pengaturan'}</button>
        </div>
        <div class="form-grid">
          <div class="field"><label>${appLang === 'en' ? 'Cooperative Name' : 'Nama Koperasi'}</label><input id="cfgName" value="${escapeHtml(s.name)}"></div>
          <div class="field"><label>${appLang === 'en' ? 'Fiscal Year' : 'Tahun Buku'}</label><input id="cfgYear" value="${escapeHtml(s.year)}"></div>
          <div class="field"><label>Email Resmi</label><input id="cfgEmail" value="${escapeHtml(s.email)}"></div>
          <div class="field"><label>${appLang === 'en' ? 'Phone' : 'No. Telepon'}</label><input id="cfgPhone" value="${escapeHtml(s.phone)}"></div>
          <div class="field"><label>${appLang === 'en' ? 'Chairperson Name' : 'Nama Ketua'}</label><input id="cfgKetua" value="${escapeHtml(s.ketuaName)}"></div>
          <div class="field"><label>${appLang === 'en' ? 'Treasurer Name' : 'Nama Bendahara'}</label><input id="cfgBendahara" value="${escapeHtml(s.bendaharaName)}"></div>
          <div class="field"><label>${appLang === 'en' ? 'Secretary Name' : 'Nama Sekretaris'}</label><input id="cfgSekretaris" value="${escapeHtml(s.sekretarisName)}"></div>
          <div class="field"><label>${appLang === 'en' ? 'Fixed Assets (Rp)' : 'Aktiva Tetap (Rp)'}</label><input id="cfgAsetTetap" type="number" value="${Number(s.asetTetap) || 0}"></div>
          <div class="field"><label>${appLang === 'en' ? 'Short-Term Debt (Rp)' : 'Hutang Jangka Pendek (Rp)'}</label><input id="cfgHutangLancar" type="number" value="${Number(s.hutangLancar) || 0}"></div>
          <div class="field"><label>${appLang === 'en' ? 'SHU Capital Share (%)' : 'Porsi SHU Jasa Modal (%)'}</label><input id="cfgShuModal" type="number" value="${Number(db.shuConfig?.jasaModalPct) || 40}"></div>
          <div class="field"><label>${appLang === 'en' ? 'SHU Business Share (%)' : 'Porsi SHU Jasa Usaha (%)'}</label><input id="cfgShuUsaha" type="number" value="${Number(db.shuConfig?.jasaUsahaPct) || 35}"></div>
          <div class="field full"><label>${appLang === 'en' ? 'Address' : 'Alamat Sekretariat'}</label><input id="cfgAddress" value="${escapeHtml(s.address)}"></div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div>
            <h3>${t('userMgmtTitle')}</h3>
            <p>${t('userMgmtSub')}</p>
          </div>
          <button class="btn primary" onclick="openCreateUserModal()">+ ${appLang === 'en' ? 'Add Account' : 'Tambah Akun'}</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>${appLang === 'en' ? 'Name' : 'Nama'}</th><th>Email / ID</th><th>Role</th><th>${t('lblStatus')}</th><th>${t('lblAction')}</th></tr></thead>
            <tbody>
              ${db.localUsers.map(usr => `<tr>
                <td><b>${escapeHtml(usr.fullName)}</b><span class="sub">${escapeHtml(usr.memberNo || '-')}</span></td>
                <td>${escapeHtml(usr.email || '-')}</td>
                <td>
                  <select class="period-select" style="padding:5px 8px;font-size:11px" onchange="updateUserRole('${usr.id}', this.value)">
                    ${['Super Admin','Ketua','Admin','Bendahara','Sekretaris','Anggota'].map(rOpt => `<option value="${rOpt}" ${normalizeRole(usr.role) === rOpt ? 'selected' : ''}>${rOpt}</option>`).join('')}
                  </select>
                </td>
                <td><span class="status ${usr.status === 'Aktif' ? '' : 'bad'}">${escapeHtml(usr.status || 'Aktif')}</span></td>
                <td><button type="button" class="tiny" onclick="openUserAdminModal('${usr.id}')">⚙ Kelola</button></td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : ''}

    ${canEditRoleDash ? `
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3>${t('roleDashEditorTitle')}</h3>
            <p>${t('roleDashEditorSub')}</p>
          </div>
          <button type="button" class="tiny" onclick="toggleSettingsSection('roleDash')">${getSectionToggleLabel(settingsSections.roleDash)}</button>
        </div>
        ${settingsSections.roleDash ? `
          <div class="role-tabs">
            ${['Super Admin','Ketua','Admin','Bendahara','Sekretaris','Anggota'].map(rTab => `
              <button type="button" class="role-tab-btn ${activeTabRole === rTab ? 'active' : ''}" onclick="selectDashRoleTab('${rTab}')">${rTab}</button>
            `).join('')}
          </div>
          <div class="form-grid">
            <div class="field"><label>Eyebrow (ID)</label><input id="rdEyebrow" value="${escapeHtml(rc.eyebrow || '')}"></div>
            <div class="field"><label>Eyebrow (EN)</label><input id="rdEyebrowEn" value="${escapeHtml(rc.eyebrowEn || '')}"></div>
            <div class="field"><label>Judul Banner (ID)</label><input id="rdTitle" value="${escapeHtml(rc.title || '')}"></div>
            <div class="field"><label>Banner Title (EN)</label><input id="rdTitleEn" value="${escapeHtml(rc.titleEn || '')}"></div>
            <div class="field"><label>Subjudul (ID)</label><input id="rdSubtitle" value="${escapeHtml(rc.subtitle || '')}"></div>
            <div class="field"><label>Subtitle (EN)</label><input id="rdSubtitleEn" value="${escapeHtml(rc.subtitleEn || '')}"></div>
            <div class="field full"><label>Warna Banner (CSS Gradient)</label><input id="rdBannerColor" value="${escapeHtml(rc.bannerColor || '')}"></div>
          </div>
          <div class="widget-toggle-grid" style="margin-top:12px">
            <label class="widget-toggle"><input type="checkbox" id="rdShowWelcome" ${rc.showWelcome ? 'checked' : ''}> Banner Sambutan</label>
            <label class="widget-toggle"><input type="checkbox" id="rdShowTotalUsers" ${rc.showTotalUsers ? 'checked' : ''}> Kartu Total Akun</label>
            <label class="widget-toggle"><input type="checkbox" id="rdShowActiveMembers" ${rc.showActiveMembers ? 'checked' : ''}> Kartu Anggota Aktif</label>
            <label class="widget-toggle"><input type="checkbox" id="rdShowTotalSavings" ${rc.showTotalSavings ? 'checked' : ''}> Kartu Total Simpanan</label>
            <label class="widget-toggle"><input type="checkbox" id="rdShowCashBalance" ${rc.showCashBalance ? 'checked' : ''}> Kartu Saldo Kas / Pinjaman</label>
            <label class="widget-toggle"><input type="checkbox" id="rdShowQuickActions" ${rc.showQuickActions ? 'checked' : ''}> Pintasan Akses Cepat</label>
            <label class="widget-toggle"><input type="checkbox" id="rdShowCashChart" ${rc.showCashChart ? 'checked' : ''}> Grafik Arus Kas</label>
            <label class="widget-toggle"><input type="checkbox" id="rdShowRoleDist" ${rc.showRoleDist ? 'checked' : ''}> Struktur &amp; Hak Akses</label>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn" onclick="resetRoleDashboardConfig()">↺ Reset Role</button>
            <button type="button" class="btn primary" onclick="saveRoleDashboardConfig()">💾 Simpan Tampilan Role</button>
          </div>
        ` : ''}
      </div>
    ` : ''}

    <div class="panel">
      <div class="panel-head">
        <div>
          <h3>${appLang === 'en' ? 'Backup & Restore JSON (With Photo Proofs)' : 'Backup & Restore JSON (Termasuk Lampiran Foto)'}</h3>
          <p>${appLang === 'en' ? 'Download a complete JSON snapshot or restore from a JSON backup file.' : 'Unduh cadangan JSON lengkap atau pulihkan data dari file backup JSON.'}</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn primary" onclick="downloadBackupJSON()">⬇ Backup JSON (${countAllPhotosInDb()} Foto)</button>
          <button type="button" class="btn" onclick="triggerRestoreBackupInput()">⬆ Restore JSON</button>
          <input type="file" id="restoreJsonFileInput" accept=".json,application/json" style="display:none" onchange="handleRestoreBackupFile(this)">
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div>
          <h3>${t('matrixTitle')}</h3>
          <p>${t('matrixSub')}</p>
        </div>
        <button type="button" class="tiny" onclick="toggleSettingsSection('matrix')">${getSectionToggleLabel(settingsSections.matrix)}</button>
      </div>
      ${settingsSections.matrix ? `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Role / Jabatan</th><th>Dashboard</th><th>Anggota</th><th>Simpanan</th><th>Transaksi</th><th>Laporan</th><th>Dokumen</th><th>Approval</th></tr></thead>
            <tbody>
              ${Object.keys(ROLE_PERMISSIONS).map(rKey => {
                const p = ROLE_PERMISSIONS[rKey];
                return `<tr>
                  <td><b>${escapeHtml(rKey)}</b></td>
                  <td>${escapeHtml(p.dashboard)}</td>
                  <td>${escapeHtml(p.members)}</td>
                  <td>${escapeHtml(p.savings)}</td>
                  <td>${escapeHtml(p.financeTx)}</td>
                  <td>${escapeHtml(p.reports)}</td>
                  <td>${escapeHtml(p.documents)}</td>
                  <td>${escapeHtml(p.approvals)}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      ` : ''}
    </div>

    <div class="panel">
      <div class="panel-head">
        <div>
          <h3>${appLang === 'en' ? 'Cloud Sync Status (Supabase & Google Sheets)' : 'Status Sinkronisasi Cloud (Supabase & Google Sheets)'}</h3>
          <p>${appLang === 'en' ? 'Trigger manual sync or inspect active cloud endpoints.' : 'Jalankan sinkronisasi manual atau periksa status koneksi cloud aktif.'}</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn primary" onclick="syncAllToGoogleSheets(false)">↻ Kirim ke Google Sheets</button>
          <button type="button" class="tiny" onclick="toggleSettingsSection('connections')">${getSectionToggleLabel(settingsSections.connections)}</button>
        </div>
      </div>
      ${settingsSections.connections ? `
        <div class="notice-box">
          <b>Supabase:</b> ${!usingDemo ? 'Terhubung (' + escapeHtml(sbConfig.url) + ')' : 'Mode Lokal'}<br>
          <b>Google Sheets Apps Script:</b> ${sheetsConfig.url ? 'Terpasang' : 'Belum terpasang'} • Terakhir sinkron: <b>${escapeHtml(sheetsConfig.lastSync || '-')}</b>
        </div>
      ` : ''}
    </div>
  `;
}

function render() {
  const v = document.getElementById('view');
  if (!v) return;
  const routes = { dashboard, members, savings, loans, installments, cash, shu, neraca, phu, reports, approvals, documents, settings };
  const fn = routes[page] || dashboard;
  v.innerHTML = fn();
  if (page === 'dashboard') {
    requestAnimationFrame(() => drawCashFlowChart());
  }
}

initSupabaseClient();
renderBrandLogos();
setupShortcutIcons();
updateLangSwitchUI();
updateNotifDot();

(function restoreSessionOnLoad() {
  try {
    const savedSess = JSON.parse(sessionStorage.getItem('kbi_active_session') || 'null');
    if (savedSess && (savedSess.email || savedSess.fullName)) {
      const deletedList = Array.isArray(db.deletedUsers) ? db.deletedUsers : [];
      const emKey = String(savedSess.email || '').trim().toLowerCase();
      const isDel = deletedList.some(d => (d.email && String(d.email).trim().toLowerCase() === emKey) || (d.id && String(d.id) === String(savedSess.id)));
      if (!isDel) {
        showAppForUser(savedSess);
        return;
      }
    }
  } catch (_) {}
})();

if (typeof window.__kbiFlushLoginQueue === 'function') {
  window.__kbiFlushLoginQueue();
}
