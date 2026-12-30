const state = {
  lang: localStorage.getItem('erasmus_lang') === 'tr' ? 'tr' : 'en',
  view: 'home',
  user: null,
  authConfig: { googleClientId: null, googleOAuthConfigured: false, demoGmailEnabled: false },
  stats: { countries: 0, schools: 0, students: 0, activities: 0, teachers: 0 },
  countries: [],
  schools: [],
  students: [],
  activities: [],
  categories: [],
  teachers: [],
  filters: {
    schoolCountryId: '',
    studentCountryId: '',
    studentSchoolId: '',
    activityCountryId: '',
    activitySchoolId: '',
    activityCategory: '',
    activitySearch: '',
  },
  teacherTab: 'add-activity',
  adminTab: 'countries',
};

// --- i18n Helpers ---
function t(key) {
  const dict = window.ERASMUS_I18N[state.lang] || window.ERASMUS_I18N.tr;
  return dict[key] !== undefined ? dict[key] : (window.ERASMUS_I18N.tr[key] || key);
}

function getCategoryObj(nameTr) {
  return state.categories.find((c) => c.name_tr === nameTr) || null;
}

function tCategory(catName) {
  const found = getCategoryObj(catName);
  if (found) return state.lang === 'en' ? (found.name_en || found.name_tr) : found.name_tr;
  const fallback = t(`cat_${catName}`);
  return fallback !== `cat_${catName}` ? fallback : catName;
}

function getCategoryBannerStyle(catName) {
  const found = getCategoryObj(catName);
  const color = found && found.color ? found.color : '#1d4ed8';
  return `linear-gradient(135deg, #0f172a 0%, ${color} 100%)`;
}

function getCategoryIcon(catName) {
  const found = getCategoryObj(catName);
  return (found && found.icon) || '✨';
}

function getCategoryOptionsHtml(selectedVal = '') {
  const items = state.categories.map((c) => ({
    value: c.name_tr,
    label: state.lang === 'en' ? (c.name_en || c.name_tr) : c.name_tr,
  }));
  if (selectedVal && !items.some((i) => i.value === selectedVal)) {
    items.push({ value: selectedVal, label: tCategory(selectedVal) });
  }
  return items
    .map(
      (i) =>
        `<option value="${escapeHtml(i.value)}" ${selectedVal === i.value ? 'selected' : ''}>${escapeHtml(i.label)}</option>`
    )
    .join('');
}

function applyStaticTranslations() {
  document.documentElement.lang = state.lang;
  document.title = t('pageTitle');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === state.lang);
  });
}

function setLanguage(lang) {
  state.lang = lang === 'en' ? 'en' : 'tr';
  localStorage.setItem('erasmus_lang', state.lang);
  applyStaticTranslations();
  renderNavbar();
  renderView();
}

// --- Utilities ---
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderFlag(code, altName = '', size = 'sm') {
  const clean = String(code || '').trim().toLowerCase().replace(/[^a-z]/g, '');
  if (clean.length !== 2) return '';
  const width = size === 'lg' ? 160 : 40;
  const width2x = size === 'lg' ? 320 : 80;
  return `<img class="flag-img flag-img-${size}" src="https://flagcdn.com/w${width}/${clean}.png" srcset="https://flagcdn.com/w${width2x}/${clean}.png 2x" alt="${escapeHtml(altName || clean.toUpperCase())}" loading="lazy" onerror="this.style.display='none'" />`;
}

