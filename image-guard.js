// Lightweight client-side image check for machine, spare parts & work photos
async function verifyImageBeforeUpload(file) {
  if (!file) {
    return { ok: false, reason: 'No file selected.' };
  }

  const mimeType = String(file.type || '').toLowerCase();
  const isAllowedImage =
    mimeType.startsWith('image/') &&
    !mimeType.includes('svg') &&
    !mimeType.startsWith('video/');

  if (!isAllowedImage) {
    return { ok: false, reason: 'Only photo files (JPG, PNG, WebP, GIF) are allowed. Videos are not supported.' };
  }

  const maxBytes = 2 * 1024 * 1024;
  if (file.size > maxBytes) {
    return { ok: false, reason: 'Image must be under 2MB to save storage space.' };
  }

  // Block explicit/suspicious filenames
  const badNames = ['nude', 'nsfw', 'porn', 'xxx', 'sex', 'explicit'];
  const lowerName = String(file.name || '').toLowerCase();
  if (badNames.some((word) => lowerName.includes(word))) {
    return { ok: false, reason: 'Image blocked by safety policy.' };
  }

  let imgUrl = '';
  try {
    imgUrl = URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file'));
      el.src = imgUrl;
    });

    if (!img.naturalWidth || !img.naturalHeight) {
      return { ok: false, reason: 'Corrupted or unreadable image file.' };
    }

    const canvas = document.createElement('canvas');
    const size = 96;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ok: true };

    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    let skinLikePixels = 0;
    const totalPixels = size * size;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      const isSkinTone =
        r > 105 &&
        g > 45 &&
        b > 25 &&
        Math.max(r, g, b) - Math.min(r, g, b) > 18 &&
        Math.abs(r - g) > 16 &&
        r > g &&
        r > b;

      if (isSkinTone) skinLikePixels++;
    }

    const skinRatio = skinLikePixels / totalPixels;
    if (skinRatio > 0.85) {
      return {
        ok: false,
        reason: 'Upload blocked by safety filter. Please upload clear machine, spare part, or work photos.'
      };
    }

    return { ok: true };
  } catch (_) {
    return { ok: true };
  } finally {
    if (imgUrl) {
      URL.revokeObjectURL(imgUrl);
    }
  }
}