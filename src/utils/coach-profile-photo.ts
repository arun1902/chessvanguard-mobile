import * as FileSystem from 'expo-file-system/legacy';

const CACHE_DIR = `${FileSystem.documentDirectory ?? ''}coach-profile-photos/`;

function cachePathForCoach(coachId: string) {
  return `${CACHE_DIR}${coachId}.jpg`;
}

/** Storage keys / placeholders that mean "no usable picture". */
export function hasStoredProfilePictureKey(value: unknown): boolean {
  const key = String(value ?? '').trim();
  return Boolean(key) && key !== '#' && key.toLowerCase() !== 'null' && key.toLowerCase() !== 'undefined';
}

export function isDisplayableImageUri(value: string | null | undefined): value is string {
  const uri = (value ?? '').trim();
  if (!uri || uri === '#') return false;
  return /^(https?:|file:|content:|data:|ph:|assets-library:)/i.test(uri);
}

/** Only http(s) signed/public URLs — storage object keys are not displayable. */
export function resolveRemoteProfilePictureUrl(
  signedUrl: unknown,
  rawPicture: unknown,
): string | null {
  const signed = String(signedUrl ?? '').trim();
  if (/^https?:\/\//i.test(signed) && signed !== '#') return signed;
  const raw = String(rawPicture ?? '').trim();
  if (/^https?:\/\//i.test(raw) && raw !== '#') return raw;
  return null;
}

export function resolveProfilePictureUrl(
  signedUrl: unknown,
  rawPicture: unknown,
  localPreview?: string | null,
): string | null {
  if (isDisplayableImageUri(localPreview)) return localPreview.trim();
  return resolveRemoteProfilePictureUrl(signedUrl, rawPicture);
}

export async function ensureProfilePhotoCacheDir() {
  if (!FileSystem.documentDirectory) return;
  const info = await FileSystem.getInfoAsync(CACHE_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(CACHE_DIR, { intermediates: true });
  }
}

async function writeCacheFromUri(sourceUri: string, dest: string): Promise<boolean> {
  try {
    await FileSystem.copyAsync({ from: sourceUri, to: dest });
    return true;
  } catch {
    // content:// / ph:// often fail copy — fall back to base64 read/write.
  }

  try {
    const base64 = await FileSystem.readAsStringAsync(sourceUri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    if (!base64) return false;
    await FileSystem.writeAsStringAsync(dest, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Persist a local copy so the photo still shows after navigation when signed URLs
 * are unavailable. Returns a file:// URI (stable for expo-image).
 */
export async function cacheCoachProfilePhoto(
  coachId: string,
  sourceUri: string,
  base64Data?: string | null,
): Promise<string | null> {
  if (!FileSystem.documentDirectory || !coachId) return null;
  try {
    await ensureProfilePhotoCacheDir();
    const dest = cachePathForCoach(coachId);

    if (base64Data) {
      await FileSystem.writeAsStringAsync(dest, base64Data, {
        encoding: FileSystem.EncodingType.Base64,
      });
      return dest;
    }

    if (!sourceUri) return null;
    const ok = await writeCacheFromUri(sourceUri, dest);
    return ok ? dest : null;
  } catch {
    return null;
  }
}

/** Returns a file:// URI for the cached coach photo, if any. */
export async function readCachedCoachProfilePhoto(coachId: string): Promise<string | null> {
  if (!FileSystem.documentDirectory || !coachId) return null;
  try {
    const path = cachePathForCoach(coachId);
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return null;
    const size = 'size' in info ? Number(info.size) : 0;
    if (size <= 0) return null;
    return path;
  } catch {
    return null;
  }
}

export async function clearCachedCoachProfilePhoto(coachId: string): Promise<void> {
  if (!FileSystem.documentDirectory || !coachId) return;
  try {
    const path = cachePathForCoach(coachId);
    const info = await FileSystem.getInfoAsync(path);
    if (info.exists) await FileSystem.deleteAsync(path, { idempotent: true });
  } catch {
    // best-effort
  }
}

/** Absolute file path for the coach photo cache (for binary upload). */
export function coachProfilePhotoCachePath(coachId: string): string | null {
  if (!FileSystem.documentDirectory || !coachId) return null;
  return cachePathForCoach(coachId);
}

/** Binary PUT upload that works reliably with local file:// URIs on native. */
export async function uploadLocalFileToUrl(
  fileUri: string,
  uploadUrl: string,
  contentType: string,
): Promise<void> {
  if (fileUri.startsWith('data:')) {
    throw new Error('Cannot upload a data URI directly.');
  }
  const result = await FileSystem.uploadAsync(uploadUrl, fileUri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { 'Content-Type': contentType },
  });
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Failed to upload image (${result.status}).`);
  }
}
