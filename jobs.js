let allActiveJobsCache = [];

function getTenDaysLaterIso() {
  const tenDaysMs = 10 * 24 * 60 * 60 * 1000;
  return new Date(Date.now() + tenDaysMs).toISOString();
}

function getRemainingDaysText(expiresAtIso) {
  const diffMs = new Date(expiresAtIso).getTime() - Date.now();
  if (diffMs <= 0) return 'Expired';
  const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  return daysLeft === 1 ? '1 day left (auto-deletes)' : `${daysLeft} days left (auto-deletes)`;
}

async function initJobsModule() {
  await cleanupExpiredJobsAndLoad();
}

async function cleanupExpiredJobsAndLoad() {
  const listEl = document.getElementById('jobsListContainer');
  const countEl = document.getElementById('activeJobsCount');

  try {
    const sb = await getSupabaseClient();
    const nowIso = new Date().toISOString();

    // Auto-delete expired jobs (older than 10 days) so stale jobs never mislead applicants
    await sb.from('jobs').delete().lt('expires_at', nowIso);

    const { data, error } = await sb
      .from('jobs')
      .select('*')
      .gt('expires_at', nowIso)
      .order('created_at', { ascending: false });

    if (error) {
      if (listEl) {
        listEl.innerHTML = `<p style="color:#dc2626; font-size:14px;">Could not load jobs: ${escapeHtml(error.message)}</p>`;
      }
      return;
    }

    allActiveJobsCache = data || [];
    if (countEl) {
      countEl.textContent = `${allActiveJobsCache.length} Active Jobs`;
    }

    filterAndRenderJobs();
  } catch (err) {
    if (listEl) {
      listEl.innerHTML = `<p style="color:#dc2626; font-size:14px;">${escapeHtml(err.message)}</p>`;
    }
  }
}

async function handleCreateJob(event) {
  event.preventDefault();
  const statusEl = document.getElementById('jobStatusMsg');

  const title = document.getElementById('jobTitle').value.trim();
  const targetRole = document.getElementById('jobTargetRole').value;
  const location = document.getElementById('jobLocation').value.trim();
  const contactPhone = (document.getElementById('jobContactPhone')?.value || '').trim();
  const salaryInfo = document.getElementById('jobSalary').value.trim();
  const description = document.getElementById('jobDescription').value.trim();

  if (!title || !targetRole || !location || !contactPhone || !description) {
    if (statusEl) {
      statusEl.textContent = 'Please fill in job title, role, location, contact/WhatsApp number, and details.';
    }
    return;
  }

  try {
    if (statusEl) statusEl.textContent = 'Publishing job (valid for 10 days)...';
    const sb = await getSupabaseClient();

    const posterName =
      (currentProfileData && currentProfileData.full_name) || 'Industry Member';
    const posterRole =
      (currentProfileData && currentProfileData.role) || 'member';

    const { error } = await sb.from('jobs').insert({
      posted_by: currentUserId,
      poster_name: posterName,
      poster_role: posterRole,
      poster_phone: contactPhone,
      title: title,
      target_role: targetRole,
      location: location,
      salary_info: salaryInfo,
      description: description,
      expires_at: getTenDaysLaterIso()
    });

    if (error) {
      if (statusEl) statusEl.textContent = 'Failed to post job: ' + error.message;
      return;
    }

    if (typeof sendInAppNotificationToAllOthers === 'function') {
      await sendInAppNotificationToAllOthers(
        `New Job: ${title}`,
        `Role: ${formatRoleLabel(targetRole)} • Location: ${location}`
      );
    }

    if (typeof broadcastTeaserEmailToOthers === 'function') {
      await broadcastTeaserEmailToOthers(
        `New Job Alert: ${title}`,
        `Opening for ${formatRoleLabel(targetRole)}`
      );
    }

    document.getElementById('jobForm').reset();
    if (statusEl) {
      statusEl.textContent = 'Job posted! It will stay active for 10 days and auto-delete afterward.';
    }
    await cleanupExpiredJobsAndLoad();
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message;
  }
}

async function handleRepostJob(jobId) {
  const statusEl = document.getElementById('jobStatusMsg');
  const existing = allActiveJobsCache.find((j) => j.id === jobId);
  if (!existing) return;

  try {
    if (statusEl) statusEl.textContent = 'Reposting job for another 10 days...';
    const sb = await getSupabaseClient();

    const { error } = await sb.from('jobs').insert({
      posted_by: currentUserId,
      poster_name: (currentProfileData && currentProfileData.full_name) || existing.poster_name,
      poster_role: (currentProfileData && currentProfileData.role) || existing.poster_role,
      poster_phone: existing.poster_phone || (currentProfileData && currentProfileData.phone) || '',
      title: existing.title,
      target_role: existing.target_role,
      location: existing.location,
      salary_info: existing.salary_info || '',
      description: existing.description,
      expires_at: getTenDaysLaterIso()
    });

    if (error) {
      if (statusEl) statusEl.textContent = 'Repost failed: ' + error.message;
      return;
    }

    if (statusEl) statusEl.textContent = 'Job reposted with a fresh 10-day validity!';
    await cleanupExpiredJobsAndLoad();
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message;
  }
}

