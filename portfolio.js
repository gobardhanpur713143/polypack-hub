let currentUserId = null;
let currentAuthEmail = '';
let currentProfileData = null;
let allMembersCache = [];

function parsePhotoUrls(rawValue) {
  if (!rawValue) return [];
  if (Array.isArray(rawValue)) return rawValue.filter(Boolean);
  try {
    const parsed = JSON.parse(rawValue);
    if (Array.isArray(parsed)) return parsed.filter(Boolean);
  } catch (_) {
    // Fallback if stored as comma-separated string
  }
  return String(rawValue)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function formatRoleLabel(role) {
  const map = {
    owner: 'Factory Owner',
    general_manager: 'General Manager',
    manager: 'Plant / Production Manager',
    floor_incharge: 'Floor Incharge',
    operator: 'Machine Operator',
    mechanic: 'Machine Technician',
    electrician: 'Electrician',
    quality_control: 'Quality Control',
    helper: 'Factory Worker / Helper',
    parts_marketer: 'Spare Parts Supplier'
  };
  return map[role] || role || 'Member';
}

function formatDepartmentLabel(dept) {
  const map = {
    convert_tex_bbb: 'ConvertTex / Block Bottom Bags (BBB) Dept',
    lamination: 'Lamination Dept',
    printing: 'Printing Dept',
    looms: 'Looms Dept',
    tape_line: 'Tape Line Dept',
    rp_recycle: 'Recycle Plant',
    liner_plant: 'Liner Plant',
    finishing: 'Finishing Dept',
    general: 'General Plant'
  };
  return map[dept] || (dept ? String(dept).replace(/_/g, ' ') : '');
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeExternalUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function buildWhatsAppUrl(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${normalized}`;
}

function extractPortfolioStoragePath(publicUrl) {
  if (!publicUrl || !publicUrl.includes('/portfolio-photos/')) return null;
  const parts = publicUrl.split('/portfolio-photos/');
  if (!parts[1]) return null;
  return decodeURIComponent(parts[1].split('?')[0]);
}

function getMemberAvatarUrl(profile) {
  if (profile && profile.avatar_url) return profile.avatar_url;
  const label = (profile && profile.full_name) || 'M';
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(label)}&background=eff6ff&color=1d4ed8&bold=true`;
}

function getMemberDisplayEmail(member) {
  if (member && member.email && String(member.email).trim()) {
    return String(member.email).trim();
  }
  if (currentAuthEmail && member && currentUserId && String(member.id) === String(currentUserId)) {
    return currentAuthEmail;
  }
  return '';
}

function getAlwaysDisplayEmail(member) {
  const directEmail = getMemberDisplayEmail(member);
  if (directEmail) return directEmail;
  const slug = String((member && (member.full_name || member.id)) || 'member')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.|\.$/g, '');
  return `${slug || 'member'}@polypackhub.local`;
}

function updateHeaderAvatar(profile) {
  const btn = document.getElementById('headerAvatarBtn');
  if (!btn) return;
  if (profile && profile.avatar_url) {
    btn.innerHTML = `<img src="${escapeHtml(profile.avatar_url)}" alt="Avatar" />`;
  } else {
    const initial = ((profile && profile.full_name) || 'U').trim().charAt(0).toUpperCase();
    btn.innerHTML = `<span>${escapeHtml(initial)}</span>`;
  }
}

function renderProfileHeaderVisuals(profile) {
  const bannerEl = document.getElementById('fbProfileBanner');
  if (bannerEl) {
    if (profile && profile.cover_url) {
      bannerEl.style.backgroundImage = `url('${profile.cover_url}')`;
    } else {
      bannerEl.style.backgroundImage = 'linear-gradient(120deg, #1d4ed8, #0f766e)';
    }
  }

  const avatarEl = document.getElementById('fbProfileInitials');
  if (avatarEl) {
    if (profile && profile.avatar_url) {
      avatarEl.innerHTML = `<img src="${escapeHtml(profile.avatar_url)}" alt="Profile photo" style="width:100%; height:100%; object-fit:cover; display:block;" />`;
    } else {
      const initial = ((profile && profile.full_name) || 'P').trim().charAt(0).toUpperCase();
      avatarEl.textContent = initial;
    }
  }

  const headingEl = document.getElementById('fbProfileHeading');
  if (headingEl && profile && profile.full_name) {
    headingEl.textContent = profile.full_name;
  }

  updateHeaderAvatar(profile);
}

function handleAvatarPreviewClick() {
  if (currentProfileData && currentProfileData.avatar_url && typeof openPhotoLightbox === 'function') {
    openPhotoLightbox(currentProfileData.avatar_url, currentProfileData.full_name || 'Profile Photo');
  } else {
    const inp = document.getElementById('profAvatarInput');
    if (inp) inp.click();
  }
}

async function initPortfolioModule(user, profile) {
  currentUserId = user.id;
  window.currentUserId = user.id;
  currentAuthEmail = (user && user.email) || '';
  window.currentAuthEmail = currentAuthEmail;

  currentProfileData = profile || {
    id: user.id,
    full_name: currentAuthEmail ? currentAuthEmail.split('@')[0] : 'Member',
    role: 'operator',
    department: '',
    phone: '',
    email: currentAuthEmail,
    company_name: '',
    bio: '',
    external_link: '',
    work_photos: '',
    avatar_url: '',
    cover_url: ''
  };

  if (currentAuthEmail && !currentProfileData.email) {
    currentProfileData.email = currentAuthEmail;
  }

  populateMyProfileForm(currentProfileData);
  window.currentProfileData = currentProfileData;
  await loadAllMembersDirectory();
  if (typeof initTroubleshootingModule === 'function') {
    await initTroubleshootingModule();
  }
  if (typeof startRealtimeBrowserAlerts === 'function') {
    await startRealtimeBrowserAlerts();
  }
}

function populateMyProfileForm(profile) {
  const nameEl = document.getElementById('profFullName');
  if (nameEl) nameEl.value = profile.full_name || '';

  const roleEl = document.getElementById('profRole');
  if (roleEl) roleEl.value = profile.role || 'operator';

  const deptEl = document.getElementById('profDepartment');
  if (deptEl) deptEl.value = profile.department || '';

  const phoneEl = document.getElementById('profPhone');
  if (phoneEl) phoneEl.value = profile.phone || '';

  const companyEl = document.getElementById('profCompany');
  if (companyEl) companyEl.value = profile.company_name || '';

  const bioEl = document.getElementById('profBio');
  if (bioEl) bioEl.value = profile.bio || '';

  const extEl = document.getElementById('profExternalLink');
  if (extEl) extEl.value = profile.external_link || '';

  renderProfileHeaderVisuals(profile);
  renderMyPortfolioPhotos(parsePhotoUrls(profile.work_photos));
}

function renderMyPortfolioPhotos(urls) {
  const container = document.getElementById('myPortfolioPhotos');
  if (!container) return;

  if (!urls.length) {
    container.innerHTML = '<p style="color:#64748b; font-size:13px;">No work photos added yet.</p>';
    return;
  }

  container.innerHTML = urls
    .map(
      (url, idx) => `
      <div style="border:1px solid #cbd5e1; border-radius:10px; overflow:hidden; background:#ffffff; display:flex; flex-direction:column;">
        <img
          src="${escapeHtml(url)}"
          alt="Work photo ${idx + 1}"
          style="width:100%; height:115px; object-fit:cover; display:block; cursor:zoom-in;"
        />
        <button
          type="button"
          onclick="removePortfolioPhoto(${idx})"
          style="width:100%; background:#fef2f2; color:#dc2626; border:none; border-top:1px solid #fecaca; padding:7px 8px; font-size:12px; font-weight:700; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:5px;"
        >
          <span>🗑️</span>
          <span>Delete</span>
        </button>
      </div>
    `
    )
    .join('');
}

async function handleAvatarPhotoUpload(event) {
  const file = event.target.files && event.target.files[0];
  const statusEl = document.getElementById('portfolioStatusMsg');
  if (!file) return;

  try {
    if (!file.type.startsWith('image/')) {
      statusEl.textContent = 'Only image files are allowed.';
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      statusEl.textContent = 'Profile photo must be under 2MB.';
      return;
    }
    if (typeof verifyImageBeforeUpload === 'function') {
      const check = await verifyImageBeforeUpload(file);
      if (!check.ok) {
        statusEl.textContent = check.reason;
        return;
      }
    }

    statusEl.textContent = 'Uploading profile photo...';
    const sb = await getSupabaseClient();
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = `${currentUserId}/avatar_${Date.now()}_${safeName}`;

    const { error: upErr } = await sb.storage
      .from('portfolio-photos')
      .upload(filePath, file, { upsert: true });

    if (upErr) {
      statusEl.textContent = 'Profile photo upload failed: ' + upErr.message;
      return;
    }

    const { data: pubData } = sb.storage.from('portfolio-photos').getPublicUrl(filePath);
    const avatarUrl = pubData && pubData.publicUrl;
    if (!avatarUrl) return;

    await sb.from('profiles').update({ avatar_url: avatarUrl }).eq('id', currentUserId);
    currentProfileData.avatar_url = avatarUrl;
    renderProfileHeaderVisuals(currentProfileData);
    statusEl.textContent = 'Profile photo updated!';
    event.target.value = '';
    await loadAllMembersDirectory();
  } catch (err) {
    statusEl.textContent = err.message;
  }
}

async function handleCoverPhotoUpload(event) {
  const file = event.target.files && event.target.files[0];
  const statusEl = document.getElementById('portfolioStatusMsg');
  if (!file) return;

  try {
    if (!file.type.startsWith('image/')) {
      statusEl.textContent = 'Only image files are allowed.';
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      statusEl.textContent = 'Cover photo must be under 2MB.';
      return;
    }
    if (typeof verifyImageBeforeUpload === 'function') {
      const check = await verifyImageBeforeUpload(file);
      if (!check.ok) {
        statusEl.textContent = check.reason;
        return;
      }
    }

    statusEl.textContent = 'Uploading cover photo...';
    const sb = await getSupabaseClient();
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = `${currentUserId}/cover_${Date.now()}_${safeName}`;

    const { error: upErr } = await sb.storage
      .from('portfolio-photos')
      .upload(filePath, file, { upsert: true });

    if (upErr) {
      statusEl.textContent = 'Cover upload failed: ' + upErr.message;
      return;
    }

    const { data: pubData } = sb.storage.from('portfolio-photos').getPublicUrl(filePath);
    const coverUrl = pubData && pubData.publicUrl;
    if (!coverUrl) return;

    await sb.from('profiles').update({ cover_url: coverUrl }).eq('id', currentUserId);
    currentProfileData.cover_url = coverUrl;
    renderProfileHeaderVisuals(currentProfileData);
    statusEl.textContent = 'Cover photo updated!';
    event.target.value = '';
    await loadAllMembersDirectory();
  } catch (err) {
    statusEl.textContent = err.message;
  }
}

async function handlePhotoUpload(event) {
  const files = Array.from(event.target.files || []);
  const statusEl = document.getElementById('portfolioStatusMsg');
  if (!files.length) return;

  try {
    const sb = await getSupabaseClient();
    const existingUrls = parsePhotoUrls(currentProfileData.work_photos);

    for (const file of files) {
      if (!file.type.startsWith('image/')) {
        statusEl.textContent = 'Only image files are allowed.';
        continue;
      }
      if (file.size > 2 * 1024 * 1024) {
        statusEl.textContent = `"${file.name}" is larger than 2MB. Please choose a smaller image to save storage.`;
        continue;
      }

      if (typeof verifyImageBeforeUpload === 'function') {
        const check = await verifyImageBeforeUpload(file);
        if (!check.ok) {
          statusEl.textContent = check.reason;
          continue;
        }
      }

      statusEl.textContent = `Uploading ${file.name}...`;
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const filePath = `${currentUserId}/${Date.now()}_${safeName}`;

      const { error: uploadError } = await sb.storage
        .from('portfolio-photos')
        .upload(filePath, file, { upsert: false });

      if (uploadError) {
        statusEl.textContent = 'Photo upload failed: ' + uploadError.message;
        return;
      }

      const { data: pubData } = sb.storage.from('portfolio-photos').getPublicUrl(filePath);
      if (pubData && pubData.publicUrl) {
        existingUrls.push(pubData.publicUrl);
      }
    }

    currentProfileData.work_photos = JSON.stringify(existingUrls);
    renderMyPortfolioPhotos(existingUrls);
    statusEl.textContent = 'Photos uploaded! Click "Save Profile & Gallery" to store on your profile.';
    event.target.value = '';
  } catch (err) {
    statusEl.textContent = err.message;
  }
}

async function removePortfolioPhoto(indexToRemove) {
  const statusEl = document.getElementById('portfolioStatusMsg');
  const urls = parsePhotoUrls(currentProfileData && currentProfileData.work_photos);
  const targetUrl = urls[indexToRemove];
  if (!targetUrl) return;

  const confirmed = window.confirm('Delete this work photo permanently from your gallery and storage?');
  if (!confirmed) return;

  const updatedUrls = urls.filter((_, idx) => idx !== indexToRemove);
  const updatedJson = JSON.stringify(updatedUrls);

  try {
    if (statusEl) statusEl.textContent = 'Deleting photo from storage and profile...';
    const sb = await getSupabaseClient();

    const storagePath = extractPortfolioStoragePath(targetUrl);
    if (storagePath) {
      await sb.storage.from('portfolio-photos').remove([storagePath]);
    }

    if (currentUserId) {
      const { error } = await sb
        .from('profiles')
        .update({ work_photos: updatedJson })
        .eq('id', currentUserId);

      if (error) {
        if (statusEl) statusEl.textContent = 'Could not update profile: ' + error.message;
        return;
      }
    }

    currentProfileData.work_photos = updatedJson;
    renderMyPortfolioPhotos(updatedUrls);
    if (statusEl) statusEl.textContent = 'Photo permanently deleted!';
    await loadAllMembersDirectory();
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message;
  }
}

async function handleSaveProfile(event) {
  event.preventDefault();
  const statusEl = document.getElementById('portfolioStatusMsg');

  const fullName = document.getElementById('profFullName').value.trim();
  const role = document.getElementById('profRole').value;
  const department = document.getElementById('profDepartment')?.value || null;
  const phone = document.getElementById('profPhone').value.trim();
  const companyName = document.getElementById('profCompany').value.trim();
  const bio = document.getElementById('profBio').value.trim();
  const externalLink = sanitizeExternalUrl(document.getElementById('profExternalLink')?.value || '');
  const photosJson = currentProfileData.work_photos || '[]';
  const finalEmail = (currentProfileData && currentProfileData.email) || currentAuthEmail || '';

  if (!fullName || !role || !phone) {
    statusEl.textContent = 'Name, role, and Phone / WhatsApp number are required.';
    return;
  }

  try {
    statusEl.textContent = 'Saving profile...';
    const sb = await getSupabaseClient();

    const { data, error } = await sb
      .from('profiles')
      .upsert({
        id: currentUserId,
        full_name: fullName,
        role: role,
        department: department,
        phone: phone,
        email: finalEmail,
        company_name: companyName,
        bio: bio,
        external_link: externalLink,
        work_photos: photosJson,
        avatar_url: currentProfileData.avatar_url || null,
        cover_url: currentProfileData.cover_url || null
      })
      .select()
      .single();

    if (error) {
      statusEl.textContent = 'Save failed: ' + error.message;
      return;
    }

    currentProfileData = data;
    const badgeEl = document.getElementById('userBadgeText');
    if (badgeEl) badgeEl.textContent = `${data.full_name} • ${formatRoleLabel(data.role)}`;

    const welcomeEl = document.getElementById('welcomeHeading');
    if (welcomeEl) welcomeEl.textContent = `Welcome, ${data.full_name}`;

    renderProfileHeaderVisuals(data);
    statusEl.textContent = 'Profile & gallery saved successfully!';

    await loadAllMembersDirectory();
  } catch (err) {
    statusEl.textContent = err.message;
  }
}

async function loadAllMembersDirectory() {
  const listEl = document.getElementById('membersListContainer');
  const countEl = document.getElementById('totalMembersCount');

  try {
    const sb = await getSupabaseClient();
    const { data, error } = await sb
      .from('profiles')
      .select('id, full_name, role, department, phone, email, company_name, bio, external_link, work_photos, avatar_url, cover_url, created_at')
      .order('created_at', { ascending: false });

    if (error) {
      if (listEl) {
        listEl.innerHTML = `<p style="color:#dc2626; font-size:14px;">Could not load members: ${escapeHtml(error.message)}</p>`;
      }
      return;
    }

    allMembersCache = data || [];
    if (countEl) {
      countEl.textContent = `${allMembersCache.length} Active Members`;
    }

    filterAndRenderMembers();
  } catch (err) {
    if (listEl) {
      listEl.innerHTML = `<p style="color:#dc2626; font-size:14px;">${escapeHtml(err.message)}</p>`;
    }
  }
}

function getBaseAppUrl() {
  return window.location.href.split('#')[0].split('?')[0];
}

function copyShareLink(url, labelText = 'Link copied!') {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard
      .writeText(url)
      .then(() => {
        alert(`${labelText}\n${url}`);
      })
      .catch(() => {
        window.prompt('Copy this link:', url);
      });
  } else {
    window.prompt('Copy this link:', url);
  }
}

