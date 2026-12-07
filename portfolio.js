let currentUserId = null;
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
    rp_recycle: 'RP / Recycle Liner Plant',
    finishing: 'Finishing Dept',
    general: 'General Plant'
  };
  return map[dept] || '';
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"');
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
  currentProfileData = profile || {
    id: user.id,
    full_name: user.email.split('@')[0],
    role: 'operator',
    department: '',
    phone: '',
    email: user.email || '',
    company_name: '',
    bio: '',
    work_photos: '',
    avatar_url: '',
    cover_url: ''
  };

  if (user && user.email && !currentProfileData.email) {
    currentProfileData.email = user.email;
  }

  populateMyProfileForm(currentProfileData);
  await loadAllMembersDirectory();
}

function populateMyProfileForm(profile) {
  document.getElementById('profFullName').value = profile.full_name || '';
  document.getElementById('profRole').value = profile.role || 'operator';
  const deptEl = document.getElementById('profDepartment');
  if (deptEl) deptEl.value = profile.department || '';
  document.getElementById('profPhone').value = profile.phone || '';
  document.getElementById('profCompany').value = profile.company_name || '';
  document.getElementById('profBio').value = profile.bio || '';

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
  const photosJson = currentProfileData.work_photos || '[]';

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
        email: (currentProfileData && currentProfileData.email) || '',
        company_name: companyName,
        bio: bio,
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
    document.getElementById('userBadgeText').textContent = `${data.full_name} • ${formatRoleLabel(data.role)}`;
    document.getElementById('welcomeHeading').textContent = `Welcome, ${data.full_name}`;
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
      .select('id, full_name, role, department, phone, email, company_name, bio, work_photos, avatar_url, cover_url, created_at')
      .order('created_at', { ascending: false });

    if (error) {
      listEl.innerHTML = `<p style="color:#dc2626; font-size:14px;">Could not load members: ${escapeHtml(error.message)}</p>`;
      return;
    }

    allMembersCache = data || [];
    if (countEl) {
      countEl.textContent = `${allMembersCache.length} Active Members`;
    }

    filterAndRenderMembers();
  } catch (err) {
    listEl.innerHTML = `<p style="color:#dc2626; font-size:14px;">${escapeHtml(err.message)}</p>`;
  }
}

function filterAndRenderMembers() {
  const query = (document.getElementById('memberSearchInput')?.value || '').trim().toLowerCase();
  const roleFilter = document.getElementById('memberRoleFilter')?.value || 'all';
  const listEl = document.getElementById('membersListContainer');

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
      const waLink = buildWhatsAppUrl(m.phone);

      return `
        <div
          onclick="openMemberProfileModal('${escapeHtml(m.id)}')"
          style="border:1px solid #e2e8f0; border-radius:10px; padding:16px; background:#ffffff; cursor:pointer; display:flex; flex-direction:column; gap:10px; transition:0.15s;"
        >
          <div style="display:flex; align-items:center; gap:14px;">
            <img
              src="${escapeHtml(avatarSrc)}"
              alt="${escapeHtml(m.full_name || 'Member')}"
              style="width:60px; height:60px; border-radius:50%; object-fit:cover; border:2px solid #bfdbfe; flex-shrink:0; background:#eff6ff;"
            />
            <div style="min-width:0; flex:1;">
              <h4 style="font-size:16px; color:#0f172a; margin-bottom:3px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                ${escapeHtml(m.full_name || 'Member')}
              </h4>
              <span style="display:inline-block; background:#eff6ff; color:#1d4ed8; font-size:12px; font-weight:600; padding:2px 9px; border-radius:12px; margin-bottom:5px;">
                ${escapeHtml(formatRoleLabel(m.role))}
              </span>
              <p style="font-size:13px; color:#475569; margin:0; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">
                ${escapeHtml(machineSummary)}
              </p>
            </div>
          </div>

          <div onclick="event.stopPropagation()" style="border-top:1px solid #f1f5f9; padding-top:10px; display:flex; flex-direction:column; gap:6px; font-size:12.5px;">
            ${
              m.phone
                ? `<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                     <a href="tel:${escapeHtml(m.phone)}" style="color:#0f766e; font-weight:600; text-decoration:none; background:#f0fdfa; padding:4px 9px; border-radius:6px; border:1px solid #99f6e4;">
                       📞 ${escapeHtml(m.phone)}
                     </a>
                     ${
                       waLink
                         ? `<a href="${escapeHtml(waLink)}" target="_blank" rel="noopener noreferrer" style="color:#15803d; font-weight:600; text-decoration:none; background:#dcfce7; padding:4px 9px; border-radius:6px; border:1px solid #86efac;">
                              💬 WhatsApp
                            </a>`
                         : ''
                     }
                   </div>`
                : `<span style="color:#dc2626; font-weight:600;">📞 Phone number not added</span>`
            }
            ${
              m.email
                ? `<div style="color:#475569; word-break:break-all;">✉️ <a href="mailto:${escapeHtml(m.email)}" style="color:#1d4ed8; text-decoration:none;">${escapeHtml(m.email)}</a></div>`
                : ''
            }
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
  const waLink = buildWhatsAppUrl(member.phone);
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
            <h3 style="margin:0; font-size:20px; color:#0f172a;">${escapeHtml(member.full_name || 'Member')}</h3>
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
          ${
            member.email
              ? `<div>✉️ Email: <a href="mailto:${escapeHtml(member.email)}" style="color:#1d4ed8; font-weight:600; text-decoration:none;">${escapeHtml(member.email)}</a></div>`
              : ''
          }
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