function extractYouTubeId(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url.startsWith('http') ? url : `https://${url}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    let id = '';
    if (host === 'youtu.be') {
      id = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.pathname === '/watch') {
        id = parsed.searchParams.get('v') || '';
      } else {
        const parts = parsed.pathname.split('/').filter(Boolean);
        if (['embed', 'shorts', 'live', 'v'].includes(parts[0]) && parts[1]) {
          id = parts[1];
        }
      }
    }
    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

function getInitials(name) {
  const parts = String(name || 'E').trim().split(/\s+/);
  return parts
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(state.lang === 'en' ? 'en-GB' : 'tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'toast-error' : type === 'success' ? 'toast-success' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3600);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Error');
  }
  return data;
}

async function compressImageToDataUrl(file, maxDim = 1400, quality = 0.82) {
  const rawDataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('File read error'));
    reader.readAsDataURL(file);
  });

  // Skip canvas re-encoding for GIFs or small files (< 250 KB)
  if (file.type === 'image/gif' || file.size < 250 * 1024) {
    return rawDataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width <= maxDim && height <= maxDim) {
        resolve(rawDataUrl);
        return;
      }
      const scale = Math.min(maxDim / width, maxDim / height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      resolve(canvas.toDataURL(outMime, quality));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

async function uploadImageFile(file) {
  if (!file) return '';
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Max 10 MB');
  }
  const dataUrl = await compressImageToDataUrl(file);
  const result = await api('/api/upload', {
    method: 'POST',
    body: JSON.stringify({ dataUrl }),
  });
  return result.url;
}

// --- Modal Controls ---
function openModal(title, bodyHtml, { large = false } = {}) {
  const backdrop = document.getElementById('modalBackdrop');
  const card = document.getElementById('modalCard');
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = bodyHtml;
  card.classList.toggle('modal-lg', large);
  backdrop.classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.add('hidden');
  document.getElementById('modalBody').innerHTML = '';
}

// --- Data Loading ---
async function refreshPublicData() {
  const [stats, countriesRes, schoolsRes, studentsRes, activitiesRes, categoriesRes] = await Promise.all([
    api('/api/stats'),
    api('/api/countries'),
    api('/api/schools'),
    api('/api/students'),
    api('/api/activities'),
    api('/api/categories'),
  ]);
  state.stats = stats;
  state.countries = countriesRes.countries;
  state.schools = schoolsRes.schools;
  state.students = studentsRes.students;
  state.activities = activitiesRes.activities;
  state.categories = categoriesRes.categories;
}

async function refreshAdminTeachers() {
  if (state.user && state.user.role === 'admin') {
    const res = await api('/api/admin/teachers');
    state.teachers = res.teachers;
  }
}

async function bootstrap() {
  applyStaticTranslations();
  try {
    const [config, me] = await Promise.all([api('/api/auth/config'), api('/api/auth/me')]);
    state.authConfig = config;
    state.user = me.user;
    await refreshPublicData();
    if (state.user && state.user.role === 'admin') {
      await refreshAdminTeachers();
    }
    if (state.authConfig.googleOAuthConfigured) {
      loadGoogleIdentityScript();
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
  renderNavbar();
  renderView();
}

function loadGoogleIdentityScript() {
  if (document.getElementById('gsi-script')) return;
  const script = document.createElement('script');
  script.id = 'gsi-script';
  script.src = 'https://accounts.google.com/gsi/client';
  script.async = true;
  script.defer = true;
  document.head.appendChild(script);
}

// --- Navigation ---
function setView(viewName) {
  state.view = viewName;
  document.getElementById('navLinks').classList.remove('open');
  renderNavbar();
  renderView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderNavbar() {
  document.querySelectorAll('.nav-link').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === state.view);
  });

  const actions = document.getElementById('navActions');
  if (!state.user) {
    actions.innerHTML = `
      <button class="btn btn-primary btn-sm" id="navTeacherLoginBtn">${escapeHtml(t('teacherLoginBtn'))}</button>
      <button class="btn btn-admin btn-sm" id="navAdminLoginBtn">${escapeHtml(t('adminBtn'))}</button>
    `;
    document.getElementById('navTeacherLoginBtn').onclick = () => openTeacherAuthModal('login');
    document.getElementById('navAdminLoginBtn').onclick = () => openAdminLoginModal();
    return;
  }

  if (state.user.role === 'admin') {
    actions.innerHTML = `
      <button class="btn ${state.view === 'admin' ? 'btn-gold' : 'btn-admin'} btn-sm" id="navAdminPanelBtn">${escapeHtml(t('adminPanelBtn'))}</button>
      <div class="user-chip">
        <span class="user-dot admin-dot">A</span>
        <span>Admin</span>
      </div>
      <button class="btn btn-ghost btn-sm" id="navLogoutBtn">${escapeHtml(t('logoutBtn'))}</button>
    `;
    document.getElementById('navAdminPanelBtn').onclick = async () => {
      await refreshAdminTeachers();
      setView('admin');
    };
    document.getElementById('navLogoutBtn').onclick = handleLogout;
    return;
  }

  actions.innerHTML = `
    <button class="btn btn-gold btn-sm" id="navQuickActivityBtn">${escapeHtml(t('quickActivityBtn'))}</button>
    <button class="btn ${state.view === 'teacher' ? 'btn-primary' : 'btn-outline'} btn-sm" id="navTeacherPanelBtn">${escapeHtml(t('teacherPanelBtn'))}</button>
    <div class="user-chip" title="${escapeHtml(state.user.email)}">
      <span class="user-dot">${escapeHtml(getInitials(state.user.full_name))}</span>
      <span>${escapeHtml(state.user.full_name.split(' ')[0])}</span>
    </div>
    <button class="btn btn-ghost btn-sm" id="navLogoutBtn">${escapeHtml(t('logoutBtn'))}</button>
  `;
  document.getElementById('navQuickActivityBtn').onclick = () => {
    state.teacherTab = 'add-activity';
    setView('teacher');
  };
  document.getElementById('navTeacherPanelBtn').onclick = () => setView('teacher');
  document.getElementById('navLogoutBtn').onclick = handleLogout;
}

async function handleLogout() {
  try {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    state.teachers = [];
    if (state.view === 'admin' || state.view === 'teacher') {
      state.view = 'home';
    }
    showToast(t('toastLoggedOut'), 'success');
    renderNavbar();
    renderView();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// --- View Router ---
function renderView() {
  const main = document.getElementById('appMain');
  if (state.view === 'home') return renderHomeView(main);
  if (state.view === 'countries') return renderCountriesView(main);
  if (state.view === 'schools') return renderSchoolsView(main);
  if (state.view === 'students') return renderStudentsView(main);
  if (state.view === 'activities') return renderActivitiesView(main);
  if (state.view === 'teacher') return renderTeacherPanel(main);
  if (state.view === 'admin') return renderAdminPanel(main);
  renderHomeView(main);
}

// --- HOME VIEW ---
function renderHomeView(main) {
  const latestActivities = state.activities.slice(0, 3);
  const featuredStudents = state.students.slice(0, 3);

  main.innerHTML = `
    <section class="hero">
      <div class="container hero-grid">
        <div class="hero-content">
          <div class="hero-eyebrow">${escapeHtml(t('heroEyebrow'))}</div>
          <h1>${escapeHtml(t('heroTitle'))}</h1>
          <p>${escapeHtml(t('heroDesc'))}</p>
          <div class="hero-cta">
            <button class="btn btn-gold" id="heroActivitiesBtn">${escapeHtml(t('heroExploreBtn'))}</button>
            ${
              state.user
                ? `<button class="btn btn-outline" id="heroPanelBtn">${escapeHtml(
                    state.user.role === 'admin' ? t('heroGoAdminBtn') : t('heroAddActivityBtn')
                  )}</button>`
                : ''
            }
          </div>
        </div>
      </div>
    </section>

    <section class="container stats-wrap">
      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-icon">🌍</div>
          <div>
            <div class="stat-val">${state.stats.countries}</div>
            <div class="stat-label">${escapeHtml(t('statCountries'))}</div>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon">🏫</div>
          <div>
            <div class="stat-val">${state.stats.schools}</div>
            <div class="stat-label">${escapeHtml(t('statSchools'))}</div>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon">🎓</div>
          <div>
            <div class="stat-val">${state.stats.students}</div>
            <div class="stat-label">${escapeHtml(t('statStudents'))}</div>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon">👩‍🏫</div>
          <div>
            <div class="stat-val">${state.stats.teachers}</div>
            <div class="stat-label">${escapeHtml(t('statTeachers'))}</div>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon">📅</div>
          <div>
            <div class="stat-val">${state.stats.activities}</div>
            <div class="stat-label">${escapeHtml(t('statActivities'))}</div>
          </div>
        </div>
      </div>
    </section>

    <section class="container section-block">
      <div class="section-head">
        <div>
          <h2>${escapeHtml(t('homeRecentActivities'))}</h2>
          <p class="section-subtitle">${escapeHtml(t('homeRecentActivitiesSub'))}</p>
        </div>
        <button class="btn btn-outline btn-sm" data-nav="activities">${escapeHtml(t('homeAllActivities'))}</button>
      </div>
      ${
        latestActivities.length === 0
          ? `<div class="empty-state">${escapeHtml(t('homeEmptyActivities'))}</div>`
          : `<div class="card-grid">${latestActivities.map(renderActivityCard).join('')}</div>`
      }
    </section>

    <section class="container section-block">
      <div class="section-head">
        <div>
          <h2>${escapeHtml(t('homeMeetStudents'))}</h2>
          <p class="section-subtitle">${escapeHtml(t('homeMeetStudentsSub'))}</p>
        </div>
        <button class="btn btn-outline btn-sm" data-nav="students">${escapeHtml(t('homeAllStudents'))}</button>
      </div>
      ${
        featuredStudents.length === 0
          ? `<div class="empty-state">${escapeHtml(t('homeEmptyStudents'))}</div>`
          : `<div class="card-grid">${featuredStudents.map(renderStudentCard).join('')}</div>`
      }
    </section>
  `;

  document.getElementById('heroActivitiesBtn').onclick = () => setView('activities');
  const heroPanelBtn = document.getElementById('heroPanelBtn');
  if (heroPanelBtn) {
    heroPanelBtn.onclick = async () => {
      if (state.user.role === 'admin') {
        await refreshAdminTeachers();
        setView('admin');
      } else {
        state.teacherTab = 'add-activity';
        setView('teacher');
      }
    };
  }

  main.querySelectorAll('[data-country-jump]').forEach((btn) => {
    btn.onclick = () => {
      const c = state.countries.find((x) => x.id === Number(btn.dataset.countryJump));
      if (c) openCountryDetailModal(c);
    };
  });

  bindDynamicCardEvents(main);
}

// --- COUNTRIES VIEW ---
function renderCountriesView(main) {
  main.innerHTML = `
    <section class="container section-block">
      <div class="section-head">
        <div>
          <h2>${escapeHtml(t('countriesTitle'))}</h2>
          <p class="section-subtitle">${escapeHtml(t('countriesSub'))}</p>
        </div>
        ${
          state.user && state.user.role === 'admin'
            ? `<button class="btn btn-primary btn-sm" id="addCountryQuickBtn">${escapeHtml(t('addCountryQuick'))}</button>`
            : ''
        }
      </div>

      ${
        state.countries.length === 0
          ? `<div class="empty-state">${escapeHtml(t('emptyCountries'))}</div>`
          : `<div class="card-grid">
              ${state.countries
                .map(
                  (c) => `
                <article class="card">
                  <div class="card-cover" style="background: linear-gradient(135deg, #0f3d91 0%, #1d4ed8 100%)">
                    ${
                      c.image_url
                        ? `<img src="${escapeHtml(c.image_url)}" alt="${escapeHtml(c.name)}" />`
                        : renderFlag(c.code, c.name, 'lg') || `<span class="card-cover-placeholder">🌍</span>`
                    }
                    <span class="cover-badge">${escapeHtml(c.code)}</span>
                    <span class="cover-badge cover-badge-right">${c.school_count || 0} ${escapeHtml(t('schoolUnit'))}</span>
                  </div>
                  <div class="card-body">
                    <h3 class="card-title">${renderFlag(c.code, c.name, 'md')}${escapeHtml(c.name)}</h3>
                    <div class="card-meta">
                      <span>🏛️ ${escapeHtml(t('capitalLabel'))}: <strong>${escapeHtml(c.capital)}</strong></span>
                      <span>🗣️ ${escapeHtml(t('languageLabel'))}: <strong>${escapeHtml(c.language)}</strong></span>
                    </div>
                    <p class="card-text">${escapeHtml(c.summary)}</p>
                    <div class="card-footer">
                      <span class="pill">🎓 ${c.student_count || 0} · 👩‍🏫 ${c.teacher_count || 0} · 📅 ${c.activity_count || 0}</span>
                      <button class="btn btn-outline btn-sm" data-open-country="${c.id}">${escapeHtml(t('inspectBtn'))}</button>
                    </div>
                  </div>
                </article>
              `
                )
                .join('')}
            </div>`
      }
    </section>
  `;

  const quickBtn = document.getElementById('addCountryQuickBtn');
  if (quickBtn) {
    quickBtn.onclick = () => {
      state.adminTab = 'countries';
      setView('admin');
    };
  }

  main.querySelectorAll('[data-open-country]').forEach((btn) => {
    btn.onclick = () => {
      const country = state.countries.find((c) => c.id === Number(btn.dataset.openCountry));
      if (country) openCountryDetailModal(country);
    };
  });
}

function openCountryDetailModal(country) {
  const countrySchools = state.schools.filter((s) => s.country_id === country.id);
  const html = `
    ${
      country.image_url
        ? `<img src="${escapeHtml(country.image_url)}" alt="${escapeHtml(country.name)}" style="width:100%;max-height:240px;object-fit:cover;border-radius:12px;margin-bottom:16px;" />`
        : ''
    }
    <div class="tag-row">
      <span class="pill">🏛️ ${escapeHtml(t('capitalLabel'))}: ${escapeHtml(country.capital)}</span>
      <span class="pill pill-gold">🗣️ ${escapeHtml(t('languageLabel'))}: ${escapeHtml(country.language)}</span>
      ${country.population ? `<span class="pill pill-slate">👥 ${escapeHtml(t('populationLabel'))}: ${escapeHtml(country.population)}</span>` : ''}
      <span class="pill pill-slate">🏫 ${country.school_count || 0} ${escapeHtml(t('schoolUnit'))}</span>
      <span class="pill pill-slate">🎓 ${country.student_count || 0} ${escapeHtml(t('studentUnit'))}</span>
      <span class="pill pill-slate">👩‍🏫 ${country.teacher_count || 0} ${escapeHtml(t('teacherUnit'))}</span>
      <span class="pill pill-slate">📅 ${country.activity_count || 0} ${escapeHtml(t('activityUnit'))}</span>
    </div>
    <p style="margin-top:0;">${escapeHtml(country.summary)}</p>
    ${
      country.culture_notes
        ? `<div class="info-box"><strong>${escapeHtml(t('cultureNotesLabel'))}</strong><br/>${escapeHtml(country.culture_notes)}</div>`
        : ''
    }
    <h4 style="margin:18px 0 10px;">${escapeHtml(t('countrySchoolsHeading'))} (${countrySchools.length})</h4>
    ${
      countrySchools.length === 0
        ? `<p class="form-hint">${escapeHtml(t('noSchoolsInCountry'))}</p>`
        : countrySchools
            .map(
              (s) => `
          <div class="comment-item" style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
            <div>
              <strong>${escapeHtml(s.name)}</strong>
              <div class="form-hint">📍 ${escapeHtml(s.city)} · ${escapeHtml(t('coordinatorLabel'))}: ${escapeHtml(s.coordinator_name || '-')}</div>
            </div>
            <button class="btn btn-outline btn-sm" data-modal-school="${s.id}">${escapeHtml(t('viewSchoolBtn'))}</button>
          </div>
        `
            )
            .join('')
    }
  `;

  openModal(`${country.name} (${country.code})`, html, { large: true });
  document.querySelectorAll('[data-modal-school]').forEach((btn) => {
    btn.onclick = () => {
      const s = state.schools.find((x) => x.id === Number(btn.dataset.modalSchool));
      if (s) openSchoolDetailModal(s);
    };
  });
}

// --- SCHOOLS VIEW ---
function renderSchoolsView(main) {
  const filtered = state.schools.filter((s) => {
    if (state.filters.schoolCountryId && s.country_id !== Number(state.filters.schoolCountryId)) {
      return false;
    }
    return true;
  });

  main.innerHTML = `
    <section class="container section-block">
      <div class="section-head">
        <div>
          <h2>${escapeHtml(t('schoolsTitle'))}</h2>
          <p class="section-subtitle">${escapeHtml(t('schoolsSub'))}</p>
        </div>
        ${
          state.user && state.user.role === 'admin'
            ? `<button class="btn btn-primary btn-sm" id="addSchoolQuickBtn">${escapeHtml(t('addSchoolQuick'))}</button>`
            : ''
        }
      </div>

      <div class="filter-bar">
        <select id="schoolCountryFilter">
          <option value="">${escapeHtml(t('allCountries'))}</option>
          ${state.countries
            .map(
              (c) =>
                `<option value="${c.id}" ${
                  String(state.filters.schoolCountryId) === String(c.id) ? 'selected' : ''
                }>${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`
            )
            .join('')}
        </select>
        <span class="form-hint">${filtered.length} ${escapeHtml(t('schoolsListed'))}</span>
      </div>

      ${
        filtered.length === 0
          ? `<div class="empty-state">${escapeHtml(t('emptySchools'))}</div>`
          : `<div class="card-grid">
              ${filtered
                .map(
                  (s) => `
                <article class="card">
                  <div class="card-cover" style="background: linear-gradient(135deg, #1e3a8a 0%, #0284c7 100%)">
                    ${
                      s.image_url
                        ? `<img src="${escapeHtml(s.image_url)}" alt="${escapeHtml(s.name)}" />`
                        : `<span class="card-cover-placeholder">🏫</span>`
                    }
                    <span class="cover-badge">${renderFlag(s.country_code, s.country_name)}${escapeHtml(s.country_name)}</span>
                    <span class="cover-badge cover-badge-right">${s.activity_count || 0} ${escapeHtml(t('activityUnit'))}</span>
                  </div>
                  <div class="card-body">
                    <h3 class="card-title">${escapeHtml(s.name)}</h3>
                    <div class="card-meta">
                      <span>📍 ${escapeHtml(s.city)}</span>
                      ${s.coordinator_name ? `<span>👩‍🏫 ${escapeHtml(s.coordinator_name)}</span>` : ''}
                    </div>
                    <p class="card-text">${escapeHtml(s.description)}</p>
                    <div class="card-footer">
                      <span class="pill">🎓 ${s.enrolled_erasmus_students || 0} ${escapeHtml(t('studentUnit'))} · 👩‍🏫 ${s.teacher_count || 0} ${escapeHtml(t('teacherUnit'))}</span>
                      <button class="btn btn-outline btn-sm" data-open-school="${s.id}">${escapeHtml(t('detailBtn'))}</button>
                    </div>
                  </div>
                </article>
              `
                )
                .join('')}
            </div>`
      }
    </section>
  `;

  const quickBtn = document.getElementById('addSchoolQuickBtn');
  if (quickBtn) {
    quickBtn.onclick = () => {
      state.adminTab = 'schools';
      setView('admin');
    };
  }

  document.getElementById('schoolCountryFilter').onchange = (e) => {
    state.filters.schoolCountryId = e.target.value;
    renderSchoolsView(main);
  };

  main.querySelectorAll('[data-open-school]').forEach((btn) => {
    btn.onclick = () => {
      const s = state.schools.find((x) => x.id === Number(btn.dataset.openSchool));
      if (s) openSchoolDetailModal(s);
    };
  });
}

function openSchoolDetailModal(school) {
  const schoolStudents = state.students.filter((st) => st.school_id === school.id);
  const schoolActivities = state.activities.filter((a) => a.school_id === school.id);

  const html = `
    ${
      school.image_url
        ? `<img src="${escapeHtml(school.image_url)}" alt="${escapeHtml(school.name)}" style="width:100%;max-height:240px;object-fit:cover;border-radius:12px;margin-bottom:16px;" />`
        : ''
    }
    <div class="tag-row">
      <span class="pill">${renderFlag(school.country_code, school.country_name)}${escapeHtml(school.country_name)}</span>
      <span class="pill pill-slate">📍 ${escapeHtml(school.city)}</span>
      ${school.founded_year ? `<span class="pill pill-slate">🗓️ ${escapeHtml(t('foundedLabel'))}: ${school.founded_year}</span>` : ''}
      ${school.student_count ? `<span class="pill pill-gold">👥 ${escapeHtml(t('totalStudentsLabel'))}: ${school.student_count}</span>` : ''}
      <span class="pill pill-slate">👩‍🏫 ${school.teacher_count || 0} ${escapeHtml(t('teacherUnit'))}</span>
    </div>
    <p>${escapeHtml(school.description)}</p>
    <div class="card-meta" style="margin-bottom:16px;">
      ${school.coordinator_name ? `<span>👩‍🏫 <strong>${escapeHtml(t('coordinatorLabel'))}:</strong> ${escapeHtml(school.coordinator_name)}</span>` : ''}
      ${
        school.website
          ? `<span>🌐 <a href="${escapeHtml(school.website)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t('schoolWebsite'))}</a></span>`
          : ''
      }
    </div>

    <h4 style="margin:16px 0 8px;">${escapeHtml(t('schoolStudentsHeading'))} (${schoolStudents.length})</h4>
    ${
      schoolStudents.length === 0
        ? `<p class="form-hint">${escapeHtml(t('noStudentsInSchool'))}</p>`
        : `<div class="tag-row">${schoolStudents
            .map((st) => `<span class="pill pill-slate">🎓 ${escapeHtml(st.full_name)} (${escapeHtml(st.grade)})</span>`)
            .join('')}</div>`
    }

    <h4 style="margin:18px 0 8px;">${escapeHtml(t('schoolActivitiesHeading'))} (${schoolActivities.length})</h4>
    ${
      schoolActivities.length === 0
        ? `<p class="form-hint">${escapeHtml(t('noActivitiesInSchool'))}</p>`
        : schoolActivities
            .map(
              (a) => `
          <div class="comment-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
            <div>
              <strong>${escapeHtml(a.title)}</strong>
              <div class="form-hint">${escapeHtml(tCategory(a.category))} · ${formatDate(a.event_date)}</div>
            </div>
            <button class="btn btn-outline btn-sm" data-modal-activity="${a.id}">${escapeHtml(t('readBtn'))}</button>
          </div>
        `
            )
            .join('')
    }
  `;

  openModal(school.name, html, { large: true });
  document.querySelectorAll('[data-modal-activity]').forEach((btn) => {
    btn.onclick = () => openActivityDetailModal(Number(btn.dataset.modalActivity));
  });
}

// --- STUDENTS VIEW ---
function renderStudentCard(st) {
  const hobbyList = st.hobbies
    ? st.hobbies
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 4)
    : [];

  return `
    <article class="card">
      <div class="student-header">
        <div class="avatar">
          ${
            st.photo_url
              ? `<img src="${escapeHtml(st.photo_url)}" alt="${escapeHtml(st.full_name)}" />`
              : escapeHtml(getInitials(st.full_name))
          }
        </div>
        <div>
          <h3 class="card-title" style="margin-bottom:3px;">${escapeHtml(st.full_name)}</h3>
          <div class="form-hint">${renderFlag(st.country_code, st.country_name)}${escapeHtml(st.school_name)}</div>
          <div class="tag-row" style="margin:6px 0 0;">
            <span class="pill">${escapeHtml(st.grade)}</span>
            ${st.age ? `<span class="pill pill-slate">${st.age} ${escapeHtml(t('ageSuffix'))}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="card-body" style="padding-top:10px;">
        <p class="card-text">${escapeHtml(st.bio)}</p>
        ${st.erasmus_quote ? `<div class="quote-box">“${escapeHtml(st.erasmus_quote)}”</div>` : ''}
        ${
          hobbyList.length
            ? `<div class="tag-row">${hobbyList.map((h) => `<span class="pill pill-gold">${escapeHtml(h)}</span>`).join('')}</div>`
            : ''
        }
        <div class="card-footer">
          <span class="form-hint">🗣️ ${escapeHtml(st.languages || t('notSpecified'))}</span>
          <button class="btn btn-outline btn-sm" data-open-student="${st.id}">${escapeHtml(t('viewProfileBtn'))}</button>
        </div>
      </div>
    </article>
  `;
}

function renderStudentsView(main) {
  const filtered = state.students.filter((st) => {
    if (state.filters.studentCountryId && st.country_id !== Number(state.filters.studentCountryId)) {
      return false;
    }
    if (state.filters.studentSchoolId && st.school_id !== Number(state.filters.studentSchoolId)) {
      return false;
    }
    return true;
  });

  main.innerHTML = `
    <section class="container section-block">
      <div class="section-head">
        <div>
          <h2>${escapeHtml(t('studentsTitle'))}</h2>
          <p class="section-subtitle">${escapeHtml(t('studentsSub'))}</p>
        </div>
        ${
          state.user
            ? `<button class="btn btn-primary btn-sm" id="addStudentTopBtn">${escapeHtml(t('addStudentTop'))}</button>`
            : `<button class="btn btn-outline btn-sm" id="loginToAddStudentBtn">${escapeHtml(t('loginToAddStudent'))}</button>`
        }
      </div>

      <div class="filter-bar">
        <select id="studentCountryFilter">
          <option value="">${escapeHtml(t('allCountries'))}</option>
          ${state.countries
            .map(
              (c) =>
                `<option value="${c.id}" ${
                  String(state.filters.studentCountryId) === String(c.id) ? 'selected' : ''
                }>${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`
            )
            .join('')}
        </select>
        <select id="studentSchoolFilter">
          <option value="">${escapeHtml(t('allSchools'))}</option>
          ${state.schools
            .map(
              (s) =>
                `<option value="${s.id}" ${
                  String(state.filters.studentSchoolId) === String(s.id) ? 'selected' : ''
                }>${escapeHtml(s.name)} (${escapeHtml(s.country_code || '')})</option>`
            )
            .join('')}
        </select>
        <span class="form-hint">${filtered.length} ${escapeHtml(t('studentsShown'))}</span>
      </div>

      ${
        filtered.length === 0
          ? `<div class="empty-state">${escapeHtml(t('emptyStudents'))}</div>`
          : `<div class="card-grid">${filtered.map(renderStudentCard).join('')}</div>`
      }
    </section>
  `;

  const addBtn = document.getElementById('addStudentTopBtn');
  if (addBtn) {
    addBtn.onclick = () => {
      if (state.user.role === 'admin') {
        state.adminTab = 'students';
        setView('admin');
      } else {
        state.teacherTab = 'add-student';
        setView('teacher');
      }
    };
  }
  const loginBtn = document.getElementById('loginToAddStudentBtn');
  if (loginBtn) loginBtn.onclick = () => openTeacherAuthModal('login');

  document.getElementById('studentCountryFilter').onchange = (e) => {
    state.filters.studentCountryId = e.target.value;
    renderStudentsView(main);
  };
  document.getElementById('studentSchoolFilter').onchange = (e) => {
    state.filters.studentSchoolId = e.target.value;
    renderStudentsView(main);
  };

  bindDynamicCardEvents(main);
}

function openStudentDetailModal(st) {
  const html = `
    <div style="display:flex;gap:16px;align-items:center;margin-bottom:18px;">
      <div class="avatar" style="width:76px;height:76px;font-size:1.5rem;">
        ${st.photo_url ? `<img src="${escapeHtml(st.photo_url)}" alt="${escapeHtml(st.full_name)}" />` : escapeHtml(getInitials(st.full_name))}
      </div>
      <div>
        <h3 style="margin-bottom:4px;">${escapeHtml(st.full_name)}</h3>
        <div class="form-hint">${renderFlag(st.country_code, st.country_name)}${escapeHtml(st.school_name)} · ${escapeHtml(st.school_city || '')}</div>
        <div class="tag-row" style="margin-top:8px;">
          <span class="pill">${escapeHtml(t('gradeLabel'))}: ${escapeHtml(st.grade)}</span>
          ${st.age ? `<span class="pill pill-slate">${escapeHtml(t('ageLabel'))}: ${st.age}</span>` : ''}
          ${st.languages ? `<span class="pill pill-green">🗣️ ${escapeHtml(st.languages)}</span>` : ''}
        </div>
      </div>
    </div>
    <p>${escapeHtml(st.bio)}</p>
    ${st.erasmus_quote ? `<div class="quote-box">“${escapeHtml(st.erasmus_quote)}”</div>` : ''}
    ${
      st.hobbies
        ? `<p><strong>${escapeHtml(t('hobbiesLabel'))}:</strong> ${escapeHtml(st.hobbies)}</p>`
        : ''
    }
    ${
      st.added_by_name
        ? `<div class="form-hint" style="margin-top:14px;border-top:1px solid var(--border);padding-top:10px;">${escapeHtml(t('addedByTeacher'))}: ${escapeHtml(st.added_by_name)}</div>`
        : ''
    }
  `;
  openModal(t('studentProfileModal'), html);
}

// --- ACTIVITIES VIEW ---
function renderActivityCard(a) {
  const bg = getCategoryBannerStyle(a.category);
  const icon = getCategoryIcon(a.category);
  const ytId = extractYouTubeId(a.video_url);
  const coverSrc = a.image_url || (ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : '');
  const authorBadge =
    a.author_provider === 'google'
      ? `${escapeHtml(a.author_name || 'Teacher')} (Gmail)`
      : escapeHtml(a.author_name || 'Coordinator');

  return `
    <article class="card">
      <div class="card-cover" style="background: ${bg}">
        ${
          coverSrc
            ? `<img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(a.title)}" />`
            : `<span class="card-cover-placeholder">${icon}</span>`
        }
        <span class="cover-badge">${escapeHtml(tCategory(a.category))}</span>
        <span class="cover-badge cover-badge-right">${renderFlag(a.country_code, a.country_name)}${escapeHtml(a.country_name)}</span>
        ${ytId ? `<span class="cover-video-badge">${escapeHtml(t('videoBadge'))}</span>` : ''}
      </div>
      <div class="card-body">
        <div class="card-meta">
          <span>📅 ${formatDate(a.event_date)}</span>
          <span>🏫 ${escapeHtml(a.school_name)}</span>
        </div>
        <h3 class="card-title">${escapeHtml(a.title)}</h3>
        <p class="card-text">${escapeHtml(a.summary)}</p>
        <div class="form-hint" style="margin-bottom:10px;">✍️ ${authorBadge}${a.location ? ` · 📍 ${escapeHtml(a.location)}` : ''}</div>
        <div class="card-footer">
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="btn btn-ghost btn-sm" data-like-activity="${a.id}" title="${escapeHtml(t('likeTitle'))}">❤️ <span>${a.likes_count || 0}</span></button>
            <span class="form-hint">💬 ${a.comment_count || 0}</span>
          </div>
          <button class="btn btn-outline btn-sm" data-open-activity="${a.id}">${escapeHtml(t('detailsBtn'))}</button>
        </div>
      </div>
    </article>
  `;
}

function renderActivitiesView(main) {
  const q = state.filters.activitySearch.trim().toLowerCase();
  const filtered = state.activities.filter((a) => {
    if (state.filters.activityCountryId && a.country_id !== Number(state.filters.activityCountryId)) return false;
    if (state.filters.activitySchoolId && a.school_id !== Number(state.filters.activitySchoolId)) return false;
    if (state.filters.activityCategory && a.category !== state.filters.activityCategory) return false;
    if (
      q &&
      !`${a.title} ${a.summary} ${a.content} ${a.school_name} ${a.location || ''}`
        .toLowerCase()
        .includes(q)
    ) {
      return false;
    }
    return true;
  });

  main.innerHTML = `
    <section class="container section-block">
      <div class="section-head">
        <div>
          <h2>${escapeHtml(t('activitiesTitle'))}</h2>
          <p class="section-subtitle">${escapeHtml(t('activitiesSub'))}</p>
        </div>
        ${
          state.user
            ? `<button class="btn btn-gold btn-sm" id="addActivityTopBtn">${escapeHtml(t('addActivityTop'))}</button>`
            : `<button class="btn btn-primary btn-sm" id="loginToPostBtn">${escapeHtml(t('loginToPost'))}</button>`
        }
      </div>

      <div class="filter-bar">
        <input type="search" id="activitySearchInput" placeholder="${escapeHtml(t('searchPlaceholder'))}" value="${escapeHtml(state.filters.activitySearch)}" />
        <select id="activityCountryFilter">
          <option value="">${escapeHtml(t('allCountries'))}</option>
          ${state.countries
            .map(
              (c) =>
                `<option value="${c.id}" ${
                  String(state.filters.activityCountryId) === String(c.id) ? 'selected' : ''
                }>${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`
            )
            .join('')}
        </select>
        <select id="activitySchoolFilter">
          <option value="">${escapeHtml(t('allSchools'))}</option>
          ${state.schools
            .map(
              (s) =>
                `<option value="${s.id}" ${
                  String(state.filters.activitySchoolId) === String(s.id) ? 'selected' : ''
                }>${escapeHtml(s.name)} (${escapeHtml(s.country_code || '')})</option>`
            )
            .join('')}
        </select>
        <select id="activityCategoryFilter">
          <option value="">${escapeHtml(t('allCategories'))}</option>
          ${getCategoryOptionsHtml(state.filters.activityCategory)}
        </select>
      </div>

      ${
        filtered.length === 0
          ? `<div class="empty-state">${escapeHtml(t('emptyActivities'))}</div>`
          : `<div class="card-grid">${filtered.map(renderActivityCard).join('')}</div>`
      }
    </section>
  `;

  const addBtn = document.getElementById('addActivityTopBtn');
  if (addBtn) {
    addBtn.onclick = () => {
      if (state.user.role === 'admin') {
        state.adminTab = 'activities';
        setView('admin');
      } else {
        state.teacherTab = 'add-activity';
        setView('teacher');
      }
    };
  }
  const loginBtn = document.getElementById('loginToPostBtn');
  if (loginBtn) loginBtn.onclick = () => openTeacherAuthModal('login');

  document.getElementById('activitySearchInput').oninput = (e) => {
    state.filters.activitySearch = e.target.value;
    renderActivitiesView(main);
  };
  document.getElementById('activityCountryFilter').onchange = (e) => {
    state.filters.activityCountryId = e.target.value;
    renderActivitiesView(main);
  };
  document.getElementById('activitySchoolFilter').onchange = (e) => {
    state.filters.activitySchoolId = e.target.value;
    renderActivitiesView(main);
  };
  document.getElementById('activityCategoryFilter').onchange = (e) => {
    state.filters.activityCategory = e.target.value;
    renderActivitiesView(main);
  };

  bindDynamicCardEvents(main);
}

async function openActivityDetailModal(activityId) {
  try {
    const { activity, comments } = await api(`/api/activities/${activityId}`);
    const ytId = extractYouTubeId(activity.video_url);
    const html = `
      ${
        activity.image_url
          ? `<img src="${escapeHtml(activity.image_url)}" alt="${escapeHtml(activity.title)}" style="width:100%;max-height:300px;object-fit:cover;border-radius:12px;margin-bottom:16px;" />`
          : ''
      }
      ${
        ytId
          ? `
            <div class="video-embed-wrap">
              <iframe
                src="https://www.youtube-nocookie.com/embed/${ytId}"
                title="${escapeHtml(activity.title)}"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowfullscreen
              ></iframe>
            </div>
            <div style="margin-bottom:14px;text-align:right;">
              <a href="https://www.youtube.com/watch?v=${ytId}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">${escapeHtml(t('watchOnYoutube'))}</a>
            </div>
          `
          : ''
      }
      <div class="tag-row">
        <span class="pill">${escapeHtml(tCategory(activity.category))}</span>
        <span class="pill pill-gold">${renderFlag(activity.country_code, activity.country_name)}${escapeHtml(activity.school_name)}</span>
        <span class="pill pill-slate">📅 ${formatDate(activity.event_date)}</span>
        ${activity.location ? `<span class="pill pill-slate">📍 ${escapeHtml(activity.location)}</span>` : ''}
      </div>
      <p style="font-weight:600;color:var(--text);">${escapeHtml(activity.summary)}</p>
      <p style="white-space:pre-line;color:var(--text-muted);">${escapeHtml(activity.content)}</p>

      <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--border);border-bottom:1px solid var(--border);padding:12px 0;margin:18px 0;">
        <span class="form-hint">${escapeHtml(t('sharedBy'))}: <strong>${escapeHtml(activity.author_name || 'Coordinator')}</strong></span>
        <button class="btn btn-outline btn-sm" id="modalLikeBtn">❤️ ${escapeHtml(t('likeTitle'))} (<span id="modalLikeCount">${activity.likes_count || 0}</span>)</button>
      </div>

      <h4 style="margin-bottom:10px;">${escapeHtml(t('commentsHeading'))} (${comments.length})</h4>
      <div id="modalCommentsList">
        ${
          comments.length === 0
            ? `<p class="form-hint">${escapeHtml(t('noCommentsYet'))}</p>`
            : comments
                .map(
                  (cm) => `
              <div class="comment-item">
                <div class="comment-head">
                  <strong>${escapeHtml(cm.author_name)} ${cm.author_role === 'admin' ? '<span class="pill pill-gold">Admin</span>' : ''}</strong>
                  <span class="form-hint">${formatDate(cm.created_at)}</span>
                </div>
                <div>${escapeHtml(cm.content)}</div>
              </div>
            `
                )
                .join('')
        }
      </div>

      ${
        state.user
          ? `
            <form id="modalCommentForm" style="margin-top:14px;">
              <div class="form-group">
                <label for="commentText">${escapeHtml(t('addCommentLabel'))}</label>
                <textarea id="commentText" rows="2" required placeholder="${escapeHtml(t('commentPlaceholder'))}"></textarea>
              </div>
              <button type="submit" class="btn btn-primary btn-sm">${escapeHtml(t('sendCommentBtn'))}</button>
            </form>
          `
          : `<div class="info-box" style="margin-top:14px;">${escapeHtml(t('loginToComment'))}</div>`
      }
    `;

    openModal(activity.title, html, { large: true });

    document.getElementById('modalLikeBtn').onclick = async () => {
      try {
        const res = await api(`/api/activities/${activity.id}/like`, { method: 'POST' });
        document.getElementById('modalLikeCount').textContent = res.likes_count;
        const item = state.activities.find((x) => x.id === activity.id);
        if (item) item.likes_count = res.likes_count;
        renderView();
      } catch (err) {
        showToast(err.message, 'error');
      }
    };

    const commentForm = document.getElementById('modalCommentForm');
    if (commentForm) {
      commentForm.onsubmit = async (e) => {
        e.preventDefault();
        const content = document.getElementById('commentText').value.trim();
        if (!content) return;
        try {
          await api(`/api/activities/${activity.id}/comments`, {
            method: 'POST',
            body: JSON.stringify({ content }),
          });
          await refreshPublicData();
          showToast(t('toastCommentAdded'), 'success');
          openActivityDetailModal(activity.id);
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function bindDynamicCardEvents(root) {
  root.querySelectorAll('[data-open-activity]').forEach((btn) => {
    btn.onclick = () => openActivityDetailModal(Number(btn.dataset.openActivity));
  });
  root.querySelectorAll('[data-open-student]').forEach((btn) => {
    btn.onclick = () => {
      const st = state.students.find((x) => x.id === Number(btn.dataset.openStudent));
      if (st) openStudentDetailModal(st);
    };
  });
  root.querySelectorAll('[data-like-activity]').forEach((btn) => {
    btn.onclick = async () => {
      const id = Number(btn.dataset.likeActivity);
      try {
        const res = await api(`/api/activities/${id}/like`, { method: 'POST' });
        const item = state.activities.find((x) => x.id === id);
        if (item) item.likes_count = res.likes_count;
        btn.querySelector('span').textContent = res.likes_count;
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });
  root.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.onclick = () => setView(btn.dataset.nav);
  });
}

// --- TEACHER AUTH MODAL (Login + Register + Google/Gmail) ---
function openTeacherAuthModal(activeTab = 'login') {
  const schoolOptions = state.schools
    .map(
      (s) =>
        `<option value="${s.id}">${escapeHtml(s.name)} (${escapeHtml(s.city)}, ${escapeHtml(s.country_code || '')})</option>`
    )
    .join('');

  let googleSection = '';
  if (state.authConfig.googleOAuthConfigured) {
    googleSection = `
      <div id="googleRealBtnContainer" style="display:flex;justify-content:center;margin-bottom:8px;"></div>
      <div class="form-hint" style="text-align:center;">${escapeHtml(t('googleRealHint'))}</div>
      <div class="divider">${escapeHtml(t('orWithEmail'))}</div>
    `;
  } else if (state.authConfig.demoGmailEnabled) {
    googleSection = `
      <button type="button" class="btn btn-google btn-block" id="openGmailDemoBtn">
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.5 17.7 9.5 24 9.5z"/>
          <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.9 7.2l7.6 5.9c4.4-4.1 7.1-10.1 7.1-17.6z"/>
          <path fill="#FBBC05" d="M10.5 28.7c-.5-1.5-.8-3.1-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.1z"/>
          <path fill="#34A853" d="M24 48c6.3 0 11.7-2.1 15.6-5.7l-7.6-5.9c-2.1 1.4-4.8 2.3-8 2.3-6.3 0-11.6-4-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/>
        </svg>
        ${escapeHtml(t('googleDemoBtn'))}
      </button>
      <div class="divider">${escapeHtml(t('orWithEmail'))}</div>
    `;
  } else {
    googleSection = `<div class="info-box">${escapeHtml(t('googleNotConfiguredNote'))}</div>`;
  }

  const html = `
    <div id="authErrorBox" class="error-banner" style="display:none;"></div>

    ${googleSection}

    <div class="auth-tabs">
      <button type="button" class="auth-tab ${activeTab === 'login' ? 'active' : ''}" id="tabTeacherLogin">${escapeHtml(t('tabLogin'))}</button>
      <button type="button" class="auth-tab ${activeTab === 'register' ? 'active' : ''}" id="tabTeacherRegister">${escapeHtml(t('tabRegister'))}</button>
    </div>

    <form id="teacherLoginForm" style="display:${activeTab === 'login' ? 'block' : 'none'};">
      <div class="form-group">
        <label for="tLoginEmail">${escapeHtml(t('emailLabel'))}</label>
        <input id="tLoginEmail" type="email" required placeholder="name@school.edu" />
      </div>
      <div class="form-group">
        <label for="tLoginPass">${escapeHtml(t('passwordLabel'))}</label>
        <input id="tLoginPass" type="password" required />
      </div>
      <button type="submit" class="btn btn-primary btn-block">${escapeHtml(t('teacherLoginSubmit'))}</button>
    </form>

    <form id="teacherRegisterForm" style="display:${activeTab === 'register' ? 'block' : 'none'};">
      <div class="form-group">
        <label for="tRegName">${escapeHtml(t('fullNameLabel'))} *</label>
        <input id="tRegName" type="text" required />
      </div>
      <div class="form-group">
        <label for="tRegEmail">${escapeHtml(t('emailLabel'))} *</label>
        <input id="tRegEmail" type="email" required placeholder="teacher@gmail.com" />
      </div>
      <div class="form-group">
        <label for="tRegPass">${escapeHtml(t('passwordMinLabel'))} *</label>
        <input id="tRegPass" type="password" minlength="6" required />
      </div>
      <div class="form-group">
        <label for="tRegSchool">${escapeHtml(t('yourSchoolLabel'))}</label>
        <select id="tRegSchool">
          <option value="">${escapeHtml(t('selectSchoolOpt'))}</option>
          ${schoolOptions}
        </select>
      </div>
      <div class="form-group">
        <label for="tRegBio">${escapeHtml(t('bioBranchLabel'))}</label>
        <input id="tRegBio" type="text" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">${escapeHtml(t('registerSubmit'))}</button>
    </form>
  `;

  openModal(t('teacherAuthTitle'), html);

  const errBox = document.getElementById('authErrorBox');
  const setErr = (msg) => {
    errBox.textContent = msg;
    errBox.style.display = 'block';
  };

  document.getElementById('tabTeacherLogin').onclick = () => {
    document.getElementById('tabTeacherLogin').classList.add('active');
    document.getElementById('tabTeacherRegister').classList.remove('active');
    document.getElementById('teacherLoginForm').style.display = 'block';
    document.getElementById('teacherRegisterForm').style.display = 'none';
    errBox.style.display = 'none';
  };

  document.getElementById('tabTeacherRegister').onclick = () => {
    document.getElementById('tabTeacherRegister').classList.add('active');
    document.getElementById('tabTeacherLogin').classList.remove('active');
    document.getElementById('teacherRegisterForm').style.display = 'block';
    document.getElementById('teacherLoginForm').style.display = 'none';
    errBox.style.display = 'none';
  };

  if (state.authConfig.googleOAuthConfigured) {
    const mountGoogleButton = (attempt = 0) => {
      const container = document.getElementById('googleRealBtnContainer');
      if (!container) return;
      if (window.google && window.google.accounts && window.google.accounts.id) {
        window.google.accounts.id.initialize({
          client_id: state.authConfig.googleClientId,
          callback: async (response) => {
            try {
              const data = await api('/api/auth/google/verify', {
                method: 'POST',
                body: JSON.stringify({ credential: response.credential }),
              });
              state.user = data.user;
              closeModal();
              showToast(`${t('welcomeUser')}, ${state.user.full_name}!`, 'success');
              await refreshPublicData();
              setView('teacher');
            } catch (err) {
              setErr(err.message);
            }
          },
        });
        window.google.accounts.id.renderButton(container, {
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          locale: state.lang,
          width: 340,
        });
      } else if (attempt < 20) {
        setTimeout(() => mountGoogleButton(attempt + 1), 150);
      }
    };
    mountGoogleButton();
  }

  const demoGmailBtn = document.getElementById('openGmailDemoBtn');
  if (demoGmailBtn) {
    demoGmailBtn.onclick = () => openGmailDemoModal();
  }

  document.getElementById('teacherLoginForm').onsubmit = async (e) => {
    e.preventDefault();
    errBox.style.display = 'none';
    try {
      const data = await api('/api/auth/teacher/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('tLoginEmail').value,
          password: document.getElementById('tLoginPass').value,
        }),
      });
      state.user = data.user;
      closeModal();
      showToast(`${t('welcomeUser')}, ${state.user.full_name}!`, 'success');
      await refreshPublicData();
      setView('teacher');
    } catch (err) {
      setErr(err.message);
    }
  };

  document.getElementById('teacherRegisterForm').onsubmit = async (e) => {
    e.preventDefault();
    errBox.style.display = 'none';
    try {
      const data = await api('/api/auth/teacher/register', {
        method: 'POST',
        body: JSON.stringify({
          full_name: document.getElementById('tRegName').value,
          email: document.getElementById('tRegEmail').value,
          password: document.getElementById('tRegPass').value,
          school_id: document.getElementById('tRegSchool').value || null,
          bio: document.getElementById('tRegBio').value,
        }),
      });
      state.user = data.user;
      closeModal();
      showToast(`${t('welcomeUser')}, ${state.user.full_name}!`, 'success');
      await refreshPublicData();
      setView('teacher');
    } catch (err) {
      setErr(err.message);
    }
  };
}

function openGmailDemoModal() {
  const schoolOptions = state.schools
    .map((s) => `<option value="${s.id}">${escapeHtml(s.name)} (${escapeHtml(s.country_code || '')})</option>`)
    .join('');

  const html = `
    <div class="info-box">
      <strong>${escapeHtml(t('gmailInfoTitle'))}</strong><br/>
      ${escapeHtml(t('gmailInfoText'))}
    </div>
    <div id="gmailErrBox" class="error-banner" style="display:none;"></div>
    <form id="gmailDemoForm">
      <div class="form-group">
        <label for="gmailEmail">${escapeHtml(t('gmailAddressLabel'))} *</label>
        <input id="gmailEmail" type="email" required placeholder="name@gmail.com" />
      </div>
      <div class="form-group">
        <label for="gmailName">${escapeHtml(t('gmailNameLabel'))}</label>
        <input id="gmailName" type="text" />
      </div>
      <div class="form-group">
        <label for="gmailSchool">${escapeHtml(t('schoolSelectLabel'))}</label>
        <select id="gmailSchool">
          <option value="">${escapeHtml(t('selectSchoolShort'))}</option>
          ${schoolOptions}
        </select>
      </div>
      <div style="display:flex;gap:10px;">
        <button type="button" class="btn btn-outline" id="backToTeacherAuth">${escapeHtml(t('backBtn'))}</button>
        <button type="submit" class="btn btn-primary" style="flex:1;">${escapeHtml(t('continueGmailBtn'))}</button>
      </div>
    </form>
  `;

  openModal(t('gmailModalTitle'), html);
  document.getElementById('backToTeacherAuth').onclick = () => openTeacherAuthModal('login');
  document.getElementById('gmailDemoForm').onsubmit = async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('gmailErrBox');
    errBox.style.display = 'none';
    try {
      const data = await api('/api/auth/google/demo', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('gmailEmail').value,
          full_name: document.getElementById('gmailName').value,
          school_id: document.getElementById('gmailSchool').value || null,
        }),
      });
      state.user = data.user;
      closeModal();
      showToast(`${t('welcomeUser')}, ${state.user.full_name}!`, 'success');
      await refreshPublicData();
      setView('teacher');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    }
  };
}

// --- SEPARATE ADMIN LOGIN MODAL ---
function openAdminLoginModal() {
  const html = `
    <div class="info-box admin-box">
      <strong>${escapeHtml(t('adminInfoTitle'))}</strong><br/>
      ${escapeHtml(t('adminInfoText'))}
    </div>
    <div id="adminErrBox" class="error-banner" style="display:none;"></div>
    <form id="adminLoginForm">
      <div class="form-group">
        <label for="adminUsername">${escapeHtml(t('adminUserLabel'))}</label>
        <input id="adminUsername" type="text" required autocomplete="username" />
      </div>
      <div class="form-group">
        <label for="adminPassword">${escapeHtml(t('adminPassLabel'))}</label>
        <input id="adminPassword" type="password" required autocomplete="current-password" />
      </div>
      <button type="submit" class="btn btn-admin btn-block">${escapeHtml(t('adminLoginSubmit'))}</button>
    </form>
  `;

  openModal(t('adminModalTitle'), html);
  document.getElementById('adminLoginForm').onsubmit = async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('adminErrBox');
    errBox.style.display = 'none';
    try {
      const data = await api('/api/auth/admin/login', {
        method: 'POST',
        body: JSON.stringify({
          username: document.getElementById('adminUsername').value,
          password: document.getElementById('adminPassword').value,
        }),
      });
      state.user = data.user;
      closeModal();
      showToast(t('toastAdminLoginOk'), 'success');
      await Promise.all([refreshPublicData(), refreshAdminTeachers()]);
      setView('admin');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    }
  };
}

// --- TEACHER PANEL ---
function renderTeacherPanel(main) {
  if (!state.user || state.user.role !== 'teacher') {
    setView('home');
    return;
  }

  const myActivities = state.activities.filter((a) => a.author_id === state.user.id);
  const myStudents = state.students.filter((st) => st.created_by === state.user.id);
  const schoolOptions = state.schools
    .map(
      (s) =>
        `<option value="${s.id}" ${
          Number(state.user.school_id) === s.id ? 'selected' : ''
        }>${escapeHtml(s.name)} (${escapeHtml(s.city)}, ${escapeHtml(s.country_code || '')})</option>`
    )
    .join('');

  main.innerHTML = `
    <div class="container">
      <div class="panel-banner">
        <div>
          <span class="pill pill-gold" style="margin-bottom:8px;">${escapeHtml(t('teacherPanelTag'))} · ${escapeHtml(
            state.user.auth_provider === 'google' ? t('providerGoogle') : t('providerLocal')
          )}</span>
          <h2>${escapeHtml(t('welcomeUser'))}, ${escapeHtml(state.user.full_name)}</h2>
          <p style="margin:6px 0 0;color:#dbeafe;font-size:0.92rem;">
            ${
              state.user.school_name
                ? `${renderFlag(state.user.country_code, state.user.country_name)}${escapeHtml(state.user.school_name)}`
                : escapeHtml(t('noSchoolAssigned'))
            }
          </p>
        </div>
        <div style="display:flex;gap:12px;">
          <div style="text-align:center;background:rgba(255,255,255,0.12);padding:10px 16px;border-radius:12px;">
            <div style="font-size:1.35rem;font-weight:800;">${myActivities.length}</div>
            <div style="font-size:0.75rem;color:#dbeafe;">${escapeHtml(t('myActivitiesCount'))}</div>
          </div>
          <div style="text-align:center;background:rgba(255,255,255,0.12);padding:10px 16px;border-radius:12px;">
            <div style="font-size:1.35rem;font-weight:800;">${myStudents.length}</div>
            <div style="font-size:0.75rem;color:#dbeafe;">${escapeHtml(t('myStudentsCount'))}</div>
          </div>
        </div>
      </div>

      <div class="panel-tabs">
        <button class="panel-tab ${state.teacherTab === 'add-activity' ? 'active' : ''}" data-ttab="add-activity">${escapeHtml(t('ttabAddActivity'))}</button>
        <button class="panel-tab ${state.teacherTab === 'add-student' ? 'active' : ''}" data-ttab="add-student">${escapeHtml(t('ttabAddStudent'))}</button>
        <button class="panel-tab ${state.teacherTab === 'my-posts' ? 'active' : ''}" data-ttab="my-posts">${escapeHtml(t('ttabMyPosts'))} (${myActivities.length + myStudents.length})</button>
        <button class="panel-tab ${state.teacherTab === 'profile' ? 'active' : ''}" data-ttab="profile">${escapeHtml(t('ttabProfile'))}</button>
      </div>

      <div class="surface-box" id="teacherTabContent"></div>
    </div>
  `;

  main.querySelectorAll('[data-ttab]').forEach((btn) => {
    btn.onclick = () => {
      state.teacherTab = btn.dataset.ttab;
      renderTeacherPanel(main);
    };
  });

  const box = document.getElementById('teacherTabContent');

  if (state.teacherTab === 'add-activity') {
    if (state.schools.length === 0) {
      box.innerHTML = `<div class="info-box">${escapeHtml(t('noSchoolsWarning'))}</div>`;
      return;
    }
    box.innerHTML = `
      <h3 style="margin-bottom:16px;">${escapeHtml(t('newActivityHeading'))}</h3>
      <form id="teacherActivityForm">
        <div class="form-grid">
          <div class="form-group">
            <label for="actTitle">${escapeHtml(t('actTitleLabel'))}</label>
            <input id="actTitle" required />
          </div>
          <div class="form-group">
            <label for="actSchool">${escapeHtml(t('actSchoolLabel'))}</label>
            <select id="actSchool" required>
              <option value="">${escapeHtml(t('selectSchoolShort'))}</option>
              ${schoolOptions}
            </select>
          </div>
          <div class="form-group">
            <label for="actCategory">${escapeHtml(t('actCategoryLabel'))}</label>
            <select id="actCategory" required>
              ${getCategoryOptionsHtml()}
            </select>
          </div>
          <div class="form-group">
            <label for="actDate">${escapeHtml(t('actDateLabel'))}</label>
            <input id="actDate" type="date" required value="${new Date().toISOString().slice(0, 10)}" />
          </div>
          <div class="form-group full">
            <label for="actLocation">${escapeHtml(t('actLocationLabel'))}</label>
            <input id="actLocation" />
          </div>
          <div class="form-group full">
            <label for="actSummary">${escapeHtml(t('actSummaryLabel'))}</label>
            <input id="actSummary" required maxlength="300" />
          </div>
          <div class="form-group full">
            <label for="actContent">${escapeHtml(t('actContentLabel'))}</label>
            <textarea id="actContent" rows="5" required></textarea>
          </div>
          <div class="form-group full">
            <label for="actVideoUrl">${escapeHtml(t('actVideoLabel'))}</label>
            <input id="actVideoUrl" type="url" placeholder="${escapeHtml(t('actVideoPlaceholder'))}" />
          </div>
          <div class="form-group full">
            <label for="actImageFile">${escapeHtml(t('actPhotoLabel'))}</label>
            <input id="actImageFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
            <input id="actImageUrl" type="hidden" />
            <img id="actImagePreview" class="upload-preview" style="display:none;" alt="Preview" />
          </div>
        </div>
        <button type="submit" class="btn btn-primary">${escapeHtml(t('publishActivityBtn'))}</button>
      </form>
    `;

    setupImageUploadInput('actImageFile', 'actImageUrl', 'actImagePreview');

    document.getElementById('teacherActivityForm').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api('/api/activities', {
          method: 'POST',
          body: JSON.stringify({
            title: document.getElementById('actTitle').value,
            school_id: document.getElementById('actSchool').value,
            category: document.getElementById('actCategory').value,
            event_date: document.getElementById('actDate').value,
            location: document.getElementById('actLocation').value,
            summary: document.getElementById('actSummary').value,
            content: document.getElementById('actContent').value,
            image_url: document.getElementById('actImageUrl').value,
            video_url: document.getElementById('actVideoUrl').value,
          }),
        });
        await refreshPublicData();
        showToast(t('toastActivityPublished'), 'success');
        state.teacherTab = 'my-posts';
        renderTeacherPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  } else if (state.teacherTab === 'add-student') {
    if (state.schools.length === 0) {
      box.innerHTML = `<div class="info-box">${escapeHtml(t('noSchoolsWarning'))}</div>`;
      return;
    }
    box.innerHTML = `
      <h3 style="margin-bottom:16px;">${escapeHtml(t('newStudentHeading'))}</h3>
      <form id="teacherStudentForm">
        <div class="form-grid">
          <div class="form-group">
            <label for="stName">${escapeHtml(t('stNameLabel'))}</label>
            <input id="stName" required />
          </div>
          <div class="form-group">
            <label for="stSchool">${escapeHtml(t('stSchoolLabel'))}</label>
            <select id="stSchool" required>
              <option value="">${escapeHtml(t('selectSchoolShort'))}</option>
              ${schoolOptions}
            </select>
          </div>
          <div class="form-group">
            <label for="stGrade">${escapeHtml(t('stGradeLabel'))}</label>
            <input id="stGrade" required />
          </div>
          <div class="form-group">
            <label for="stAge">${escapeHtml(t('stAgeLabel'))}</label>
            <input id="stAge" type="number" min="6" max="25" />
          </div>
          <div class="form-group">
            <label for="stLanguages">${escapeHtml(t('stLangLabel'))}</label>
            <input id="stLanguages" />
          </div>
          <div class="form-group">
            <label for="stHobbies">${escapeHtml(t('stHobbiesLabel'))}</label>
            <input id="stHobbies" />
          </div>
          <div class="form-group full">
            <label for="stBio">${escapeHtml(t('stBioLabel'))}</label>
            <textarea id="stBio" required></textarea>
          </div>
          <div class="form-group full">
            <label for="stQuote">${escapeHtml(t('stQuoteLabel'))}</label>
            <input id="stQuote" />
          </div>
          <div class="form-group full">
            <label for="stPhotoFile">${escapeHtml(t('stPhotoLabel'))}</label>
            <input id="stPhotoFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
            <input id="stPhotoUrl" type="hidden" />
            <img id="stPhotoPreview" class="upload-preview" style="display:none;" alt="Preview" />
          </div>
        </div>
        <button type="submit" class="btn btn-primary">${escapeHtml(t('saveStudentBtn'))}</button>
      </form>
    `;

    setupImageUploadInput('stPhotoFile', 'stPhotoUrl', 'stPhotoPreview');

    document.getElementById('teacherStudentForm').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api('/api/students', {
          method: 'POST',
          body: JSON.stringify({
            full_name: document.getElementById('stName').value,
            school_id: document.getElementById('stSchool').value,
            grade: document.getElementById('stGrade').value,
            age: document.getElementById('stAge').value || null,
            languages: document.getElementById('stLanguages').value,
            hobbies: document.getElementById('stHobbies').value,
            bio: document.getElementById('stBio').value,
            erasmus_quote: document.getElementById('stQuote').value,
            photo_url: document.getElementById('stPhotoUrl').value,
          }),
        });
        await refreshPublicData();
        showToast(t('toastStudentSaved'), 'success');
        state.teacherTab = 'my-posts';
        renderTeacherPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  } else if (state.teacherTab === 'my-posts') {
    box.innerHTML = `
      <h3 style="margin-bottom:12px;">${escapeHtml(t('myActivitiesHeading'))} (${myActivities.length})</h3>
      ${
        myActivities.length === 0
          ? `<p class="form-hint" style="margin-bottom:24px;">${escapeHtml(t('noMyActivities'))}</p>`
          : `<div class="table-wrap" style="margin-bottom:28px;">
              <table>
                <thead><tr><th>${escapeHtml(t('thTitle'))}</th><th>${escapeHtml(t('thSchool'))}</th><th>${escapeHtml(t('thCategory'))}</th><th>${escapeHtml(t('thDate'))}</th><th>${escapeHtml(t('thAction'))}</th></tr></thead>
                <tbody>
                  ${myActivities
                    .map(
                      (a) => `
                    <tr>
                      <td><strong>${escapeHtml(a.title)}</strong></td>
                      <td>${escapeHtml(a.school_name)}</td>
                      <td><span class="pill">${escapeHtml(tCategory(a.category))}</span></td>
                      <td>${formatDate(a.event_date)}</td>
                      <td style="white-space:nowrap;">
                        <button class="btn btn-outline btn-sm" data-view-act="${a.id}">${escapeHtml(t('viewBtn'))}</button>
                        <button class="btn btn-outline btn-sm" data-edit-act="${a.id}">${escapeHtml(t('editBtn'))}</button>
                        <button class="btn btn-danger btn-sm" data-del-act="${a.id}">${escapeHtml(t('deleteBtn'))}</button>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
      }

      <h3 style="margin-bottom:12px;">${escapeHtml(t('myStudentsHeading'))} (${myStudents.length})</h3>
      ${
        myStudents.length === 0
          ? `<p class="form-hint">${escapeHtml(t('noMyStudents'))}</p>`
          : `<div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t('thName'))}</th><th>${escapeHtml(t('thSchool'))}</th><th>${escapeHtml(t('thGrade'))}</th><th>${escapeHtml(t('thAction'))}</th></tr></thead>
                <tbody>
                  ${myStudents
                    .map(
                      (st) => `
                    <tr>
                      <td><strong>${escapeHtml(st.full_name)}</strong></td>
                      <td>${escapeHtml(st.school_name)}</td>
                      <td>${escapeHtml(st.grade)}</td>
                      <td style="white-space:nowrap;">
                        <button class="btn btn-outline btn-sm" data-edit-st="${st.id}">${escapeHtml(t('editBtn'))}</button>
                        <button class="btn btn-danger btn-sm" data-del-st="${st.id}">${escapeHtml(t('deleteBtn'))}</button>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    `;

    box.querySelectorAll('[data-view-act]').forEach((b) => {
      b.onclick = () => openActivityDetailModal(Number(b.dataset.viewAct));
    });
    box.querySelectorAll('[data-edit-act]').forEach((b) => {
      b.onclick = () => {
        const item = state.activities.find((x) => x.id === Number(b.dataset.editAct));
        if (item) openEditActivityModal(item, () => renderTeacherPanel(main));
      };
    });
    box.querySelectorAll('[data-edit-st]').forEach((b) => {
      b.onclick = () => {
        const item = state.students.find((x) => x.id === Number(b.dataset.editSt));
        if (item) openEditStudentModal(item, () => renderTeacherPanel(main));
      };
    });
    box.querySelectorAll('[data-del-act]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm(t('confirmDeleteActivity'))) return;
        try {
          await api(`/api/activities/${b.dataset.delAct}`, { method: 'DELETE' });
          await refreshPublicData();
          showToast(t('toastDeleted'), 'success');
          renderTeacherPanel(main);
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    });
    box.querySelectorAll('[data-del-st]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm(t('confirmDeleteStudent'))) return;
        try {
          await api(`/api/students/${b.dataset.delSt}`, { method: 'DELETE' });
          await refreshPublicData();
          showToast(t('toastDeleted'), 'success');
          renderTeacherPanel(main);
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    });
  } else if (state.teacherTab === 'profile') {
    box.innerHTML = `
      <h3 style="margin-bottom:16px;">${escapeHtml(t('myProfileHeading'))}</h3>
      <form id="teacherProfileForm">
        <div class="form-grid">
          <div class="form-group">
            <label for="profName">${escapeHtml(t('fullNameLabel'))} *</label>
            <input id="profName" required value="${escapeHtml(state.user.full_name)}" />
          </div>
          <div class="form-group">
            <label for="profSchool">${escapeHtml(t('yourSchoolLabel'))}</label>
            <select id="profSchool">
              <option value="">${escapeHtml(t('selectSchoolOpt'))}</option>
              ${schoolOptions}
            </select>
          </div>
          <div class="form-group full">
            <label for="profBio">${escapeHtml(t('bioBranchLabel'))}</label>
            <textarea id="profBio" rows="3">${escapeHtml(state.user.bio || '')}</textarea>
          </div>
        </div>
        <button type="submit" class="btn btn-primary">${escapeHtml(t('updateProfileBtn'))}</button>
      </form>
    `;

    document.getElementById('teacherProfileForm').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/auth/profile', {
          method: 'PUT',
          body: JSON.stringify({
            full_name: document.getElementById('profName').value,
            school_id: document.getElementById('profSchool').value || null,
            bio: document.getElementById('profBio').value,
          }),
        });
        state.user = res.user;
        renderNavbar();
        showToast(t('toastProfileUpdated'), 'success');
        renderTeacherPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  }
}

// --- ADMIN PANEL ---
function renderAdminPanel(main) {
  if (!state.user || state.user.role !== 'admin') {
    setView('home');
    return;
  }

  main.innerHTML = `
    <div class="container">
      <div class="panel-banner admin-banner">
        <div>
          <span class="pill pill-gold" style="margin-bottom:8px;">${escapeHtml(t('adminConsoleTag'))}</span>
          <h2>${escapeHtml(t('adminConsoleTitle'))}</h2>
          <p style="margin:6px 0 0;color:#cbd5e1;font-size:0.92rem;">${escapeHtml(t('adminConsoleSub'))}</p>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <span class="pill pill-slate">🌍 ${state.stats.countries} ${escapeHtml(t('navCountries'))}</span>
          <span class="pill pill-slate">🏫 ${state.stats.schools} ${escapeHtml(t('navSchools'))}</span>
          <span class="pill pill-slate">🎓 ${state.stats.students} ${escapeHtml(t('navStudents'))}</span>
          <span class="pill pill-gold">👩‍🏫 ${state.stats.teachers} ${escapeHtml(t('teacherUnit'))}</span>
          <span class="pill pill-slate">📅 ${state.stats.activities} ${escapeHtml(t('navActivities'))}</span>
        </div>
      </div>

      <div class="panel-tabs">
        <button class="panel-tab ${state.adminTab === 'countries' ? 'active' : ''}" data-atab="countries">${escapeHtml(t('atabCountries'))}</button>
        <button class="panel-tab ${state.adminTab === 'schools' ? 'active' : ''}" data-atab="schools">${escapeHtml(t('atabSchools'))}</button>
        <button class="panel-tab ${state.adminTab === 'students' ? 'active' : ''}" data-atab="students">${escapeHtml(t('atabStudents'))}</button>
        <button class="panel-tab ${state.adminTab === 'teachers' ? 'active' : ''}" data-atab="teachers">${escapeHtml(t('atabTeachers'))}</button>
        <button class="panel-tab ${state.adminTab === 'activities' ? 'active' : ''}" data-atab="activities">${escapeHtml(t('atabActivities'))}</button>
        <button class="panel-tab ${state.adminTab === 'categories' ? 'active' : ''}" data-atab="categories">${escapeHtml(t('atabCategories'))}</button>
      </div>

      <div id="adminTabContent"></div>
    </div>
  `;

  main.querySelectorAll('[data-atab]').forEach((btn) => {
    btn.onclick = () => {
      state.adminTab = btn.dataset.atab;
      renderAdminPanel(main);
    };
  });

  const container = document.getElementById('adminTabContent');
  if (state.adminTab === 'countries') renderAdminCountries(container, main);
  else if (state.adminTab === 'schools') renderAdminSchools(container, main);
  else if (state.adminTab === 'students') renderAdminStudents(container, main);
  else if (state.adminTab === 'activities') renderAdminActivities(container, main);
  else if (state.adminTab === 'categories') renderAdminCategories(container, main);
  else if (state.adminTab === 'teachers') renderAdminTeachers(container, main);
}

function renderAdminCountries(container, main) {
  container.innerHTML = `
    <div class="surface-box" style="margin-bottom:20px;">
      <h3 style="margin-bottom:14px;">${escapeHtml(t('addCountryHeading'))}</h3>
      <form id="adminCountryForm">
        <div class="form-grid">
          <div class="form-group">
            <label for="cName">${escapeHtml(t('cNameLabel'))}</label>
            <input id="cName" required />
          </div>
          <div class="form-group">
            <label for="cCode">${escapeHtml(t('cCodeLabel'))}</label>
            <input id="cCode" required maxlength="2" minlength="2" placeholder="TR, DE, IT, ES, PL..." style="text-transform:uppercase;" />
          </div>
          <div class="form-group">
            <label for="cCapital">${escapeHtml(t('cCapitalLabel'))}</label>
            <input id="cCapital" required />
          </div>
          <div class="form-group">
            <label for="cLang">${escapeHtml(t('cLangLabel'))}</label>
            <input id="cLang" required />
          </div>
          <div class="form-group">
            <label for="cPop">${escapeHtml(t('cPopLabel'))}</label>
            <input id="cPop" />
          </div>
          <div class="form-group full">
            <label for="cSummary">${escapeHtml(t('cSummaryLabel'))}</label>
            <textarea id="cSummary" required></textarea>
          </div>
          <div class="form-group full">
            <label for="cCulture">${escapeHtml(t('cCultureLabel'))}</label>
            <textarea id="cCulture" rows="2"></textarea>
          </div>
          <div class="form-group full">
            <label for="cImgFile">${escapeHtml(t('cImgLabel'))}</label>
            <input id="cImgFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
            <input id="cImgUrl" type="hidden" />
            <img id="cImgPreview" class="upload-preview" style="display:none;" alt="Preview" />
          </div>
        </div>
        <button type="submit" class="btn btn-primary">${escapeHtml(t('addCountryBtn'))}</button>
      </form>
    </div>

    <div class="surface-box">
      <h3 style="margin-bottom:14px;">${escapeHtml(t('registeredCountries'))} (${state.countries.length})</h3>
      ${
        state.countries.length === 0
          ? `<p class="form-hint">${escapeHtml(t('emptyCountries'))}</p>`
          : `<div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t('thCountry'))}</th><th>${escapeHtml(t('thCapital'))}</th><th>${escapeHtml(t('thLanguage'))}</th><th>${escapeHtml(t('thSchoolCount'))}</th><th>${escapeHtml(t('thAction'))}</th></tr></thead>
                <tbody>
                  ${state.countries
                    .map(
                      (c) => `
                    <tr>
                      <td><strong>${renderFlag(c.code, c.name)}${escapeHtml(c.name)}</strong> (${escapeHtml(c.code)})</td>
                      <td>${escapeHtml(c.capital)}</td>
                      <td>${escapeHtml(c.language)}</td>
                      <td>${c.school_count || 0}</td>
                      <td style="white-space:nowrap;">
                        <button class="btn btn-outline btn-sm" data-edit-country="${c.id}">${escapeHtml(t('editBtn'))}</button>
                        <button class="btn btn-danger btn-sm" data-del-country="${c.id}">${escapeHtml(t('deleteBtn'))}</button>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    </div>
  `;

  setupImageUploadInput('cImgFile', 'cImgUrl', 'cImgPreview');

  document.getElementById('adminCountryForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/countries', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('cName').value,
          code: document.getElementById('cCode').value.trim().toUpperCase(),
          capital: document.getElementById('cCapital').value,
          language: document.getElementById('cLang').value,
          population: document.getElementById('cPop').value,
          summary: document.getElementById('cSummary').value,
          culture_notes: document.getElementById('cCulture').value,
          image_url: document.getElementById('cImgUrl').value,
        }),
      });
      await refreshPublicData();
      showToast(t('toastCountryAdded'), 'success');
      renderAdminPanel(main);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  container.querySelectorAll('[data-edit-country]').forEach((b) => {
    b.onclick = () => {
      const c = state.countries.find((x) => x.id === Number(b.dataset.editCountry));
      if (c) openEditCountryModal(c, () => renderAdminPanel(main));
    };
  });

  container.querySelectorAll('[data-del-country]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm(t('confirmDeleteCountry'))) return;
      try {
        await api(`/api/countries/${b.dataset.delCountry}`, { method: 'DELETE' });
        await refreshPublicData();
        showToast(t('toastDeleted'), 'success');
        renderAdminPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });
}

function renderAdminSchools(container, main) {
  const countryOpts = state.countries
    .map((c) => `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`)
    .join('');

  container.innerHTML = `
    <div class="surface-box" style="margin-bottom:20px;">
      <h3 style="margin-bottom:14px;">${escapeHtml(t('addSchoolHeading'))}</h3>
      ${
        state.countries.length === 0
          ? `<div class="info-box">${escapeHtml(t('needCountryFirst'))}</div>`
          : `<form id="adminSchoolForm">
              <div class="form-grid">
                <div class="form-group">
                  <label for="sName">${escapeHtml(t('sNameLabel'))}</label>
                  <input id="sName" required />
                </div>
                <div class="form-group">
                  <label for="sCountry">${escapeHtml(t('sCountryLabel'))}</label>
                  <select id="sCountry" required>${countryOpts}</select>
                </div>
                <div class="form-group">
                  <label for="sCity">${escapeHtml(t('sCityLabel'))}</label>
                  <input id="sCity" required />
                </div>
                <div class="form-group">
                  <label for="sCoord">${escapeHtml(t('sCoordLabel'))}</label>
                  <input id="sCoord" />
                </div>
                <div class="form-group">
                  <label for="sCount">${escapeHtml(t('sCountLabel'))}</label>
                  <input id="sCount" type="number" min="0" />
                </div>
                <div class="form-group">
                  <label for="sYear">${escapeHtml(t('sYearLabel'))}</label>
                  <input id="sYear" type="number" min="1800" max="2030" />
                </div>
                <div class="form-group full">
                  <label for="sWeb">${escapeHtml(t('sWebLabel'))}</label>
                  <input id="sWeb" placeholder="https://..." />
                </div>
                <div class="form-group full">
                  <label for="sDesc">${escapeHtml(t('sDescLabel'))}</label>
                  <textarea id="sDesc" required></textarea>
                </div>
                <div class="form-group full">
                  <label for="sImgFile">${escapeHtml(t('sImgLabel'))}</label>
                  <input id="sImgFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
                  <input id="sImgUrl" type="hidden" />
                  <img id="sImgPreview" class="upload-preview" style="display:none;" alt="Preview" />
                </div>
              </div>
              <button type="submit" class="btn btn-primary">${escapeHtml(t('addSchoolBtn'))}</button>
            </form>`
      }
    </div>

    <div class="surface-box">
      <h3 style="margin-bottom:14px;">${escapeHtml(t('registeredSchools'))} (${state.schools.length})</h3>
      ${
        state.schools.length === 0
          ? `<p class="form-hint">${escapeHtml(t('emptySchools'))}</p>`
          : `<div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t('thSchool'))}</th><th>${escapeHtml(t('thCountryCity'))}</th><th>${escapeHtml(t('thCoordinator'))}</th><th>${escapeHtml(t('activityUnit'))}</th><th>${escapeHtml(t('thAction'))}</th></tr></thead>
                <tbody>
                  ${state.schools
                    .map(
                      (s) => `
                    <tr>
                      <td><strong>${escapeHtml(s.name)}</strong></td>
                      <td>${renderFlag(s.country_code, s.country_name)}${escapeHtml(s.country_name)} / ${escapeHtml(s.city)}</td>
                      <td>${escapeHtml(s.coordinator_name || '-')}</td>
                      <td>${s.activity_count || 0}</td>
                      <td style="white-space:nowrap;">
                        <button class="btn btn-outline btn-sm" data-edit-school="${s.id}">${escapeHtml(t('editBtn'))}</button>
                        <button class="btn btn-danger btn-sm" data-del-school="${s.id}">${escapeHtml(t('deleteBtn'))}</button>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    </div>
  `;

  if (state.countries.length > 0) {
    setupImageUploadInput('sImgFile', 'sImgUrl', 'sImgPreview');
    document.getElementById('adminSchoolForm').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api('/api/schools', {
          method: 'POST',
          body: JSON.stringify({
            name: document.getElementById('sName').value,
            country_id: document.getElementById('sCountry').value,
            city: document.getElementById('sCity').value,
            coordinator_name: document.getElementById('sCoord').value,
            student_count: document.getElementById('sCount').value || 0,
            founded_year: document.getElementById('sYear').value || null,
            website: document.getElementById('sWeb').value,
            description: document.getElementById('sDesc').value,
            image_url: document.getElementById('sImgUrl').value,
          }),
        });
        await refreshPublicData();
        showToast(t('toastSchoolAdded'), 'success');
        renderAdminPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  }

  container.querySelectorAll('[data-edit-school]').forEach((b) => {
    b.onclick = () => {
      const s = state.schools.find((x) => x.id === Number(b.dataset.editSchool));
      if (s) openEditSchoolModal(s, () => renderAdminPanel(main));
    };
  });

  container.querySelectorAll('[data-del-school]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm(t('confirmDeleteSchool'))) return;
      try {
        await api(`/api/schools/${b.dataset.delSchool}`, { method: 'DELETE' });
        await refreshPublicData();
        showToast(t('toastDeleted'), 'success');
        renderAdminPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });
}

function renderAdminStudents(container, main) {
  const schoolOpts = state.schools
    .map((s) => `<option value="${s.id}">${escapeHtml(s.name)} (${escapeHtml(s.country_code || '')})</option>`)
    .join('');

  container.innerHTML = `
    <div class="surface-box" style="margin-bottom:20px;">
      <h3 style="margin-bottom:14px;">${escapeHtml(t('addStudentHeading'))}</h3>
      ${
        state.schools.length === 0
          ? `<div class="info-box">${escapeHtml(t('noSchoolsWarning'))}</div>`
          : `<form id="adminStudentForm">
              <div class="form-grid">
                <div class="form-group">
                  <label for="astName">${escapeHtml(t('stNameLabel'))}</label>
                  <input id="astName" required />
                </div>
                <div class="form-group">
                  <label for="astSchool">${escapeHtml(t('stSchoolLabel'))}</label>
                  <select id="astSchool" required>${schoolOpts}</select>
                </div>
                <div class="form-group">
                  <label for="astGrade">${escapeHtml(t('stGradeLabel'))}</label>
                  <input id="astGrade" required />
                </div>
                <div class="form-group">
                  <label for="astAge">${escapeHtml(t('stAgeLabel'))}</label>
                  <input id="astAge" type="number" min="6" max="25" />
                </div>
                <div class="form-group">
                  <label for="astLang">${escapeHtml(t('stLangLabel'))}</label>
                  <input id="astLang" />
                </div>
                <div class="form-group">
                  <label for="astHobbies">${escapeHtml(t('stHobbiesLabel'))}</label>
                  <input id="astHobbies" />
                </div>
                <div class="form-group full">
                  <label for="astBio">${escapeHtml(t('stBioLabel'))}</label>
                  <textarea id="astBio" required></textarea>
                </div>
                <div class="form-group full">
                  <label for="astQuote">${escapeHtml(t('stQuoteLabel'))}</label>
                  <input id="astQuote" />
                </div>
                <div class="form-group full">
                  <label for="astPhotoFile">${escapeHtml(t('stPhotoLabel'))}</label>
                  <input id="astPhotoFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
                  <input id="astPhotoUrl" type="hidden" />
                  <img id="astPhotoPreview" class="upload-preview" style="display:none;" alt="Preview" />
                </div>
              </div>
              <button type="submit" class="btn btn-primary">${escapeHtml(t('saveStudentBtn'))}</button>
            </form>`
      }
    </div>

    <div class="surface-box">
      <h3 style="margin-bottom:14px;">${escapeHtml(t('allStudentsHeading'))} (${state.students.length})</h3>
      ${
        state.students.length === 0
          ? `<p class="form-hint">${escapeHtml(t('emptyStudents'))}</p>`
          : `<div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t('thName'))}</th><th>${escapeHtml(t('thSchool'))}</th><th>${escapeHtml(t('thGrade'))}</th><th>${escapeHtml(t('thAction'))}</th></tr></thead>
                <tbody>
                  ${state.students
                    .map(
                      (st) => `
                    <tr>
                      <td><strong>${escapeHtml(st.full_name)}</strong></td>
                      <td>${renderFlag(st.country_code, st.country_name)}${escapeHtml(st.school_name)}</td>
                      <td>${escapeHtml(st.grade)}</td>
                      <td style="white-space:nowrap;">
                        <button class="btn btn-outline btn-sm" data-edit-st="${st.id}">${escapeHtml(t('editBtn'))}</button>
                        <button class="btn btn-danger btn-sm" data-del-st="${st.id}">${escapeHtml(t('deleteBtn'))}</button>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    </div>
  `;

  if (state.schools.length > 0) {
    setupImageUploadInput('astPhotoFile', 'astPhotoUrl', 'astPhotoPreview');
    document.getElementById('adminStudentForm').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api('/api/students', {
          method: 'POST',
          body: JSON.stringify({
            full_name: document.getElementById('astName').value,
            school_id: document.getElementById('astSchool').value,
            grade: document.getElementById('astGrade').value,
            age: document.getElementById('astAge').value || null,
            languages: document.getElementById('astLang').value,
            hobbies: document.getElementById('astHobbies').value,
            bio: document.getElementById('astBio').value,
            erasmus_quote: document.getElementById('astQuote').value,
            photo_url: document.getElementById('astPhotoUrl').value,
          }),
        });
        await refreshPublicData();
        showToast(t('toastStudentSaved'), 'success');
        renderAdminPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  }

  container.querySelectorAll('[data-edit-st]').forEach((b) => {
    b.onclick = () => {
      const st = state.students.find((x) => x.id === Number(b.dataset.editSt));
      if (st) openEditStudentModal(st, () => renderAdminPanel(main));
    };
  });

  container.querySelectorAll('[data-del-st]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm(t('confirmDeleteStudent'))) return;
      try {
        await api(`/api/students/${b.dataset.delSt}`, { method: 'DELETE' });
        await refreshPublicData();
        showToast(t('toastDeleted'), 'success');
        renderAdminPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });
}

function renderAdminActivities(container, main) {
  const schoolOpts = state.schools
    .map((s) => `<option value="${s.id}">${escapeHtml(s.name)} (${escapeHtml(s.country_code || '')})</option>`)
    .join('');

  container.innerHTML = `
    <div class="surface-box" style="margin-bottom:20px;">
      <h3 style="margin-bottom:14px;">${escapeHtml(t('addActHeading'))}</h3>
      ${
        state.schools.length === 0
          ? `<div class="info-box">${escapeHtml(t('noSchoolsWarning'))}</div>`
          : `<form id="adminActForm">
              <div class="form-grid">
                <div class="form-group">
                  <label for="aaTitle">${escapeHtml(t('actTitleLabel'))}</label>
                  <input id="aaTitle" required />
                </div>
                <div class="form-group">
                  <label for="aaSchool">${escapeHtml(t('actSchoolLabel'))}</label>
                  <select id="aaSchool" required>${schoolOpts}</select>
                </div>
                <div class="form-group">
                  <label for="aaCat">${escapeHtml(t('actCategoryLabel'))}</label>
                  <select id="aaCat">${getCategoryOptionsHtml()}</select>
                </div>
                <div class="form-group">
                  <label for="aaDate">${escapeHtml(t('actDateLabel'))}</label>
                  <input id="aaDate" type="date" required value="${new Date().toISOString().slice(0, 10)}" />
                </div>
                <div class="form-group full">
                  <label for="aaLoc">${escapeHtml(t('actLocationLabel'))}</label>
                  <input id="aaLoc" />
                </div>
                <div class="form-group full">
                  <label for="aaSum">${escapeHtml(t('actSummaryLabel'))}</label>
                  <input id="aaSum" required />
                </div>
                <div class="form-group full">
                  <label for="aaContent">${escapeHtml(t('actContentLabel'))}</label>
                  <textarea id="aaContent" required rows="4"></textarea>
                </div>
                <div class="form-group full">
                  <label for="aaVideoUrl">${escapeHtml(t('actVideoLabel'))}</label>
                  <input id="aaVideoUrl" type="url" placeholder="${escapeHtml(t('actVideoPlaceholder'))}" />
                </div>
                <div class="form-group full">
                  <label for="aaImgFile">${escapeHtml(t('actPhotoLabel'))}</label>
                  <input id="aaImgFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
                  <input id="aaImgUrl" type="hidden" />
                  <img id="aaImgPreview" class="upload-preview" style="display:none;" alt="Preview" />
                </div>
              </div>
              <button type="submit" class="btn btn-primary">${escapeHtml(t('publishActivityBtn'))}</button>
            </form>`
      }
    </div>

    <div class="surface-box">
      <h3 style="margin-bottom:14px;">${escapeHtml(t('allActivitiesHeading'))} (${state.activities.length})</h3>
      ${
        state.activities.length === 0
          ? `<p class="form-hint">${escapeHtml(t('emptyActivities'))}</p>`
          : `<div class="table-wrap">
              <table>
                <thead><tr><th>${escapeHtml(t('thTitle'))}</th><th>${escapeHtml(t('thSchool'))}</th><th>${escapeHtml(t('thAuthor'))}</th><th>${escapeHtml(t('thDate'))}</th><th>${escapeHtml(t('thAction'))}</th></tr></thead>
                <tbody>
                  ${state.activities
                    .map(
                      (a) => `
                    <tr>
                      <td><strong>${escapeHtml(a.title)}</strong></td>
                      <td>${renderFlag(a.country_code, a.country_name)}${escapeHtml(a.school_name)}</td>
                      <td>${escapeHtml(a.author_name || '-')}</td>
                      <td>${formatDate(a.event_date)}</td>
                      <td style="white-space:nowrap;">
                        <button class="btn btn-outline btn-sm" data-view-act="${a.id}">${escapeHtml(t('viewBtn'))}</button>
                        <button class="btn btn-outline btn-sm" data-edit-act="${a.id}">${escapeHtml(t('editBtn'))}</button>
                        <button class="btn btn-danger btn-sm" data-del-act="${a.id}">${escapeHtml(t('deleteBtn'))}</button>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    </div>
  `;

  if (state.schools.length > 0) {
    setupImageUploadInput('aaImgFile', 'aaImgUrl', 'aaImgPreview');
    document.getElementById('adminActForm').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api('/api/activities', {
          method: 'POST',
          body: JSON.stringify({
            title: document.getElementById('aaTitle').value,
            school_id: document.getElementById('aaSchool').value,
            category: document.getElementById('aaCat').value,
            event_date: document.getElementById('aaDate').value,
            location: document.getElementById('aaLoc').value,
            summary: document.getElementById('aaSum').value,
            content: document.getElementById('aaContent').value,
            image_url: document.getElementById('aaImgUrl').value,
            video_url: document.getElementById('aaVideoUrl').value,
          }),
        });
        await refreshPublicData();
        showToast(t('toastActivityPublished'), 'success');
        renderAdminPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  }

  container.querySelectorAll('[data-view-act]').forEach((b) => {
    b.onclick = () => openActivityDetailModal(Number(b.dataset.viewAct));
  });
  container.querySelectorAll('[data-edit-act]').forEach((b) => {
    b.onclick = () => {
      const act = state.activities.find((x) => x.id === Number(b.dataset.editAct));
      if (act) openEditActivityModal(act, () => renderAdminPanel(main));
    };
  });
  container.querySelectorAll('[data-del-act]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm(t('confirmDeleteActivity'))) return;
      try {
        await api(`/api/activities/${b.dataset.delAct}`, { method: 'DELETE' });
        await refreshPublicData();
        showToast(t('toastDeleted'), 'success');
        renderAdminPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });
}

function renderAdminTeachers(container, main) {
  container.innerHTML = `
    <div class="surface-box">
      <h3 style="margin-bottom:14px;">${escapeHtml(t('registeredTeachers'))} (${state.teachers.length})</h3>
      ${
        state.teachers.length === 0
          ? `<p class="form-hint">${escapeHtml(t('noTeachersYet'))}</p>`
          : `<div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>${escapeHtml(t('thTeacher'))}</th>
                    <th>${escapeHtml(t('thEmail'))}</th>
                    <th>${escapeHtml(t('thAuthMethod'))}</th>
                    <th>${escapeHtml(t('thSchool'))}</th>
                    <th>${escapeHtml(t('thPosts'))}</th>
                    <th>${escapeHtml(t('thStatus'))}</th>
                    <th>${escapeHtml(t('thAction'))}</th>
                  </tr>
                </thead>
                <tbody>
                  ${state.teachers
                    .map(
                      (tc) => `
                    <tr>
                      <td><strong>${escapeHtml(tc.full_name)}</strong></td>
                      <td>${escapeHtml(tc.email)}</td>
                      <td>${
                        tc.auth_provider === 'google'
                          ? '<span class="pill pill-gold">Google (Gmail)</span>'
                          : `<span class="pill pill-slate">${escapeHtml(t('providerLocal'))}</span>`
                      }</td>
                      <td>${tc.school_name ? `${renderFlag(tc.country_code, tc.country_name)}${escapeHtml(tc.school_name)}` : '-'}</td>
                      <td>${tc.activity_count || 0} / ${tc.student_count || 0}</td>
                      <td>${
                        tc.is_approved
                          ? `<span class="pill pill-green">${escapeHtml(t('statusActive'))}</span>`
                          : `<span class="pill pill-red">${escapeHtml(t('statusSuspended'))}</span>`
                      }</td>
                      <td style="white-space:nowrap;">
                        <button class="btn btn-outline btn-sm" data-edit-teacher="${tc.id}">${escapeHtml(t('editBtn'))}</button>
                        <button class="btn btn-outline btn-sm" data-toggle-teacher="${tc.id}" data-approved="${tc.is_approved}">
                          ${escapeHtml(tc.is_approved ? t('suspendBtn') : t('activateBtn'))}
                        </button>
                        <button class="btn btn-danger btn-sm" data-del-teacher="${tc.id}">${escapeHtml(t('deleteBtn'))}</button>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    </div>
  `;

  container.querySelectorAll('[data-edit-teacher]').forEach((b) => {
    b.onclick = () => {
      const tc = state.teachers.find((x) => x.id === Number(b.dataset.editTeacher));
      if (tc) openEditTeacherModal(tc, () => renderAdminPanel(main));
    };
  });

  container.querySelectorAll('[data-toggle-teacher]').forEach((b) => {
    b.onclick = async () => {
      const nextState = Number(b.dataset.approved) ? 0 : 1;
      try {
        await api(`/api/admin/teachers/${b.dataset.toggleTeacher}`, {
          method: 'PUT',
          body: JSON.stringify({ is_approved: Boolean(nextState) }),
        });
        await refreshAdminTeachers();
        showToast(nextState ? t('toastTeacherActivated') : t('toastTeacherSuspended'), 'success');
        renderAdminPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });

  container.querySelectorAll('[data-del-teacher]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm(t('confirmDeleteTeacher'))) return;
      try {
        await api(`/api/admin/teachers/${b.dataset.delTeacher}`, { method: 'DELETE' });
        await Promise.all([refreshPublicData(), refreshAdminTeachers()]);
        showToast(t('toastDeleted'), 'success');
        renderAdminPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });
}

function renderAdminCategories(container, main) {
  container.innerHTML = `
    <div class="surface-box" style="margin-bottom:20px;">
      <h3 style="margin-bottom:14px;">${escapeHtml(t('addCategoryHeading'))}</h3>
      <form id="adminCategoryForm">
        <div class="form-grid">
          <div class="form-group">
            <label for="catTr">${escapeHtml(t('catNameTrLabel'))}</label>
            <input id="catTr" required placeholder="Örn: Spor & Oyun" />
          </div>
          <div class="form-group">
            <label for="catEn">${escapeHtml(t('catNameEnLabel'))}</label>
            <input id="catEn" required placeholder="e.g. Sports & Games" />
          </div>
          <div class="form-group">
            <label for="catColor">${escapeHtml(t('catColorLabel'))}</label>
            <input id="catColor" type="color" value="#1d4ed8" style="height:42px;padding:4px;" />
          </div>
        </div>
        <button type="submit" class="btn btn-primary">${escapeHtml(t('addCategoryBtn'))}</button>
      </form>
    </div>

    <div class="surface-box">
      <h3 style="margin-bottom:14px;">${escapeHtml(t('registeredCategories'))} (${state.categories.length})</h3>
      ${
        state.categories.length === 0
          ? `<p class="form-hint">${escapeHtml(t('emptyCategories'))}</p>`
          : `<div class="table-wrap">
              <table>
                <thead><tr><th>TR</th><th>EN</th><th>${escapeHtml(t('catColorLabel'))}</th><th>${escapeHtml(t('activityUnit'))}</th><th>${escapeHtml(t('thAction'))}</th></tr></thead>
                <tbody>
                  ${state.categories
                    .map(
                      (cat) => `
                    <tr>
                      <td><strong>${escapeHtml(cat.name_tr)}</strong></td>
                      <td>${escapeHtml(cat.name_en)}</td>
                      <td><span class="pill" style="background:${escapeHtml(cat.color || '#1d4ed8')};color:#fff;">${escapeHtml(cat.color || '#1d4ed8')}</span></td>
                      <td>${cat.activity_count || 0}</td>
                      <td style="white-space:nowrap;">
                        <button class="btn btn-outline btn-sm" data-edit-cat="${cat.id}">${escapeHtml(t('editBtn'))}</button>
                        <button class="btn btn-danger btn-sm" data-del-cat="${cat.id}">${escapeHtml(t('deleteBtn'))}</button>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    </div>
  `;

  document.getElementById('adminCategoryForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/categories', {
        method: 'POST',
        body: JSON.stringify({
          name_tr: document.getElementById('catTr').value,
          name_en: document.getElementById('catEn').value,
          color: document.getElementById('catColor').value,
        }),
      });
      await refreshPublicData();
      showToast(t('toastCategoryAdded'), 'success');
      renderAdminPanel(main);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  container.querySelectorAll('[data-edit-cat]').forEach((b) => {
    b.onclick = () => {
      const cat = state.categories.find((x) => x.id === Number(b.dataset.editCat));
      if (cat) openEditCategoryModal(cat, () => renderAdminPanel(main));
    };
  });

  container.querySelectorAll('[data-del-cat]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm(t('confirmDeleteCategory'))) return;
      try {
        await api(`/api/categories/${b.dataset.delCat}`, { method: 'DELETE' });
        await refreshPublicData();
        showToast(t('toastDeleted'), 'success');
        renderAdminPanel(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });
}

// --- EDIT MODALS ---
function openEditCountryModal(c, onSaved) {
  const html = `
    <form id="editCountryForm">
      <div class="form-grid">
        <div class="form-group">
          <label for="ecName">${escapeHtml(t('cNameLabel'))}</label>
          <input id="ecName" required value="${escapeHtml(c.name)}" />
        </div>
        <div class="form-group">
          <label for="ecCode">${escapeHtml(t('cCodeLabel'))}</label>
          <input id="ecCode" required maxlength="2" minlength="2" value="${escapeHtml(c.code)}" style="text-transform:uppercase;" />
        </div>
        <div class="form-group">
          <label for="ecCapital">${escapeHtml(t('cCapitalLabel'))}</label>
          <input id="ecCapital" required value="${escapeHtml(c.capital)}" />
        </div>
        <div class="form-group">
          <label for="ecLang">${escapeHtml(t('cLangLabel'))}</label>
          <input id="ecLang" required value="${escapeHtml(c.language)}" />
        </div>
        <div class="form-group full">
          <label for="ecPop">${escapeHtml(t('cPopLabel'))}</label>
          <input id="ecPop" value="${escapeHtml(c.population || '')}" />
        </div>
        <div class="form-group full">
          <label for="ecSummary">${escapeHtml(t('cSummaryLabel'))}</label>
          <textarea id="ecSummary" required>${escapeHtml(c.summary)}</textarea>
        </div>
        <div class="form-group full">
          <label for="ecCulture">${escapeHtml(t('cCultureLabel'))}</label>
          <textarea id="ecCulture" rows="2">${escapeHtml(c.culture_notes || '')}</textarea>
        </div>
        <div class="form-group full">
          <label for="ecImgFile">${escapeHtml(t('cImgLabel'))}</label>
          <input id="ecImgFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
          <input id="ecImgUrl" type="hidden" value="${escapeHtml(c.image_url || '')}" />
          <img id="ecImgPreview" class="upload-preview" src="${escapeHtml(c.image_url || '')}" style="display:${c.image_url ? 'block' : 'none'};" alt="Preview" />
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block">${escapeHtml(t('saveChangesBtn'))}</button>
    </form>
  `;
  openModal(t('editCountryModal'), html, { large: true });
  setupImageUploadInput('ecImgFile', 'ecImgUrl', 'ecImgPreview');
  document.getElementById('editCountryForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/countries/${c.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: document.getElementById('ecName').value,
          code: document.getElementById('ecCode').value.trim().toUpperCase(),
          capital: document.getElementById('ecCapital').value,
          language: document.getElementById('ecLang').value,
          population: document.getElementById('ecPop').value,
          summary: document.getElementById('ecSummary').value,
          culture_notes: document.getElementById('ecCulture').value,
          image_url: document.getElementById('ecImgUrl').value,
        }),
      });
      await refreshPublicData();
      closeModal();
      showToast(t('toastUpdated'), 'success');
      if (onSaved) onSaved();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}

function openEditSchoolModal(s, onSaved) {
  const countryOpts = state.countries
    .map(
      (c) =>
        `<option value="${c.id}" ${c.id === s.country_id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`
    )
    .join('');

  const html = `
    <form id="editSchoolForm">
      <div class="form-grid">
        <div class="form-group">
          <label for="esName">${escapeHtml(t('sNameLabel'))}</label>
          <input id="esName" required value="${escapeHtml(s.name)}" />
        </div>
        <div class="form-group">
          <label for="esCountry">${escapeHtml(t('sCountryLabel'))}</label>
          <select id="esCountry" required>${countryOpts}</select>
        </div>
        <div class="form-group">
          <label for="esCity">${escapeHtml(t('sCityLabel'))}</label>
          <input id="esCity" required value="${escapeHtml(s.city)}" />
        </div>
        <div class="form-group">
          <label for="esCoord">${escapeHtml(t('sCoordLabel'))}</label>
          <input id="esCoord" value="${escapeHtml(s.coordinator_name || '')}" />
        </div>
        <div class="form-group">
          <label for="esCount">${escapeHtml(t('sCountLabel'))}</label>
          <input id="esCount" type="number" min="0" value="${s.student_count || 0}" />
        </div>
        <div class="form-group">
          <label for="esYear">${escapeHtml(t('sYearLabel'))}</label>
          <input id="esYear" type="number" min="1800" max="2030" value="${s.founded_year || ''}" />
        </div>
        <div class="form-group full">
          <label for="esWeb">${escapeHtml(t('sWebLabel'))}</label>
          <input id="esWeb" value="${escapeHtml(s.website || '')}" />
        </div>
        <div class="form-group full">
          <label for="esDesc">${escapeHtml(t('sDescLabel'))}</label>
          <textarea id="esDesc" required>${escapeHtml(s.description)}</textarea>
        </div>
        <div class="form-group full">
          <label for="esImgFile">${escapeHtml(t('sImgLabel'))}</label>
          <input id="esImgFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
          <input id="esImgUrl" type="hidden" value="${escapeHtml(s.image_url || '')}" />
          <img id="esImgPreview" class="upload-preview" src="${escapeHtml(s.image_url || '')}" style="display:${s.image_url ? 'block' : 'none'};" alt="Preview" />
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block">${escapeHtml(t('saveChangesBtn'))}</button>
    </form>
  `;
  openModal(t('editSchoolModal'), html, { large: true });
  setupImageUploadInput('esImgFile', 'esImgUrl', 'esImgPreview');
  document.getElementById('editSchoolForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/schools/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: document.getElementById('esName').value,
          country_id: document.getElementById('esCountry').value,
          city: document.getElementById('esCity').value,
          coordinator_name: document.getElementById('esCoord').value,
          student_count: document.getElementById('esCount').value || 0,
          founded_year: document.getElementById('esYear').value || null,
          website: document.getElementById('esWeb').value,
          description: document.getElementById('esDesc').value,
          image_url: document.getElementById('esImgUrl').value,
        }),
      });
      await refreshPublicData();
      closeModal();
      showToast(t('toastUpdated'), 'success');
      if (onSaved) onSaved();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}

function openEditStudentModal(st, onSaved) {
  const schoolOpts = state.schools
    .map(
      (s) =>
        `<option value="${s.id}" ${s.id === st.school_id ? 'selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.country_code || '')})</option>`
    )
    .join('');

  const html = `
    <form id="editStudentForm">
      <div class="form-grid">
        <div class="form-group">
          <label for="estName">${escapeHtml(t('stNameLabel'))}</label>
          <input id="estName" required value="${escapeHtml(st.full_name)}" />
        </div>
        <div class="form-group">
          <label for="estSchool">${escapeHtml(t('stSchoolLabel'))}</label>
          <select id="estSchool" required>${schoolOpts}</select>
        </div>
        <div class="form-group">
          <label for="estGrade">${escapeHtml(t('stGradeLabel'))}</label>
          <input id="estGrade" required value="${escapeHtml(st.grade)}" />
        </div>
        <div class="form-group">
          <label for="estAge">${escapeHtml(t('stAgeLabel'))}</label>
          <input id="estAge" type="number" min="6" max="25" value="${st.age || ''}" />
        </div>
        <div class="form-group">
          <label for="estLang">${escapeHtml(t('stLangLabel'))}</label>
          <input id="estLang" value="${escapeHtml(st.languages || '')}" />
        </div>
        <div class="form-group">
          <label for="estHobbies">${escapeHtml(t('stHobbiesLabel'))}</label>
          <input id="estHobbies" value="${escapeHtml(st.hobbies || '')}" />
        </div>
        <div class="form-group full">
          <label for="estBio">${escapeHtml(t('stBioLabel'))}</label>
          <textarea id="estBio" required>${escapeHtml(st.bio)}</textarea>
        </div>
        <div class="form-group full">
          <label for="estQuote">${escapeHtml(t('stQuoteLabel'))}</label>
          <input id="estQuote" value="${escapeHtml(st.erasmus_quote || '')}" />
        </div>
        <div class="form-group full">
          <label for="estPhotoFile">${escapeHtml(t('stPhotoLabel'))}</label>
          <input id="estPhotoFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
          <input id="estPhotoUrl" type="hidden" value="${escapeHtml(st.photo_url || '')}" />
          <img id="estPhotoPreview" class="upload-preview" src="${escapeHtml(st.photo_url || '')}" style="display:${st.photo_url ? 'block' : 'none'};" alt="Preview" />
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block">${escapeHtml(t('saveChangesBtn'))}</button>
    </form>
  `;
  openModal(t('editStudentModal'), html, { large: true });
  setupImageUploadInput('estPhotoFile', 'estPhotoUrl', 'estPhotoPreview');
  document.getElementById('editStudentForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/students/${st.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          full_name: document.getElementById('estName').value,
          school_id: document.getElementById('estSchool').value,
          grade: document.getElementById('estGrade').value,
          age: document.getElementById('estAge').value || null,
          languages: document.getElementById('estLang').value,
          hobbies: document.getElementById('estHobbies').value,
          bio: document.getElementById('estBio').value,
          erasmus_quote: document.getElementById('estQuote').value,
          photo_url: document.getElementById('estPhotoUrl').value,
        }),
      });
      await refreshPublicData();
      closeModal();
      showToast(t('toastUpdated'), 'success');
      if (onSaved) onSaved();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}

function openEditActivityModal(a, onSaved) {
  const schoolOpts = state.schools
    .map(
      (s) =>
        `<option value="${s.id}" ${s.id === a.school_id ? 'selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.country_code || '')})</option>`
    )
    .join('');

  const html = `
    <form id="editActivityForm">
      <div class="form-grid">
        <div class="form-group">
          <label for="eaTitle">${escapeHtml(t('actTitleLabel'))}</label>
          <input id="eaTitle" required value="${escapeHtml(a.title)}" />
        </div>
        <div class="form-group">
          <label for="eaSchool">${escapeHtml(t('actSchoolLabel'))}</label>
          <select id="eaSchool" required>${schoolOpts}</select>
        </div>
        <div class="form-group">
          <label for="eaCat">${escapeHtml(t('actCategoryLabel'))}</label>
          <select id="eaCat" required>${getCategoryOptionsHtml(a.category)}</select>
        </div>
        <div class="form-group">
          <label for="eaDate">${escapeHtml(t('actDateLabel'))}</label>
          <input id="eaDate" type="date" required value="${escapeHtml(a.event_date)}" />
        </div>
        <div class="form-group full">
          <label for="eaLoc">${escapeHtml(t('actLocationLabel'))}</label>
          <input id="eaLoc" value="${escapeHtml(a.location || '')}" />
        </div>
        <div class="form-group full">
          <label for="eaSum">${escapeHtml(t('actSummaryLabel'))}</label>
          <input id="eaSum" required value="${escapeHtml(a.summary)}" />
        </div>
        <div class="form-group full">
          <label for="eaContent">${escapeHtml(t('actContentLabel'))}</label>
          <textarea id="eaContent" required rows="5">${escapeHtml(a.content)}</textarea>
        </div>
        <div class="form-group full">
          <label for="eaVideoUrl">${escapeHtml(t('actVideoLabel'))}</label>
          <input id="eaVideoUrl" type="url" value="${escapeHtml(a.video_url || '')}" placeholder="${escapeHtml(t('actVideoPlaceholder'))}" />
        </div>
        <div class="form-group full">
          <label for="eaImgFile">${escapeHtml(t('actPhotoLabel'))}</label>
          <input id="eaImgFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
          <input id="eaImgUrl" type="hidden" value="${escapeHtml(a.image_url || '')}" />
          <img id="eaImgPreview" class="upload-preview" src="${escapeHtml(a.image_url || '')}" style="display:${a.image_url ? 'block' : 'none'};" alt="Preview" />
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block">${escapeHtml(t('saveChangesBtn'))}</button>
    </form>
  `;
  openModal(t('editActivityModal'), html, { large: true });
  setupImageUploadInput('eaImgFile', 'eaImgUrl', 'eaImgPreview');
  document.getElementById('editActivityForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/activities/${a.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: document.getElementById('eaTitle').value,
          school_id: document.getElementById('eaSchool').value,
          category: document.getElementById('eaCat').value,
          event_date: document.getElementById('eaDate').value,
          location: document.getElementById('eaLoc').value,
          summary: document.getElementById('eaSum').value,
          content: document.getElementById('eaContent').value,
          video_url: document.getElementById('eaVideoUrl').value,
          image_url: document.getElementById('eaImgUrl').value,
        }),
      });
      await refreshPublicData();
      closeModal();
      showToast(t('toastUpdated'), 'success');
      if (onSaved) onSaved();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}

function openEditCategoryModal(cat, onSaved) {
  const html = `
    <form id="editCategoryForm">
      <div class="form-group">
        <label for="ecatTr">${escapeHtml(t('catNameTrLabel'))}</label>
        <input id="ecatTr" required value="${escapeHtml(cat.name_tr)}" />
      </div>
      <div class="form-group">
        <label for="ecatEn">${escapeHtml(t('catNameEnLabel'))}</label>
        <input id="ecatEn" required value="${escapeHtml(cat.name_en)}" />
      </div>
      <div class="form-group">
        <label for="ecatColor">${escapeHtml(t('catColorLabel'))}</label>
        <input id="ecatColor" type="color" value="${escapeHtml(cat.color || '#1d4ed8')}" style="height:42px;padding:4px;" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">${escapeHtml(t('saveChangesBtn'))}</button>
    </form>
  `;
  openModal(t('editCategoryModal'), html);
  document.getElementById('editCategoryForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/categories/${cat.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name_tr: document.getElementById('ecatTr').value,
          name_en: document.getElementById('ecatEn').value,
          color: document.getElementById('ecatColor').value,
        }),
      });
      await refreshPublicData();
      closeModal();
      showToast(t('toastUpdated'), 'success');
      if (onSaved) onSaved();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}