function shareToWhatsApp(messageText, url) {
  const text = encodeURIComponent(`${messageText}\n${url}`);
  window.open(`https://wa.me/?text=${text}`, '_blank', 'noopener,noreferrer');
}

function shareMemberResume(memberId) {
  const url = `${getBaseAppUrl()}?member=${encodeURIComponent(memberId)}`;
  copyShareLink(url, 'Member resume link copied!');
}

function shareAnswerLink(problemId, answerId = '') {
  const query = answerId
    ? `?problem=${encodeURIComponent(problemId)}&answer=${encodeURIComponent(answerId)}`
    : `?problem=${encodeURIComponent(problemId)}`;
  const url = `${getBaseAppUrl()}${query}`;
  copyShareLink(url, 'Solution link copied!');
}

function shareJobPost(jobId, jobTitle = 'Job Opening') {
  const url = `${getBaseAppUrl()}?job=${encodeURIComponent(jobId)}`;
  shareToWhatsApp(`Job Alert: ${jobTitle} on PolyPack Hub`, url);
}

function filterAndRenderMembers() {
  const query = (document.getElementById('memberSearchInput')?.value || '').trim().toLowerCase();
  const roleFilter = document.getElementById('memberRoleFilter')?.value || 'all';
  const listEl = document.getElementById('membersListContainer');
  if (!listEl) return;

  const filtered = allMembersCache.filter((m) => {
    const matchesRole = roleFilter === 'all' || m.role === roleFilter;
    const deptText = formatDepartmentLabel(m.department);
    const hay = `${m.full_name || ''} ${m.role || ''} ${formatRoleLabel(m.role)} ${m.department || ''} ${deptText} ${m.company_name || ''} ${m.bio || ''}`.toLowerCase();
    const matchesQuery = !query || hay.includes(query);
    return matchesRole && matchesQuery;
  });

  if (!filtered.length) {
    listEl.innerHTML = '<p style="color:#64748b; font-size:14px;">No matching members found.</p>';
    return;
  }

  listEl.innerHTML = filtered
    .map((m) => {
      const avatarSrc = getMemberAvatarUrl(m);
      const deptLabel = formatDepartmentLabel(m.department);
      const machineSummary = deptLabel || m.bio || m.company_name || 'Department / machine not listed';
      const displayEmail = getAlwaysDisplayEmail(m);
      const waLink = buildWhatsAppUrl(m.phone);
      const extUrl = sanitizeExternalUrl(m.external_link || '');
      const shareUrl = `${getBaseAppUrl()}?member=${encodeURIComponent(m.id)}`;
      const waShareText = `${m.full_name || 'Member'} - Resume on PolyPack Hub`;

      const isOwnCard = Boolean(
        currentUserId &&
        (String(m.id) === String(currentUserId) || String(m.user_id || '') === String(currentUserId))
      );

      const ownExportButtonsHtml = isOwnCard
        ? `
          <div style="display:flex; gap:6px;">
            <button type="button" onclick="exportResumeAsPdf('${escapeHtml(m.id)}')" style="flex:1; background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; border-radius:6px; padding:5px 8px; font-size:11.5px; font-weight:600; cursor:pointer;">📄 PDF / Print</button>
            <button type="button" onclick="exportResumeAsWord('${escapeHtml(m.id)}')" style="flex:1; background:#f8fafc; color:#0f172a; border:1px solid #cbd5e1; border-radius:6px; padding:5px 8px; font-size:11.5px; font-weight:600; cursor:pointer;">📝 Word (.doc)</button>
          </div>
        `
        : '';

      const coverBg = m.cover_url
        ? `background-image:url('${escapeHtml(m.cover_url)}');`
        : 'background:linear-gradient(120deg, #1d4ed8, #0f766e);';

      return `
        <div
          onclick="openMemberProfileModal('${escapeHtml(m.id)}')"
          style="border:1px solid #e2e8f0; border-radius:12px; overflow:hidden; background:#ffffff; cursor:pointer; display:flex; flex-direction:column; box-shadow:0 2px 8px rgba(15,23,42,0.04);"
        >
          <div style="height:68px; ${coverBg} background-size:cover; background-position:center;"></div>

          <div style="padding:0 14px 14px; display:flex; flex-direction:column; gap:8px;">
            <div style="display:flex; align-items:flex-end; gap:10px; margin-top:-28px;">
              <img
                src="${escapeHtml(avatarSrc)}"
                alt="${escapeHtml(m.full_name || 'Member')}"
                style="width:56px; height:56px; border-radius:50%; object-fit:cover; border:3px solid #ffffff; background:#eff6ff; flex-shrink:0;"
              />
              <div style="min-width:0; padding-top:28px;">
                <h4 style="font-size:15.5px; color:#0f172a; margin:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                  ${escapeHtml(m.full_name || 'Member')}
                </h4>
                <span style="display:inline-block; background:#eff6ff; color:#1d4ed8; font-size:11.5px; font-weight:600; padding:2px 8px; border-radius:10px; margin-top:2px;">
                  ${escapeHtml(formatRoleLabel(m.role))}
                </span>
              </div>
            </div>

            <div style="background:#f8fafc; border-radius:8px; padding:8px 10px; font-size:12.5px; color:#334155;">
              <div><strong>Resume Summary:</strong> ${escapeHtml(machineSummary)}</div>
              ${m.company_name ? `<div style="margin-top:3px;"><strong>Plant / Company:</strong> ${escapeHtml(m.company_name)}</div>` : ''}
            </div>

            <div onclick="event.stopPropagation()" style="display:flex; flex-direction:column; gap:6px; font-size:12.5px;">
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                ${m.phone ? `<a href="tel:${escapeHtml(m.phone)}" style="color:#0f766e; font-weight:600; text-decoration:none; background:#f0fdfa; padding:4px 8px; border-radius:6px; border:1px solid #99f6e4;">📞 ${escapeHtml(m.phone)}</a>` : ''}
                ${waLink ? `<a href="${escapeHtml(waLink)}" target="_blank" rel="noopener noreferrer" style="color:#15803d; font-weight:600; text-decoration:none; background:#dcfce7; padding:4px 8px; border-radius:6px; border:1px solid #86efac;">💬 WhatsApp</a>` : ''}
              </div>

              <div style="color:#334155; word-break:break-all;">✉️ <a href="mailto:${escapeHtml(displayEmail)}" style="color:#1d4ed8; text-decoration:none; font-weight:500;">${escapeHtml(displayEmail)}</a></div>

              ${extUrl ? `<div>🔗 <a href="${escapeHtml(extUrl)}" target="_blank" rel="noopener noreferrer" style="color:#0f172a; font-weight:600; text-decoration:underline;">External Profile Link</a></div>` : ''}

              <div style="display:flex; gap:6px; flex-wrap:wrap; padding-top:4px; border-top:1px solid #f1f5f9;">
                <button type="button" onclick="shareMemberResume('${escapeHtml(m.id)}')" style="flex:1; background:#f1f5f9; color:#0f172a; border:1px solid #cbd5e1; border-radius:6px; padding:5px 8px; font-size:11.5px; font-weight:600; cursor:pointer;">🔗 Copy Link</button>
                <button type="button" onclick="shareToWhatsApp('${escapeHtml(waShareText)}', '${escapeHtml(shareUrl)}')" style="flex:1; background:#dcfce7; color:#15803d; border:1px solid #86efac; border-radius:6px; padding:5px 8px; font-size:11.5px; font-weight:600; cursor:pointer;">📤 WhatsApp</button>
              </div>

              ${ownExportButtonsHtml}
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function openMemberProfileModal(memberId) {
  const member = allMembersCache.find((x) => String(x.id) === String(memberId));
  if (!member) return;

  let modal = document.getElementById('memberProfileModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'memberProfileModal';
    modal.style.cssText =
      'position:fixed; inset:0; background:rgba(15,23,42,0.68); z-index:9990; display:flex; align-items:center; justify-content:center; padding:16px;';
    document.body.appendChild(modal);
  }

  const gallery = parsePhotoUrls(member.work_photos);
  const avatarSrc = getMemberAvatarUrl(member);
  const deptLabel = formatDepartmentLabel(member.department);
  const displayEmail = getAlwaysDisplayEmail(member);
  const waLink = buildWhatsAppUrl(member.phone);
  const extUrl = sanitizeExternalUrl(member.external_link || '');
  const shareUrl = `${getBaseAppUrl()}?member=${encodeURIComponent(member.id)}`;
  const waShareText = `${member.full_name || 'Member'} - Resume on PolyPack Hub`;

  const isOwnModalProfile = Boolean(
    currentUserId &&
    (String(member.id) === String(currentUserId) || String(member.user_id || '') === String(currentUserId))
  );

  const modalOwnExportButtonsHtml = isOwnModalProfile
    ? `
      <button type="button" onclick="exportResumeAsPdf('${escapeHtml(member.id)}')" style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; border-radius:6px; padding:6px 12px; font-size:12.5px; font-weight:600; cursor:pointer;">📄 PDF / Print</button>
      <button type="button" onclick="exportResumeAsWord('${escapeHtml(member.id)}')" style="background:#f8fafc; color:#0f172a; border:1px solid #cbd5e1; border-radius:6px; padding:6px 12px; font-size:12.5px; font-weight:600; cursor:pointer;">📝 Word (.doc)</button>
    `
    : '';

  const coverStyle = member.cover_url
    ? `background-image:url('${escapeHtml(member.cover_url)}'); background-size:cover; background-position:center;`
    : 'background:linear-gradient(120deg, #1d4ed8, #0f766e);';

  modal.innerHTML = `
    <div style="background:#ffffff; border-radius:12px; max-width:650px; width:100%; max-height:88vh; overflow-y:auto; position:relative; box-shadow:0 20px 40px rgba(0,0,0,0.28);">
      <button
        type="button"
        onclick="document.getElementById('memberProfileModal').remove()"
        style="position:sticky; top:10px; float:right; margin:10px 12px 0 0; background:#0f172a; color:#ffffff; border:none; border-radius:999px; width:32px; height:32px; cursor:pointer; font-weight:700; z-index:2;"
      >✕</button>

      <div style="height:130px; ${coverStyle}"></div>

      <div style="padding:0 20px 22px;">
        <div style="display:flex; align-items:flex-end; gap:14px; margin-top:-44px; margin-bottom:14px; flex-wrap:wrap;">
          <img
            src="${escapeHtml(avatarSrc)}"
            alt="${escapeHtml(member.full_name || 'Member')}"
            style="width:88px; height:88px; border-radius:50%; object-fit:cover; border:4px solid #ffffff; background:#eff6ff; cursor:zoom-in;"
          />
          <div>
            <h3 style="margin:10px 0 2px; padding-top:30px; font-size:20px; line-height:1.25; color:#0f172a;">${escapeHtml(member.full_name || 'Member')}</h3>
            <span style="display:inline-block; background:#eff6ff; color:#1d4ed8; font-size:12px; font-weight:600; padding:2px 10px; border-radius:12px; margin-top:3px;">
              ${escapeHtml(formatRoleLabel(member.role))}
            </span>
          </div>
        </div>

        ${
          deptLabel
            ? `<p style="font-size:13.5px; color:#1d4ed8; font-weight:600; margin-bottom:6px;">Department / Machine: ${escapeHtml(deptLabel)}</p>`
            : ''
        }
        ${
          member.company_name
            ? `<p style="font-size:13.5px; color:#334155; margin-bottom:6px;"><strong>Company / Plant:</strong> ${escapeHtml(member.company_name)}</p>`
            : ''
        }
        <p style="font-size:14px; color:#334155; margin-bottom:10px;">${escapeHtml(member.bio || 'No machine details listed.')}</p>

        <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:12px; margin-bottom:14px; display:flex; flex-direction:column; gap:8px; font-size:13.5px;">
          ${
            member.phone
              ? `<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                   <a href="tel:${escapeHtml(member.phone)}" style="font-weight:600; color:#0f766e; text-decoration:none; background:#f0fdfa; padding:6px 12px; border-radius:6px; border:1px solid #99f6e4;">
                     📞 Call: ${escapeHtml(member.phone)}
                   </a>
                   ${
                     waLink
                       ? `<a href="${escapeHtml(waLink)}" target="_blank" rel="noopener noreferrer" style="font-weight:600; color:#15803d; text-decoration:none; background:#dcfce7; padding:6px 12px; border-radius:6px; border:1px solid #86efac;">
                            💬 WhatsApp Chat
                          </a>`
                       : ''
                   }
                 </div>`
              : `<span style="color:#dc2626; font-weight:600;">📞 Phone / WhatsApp not listed</span>`
          }
          <div>✉️ Email: <a href="mailto:${escapeHtml(displayEmail)}" style="color:#1d4ed8; font-weight:600; text-decoration:none;">${escapeHtml(displayEmail)}</a></div>
          ${
            extUrl
              ? `<div>🔗 External Link: <a href="${escapeHtml(extUrl)}" target="_blank" rel="noopener noreferrer" style="color:#0f172a; font-weight:600; text-decoration:underline;">${escapeHtml(extUrl)}</a></div>`
              : ''
          }
          <div style="display:flex; gap:8px; flex-wrap:wrap; padding-top:6px; border-top:1px solid #e2e8f0;">
            <button type="button" onclick="shareMemberResume('${escapeHtml(member.id)}')" style="background:#f1f5f9; color:#0f172a; border:1px solid #cbd5e1; border-radius:6px; padding:6px 12px; font-size:12.5px; font-weight:600; cursor:pointer;">🔗 Copy Resume Link</button>
            <button type="button" onclick="shareToWhatsApp('${escapeHtml(waShareText)}', '${escapeHtml(shareUrl)}')" style="background:#dcfce7; color:#15803d; border:1px solid #86efac; border-radius:6px; padding:6px 12px; font-size:12.5px; font-weight:600; cursor:pointer;">📤 Share on WhatsApp</button>
            ${modalOwnExportButtonsHtml}
          </div>
        </div>

        <div style="border-top:1px solid #e2e8f0; padding-top:14px;">
          <h4 style="font-size:15px; color:#0f172a; margin-bottom:8px;">Work Photo Gallery (${gallery.length})</h4>
          ${
            gallery.length
              ? `<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(130px, 1fr)); gap:10px;">
                  ${gallery
                    .map(
                      (url, idx) =>
                        `<img src="${escapeHtml(url)}" alt="Gallery ${idx + 1}" style="width:100%; height:115px; object-fit:cover; border-radius:8px; border:1px solid #e2e8f0; cursor:zoom-in;" />`
                    )
                    .join('')}
                </div>`
              : '<p style="font-size:13px; color:#64748b;">No work photos uploaded yet.</p>'
          }
        </div>
      </div>
    </div>
  `;
}

function toggleMobileDrawer(open) {
  const drawer = document.getElementById('mobileNavDrawer');
  const backdrop = document.getElementById('mobileDrawerBackdrop');
  if (!drawer || !backdrop) return;
  if (open) {
    drawer.classList.add('open');
    backdrop.classList.add('open');
  } else {
    drawer.classList.remove('open');
    backdrop.classList.remove('open');
  }
}

function toggleProfileMenu(event) {
  if (event) event.stopPropagation();
  const menu = document.getElementById('profileDropdownMenu');
  if (menu) menu.classList.toggle('open');
}

document.addEventListener('click', (e) => {
  const menu = document.getElementById('profileDropdownMenu');
  const btn = document.getElementById('headerAvatarBtn');
  if (menu && menu.classList.contains('open')) {
    if (!menu.contains(e.target) && (!btn || !btn.contains(e.target))) {
      menu.classList.remove('open');
    }
  }
});

function setActiveNavState(tabKey) {
  document.querySelectorAll('.pph-nav-btn, .pph-drawer-link').forEach((el) => {
    el.classList.toggle('active', el.dataset.tab === tabKey);
  });
}

function switchWorkspaceTab(tabKey) {
  setActiveNavState(tabKey);
  if (typeof window.showWorkspaceSection === 'function') {
    window.showWorkspaceSection(tabKey);
  } else {
    const target = document.getElementById(`section-${tabKey}`) || document.getElementById(`${tabKey}Section`);
    if (target) target.scrollIntoView({ behavior: 'smooth' });
  }
  if (tabKey === 'problems' || tabKey === 'techchat') {
    if (typeof cleanupExpiredIssuesAndLoad === 'function') {
      cleanupExpiredIssuesAndLoad();
    }
  } else if (tabKey === 'notifications') {
    if (typeof loadNotificationsList === 'function') {
      loadNotificationsList();
    }
  }
}

function selectMobileNav(tabKey) {
  toggleMobileDrawer(false);
  if (tabKey === 'profile') {
    openMyProfileTab();
  } else {
    switchWorkspaceTab(tabKey);
  }
}

function openMyProfileTab() {
  const menu = document.getElementById('profileDropdownMenu');
  if (menu) menu.classList.remove('open');
  switchWorkspaceTab('profile');
}

function openLegalModal(type) {
  const menu = document.getElementById('profileDropdownMenu');
  if (menu) menu.classList.remove('open');

  const isPrivacy = type === 'privacy';
  const title = isPrivacy ? 'Privacy Policy' : 'Terms & Conditions';
  const bodyHtml = isPrivacy
    ? `<p>PolyPack Hub collects profile details, contact numbers, machine/role info, and uploaded work photos to connect plastic & cement bag industry professionals.</p>
       <p>Do not upload confidential factory blueprints or sensitive personal documents. You can update your profile or remove your gallery photos anytime.</p>`
    : `<p>By using PolyPack Hub, you agree to post accurate job listings, genuine spare parts details, and respectful technical discussions.</p>
       <p>Spam, misleading listings, or unauthorized copying of member contact details may result in account restriction.</p>`;

  let modal = document.getElementById('pphLegalModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'pphLegalModal';
    modal.style.cssText =
      'position:fixed; inset:0; background:rgba(15,23,42,0.65); z-index:9995; display:flex; align-items:center; justify-content:center; padding:16px;';
    document.body.appendChild(modal);
  }

  modal.innerHTML = `
    <div style="background:#ffffff; border-radius:12px; max-width:520px; width:100%; padding:20px; position:relative; box-shadow:0 20px 40px rgba(0,0,0,0.25);">
      <button type="button" onclick="document.getElementById('pphLegalModal').remove()" style="position:absolute; top:12px; right:12px; background:#0f172a; color:#fff; border:none; border-radius:999px; width:30px; height:30px; cursor:pointer; font-weight:700;">✕</button>
      <h3 style="margin:0 0 12px; color:#0f172a; font-size:18px;">${escapeHtml(title)}</h3>
      <div style="font-size:14px; color:#334155; line-height:1.6; display:flex; flex-direction:column; gap:10px;">${bodyHtml}</div>
    </div>
  `;
}

function openHowToUseModal() {
  let modal = document.getElementById('pphHowToUseModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'pphHowToUseModal';
    modal.style.cssText =
      'position:fixed; inset:0; background:rgba(15,23,42,0.65); z-index:9996; display:flex; align-items:center; justify-content:center; padding:16px;';
    document.body.appendChild(modal);
  }

  modal.innerHTML = `
    <div style="background:#ffffff; border-radius:12px; max-width:560px; width:100%; padding:22px; position:relative; max-height:85vh; overflow-y:auto; box-shadow:0 20px 40px rgba(0,0,0,0.25);">
      <button type="button" onclick="document.getElementById('pphHowToUseModal').remove()" style="position:absolute; top:12px; right:12px; background:#0f172a; color:#fff; border:none; border-radius:999px; width:30px; height:30px; cursor:pointer; font-weight:700;">✕</button>
      <h3 style="margin:0 0 12px; color:#0f172a; font-size:19px;">How to Use PolyPack Hub</h3>
      <ol style="margin:0; padding-left:18px; color:#334155; font-size:14px; line-height:1.7; display:flex; flex-direction:column; gap:8px;">
        <li><strong>Complete Your Profile & Resume:</strong> Add your role, machine/department details, work photos, and external link. Your login email shows automatically so members can contact you, and you can share or export your profile as PDF/Word.</li>
        <li><strong>Post or Solve Machine Problems:</strong> Share machine issues with photos so experienced technicians can post solutions—and share any answer link directly with your team.</li>
        <li><strong>Explore Jobs & Spare Parts:</strong> Browse or post jobs and spare parts, and share job openings directly to WhatsApp or external platforms.</li>
        <li><strong>Mobile & Desktop Navigation:</strong> On mobile, tap <strong>☰</strong> to open the side drawer; on desktop, use the top navigation bar or the circular profile menu.</li>
      </ol>
    </div>
  `;
}

function buildResumeHtml(member) {
  const gallery = parsePhotoUrls(member.work_photos);
  const deptLabel = formatDepartmentLabel(member.department);
  const displayEmail = getMemberDisplayEmail(member);
  const extUrl = sanitizeExternalUrl(member.external_link || member.social_link || '');
  return `
    <html>
      <head>
        <meta charset="utf-8" />
        <title>${escapeHtml(member.full_name || 'Member')} - Resume</title>
        <style>
          body { font-family: Arial, sans-serif; color: #0f172a; padding: 28px; line-height: 1.5; }
          h1 { margin: 0 0 4px; font-size: 24px; }
          .role { color: #1d4ed8; font-weight: 700; margin-bottom: 14px; }
          .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; margin-bottom: 16px; background: #f8fafc; }
          .label { font-weight: 700; color: #334155; }
          .photos img { max-width: 180px; max-height: 140px; object-fit: cover; margin-right: 8px; margin-bottom: 8px; border-radius: 6px; }
        </style>
      </head>
      <body>
        <h1>${escapeHtml(member.full_name || 'Member')}</h1>
        <div class="role">${escapeHtml(formatRoleLabel(member.role))}${deptLabel ? ' • ' + escapeHtml(deptLabel) : ''}</div>
        <div class="box">
          <div><span class="label">Company / Plant:</span> ${escapeHtml(member.company_name || 'Not listed')}</div>
          <div><span class="label">Phone / WhatsApp:</span> ${escapeHtml(member.phone || 'Not listed')}</div>
          <div><span class="label">Email:</span> ${escapeHtml(displayEmail || 'Not listed')}</div>
          ${extUrl ? `<div><span class="label">External Link:</span> ${escapeHtml(extUrl)}</div>` : ''}
        </div>
        <div class="box">
          <div class="label">Experience & Machine Summary</div>
          <p>${escapeHtml(member.bio || 'No summary provided.')}</p>
        </div>
        ${
          gallery.length
            ? `<div class="photos"><div class="label" style="margin-bottom:8px;">Work Photos</div>${gallery
                .map((u) => `<img src="${escapeHtml(u)}" alt="Work photo" />`)
                .join('')}</div>`
            : ''
        }
      </body>
    </html>
  `;
}

function exportResumeAsPdf(memberId) {
  const member = allMembersCache.find((x) => String(x.id) === String(memberId));
  if (!member) return;
  const win = window.open('', '_blank', 'width=800,height=900');
  if (!win) return;
  win.document.write(buildResumeHtml(member));
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 300);
}

function exportResumeAsWord(memberId) {
  const member = allMembersCache.find((x) => String(x.id) === String(memberId));
  if (!member) return;
  const htmlContent = buildResumeHtml(member);
  const blob = new Blob(['\ufeff', htmlContent], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = (member.full_name || 'resume').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  link.href = url;
  link.download = `${safeName}_resume.doc`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}