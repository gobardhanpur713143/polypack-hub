let allMarketListingsCache = [];

function normalizeExternalUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  return 'https://' + clean;
}

function getSparePartCategoryLabel(catValue, machineText) {
  const map = {
    other: 'Other / Any Machine',
    spare_parts: 'General Spare Parts',
    looms: 'Looms',
    tape_line: 'Tape Line',
    convert_tex_bbb: 'ConvertTex / BBB',
    lamination: 'Lamination',
    printing: 'Printing',
    rp_recycle: 'Recycle Plant',
    liner_plant: 'Liner Plant',
    finishing: 'Finishing'
  };
  const base = map[catValue] || catValue || 'Other / Any Machine';
  const extra = String(machineText || '').trim();
  return extra && !base.toLowerCase().includes(extra.toLowerCase())
    ? `${base} • ${extra}`
    : extra || base;
}

async function initMarketModule() {
  await cleanupExpiredMarketAndLoad();
}

async function cleanupExpiredMarketAndLoad() {
  const listEl = document.getElementById('marketListingsContainer');
  try {
    const sb = await getSupabaseClient();
    const nowIso = new Date().toISOString();

    // Auto-cleanup expired spare parts listings & their photos after 30 days
    const { data: expiredItems } = await sb
      .from('market_listings')
      .select('id, photo_url')
      .lt('expires_at', nowIso);

    if (expiredItems && expiredItems.length) {
      for (const item of expiredItems) {
        if (item.photo_url && typeof extractStoragePathFromUrl === 'function') {
          const path = extractStoragePathFromUrl(item.photo_url);
          if (path) {
            await sb.storage.from('portfolio-photos').remove([path]);
          }
        }
      }
      await sb.from('market_listings').delete().lt('expires_at', nowIso);
    }

    const { data, error } = await sb
      .from('market_listings')
      .select('*')
      .gt('expires_at', nowIso)
      .order('created_at', { ascending: false });

    if (error) {
      if (listEl) {
        listEl.innerHTML = `<p style="color:#dc2626; font-size:13px;">Could not load spare parts: ${escapeHtml(error.message)}</p>`;
      }
      return;
    }

    allMarketListingsCache = data || [];
    filterAndRenderMarketListings();
  } catch (err) {
    if (listEl) {
      listEl.innerHTML = `<p style="color:#dc2626; font-size:13px;">${escapeHtml(err.message)}</p>`;
    }
  }
}

async function handleCreateMarketListing(event) {
  event.preventDefault();
  const statusEl = document.getElementById('marketStatusMsg');

  const category = document.getElementById('marketCategory')?.value || 'other';
  const itemTitle = (document.getElementById('marketItemTitle')?.value || '').trim();
  const price = (document.getElementById('marketPrice')?.value || '').trim();
  const quantity = (document.getElementById('marketQuantity')?.value || '').trim();
  const machineOrBagType = (document.getElementById('marketMachineType')?.value || '').trim();
  const description = (document.getElementById('marketDescription')?.value || '').trim();
  const externalLink = normalizeExternalUrl(document.getElementById('marketExternalLink')?.value || '');
  const photoInput = document.getElementById('marketPhotoInput');
  const file = photoInput && photoInput.files ? photoInput.files[0] : null;

  const finalMachineLabel = machineOrBagType || getSparePartCategoryLabel(category, '');

  if (!itemTitle || !description) {
    if (statusEl) statusEl.textContent = 'Please fill in spare part name and details.';
    return;
  }

  try {
    if (statusEl) statusEl.textContent = 'Publishing spare part...';
    const sb = await getSupabaseClient();
    let photoUrl = '';

    if (file) {
      if (!file.type.startsWith('image/')) {
        if (statusEl) statusEl.textContent = 'Please select a valid image file.';
        return;
      }
      if (file.size > 2 * 1024 * 1024) {
        if (statusEl) statusEl.textContent = 'Product photo must be under 2MB.';
        return;
      }
      if (typeof verifyImageBeforeUpload === 'function') {
        const check = await verifyImageBeforeUpload(file);
        if (!check.ok) {
          if (statusEl) statusEl.textContent = check.reason;
          return;
        }
      }

      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const filePath = `market/${currentUserId}/${Date.now()}_${safeName}`;
      const { error: upErr } = await sb.storage
        .from('portfolio-photos')
        .upload(filePath, file, { upsert: false });

      if (upErr) {
        if (statusEl) statusEl.textContent = 'Photo upload failed: ' + upErr.message;
        return;
      }

      const { data: pub } = sb.storage.from('portfolio-photos').getPublicUrl(filePath);
      photoUrl = (pub && pub.publicUrl) || '';
    }

    const thirtyDaysLaterIso = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const sellerName =
      (currentProfileData && currentProfileData.full_name) ||
      (typeof currentAuthEmail !== 'undefined' && currentAuthEmail) ||
      'Member';

    const payload = {
      posted_by: currentUserId,
      seller_name: sellerName,
      seller_role: (currentProfileData && currentProfileData.role) || 'parts_marketer',
      seller_phone: (currentProfileData && currentProfileData.phone) || '',
      category: category,
      item_title: itemTitle,
      machine_or_bag_type: finalMachineLabel,
      price: price,
      quantity: quantity,
      description: description,
      photo_url: photoUrl,
      external_link: externalLink,
      expires_at: thirtyDaysLaterIso
    };

    let { error } = await sb.from('market_listings').insert(payload);

    // Fallback if price / quantity columns are not yet added in Supabase table
    if (error && /column .* (price|quantity)/i.test(error.message || '')) {
      const extraLines = [
        price ? `Price: ${price}` : '',
        quantity ? `Pieces: ${quantity}` : ''
      ]
        .filter(Boolean)
        .join(' | ');

      const fallbackPayload = {
        posted_by: payload.posted_by,
        seller_name: payload.seller_name,
        seller_role: payload.seller_role,
        seller_phone: payload.seller_phone,
        category: payload.category,
        item_title: payload.item_title,
        machine_or_bag_type: payload.machine_or_bag_type,
        description: extraLines ? `${extraLines}\n${payload.description}` : payload.description,
        photo_url: payload.photo_url,
        external_link: payload.external_link,
        expires_at: payload.expires_at
      };
      const retry = await sb.from('market_listings').insert(fallbackPayload);
      error = retry.error;
    }

    if (error) {
      if (statusEl) statusEl.textContent = 'Failed to publish: ' + error.message;
      return;
    }

    if (typeof pushNamedNotification === 'function') {
      pushNamedNotification({
        actorName: sellerName,
        message: `${sellerName} posted spare part: ${itemTitle}${price ? ` (${price})` : ''}`,
        targetTab: 'parts'
      });
    }

    document.getElementById('marketListingForm')?.reset();
    if (statusEl) statusEl.textContent = 'Spare part published! Active for 30 days.';
    await cleanupExpiredMarketAndLoad();
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message;
  }
}

