(function initPhotoLightbox() {
  let isZoomed = false;

  // Create lightbox overlay once
  const overlay = document.createElement('div');
  overlay.id = 'photoLightboxOverlay';
  overlay.style.cssText =
    'display:none; position:fixed; inset:0; background:rgba(15,23,42,0.92); z-index:9999; align-items:center; justify-content:center; flex-direction:column; padding:16px;';

  overlay.innerHTML = `
    <div style="display:flex; gap:10px; margin-bottom:12px;">
      <button type="button" id="lbZoomBtn" style="background:#1d4ed8; color:#fff; border:none; padding:7px 14px; border-radius:6px; font-size:13px; font-weight:600; cursor:pointer;">🔍 Zoom In / Out</button>
      <button type="button" id="lbCloseBtn" style="background:#dc2626; color:#fff; border:none; padding:7px 14px; border-radius:6px; font-size:13px; font-weight:600; cursor:pointer;">✕ Close</button>
    </div>
    <div style="max-width:95vw; max-height:82vh; overflow:auto; display:flex; align-items:center; justify-content:center;">
      <img id="lbImage" src="" alt="Full preview" style="max-width:92vw; max-height:80vh; border-radius:8px; transition:transform 0.2s ease; cursor:zoom-in;" />
    </div>
    <p id="lbCaption" style="color:#e2e8f0; font-size:13px; margin-top:10px; text-align:center;"></p>
  `;

  document.body.appendChild(overlay);

  const lbImg = document.getElementById('lbImage');
  const lbCaption = document.getElementById('lbCaption');
  const lbZoomBtn = document.getElementById('lbZoomBtn');
  const lbCloseBtn = document.getElementById('lbCloseBtn');

  function setZoom(zoomState) {
    isZoomed = zoomState;
    lbImg.style.transform = isZoomed ? 'scale(1.85)' : 'scale(1)';
    lbImg.style.cursor = isZoomed ? 'zoom-out' : 'zoom-in';
  }

  function closeLightbox() {
    overlay.style.display = 'none';
    lbImg.src = '';
    setZoom(false);
  }

  lbZoomBtn.addEventListener('click', () => setZoom(!isZoomed));
  lbImg.addEventListener('click', () => setZoom(!isZoomed));
  lbCloseBtn.addEventListener('click', closeLightbox);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeLightbox();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && overlay.style.display === 'flex') closeLightbox();
  });

  // Delegate click on any uploaded photo inside workspace containers
  document.addEventListener('click', (e) => {
    const target = e.target;
    if (target && target.tagName === 'IMG' && target.id !== 'lbImage') {
      const src = target.getAttribute('src');
      if (!src) return;
      lbImg.src = src;
      lbCaption.textContent = target.getAttribute('alt') || 'Click image or Zoom button to inspect details';
      setZoom(false);
      overlay.style.display = 'flex';
    }
  });
})();