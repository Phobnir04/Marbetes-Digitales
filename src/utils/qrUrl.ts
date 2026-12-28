import { normalizeUbicacion, UBICACION_REGEX } from './validation';

const SAFE_LOCATOR_ID_REGEX = /^[a-zA-Z0-9_-]{4,48}$/;
const DIRECT_LOCATOR_ID_REGEX =
  /^(?:loc_[a-zA-Z0-9_-]{4,44}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function getSharedOrigin(): string {
  if (typeof window === 'undefined') return '';
  const origin = window.location.origin;
  if (origin.includes('://ais-dev-')) {
    return origin.replace('://ais-dev-', '://ais-pre-');
  }
  return origin;
}

export function getAppBasePath(): string {
  if (typeof window === 'undefined') return '/';
  const pathname = window.location.pathname;
  if (/\/localizador\/[^/]+\/?$/.test(pathname)) {
    return pathname.replace(/\/localizador\/[^/]+\/?$/, '/');
  }
  if (pathname === '/' || pathname.endsWith('/')) {
    return pathname;
  }
  const lastSlash = pathname.lastIndexOf('/');
  const lastSegment = pathname.slice(lastSlash + 1);
  if (lastSegment.includes('.')) {
    return pathname.slice(0, lastSlash + 1) || '/';
  }
  return `${pathname}/`;
}

export function buildLocatorAppHref(locatorId?: string): string {
  const basePath = getAppBasePath();
  if (!locatorId) return basePath;
  return `${basePath}?localizador=${encodeURIComponent(locatorId)}`;
}

export function buildLocatorQrUrl(locatorId: string): string {
  return `${getSharedOrigin()}${buildLocatorAppHref(locatorId)}`;
}

export function extractLocatorIdFromLocation(): string | null {
  if (typeof window === 'undefined') return null;

  const params = new URLSearchParams(window.location.search);
  const queryId = params.get('localizador')?.trim();
  if (queryId && SAFE_LOCATOR_ID_REGEX.test(queryId)) {
    return queryId;
  }

  const pathMatch = /^\/localizador\/([a-zA-Z0-9_-]{4,48})\/?$/.exec(
    window.location.pathname
  );
  if (pathMatch) {
    return pathMatch[1];
  }

  return null;
}

function validateExtractedRef(candidate: string, allowGenericId = true): string | null {
  const trimmed = candidate.trim();
  if (!trimmed) return null;

  const normalizedLoc = normalizeUbicacion(trimmed);
  if (UBICACION_REGEX.test(normalizedLoc)) {
    return normalizedLoc;
  }

  if (/^[a-zA-Z]-\d{1,2}-\d+$/.test(trimmed)) {
    return null;
  }

  if (allowGenericId) {
    if (SAFE_LOCATOR_ID_REGEX.test(trimmed)) {
      return trimmed;
    }
    return null;
  }

  if (DIRECT_LOCATOR_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function extractLocatorRefFromScan(rawValue: string): string | null {
  const cleaned = rawValue.trim();
  if (!cleaned || cleaned.length > 512) return null;

  const lower = cleaned.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return null;
  }

  // 1. Código directo estricto (ubicación A-08-1 o ID loc_...)
  const direct = validateExtractedRef(cleaned, false);
  if (direct) return direct;

  // 2. URL completa del QR (http/https)
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    try {
      const url = new URL(cleaned);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return null;
      }
      const queryParam = url.searchParams.get('localizador');
      if (queryParam) {
        const validParam = validateExtractedRef(queryParam);
        if (validParam) return validParam;
      }
      const pathMatch = /^\/localizador\/([^/?#]+)\/?$/.exec(url.pathname);
      if (pathMatch) {
        const validPath = validateExtractedRef(decodeURIComponent(pathMatch[1]));
        if (validPath) return validPath;
      }
    } catch {
      return null;
    }
    return null;
  }

  // 3. Fragmento de query (?localizador=... o localizador=...)
  if (cleaned.includes('localizador=')) {
    const queryStr = cleaned.includes('?') ? cleaned.split('?')[1] : cleaned;
    const params = new URLSearchParams(queryStr);
    const val = params.get('localizador');
    if (val) {
      return validateExtractedRef(val);
    }
  }

  return null;
}
