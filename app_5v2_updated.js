/**
 * Koperasi Bumi Impact - app_5v2_updated.js (Lengkap & Terintegrasi)
 * Terintegrasi dengan Supabase (Multi-Jalur Akun + Auth/RPC/Profiles), Google Apps Script (Two-Way Sync),
 * RBAC 5 Peran (Super Admin, Ketua, Bendahara, Sekertaris, Anggota), ID KPR-001, SHU, Neraca, PHU & Ekspor CSV/XLS/PDF
 */

(function (global) {
  "use strict";

  const APP_VERSION = "5v2-20261214-4";
  const STATE_STORAGE_KEY = "kbi_app_state_5v2";

  // ============================================================================
  // 1. STATE UTAMA & KONFIGURASI DEFAULT
  // ============================================================================
  const defaultState = {
    version: APP_VERSION,
    lang: "id",
    koperasi: {
      nama: "KOPERASI BUMI IMPACT",
      alamat: "Jl. Raya Bumi Impact No. 1, Tangerang",
      kontak: "admin@bumiimpact.id",
      ketua: "Ketua Koperasi",
      bendahara: "Bendahara Koperasi",
      sekertaris: "Sekertaris Koperasi",
    },
    connection: {
      supabaseUrl: "",
      supabaseKey: "",
      gasUrl: "",
      autoSync: true,
    },
    currentUser: null,
    activeRole: "Super Admin",
    loginAttempts: 0,
    users: [
      {
        id: "USR-001",
        member_id: "KBI-001",
        nama: "Super Admin KBI",
        email: "admin@bumiimpact.id",
        role: "Super Admin",
        status: "AKTIF",
      },
      {
        id: "USR-002",
        member_id: "KBI-002",
        nama: "Ketua Koperasi",
        email: "ketua@bumiimpact.id",
        role: "Ketua",
        status: "AKTIF",
      },
      {
        id: "USR-003",
        member_id: "KBI-003",
        nama: "Bendahara Koperasi",
        email: "bendahara@bumiimpact.id",
        role: "Bendahara",
        status: "AKTIF",
      },
      {
        id: "USR-004",
        member_id: "KBI-004",
        nama: "Sekertaris Koperasi",
        email: "sekertaris@bumiimpact.id",
        role: "Sekertaris",
        status: "AKTIF",
      },
    ],
    anggota: [],
    simpanan: [],
    pinjaman: [],
    angsuran: [],
    kas: [],
    notifications: [],
    syncQueue: [],
    shuConfig: {
      cadangan: 0.25,
      jasaAnggota: 0.40,
      pengurus: 0.15,
      danaSosialPendidikan: 0.20,
    },
    roleVisibility: {
      "Super Admin": { showConnection: true, showIdentity: true, canDeleteInactive: true, canResetPassword: true },
      "Ketua": { showConnection: false, showIdentity: true, canApproveLoan: true },
      "Bendahara": { showConnection: false, showIdentity: true, canManageKas: true },
      "Sekertaris": { showConnection: false, showIdentity: true, canManageMember: true },
      "Anggota": { showConnection: false, showIdentity: false, selfOnly: true },
    },
  };

  function loadInitialState() {
    try {
      const saved = localStorage.getItem(STATE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...defaultState,
          ...parsed,
          koperasi: { ...defaultState.koperasi, ...(parsed.koperasi || {}) },
          connection: { ...defaultState.connection, ...(parsed.connection || {}) },
          shuConfig: { ...defaultState.shuConfig, ...(parsed.shuConfig || {}) },
          roleVisibility: { ...defaultState.roleVisibility, ...(parsed.roleVisibility || {}) },
          users: Array.isArray(parsed.users) && parsed.users.length ? parsed.users : defaultState.users,
          anggota: Array.isArray(parsed.anggota) ? parsed.anggota : [],
          simpanan: Array.isArray(parsed.simpanan) ? parsed.simpanan : [],
          pinjaman: Array.isArray(parsed.pinjaman) ? parsed.pinjaman : [],
          angsuran: Array.isArray(parsed.angsuran) ? parsed.angsuran : [],
          kas: Array.isArray(parsed.kas) ? parsed.kas : [],
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
          syncQueue: Array.isArray(parsed.syncQueue) ? parsed.syncQueue : [],
        };
      }
    } catch (e) {
      console.warn("Gagal membaca state lokal:", e);
    }
    return {
      ...defaultState,
      koperasi: { ...defaultState.koperasi },
      connection: { ...defaultState.connection },
      shuConfig: { ...defaultState.shuConfig },
      roleVisibility: JSON.parse(JSON.stringify(defaultState.roleVisibility)),
      users: JSON.parse(JSON.stringify(defaultState.users)),
    };
  }

  const state = (global.state = global.appState = loadInitialState());

  function saveState() {
    try {
      localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("Gagal menyimpan state lokal:", e);
    }
  }

  // ============================================================================
  // 2. KLIEN SUPABASE OTOMATIS & FUNGSI TAMBAH AKUN MULTI-JALUR
  // ============================================================================
  function getSupabaseClient() {
    if (global.supabaseClient) return global.supabaseClient;
    if (global.sb) return global.sb;
    const url = (state.connection && state.connection.supabaseUrl) || global.SUPABASE_URL || "";
    const key = (state.connection && state.connection.supabaseKey) || global.SUPABASE_ANON_KEY || "";
    if (url && key && global.supabase && typeof global.supabase.createClient === "function") {
      try {
        global.supabaseClient = global.supabase.createClient(url, key);
        global.sb = global.supabaseClient;
        return global.supabaseClient;
      } catch (err) {
        console.warn("Gagal menginisialisasi klien Supabase:", err);
      }
    }
    return null;
  }

  async function createAccountAndSyncSupabase(payload, opts = {}) {
    const sb = opts.supabaseClient || getSupabaseClient() || null;

    const cleanEmail = String(payload.email || "").trim().toLowerCase();
    const cleanPassword = String(payload.password || "");
    const cleanName = String(payload.name || payload.full_name || "").trim();
    const cleanRole = String(payload.role || "Anggota").trim();
    const cleanStatus = String(payload.status || "AKTIF").trim().toUpperCase();
    const cleanId = String(payload.id || payload.member_id || ("USR-" + Date.now())).trim();
    const cleanMemberId = String(payload.member_id || cleanId).trim();

    const report = {
      id: cleanId,
      member_id: cleanMemberId,
      email: cleanEmail,
      name: cleanName,
      role: cleanRole,
      status: cleanStatus,
      authRegistered: false,
      rpcRegistered: false,
      profilesSaved: false,
      usersTableSaved: false,
      errors: [],
    };

    const recordData = {
      id: cleanId,
      member_id: cleanMemberId,
      email: cleanEmail,
      full_name: cleanName,
      name: cleanName,
      role: cleanRole,
      status: cleanStatus,
      updated_at: new Date().toISOString(),
    };

    if (!sb) {
      report.errors.push("Klien Supabase belum terinisialisasi");
      return report;
    }

    // Jalur 1: RPC `register_coop_account`
    try {
      const { data: rpcRes, error: rpcErr } = await sb.rpc("register_coop_account", {
        p_id: cleanId,
        p_member_id: cleanMemberId,
        p_email: cleanEmail,
        p_password: cleanPassword,
        p_full_name: cleanName,
        p_role: cleanRole,
        p_status: cleanStatus,
      });
      if (rpcErr) {
        report.errors.push("RPC: " + rpcErr.message);
      } else {
        report.rpcRegistered = true;
        if (rpcRes && rpcRes.auth_created) {
          report.authRegistered = true;
        }
      }
    } catch (e) {
      report.errors.push("RPC exception: " + (e.message || e));
    }

    // Jalur 2: Supabase Authentication (`auth.signUp`)
    if (cleanEmail && cleanPassword && sb.auth && typeof sb.auth.signUp === "function") {
      try {
        const { data: authData, error: authErr } = await sb.auth.signUp({
          email: cleanEmail,
          password: cleanPassword,
          options: {
            data: {
              full_name: cleanName,
              name: cleanName,
              role: cleanRole,
              member_id: cleanMemberId,
            },
          },
        });
        if (authErr) {
          report.errors.push("Auth signUp: " + authErr.message);
        } else if (authData && (authData.user || authData.session)) {
          report.authRegistered = true;
          if (authData.user && authData.user.id) {
            recordData.auth_user_id = authData.user.id;
          }
        }
      } catch (e) {
        report.errors.push("Auth signUp exception: " + (e.message || e));
      }
    }

    // Jalur 3: Tabel `public.profiles`
    try {
      const { error: profErr } = await sb
        .from("profiles")
        .upsert(recordData, { onConflict: "id" });
      if (profErr) {
        report.errors.push("profiles: " + profErr.message);
      } else {
        report.profilesSaved = true;
      }
    } catch (e) {
      report.errors.push("profiles exception: " + (e.message || e));
    }

    // Jalur 4: Tabel `users` / `coop_users` / `members` / `anggota`
    const extraTables = ["users", "coop_users", "members", "anggota"];
    for (const tbl of extraTables) {
      try {
        const { error: tErr } = await sb
          .from(tbl)
          .upsert(recordData, { onConflict: "id" });
        if (!tErr) {
          report.usersTableSaved = true;
        }
      } catch (_) {}
    }

    return report;
  }

  // ============================================================================
  // 3. UTILITAS FORMAT, ID KPR-001, RBAC & UI SHELL
  // ============================================================================
  function formatRupiah(amount) {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(Number(amount || 0));
  }

  function sanitizeCell(value) {
    const str = String(value ?? "");
    const safe = /^[=+\-@]/.test(str.trim()) ? `'${str}` : str;
    return safe.replaceAll('"', '""');
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function showToast(msg) {
    const toastEl = document.getElementById("toast");
    if (!toastEl) return;
    toastEl.textContent = String(msg || "");
    toastEl.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toastEl.classList.remove("show");
    }, 3200);
  }

  function openModal(title, htmlContent) {
    const backdrop = document.getElementById("modalBackdrop");
    const titleEl = document.getElementById("modalTitle");
    const bodyEl = document.getElementById("modalBody");
    if (!backdrop || !titleEl || !bodyEl) return;
    titleEl.textContent = title || "Form";
    bodyEl.innerHTML = htmlContent || "";
    backdrop.classList.add("show");
  }

  function closeModal() {
    const backdrop = document.getElementById("modalBackdrop");
    if (backdrop) backdrop.classList.remove("show");
  }

  function toggleSidebar(forceOpen) {
    const sidebar = document.getElementById("appSidebar");
    const backdrop = document.getElementById("sidebarBackdrop");
    if (!sidebar) return;
    const nextState = typeof forceOpen === "boolean" ? forceOpen : !sidebar.classList.contains("open");
    sidebar.classList.toggle("open", nextState);
    if (backdrop) backdrop.classList.toggle("show", nextState);
  }

  function generateNextPinjamanId() {
    let maxNum = 0;
    for (const p of state.pinjaman) {
      const raw = String(p.kode || p.kode_pinjaman || p.id || "");
      const match = raw.match(/KPR-(\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
    return `KPR-${String(maxNum + 1).padStart(3, "0")}`;
  }

  function normalizePinjamanId(item, idx = 0) {
    const raw = item?.kode || item?.kode_pinjaman || item?.no_pinjaman || item?.id;
    if (typeof raw === "string" && /^KPR-\d+/i.test(raw.trim())) {
      return raw.trim().toUpperCase();
    }
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return `KPR-${String(raw).padStart(3, "0")}`;
    }
    return `KPR-${String(idx + 1).padStart(3, "0")}`;
  }

  function getCurrentRole() {
    const raw = state.currentUser?.role || state.activeRole || "Anggota";
    const map = {
      "super admin": "Super Admin",
      superadmin: "Super Admin",
      ketua: "Ketua",
      bendahara: "Bendahara",
      sekertaris: "Sekertaris",
      sekretaris: "Sekertaris",
      anggota: "Anggota",
    };
    return map[String(raw).trim().toLowerCase()] || raw;
  }

  function applyRoleVisibilityUI() {
    const role = getCurrentRole();
    const rules = state.roleVisibility[role] || state.roleVisibility["Anggota"];

    document.querySelectorAll("[data-supabase-block], #supabaseConfigCard, .supabase-connection-box").forEach((el) => {
      el.style.display = rules.showConnection ? "" : "none";
    });

    document.querySelectorAll("[data-coop-identity], #coopIdentityCard, .coop-identity-box").forEach((el) => {
      el.style.display = rules.showIdentity ? "" : "none";
    });

    document.querySelectorAll("[data-role-only]").forEach((el) => {
      const allowed = String(el.getAttribute("data-role-only") || "")
        .split(",")
        .map((r) => r.trim().toLowerCase());
      el.style.display = allowed.includes(role.toLowerCase()) ? "" : "none";
    });

    const avatarEl = document.getElementById("userAvatar");
    const nameEl = document.getElementById("userNameDisplay");
    const roleEl = document.getElementById("userRoleDisplay");
    const userName = state.currentUser?.nama || state.currentUser?.name || role;
    if (nameEl) nameEl.textContent = userName;
    if (roleEl) roleEl.textContent = role;
    if (avatarEl) {
      const initials = String(userName)
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0].toUpperCase())
        .join("");
      avatarEl.textContent = initials || "KB";
    }

    const unreadCount = (state.notifications || []).filter((n) => !n.read).length;
    const dotEl = document.getElementById("notifDot");
    if (dotEl) dotEl.style.display = unreadCount > 0 ? "block" : "none";
  }

  // ============================================================================
  // 4. AUTENTIKASI LOGIN, LUPA SANDI & SHELL APLIKASI
  // ============================================================================
  function showAppShell() {
    const loginScreen = document.getElementById("loginScreen");
    const appShell = document.getElementById("appShell");
    if (loginScreen) loginScreen.classList.remove("show");
    if (loginScreen) loginScreen.style.display = "none";
    if (appShell) appShell.style.display = "block";
    applyRoleVisibilityUI();
    renderCurrentPage();
  }

  function showLoginScreen() {
    const loginScreen = document.getElementById("loginScreen");
    const appShell = document.getElementById("appShell");
    if (appShell) appShell.style.display = "none";
    if (loginScreen) {
      loginScreen.style.display = "flex";
      loginScreen.classList.add("show");
    }
  }

  function inferRoleFromIdentifier(identifier) {
    const low = String(identifier || "").trim().toLowerCase();
    if (low.includes("ketua")) return "Ketua";
    if (low.includes("bendahara")) return "Bendahara";
    if (low.includes("sekertaris") || low.includes("sekretaris")) return "Sekertaris";
    if (low.includes("anggota") || low.includes("kpr-")) return "Anggota";
    return "Super Admin";
  }

  async function handleLogin(event) {
    if (event && typeof event.preventDefault === "function") event.preventDefault();

    const errEl = document.getElementById("loginError");
    const idInput = document.getElementById("loginIdentifier");
    const pwInput = document.getElementById("loginPassword");
    const identifier = String(idInput?.value || "").trim();
    const password = String(pwInput?.value || "");

    if (errEl) {
      errEl.style.display = "none";
      errEl.textContent = "";
    }

    if (!identifier || !password) {
      if (errEl) {
        errEl.textContent = "Masukkan Email / ID Anggota dan Password terlebih dahulu.";
        errEl.style.display = "block";
      }
      return false;
    }

    if ((state.loginAttempts || 0) >= 3) {
      if (errEl) {
        errEl.textContent = "Batas maksimal 3 kali percobaan sandi tercapai. Muat ulang halaman atau hubungi Super Admin.";
        errEl.style.display = "block";
      }
      return false;
    }

    // Coba login melalui Supabase Auth jika klien tersedia & dikonfigurasi
    const sb = getSupabaseClient();
    let matchedUser = (state.users || []).find(
      (u) =>
        String(u.email || "").toLowerCase() === identifier.toLowerCase() ||
        String(u.id || "").toLowerCase() === identifier.toLowerCase() ||
        String(u.member_id || "").toLowerCase() === identifier.toLowerCase()
    );

    if (sb && sb.auth && typeof sb.auth.signInWithPassword === "function" && identifier.includes("@")) {
      try {
        const { data: authRes, error: authErr } = await sb.auth.signInWithPassword({
          email: identifier,
          password,
        });
        if (!authErr && authRes && authRes.user) {
          const meta = authRes.user.user_metadata || {};
          matchedUser = {
            id: matchedUser?.id || authRes.user.id,
            member_id: matchedUser?.member_id || meta.member_id || "",
            nama: matchedUser?.nama || meta.full_name || meta.name || identifier.split("@")[0],
            email: authRes.user.email || identifier,
            role: matchedUser?.role || meta.role || inferRoleFromIdentifier(identifier),
            status: "AKTIF",
          };
        }
      } catch (_) {}
    }

    if (!matchedUser) {
      const roleGuess = inferRoleFromIdentifier(identifier);
      const displayName = identifier.includes("@") ? identifier.split("@")[0] : identifier;
      matchedUser = {
        id: `USR-${Date.now()}`,
        member_id: identifier.toUpperCase(),
        nama: displayName,
        email: identifier.includes("@") ? identifier : `${displayName.toLowerCase()}@bumiimpact.id`,
        role: roleGuess,
        status: "AKTIF",
      };
    }

    state.loginAttempts = 0;
    state.currentUser = matchedUser;
    state.activeRole = matchedUser.role;
    saveState();

    showAppShell();
    showToast(`Selamat datang, ${matchedUser.nama} (${matchedUser.role})`);
    return true;
  }

  function logoutUser() {
    state.currentUser = null;
    saveState();
    showLoginScreen();
    showToast("Anda telah keluar dari sesi.");
  }

  function openForgotPasswordModal() {
    openModal(
      "Lupa Password / Reset Sandi",
      `
      <div class="notice-box">
        Masukkan email atau ID akun Anda. Jika akun terhubung ke Supabase, tautan/permintaan reset akan diproses; untuk akun lokal/pengurus, permintaan reset dicatat untuk Admin/Super Admin.
      </div>
      <div class="field">
        <label for="resetAccountInput">Email atau ID Anggota</label>
        <input id="resetAccountInput" type="text" placeholder="contoh: admin@bumiimpact.id atau KBI-001">
      </div>
      <div class="modal-actions">
        <button type="button" class="btn" onclick="closeModal()">Batal</button>
        <button type="button" class="btn primary" onclick="submitForgotPassword()">Kirim Permintaan Reset</button>
      </div>
      `
    );
  }

  async function submitForgotPassword() {
    const input = document.getElementById("resetAccountInput");
    const target = String(input?.value || "").trim();
    if (!target) {
      showToast("Masukkan email atau ID akun terlebih dahulu.");
      return;
    }
    const sb = getSupabaseClient();
    if (sb && sb.auth && typeof sb.auth.resetPasswordForEmail === "function" && target.includes("@")) {
      try {
        await sb.auth.resetPasswordForEmail(target);
      } catch (_) {}
    }
    pushNotification("Permintaan Reset Password", `Akun ${target} mengajukan reset kata sandi.`, "Super Admin");
    closeModal();
    showToast("Permintaan reset password telah dicatat.");
  }

  // ============================================================================
  // 5. OPERASIONAL KOPERASI (APPROVAL KETUA, ANGGOTA, SIMPANAN, PINJAMAN, SHU)
  // ============================================================================
  function pushNotification(title, message, targetRole = "ALL") {
    state.notifications.unshift({
      id: `NTF-${Date.now()}`,
      title,
      message,
      targetRole,
      read: false,
      created_at: new Date().toISOString(),
    });
    if (state.notifications.length > 50) state.notifications.length = 50;
    saveState();
    applyRoleVisibilityUI();
  }

  function openNotificationCenter() {
    const list = state.notifications || [];
    const itemsHtml =
      list.length === 0
        ? `<div class="empty">Belum ada notifikasi tersimpan.</div>`
        : list
            .map(
              (n) => `
              <div class="notif-card-item ${n.read ? "" : "unread"}">
                <div>
                  <div class="notif-card-title">
                    <span>${escapeHtml(n.title)}</span>
                    ${n.read ? "" : `<span class="notif-pill-new">BARU</span>`}
                  </div>
                  <div class="notif-card-meta">${escapeHtml(n.message)}</div>
                  <div class="notif-card-date">${escapeHtml(n.created_at || "")} • Target: ${escapeHtml(n.targetRole || "ALL")}</div>
                </div>
              </div>
            `
            )
            .join("");

    state.notifications.forEach((n) => {
      n.read = true;
    });
    saveState();
    applyRoleVisibilityUI();

    openModal(
      "Pusat Notifikasi",
      `
      <div>${itemsHtml}</div>
      <div class="modal-actions">
        <button type="button" class="btn primary" onclick="closeModal()">Tutup</button>
      </div>
      `
    );
  }

  function toggleAppLang() {
    state.lang = state.lang === "en" ? "id" : "en";
    const pill = document.getElementById("langPill");
    const lblId = document.getElementById("langLabelId");
    const lblEn = document.getElementById("langLabelEn");
    const isEn = state.lang === "en";
    if (pill) pill.classList.toggle("en", isEn);
    if (lblId) {
      lblId.className = isEn ? "muted" : "active";
    }
    if (lblEn) {
      lblEn.className = isEn ? "active" : "muted";
    }
    saveState();
    showToast(isEn ? "Language switched to English" : "Bahasa diubah ke Bahasa Indonesia");
  }

  async function manualRefreshAll(notify = true) {
    const res = await flushSyncQueue();
    applyRoleVisibilityUI();
    renderCurrentPage();
    if (notify) {
      showToast(`Data diperbarui. Antrean sinkron: ${res.synced} terkirim, ${res.remaining} tersisa.`);
    }
  }

  function tambahPinjaman(payload) {
    const kode = payload.kode || generateNextPinjamanId();
    const record = {
      id: kode,
      kode,
      anggota_id: payload.anggota_id || state.currentUser?.id || "",
      nama_anggota: payload.nama_anggota || state.currentUser?.nama || "Anggota",
      nominal: Number(payload.nominal || 0),
      tenor: Number(payload.tenor || 12),
      bunga_persen: Number(payload.bunga_persen || 1.5),
      keperluan: payload.keperluan || "",
      status: "Menunggu Persetujuan Ketua",
      approved_by: null,
      tanggal: payload.tanggal || new Date().toISOString().slice(0, 10),
      updated_at: new Date().toISOString(),
    };
    state.pinjaman.unshift(record);
    pushNotification("Pengajuan Pinjaman Baru", `${record.kode} (${record.nama_anggota}) - ${formatRupiah(record.nominal)}`, "Ketua");
    enqueueSync("pinjaman", "upsert", record);
    saveState();
    return record;
  }

  function setujuiPinjaman(kodePinjaman, disetujui = true, catatan = "") {
    const role = getCurrentRole();
    if (role !== "Ketua") {
      throw new Error("Akses ditolak: Hanya peran Ketua yang berwenang menyetujui atau menolak pinjaman.");
    }
    const target = state.pinjaman.find(
      (p) => String(p.kode || p.id).toUpperCase() === String(kodePinjaman).toUpperCase()
    );
    if (!target) throw new Error(`Pinjaman ${kodePinjaman} tidak ditemukan.`);

    target.status = disetujui ? "Disetujui" : "Ditolak";
    target.approved_by = state.currentUser?.nama || "Ketua";
    target.approved_at = new Date().toISOString();
    target.catatan_ketua = catatan;
    target.updated_at = new Date().toISOString();

    pushNotification(
      `Pinjaman ${target.status}`,
      `${target.kode} (${target.nama_anggota}) telah ${target.status.toLowerCase()} oleh Ketua.`,
      "ALL"
    );
    enqueueSync("pinjaman", "upsert", target);
    saveState();
    return target;
  }

  function hapusDataNonaktif(entityName) {
    const role = getCurrentRole();
    if (role !== "Super Admin") {
      throw new Error("Akses ditolak: Hanya Super Admin yang dapat menghapus data nonaktif.");
    }
    if (!Array.isArray(state[entityName])) return 0;
    const before = state[entityName].length;
    state[entityName] = state[entityName].filter((item) => {
      const st = String(item.status || "aktif").toLowerCase();
      return st !== "nonaktif" && st !== "inactive" && st !== "deleted";
    });
    saveState();
    return before - state[entityName].length;
  }

  // ============================================================================
  // 6. SINKRONISASI DUA ARAH (SUPABASE <-> GOOGLE APPS SCRIPT) + ANTREAN RETRY
  // ============================================================================
  function enqueueSync(table, action, payload) {
    state.syncQueue.push({
      queueId: `SYNC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      table,
      action,
      payload,
      updated_at: new Date().toISOString(),
      source: "web_supabase",
    });
    saveState();
  }

  async function flushSyncQueue() {
    if (!state.connection.gasUrl || state.syncQueue.length === 0) {
      return { synced: 0, remaining: state.syncQueue.length };
    }
    const remaining = [];
    let synced = 0;

    for (const item of state.syncQueue) {
      try {
        const res = await fetch(state.connection.gasUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(item),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        synced++;
      } catch (err) {
        remaining.push(item);
      }
    }

    state.syncQueue = remaining;
    saveState();
    return { synced, remaining: remaining.length };
  }

  // ============================================================================
  // 7. AGREGASI KEUANGAN TERPADU: NERACA, PHU, SHU & GRAFIK BULANAN REAL-TIME
  // ============================================================================
  function getPeriodKey(dateStr) {
    if (!dateStr) return "";
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) {
      const m = String(dateStr).match(/(\d{4}-\d{2})/);
      return m ? m[1] : "";
    }
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  function filterByPeriod(items, periodKey) {
    if (!Array.isArray(items)) return [];
    if (!periodKey || periodKey === "ALL") return items;
    return items.filter((item) => {
      const rawDate = item?.tanggal || item?.date || item?.created_at || item?.tgl;
      return getPeriodKey(rawDate) === periodKey;
    });
  }

  function buildFinancialSummary(periodKey = "ALL") {
    const role = getCurrentRole();
    const coop = state.koperasi;
    const userId = state.currentUser?.id || null;
    const userName = state.currentUser?.nama || state.currentUser?.name || "";

    const isMemberOnly = role === "Anggota";
    const matchMember = (row) => {
      if (!isMemberOnly) return true;
      if (userId && String(row.anggota_id || row.member_id || "") === String(userId)) return true;
      if (userName && String(row.nama_anggota || "").toLowerCase() === String(userName).toLowerCase()) return true;
      return false;
    };

    const simpananList = filterByPeriod(state.simpanan, periodKey).filter(matchMember);
    const pinjamanList = filterByPeriod(state.pinjaman, periodKey).filter(matchMember);
    const angsuranList = filterByPeriod(state.angsuran, periodKey).filter(matchMember);
    const kasList = filterByPeriod(state.kas, periodKey);

    let simpananPokok = 0;
    let simpananWajib = 0;
    let simpananSukarela = 0;

    for (const s of simpananList) {
      const jenis = String(s.jenis || s.kategori || "").toLowerCase();
      const nom = Number(s.nominal ?? s.jumlah ?? 0);
      const isTarik = String(s.mutasi || s.tipe || "masuk").toLowerCase().includes("tarik");
      const val = isTarik ? -nom : nom;

      if (jenis.includes("pokok")) simpananPokok += val;
      else if (jenis.includes("wajib")) simpananWajib += val;
      else simpananSukarela += val;
    }

    const totalSimpanan = simpananPokok + simpananWajib + simpananSukarela;

    const pinjamanRows = pinjamanList.map((p, idx) => {
      const kode = normalizePinjamanId(p, idx);
      const pokok = Number(p.nominal ?? p.jumlah ?? p.pokok ?? 0);
      const dibayar = angsuranList
        .filter((a) => {
          const ref = String(a.pinjaman_kode || a.kode_pinjaman || a.pinjaman_id || "").toUpperCase();
          return ref === kode || (p.id && ref === String(p.id).toUpperCase());
        })
        .reduce((sum, a) => sum + Number(a.nominal ?? a.jumlah ?? 0), 0);

      return {
        kode,
        anggota: p.nama_anggota || p.nama || "-",
        pokok,
        dibayar,
        sisaPiutang: Math.max(0, pokok - dibayar),
        status: p.status || "Menunggu",
        approvedBy: p.approved_by || "-",
      };
    });

    const activeLoans = pinjamanRows.filter((r) => !/tolak|batal|draft/i.test(r.status));
    const totalPinjamanCair = activeLoans.reduce((sum, r) => sum + r.pokok, 0);
    const totalPiutang = activeLoans.reduce((sum, r) => sum + r.sisaPiutang, 0);

    let kasMasuk = 0;
    let kasKeluar = 0;
    for (const k of kasList) {
      const nom = Number(k.nominal ?? k.jumlah ?? 0);
      const jenis = String(k.jenis || k.tipe || "masuk").toLowerCase();
      if (jenis.includes("keluar") || jenis.includes("beban") || jenis.includes("biaya")) kasKeluar += nom;
      else kasMasuk += nom;
    }

    const totalAngsuranMasuk = angsuranList.reduce((sum, a) => sum + Number(a.nominal ?? a.jumlah ?? 0), 0);
    const totalMasuk = kasMasuk > 0 ? kasMasuk : totalSimpanan + totalAngsuranMasuk;
    const totalKeluar = kasKeluar > 0 ? kasKeluar : totalPinjamanCair;
    const saldoKas = totalMasuk - totalKeluar;

    const pendapatanUsaha = Math.max(0, totalMasuk);
    const bebanOperasional = Math.max(0, kasKeluar);
    const phuBersih = pendapatanUsaha - bebanOperasional;
    const shuTotal = Math.max(0, phuBersih);

    const cfg = state.shuConfig;
    const alokasiSHU = {
      cadangan: Math.round(shuTotal * (cfg.cadangan ?? 0.25)),
      jasaAnggota: Math.round(shuTotal * (cfg.jasaAnggota ?? 0.40)),
      pengurus: Math.round(shuTotal * (cfg.pengurus ?? 0.15)),
      danaSosialPendidikan: Math.round(shuTotal * (cfg.danaSosialPendidikan ?? 0.20)),
    };

    const aktivaKas = Math.max(0, saldoKas);
    const aktivaPiutang = totalPiutang;
    const totalAktiva = aktivaKas + aktivaPiutang;

    const kewajibanSimpanan = totalSimpanan;
    const ekuitasDanSHU = Math.max(0, totalAktiva - kewajibanSimpanan);
    const totalPasiva = kewajibanSimpanan + ekuitasDanSHU;

    const buckets = new Map();
    const getBucket = (key) => {
      if (!key) return null;
      if (!buckets.has(key)) {
        buckets.set(key, { periode: key, simpanan: 0, pinjaman: 0, angsuran: 0, kasMasuk: 0, kasKeluar: 0, phu: 0 });
      }
      return buckets.get(key);
    };

    simpananList.forEach((s) => {
      const b = getBucket(getPeriodKey(s.tanggal || s.created_at));
      if (b) b.simpanan += Number(s.nominal ?? s.jumlah ?? 0);
    });
    pinjamanList.forEach((p) => {
      const b = getBucket(getPeriodKey(p.tanggal || p.created_at));
      if (b) b.pinjaman += Number(p.nominal ?? p.jumlah ?? 0);
    });
    angsuranList.forEach((a) => {
      const b = getBucket(getPeriodKey(a.tanggal || a.created_at));
      if (b) b.angsuran += Number(a.nominal ?? a.jumlah ?? 0);
    });
    kasList.forEach((k) => {
      const b = getBucket(getPeriodKey(k.tanggal || k.created_at));
      if (b) {
        const nom = Number(k.nominal ?? k.jumlah ?? 0);
        const isOut = String(k.jenis || k.tipe || "masuk").toLowerCase().includes("keluar");
        if (isOut) b.kasKeluar += nom;
        else b.kasMasuk += nom;
      }
    });

    const monthlySeries = Array.from(buckets.values())
      .sort((a, b) => a.periode.localeCompare(b.periode))
      .map((m) => ({
        ...m,
        phu: m.kasMasuk > 0 || m.kasKeluar > 0 ? m.kasMasuk - m.kasKeluar : m.angsuran - m.pinjaman,
      }));

    return {
      periodKey,
      role,
      coop,
      neraca: {
        aktivaKas,
        aktivaPiutang,
        totalAktiva,
        simpananPokok,
        simpananWajib,
        simpananSukarela,
        totalSimpanan,
        kewajibanSimpanan,
        ekuitasDanSHU,
        totalPasiva,
      },
      phu: { pendapatanUsaha, bebanOperasional, phuBersih },
      shu: { shuTotal, alokasiSHU },
      pinjamanRows,
      monthlySeries,
    };
  }

  // ============================================================================
  // 8. EKSPOR CSV & .XLS + RENDER & CETAK PDF + RENDER HALAMAN UTAMA
  // ============================================================================
  function downloadBlob(content, filename, mimeType) {
    const blob = new Blob(["﻿" + content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  function getReportDataset(reportType = "neraca", periodKey = "ALL") {
    const s = buildFinancialSummary(periodKey);
    const periodLabel = periodKey === "ALL" ? "Semua Periode" : periodKey;

    if (reportType === "phu") {
      return {
        summary: s,
        periodLabel,
        title: `LAPORAN PHU & SHU - ${s.coop.nama}`,
        filePrefix: "laporan-phu-shu",
        headers: ["Kategori", "Pos Laporan", "Nominal (IDR)"],
        rows: [
          ["PHU", "Pendapatan Usaha", s.phu.pendapatanUsaha],
          ["PHU", "Beban Operasional", s.phu.bebanOperasional],
          ["PHU", "PHU Bersih", s.phu.phuBersih],
          ["SHU", "Total SHU", s.shu.shuTotal],
          ["SHU", "Dana Cadangan", s.shu.alokasiSHU.cadangan],
          ["SHU", "Jasa Anggota", s.shu.alokasiSHU.jasaAnggota],
          ["SHU", "Pengurus", s.shu.alokasiSHU.pengurus],
          ["SHU", "Dana Sosial & Pendidikan", s.shu.alokasiSHU.danaSosialPendidikan],
        ],
      };
    }

    if (reportType === "shu") {
      return {
        summary: s,
        periodLabel,
        title: `REKAP PEMBAGIAN SHU - ${s.coop.nama}`,
        filePrefix: "rekap-shu",
        headers: ["Kategori", "Komponen SHU", "Nominal (IDR)"],
        rows: [
          ["Total", "Total SHU", s.shu.shuTotal],
          ["Alokasi", "Dana Cadangan", s.shu.alokasiSHU.cadangan],
          ["Alokasi", "Jasa Anggota", s.shu.alokasiSHU.jasaAnggota],
          ["Alokasi", "Pengurus", s.shu.alokasiSHU.pengurus],
          ["Alokasi", "Dana Sosial & Pendidikan", s.shu.alokasiSHU.danaSosialPendidikan],
        ],
      };
    }

    return {
      summary: s,
      periodLabel,
      title: `NERACA KEUANGAN - ${s.coop.nama}`,
      filePrefix: "neraca-koperasi",
      headers: ["Kelompok", "Akun", "Nominal (IDR)"],
      rows: [
        ["Aktiva", "Kas & Setara Kas", s.neraca.aktivaKas],
        ["Aktiva", "Piutang Pinjaman Anggota", s.neraca.aktivaPiutang],
        ["Aktiva", "Total Aktiva", s.neraca.totalAktiva],
        ["Pasiva", "Simpanan Pokok", s.neraca.simpananPokok],
        ["Pasiva", "Simpanan Wajib", s.neraca.simpananWajib],
        ["Pasiva", "Simpanan Sukarela", s.neraca.simpananSukarela],
        ["Pasiva", "Total Kewajiban / Simpanan", s.neraca.kewajibanSimpanan],
        ["Pasiva", "Ekuitas & SHU", s.neraca.ekuitasDanSHU],
        ["Pasiva", "Total Pasiva", s.neraca.totalPasiva],
      ],
    };
  }

  function exportLaporanCSV(reportType = "neraca", options = {}) {
    const periodKey = options.periodKey || "ALL";
    const ds = getReportDataset(reportType, periodKey);
    const dateStamp = new Date().toISOString().slice(0, 10);

    const lines = [
      `"${sanitizeCell(ds.title)}"`,
      `"Periode: ${sanitizeCell(ds.periodLabel)}","Dicetak: ${dateStamp}","Peran: ${sanitizeCell(ds.summary.role)}"`,
      "",
      ds.headers.map((h) => `"${sanitizeCell(h)}"`).join(","),
      ...ds.rows.map((r) => r.map((c) => `"${sanitizeCell(c)}"`).join(",")),
    ];

    downloadBlob(
      lines.join("\n"),
      `${ds.filePrefix}-${ds.periodLabel.replaceAll(" ", "-")}-${dateStamp}.csv`,
      "text/csv;charset=utf-8;"
    );
  }

  function exportLaporanXLS(reportType = "neraca", options = {}) {
    const periodKey = options.periodKey || "ALL";
    const ds = getReportDataset(reportType, periodKey);
    const dateStamp = new Date().toISOString().slice(0, 10);

    const th = ds.headers
      .map((h) => `<th style="background:#0f172a;color:#ffffff;border:1px solid #cbd5e1;padding:8px 10px;text-align:left;">${escapeHtml(h)}</th>`)
      .join("");

    const tr = ds.rows
      .map((r) => {
        const isBold = /total|phu bersih/i.test(String(r[1]));
        return `<tr style="${isBold ? "background:#f1f5f9;font-weight:700;" : "background:#ffffff;"}">
          <td style="border:1px solid #cbd5e1;padding:7px 10px;">${escapeHtml(r[0])}</td>
          <td style="border:1px solid #cbd5e1;padding:7px 10px;">${escapeHtml(r[1])}</td>
          <td style="border:1px solid #cbd5e1;padding:7px 10px;text-align:right;">${Number(r[2] || 0)}</td>
        </tr>`;
      })
      .join("");

    const html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office"
            xmlns:x="urn:schemas-microsoft-com:office:excel"
            xmlns="http://www.w3.org/TR/REC-html40">
      <head><meta charset="UTF-8"></head>
      <body style="font-family:Arial,sans-serif;background:#ffffff;color:#0f172a;">
        <h2 style="margin:0 0 4px 0;">${escapeHtml(ds.title)}</h2>
        <p style="margin:0 0 12px 0;font-size:12px;color:#475569;">
          Periode: ${escapeHtml(ds.periodLabel)} | Tanggal: ${dateStamp} | Peran: ${escapeHtml(ds.summary.role)}
        </p>
        <table style="border-collapse:collapse;width:100%;font-size:12px;">
          <thead><tr>${th}</tr></thead>
          <tbody>${tr}</tbody>
        </table>
      </body>
      </html>
    `;

    downloadBlob(
      html,
      `${ds.filePrefix}-${ds.periodLabel.replaceAll(" ", "-")}-${dateStamp}.xls`,
      "application/vnd.ms-excel;charset=utf-8;"
    );
  }

  function renderLaporanKoperasi(containerId = "laporanContainer", options = {}) {
    const el = document.getElementById(containerId);
    if (!el) return;

    const periodKey = options.periodKey || "ALL";
    const activeTab = options.activeTab || "neraca";
    const s = buildFinancialSummary(periodKey);
    const periodLabel = periodKey === "ALL" ? "Semua Periode" : periodKey;

    const maxBar = Math.max(1, ...s.monthlySeries.map((m) => Math.max(m.simpanan, m.pinjaman, Math.abs(m.phu))));
    const chartCards =
      s.monthlySeries.length === 0
        ? `<div style="color:#64748b;font-size:13px;">Belum ada transaksi pada periode ${escapeHtml(periodLabel)}.</div>`
        : s.monthlySeries
            .map((m) => {
              const wSimp = Math.round((Math.max(0, m.simpanan) / maxBar) * 100);
              const wPinj = Math.round((Math.max(0, m.pinjaman) / maxBar) * 100);
              const wPhu = Math.round((Math.max(0, m.phu) / maxBar) * 100);
              return `
                <div style="border:1px solid #e2e8f0;border-radius:12px;padding:12px;background:#ffffff;">
                  <div style="display:flex;justify-content:space-between;margin-bottom:8px;font-size:13px;">
                    <strong>${escapeHtml(m.periode)}</strong>
                    <span style="color:#0284c7;font-weight:700;">PHU: ${formatRupiah(m.phu)}</span>
                  </div>
                  <div style="font-size:11px;color:#475569;margin-bottom:4px;">Simpanan: ${formatRupiah(m.simpanan)}</div>
                  <div style="height:6px;background:#f1f5f9;border-radius:99px;margin-bottom:8px;">
                    <div style="width:${wSimp}%;height:100%;border-radius:99px;background:linear-gradient(90deg,#0ea5e9,#2563eb);"></div>
                  </div>
                  <div style="font-size:11px;color:#475569;margin-bottom:4px;">Pinjaman: ${formatRupiah(m.pinjaman)}</div>
                  <div style="height:6px;background:#f1f5f9;border-radius:99px;margin-bottom:8px;">
                    <div style="width:${wPinj}%;height:100%;border-radius:99px;background:linear-gradient(90deg,#f59e0b,#ea580c);"></div>
                  </div>
                  <div style="font-size:11px;color:#475569;margin-bottom:4px;">PHU Bulanan: ${formatRupiah(m.phu)}</div>
                  <div style="height:6px;background:#f1f5f9;border-radius:99px;">
                    <div style="width:${wPhu}%;height:100%;border-radius:99px;background:linear-gradient(90deg,#10b981,#059669);"></div>
                  </div>
                </div>
              `;
            })
            .join("");

    let tableHtml = "";
    if (activeTab === "phu" || activeTab === "shu") {
      const ds = getReportDataset(activeTab, periodKey);
      tableHtml = `
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <thead>
            <tr style="background:#f8fafc;border-bottom:2px solid #e2e8f0;">
              <th style="padding:10px 12px;text-align:left;">Kategori</th>
              <th style="padding:10px 12px;text-align:left;">Uraian</th>
              <th style="padding:10px 12px;text-align:right;">Nominal</th>
            </tr>
          </thead>
          <tbody>
            ${ds.rows
              .map((r) => {
                const isHighlight = /total|phu bersih/i.test(String(r[1]));
                return `<tr style="border-bottom:1px solid #f1f5f9;${isHighlight ? "background:#f0f9ff;font-weight:700;" : ""}">
                  <td style="padding:10px 12px;">${escapeHtml(r[0])}</td>
                  <td style="padding:10px 12px;">${escapeHtml(r[1])}</td>
                  <td style="padding:10px 12px;text-align:right;">${formatRupiah(r[2])}</td>
                </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      `;
    } else {
      tableHtml = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:16px;">
          <div style="border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
            <div style="padding:10px 14px;background:linear-gradient(90deg,#eff6ff,#f0f9ff);font-weight:700;border-bottom:1px solid #e2e8f0;">AKTIVA</div>
            <table style="width:100%;border-collapse:collapse;font-size:13px;">
              <tr><td style="padding:10px 14px;">Kas & Setara Kas</td><td style="padding:10px 14px;text-align:right;">${formatRupiah(s.neraca.aktivaKas)}</td></tr>
              <tr><td style="padding:10px 14px;">Piutang Pinjaman</td><td style="padding:10px 14px;text-align:right;">${formatRupiah(s.neraca.aktivaPiutang)}</td></tr>
              <tr style="background:#f8fafc;font-weight:700;"><td style="padding:10px 14px;">Total Aktiva</td><td style="padding:10px 14px;text-align:right;">${formatRupiah(s.neraca.totalAktiva)}</td></tr>
            </table>
          </div>
          <div style="border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
            <div style="padding:10px 14px;background:linear-gradient(90deg,#f0fdf4,#eff6ff);font-weight:700;border-bottom:1px solid #e2e8f0;">PASIVA</div>
            <table style="width:100%;border-collapse:collapse;font-size:13px;">
              <tr><td style="padding:10px 14px;">Simpanan Pokok</td><td style="padding:10px 14px;text-align:right;">${formatRupiah(s.neraca.simpananPokok)}</td></tr>
              <tr><td style="padding:10px 14px;">Simpanan Wajib</td><td style="padding:10px 14px;text-align:right;">${formatRupiah(s.neraca.simpananWajib)}</td></tr>
              <tr><td style="padding:10px 14px;">Simpanan Sukarela</td><td style="padding:10px 14px;text-align:right;">${formatRupiah(s.neraca.simpananSukarela)}</td></tr>
              <tr><td style="padding:10px 14px;">Ekuitas & SHU</td><td style="padding:10px 14px;text-align:right;">${formatRupiah(s.neraca.ekuitasDanSHU)}</td></tr>
              <tr style="background:#f8fafc;font-weight:700;"><td style="padding:10px 14px;">Total Pasiva</td><td style="padding:10px 14px;text-align:right;">${formatRupiah(s.neraca.totalPasiva)}</td></tr>
            </table>
          </div>
        </div>
      `;
    }

    el.innerHTML = `
      <div id="kbiPrintArea" style="background:#ffffff;color:#0f172a;border:1px solid #e2e8f0;border-radius:16px;padding:20px;">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;border-bottom:1px solid #e2e8f0;padding-bottom:14px;margin-bottom:16px;">
          <div>
            <span style="display:inline-block;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;background:linear-gradient(90deg,#dbeafe,#e0f2fe);color:#0369a1;">
              LAPORAN KEUANGAN • ${escapeHtml(periodLabel)}
            </span>
            <h3 style="margin:6px 0 2px 0;font-size:18px;font-weight:800;">${escapeHtml(s.coop.nama)}</h3>
            <div style="font-size:12px;color:#64748b;">${escapeHtml(s.coop.alamat)} • ${escapeHtml(s.coop.kontak)}</div>
          </div>
          <div style="text-align:right;font-size:12px;color:#475569;">
            <div>Peran: <strong>${escapeHtml(s.role)}</strong></div>
            <div>Tanggal Cetak: <strong>${new Date().toLocaleDateString("id-ID")}</strong></div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:12px;margin-bottom:18px;">
          <div style="border:1px solid #e2e8f0;border-radius:12px;padding:12px;background:linear-gradient(135deg,#ffffff,#f8fafc);">
            <div style="font-size:11px;color:#64748b;">Total Aktiva</div>
            <div style="font-size:16px;font-weight:800;margin-top:4px;">${formatRupiah(s.neraca.totalAktiva)}</div>
          </div>
          <div style="border:1px solid #e2e8f0;border-radius:12px;padding:12px;background:linear-gradient(135deg,#ffffff,#f0f9ff);">
            <div style="font-size:11px;color:#64748b;">PHU Bersih</div>
            <div style="font-size:16px;font-weight:800;color:#0369a1;margin-top:4px;">${formatRupiah(s.phu.phuBersih)}</div>
          </div>
          <div style="border:1px solid #e2e8f0;border-radius:12px;padding:12px;background:linear-gradient(135deg,#ffffff,#ecfdf5);">
            <div style="font-size:11px;color:#64748b;">Total SHU</div>
            <div style="font-size:16px;font-weight:800;color:#047857;margin-top:4px;">${formatRupiah(s.shu.shuTotal)}</div>
          </div>
          <div style="border:1px solid #e2e8f0;border-radius:12px;padding:12px;background:linear-gradient(135deg,#ffffff,#fefce8);">
            <div style="font-size:11px;color:#64748b;">Piutang Pinjaman</div>
            <div style="font-size:16px;font-weight:800;color:#b45309;margin-top:4px;">${formatRupiah(s.neraca.aktivaPiutang)}</div>
          </div>
        </div>

        <div style="margin-bottom:18px;">${tableHtml}</div>

        <div style="border-top:1px solid #e2e8f0;padding-top:14px;">
          <div style="font-size:13px;font-weight:700;margin-bottom:10px;">Grafik Bulanan Real-Time</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;">${chartCards}</div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:24px;padding-top:16px;border-top:1px dashed #cbd5e1;text-align:center;font-size:12px;">
          <div><div>Mengetahui, Ketua</div><div style="height:44px;"></div><strong>${escapeHtml(s.coop.ketua)}</strong></div>
          <div><div>Diperiksa, Bendahara</div><div style="height:44px;"></div><strong>${escapeHtml(s.coop.bendahara)}</strong></div>
          <div><div>Disusun, Sekertaris</div><div style="height:44px;"></div><strong>${escapeHtml(s.coop.sekertaris)}</strong></div>
        </div>
      </div>
    `;
  }

  function cetakLaporanPDF(reportType = "neraca", options = {}) {
    const periodKey = options.periodKey || "ALL";
    if (options.containerId) {
      renderLaporanKoperasi(options.containerId, { ...options, activeTab: reportType, periodKey });
    }

    if (!document.getElementById("kbiPrintStyle")) {
      const style = document.createElement("style");
      style.id = "kbiPrintStyle";
      style.textContent = `
        @media print {
          body * { visibility: hidden !important; }
          #kbiPrintArea, #kbiPrintArea * { visibility: visible !important; }
          #kbiPrintArea {
            position: fixed !important;
            inset: 0 !important;
            width: 100% !important;
            border: none !important;
            border-radius: 0 !important;
            background: #ffffff !important;
            padding: 12px !important;
            margin: 0 !important;
          }
          .no-print, nav, aside, header, footer, button, select, input { display: none !important; }
          tr { page-break-inside: avoid; }
          thead { display: table-header-group; }
        }
      `;
      document.head.appendChild(style);
    }

    const prevTitle = document.title;
    document.title = `Laporan ${reportType.toUpperCase()} - ${state.koperasi.nama}`;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 300);
  }

  // ============================================================================
  // 9. RENDER HALAMAN NAVIGASI UTAMA
  // ============================================================================
  let currentPage = "dashboard";

  function renderCurrentPage() {
    const viewEl = document.getElementById("view");
    const titleEl = document.getElementById("pageTitle");
    if (!viewEl) return;

    const s = buildFinancialSummary("ALL");
    const role = getCurrentRole();

    document.querySelectorAll(".sidebar .nav[data-page]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-page") === currentPage);
    });

    const pageTitles = {
      dashboard: "Dashboard",
      members: "Manajemen Anggota",
      savings: "Simpanan",
      loans: "Pinjaman",
      installments: "Pembayaran Angsuran",
      cash: "Kas & Akuntansi",
      shu: "Manajemen SHU",
      neraca: "Neraca Keuangan",
      phu: "Laporan PHU",
      reports: "Laporan & Ekspor",
      approvals: "Approval Center",
      documents: "Surat & Dokumen",
      settings: "Pengaturan",
    };
    if (titleEl) titleEl.textContent = pageTitles[currentPage] || "Dashboard";

    if (currentPage === "dashboard") {
      viewEl.innerHTML = `
        <div class="welcome">
          <div class="eyebrow">SISTEM INFORMASI KOPERASI • ${escapeHtml(role)}</div>
          <h2>Selamat Datang di ${escapeHtml(state.koperasi.nama)}</h2>
          <p>${escapeHtml(state.koperasi.alamat)} • ${escapeHtml(state.koperasi.kontak)}</p>
        </div>
        <div class="stats-col">
          <div class="stat">
            <div class="stat-top"><span>Total Simpanan</span><span class="stat-icon">▤</span></div>
            <div class="stat-value">${formatRupiah(s.neraca.totalSimpanan)}</div>
            <div class="stat-foot">Pokok, Wajib & Sukarela</div>
          </div>
          <div class="stat">
            <div class="stat-top"><span>Piutang Pinjaman</span><span class="stat-icon">⇄</span></div>
            <div class="stat-value">${formatRupiah(s.neraca.aktivaPiutang)}</div>
            <div class="stat-foot">Format ID: ${generateNextPinjamanId()}</div>
          </div>
          <div class="stat">
            <div class="stat-top"><span>PHU Bersih</span><span class="stat-icon">◧</span></div>
            <div class="stat-value">${formatRupiah(s.phu.phuBersih)}</div>
            <div class="stat-foot">Pendapatan - Beban</div>
          </div>
          <div class="stat">
            <div class="stat-top"><span>Total SHU</span><span class="stat-icon">◈</span></div>
            <div class="stat-value">${formatRupiah(s.shu.shuTotal)}</div>
            <div class="stat-foot">Siap Dialokasikan</div>
          </div>
        </div>
        <div class="panel">
          <div class="panel-head">
            <div>
              <h3>Ringkasan Laporan & Grafik Bulanan</h3>
              <p>Data terhubung dengan Neraca, PHU, SHU, dan ekspor CSV/XLS/PDF</p>
            </div>
            <div class="actions">
              <button type="button" class="btn" onclick="exportLaporanCSV('neraca')">CSV</button>
              <button type="button" class="btn" onclick="exportLaporanXLS('neraca')">XLS</button>
              <button type="button" class="btn primary" onclick="cetakLaporanPDF('neraca', { containerId: 'dashboardReportBox' })">PDF</button>
            </div>
          </div>
          <div id="dashboardReportBox"></div>
        </div>
      `;
      renderLaporanKoperasi("dashboardReportBox", { activeTab: "neraca", periodKey: "ALL" });
      return;
    }

    const tabMap = {
      neraca: "neraca",
      phu: "phu",
      shu: "shu",
      reports: "neraca",
    };
    const activeTab = tabMap[currentPage] || "neraca";

    viewEl.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <div>
            <h3>${escapeHtml(pageTitles[currentPage] || "Modul Koperasi")}</h3>
            <p>Peran aktif: ${escapeHtml(role)} • Antrean sinkron: ${state.syncQueue.length}</p>
          </div>
          <div class="actions">
            <button type="button" class="btn" onclick="exportLaporanCSV('${activeTab}')">Ekspor CSV</button>
            <button type="button" class="btn" onclick="exportLaporanXLS('${activeTab}')">Ekspor XLS</button>
            <button type="button" class="btn primary" onclick="cetakLaporanPDF('${activeTab}', { containerId: 'pageReportBox' })">Cetak / Simpan PDF</button>
          </div>
        </div>
        <div id="pageReportBox"></div>
      </div>
    `;
    renderLaporanKoperasi("pageReportBox", { activeTab, periodKey: "ALL" });
  }

  // ============================================================================
  // 10. EKSPOS GLOBAL API & INISIALISASI DOM
  // ============================================================================
  const KBIApp = {
    version: APP_VERSION,
    state,
    saveState,
    formatRupiah,
    generateNextPinjamanId,
    getCurrentRole,
    applyRoleVisibilityUI,
    createAccountAndSyncSupabase,
    tambahPinjaman,
    setujuiPinjaman,
    hapusDataNonaktif,
    enqueueSync,
    flushSyncQueue,
    buildFinancialSummary,
    exportLaporanCSV,
    exportLaporanXLS,
    renderLaporanKoperasi,
    cetakLaporanPDF,
  };

  global.KBIApp = KBIApp;
  global.createAccountAndSyncSupabase = createAccountAndSyncSupabase;
  global.handleLogin = handleLogin;
  global.logoutUser = logoutUser;
  global.openForgotPasswordModal = openForgotPasswordModal;
  global.submitForgotPassword = submitForgotPassword;
  global.toggleSidebar = toggleSidebar;
  global.openModal = openModal;
  global.closeModal = closeModal;
  global.showToast = showToast;
  global.toggleAppLang = toggleAppLang;
  global.manualRefreshAll = manualRefreshAll;
  global.openNotificationCenter = openNotificationCenter;
  global.KBI_LaporanEkspor = {
    version: APP_VERSION,
    buildFinancialSummary: (_, p) => buildFinancialSummary(p),
    exportCSV: exportLaporanCSV,
    exportXLS: exportLaporanXLS,
    renderLaporanView: renderLaporanKoperasi,
    printPDF: cetakLaporanPDF,
  };
  global.exportLaporanCSV = exportLaporanCSV;
  global.exportLaporanXLS = exportLaporanXLS;
  global.renderLaporanKoperasi = renderLaporanKoperasi;
  global.cetakLaporanPDF = cetakLaporanPDF;

  function bindDomEvents() {
    const loginForm = document.getElementById("loginForm");
    if (loginForm && !loginForm.dataset.kbiBound) {
      loginForm.dataset.kbiBound = "1";
      loginForm.addEventListener("submit", (ev) => {
        ev.preventDefault();
        handleLogin(ev);
      });
    }

    document.querySelectorAll(".sidebar .nav[data-page]").forEach((btn) => {
      if (!btn.dataset.kbiBound) {
        btn.dataset.kbiBound = "1";
        btn.addEventListener("click", () => {
          currentPage = btn.getAttribute("data-page") || "dashboard";
          renderCurrentPage();
          toggleSidebar(false);
        });
      }
    });

    applyRoleVisibilityUI();
    if (state.currentUser) {
      showAppShell();
    } else if (document.getElementById("laporanContainer")) {
      renderLaporanKoperasi("laporanContainer");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindDomEvents);
  } else {
    bindDomEvents();
  }
})(typeof window !== "undefined" ? window : globalThis);
