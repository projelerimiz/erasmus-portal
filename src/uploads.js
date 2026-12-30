const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const EXT_TO_MIME = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function detectImageExtension(buffer) {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return 'gif';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function parseDataUrlImage(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    throw new Error('Geçersiz görsel formatı / Invalid image format.');
  }

  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new Error('Görsel verisi okunamadı / Could not read image data.');
  }

  const mime = match[1].toLowerCase();
  if (!MIME_TO_EXT[mime]) {
    throw new Error('Yalnızca JPG, PNG, WEBP veya GIF yüklenebilir.');
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Görsel boyutu en fazla 5 MB olabilir / Max image size is 5 MB.');
  }

  const detectedExt = detectImageExtension(buffer);
  if (!detectedExt) {
    throw new Error('Geçersiz resim dosyası / Invalid image file.');
  }

  return {
    buffer,
    ext: detectedExt,
    mimeType: EXT_TO_MIME[detectedExt],
    fileName: `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${detectedExt}`,
  };
}

async function uploadToSupabaseStorage(fileName, buffer, mimeType) {
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || 'erasmus-uploads').trim();

  if (!supabaseUrl || !serviceKey) return null;

  // Ensure bucket exists (ignore 409 already exists)
  await fetch(`${supabaseUrl}/storage/v1/bucket`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ id: bucket, name: bucket, public: true }),
  }).catch(() => {});

  const uploadRes = await fetch(
    `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeURIComponent(fileName)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': mimeType,
        'x-upsert': 'true',
      },
      body: buffer,
    }
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '');
    throw new Error(`Supabase Storage yükleme hatası: ${errText || uploadRes.status}`);
  }

  return `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodeURIComponent(fileName)}`;
}

async function saveDataUrlImage({ db, uploadsDir, dataUrl }) {
  const { buffer, mimeType, fileName } = parseDataUrlImage(dataUrl);

  // Tier 1: Supabase Storage (if SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are provided)
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return await uploadToSupabaseStorage(fileName, buffer, mimeType);
  }

  // Tier 2: Persistent Database Media Storage (default on Supabase PostgreSQL / Free cloud hosts)
  if (db.dialect === 'postgres' || process.env.MEDIA_IN_DB === 'true') {
    await db.run(
      'INSERT INTO media_files (id, mime_type, data_base64) VALUES (?, ?, ?)',
      [fileName, mimeType, buffer.toString('base64')]
    );
    return `/api/media/${fileName}`;
  }

  // Tier 3: Local filesystem uploads (local SQLite development)
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
  return `/uploads/${fileName}`;
}

module.exports = { saveDataUrlImage };
