let allIssuesCache = [];

function hasMarketingSpam(text) {
  const clean = String(text || '').toLowerCase();
  const blockedWords = [
    'buy now', 'discount', 'price per kg', 'wholesale rate', 'rate card',
    'spare part sale', 'order now', 'free sample', 'catalogue', 'catalog'
  ];
  return blockedWords.some((word) => clean.includes(word));
}

function extractStoragePathFromUrl(publicUrl) {
  if (!publicUrl || !publicUrl.includes('/portfolio-photos/')) return null;
  const parts = publicUrl.split('/portfolio-photos/');
  if (!parts[1]) return null;
  return decodeURIComponent(parts[1].split('?')[0]);
}

async function notifyAllOtherMembers(titleText, bodyText) {
  try {
    const sb = await getSupabaseClient();
    if (typeof currentUserId === 'undefined' || !currentUserId) return;

    const { data: members, error } = await sb
      .from('profiles')
      .select('id')
      .neq('id', currentUserId);

    if (error || !members || !members.length) return;

    const rows = members.map((m) => ({
      recipient_id: m.id,
      title: titleText,
      body: (bodyText || '').slice(0, 120),
      is_read: false
    }));

    await sb.from('notifications').insert(rows);
  } catch (err) {
    console.error('notifyAllOtherMembers error:', err);
  }
}

async function initTroubleshootingModule() {
  // Auto-clean notifications older than 30 days to conserve free storage
  try {
    const sb = await getSupabaseClient();
    const thirtyDaysAgoIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    await sb.from('notifications').delete().lt('created_at', thirtyDaysAgoIso);
  } catch (_) {}

  await cleanupExpiredIssuesAndLoad();
  await loadNotificationsList();
}

async function cleanupExpiredIssuesAndLoad() {
  const listEl = document.getElementById('issuesListContainer');
  try {
    const sb = await getSupabaseClient();
    const nowIso = new Date().toISOString();

    await sb.from('machine_issues').delete().lt('expires_at', nowIso);

    const { data: expiredPhotoIssues } = await sb
      .from('machine_issues')
      .select('id, photo_url')
      .neq('photo_url', '')
      .lt('photo_expires_at', nowIso);

    if (expiredPhotoIssues && expiredPhotoIssues.length) {
      for (const item of expiredPhotoIssues) {
        const storagePath = extractStoragePathFromUrl(item.photo_url);
        if (storagePath) {
          await sb.storage.from('portfolio-photos').remove([storagePath]);
        }
        await sb.from('machine_issues').update({ photo_url: '' }).eq('id', item.id);
      }
    }

    const { data: issues, error } = await sb
      .from('machine_issues')
      .select('*')
      .gt('expires_at', nowIso)
      .order('created_at', { ascending: false });

    if (error) {
      if (listEl) {
        listEl.innerHTML = `<p style="color:#dc2626; font-size:14px;">Could not load machine problems: ${escapeHtml(error.message)}</p>`;
      }
      return;
    }

    allIssuesCache = issues || [];
    window.pphIssues = allIssuesCache;
    await renderIssuesList();
  } catch (err) {
    if (listEl) {
      listEl.innerHTML = `<p style="color:#dc2626; font-size:14px;">${escapeHtml(err.message)}</p>`;
    }
  }
}

