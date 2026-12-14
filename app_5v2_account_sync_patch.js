// ============================================================================
// FUNGSI TAMBAH AKUN PENGURUS / ANGGOTA OTOMATIS KE SUPABASE (MULTI-JALUR)
// Tempelkan dan panggil `createAccountAndSyncSupabase(...)` di handler form
// "+ Tambah Akun Baru" pada `app_5v2.js` agar akun tersimpan di sebanyak
// mungkin tempat (Supabase Auth, RPC database, tabel profiles/users, dan lokal).
// ============================================================================

async function createAccountAndSyncSupabase(payload, opts = {}) {
  const sb =
    opts.supabaseClient ||
    window.supabaseClient ||
    window.sb ||
    null;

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
    errors: []
  };

  const recordData = {
    id: cleanId,
    member_id: cleanMemberId,
    email: cleanEmail,
    full_name: cleanName,
    name: cleanName,
    role: cleanRole,
    status: cleanStatus,
    updated_at: new Date().toISOString()
  };

  if (!sb) {
    report.errors.push("Klien Supabase belum terinisialisasi");
    return report;
  }

  // Jalur 1: Panggil RPC function `register_coop_account` di Supabase (jika sudah dibuat)
  try {
    const { data: rpcRes, error: rpcErr } = await sb.rpc("register_coop_account", {
      p_id: cleanId,
      p_member_id: cleanMemberId,
      p_email: cleanEmail,
      p_password: cleanPassword,
      p_full_name: cleanName,
      p_role: cleanRole,
      p_status: cleanStatus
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

  // Jalur 2: Daftarkan ke Supabase Authentication (`auth.signUp`) jika tersedia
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
            member_id: cleanMemberId
          }
        }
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

  // Jalur 3: Simpan / upsert ke tabel `public.profiles`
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

  // Jalur 4: Jika ada tabel `users` / `coop_users` / `anggota` di database, coba simpan juga
  const extraTables = ["users", "coop_users", "members", "anggota"];
  for (const tbl of extraTables) {
    try {
      const { error: tErr } = await sb
        .from(tbl)
        .upsert(recordData, { onConflict: "id" });
      if (!tErr) {
        report.usersTableSaved = true;
      }
    } catch (_) {
      // Abaikan jika tabel tidak ada di skema proyek
    }
  }

  return report;
}
