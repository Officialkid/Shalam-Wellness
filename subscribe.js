/* ============================================
   SHALAM WELLNESS — subscribe.js
   Shalam Journal Email Subscription (Cloudflare R2 + Vercel Welcome Mail)
   ============================================ */

document.addEventListener('DOMContentLoaded', () => {
  const forms = document.querySelectorAll('.sw-subscribe-form');
  if (!forms.length) return;

  const cfg = window.SHALAM_BLOG_CONFIG || {};
  const apiBase = cfg.API_BASE_URL || '';

  forms.forEach(form => {
    const emailInput = form.querySelector('input[type="email"]');
    const consentInput = form.querySelector('input[type="checkbox"]');
    const submitBtn = form.querySelector('button[type="submit"]');
    const msgEl = form.querySelector('.sw-sub-msg');

    const showMsg = (text, type) => {
      if (!msgEl) return;
      msgEl.textContent = text;
      msgEl.className = `sw-sub-msg ${type}`;
      msgEl.hidden = false;
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (msgEl) msgEl.hidden = true;

      const email = (emailInput && emailInput.value || '').trim().toLowerCase();
      const consent = Boolean(consentInput && consentInput.checked);

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        showMsg('Please enter a valid email address.', 'error');
        return;
      }
      if (!consent) {
        showMsg('Please tick the consent box so we have your permission to email you.', 'error');
        return;
      }

      const origText = submitBtn ? submitBtn.textContent : 'Subscribe';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Subscribing...';
      }

      try {
        if (!apiBase) {
          showMsg('Subscribed in local preview mode! Connect Cloudflare Worker to save live.', 'success');
          form.reset();
          return;
        }

        const res = await fetch(`${apiBase}/api/subscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, consent: true })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Subscription failed. Please try again.');

        if (data.alreadySubscribed) {
          showMsg('You are already subscribed to Shalam Journal.', 'success');
        } else {
          // Trigger welcome email via Vercel Serverless Nodemailer (non-blocking)
          fetch('/api/notify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'welcome', email: data.email, token: data.token })
          }).catch(() => {});

          showMsg('✓ Subscribed! You will receive email updates whenever Clare publishes a new reflection.', 'success');
          form.reset();
        }
      } catch (err) {
        showMsg(err.message || 'Could not complete subscription right now.', 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = origText;
        }
      }
    });
  });
});