async function handleCreateMachineIssue(event) {
  event.preventDefault();
  const statusEl = document.getElementById('issueStatusMsg');

  const machineName = document.getElementById('issueMachineName').value.trim();
  const problemTitle = document.getElementById('issueTitle').value.trim();
  const description = document.getElementById('issueDescription').value.trim();
  const photoInput = document.getElementById('issuePhotoInput');
  const file = photoInput && photoInput.files ? photoInput.files[0] : null;

  if (hasMarketingSpam(`${problemTitle} ${description}`)) {
    statusEl.textContent =
      'Technical Help only: promotional/sales text is not allowed here. Use Spare Parts for selling.';
    return;
  }

  try {
    statusEl.textContent = 'Posting machine problem...';
    const sb = await getSupabaseClient();
    let photoUrl = '';

    if (file) {
      if (typeof verifyImageBeforeUpload === 'function') {
        const check = await verifyImageBeforeUpload(file);
        if (!check.ok) {
          statusEl.textContent = check.reason;
          return;
        }
      }

      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const filePath = `issues/${currentUserId}/${Date.now()}_${safeName}`;
      const { error: upErr } = await sb.storage
        .from('portfolio-photos')
        .upload(filePath, file, { upsert: false });

      if (upErr) {
        statusEl.textContent = 'Photo upload failed: ' + upErr.message;
        return;
      }

      const { data: pub } = sb.storage.from('portfolio-photos').getPublicUrl(filePath);
      photoUrl = (pub && pub.publicUrl) || '';
    }

    const nowMs = Date.now();
    const photoExpiresAt = new Date(nowMs + 10 * 24 * 60 * 60 * 1000).toISOString();
    const textExpiresAt = new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();
    const authorName = (currentProfileData && currentProfileData.full_name) || 'Member';

    const { error } = await sb.from('machine_issues').insert({
      created_by: currentUserId,
      author_name: authorName,
      author_role: (currentProfileData && currentProfileData.role) || 'operator',
      author_phone: (currentProfileData && currentProfileData.phone) || '',
      machine_name: machineName,
      problem_title: problemTitle,
      description: description,
      photo_url: photoUrl,
      photo_expires_at: photoExpiresAt,
      expires_at: textExpiresAt
    });

    if (error) {
      statusEl.textContent = 'Failed to post problem: ' + error.message;
      return;
    }

    // Notify all other members about the new machine problem
    await notifyAllOtherMembers(
      `New Machine Problem (${machineName}): ${problemTitle}`,
      `${authorName}: ${description}`
    );

    if (typeof broadcastTeaserEmailToOthers === 'function') {
      await broadcastTeaserEmailToOthers(
        `Machine Technical Alert: ${machineName}`,
        `${problemTitle}`
      );
    }

    document.getElementById('machineIssueForm').reset();
    statusEl.textContent = 'Problem posted! All members notified. Photos auto-delete after 10 days.';
    await cleanupExpiredIssuesAndLoad();
  } catch (err) {
    statusEl.textContent = err.message;
  }
}

function getActiveUserIdSafe() {
  if (typeof currentUserId !== 'undefined' && currentUserId) return currentUserId;
  if (window.currentUserId) return window.currentUserId;
  return '';
}

function openGuestLoginForPendingReply(issueId, message) {
  const key = window.pphPendingReplyKey || 'pph_pending_issue_reply_v1';
  sessionStorage.setItem(
    key,
    JSON.stringify({
      issueId: String(issueId),
      text: String(message || '').trim(),
      createdAt: Date.now()
    })
  );

  if (typeof openAuthModal === 'function') {
    openAuthModal('login');
    return;
  }

  window.location.href = `index.html?next=${encodeURIComponent(`app.html?tab=problems&issue=${issueId}`)}`;
}

