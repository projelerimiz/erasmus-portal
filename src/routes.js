const https = require('node:https');
const {
  hashPassword,
  verifyPassword,
  createSession,
  clearSession,
  getAuthenticatedUser,
} = require('./auth');
const { saveDataUrlImage } = require('./uploads');

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('İstek boyutu çok büyük.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Geçersiz JSON verisi.'));
      }
    });
    req.on('error', reject);
  });
}

function verifyGoogleIdToken(idToken, expectedClientId) {
  return new Promise((resolve, reject) => {
    const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
    https
      .get(url, (resp) => {
        let data = '';
        resp.on('data', (chunk) => (data += chunk));
        resp.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            if (resp.statusCode !== 200 || parsed.error_description) {
              return reject(new Error('Google oturum doğrulaması başarısız oldu.'));
            }
            if (parsed.aud !== expectedClientId) {
              return reject(new Error('Google Client ID eşleşmiyor.'));
            }
            if (parsed.email_verified !== 'true' && parsed.email_verified !== true) {
              return reject(new Error('Google e-posta adresi doğrulanmamış.'));
            }
            resolve(parsed);
          } catch {
            reject(new Error('Google doğrulama yanıtı işlenemedi.'));
          }
        });
      })
      .on('error', () => reject(new Error('Google doğrulama sunucusuna ulaşılamadı.')));
  });
}

function sanitizeText(val, maxLen = 4000) {
  if (val === undefined || val === null) return '';
  return String(val).trim().slice(0, maxLen);
}

function sanitizeImageUrl(val) {
  const str = sanitizeText(val, 1000);
  if (!str) return '';
  if (
    str.startsWith('/uploads/') ||
    str.startsWith('/api/media/') ||
    str.startsWith('https://') ||
    str.startsWith('http://')
  ) {
    return str;
  }
  return '';
}

