/* ============================================
   SHALAM WELLNESS — theme.js
   Light / Evening Calm Dark Mode + Tactile Toggle Squash
   ============================================ */

(function initThemeImmediate() {
  try {
    const saved = localStorage.getItem('sw_theme');
    if (saved === 'dark' || (!saved && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.setAttribute('data-theme', 'light');
    }
  } catch (_) {}
})();

document.addEventListener('DOMContentLoaded', () => {
  // Auto-update copyright year (minimum 2027, auto-advances every year)
  const displayYear = Math.max(2027, new Date().getFullYear());
  document.querySelectorAll('.js-year').forEach(el => {
    el.textContent = String(displayYear);
  });

  const navInner = document.querySelector('.navbar .nav-inner');
  if (!navInner || document.getElementById('themeToggleBtn')) return;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'themeToggleBtn';
  btn.className = 'theme-toggle';
  btn.setAttribute('aria-label', 'Switch between Light and Evening Calm Dark mode');
  btn.setAttribute('title', 'Switch Light / Dark mode');
  btn.innerHTML = `
    <span class="theme-toggle-thumb">
      <svg class="icon-sun" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>
      </svg>
      <svg class="icon-moon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
      </svg>
    </span>
  `;

  const navToggle = navInner.querySelector('.nav-toggle');
  if (navToggle) {
    navInner.insertBefore(btn, navToggle);
  } else {
    navInner.appendChild(btn);
  }

  btn.addEventListener('click', () => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const next = isDark ? 'light' : 'dark';

    // Tactile "Toggle Squash" animation
    btn.classList.add('is-squashing');
    setTimeout(() => {
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('sw_theme', next); } catch (_) {}
      setTimeout(() => btn.classList.remove('is-squashing'), 140);
    }, 90);
  });
});
