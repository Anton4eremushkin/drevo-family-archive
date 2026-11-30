import { brotliCompressSync, brotliDecompressSync, constants as zlibConstants } from 'node:zlib';
import { validationError } from './errors.js';

export const MAX_MEDIA_SIZE = 25 * 1024 * 1024;
const COMPRESS_THRESHOLD = 256 * 1024;
const ALLOWED_PREFIXES = ['image/', 'audio/', 'video/'];
const ALLOWED_TYPES = new Set(['application/pdf']);

export function validateMediaMeta({ filename, mimeType, caption = '' }) {
  const cleanName = typeof filename === 'string' ? filename.replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_').trim().slice(0, 180) : '';
  const cleanType = typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : '';
  const cleanCaption = typeof caption === 'string' ? caption.trim().slice(0, 500) : '';
  if (!cleanName) throw validationError('У файла отсутствует имя');
  if (!ALLOWED_PREFIXES.some((prefix) => cleanType.startsWith(prefix)) && !ALLOWED_TYPES.has(cleanType)) throw validationError('Поддерживаются изображения, аудио, видео и PDF');
  return { filename: cleanName, mime_type: cleanType, caption: cleanCaption };
}

export function prepareMedia(buffer, meta) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw validationError('Файл пуст');
  if (buffer.length > MAX_MEDIA_SIZE) throw validationError('Размер файла превышает 25 МБ');
  let data = buffer; let compression = 'none';
  if (buffer.length >= COMPRESS_THRESHOLD) {
    const candidate = brotliCompressSync(buffer, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 } });
    if (candidate.length <= buffer.length * 0.92) { data = candidate; compression = 'brotli'; }
  }
  return { ...meta, original_size: buffer.length, stored_size: data.length, compression, data };
}

export function restoreMedia(media) {
  const data = Buffer.from(media.data);
  return media.compression === 'brotli' ? brotliDecompressSync(data) : data;
}
