/**
 * Koperasi Bumi Impact - app_5v2_update_4.js (Lengkap: Core + SHU + Laporan & Ekspor CSV/XLS/PDF)
 * Terintegrasi dengan Supabase, Google Apps Script (Two-Way Sync), RBAC 5 Peran, & ID KPR-001
 */

(function (global) {
  "use strict";

  const APP_VERSION = "5v2-update-4";

  // ============================================================================
  // 1. STATE UTAMA & KONFIGURASI DEFAULT
  // ============================================================================
  const defaultState = {
    version: APP_VERSION,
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
    activeRole: "Anggota",
    users: [],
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
      const saved = localStorage.getItem("kbi_app_state_5v2");
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...defaultState,
          ...parsed,
          koperasi: { ...defaultState.koperasi, ...(parsed.koperasi || {}) },
          connection: { ...defaultState.connection, ...(parsed.connection || {}) },
          shuConfig: { ...defaultState.shuConfig, ...(parsed.shuConfig || {}) },
          roleVisibility: { ...defaultState.roleVisibility, ...(parsed.roleVisibility || {}) },
        };
      }
    } catch (e) {
      console.warn("Gagal membaca state lokal:", e);
    }
    return { ...defaultState };
  }

  const state = (global.state = global.appState = loadInitialState());

  function saveState() {
    try {
      localStorage.setItem("kbi_app_state_5v2", JSON.stringify(state));
    } catch (e) {
      console.warn("Gagal menyimpan state lokal:", e);
    }
  }

  // ============================================================================
  // 2. UTILITAS FORMAT, ID KPR-001 & ROLE-BASED ACCESS CONTROL (RBAC)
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
  }

  // ============================================================================
  // 3. OPERASIONAL KOPERASI (APPROVAL KETUA, ANGGOTA, SIMPANAN, PINJAMAN, SHU)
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
  // 4. SINKRONISASI DUA ARAH (SUPABASE <-> GOOGLE APPS SCRIPT) + ANTREAN RETRY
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
    if (!state.connection.gasUrl || state.syncQueue.length === 0) return { synced: 0, remaining: state.syncQueue.length };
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
  // 5. AGREGASI KEUANGAN TERPADU: NERACA, PHU, SHU & GRAFIK BULANAN REAL-TIME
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

    // PHU & SHU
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

    // Neraca
    const aktivaKas = Math.max(0, saldoKas);
    const aktivaPiutang = totalPiutang;
    const totalAktiva = aktivaKas + aktivaPiutang;

    const kewajibanSimpanan = totalSimpanan;
    const ekuitasDanSHU = Math.max(0, totalAktiva - kewajibanSimpanan);
    const totalPasiva = kewajibanSimpanan + ekuitasDanSHU;

    // Rekap Bulanan Real-Time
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
  // 6. EKSPOR CSV & .XLS + RENDER & CETAK PDF
  // ============================================================================
  function downloadBlob(content, filename, mimeType) {
    const blob = new Blob(["\uFEFF" + content], { type: mimeType });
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
  // 7. EKSPOS GLOBAL API
  // ============================================================================
  const KBIApp = {
    version: APP_VERSION,
    state,
    saveState,
    formatRupiah,
    generateNextPinjamanId,
    getCurrentRole,
    applyRoleVisibilityUI,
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

  document.addEventListener("DOMContentLoaded", () => {
    applyRoleVisibilityUI();
    if (document.getElementById("laporanContainer")) {
      renderLaporanKoperasi("laporanContainer");
    }
  });
})(typeof window !== "undefined" ? window : globalThis);