function openEditTeacherModal(tc, onSaved) {
  const schoolOpts = state.schools
    .map(
      (s) =>
        `<option value="${s.id}" ${s.id === tc.school_id ? 'selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.country_code || '')})</option>`
    )
    .join('');

  const html = `
    <form id="editTeacherForm">
      <div class="form-group">
        <label for="etName">${escapeHtml(t('fullNameLabel'))} *</label>
        <input id="etName" required value="${escapeHtml(tc.full_name)}" />
      </div>
      <div class="form-group">
        <label for="etSchool">${escapeHtml(t('yourSchoolLabel'))}</label>
        <select id="etSchool">
          <option value="">${escapeHtml(t('selectSchoolOpt'))}</option>
          ${schoolOpts}
        </select>
      </div>
      <div class="form-group">
        <label for="etBio">${escapeHtml(t('bioBranchLabel'))}</label>
        <textarea id="etBio" rows="3">${escapeHtml(tc.bio || '')}</textarea>
      </div>
      <button type="submit" class="btn btn-primary btn-block">${escapeHtml(t('saveChangesBtn'))}</button>
    </form>
  `;
  openModal(t('editTeacherModal'), html);
  document.getElementById('editTeacherForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/admin/teachers/${tc.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          full_name: document.getElementById('etName').value,
          school_id: document.getElementById('etSchool').value || null,
          bio: document.getElementById('etBio').value,
        }),
      });
      await Promise.all([refreshPublicData(), refreshAdminTeachers()]);
      closeModal();
      showToast(t('toastUpdated'), 'success');
      if (onSaved) onSaved();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}