async function renderIssuesList() {
  const listEl = document.getElementById('issuesListContainer');
  const query = (document.getElementById('issueSearchInput')?.value || '').trim().toLowerCase();
  if (!listEl) return;

  const filtered = allIssuesCache.filter((item) => {
    const hay = `${item.machine_name || ''} ${item.problem_title || ''} ${item.description || ''} ${item.author_name || ''}`.toLowerCase();
    return !query || hay.includes(query);
  });

  if (!filtered.length) {
    listEl.innerHTML = '<p style="color:#64748b; font-size:14px;">No machine problems posted yet.</p>';
    return;
  }

  const sb = await getSupabaseClient();
  const issueIds = filtered.map((i) => i.id);
  const { data: replies } = await sb
    .from('issue_replies')
    .select('*')
    .in('issue_id', issueIds)
    .order('created_at', { ascending: true });

  const repliesByIssue = {};
  (replies || []).forEach((r) => {
    if (!repliesByIssue[r.issue_id]) repliesByIssue[r.issue_id] = [];
    repliesByIssue[r.issue_id].push(r);
  });

  listEl.innerHTML = filtered
    .map((item) => {
      const itemReplies = repliesByIssue[item.id] || [];
      const repliesHtml = itemReplies.length
        ? itemReplies
            .map(
              (r) => `
              <div style="background:#f8fafc; border-left:3px solid #1d4ed8; padding:8px 11px; border-radius:6px; margin-top:6px;">
                <div style="font-size:12px; font-weight:600; color:#0f172a;">
                  ${escapeHtml(r.replier_name)} <span style="color:#64748b; font-weight:400;">(${escapeHtml(formatRoleLabel(r.replier_role))})</span>
                </div>
                <div style="font-size:13.5px; color:#334155; margin-top:2px;">${escapeHtml(r.message)}</div>
              </div>
            `
            )
            .join('')
        : '<p style="font-size:12px; color:#94a3b8; margin-top:6px;">No replies yet. Be the first to share a solution.</p>';

      return `
        <div
          data-issue-id="${escapeHtml(item.id)}"
          data-issue-title="${escapeHtml(item.problem_title || '')}"
          data-issue-machine="${escapeHtml(item.machine_name || '')}"
          style="border:1px solid #e2e8f0; border-radius:10px; padding:16px; background:#ffffff;"
        >
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
            <div>
              <span style="display:inline-block; background:#eff6ff; color:#1d4ed8; font-size:12px; font-weight:600; padding:3px 9px; border-radius:12px; margin-bottom:5px;">
                ⚙️ ${escapeHtml(item.machine_name)}
              </span>
              <h4 style="font-size:17px; color:#0f172a;">${escapeHtml(item.problem_title)}</h4>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <button
                type="button"
                class="btn btn-outline"
                style="padding:5px 10px; font-size:12px;"
                data-action="share"
                data-issue-id="${escapeHtml(item.id)}"
                data-issue-title="${escapeHtml(item.problem_title || '')}"
                data-issue-machine="${escapeHtml(item.machine_name || '')}"
              >
                🔗 Share
              </button>
              ${
                item.author_phone
                  ? `<a href="tel:${escapeHtml(item.author_phone)}" style="font-size:12.5px; font-weight:600; color:#0f766e; text-decoration:none; background:#f0fdfa; padding:5px 10px; border-radius:6px; border:1px solid #99f6e4;">
                       📞 ${escapeHtml(item.author_phone)}
                     </a>`
                  : ''
              }
            </div>
          </div>

          <p style="font-size:13.5px; color:#334155; margin-top:8px;">${escapeHtml(item.description)}</p>

          ${
            item.photo_url
              ? `<img src="${escapeHtml(item.photo_url)}" alt="Machine problem photo" style="max-width:280px; max-height:190px; object-fit:cover; border-radius:8px; border:1px solid #cbd5e1; margin-top:10px; display:block; cursor:zoom-in;" />`
              : ''
          }

          <p style="font-size:12px; color:#64748b; margin-top:8px;">
            Posted by <strong>${escapeHtml(item.author_name)}</strong> (${escapeHtml(formatRoleLabel(item.author_role))})
          </p>

          <div style="margin-top:12px; padding-top:10px; border-top:1px dashed #e2e8f0;">
            <strong style="font-size:12.5px; color:#0f172a;">Answers & Replies (${itemReplies.length})</strong>
            ${repliesHtml}

            <div style="display:flex; gap:8px; margin-top:10px;">
              <input
                id="replyInput-${escapeHtml(item.id)}"
                type="text"
                placeholder="Write your solution or reply..."
                style="flex:1; padding:8px 10px; border:1px solid #cbd5e1; border-radius:6px; font-size:13px;"
              />
              <button
                type="button"
                class="btn btn-primary"
                style="padding:7px 14px; font-size:12.5px;"
                onclick="handleSendIssueReply('${escapeHtml(item.id)}', '${escapeHtml(item.created_by)}', '${escapeHtml(item.problem_title)}')"
              >
                Reply
              </button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  // Restore any draft reply saved before guest login
  try {
    const key = window.pphPendingReplyKey || 'pph_pending_issue_reply_v1';
    const raw = sessionStorage.getItem(key);
    if (raw) {
      const pending = JSON.parse(raw);
      if (pending && pending.issueId && pending.text) {
        const draftInput = document.getElementById(`replyInput-${pending.issueId}`);
        if (draftInput && !draftInput.value) {
          draftInput.value = pending.text;
        }
      }
    }
  } catch (_) {}
}

async function handleSendIssueReply(issueId, issueOwnerId, issueTitle) {
  const inputEl = document.getElementById(`replyInput-${issueId}`);
  const msg = (inputEl ? inputEl.value : '').trim();
  if (!msg) return;

  if (hasMarketingSpam(msg)) {
    alert('Please keep technical replies helpful and free of sales promotions.');
    return;
  }

  const activeUserId = getActiveUserIdSafe();
  if (!activeUserId) {
    openGuestLoginForPendingReply(issueId, msg);
    return;
  }

  try {
    const sb = await getSupabaseClient();
    const senderName = (currentProfileData && currentProfileData.full_name) || 'Member';
    const senderRole = (currentProfileData && currentProfileData.role) || 'mechanic';

    const { error } = await sb.from('issue_replies').insert({
      issue_id: issueId,
      replied_by: activeUserId,
      replier_name: senderName,
      replier_role: senderRole,
      message: msg
    });

    if (error) {
      alert('Could not send reply: ' + error.message);
      return;
    }

    const key = window.pphPendingReplyKey || 'pph_pending_issue_reply_v1';
    sessionStorage.removeItem(key);

    // Notify all other members when someone answers a problem
    await notifyAllOtherMembers(
      `Answer on: ${issueTitle}`,
      `${senderName}: ${msg}`
    );

    inputEl.value = '';
    await renderIssuesList();
  } catch (err) {
    alert(err.message);
  }
}

async function loadNotificationsList() {
  const badgeEl = document.getElementById('notifBadgeBtn');
  const listEl = document.getElementById('notificationsListBox');
  const activeUserId = getActiveUserIdSafe();
  if (!activeUserId) return;

  try {
    const sb = await getSupabaseClient();
    const { data, error } = await sb
      .from('notifications')
      .select('*')
      .eq('recipient_id', activeUserId)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) return;

    const list = data || [];
    const unreadCount = list.filter((n) => !n.is_read).length;

    if (badgeEl) {
      badgeEl.textContent = unreadCount > 0 ? `🔔 (${unreadCount})` : '🔔';
    }

    if (!listEl) return;
    if (!list.length) {
      listEl.innerHTML = '<p style="font-size:13px; color:#64748b;">No notifications yet.</p>';
      return;
    }

    listEl.innerHTML = list
      .map(
        (n) => `
        <div
          onclick="switchWorkspaceTab('techchat')"
          style="padding:10px 12px; border-radius:8px; border:1px solid #e2e8f0; background:${n.is_read ? '#ffffff' : '#eff6ff'}; cursor:pointer;"
        >
          <div style="font-size:13px; font-weight:600; color:#0f172a;">${escapeHtml(n.title)}</div>
          <div style="font-size:12px; color:#475569; margin-top:2px;">${escapeHtml(n.body)}</div>
        </div>
      `
      )
      .join('');
  } catch (_) {}
}

async function toggleNotificationsPanel() {
  switchWorkspaceTab('notifications');
  const activeUserId = getActiveUserIdSafe();
  if (!activeUserId) return;

  try {
    const sb = await getSupabaseClient();
    await sb
      .from('notifications')
      .update({ is_read: true })
      .eq('recipient_id', activeUserId)
      .eq('is_read', false);
    await loadNotificationsList();
  } catch (_) {}
}

function requestBrowserNotificationPermission() {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
}

function triggerLocalBrowserNotification(titleText, bodyText, targetTab = 'techchat') {
  if (!('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    const notif = new Notification(titleText || 'PolyPack Hub', {
      body: bodyText || 'New update on PolyPack Hub. Click to open.',
      tag: 'polypack-' + Date.now()
    });

    notif.onclick = function () {
      window.focus();
      if (typeof switchWorkspaceTab === 'function') {
        switchWorkspaceTab(targetTab);
      }
      notif.close();
    };
  } catch (err) {
    console.error('Browser notification error:', err);
  }
}

let lastNotifiedId = null;

async function startRealtimeBrowserAlerts() {
  requestBrowserNotificationPermission();

  try {
    const sb = await getSupabaseClient();
    const activeUserId = getActiveUserIdSafe();
    if (!activeUserId) return;

    // Realtime subscription for new notifications inserted for activeUserId
    sb.channel('polypack-user-alerts')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `recipient_id=eq.${activeUserId}`
        },
        async (payload) => {
          const row = payload && payload.new;
          if (!row || row.id === lastNotifiedId) return;
          lastNotifiedId = row.id;

          const titleLower = String(row.title || '').toLowerCase();
          const targetTab = titleLower.includes('job') ? 'jobs' : 'techchat';

          triggerLocalBrowserNotification(row.title, row.body, targetTab);
          if (typeof loadNotificationsList === 'function') {
            await loadNotificationsList();
          }
        }
      )
      .subscribe();
  } catch (err) {
    console.error('Realtime alert setup failed:', err);
  }
}