async function handleDeleteJob(jobId) {
  const statusEl = document.getElementById('jobStatusMsg');
  try {
    const sb = await getSupabaseClient();
    const { error } = await sb.from('jobs').delete().eq('id', jobId).eq('posted_by', currentUserId);
    if (error) {
      if (statusEl) statusEl.textContent = 'Could not remove job: ' + error.message;
      return;
    }
    if (statusEl) statusEl.textContent = 'Job removed.';
    await cleanupExpiredJobsAndLoad();
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message;
  }
}

function filterAndRenderJobs() {
  const query = (document.getElementById('jobSearchInput')?.value || '').trim().toLowerCase();
  const roleFilter = document.getElementById('jobRoleFilter')?.value || 'all';
  const listEl = document.getElementById('jobsListContainer');

  if (!listEl) return;

  const filtered = allActiveJobsCache.filter((job) => {
    const matchesRole = roleFilter === 'all' || job.target_role === roleFilter;
    const hay = `${job.title || ''} ${job.location || ''} ${job.description || ''} ${job.poster_name || ''} ${job.target_role || ''} ${job.poster_phone || ''}`.toLowerCase();
    const matchesQuery = !query || hay.includes(query);
    return matchesRole && matchesQuery;
  });

  if (!filtered.length) {
    listEl.innerHTML = '<p style="color:#64748b; font-size:14px;">No active jobs match your filter right now.</p>';
    return;
  }

  listEl.innerHTML = filtered
    .map((job) => {
      const isOwner = job.posted_by === currentUserId;
      const phoneValue = job.poster_phone || '';
      const phoneBadge = phoneValue
        ? `<a href="tel:${escapeHtml(phoneValue)}" style="font-size:13px; font-weight:600; color:#0f766e; text-decoration:none; background:#f0fdfa; padding:5px 10px; border-radius:6px; border:1px solid #99f6e4;">📞 ${escapeHtml(phoneValue)}</a>`
        : `<span style="font-size:12px; color:#94a3b8;">No contact number</span>`;

      const salaryPill = job.salary_info
        ? `<span style="display:inline-block; background:#ecfdf5; color:#047857; font-size:12.5px; font-weight:700; padding:3px 10px; border-radius:12px; border:1px solid #a7f3d0; margin-right:6px;">💰 ${escapeHtml(job.salary_info)}</span>`
        : '';

      const ownerActions = isOwner
        ? `<div style="display:flex; gap:8px; margin-top:12px; flex-wrap:wrap;">
             <button type="button" onclick="handleRepostJob('${escapeHtml(job.id)}')" class="btn btn-secondary" style="padding:6px 12px; font-size:12px;">↻ Repost (New 10 Days)</button>
             <button type="button" onclick="handleDeleteJob('${escapeHtml(job.id)}')" class="btn btn-outline" style="padding:6px 12px; font-size:12px; color:#dc2626; border-color:#fecaca;">Delete Now</button>
           </div>`
        : '';

      return `
        <div style="border:1px solid #e2e8f0; border-radius:10px; padding:16px; background:#ffffff;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
            <div>
              <h4 style="font-size:18px; color:#0f172a; margin-bottom:6px;">${escapeHtml(job.title)}</h4>
              ${salaryPill}
              <span style="display:inline-block; background:#eff6ff; color:#1d4ed8; font-size:12px; font-weight:600; padding:3px 9px; border-radius:12px; margin-right:6px;">
                For: ${escapeHtml(formatRoleLabel(job.target_role))}
              </span>
              <span style="display:inline-block; background:#fef3c7; color:#92400e; font-size:12px; font-weight:600; padding:3px 9px; border-radius:12px;">
                ⏳ ${escapeHtml(getRemainingDaysText(job.expires_at))}
              </span>
            </div>
            ${phoneBadge}
          </div>

          <p style="font-size:13.5px; color:#334155; margin-top:10px;">
            <strong>Location:</strong> ${escapeHtml(job.location)}
          </p>
          <p style="font-size:13.5px; color:#475569; margin-top:6px;">${escapeHtml(job.description)}</p>
          <p style="font-size:12px; color:#64748b; margin-top:10px;">
            Posted by <strong>${escapeHtml(job.poster_name)}</strong> (${escapeHtml(formatRoleLabel(job.poster_role))})
          </p>
          ${ownerActions}
        </div>
      `;
    })
    .join('');
}