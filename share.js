(() => {
  const RESUME_KEY = 'pph_saved_resume_v1';
  const PENDING_REPLY_KEY = 'pph_pending_issue_reply_v1';
  let activeTpl = 'classic';

  function getIssueUrl(issueId) {
    const url = new URL('./app.html', location.href);
    url.searchParams.set('tab', 'problems');
    url.searchParams.set('issue', String(issueId));
    return url.toString();
  }

  function escapeHtmlSafe(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[m]));
  }

  async function triggerShare(issue) {
    const url = getIssueUrl(issue.id);
    const text = [
      '*PolyPack Hub — Machine Problem*',
      `Problem: ${issue.title || 'Machine Issue'}`,
      issue.machine ? `Machine: ${issue.machine}` : null,
      'View or reply:',
      url
    ].filter(Boolean).join('\n');

    if (navigator.share) {
      try {
        await navigator.share({
          title: `PolyPack Hub — ${issue.title || 'Machine Problem'}`,
          text,
          url
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const modal = document.getElementById('pphShareModal');
    if (!modal) return;
    modal.dataset.shareText = text;
    modal.dataset.shareUrl = url;
    modal.style.display = 'flex';
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="share"]');
    if (btn) {
      const card = btn.closest('[data-issue-id]');
      triggerShare({
        id: btn.dataset.issueId || card?.dataset.issueId,
        title: btn.dataset.issueTitle || card?.dataset.issueTitle || card?.querySelector('h4,h3,strong')?.textContent?.trim() || 'Machine Problem',
        machine: btn.dataset.issueMachine || card?.dataset.issueMachine || ''
      });
      return;
    }

    const modal = document.getElementById('pphShareModal');
    if (!modal) return;

    if (e.target.id === 'pphShareClose' || e.target.id === 'pphShareModal') {
      modal.style.display = 'none';
    } else if (e.target.id === 'pphShareWa') {
      const text = modal.dataset.shareText || '';
      window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
      modal.style.display = 'none';
    } else if (e.target.id === 'pphShareCopy') {
      const url = modal.dataset.shareUrl || '';
      if (url && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(url).catch(() => {});
      }
      modal.style.display = 'none';
    }
  });

  function renderResumePreview() {
    const box = document.getElementById('pphResumePreview');
    if (!box) return;
    const name = document.getElementById('resName')?.value || '';
    const role = document.getElementById('resRole')?.value || '';
    const phone = document.getElementById('resPhone')?.value || '';
    const company = document.getElementById('resCompany')?.value || '';
    const exp = document.getElementById('resExp')?.value || '';
    const border =
      activeTpl === 'modern'
        ? 'border-left:5px solid #1d4ed8; background:#f8fafc;'
        : activeTpl === 'compact'
        ? 'font-size:13px; background:#ffffff;'
        : 'border-top:4px solid #0f172a; background:#ffffff;';
    box.setAttribute('style', `border:1px solid #e2e8f0; border-radius:10px; padding:16px; ${border}`);
    box.innerHTML = `
      <h3 style="margin:0 0 4px;">${escapeHtmlSafe(name || 'Your Name')}</h3>
      <div style="color:#475569;font-size:13px;">${escapeHtmlSafe(role)} ${company ? '• ' + escapeHtmlSafe(company) : ''}</div>
      <div style="color:#0f766e;font-size:13px;margin:4px 0 10px;">${escapeHtmlSafe(phone)}</div>
      <p style="white-space:pre-line;margin:0;">${escapeHtmlSafe(exp || 'Add experience details.')}</p>
    `;
  }

  window.openResumeBuilderModal = () => {
    const saved = JSON.parse(localStorage.getItem(RESUME_KEY) || '{}');
    const p = window.currentProfileData || {};
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };
    setVal('resName', saved.name ?? p.full_name ?? '');
    setVal('resRole', saved.role ?? p.role ?? '');
    setVal('resPhone', saved.phone ?? p.phone ?? '');
    setVal('resCompany', saved.company ?? p.company_name ?? '');
    setVal('resExp', saved.exp ?? p.bio ?? '');
    activeTpl = saved.tpl || 'classic';
    renderResumePreview();
    ['resName', 'resRole', 'resPhone', 'resCompany', 'resExp'].forEach((id) => {
      const el = document.getElementById(id);
      if (el && !el.dataset.resBound) {
        el.dataset.resBound = '1';
        el.addEventListener('input', renderResumePreview);
      }
    });
    const modal = document.getElementById('pphResumeModal');
    if (modal) modal.style.display = 'flex';
  };

  window.closeResumeBuilderModal = () => {
    const modal = document.getElementById('pphResumeModal');
    if (modal) modal.style.display = 'none';
  };

  window.setResumeTemplate = (tpl) => {
    activeTpl = tpl;
    renderResumePreview();
  };

  window.saveResumeDraft = () => {
    localStorage.setItem(RESUME_KEY, JSON.stringify({
      tpl: activeTpl,
      name: document.getElementById('resName')?.value || '',
      role: document.getElementById('resRole')?.value || '',
      phone: document.getElementById('resPhone')?.value || '',
      company: document.getElementById('resCompany')?.value || '',
      exp: document.getElementById('resExp')?.value || ''
    }));
    alert('Resume saved!');
  };

  window.printResumePreview = () => {
    const html = document.getElementById('pphResumePreview')?.innerHTML || '';
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<html><body style="font-family:Arial,sans-serif;padding:24px;">${html}</body></html>`);
    w.document.close();
    w.print();
  };

  window.shareResumeWhatsApp = () => {
    window.saveResumeDraft();
    const name = document.getElementById('resName')?.value || '';
    const role = document.getElementById('resRole')?.value || '';
    const exp = document.getElementById('resExp')?.value || '';
    const msg = `*${name}* (${role})\n${exp}\n${location.origin}/app.html`;
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  window.addEventListener('DOMContentLoaded', () => {
    const issueId = new URLSearchParams(location.search).get('issue');
    if (!issueId) return;
    window.switchWorkspaceTab?.('problems');
    let tries = 0;
    const iv = setInterval(() => {
      tries += 1;
      const el = document.querySelector(`#issuesListContainer [data-issue-id="${CSS.escape(issueId)}"]`);
      if (el) {
        clearInterval(iv);
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (tries >= 20) {
        clearInterval(iv);
      }
    }, 250);
  });

  window.pphPendingReplyKey = PENDING_REPLY_KEY;
})();