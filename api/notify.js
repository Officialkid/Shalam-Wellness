const nodemailer = require('nodemailer');

const WORKER_API = process.env.BLOG_API_URL || 'https://shalam-wellness-blog-api.danielmwalili1.workers.dev';
const SITE_URL = 'https://www.shalamwellness.co.ke';

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[m]);
}

function createTransporter() {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) return null;
  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass }
  });
}

function emailShell(innerHtml, unsubscribeUrl) {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/></head>
<body style="margin:0;padding:0;background:#f8f6f2;font-family:'Segoe UI',Arial,sans-serif;color:#242933;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8f6f2;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e6e2da;">
          <tr>
            <td style="background:#17254c;padding:24px 28px;text-align:left;">
              <span style="font-family:Georgia,serif;font-size:22px;color:#ffffff;font-weight:700;">Shalam <em style="color:#c8a97e;font-style:italic;font-weight:400;">Wellness</em></span>
              <div style="font-size:12px;color:rgba(255,255,255,0.72);margin-top:4px;">Shalam Journal · Mental Wellness Reflections</div>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 28px;">
              ${innerHtml}
            </td>
          </tr>
          <tr>
            <td style="background:#f8f6f2;padding:20px 28px;border-top:1px solid #e6e2da;font-size:12px;line-height:1.65;color:#5c6678;">
              <p style="margin:0 0 8px;">You received this email because you subscribed to <strong>Shalam Journal</strong> at <a href="${SITE_URL}" style="color:#0e8a94;">shalamwellness.co.ke</a>. Articles are for general educational support and are not a substitute for individualized therapy or emergency care (Kenya emergency: 999 / 112 · Red Cross: 1199).</p>
              <p style="margin:0;">
                <a href="${escapeHtml(unsubscribeUrl)}" style="color:#17254c;font-weight:600;text-decoration:underline;">Unsubscribe immediately</a>
                &nbsp;·&nbsp;
                <a href="${SITE_URL}/privacy-policy.html" style="color:#0e8a94;text-decoration:underline;">Privacy &amp; Cookie Policy</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const transporter = createTransporter();
  if (!transporter) {
    return res.status(503).json({
      error: 'Email service not configured yet. Add GMAIL_USER and GMAIL_APP_PASSWORD in Vercel Environment Variables.'
    });
  }

  const fromHeader = `Shalam Wellness <${process.env.GMAIL_USER}>`;

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const type = body.type;

    // 1. WELCOME EMAIL ON NEW SUBSCRIPTION
    if (type === 'welcome') {
      const email = String(body.email || '').trim().toLowerCase();
      const token = String(body.token || '').trim();
      if (!email || !token) {
        return res.status(400).json({ error: 'Email and unsubscribe token are required.' });
      }

      const unsubUrl = `${SITE_URL}/unsubscribe.html?token=${encodeURIComponent(token)}`;
      const html = emailShell(`
        <h1 style="font-family:Georgia,serif;font-size:24px;color:#17254c;margin:0 0 14px;">Welcome to Shalam Journal</h1>
        <p style="font-size:15px;line-height:1.7;color:#242933;margin:0 0 14px;">Thank you for subscribing to mental wellness reflections from <strong>Clare Wamaitha</strong> (Registered &amp; Licensed Counselling Psychologist — CPB Kenya).</p>
        <p style="font-size:15px;line-height:1.7;color:#242933;margin:0 0 22px;">Whenever a new article on healing, emotional resilience, or relationships is published, we'll send you a calm summary straight to your inbox. We respect your privacy and will never share your email.</p>
        <a href="${SITE_URL}/blog.html" style="display:inline-block;background:#0e8a94;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:8px;">Read Shalam Journal</a>
      `, unsubUrl);

      await transporter.sendMail({
        from: fromHeader,
        to: email,
        subject: 'Welcome to Shalam Journal — Shalam Wellness',
        html,
        headers: { 'List-Unsubscribe': `<${unsubUrl}>` }
      });

      return res.status(200).json({ ok: true, sent: 1 });
    }

    // 2. NEW BLOG POST NOTIFICATION (SUPER ADMIN JWT PROTECTED)
    if (type === 'new_post') {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Unauthorized' });
      }

      // Verify Super Admin JWT & fetch subscribers from Cloudflare Worker
      const subRes = await fetch(`${WORKER_API}/api/subscribers`, {
        headers: { Authorization: authHeader }
      });
      if (!subRes.ok) {
        return res.status(subRes.status).json({ error: 'Super Admin authorization required to notify subscribers.' });
      }
      const subData = await subRes.json();
      const subscribers = Array.isArray(subData.subscribers) ? subData.subscribers : [];
      if (subscribers.length === 0) {
        return res.status(200).json({ ok: true, sent: 0, message: 'No subscribers yet.' });
      }

      const post = body.post || {};
      const title = String(post.title || 'New Reflection from Shalam Wellness').trim();
      const excerpt = String(post.excerpt || '').trim();
      const category = String(post.category || 'Mental Wellness').trim();
      const postUrl = `${SITE_URL}/post.html?slug=${encodeURIComponent(post.slug || post.id || '')}`;
      const coverUrl = post.coverImage && post.coverImage.startsWith('http')
        ? post.coverImage
        : `${SITE_URL}/${String(post.coverImage || 'image/Clare-photo-1.jpeg').replace(/^\//, '')}`;

      const unsubUrl = `${SITE_URL}/unsubscribe.html`;
      const html = emailShell(`
        <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#0e8a94;margin-bottom:8px;">New Article · ${escapeHtml(category)}</div>
        <h1 style="font-family:Georgia,serif;font-size:26px;line-height:1.25;color:#17254c;margin:0 0 16px;">${escapeHtml(title)}</h1>
        <img src="${escapeHtml(coverUrl)}" alt="${escapeHtml(title)}" style="width:100%;max-height:280px;object-fit:cover;border-radius:12px;display:block;margin-bottom:18px;"/>
        <p style="font-size:15px;line-height:1.75;color:#242933;margin:0 0 24px;">${escapeHtml(excerpt)}</p>
        <a href="${escapeHtml(postUrl)}" style="display:inline-block;background:#0e8a94;color:#ffffff;text-decoration:none;font-weight:600;font-size:14.5px;padding:13px 24px;border-radius:8px;">Read Full Article</a>
      `, unsubUrl);

      // Send in private BCC batches of 50 so subscribers never see each other's emails
      const BATCH_SIZE = 50;
      let sentCount = 0;
      for (let i = 0; i < subscribers.length; i += BATCH_SIZE) {
        const batch = subscribers.slice(i, i + BATCH_SIZE).map(s => s.email).filter(Boolean);
        if (batch.length === 0) continue;
        await transporter.sendMail({
          from: fromHeader,
          to: process.env.GMAIL_USER,
          bcc: batch,
          subject: `New on Shalam Journal: ${title}`,
          html,
          headers: { 'List-Unsubscribe': `<${unsubUrl}>` }
        });
        sentCount += batch.length;
      }

      return res.status(200).json({ ok: true, sent: sentCount });
    }

    return res.status(400).json({ error: 'Unknown notification type.' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to send email notification.' });
  }
};
