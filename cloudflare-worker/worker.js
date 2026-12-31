/**
 * Shalam Wellness — Cloudflare Worker API backed by Cloudflare R2
 *
 * R2 Binding required: BLOG_BUCKET
 * Optional Secrets:
 *   - JWT_SECRET         (any long random string)
 *   - ADMIN_INVITE_CODE  (optional fallback recovery code)
 *
 * Security model:
 *   - First registered account automatically becomes `super_admin` (approved).
 *   - Any subsequent registration is marked `pending` and CANNOT log in, post,
 *     or view subscribers until explicitly approved by the `super_admin`.
 *   - Only `super_admin` can view subscribers or approve/reject team accounts.
 */

const POSTS_KEY = 'data/posts.json';
const USERS_KEY = 'data/users.json';
const SUBSCRIBERS_KEY = 'data/subscribers.json';

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400'
  };
}

function json(data, status = 200, request) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(request)
    }
  });
}

// === CRYPTO HELPERS (Web Crypto API — zero dependencies) ===
function toHex(buffer) {
  return [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function randomToken(bytes = 24) {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

function base64UrlEncode(str) {
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return atob(padded);
}

async function hashPassword(password, saltHex) {
  const salt = saltHex || toHex(crypto.getRandomValues(new Uint8Array(16)));
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return { salt, hash: toHex(bits) };
}

async function signJwt(payload, secret) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30 }));
  const data = `${header}.${body}`;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${data}.${sigB64}`;
}

async function verifyJwt(token, secret) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const sigBytes = Uint8Array.from(base64UrlDecode(sig), c => c.charCodeAt(0));
    const ok = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(`${header}.${body}`));
    if (!ok) return null;
    const payload = JSON.parse(base64UrlDecode(body));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

async function getJwtSecret(env) {
  let raw = env && env.JWT_SECRET;
  if (raw && typeof raw === 'object' && typeof raw.get === 'function') {
    raw = await raw.get();
  }
  const str = String(raw || '').trim();
  return str.length >= 8 ? str : 'shalam-wellness-r2-studio-fallback-secret-2026';
}

// Always cross-check token against live R2 user record (ensures approved status & role)
async function requireAuth(request, env) {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const secret = await getJwtSecret(env);
  const payload = await verifyJwt(auth.slice(7), secret);
  if (!payload || !payload.sub) return null;

  const users = await readJson(env.BLOG_BUCKET, USERS_KEY, []);
  const idx = users.findIndex(u => u.id === payload.sub);
  if (idx === -1) return null;

  const user = users[idx];
  // Backwards compatibility: very first user without role/status defaults to super_admin + approved
  const role = user.role || (idx === 0 ? 'super_admin' : 'editor');
  const status = user.status || (idx === 0 ? 'approved' : 'pending');
  if (status !== 'approved') return null;

  return { id: user.id, name: user.name, email: user.email, role, status };
}

// === R2 JSON HELPERS ===
async function readJson(bucket, key, fallback) {
  const obj = await bucket.get(key);
  if (!obj) return fallback;
  try {
    return await obj.json();
  } catch (_) {
    return fallback;
  }
}

async function writeJson(bucket, key, data) {
  await bucket.put(key, JSON.stringify(data, null, 2), {
    httpMetadata: { contentType: 'application/json' }
  });
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || `post-${Date.now()}`;
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // 1. SERVE IMAGES FROM R2: GET /media/<key>
      if (request.method === 'GET' && path.startsWith('/media/')) {
        const key = path.slice(1);
        const obj = await env.BLOG_BUCKET.get(key);
        if (!obj) return new Response('Not found', { status: 404, headers: corsHeaders(request) });
        const headers = new Headers(corsHeaders(request));
        obj.writeHttpMetadata(headers);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        return new Response(obj.body, { headers });
      }

      // 2. PUBLIC: GET /api/posts
      if (request.method === 'GET' && path === '/api/posts') {
        const posts = await readJson(env.BLOG_BUCKET, POSTS_KEY, []);
        return json({ posts }, 200, request);
      }

      // 2b. PUBLIC: POST /api/subscribe (explicit opt-in consent required)
      if (request.method === 'POST' && path === '/api/subscribe') {
        const body = await request.json();
        const email = (body.email || '').trim().toLowerCase();
        const consent = Boolean(body.consent);

        if (!isValidEmail(email)) {
          return json({ error: 'Please enter a valid email address.' }, 400, request);
        }
        if (!consent) {
          return json({ error: 'Please confirm your consent to receive email updates.' }, 400, request);
        }

        const subs = await readJson(env.BLOG_BUCKET, SUBSCRIBERS_KEY, []);
        const existing = subs.find(s => s.email === email);
        if (existing) {
          return json({ ok: true, alreadySubscribed: true, email: existing.email, token: existing.token }, 200, request);
        }

        const record = {
          email,
          token: randomToken(24),
          subscribedAt: new Date().toISOString(),
          consentGiven: true,
          consentVersion: '2027-01'
        };
        subs.push(record);
        await writeJson(env.BLOG_BUCKET, SUBSCRIBERS_KEY, subs);
        return json({ ok: true, alreadySubscribed: false, email: record.email, token: record.token }, 201, request);
      }

      // 2c. PUBLIC: GET or POST /api/unsubscribe (instant permanent removal)
      if ((request.method === 'GET' || request.method === 'POST') && path === '/api/unsubscribe') {
        let token = (url.searchParams.get('token') || '').trim();
        let email = (url.searchParams.get('email') || '').trim().toLowerCase();

        if (request.method === 'POST') {
          try {
            const body = await request.json();
            if (body.token) token = String(body.token).trim();
            if (body.email) email = String(body.email).trim().toLowerCase();
          } catch (_) {}
        }

        if (!token && !email) {
          return json({ error: 'Please provide an unsubscribe token or email address.' }, 400, request);
        }

        const subs = await readJson(env.BLOG_BUCKET, SUBSCRIBERS_KEY, []);
        const before = subs.length;
        const remaining = subs.filter(s => {
          if (token && s.token === token) return false;
          if (email && s.email === email) return false;
          return true;
        });

        if (remaining.length !== before) {
          await writeJson(env.BLOG_BUCKET, SUBSCRIBERS_KEY, remaining);
        }
        return json({ ok: true, removed: before - remaining.length }, 200, request);
      }

      // 3. AUTH: POST /api/auth/register (First account = Super Admin; others = Pending Approval)
      if (request.method === 'POST' && path === '/api/auth/register') {
        const body = await request.json();
        const name = (body.name || '').trim();
        const email = (body.email || '').trim().toLowerCase();
        const password = body.password || '';
        const recoveryWord = (body.recoveryWord || '').trim().toLowerCase();

        if (!name || !isValidEmail(email) || password.length < 6) {
          return json({ error: 'Name, valid email, and a password (min 6 chars) are required.' }, 400, request);
        }

        const users = await readJson(env.BLOG_BUCKET, USERS_KEY, []);
        if (users.some(u => u.email === email)) {
          return json({ error: 'An account with this email already exists. Please sign in or use Forgot Password.' }, 409, request);
        }

        const isFirstUser = users.length === 0;
        const { salt, hash } = await hashPassword(password);
        const rec = recoveryWord ? await hashPassword(recoveryWord) : null;
        const newUser = {
          id: `u-${Date.now()}`,
          name,
          email,
          role: isFirstUser ? 'super_admin' : 'editor',
          status: isFirstUser ? 'approved' : 'pending',
          salt,
          hash,
          recoverySalt: rec ? rec.salt : '',
          recoveryHash: rec ? rec.hash : '',
          createdAt: new Date().toISOString()
        };
        users.push(newUser);
        await writeJson(env.BLOG_BUCKET, USERS_KEY, users);

        if (!isFirstUser) {
          return json({
            pendingApproval: true,
            message: 'Your account request has been submitted. Only the Shalam Wellness Super Admin can approve new accounts before you can sign in.'
          }, 202, request);
        }

        const secret = await getJwtSecret(env);
        const token = await signJwt({ sub: newUser.id, email: newUser.email, name: newUser.name, role: newUser.role }, secret);
        return json({ token, user: { id: newUser.id, name: newUser.name, email: newUser.email, role: newUser.role } }, 201, request);
      }

      // 4. AUTH: POST /api/auth/login
      if (request.method === 'POST' && path === '/api/auth/login') {
        const body = await request.json();
        const email = (body.email || '').trim().toLowerCase();
        const password = body.password || '';

        const users = await readJson(env.BLOG_BUCKET, USERS_KEY, []);
        const idx = users.findIndex(u => u.email === email);
        if (idx === -1) return json({ error: 'Invalid email or password.' }, 401, request);

        const user = users[idx];
        const { hash } = await hashPassword(password, user.salt);
        if (hash !== user.hash) return json({ error: 'Invalid email or password.' }, 401, request);

        const role = user.role || (idx === 0 ? 'super_admin' : 'editor');
        const status = user.status || (idx === 0 ? 'approved' : 'pending');

        if (status !== 'approved') {
          return json({ error: 'Your account is pending approval from the Shalam Wellness Super Admin.' }, 403, request);
        }

        // Persist upgraded role/status for legacy first user if missing
        if (!user.role || !user.status) {
          users[idx].role = role;
          users[idx].status = status;
          await writeJson(env.BLOG_BUCKET, USERS_KEY, users);
        }

        const secret = await getJwtSecret(env);
        const token = await signJwt({ sub: user.id, email: user.email, name: user.name, role }, secret);
        return json({ token, user: { id: user.id, name: user.name, email: user.email, role } }, 200, request);
      }

      // 4b. AUTH: POST /api/auth/reset-password
      if (request.method === 'POST' && path === '/api/auth/reset-password') {
        const body = await request.json();
        const email = (body.email || '').trim().toLowerCase();
        const recoveryWord = (body.recoveryWord || '').trim().toLowerCase();
        const newPassword = body.newPassword || '';

        if (!email || !recoveryWord || newPassword.length < 6) {
          return json({ error: 'Email, recovery word, and a new password (min 6 chars) are required.' }, 400, request);
        }

        const users = await readJson(env.BLOG_BUCKET, USERS_KEY, []);
        const idx = users.findIndex(u => u.email === email);
        if (idx === -1) return json({ error: 'No account found with that email.' }, 404, request);

        const user = users[idx];
        const status = user.status || (idx === 0 ? 'approved' : 'pending');
        if (status !== 'approved') {
          return json({ error: 'Your account is pending Super Admin approval.' }, 403, request);
        }

        let verified = false;
        if (user.recoverySalt && user.recoveryHash) {
          const check = await hashPassword(recoveryWord, user.recoverySalt);
          verified = check.hash === user.recoveryHash;
        }
        if (!verified && env.ADMIN_INVITE_CODE && recoveryWord === String(env.ADMIN_INVITE_CODE).trim().toLowerCase()) {
          verified = true;
        }
        if (!verified) {
          return json({ error: 'Recovery word did not match. Please try again.' }, 403, request);
        }

        const { salt, hash } = await hashPassword(newPassword);
        users[idx].salt = salt;
        users[idx].hash = hash;
        await writeJson(env.BLOG_BUCKET, USERS_KEY, users);

        const role = user.role || (idx === 0 ? 'super_admin' : 'editor');
        const secret = await getJwtSecret(env);
        const token = await signJwt({ sub: user.id, email: user.email, name: user.name, role }, secret);
        return json({ token, user: { id: user.id, name: user.name, email: user.email, role } }, 200, request);
      }

      // 4c. AUTH: GET /api/auth/verify (used by Vercel /api/notify to verify Bearer token)
      if (request.method === 'GET' && path === '/api/auth/verify') {
        const authUser = await requireAuth(request, env);
        if (!authUser) return json({ error: 'Unauthorized' }, 401, request);
        return json({ ok: true, user: authUser }, 200, request);
      }

      // 5. SUPER ADMIN ONLY: GET /api/subscribers
      if (request.method === 'GET' && path === '/api/subscribers') {
        const authUser = await requireAuth(request, env);
        if (!authUser) return json({ error: 'Unauthorized' }, 401, request);
        if (authUser.role !== 'super_admin') {
          return json({ error: 'Forbidden — Super Admin access required.' }, 403, request);
        }
        const subs = await readJson(env.BLOG_BUCKET, SUBSCRIBERS_KEY, []);
        return json({ count: subs.length, subscribers: subs }, 200, request);
      }

      // 5b. SUPER ADMIN ONLY: GET /api/admin/users (view approved & pending accounts)
      if (request.method === 'GET' && path === '/api/admin/users') {
        const authUser = await requireAuth(request, env);
        if (!authUser) return json({ error: 'Unauthorized' }, 401, request);
        if (authUser.role !== 'super_admin') {
          return json({ error: 'Forbidden — Super Admin access required.' }, 403, request);
        }
        const users = await readJson(env.BLOG_BUCKET, USERS_KEY, []);
        const safeUsers = users.map((u, i) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role || (i === 0 ? 'super_admin' : 'editor'),
          status: u.status || (i === 0 ? 'approved' : 'pending'),
          createdAt: u.createdAt
        }));
        return json({ users: safeUsers }, 200, request);
      }

      // 5c. SUPER ADMIN ONLY: POST /api/admin/users/:id/approve
      if (request.method === 'POST' && path.startsWith('/api/admin/users/') && path.endsWith('/approve')) {
        const authUser = await requireAuth(request, env);
        if (!authUser || authUser.role !== 'super_admin') {
          return json({ error: 'Forbidden — Super Admin access required.' }, 403, request);
        }
        const id = decodeURIComponent(path.slice('/api/admin/users/'.length, -'/approve'.length));
        const users = await readJson(env.BLOG_BUCKET, USERS_KEY, []);
        const idx = users.findIndex(u => u.id === id);
        if (idx === -1) return json({ error: 'User not found.' }, 404, request);
        users[idx].status = 'approved';
        await writeJson(env.BLOG_BUCKET, USERS_KEY, users);
        return json({ ok: true }, 200, request);
      }

      // 5d. SUPER ADMIN ONLY: DELETE /api/admin/users/:id (reject or revoke editor)
      if (request.method === 'DELETE' && path.startsWith('/api/admin/users/')) {
        const authUser = await requireAuth(request, env);
        if (!authUser || authUser.role !== 'super_admin') {
          return json({ error: 'Forbidden — Super Admin access required.' }, 403, request);
        }
        const id = decodeURIComponent(path.slice('/api/admin/users/'.length));
        if (id === authUser.id) {
          return json({ error: 'Cannot delete the Super Admin account.' }, 400, request);
        }
        const users = await readJson(env.BLOG_BUCKET, USERS_KEY, []);
        await writeJson(env.BLOG_BUCKET, USERS_KEY, users.filter(u => u.id !== id));
        return json({ deleted: true }, 200, request);
      }

      // 6. PROTECTED: POST /api/upload
      if (request.method === 'POST' && path === '/api/upload') {
        const authUser = await requireAuth(request, env);
        if (!authUser) return json({ error: 'Unauthorized' }, 401, request);

        const formData = await request.formData();
        const file = formData.get('file');
        if (!file || typeof file === 'string') {
          return json({ error: 'No image file provided.' }, 400, request);
        }

        const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
        const key = `media/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        await env.BLOG_BUCKET.put(key, file.stream(), {
          httpMetadata: { contentType: file.type || 'image/jpeg' }
        });

        const publicUrl = `${url.origin}/${key}`;
        return json({ url: publicUrl, key }, 201, request);
      }

      // 7. PROTECTED: POST /api/posts
      if (request.method === 'POST' && path === '/api/posts') {
        const authUser = await requireAuth(request, env);
        if (!authUser) return json({ error: 'Unauthorized' }, 401, request);

        const body = await request.json();
        const posts = await readJson(env.BLOG_BUCKET, POSTS_KEY, []);
        const newPost = {
          id: `post-${Date.now()}`,
          slug: `${slugify(body.title)}-${Date.now().toString().slice(-4)}`,
          title: (body.title || '').trim(),
          category: body.category || 'Mental Wellness',
          excerpt: (body.excerpt || '').trim(),
          content: body.content || '',
          coverImage: body.coverImage || '',
          author: body.author || authUser.name || 'Clare Wamaitha',
          createdAt: new Date().toISOString()
        };
        posts.unshift(newPost);
        await writeJson(env.BLOG_BUCKET, POSTS_KEY, posts);
        return json({ post: newPost }, 201, request);
      }

      // 8. PROTECTED: PUT /api/posts/:id
      if (request.method === 'PUT' && path.startsWith('/api/posts/')) {
        const authUser = await requireAuth(request, env);
        if (!authUser) return json({ error: 'Unauthorized' }, 401, request);

        const id = decodeURIComponent(path.slice('/api/posts/'.length));
        const body = await request.json();
        const posts = await readJson(env.BLOG_BUCKET, POSTS_KEY, []);
        const idx = posts.findIndex(p => p.id === id);
        if (idx === -1) return json({ error: 'Post not found.' }, 404, request);

        posts[idx] = {
          ...posts[idx],
          title: (body.title || posts[idx].title).trim(),
          category: body.category || posts[idx].category,
          excerpt: (body.excerpt || posts[idx].excerpt).trim(),
          content: body.content !== undefined ? body.content : posts[idx].content,
          coverImage: body.coverImage || posts[idx].coverImage,
          updatedAt: new Date().toISOString()
        };
        await writeJson(env.BLOG_BUCKET, POSTS_KEY, posts);
        return json({ post: posts[idx] }, 200, request);
      }

      // 9. PROTECTED: DELETE /api/posts/:id
      if (request.method === 'DELETE' && path.startsWith('/api/posts/')) {
        const authUser = await requireAuth(request, env);
        if (!authUser) return json({ error: 'Unauthorized' }, 401, request);

        const id = decodeURIComponent(path.slice('/api/posts/'.length));
        const posts = await readJson(env.BLOG_BUCKET, POSTS_KEY, []);
        const filtered = posts.filter(p => p.id !== id);
        await writeJson(env.BLOG_BUCKET, POSTS_KEY, filtered);
        return json({ deleted: true }, 200, request);
      }

      return json({ error: 'Not found' }, 404, request);
    } catch (err) {
      return json({ error: err.message || 'Internal server error' }, 500, request);
    }
  }
};
