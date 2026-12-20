// Helper to wait until window.sb is initialized
function getSupabaseClient() {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const timer = setInterval(() => {
      attempts++;
      if (window.sb) {
        clearInterval(timer);
        resolve(window.sb);
      } else if (attempts > 60) {
        clearInterval(timer);
        reject(new Error('Supabase connection timed out. Check URL and Public Key in supabase-client.js.'));
      }
    }, 100);
  });
}

const PPH_PENDING_REPLY_KEY = 'pph_pending_issue_reply_v1';

async function flushPendingIssueReply(sb, user, profile) {
  try {
    const raw = sessionStorage.getItem(PPH_PENDING_REPLY_KEY);
    if (!raw || !user) return;
    const pending = JSON.parse(raw);
    if (!pending || !pending.issueId || !pending.text) return;

    const authorName =
      (profile && profile.full_name) ||
      (user.user_metadata && user.user_metadata.full_name) ||
      (user.email ? user.email.split('@')[0] : 'Member');

    const { error } = await sb.from('answers').insert({
      issue_id: pending.issueId,
      user_id: user.id,
      author_name: authorName,
      body: pending.text
    });

    if (!error) {
      sessionStorage.removeItem(PPH_PENDING_REPLY_KEY);
    }
  } catch (err) {
    console.warn('Pending reply flush notice:', err);
  }
}

// Handle Login
async function handleLoginSubmit(event) {
  event.preventDefault();
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const statusEl = document.getElementById('authStatusMsg');

  try {
    if (statusEl) statusEl.textContent = 'Logging in...';
    const sb = await getSupabaseClient();

    const { data, error } = await sb.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      if (statusEl) statusEl.textContent = 'Login failed: ' + error.message;
      return;
    }

    if (data && data.session) {
      await flushPendingIssueReply(sb, data.session.user, null);
      if (statusEl) statusEl.textContent = 'Login successful! Redirecting...';
      const pendingRaw = sessionStorage.getItem(PPH_PENDING_REPLY_KEY);
      if (pendingRaw) {
        try {
          const p = JSON.parse(pendingRaw);
          if (p && p.issueId) {
            window.location.href = `app.html?tab=problems&issue=${encodeURIComponent(p.issueId)}`;
            return;
          }
        } catch (_) {}
      }
      window.location.href = 'app.html';
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message;
  }
}