function setupImageUploadInput(fileInputId, hiddenUrlId, previewImgId) {
  const fileEl = document.getElementById(fileInputId);
  const urlEl = document.getElementById(hiddenUrlId);
  const prevEl = document.getElementById(previewImgId);
  if (!fileEl) return;

  fileEl.onchange = async () => {
    const file = fileEl.files && fileEl.files[0];
    if (!file) return;
    try {
      showToast(t('toastUploading'));
      const uploadedUrl = await uploadImageFile(file);
      urlEl.value = uploadedUrl;
      prevEl.src = uploadedUrl;
      prevEl.style.display = 'block';
      showToast(t('toastUploaded'), 'success');
    } catch (err) {
      fileEl.value = '';
      showToast(err.message, 'error');
    }
  };
}

// --- Global Event Listeners ---
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', () => setLanguage(btn.dataset.lang));
  });

  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      setView(el.dataset.nav);
    });
  });

  document.getElementById('footerAdminBtn').addEventListener('click', () => {
    if (state.user && state.user.role === 'admin') {
      setView('admin');
    } else {
      openAdminLoginModal();
    }
  });

  document.getElementById('mobileMenuBtn').addEventListener('click', () => {
    document.getElementById('navLinks').classList.toggle('open');
  });

  document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
  document.getElementById('modalBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modalBackdrop') closeModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  bootstrap();
});