function sanitizeYouTubeUrl(val) {
  const str = sanitizeText(val, 500);
  if (!str) return '';
  let parsed;
  try {
    parsed = new URL(str.startsWith('http://') || str.startsWith('https://') ? str : `https://${str}`);
  } catch {
    throw new Error('Geçerli bir YouTube video bağlantısı girin.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  let videoId = '';
  if (host === 'youtu.be') {
    videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (parsed.pathname === '/watch') {
      videoId = parsed.searchParams.get('v') || '';
    } else {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (['embed', 'shorts', 'live', 'v'].includes(parts[0]) && parts[1]) {
        videoId = parts[1];
      }
    }
  }
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    throw new Error('Geçersiz YouTube bağlantısı. Örnek: https://www.youtube.com/watch?v=... veya https://youtu.be/...');
  }
  return `https://www.youtube.com/watch?v=${videoId}`;
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function getSafeUserById(db, userId) {
  return db.get(
    `SELECT
      u.id, u.username, u.email, u.full_name, u.role, u.auth_provider,
      u.avatar_url, u.school_id, u.bio, u.is_approved, u.created_at,
      s.name AS school_name, c.name AS country_name, c.code AS country_code, c.flag_emoji AS country_flag
    FROM users u
    LEFT JOIN schools s ON s.id = u.school_id
    LEFT JOIN countries c ON c.id = s.country_id
    WHERE u.id = ?`,
    [userId]
  );
}

async function handleApiRequest(req, res, urlObj, db, { uploadsDir }) {
  const pathname = urlObj.pathname;
  const method = req.method;

  // --- SERVE PERSISTENT DB MEDIA ---
  const mediaMatch = pathname.match(/^\/api\/media\/([a-zA-Z0-9._-]+)$/);
  if (mediaMatch && method === 'GET') {
    try {
      const row = await db.get(
        'SELECT mime_type, data_base64 FROM media_files WHERE id = ?',
        [mediaMatch[1]]
      );
      if (!row) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const buf = Buffer.from(row.data_base64, 'base64');
      res.writeHead(200, {
        'Content-Type': row.mime_type,
        'Content-Length': buf.length,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(buf);
      return;
    } catch {
      res.writeHead(500);
      res.end('Error');
      return;
    }
  }

  const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const googleOAuthConfigured = Boolean(googleClientId);
  const demoGmailEnabled =
    !googleOAuthConfigured &&
    (process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEMO_GMAIL === 'true');

  try {
    // --- HEALTH CHECK ---
    if (pathname === '/api/health' && method === 'GET') {
      await db.get('SELECT 1 AS ok');
      return sendJson(res, 200, {
        ok: true,
        status: 'healthy',
        database: db.dialect,
        uptime: Math.floor(process.uptime()),
      });
    }

    const authInfo = await getAuthenticatedUser(db, req);
    const currentUser = authInfo ? authInfo.user : null;

    // --- AUTH CONFIG & SESSION ---
    if (pathname === '/api/auth/config' && method === 'GET') {
      return sendJson(res, 200, {
        googleClientId: googleOAuthConfigured ? googleClientId : null,
        googleOAuthConfigured,
        demoGmailEnabled,
      });
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      return sendJson(res, 200, { user: currentUser });
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const cookie = await clearSession(db, authInfo ? authInfo.token : null, req);
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookie });
    }

    // --- SEPARATE ADMIN LOGIN ("admin" / "silifke1") ---
    if (pathname === '/api/auth/admin/login' && method === 'POST') {
      const body = await readJsonBody(req);
      const username = sanitizeText(body.username, 80);
      const password = String(body.password || '');

      if (!username || !password) {
        return sendJson(res, 400, { error: 'Kullanıcı adı ve şifre gereklidir.' });
      }

      const admin = await db.get(
        "SELECT * FROM users WHERE role = 'admin' AND username = ?",
        [username]
      );

      if (!admin || !verifyPassword(password, admin.password_hash)) {
        return sendJson(res, 401, { error: 'Yönetici kullanıcı adı veya şifre hatalı.' });
      }

      const { cookie } = await createSession(db, admin.id, req);
      return sendJson(
        res,
        200,
        { user: await getSafeUserById(db, admin.id) },
        { 'Set-Cookie': cookie }
      );
    }

    // --- TEACHER REGISTRATION ---
    if (pathname === '/api/auth/teacher/register' && method === 'POST') {
      const body = await readJsonBody(req);
      const fullName = sanitizeText(body.full_name, 120);
      const email = sanitizeText(body.email, 160).toLowerCase();
      const password = String(body.password || '');
      const schoolId = body.school_id ? Number(body.school_id) : null;
      const bio = sanitizeText(body.bio, 500);

      if (!fullName || fullName.length < 2) {
        return sendJson(res, 400, { error: 'Lütfen adınızı ve soyadınızı girin.' });
      }
      if (!isValidEmail(email)) {
        return sendJson(res, 400, { error: 'Geçerli bir e-posta adresi girin.' });
      }
      if (password.length < 6) {
        return sendJson(res, 400, { error: 'Şifre en az 6 karakter olmalıdır.' });
      }

      const existing = await db.get('SELECT id FROM users WHERE email = ?', [email]);
      if (existing) {
        return sendJson(res, 409, {
          error: 'Bu e-posta adresi zaten kayıtlı. Lütfen giriş yapın.',
        });
      }

      if (schoolId) {
        const schoolExists = await db.get('SELECT id FROM schools WHERE id = ?', [schoolId]);
        if (!schoolExists) {
          return sendJson(res, 400, { error: 'Seçilen okul bulunamadı.' });
        }
      }

      const result = await db.run(
        `INSERT INTO users (email, password_hash, full_name, role, auth_provider, school_id, bio, is_approved)
         VALUES (?, ?, ?, 'teacher', 'local', ?, ?, 1)`,
        [email, hashPassword(password), fullName, schoolId, bio]
      );

      const userId = result.lastInsertRowid;
      const { cookie } = await createSession(db, userId, req);
      return sendJson(
        res,
        201,
        { user: await getSafeUserById(db, userId) },
        { 'Set-Cookie': cookie }
      );
    }

    // --- TEACHER EMAIL/PASSWORD LOGIN ---
    if (pathname === '/api/auth/teacher/login' && method === 'POST') {
      const body = await readJsonBody(req);
      const email = sanitizeText(body.email, 160).toLowerCase();
      const password = String(body.password || '');

      if (!email || !password) {
        return sendJson(res, 400, { error: 'E-posta ve şifre gereklidir.' });
      }

      const user = await db.get(
        "SELECT * FROM users WHERE role = 'teacher' AND email = ?",
        [email]
      );

      if (!user) {
        return sendJson(res, 401, { error: 'E-posta veya şifre hatalı.' });
      }

      if (user.auth_provider === 'google' && !user.password_hash) {
        return sendJson(res, 400, {
          error:
            'Bu hesap Google (Gmail) ile oluşturulmuş. Lütfen "Google ile Devam Et" seçeneğini kullanın.',
        });
      }

      if (!verifyPassword(password, user.password_hash)) {
        return sendJson(res, 401, { error: 'E-posta veya şifre hatalı.' });
      }

      if (!user.is_approved) {
        return sendJson(res, 403, {
          error: 'Öğretmen hesabınız yönetici tarafından askıya alınmıştır.',
        });
      }

      const { cookie } = await createSession(db, user.id, req);
      return sendJson(
        res,
        200,
        { user: await getSafeUserById(db, user.id) },
        { 'Set-Cookie': cookie }
      );
    }

    // --- TEACHER GOOGLE (GMAIL) REAL OAUTH ID TOKEN LOGIN ---
    if (pathname === '/api/auth/google/verify' && method === 'POST') {
      if (!googleOAuthConfigured) {
        return sendJson(res, 400, { error: 'Google OAuth Client ID tanımlı değil.' });
      }
      const body = await readJsonBody(req);
      const credential = sanitizeText(body.credential, 8000);
      if (!credential) {
        return sendJson(res, 400, { error: 'Google kimlik belirteci eksik.' });
      }

      const payload = await verifyGoogleIdToken(credential, googleClientId);
      const email = String(payload.email || '').toLowerCase();
      const googleSub = String(payload.sub || '');
      const fullName = sanitizeText(payload.name || email.split('@')[0], 120);
      const avatarUrl = sanitizeImageUrl(payload.picture || '');

      let user = await db.get(
        'SELECT * FROM users WHERE google_sub = ? OR email = ?',
        [googleSub, email]
      );

      if (user) {
        if (user.role === 'admin') {
          return sendJson(res, 403, {
            error: 'Yönetici hesabı için lütfen Yönetici Girişi ekranını kullanın.',
          });
        }
        if (!user.is_approved) {
          return sendJson(res, 403, {
            error: 'Hesabınız yönetici tarafından askıya alınmıştır.',
          });
        }
        await db.run(
          `UPDATE users SET google_sub = COALESCE(google_sub, ?), avatar_url = CASE WHEN avatar_url = '' THEN ? ELSE avatar_url END WHERE id = ?`,
          [googleSub, avatarUrl, user.id]
        );
      } else {
        const resInsert = await db.run(
          `INSERT INTO users (email, full_name, role, auth_provider, google_sub, avatar_url, is_approved)
           VALUES (?, ?, 'teacher', 'google', ?, ?, 1)`,
          [email, fullName, googleSub, avatarUrl]
        );
        user = { id: resInsert.lastInsertRowid };
      }

      const { cookie } = await createSession(db, user.id, req);
      return sendJson(
        res,
        200,
        { user: await getSafeUserById(db, user.id) },
        { 'Set-Cookie': cookie }
      );
    }

    // --- TEACHER GOOGLE (GMAIL) LOCAL TEST/DEMO MODE ---
    if (pathname === '/api/auth/google/demo' && method === 'POST') {
      if (!demoGmailEnabled) {
        return sendJson(res, 403, {
          error: 'Demo Gmail girişi bu ortamda kapalıdır. Lütfen Google OAuth kullanın.',
        });
      }
      const body = await readJsonBody(req);
      const email = sanitizeText(body.email, 160).toLowerCase();
      const fullName = sanitizeText(body.full_name, 120);
      const schoolId = body.school_id ? Number(body.school_id) : null;

      if (
        !isValidEmail(email) ||
        (!email.endsWith('@gmail.com') && !email.endsWith('@googlemail.com'))
      ) {
        return sendJson(res, 400, { error: 'Lütfen geçerli bir @gmail.com adresi girin.' });
      }

      let user = await db.get('SELECT * FROM users WHERE email = ?', [email]);
      if (user) {
        if (user.role === 'admin') {
          return sendJson(res, 403, { error: 'Yönetici hesabı buradan giriş yapamaz.' });
        }
        if (!user.is_approved) {
          return sendJson(res, 403, {
            error: 'Hesabınız yönetici tarafından askıya alınmıştır.',
          });
        }
        if (schoolId && !user.school_id) {
          await db.run('UPDATE users SET school_id = ? WHERE id = ?', [schoolId, user.id]);
        }
      } else {
        const derivedName =
          fullName ||
          email
            .split('@')[0]
            .replace(/[._-]+/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase());

        if (schoolId) {
          const schoolExists = await db.get('SELECT id FROM schools WHERE id = ?', [schoolId]);
          if (!schoolExists) {
            return sendJson(res, 400, { error: 'Seçilen okul bulunamadı.' });
          }
        }

        const resInsert = await db.run(
          `INSERT INTO users (email, full_name, role, auth_provider, school_id, is_approved)
           VALUES (?, ?, 'teacher', 'google', ?, 1)`,
          [email, derivedName, schoolId]
        );
        user = { id: resInsert.lastInsertRowid };
      }

      const { cookie } = await createSession(db, user.id, req);
      return sendJson(
        res,
        200,
        { user: await getSafeUserById(db, user.id) },
        { 'Set-Cookie': cookie }
      );
    }

    // --- UPDATE OWN PROFILE ---
    if (pathname === '/api/auth/profile' && method === 'PUT') {
      if (!currentUser) return sendJson(res, 401, { error: 'Oturum açmanız gerekiyor.' });
      const body = await readJsonBody(req);
      const fullName = sanitizeText(body.full_name, 120) || currentUser.full_name;
      const bio = sanitizeText(body.bio, 500);
      const schoolId = body.school_id ? Number(body.school_id) : null;
      const avatarUrl =
        body.avatar_url !== undefined ? sanitizeImageUrl(body.avatar_url) : currentUser.avatar_url;

      if (schoolId) {
        const schoolExists = await db.get('SELECT id FROM schools WHERE id = ?', [schoolId]);
        if (!schoolExists) return sendJson(res, 400, { error: 'Seçilen okul bulunamadı.' });
      }

      await db.run(
        'UPDATE users SET full_name = ?, bio = ?, school_id = ?, avatar_url = ? WHERE id = ?',
        [fullName, bio, schoolId, avatarUrl, currentUser.id]
      );

      return sendJson(res, 200, { user: await getSafeUserById(db, currentUser.id) });
    }

    // --- IMAGE UPLOAD ---
    if (pathname === '/api/upload' && method === 'POST') {
      if (!currentUser) {
        return sendJson(res, 401, { error: 'Görsel yüklemek için giriş yapmalısınız.' });
      }
      const body = await readJsonBody(req, 8 * 1024 * 1024);
      const url = await saveDataUrlImage({ db, uploadsDir, dataUrl: body.dataUrl });
      return sendJson(res, 201, { url });
    }

    // --- STATS ---
    if (pathname === '/api/stats' && method === 'GET') {
      const [countries, schools, students, activities, teachers] = await Promise.all([
        db.get('SELECT COUNT(*) AS count FROM countries'),
        db.get('SELECT COUNT(*) AS count FROM schools'),
        db.get('SELECT COUNT(*) AS count FROM students'),
        db.get('SELECT COUNT(*) AS count FROM activities'),
        db.get("SELECT COUNT(*) AS count FROM users WHERE role = 'teacher' AND is_approved = 1"),
      ]);
      return sendJson(res, 200, {
        countries: Number(countries.count),
        schools: Number(schools.count),
        students: Number(students.count),
        activities: Number(activities.count),
        teachers: Number(teachers.count),
      });
    }

    // --- COUNTRIES ---
    if (pathname === '/api/countries' && method === 'GET') {
      const rows = await db.query(
        `SELECT
          c.*,
          (SELECT COUNT(*) FROM schools s WHERE s.country_id = c.id) AS school_count,
          (SELECT COUNT(*) FROM students st JOIN schools s ON s.id = st.school_id WHERE s.country_id = c.id) AS student_count,
          (SELECT COUNT(*) FROM users u JOIN schools s ON s.id = u.school_id WHERE s.country_id = c.id AND u.role = 'teacher' AND u.is_approved = 1) AS teacher_count,
          (SELECT COUNT(*) FROM activities a JOIN schools s ON s.id = a.school_id WHERE s.country_id = c.id) AS activity_count
        FROM countries c
        ORDER BY c.name ASC`
      );
      return sendJson(res, 200, { countries: rows });
    }

    if (pathname === '/api/countries' && method === 'POST') {
      if (!currentUser || currentUser.role !== 'admin') {
        return sendJson(res, 403, { error: 'Ülke ekleme yetkisi yalnızca yöneticidedir.' });
      }
      const body = await readJsonBody(req);
      const name = sanitizeText(body.name, 80);
      const code = sanitizeText(body.code, 10).toUpperCase() || name.slice(0, 2).toUpperCase();
      const flagEmoji = sanitizeText(body.flag_emoji, 16) || code;
      const capital = sanitizeText(body.capital, 80);
      const language = sanitizeText(body.language, 80);
      const population = sanitizeText(body.population, 60);
      const summary = sanitizeText(body.summary, 2000);
      const cultureNotes = sanitizeText(body.culture_notes, 2000);
      const imageUrl = sanitizeImageUrl(body.image_url);

      if (!name || !capital || !language || !summary) {
        return sendJson(res, 400, {
          error: 'Ülke adı, başkent, dil ve tanıtım özeti zorunludur.',
        });
      }

      const result = await db.run(
        `INSERT INTO countries (name, code, flag_emoji, capital, language, population, summary, culture_notes, image_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [name, code, flagEmoji, capital, language, population, summary, cultureNotes, imageUrl]
      );

      const created = await db.get('SELECT * FROM countries WHERE id = ?', [
        result.lastInsertRowid,
      ]);
      return sendJson(res, 201, { country: created });
    }

    const countryIdMatch = pathname.match(/^\/api\/countries\/(\d+)$/);
    if (countryIdMatch) {
      const id = Number(countryIdMatch[1]);
      if (method === 'PUT') {
        if (!currentUser || currentUser.role !== 'admin') {
          return sendJson(res, 403, { error: 'Yetkisiz işlem.' });
        }
        const existing = await db.get('SELECT * FROM countries WHERE id = ?', [id]);
        if (!existing) return sendJson(res, 404, { error: 'Ülke bulunamadı.' });
        const body = await readJsonBody(req);
        const name = sanitizeText(body.name, 80) || existing.name;
        const code = sanitizeText(body.code, 10).toUpperCase() || existing.code;
        const flagEmoji = sanitizeText(body.flag_emoji, 16) || existing.flag_emoji;
        const capital = sanitizeText(body.capital, 80) || existing.capital;
        const language = sanitizeText(body.language, 80) || existing.language;
        const population = sanitizeText(body.population, 60);
        const summary = sanitizeText(body.summary, 2000) || existing.summary;
        const cultureNotes = sanitizeText(body.culture_notes, 2000);
        const imageUrl =
          body.image_url !== undefined ? sanitizeImageUrl(body.image_url) : existing.image_url;

        await db.run(
          `UPDATE countries
           SET name = ?, code = ?, flag_emoji = ?, capital = ?, language = ?, population = ?, summary = ?, culture_notes = ?, image_url = ?
           WHERE id = ?`,
          [name, code, flagEmoji, capital, language, population, summary, cultureNotes, imageUrl, id]
        );

        return sendJson(res, 200, {
          country: await db.get('SELECT * FROM countries WHERE id = ?', [id]),
        });
      }
      if (method === 'DELETE') {
        if (!currentUser || currentUser.role !== 'admin') {
          return sendJson(res, 403, { error: 'Yetkisiz işlem.' });
        }
        const info = await db.run('DELETE FROM countries WHERE id = ?', [id]);
        if (info.changes === 0) return sendJson(res, 404, { error: 'Ülke bulunamadı.' });
        return sendJson(res, 200, { ok: true });
      }
    }

    // --- SCHOOLS ---
    if (pathname === '/api/schools' && method === 'GET') {
      const countryFilter = urlObj.searchParams.get('country_id');
      let sql = `
        SELECT
          s.*,
          c.name AS country_name,
          c.code AS country_code,
          c.flag_emoji AS country_flag,
          (SELECT COUNT(*) FROM students st WHERE st.school_id = s.id) AS enrolled_erasmus_students,
          (SELECT COUNT(*) FROM users u WHERE u.school_id = s.id AND u.role = 'teacher' AND u.is_approved = 1) AS teacher_count,
          (SELECT COUNT(*) FROM activities a WHERE a.school_id = s.id) AS activity_count
        FROM schools s
        JOIN countries c ON c.id = s.country_id
      `;
      const params = [];
      if (countryFilter) {
        sql += ' WHERE s.country_id = ?';
        params.push(Number(countryFilter));
      }
      sql += ' ORDER BY s.created_at DESC, s.name ASC';
      const rows = await db.query(sql, params);
      return sendJson(res, 200, { schools: rows });
    }

    if (pathname === '/api/schools' && method === 'POST') {
      if (!currentUser || currentUser.role !== 'admin') {
        return sendJson(res, 403, { error: 'Okul ekleme yetkisi yalnızca yöneticidedir.' });
      }
      const body = await readJsonBody(req);
      const countryId = Number(body.country_id);
      const name = sanitizeText(body.name, 140);
      const city = sanitizeText(body.city, 100);
      const coordinatorName = sanitizeText(body.coordinator_name, 120);
      const studentCount = Number(body.student_count) || 0;
      const foundedYear = body.founded_year ? Number(body.founded_year) : null;
      const website = sanitizeText(body.website, 300);
      const description = sanitizeText(body.description, 2500);
      const imageUrl = sanitizeImageUrl(body.image_url);

      if (!countryId || !name || !city || !description) {
        return sendJson(res, 400, {
          error: 'Ülke, okul adı, şehir ve tanıtım açıklaması zorunludur.',
        });
      }

      const result = await db.run(
        `INSERT INTO schools (country_id, name, city, coordinator_name, student_count, founded_year, website, description, image_url, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          countryId,
          name,
          city,
          coordinatorName,
          studentCount,
          foundedYear,
          website,
          description,
          imageUrl,
          currentUser.id,
        ]
      );

      const created = await db.get(
        `SELECT s.*, c.name AS country_name, c.flag_emoji AS country_flag
         FROM schools s JOIN countries c ON c.id = s.country_id WHERE s.id = ?`,
        [result.lastInsertRowid]
      );
      return sendJson(res, 201, { school: created });
    }

    const schoolIdMatch = pathname.match(/^\/api\/schools\/(\d+)$/);
    if (schoolIdMatch) {
      const id = Number(schoolIdMatch[1]);
      if (method === 'PUT') {
        if (!currentUser) return sendJson(res, 401, { error: 'Giriş yapmalısınız.' });
        const canEdit = currentUser.role === 'admin' || currentUser.school_id === id;
        if (!canEdit) return sendJson(res, 403, { error: 'Bu okulu düzenleme yetkiniz yok.' });

        const existing = await db.get('SELECT * FROM schools WHERE id = ?', [id]);
        if (!existing) return sendJson(res, 404, { error: 'Okul bulunamadı.' });
        const body = await readJsonBody(req);

        const countryId = body.country_id ? Number(body.country_id) : existing.country_id;
        const name = sanitizeText(body.name, 140) || existing.name;
        const city = sanitizeText(body.city, 100) || existing.city;
        const coordinatorName = sanitizeText(body.coordinator_name, 120);
        const studentCount =
          body.student_count !== undefined
            ? Number(body.student_count) || 0
            : existing.student_count;
        const foundedYear =
          body.founded_year !== undefined
            ? body.founded_year
              ? Number(body.founded_year)
              : null
            : existing.founded_year;
        const website = sanitizeText(body.website, 300);
        const description = sanitizeText(body.description, 2500) || existing.description;
        const imageUrl =
          body.image_url !== undefined ? sanitizeImageUrl(body.image_url) : existing.image_url;

        await db.run(
          `UPDATE schools
           SET country_id = ?, name = ?, city = ?, coordinator_name = ?, student_count = ?, founded_year = ?, website = ?, description = ?, image_url = ?
           WHERE id = ?`,
          [
            countryId,
            name,
            city,
            coordinatorName,
            studentCount,
            foundedYear,
            website,
            description,
            imageUrl,
            id,
          ]
        );

        return sendJson(res, 200, {
          school: await db.get(
            `SELECT s.*, c.name AS country_name, c.flag_emoji AS country_flag
             FROM schools s JOIN countries c ON c.id = s.country_id WHERE s.id = ?`,
            [id]
          ),
        });
      }
      if (method === 'DELETE') {
        if (!currentUser || currentUser.role !== 'admin') {
          return sendJson(res, 403, { error: 'Okul silme yetkisi yalnızca yöneticidedir.' });
        }
        const info = await db.run('DELETE FROM schools WHERE id = ?', [id]);
        if (info.changes === 0) return sendJson(res, 404, { error: 'Okul bulunamadı.' });
        return sendJson(res, 200, { ok: true });
      }
    }

    // --- STUDENTS ---
    if (pathname === '/api/students' && method === 'GET') {
      const schoolFilter = urlObj.searchParams.get('school_id');
      const countryFilter = urlObj.searchParams.get('country_id');
      let sql = `
        SELECT
          st.*,
          s.name AS school_name,
          s.city AS school_city,
          c.id AS country_id,
          c.name AS country_name,
          c.code AS country_code,
          c.flag_emoji AS country_flag,
          u.full_name AS added_by_name
        FROM students st
        JOIN schools s ON s.id = st.school_id
        JOIN countries c ON c.id = s.country_id
        LEFT JOIN users u ON u.id = st.created_by
        WHERE 1=1
      `;
      const params = [];
      if (schoolFilter) {
        sql += ' AND st.school_id = ?';
        params.push(Number(schoolFilter));
      }
      if (countryFilter) {
        sql += ' AND c.id = ?';
        params.push(Number(countryFilter));
      }
      sql += ' ORDER BY st.created_at DESC, st.id DESC';
      const rows = await db.query(sql, params);
      return sendJson(res, 200, { students: rows });
    }

    if (pathname === '/api/students' && method === 'POST') {
      if (!currentUser) {
        return sendJson(res, 401, { error: 'Öğrenci tanıtımı eklemek için giriş yapmalısınız.' });
      }
      const body = await readJsonBody(req);
      const schoolId = Number(body.school_id || currentUser.school_id);
      const fullName = sanitizeText(body.full_name, 120);
      const grade = sanitizeText(body.grade, 40);
      const age = body.age ? Number(body.age) : null;
      const hobbies = sanitizeText(body.hobbies, 300);
      const languages = sanitizeText(body.languages, 200);
      const bio = sanitizeText(body.bio, 1500);
      const erasmusQuote = sanitizeText(body.erasmus_quote, 300);
      const photoUrl = sanitizeImageUrl(body.photo_url);

      if (!schoolId || !fullName || !grade || !bio) {
        return sendJson(res, 400, {
          error: 'Okul, öğrenci adı, sınıf ve tanıtım yazısı zorunludur.',
        });
      }

      const result = await db.run(
        `INSERT INTO students (school_id, full_name, grade, age, hobbies, languages, bio, erasmus_quote, photo_url, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          schoolId,
          fullName,
          grade,
          age,
          hobbies,
          languages,
          bio,
          erasmusQuote,
          photoUrl,
          currentUser.id,
        ]
      );

      const created = await db.get(
        `SELECT st.*, s.name AS school_name, c.name AS country_name, c.code AS country_code, c.flag_emoji AS country_flag
         FROM students st
         JOIN schools s ON s.id = st.school_id
         JOIN countries c ON c.id = s.country_id
         WHERE st.id = ?`,
        [result.lastInsertRowid]
      );
      return sendJson(res, 201, { student: created });
    }

    const studentIdMatch = pathname.match(/^\/api\/students\/(\d+)$/);
    if (studentIdMatch) {
      const id = Number(studentIdMatch[1]);
      const existing = await db.get('SELECT * FROM students WHERE id = ?', [id]);
      if (!existing) return sendJson(res, 404, { error: 'Öğrenci bulunamadı.' });

      if (method === 'PUT') {
        if (!currentUser) return sendJson(res, 401, { error: 'Giriş yapmalısınız.' });
        const canEdit =
          currentUser.role === 'admin' ||
          existing.created_by === currentUser.id ||
          (currentUser.school_id && currentUser.school_id === existing.school_id);
        if (!canEdit) return sendJson(res, 403, { error: 'Bu öğrenciyi düzenleme yetkiniz yok.' });

        const body = await readJsonBody(req);
        const schoolId = body.school_id ? Number(body.school_id) : existing.school_id;
        const fullName = sanitizeText(body.full_name, 120) || existing.full_name;
        const grade = sanitizeText(body.grade, 40) || existing.grade;
        const age = body.age !== undefined ? (body.age ? Number(body.age) : null) : existing.age;
        const hobbies = sanitizeText(body.hobbies, 300);
        const languages = sanitizeText(body.languages, 200);
        const bio = sanitizeText(body.bio, 1500) || existing.bio;
        const erasmusQuote = sanitizeText(body.erasmus_quote, 300);
        const photoUrl =
          body.photo_url !== undefined ? sanitizeImageUrl(body.photo_url) : existing.photo_url;

        await db.run(
          `UPDATE students
           SET school_id = ?, full_name = ?, grade = ?, age = ?, hobbies = ?, languages = ?, bio = ?, erasmus_quote = ?, photo_url = ?
           WHERE id = ?`,
          [schoolId, fullName, grade, age, hobbies, languages, bio, erasmusQuote, photoUrl, id]
        );

        return sendJson(res, 200, {
          student: await db.get('SELECT * FROM students WHERE id = ?', [id]),
        });
      }

      if (method === 'DELETE') {
        if (!currentUser) return sendJson(res, 401, { error: 'Giriş yapmalısınız.' });
        const canDelete = currentUser.role === 'admin' || existing.created_by === currentUser.id;
        if (!canDelete) return sendJson(res, 403, { error: 'Bu öğrenciyi silme yetkiniz yok.' });

        await db.run('DELETE FROM students WHERE id = ?', [id]);
        return sendJson(res, 200, { ok: true });
      }
    }

    // --- ACTIVITIES / EVENTS ---
    if (pathname === '/api/activities' && method === 'GET') {
      const schoolFilter = urlObj.searchParams.get('school_id');
      const countryFilter = urlObj.searchParams.get('country_id');
      const categoryFilter = urlObj.searchParams.get('category');
      const searchQ = sanitizeText(urlObj.searchParams.get('q') || '', 120);

      let sql = `
        SELECT
          a.*,
          s.name AS school_name,
          s.city AS school_city,
          c.id AS country_id,
          c.name AS country_name,
          c.code AS country_code,
          c.flag_emoji AS country_flag,
          u.full_name AS author_name,
          u.role AS author_role,
          u.auth_provider AS author_provider,
          (SELECT COUNT(*) FROM activity_comments cm WHERE cm.activity_id = a.id) AS comment_count
        FROM activities a
        JOIN schools s ON s.id = a.school_id
        JOIN countries c ON c.id = s.country_id
        LEFT JOIN users u ON u.id = a.author_id
        WHERE 1=1
      `;
      const params = [];
      if (schoolFilter) {
        sql += ' AND a.school_id = ?';
        params.push(Number(schoolFilter));
      }
      if (countryFilter) {
        sql += ' AND c.id = ?';
        params.push(Number(countryFilter));
      }
      if (categoryFilter) {
        sql += ' AND a.category = ?';
        params.push(categoryFilter);
      }
      if (searchQ) {
        sql +=
          ' AND (LOWER(a.title) LIKE LOWER(?) OR LOWER(a.summary) LIKE LOWER(?) OR LOWER(a.content) LIKE LOWER(?) OR LOWER(s.name) LIKE LOWER(?))';
        const like = `%${searchQ}%`;
        params.push(like, like, like, like);
      }
      sql += ' ORDER BY a.event_date DESC, a.created_at DESC';
      const rows = await db.query(sql, params);
      return sendJson(res, 200, { activities: rows });
    }

    if (pathname === '/api/activities' && method === 'POST') {
      if (!currentUser) {
        return sendJson(res, 401, {
          error: 'Etkinlik ve paylaşım eklemek için öğretmen veya yönetici girişi yapmalısınız.',
        });
      }
      const body = await readJsonBody(req);
      const schoolId = Number(body.school_id || currentUser.school_id);
      const title = sanitizeText(body.title, 180);
      const category = sanitizeText(body.category, 60) || 'Hareketlilik';
      const eventDate = sanitizeText(body.event_date, 20) || new Date().toISOString().slice(0, 10);
      const location = sanitizeText(body.location, 140);
      const summary = sanitizeText(body.summary, 400);
      const content = sanitizeText(body.content, 6000);
      const imageUrl = sanitizeImageUrl(body.image_url);
      const videoUrl = sanitizeYouTubeUrl(body.video_url);

      if (!schoolId || !title || !summary || !content) {
        return sendJson(res, 400, {
          error: 'Okul, etkinlik başlığı, kısa özet ve detaylı açıklama zorunludur.',
        });
      }

      const result = await db.run(
        `INSERT INTO activities (school_id, author_id, title, category, event_date, location, summary, content, image_url, video_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          schoolId,
          currentUser.id,
          title,
          category,
          eventDate,
          location,
          summary,
          content,
          imageUrl,
          videoUrl,
        ]
      );

      const created = await db.get(
        `SELECT a.*, s.name AS school_name, c.name AS country_name, c.code AS country_code, c.flag_emoji AS country_flag, u.full_name AS author_name
         FROM activities a
         JOIN schools s ON s.id = a.school_id
         JOIN countries c ON c.id = s.country_id
         LEFT JOIN users u ON u.id = a.author_id
         WHERE a.id = ?`,
        [result.lastInsertRowid]
      );
      return sendJson(res, 201, { activity: created });
    }

    const activityDetailMatch = pathname.match(/^\/api\/activities\/(\d+)$/);
    if (activityDetailMatch) {
      const id = Number(activityDetailMatch[1]);
      const existing = await db.get('SELECT * FROM activities WHERE id = ?', [id]);
      if (!existing) return sendJson(res, 404, { error: 'Etkinlik bulunamadı.' });

      if (method === 'GET') {
        const activity = await db.get(
          `SELECT a.*, s.name AS school_name, s.city AS school_city,
            c.name AS country_name, c.code AS country_code, c.flag_emoji AS country_flag,
            u.full_name AS author_name, u.role AS author_role
           FROM activities a
           JOIN schools s ON s.id = a.school_id
           JOIN countries c ON c.id = s.country_id
           LEFT JOIN users u ON u.id = a.author_id
           WHERE a.id = ?`,
          [id]
        );
        const comments = await db.query(
          `SELECT cm.*, u.role AS author_role
           FROM activity_comments cm
           LEFT JOIN users u ON u.id = cm.author_id
           WHERE cm.activity_id = ?
           ORDER BY cm.created_at ASC`,
          [id]
        );
        return sendJson(res, 200, { activity, comments });
      }

      if (method === 'PUT') {
        if (!currentUser) return sendJson(res, 401, { error: 'Giriş yapmalısınız.' });
        const canEdit = currentUser.role === 'admin' || existing.author_id === currentUser.id;
        if (!canEdit) return sendJson(res, 403, { error: 'Bu etkinliği düzenleme yetkiniz yok.' });

        const body = await readJsonBody(req);
        const schoolId = body.school_id ? Number(body.school_id) : existing.school_id;
        const title = sanitizeText(body.title, 180) || existing.title;
        const category = sanitizeText(body.category, 60) || existing.category;
        const eventDate = sanitizeText(body.event_date, 20) || existing.event_date;
        const location = sanitizeText(body.location, 140);
        const summary = sanitizeText(body.summary, 400) || existing.summary;
        const content = sanitizeText(body.content, 6000) || existing.content;
        const imageUrl =
          body.image_url !== undefined ? sanitizeImageUrl(body.image_url) : existing.image_url;
        const videoUrl =
          body.video_url !== undefined ? sanitizeYouTubeUrl(body.video_url) : existing.video_url || '';

        await db.run(
          `UPDATE activities
           SET school_id = ?, title = ?, category = ?, event_date = ?, location = ?, summary = ?, content = ?, image_url = ?, video_url = ?
           WHERE id = ?`,
          [schoolId, title, category, eventDate, location, summary, content, imageUrl, videoUrl, id]
        );

        return sendJson(res, 200, {
          activity: await db.get('SELECT * FROM activities WHERE id = ?', [id]),
        });
      }

      if (method === 'DELETE') {
        if (!currentUser) return sendJson(res, 401, { error: 'Giriş yapmalısınız.' });
        const canDelete = currentUser.role === 'admin' || existing.author_id === currentUser.id;
        if (!canDelete) return sendJson(res, 403, { error: 'Bu etkinliği silme yetkiniz yok.' });

        await db.run('DELETE FROM activities WHERE id = ?', [id]);
        return sendJson(res, 200, { ok: true });
      }
    }

    const activityLikeMatch = pathname.match(/^\/api\/activities\/(\d+)\/like$/);
    if (activityLikeMatch && method === 'POST') {
      const id = Number(activityLikeMatch[1]);
      const info = await db.run(
        'UPDATE activities SET likes_count = likes_count + 1 WHERE id = ?',
        [id]
      );
      if (info.changes === 0) return sendJson(res, 404, { error: 'Etkinlik bulunamadı.' });
      const row = await db.get('SELECT likes_count FROM activities WHERE id = ?', [id]);
      return sendJson(res, 200, { likes_count: row.likes_count });
    }

    const activityCommentsMatch = pathname.match(/^\/api\/activities\/(\d+)\/comments$/);
    if (activityCommentsMatch && method === 'POST') {
      if (!currentUser) {
        return sendJson(res, 401, {
          error: 'Yorum yapmak için öğretmen veya yönetici girişi yapın.',
        });
      }
      const id = Number(activityCommentsMatch[1]);
      const exists = await db.get('SELECT id FROM activities WHERE id = ?', [id]);
      if (!exists) return sendJson(res, 404, { error: 'Etkinlik bulunamadı.' });

      const body = await readJsonBody(req);
      const content = sanitizeText(body.content, 1000);
      if (!content) return sendJson(res, 400, { error: 'Yorum metni boş olamaz.' });

      const result = await db.run(
        `INSERT INTO activity_comments (activity_id, author_id, author_name, content)
         VALUES (?, ?, ?, ?)`,
        [id, currentUser.id, currentUser.full_name, content]
      );

      const comment = await db.get('SELECT * FROM activity_comments WHERE id = ?', [
        result.lastInsertRowid,
      ]);
      return sendJson(res, 201, { comment });
    }

    const commentIdMatch = pathname.match(/^\/api\/comments\/(\d+)$/);
    if (commentIdMatch && method === 'DELETE') {
      if (!currentUser) return sendJson(res, 401, { error: 'Giriş yapmalısınız.' });
      const id = Number(commentIdMatch[1]);
      const existing = await db.get('SELECT * FROM activity_comments WHERE id = ?', [id]);
      if (!existing) return sendJson(res, 404, { error: 'Yorum bulunamadı.' });
      if (currentUser.role !== 'admin' && existing.author_id !== currentUser.id) {
        return sendJson(res, 403, { error: 'Yetkisiz işlem.' });
      }
      await db.run('DELETE FROM activity_comments WHERE id = ?', [id]);
      return sendJson(res, 200, { ok: true });
    }

    // --- CATEGORIES ---
    if (pathname === '/api/categories' && method === 'GET') {
      const rows = await db.query(
        `SELECT
          cat.*,
          (SELECT COUNT(*) FROM activities a WHERE a.category = cat.name_tr) AS activity_count
        FROM categories cat
        ORDER BY cat.id ASC`
      );
      return sendJson(res, 200, { categories: rows });
    }

    if (pathname === '/api/categories' && method === 'POST') {
      if (!currentUser || currentUser.role !== 'admin') {
        return sendJson(res, 403, { error: 'Kategori ekleme yetkisi yalnızca yöneticidedir.' });
      }
      const body = await readJsonBody(req);
      const nameTr = sanitizeText(body.name_tr, 60);
      const nameEn = sanitizeText(body.name_en, 60) || nameTr;
      const icon = sanitizeText(body.icon, 12) || '✨';
      const color = /^#[0-9a-fA-F]{6}$/.test(String(body.color || '').trim())
        ? String(body.color).trim()
        : '#1d4ed8';

      if (!nameTr) {
        return sendJson(res, 400, { error: 'Kategori adı (TR) zorunludur.' });
      }

      const result = await db.run(
        'INSERT INTO categories (name_tr, name_en, icon, color) VALUES (?, ?, ?, ?)',
        [nameTr, nameEn, icon, color]
      );
      const created = await db.get('SELECT * FROM categories WHERE id = ?', [
        result.lastInsertRowid,
      ]);
      return sendJson(res, 201, { category: created });
    }

    const categoryIdMatch = pathname.match(/^\/api\/categories\/(\d+)$/);
    if (categoryIdMatch) {
      if (!currentUser || currentUser.role !== 'admin') {
        return sendJson(res, 403, { error: 'Yetkisiz işlem.' });
      }
      const id = Number(categoryIdMatch[1]);
      const existing = await db.get('SELECT * FROM categories WHERE id = ?', [id]);
      if (!existing) return sendJson(res, 404, { error: 'Kategori bulunamadı.' });

      if (method === 'PUT') {
        const body = await readJsonBody(req);
        const nameTr = sanitizeText(body.name_tr, 60) || existing.name_tr;
        const nameEn = sanitizeText(body.name_en, 60) || existing.name_en;
        const icon = sanitizeText(body.icon, 12) || existing.icon;
        const color = /^#[0-9a-fA-F]{6}$/.test(String(body.color || '').trim())
          ? String(body.color).trim()
          : existing.color;

        await db.run(
          'UPDATE categories SET name_tr = ?, name_en = ?, icon = ?, color = ? WHERE id = ?',
          [nameTr, nameEn, icon, color, id]
        );
        if (nameTr !== existing.name_tr) {
          await db.run('UPDATE activities SET category = ? WHERE category = ?', [
            nameTr,
            existing.name_tr,
          ]);
        }
        return sendJson(res, 200, {
          category: await db.get('SELECT * FROM categories WHERE id = ?', [id]),
        });
      }

      if (method === 'DELETE') {
        await db.run('DELETE FROM categories WHERE id = ?', [id]);
        return sendJson(res, 200, { ok: true });
      }
    }

    // --- ADMIN TEACHER MANAGEMENT ---
    if (pathname === '/api/admin/teachers' && method === 'GET') {
      if (!currentUser || currentUser.role !== 'admin') {
        return sendJson(res, 403, { error: 'Yalnızca yönetici erişebilir.' });
      }
      const teachers = await db.query(
        `SELECT
          u.id, u.email, u.full_name, u.auth_provider, u.school_id, u.bio, u.is_approved, u.created_at,
          s.name AS school_name, c.code AS country_code, c.flag_emoji AS country_flag,
          (SELECT COUNT(*) FROM activities a WHERE a.author_id = u.id) AS activity_count,
          (SELECT COUNT(*) FROM students st WHERE st.created_by = u.id) AS student_count
        FROM users u
        LEFT JOIN schools s ON s.id = u.school_id
        LEFT JOIN countries c ON c.id = s.country_id
        WHERE u.role = 'teacher'
        ORDER BY u.created_at DESC`
      );
      return sendJson(res, 200, { teachers });
    }

    const teacherAdminMatch = pathname.match(/^\/api\/admin\/teachers\/(\d+)$/);
    if (teacherAdminMatch) {
      if (!currentUser || currentUser.role !== 'admin') {
        return sendJson(res, 403, { error: 'Yalnızca yönetici erişebilir.' });
      }
      const id = Number(teacherAdminMatch[1]);
      const existing = await db.get(
        "SELECT * FROM users WHERE id = ? AND role = 'teacher'",
        [id]
      );
      if (!existing) return sendJson(res, 404, { error: 'Öğretmen bulunamadı.' });

      if (method === 'PUT') {
        const body = await readJsonBody(req);
        const fullName =
          body.full_name !== undefined
            ? sanitizeText(body.full_name, 120) || existing.full_name
            : existing.full_name;
        const bio = body.bio !== undefined ? sanitizeText(body.bio, 500) : existing.bio;
        const isApproved =
          body.is_approved !== undefined ? (body.is_approved ? 1 : 0) : existing.is_approved;
        const schoolId =
          body.school_id !== undefined
            ? body.school_id
              ? Number(body.school_id)
              : null
            : existing.school_id;

        await db.run(
          'UPDATE users SET full_name = ?, bio = ?, is_approved = ?, school_id = ? WHERE id = ?',
          [fullName, bio, isApproved, schoolId, id]
        );
        if (!isApproved) {
          await db.run('DELETE FROM sessions WHERE user_id = ?', [id]);
        }
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'DELETE') {
        await db.run('DELETE FROM users WHERE id = ?', [id]);
        return sendJson(res, 200, { ok: true });
      }
    }

    return sendJson(res, 404, { error: 'API uç noktası bulunamadı.' });
  } catch (err) {
    const isDuplicate =
      err.code === '23505' || (err.message && err.message.includes('UNIQUE'));
    return sendJson(res, isDuplicate ? 409 : 400, {
      error: isDuplicate
        ? 'Bu kayıt zaten mevcut.'
        : err.message || 'Sunucu hatası oluştu.',
    });
  }
}

module.exports = { handleApiRequest };