// Handle Sign Up + Save Role & Department in profiles table
async function handleSignupSubmit(event) {
  event.preventDefault();

  const fullName = document.getElementById('signupName')?.value.trim() || '';
  const email = document.getElementById('signupEmail')?.value.trim() || '';
  const password = document.getElementById('signupPassword')?.value || '';
  const role = document.getElementById('signupRole')?.value || 'operator';
  const department = document.getElementById('signupDepartment')?.value || '';
  const statusEl = document.getElementById('authStatusMsg');

  try {
    if (statusEl) statusEl.textContent = 'Creating account...';
    const sb = await getSupabaseClient();

    const { data, error } = await sb.auth.signUp({
      email: email,
      password: password,
      options: {
        data: {
          full_name: fullName,
          role: role,
          department: department
        }
      }
    });

    if (error) {
      if (statusEl) statusEl.textContent = error.message;
      return;
    }

    const createdUser = data && data.user ? data.user : null;

    if (createdUser && data.session) {
      await sb.from('profiles').upsert({
        id: createdUser.id,
        full_name: fullName,
        role: role,
        department: department || null
      });
      await flushPendingIssueReply(sb, createdUser, { full_name: fullName });
      if (statusEl) statusEl.textContent = 'Account created! Redirecting...';
      window.location.href = 'app.html';
      return;
    }

    if (statusEl) {
      statusEl.textContent =
        'Account created! Please check your email to confirm your account, then log in.';
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = err && err.message ? err.message : String(err);
    console.error('Signup error:', err);
  }
}

// Protect private pages like app.html (allows guest view on ?issue= or ?tab=problems)
async function requireAuthAndLoadUser() {
  try {
    const sb = await getSupabaseClient();
    const { data, error } = await sb.auth.getSession();

    if (error || !data.session) {
      const params = new URLSearchParams(location.search);
      const allowGuest = params.has('issue') || params.get('tab') === 'problems';
      if (allowGuest) {
        return { user: null, profile: null, guest: true };
      }
      window.location.href = 'index.html';
      return null;
    }

    const user = data.session.user;

    let { data: profile } = await sb
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    if (!profile) {
      const metaName =
        (user.user_metadata && user.user_metadata.full_name) || user.email.split('@')[0];
      const metaRole =
        (user.user_metadata && user.user_metadata.role) || 'operator';
      const metaDept =
        (user.user_metadata && user.user_metadata.department) || null;

      const { data: created } = await sb
        .from('profiles')
        .upsert({
          id: user.id,
          full_name: metaName,
          role: metaRole,
          department: metaDept
        })
        .select()
        .single();

      profile = created;
    }

    if (profile && !profile.email && user.email) {
      profile.email = user.email;
    }

    await flushPendingIssueReply(sb, user, profile);
    return { user, profile, guest: false };
  } catch (err) {
    console.error(err);
    window.location.href = 'index.html';
    return null;
  }
}

// Logout helper
async function handleLogout() {
  try {
    const sb = await getSupabaseClient();
    await sb.auth.signOut();
  } finally {
    window.location.href = 'index.html';
  }
}

function extractPhotoPath(publicUrl) {
  if (!publicUrl || !publicUrl.includes('/portfolio-photos/')) return null;
  const parts = publicUrl.split('/portfolio-photos/');
  if (!parts[1]) return null;
  return decodeURIComponent(parts[1].split('?')[0]);
}

async function handleDeleteOwnAccount() {
  const confirmed = window.confirm(
    'Are you sure you want to permanently delete your profile, uploaded photos, and account? This action cannot be undone.'
  );
  if (!confirmed) return;

  const statusEl = document.getElementById('portfolioStatusMsg');
  if (statusEl) {
    statusEl.textContent = 'Deleting your profile and account...';
  }

  try {
    const sb = await getSupabaseClient();

    if (typeof currentProfileData !== 'undefined' && currentProfileData) {
      const galleryUrls =
        typeof parsePhotoUrls === 'function'
          ? parsePhotoUrls(currentProfileData.work_photos)
          : [];
      const allUrls = [
        ...galleryUrls,
        currentProfileData.avatar_url,
        currentProfileData.cover_url
      ].filter(Boolean);

      const pathsToRemove = allUrls.map(extractPhotoPath).filter(Boolean);
      if (pathsToRemove.length > 0) {
        await sb.storage.from('portfolio-photos').remove(pathsToRemove);
      }
    }

    const { error } = await sb.rpc('delete_own_account');
    if (error) {
      if (statusEl) statusEl.textContent = 'Could not delete account: ' + error.message;
      else alert('Could not delete account: ' + error.message);
      return;
    }

    await sb.auth.signOut();
    alert('Your profile and account have been permanently deleted.');
    window.location.href = 'index.html';
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message;
    else alert(err.message);
  }
}

const pphNotifState = {
  items: [],
  unread: 0
};

function pphEscapeText(val) {
  return typeof escapeHtml === 'function'
    ? escapeHtml(val)
    : String(val || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function toggleNotificationPanel(event) {
  if (event) event.stopPropagation();
  const panel = document.getElementById('pphNotifDropdown');
  if (!panel) return;
  const currentlyOpen = panel.style.display === 'block';
  panel.style.display = currentlyOpen ? 'none' : 'block';
}

document.addEventListener('click', (event) => {
  const panel = document.getElementById('pphNotifDropdown');
  const btn = document.getElementById('pphNotifBtn');
  if (!panel || !btn) return;
  if (!panel.contains(event.target) && !btn.contains(event.target)) {
    panel.style.display = 'none';
  }
});

function renderPphNotifBadge() {
  const badge = document.getElementById('pphNotifBadge');
  if (!badge) return;
  if (pphNotifState.unread > 0) {
    badge.style.display = 'inline-block';
    badge.textContent = pphNotifState.unread > 99 ? '99+' : String(pphNotifState.unread);
  } else {
    badge.style.display = 'none';
    badge.textContent = '0';
  }
}

function renderPphNotifList() {
  const listEl = document.getElementById('pphNotifList');
  if (!listEl) return;

  if (!pphNotifState.items.length) {
    listEl.innerHTML = '<p style="color:#64748b; margin:0;">No notifications yet.</p>';
    return;
  }

  listEl.innerHTML = pphNotifState.items
    .map(
      (n, idx) => `
      <div
        onclick="openPphNotifItem(${idx})"
        style="padding:9px 10px; border-radius:8px; border:1px solid #e2e8f0; background:${n.read ? '#ffffff' : '#eff6ff'}; cursor:pointer; display:flex; flex-direction:column; gap:3px;"
      >
        <div style="font-weight:700; color:#0f172a; font-size:12.5px;">${pphEscapeText(n.actorName)}</div>
        <div style="color:#334155; font-size:12.5px;">${pphEscapeText(n.message)}</div>
        <div style="color:#64748b; font-size:11px;">${pphEscapeText(n.timeText)}</div>
      </div>
    `
    )
    .join('');
}

function openPphNotifItem(index) {
  const item = pphNotifState.items[index];
  if (!item) return;

  if (!item.read) {
    item.read = true;
    pphNotifState.unread = Math.max(0, pphNotifState.unread - 1);
    renderPphNotifBadge();
  }
  renderPphNotifList();

  if (item.targetTab) {
    if (typeof switchWorkspaceTab === 'function') {
      switchWorkspaceTab(item.targetTab);
    } else if (typeof window.showWorkspaceSection === 'function') {
      window.showWorkspaceSection(item.targetTab);
    }
  }

  const panel = document.getElementById('pphNotifDropdown');
  if (panel) panel.style.display = 'none';
}

function markAllNotificationsRead() {
  pphNotifState.items.forEach((n) => {
    n.read = true;
  });
  pphNotifState.unread = 0;
  renderPphNotifBadge();
  renderPphNotifList();
}

function pushNamedNotification({ actorName, message, targetTab = 'members' }) {
  const name = (actorName && String(actorName).trim()) || 'Member';
  const msg = String(message || '').trim();
  if (!msg) return;

  pphNotifState.items.unshift({
    actorName: name,
    message: msg,
    targetTab: targetTab,
    read: false,
    timeText: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  });

  if (pphNotifState.items.length > 50) {
    pphNotifState.items.pop();
  }

  pphNotifState.unread += 1;
  renderPphNotifBadge();
  renderPphNotifList();

  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      const pop = new Notification(`PolyPack Hub — ${name}`, { body: msg });
      pop.onclick = () => {
        window.focus();
        if (typeof switchWorkspaceTab === 'function') switchWorkspaceTab(targetTab);
        else if (typeof window.showWorkspaceSection === 'function') window.showWorkspaceSection(targetTab);
      };
    } catch (_) {}
  }
}

async function startPolyPackRealtimeAlerts() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }

  if (typeof getSupabaseClient !== 'function') return;

  try {
    const sb = await getSupabaseClient();
    if (!sb || typeof sb.channel !== 'function') return;

    if (window.pphNotifChannel && typeof sb.removeChannel === 'function') {
      await sb.removeChannel(window.pphNotifChannel);
    }

    const channel = sb
      .channel('polypack-hub-named-alerts')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'profiles' }, (payload) => {
        const row = payload && payload.new;
        if (!row) return;
        const name = row.full_name || row.email || 'New Member';
        pushNamedNotification({
          actorName: name,
          message: `${name} joined PolyPack Hub.`,
          targetTab: 'members'
        });
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'jobs' }, (payload) => {
        const row = payload && payload.new;
        if (!row) return;
        const name = row.posted_by_name || row.author_name || row.full_name || 'Member';
        const title = row.title || row.job_title || 'a job opening';
        pushNamedNotification({
          actorName: name,
          message: `${name} posted a job: ${title}`,
          targetTab: 'jobs'
        });
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'problems' }, (payload) => {
        const row = payload && payload.new;
        if (!row) return;
        const name = row.author_name || row.posted_by_name || row.full_name || 'Member';
        const title = row.title || row.issue_title || 'a machine problem';
        pushNamedNotification({
          actorName: name,
          message: `${name} posted a problem: ${title}`,
          targetTab: 'problems'
        });
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'answers' }, (payload) => {
        const row = payload && payload.new;
        if (!row) return;
        const name = row.author_name || row.replied_by_name || row.full_name || 'Member';
        pushNamedNotification({
          actorName: name,
          message: `${name} replied with an answer.`,
          targetTab: 'problems'
        });
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'market_listings' }, (payload) => {
        const row = payload && payload.new;
        if (!row) return;
        const name = row.seller_name || row.author_name || 'Member';
        const part = row.item_title || row.title || 'a spare part';
        pushNamedNotification({
          actorName: name,
          message: `${name} posted spare part: ${part}`,
          targetTab: 'parts'
        });
      })
      .subscribe();

    window.pphNotifChannel = channel;
  } catch (err) {
    console.warn('Realtime notification setup notice:', err);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  renderPphNotifBadge();
  renderPphNotifList();
  startPolyPackRealtimeAlerts();
});