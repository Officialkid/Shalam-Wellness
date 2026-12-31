/* ============================================
   SHALAM WELLNESS — Blog Studio PWA (admin.js)
   Works with Cloudflare R2 Worker API + Local Preview Mode
   ============================================ */

document.addEventListener('DOMContentLoaded', () => {
  const CFG = window.SHALAM_BLOG_CONFIG || { API_BASE_URL: '' };
  const IS_LIVE = Boolean(CFG.API_BASE_URL);
  const TOKEN_KEY = 'sw_admin_token_v1';
  const USER_KEY = 'sw_admin_user_v1';
  const LOCAL_USERS_KEY = 'sw_blog_users_v1';
  const LOCAL_POSTS_KEY = 'sw_blog_posts_v1';

  // Register Service Worker for PWA installability
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/blog-admin/sw.js', { scope: '/blog-admin/' }).catch(() => {});
  }

  // PWA Install prompt handling (visible immediately on mobile & desktop unless already installed)
  let deferredPrompt = null;
  const pwaInstallBar = document.getElementById('pwaInstallBar');
  const pwaInstallText = document.getElementById('pwaInstallText');
  const installPwaBtn = document.getElementById('installPwaBtn');
  const dismissPwaBtn = document.getElementById('dismissPwaBtn');

  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);

  if (isStandalone && pwaInstallBar) {
    pwaInstallBar.hidden = true;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (pwaInstallBar) pwaInstallBar.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    if (pwaInstallBar) pwaInstallBar.hidden = true;
  });

  if (installPwaBtn) {
    installPwaBtn.addEventListener('click', async () => {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          deferredPrompt = null;
          pwaInstallBar.hidden = true;
        }
      } else if (isIos) {
        if (pwaInstallText) {
          pwaInstallText.innerHTML = 'On iPhone/iPad: tap the <strong>Share (⎋)</strong> button at the bottom of Safari, then tap <strong>Add to Home Screen</strong>.';
        }
        installPwaBtn.textContent = 'Got it';
      } else {
        if (pwaInstallText) {
          pwaInstallText.innerHTML = 'Tap your browser menu (<strong>⋮</strong>) and select <strong>Install app</strong> or <strong>Add to Home screen</strong>.';
        }
        installPwaBtn.textContent = 'Got it';
      }
    });
  }
  if (dismissPwaBtn) {
    dismissPwaBtn.addEventListener('click', () => { pwaInstallBar.hidden = true; });
  }

  // Elements
  const authScreen = document.getElementById('authScreen');
  const dashboard = document.getElementById('dashboard');
  const modeBadge = document.getElementById('modeBadge');
  const authTabsWrap = document.querySelector('.auth-tabs');
  const authTabs = document.querySelectorAll('.auth-tab');
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');
  const forgotForm = document.getElementById('forgotForm');
  const openForgotBtn = document.getElementById('openForgotBtn');
  const backToLoginBtn = document.getElementById('backToLoginBtn');
  const loginError = document.getElementById('loginError');
  const registerError = document.getElementById('registerError');
  const registerInfo = document.getElementById('registerInfo');
  const resetError = document.getElementById('resetError');
  const resetSuccess = document.getElementById('resetSuccess');
  const dashUserLabel = document.getElementById('dashUserLabel');
  const logoutBtn = document.getElementById('logoutBtn');

  const tabEditor = document.getElementById('tabEditor');
  const tabPosts = document.getElementById('tabPosts');
  const tabSuperAdmin = document.getElementById('tabSuperAdmin');
  const editorView = document.getElementById('editorView');
  const postsView = document.getElementById('postsView');
  const superAdminView = document.getElementById('superAdminView');
  const postCount = document.getElementById('postCount');
  const subCountBadge = document.getElementById('subCountBadge');
  const saSubCount = document.getElementById('saSubCount');
  const saPendingCount = document.getElementById('saPendingCount');
  const adminUsersList = document.getElementById('adminUsersList');
  const notifyToggleWrap = document.getElementById('notifyToggleWrap');
  const notifySubscribersCheck = document.getElementById('notifySubscribersCheck');
  const notifySubscribersLabel = document.getElementById('notifySubscribersLabel');
  const adminPostsList = document.getElementById('adminPostsList');

  const postForm = document.getElementById('postForm');
  const editingPostId = document.getElementById('editingPostId');
  const editorHeading = document.getElementById('editorHeading');
  const cancelEditBtn = document.getElementById('cancelEditBtn');
  const uploadZone = document.getElementById('uploadZone');
  const coverFileInput = document.getElementById('coverFileInput');
  const uploadPlaceholder = document.getElementById('uploadPlaceholder');
  const uploadPreview = document.getElementById('uploadPreview');
  const coverPreviewImg = document.getElementById('coverPreviewImg');
  const changeImgBtn = document.getElementById('changeImgBtn');
  const postTitle = document.getElementById('postTitle');
  const postCategory = document.getElementById('postCategory');
  const postExcerpt = document.getElementById('postExcerpt');
  const postEditor = document.getElementById('postEditor');
  const publishStatus = document.getElementById('publishStatus');
  const publishBtn = document.getElementById('publishBtn');

  let selectedFile = null;
  let currentCoverUrl = '';
  let cachedPosts = [];

  if (modeBadge) {
    modeBadge.textContent = IS_LIVE
      ? '☁️ Connected to Cloudflare R2 Storage'
      : '🧪 Local Preview Mode (connect Cloudflare Worker in blog-config.js to go live)';
  }

  // Show / Hide Password eye toggle buttons
  document.querySelectorAll('.toggle-pw-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      if (!input) return;
      const isHidden = input.type === 'password';
      input.type = isHidden ? 'text' : 'password';
      const eyeOpen = btn.querySelector('.eye-open');
      const eyeClosed = btn.querySelector('.eye-closed');
      if (eyeOpen) eyeOpen.hidden = isHidden;
      if (eyeClosed) eyeClosed.hidden = !isHidden;
      btn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
    });
  });

  // Auth tabs & Forgot Password switching
  function showAuthForm(mode) {
    loginForm.hidden = mode !== 'login';
    registerForm.hidden = mode !== 'register';
    forgotForm.hidden = mode !== 'forgot';
    if (authTabsWrap) authTabsWrap.hidden = mode === 'forgot';
    loginError.hidden = true;
    registerError.hidden = true;
    resetError.hidden = true;
    resetSuccess.hidden = true;
    authTabs.forEach(t => t.classList.toggle('active', t.dataset.tab === mode));
  }

  authTabs.forEach(tab => {
    tab.addEventListener('click', () => showAuthForm(tab.dataset.tab));
  });
  if (openForgotBtn) {
    openForgotBtn.addEventListener('click', () => showAuthForm('forgot'));
  }
  if (backToLoginBtn) {
    backToLoginBtn.addEventListener('click', () => showAuthForm('login'));
  }

  // Helper: slugify
  function slugify(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || `post-${Date.now()}`;
  }

  function stripHtml(html) {
    return String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, m => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[m]);
  }

  function resolvePreviewImg(src) {
    if (!src) return '../image/Clare-photo-1.jpeg';
    if (src.startsWith('http://') || src.startsWith('https://') || src.startsWith('data:')) return src;
    if (IS_LIVE && src.startsWith('/media/')) return `${CFG.API_BASE_URL}${src}`;
    if (src.startsWith('image/')) return `../${src}`;
    return src;
  }

  function getAuthToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function getCurrentUser() {
    try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (_) { return null; }
  }

  function setSession(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  // Local Preview Auth Helpers
  function getLocalUsers() {
    try { return JSON.parse(localStorage.getItem(LOCAL_USERS_KEY) || '[]'); } catch (_) { return []; }
  }

  function getLocalPosts() {
    try { return JSON.parse(localStorage.getItem(LOCAL_POSTS_KEY) || '[]'); } catch (_) { return []; }
  }

  function saveLocalPosts(posts) {
    localStorage.setItem(LOCAL_POSTS_KEY, JSON.stringify(posts));
  }

  // Register (self-service — Name, Email, Password, Recovery Word)
  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    registerError.hidden = true;
    const name = document.getElementById('regName').value.trim();
    const email = document.getElementById('regEmail').value.trim().toLowerCase();
    const password = document.getElementById('regPassword').value;
    const recoveryWord = document.getElementById('regRecovery').value.trim().toLowerCase();

    if (!name || !email || password.length < 6 || !recoveryWord) {
      registerError.textContent = 'Please fill in your name, email, a password (min. 6 characters), and a recovery word.';
      registerError.hidden = false;
      return;
    }

    const btn = document.getElementById('registerSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Creating account...';

    try {
      if (IS_LIVE) {
        const res = await fetch(`${CFG.API_BASE_URL}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, password, recoveryWord })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not create account.');
        if (data.pendingApproval) {
          if (registerInfo) {
            registerInfo.textContent = data.message || 'Your account request is pending approval from the Super Admin.';
            registerInfo.hidden = false;
          }
          registerForm.reset();
          return;
        }
        setSession(data.token, data.user);
      } else {
        const users = getLocalUsers();
        if (users.some(u => u.email === email)) {
          throw new Error('An account with this email already exists. Please sign in.');
        }
        const user = { id: `u-${Date.now()}`, name, email, password, recoveryWord };
        users.push(user);
        localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
        setSession(`local-token-${Date.now()}`, { name, email });
      }
      enterDashboard();
    } catch (err) {
      registerError.textContent = err.message;
      registerError.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Create Account';
    }
  });

  // Forgot / Reset Password
  if (forgotForm) {
    forgotForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      resetError.hidden = true;
      resetSuccess.hidden = true;
      const email = document.getElementById('resetEmail').value.trim().toLowerCase();
      const recoveryWord = document.getElementById('resetRecovery').value.trim().toLowerCase();
      const newPassword = document.getElementById('resetPassword').value;

      if (!email || !recoveryWord || newPassword.length < 6) {
        resetError.textContent = 'Please enter your email, recovery word, and a new password (min. 6 characters).';
        resetError.hidden = false;
        return;
      }

      const btn = document.getElementById('resetSubmitBtn');
      btn.disabled = true;
      btn.textContent = 'Resetting password...';

      try {
        if (IS_LIVE) {
          const res = await fetch(`${CFG.API_BASE_URL}/api/auth/reset-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, recoveryWord, newPassword })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not reset password.');
          setSession(data.token, data.user);
          enterDashboard();
        } else {
          const users = getLocalUsers();
          const idx = users.findIndex(u => u.email === email && (u.recoveryWord || '').toLowerCase() === recoveryWord);
          if (idx === -1) throw new Error('Email or recovery word did not match.');
          users[idx].password = newPassword;
          localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
          resetSuccess.textContent = '✓ Password updated! You can now sign in with your new password.';
          resetSuccess.hidden = false;
          forgotForm.reset();
        }
      } catch (err) {
        resetError.textContent = err.message;
        resetError.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Reset Password';
      }
    });
  }

  // Login
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.hidden = true;
    const email = document.getElementById('loginEmail').value.trim().toLowerCase();
    const password = document.getElementById('loginPassword').value;

    const btn = document.getElementById('loginSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Signing in...';

    try {
      if (IS_LIVE) {
        const res = await fetch(`${CFG.API_BASE_URL}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Invalid email or password.');
        setSession(data.token, data.user);
      } else {
        const users = getLocalUsers();
        const found = users.find(u => u.email === email && u.password === password);
        if (!found) throw new Error('Invalid email or password. If this is your first time, tap "Create Account".');
        setSession(`local-token-${Date.now()}`, { name: found.name, email: found.email });
      }
      enterDashboard();
    } catch (err) {
      loginError.textContent = err.message;
      loginError.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign In';
    }
  });

  logoutBtn.addEventListener('click', () => {
    clearSession();
    dashboard.hidden = true;
    authScreen.hidden = false;
  });

  // Dashboard views
  function switchView(view) {
    tabEditor.classList.toggle('active', view === 'editor');
    tabPosts.classList.toggle('active', view === 'posts');
    if (tabSuperAdmin) tabSuperAdmin.classList.toggle('active', view === 'superadmin');
    editorView.hidden = view !== 'editor';
    postsView.hidden = view !== 'posts';
    if (superAdminView) superAdminView.hidden = view !== 'superadmin';
    if (view === 'posts') refreshPosts();
    if (view === 'superadmin') refreshSuperAdminPanel();
  }

  tabEditor.addEventListener('click', () => switchView('editor'));
  tabPosts.addEventListener('click', () => switchView('posts'));
  if (tabSuperAdmin) {
    tabSuperAdmin.addEventListener('click', () => switchView('superadmin'));
  }
  document.getElementById('newPostFromListBtn').addEventListener('click', () => {
    resetEditor();
    switchView('editor');
  });

  // Toolbar commands
  document.querySelectorAll('.editor-toolbar button').forEach(btn => {
    btn.addEventListener('click', () => {
      const cmd = btn.dataset.cmd;
      const val = btn.dataset.val || null;
      postEditor.focus();
      document.execCommand(cmd, false, val);
    });
  });

  // Cover image picker
  function showPreview(src) {
    coverPreviewImg.src = src;
    uploadPlaceholder.hidden = true;
    uploadPreview.hidden = false;
  }

  function resetImagePicker() {
    selectedFile = null;
    currentCoverUrl = '';
    coverFileInput.value = '';
    coverPreviewImg.src = '';
    uploadPlaceholder.hidden = false;
    uploadPreview.hidden = true;
  }

  function handleFileSelected(file) {
    if (!file || !file.type.startsWith('image/')) return;
    selectedFile = file;
    const reader = new FileReader();
    reader.onload = (ev) => showPreview(ev.target.result);
    reader.readAsDataURL(file);
  }

  uploadZone.addEventListener('click', (e) => {
    if (e.target === changeImgBtn) return;
    coverFileInput.click();
  });
  changeImgBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    coverFileInput.click();
  });
  coverFileInput.addEventListener('change', () => {
    if (coverFileInput.files && coverFileInput.files[0]) {
      handleFileSelected(coverFileInput.files[0]);
    }
  });
  uploadZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadZone.classList.add('dragover');
  });
  uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
  uploadZone.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadZone.classList.remove('dragover');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  });

  // Compress image slightly for local preview mode so localStorage doesn't overflow
  function fileToCompressedDataUrl(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const maxW = 1000;
          const scale = Math.min(1, maxW / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.8));
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function uploadCoverImage(file) {
    if (IS_LIVE) {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`${CFG.API_BASE_URL}/api/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getAuthToken()}` },
        body: fd
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Image upload to Cloudflare R2 failed.');
      return data.url;
    }
    return await fileToCompressedDataUrl(file);
  }

  function showStatus(msg, type) {
    publishStatus.textContent = msg;
    publishStatus.className = `form-status ${type}`;
    publishStatus.hidden = false;
  }

  function resetEditor() {
    editingPostId.value = '';
    postForm.reset();
    postEditor.innerHTML = '';
    resetImagePicker();
    editorHeading.textContent = 'Create a New Blog Post';
    publishBtn.textContent = 'Publish Post to Blog';
    cancelEditBtn.hidden = true;
    publishStatus.hidden = true;
    if (notifySubscribersCheck) notifySubscribersCheck.checked = true;
  }

  cancelEditBtn.addEventListener('click', resetEditor);

  // Publish or Update Post
  postForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    publishStatus.hidden = true;

    const title = postTitle.value.trim();
    const category = postCategory.value;
    const contentHtml = postEditor.innerHTML.trim();
    const plainText = stripHtml(contentHtml);

    if (!title || !plainText) {
      showStatus('Please enter a title and write your article content before publishing.', 'error');
      return;
    }

    const excerpt = postExcerpt.value.trim() || (plainText.length > 165 ? plainText.slice(0, 162) + '...' : plainText);
    const user = getCurrentUser();
    const author = (user && user.name) || CFG.DEFAULT_AUTHOR || 'Clare Wamaitha';

    publishBtn.disabled = true;
    publishBtn.textContent = editingPostId.value ? 'Saving changes...' : 'Uploading & Publishing...';

    try {
      let coverImage = currentCoverUrl;
      if (selectedFile) {
        coverImage = await uploadCoverImage(selectedFile);
      }

      const payload = {
        title,
        category,
        excerpt,
        content: contentHtml,
        coverImage: coverImage || 'image/Clare-photo-1.jpeg',
        author
      };

      let savedPost = null;
      const wasEdit = Boolean(editingPostId.value);
      const shouldNotify = Boolean(!wasEdit && notifyToggleWrap && !notifyToggleWrap.hidden && notifySubscribersCheck && notifySubscribersCheck.checked);

      if (IS_LIVE) {
        const url = wasEdit
          ? `${CFG.API_BASE_URL}/api/posts/${encodeURIComponent(editingPostId.value)}`
          : `${CFG.API_BASE_URL}/api/posts`;
        const res = await fetch(url, {
          method: wasEdit ? 'PUT' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getAuthToken()}`
          },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to publish post.');
        savedPost = data.post;
      } else {
        const posts = getLocalPosts();
        if (wasEdit) {
          const idx = posts.findIndex(p => p.id === editingPostId.value);
          if (idx !== -1) {
            posts[idx] = { ...posts[idx], ...payload, updatedAt: new Date().toISOString() };
            savedPost = posts[idx];
          }
        } else {
          savedPost = {
            id: `post-${Date.now()}`,
            slug: `${slugify(title)}-${Date.now().toString().slice(-4)}`,
            ...payload,
            createdAt: new Date().toISOString()
          };
          posts.unshift(savedPost);
        }
        saveLocalPosts(posts);
      }

      let notifyNote = '';
      if (IS_LIVE && shouldNotify && savedPost) {
        publishBtn.textContent = 'Notifying subscribers...';
        try {
          const nRes = await fetch('/api/notify', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${getAuthToken()}`
            },
            body: JSON.stringify({ type: 'new_post', post: savedPost })
          });
          const nData = await nRes.json();
          if (nRes.ok) {
            notifyNote = nData.sent > 0
              ? ` Email alert sent to ${nData.sent} subscriber${nData.sent === 1 ? '' : 's'}!`
              : ' (No subscribers to notify yet.)';
          } else {
            notifyNote = ` (Article is live, but email alert skipped: ${nData.error || 'check Gmail settings'})`;
          }
        } catch (_) {
          notifyNote = ' (Article is live; email alert could not reach /api/notify.)';
        }
      }

      resetEditor();
      showStatus(
        (wasEdit ? '✓ Article updated successfully!' : '✓ Published! Your article is now live on the Blog page.') + notifyNote,
        'success'
      );
      await refreshPosts();
    } catch (err) {
      showStatus(err.message || 'Something went wrong while publishing.', 'error');
    } finally {
      publishBtn.disabled = false;
      publishBtn.textContent = editingPostId.value ? 'Save Changes' : 'Publish Post to Blog';
    }
  });

  // Load & Render Posts List
  async function refreshPosts() {
    if (IS_LIVE) {
      try {
        const res = await fetch(`${CFG.API_BASE_URL}/api/posts`);
        const data = await res.json();
        cachedPosts = Array.isArray(data.posts) ? data.posts : [];
      } catch (_) {
        cachedPosts = [];
      }
    } else {
      cachedPosts = getLocalPosts();
    }

    postCount.textContent = String(cachedPosts.length);

    if (cachedPosts.length === 0) {
      adminPostsList.innerHTML = `<p style="color:#64748b;text-align:center;padding:32px 0;">No articles published yet. Tap "Write Post" to create your first one!</p>`;
      return;
    }

    adminPostsList.innerHTML = cachedPosts.map(p => `
      <div class="admin-post-row">
        <img class="admin-post-thumb" src="${escapeHtml(resolvePreviewImg(p.coverImage))}" alt=""/>
        <div class="admin-post-info">
          <h4>${escapeHtml(p.title)}</h4>
          <div class="admin-post-meta">${escapeHtml(p.category || 'Wellness')} · ${new Date(p.createdAt).toLocaleDateString('en-KE', { year: 'numeric', month: 'short', day: 'numeric' })}</div>
        </div>
        <div class="admin-post-actions">
          <button type="button" class="btn-edit" data-id="${escapeHtml(p.id)}">Edit</button>
          <button type="button" class="btn-hold-delete" data-id="${escapeHtml(p.id)}" title="Press and hold to delete">
            <span class="hold-fill"></span>
            <span class="hold-label">Hold to delete</span>
          </button>
        </div>
      </div>
    `).join('');

    adminPostsList.querySelectorAll('.btn-edit').forEach(btn => {
      btn.addEventListener('click', () => {
        const post = cachedPosts.find(p => p.id === btn.dataset.id);
        if (!post) return;
        editingPostId.value = post.id;
        postTitle.value = post.title || '';
        postCategory.value = post.category || 'Mental Wellness';
        postExcerpt.value = post.excerpt || '';
        postEditor.innerHTML = post.content || '';
        currentCoverUrl = post.coverImage || '';
        selectedFile = null;
        if (currentCoverUrl) showPreview(resolvePreviewImg(currentCoverUrl));
        editorHeading.textContent = 'Edit Blog Post';
        publishBtn.textContent = 'Save Changes';
        cancelEditBtn.hidden = false;
        publishStatus.hidden = true;
        if (notifySubscribersCheck) notifySubscribersCheck.checked = false;
        switchView('editor');
      });
    });

    // Hold-to-Delete Safeguard (1.1s press prevents accidental deletion)
    adminPostsList.querySelectorAll('.btn-hold-delete').forEach(btn => {
      let holdTimer = null;
      const label = btn.querySelector('.hold-label');

      const cancelHold = () => {
        if (holdTimer) {
          clearTimeout(holdTimer);
          holdTimer = null;
        }
        btn.classList.remove('holding');
        if (label) label.textContent = 'Hold to delete';
      };

      const startHold = (e) => {
        e.preventDefault();
        btn.classList.add('holding');
        if (label) label.textContent = 'Keep holding...';
        holdTimer = setTimeout(async () => {
          holdTimer = null;
          if (label) label.textContent = 'Deleting...';
          const id = btn.dataset.id;
          if (IS_LIVE) {
            await fetch(`${CFG.API_BASE_URL}/api/posts/${encodeURIComponent(id)}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${getAuthToken()}` }
            });
          } else {
            saveLocalPosts(getLocalPosts().filter(p => p.id !== id));
          }
          refreshPosts();
        }, 1100);
      };

      btn.addEventListener('pointerdown', startHold);
      btn.addEventListener('pointerup', cancelHold);
      btn.addEventListener('pointerleave', cancelHold);
      btn.addEventListener('pointercancel', cancelHold);
    });
  }

  async function refreshSuperAdminPanel() {
    const user = getCurrentUser();
    const isSuperAdmin = Boolean(user && (!user.role || user.role === 'super_admin'));
    if (!isSuperAdmin || !IS_LIVE) return;

    try {
      const [subRes, usrRes] = await Promise.all([
        fetch(`${CFG.API_BASE_URL}/api/subscribers`, { headers: { Authorization: `Bearer ${getAuthToken()}` } }),
        fetch(`${CFG.API_BASE_URL}/api/admin/users`, { headers: { Authorization: `Bearer ${getAuthToken()}` } })
      ]);

      if (subRes.ok) {
        const subData = await subRes.json();
        const count = Number(subData.count || 0);
        if (subCountBadge) subCountBadge.textContent = String(count);
        if (saSubCount) saSubCount.textContent = String(count);
        if (notifySubscribersLabel) {
          notifySubscribersLabel.textContent = `Notify ${count} subscriber${count === 1 ? '' : 's'} by email when published`;
        }
      }

      if (usrRes.ok && adminUsersList) {
        const usrData = await usrRes.json();
        const users = Array.isArray(usrData.users) ? usrData.users : [];
        const pending = users.filter(u => u.status !== 'approved');
        if (saPendingCount) saPendingCount.textContent = String(pending.length);

        adminUsersList.innerHTML = users.map(u => `
          <div class="admin-post-row">
            <div class="admin-post-info">
              <h4>${escapeHtml(u.name)} <span class="status-chip ${u.status === 'approved' ? 'approved' : 'pending'}">${escapeHtml(u.role === 'super_admin' ? 'Super Admin' : u.status)}</span></h4>
              <div class="admin-post-meta">${escapeHtml(u.email)}</div>
            </div>
            <div class="admin-post-actions">
              ${u.status !== 'approved' ? `<button type="button" class="btn-approve" data-approve-id="${escapeHtml(u.id)}">Approve</button>` : ''}
              ${u.role !== 'super_admin' ? `<button type="button" class="btn-delete" data-remove-id="${escapeHtml(u.id)}">${u.status === 'approved' ? 'Revoke' : 'Reject'}</button>` : ''}
            </div>
          </div>
        `).join('');

        adminUsersList.querySelectorAll('[data-approve-id]').forEach(btn => {
          btn.addEventListener('click', async () => {
            await fetch(`${CFG.API_BASE_URL}/api/admin/users/${encodeURIComponent(btn.dataset.approveId)}/approve`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${getAuthToken()}` }
            });
            refreshSuperAdminPanel();
          });
        });

        adminUsersList.querySelectorAll('[data-remove-id]').forEach(btn => {
          btn.addEventListener('click', async () => {
            await fetch(`${CFG.API_BASE_URL}/api/admin/users/${encodeURIComponent(btn.dataset.removeId)}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${getAuthToken()}` }
            });
            refreshSuperAdminPanel();
          });
        });
      }
    } catch (_) {}
  }

  function enterDashboard() {
    const user = getCurrentUser();
    const isSuperAdmin = Boolean(user && (!user.role || user.role === 'super_admin'));
    dashUserLabel.textContent = user ? `${user.name}${isSuperAdmin ? ' · Super Admin' : ''}` : 'Signed in';
    if (tabSuperAdmin) tabSuperAdmin.hidden = !isSuperAdmin;
    if (notifyToggleWrap) notifyToggleWrap.hidden = !isSuperAdmin;
    authScreen.hidden = true;
    dashboard.hidden = false;
    refreshPosts();
    if (isSuperAdmin) refreshSuperAdminPanel();
  }

  // Auto-restore login session
  if (getAuthToken() && getCurrentUser()) {
    enterDashboard();
  }
});