async function handleDeleteMarketListing(listingId, photoUrl) {
  try {
    const sb = await getSupabaseClient();
    if (photoUrl && typeof extractStoragePathFromUrl === 'function') {
      const path = extractStoragePathFromUrl(photoUrl);
      if (path) {
        await sb.storage.from('portfolio-photos').remove([path]);
      }
    }
    await sb.from('market_listings').delete().eq('id', listingId).eq('posted_by', currentUserId);
    await cleanupExpiredMarketAndLoad();
  } catch (err) {
    alert(err.message);
  }
}

function filterAndRenderMarketListings() {
  const listEl = document.getElementById('marketListingsContainer');
  const query = (document.getElementById('marketSearchInput')?.value || '').trim().toLowerCase();
  const catFilter = document.getElementById('marketCategoryFilter')?.value || 'all';

  if (!listEl) return;

  const filtered = allMarketListingsCache.filter((item) => {
    const matchesCat = catFilter === 'all' || item.category === catFilter;
    const catText = getSparePartCategoryLabel(item.category, item.machine_or_bag_type);
    const hay = `${item.item_title || ''} ${catText} ${item.price || ''} ${item.quantity || ''} ${item.description || ''} ${item.seller_name || ''}`.toLowerCase();
    const matchesQuery = !query || hay.includes(query);
    return matchesCat && matchesQuery;
  });

  if (!filtered.length) {
    listEl.innerHTML = '<p style="color:#64748b; font-size:14px;">No spare parts match your filter yet.</p>';
    return;
  }

  listEl.innerHTML = filtered
    .map((item) => {
      const isMine = item.posted_by === currentUserId;
      const catText = getSparePartCategoryLabel(item.category, item.machine_or_bag_type);
      const catBadge = `<span style="display:inline-block; background:#eff6ff; color:#1d4ed8; font-size:11px; font-weight:600; padding:3px 9px; border-radius:12px;">🔩 ${escapeHtml(catText)}</span>`;

      const extBtn = item.external_link
        ? `<a href="${escapeHtml(item.external_link)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary" style="padding:6px 12px; font-size:12px; text-decoration:none; display:inline-block;">🔗 Open Website / Link</a>`
        : '';

      const deleteBtn = isMine
        ? `<button type="button" class="btn btn-outline" style="padding:6px 11px; font-size:12px; color:#dc2626; border-color:#fecaca;" onclick="handleDeleteMarketListing('${escapeHtml(item.id)}', '${escapeHtml(item.photo_url || '')}')">Delete</button>`
        : '';

      return `
        <div style="border:1px solid #e2e8f0; border-radius:10px; padding:16px; background:#ffffff; display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:8px; flex-wrap:wrap;">
              ${catBadge}
            </div>

            ${
              item.photo_url
                ? `<img src="${escapeHtml(item.photo_url)}" alt="${escapeHtml(item.item_title)}" style="width:100%; height:150px; object-fit:cover; border-radius:8px; border:1px solid #e2e8f0; margin-bottom:10px; cursor:zoom-in;" />`
                : ''
            }

            <h4 style="font-size:16px; color:#0f172a; margin-bottom:6px;">${escapeHtml(item.item_title)}</h4>

            ${
              item.price || item.quantity
                ? `<div style="font-size:12.5px; font-weight:600; color:#0f172a; margin-bottom:8px;">
                    ${item.price ? `💰 Price: ${escapeHtml(item.price)}` : ''}
                    ${item.price && item.quantity ? ' &nbsp;•&nbsp; ' : ''}
                    ${item.quantity ? `📦 Pieces: ${escapeHtml(item.quantity)}` : ''}
                  </div>`
                : ''
            }

            <p style="font-size:13px; color:#475569; margin-bottom:10px; white-space:pre-line;">${escapeHtml(item.description)}</p>
          </div>

          <div>
            <p style="font-size:12px; color:#64748b; margin-bottom:10px;">
              Listed by <strong>${escapeHtml(item.seller_name)}</strong>
              ${item.seller_phone ? ` • 📞 <a href="tel:${escapeHtml(item.seller_phone)}" style="color:#0f766e; font-weight:600; text-decoration:none;">${escapeHtml(item.seller_phone)}</a>` : ''}
            </p>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              ${extBtn}
              ${deleteBtn}
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}