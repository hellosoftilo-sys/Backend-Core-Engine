import { randomUUID } from 'node:crypto';
import * as path from 'node:path';

const MIME_EXTENSION_MAP: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/json': '.json',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    '.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
};

/**
 * Sanitizes a storage folder name into a safe single-level or nested slug.
 */
export function sanitizeFolder(folder?: string): string {
  const normalized = (folder ?? 'general')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return normalized || 'general';
}

/**
 * Generates a collision-free `<uuid>-<slug>.<ext>` filename and base stem.
 */
export function buildSafeFilename(
  originalName: string,
  mimeType: string,
): { fileName: string; stem: string; extension: string } {
  const rawExt = path.extname(originalName).toLowerCase();
  const safeExt = /^[.][a-z0-9]{1,10}$/.test(rawExt)
    ? rawExt
    : (MIME_EXTENSION_MAP[mimeType] ?? '');

  const baseName = path.basename(originalName, rawExt);
  const slug =
    baseName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'file';

  const stem = `${randomUUID()}-${slug}`;
  return {
    fileName: `${stem}${safeExt}`,
    stem,
    extension: safeExt,
  };
}

/**
 * Slugifies an application name for use as a Cloudinary root folder prefix.
 */
export function slugifyAppName(appName: string): string {
  return (
    appName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'fde-core-api'
  );
}
