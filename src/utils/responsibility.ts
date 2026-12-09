import type { Locator, UserProfile } from '../types/warehouse';

export function normalizePersonName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Determina si el usuario actual figura como responsable fijo de un localizador.
 * Compara sin distinguir mayúsculas ni acentos y admite variación de orden en nombres completos.
 */
export function isUserResponsibleForLocator(
  user: UserProfile | null | undefined,
  locator: Pick<Locator, 'responsableFijo'>
): boolean {
  if (!user) return false;

  const normResp = normalizePersonName(locator.responsableFijo);
  if (!normResp) return false;

  const normDisplay = normalizePersonName(user.displayName);
  const normUsername = normalizePersonName(user.username);

  if (normResp === normDisplay || normResp === normUsername) {
    return true;
  }

  const respTokens = normResp.split(' ').filter(Boolean);
  const displayTokens = normDisplay.split(' ').filter(Boolean);

  if (respTokens.length >= 2 && displayTokens.length >= 2) {
    const respSet = new Set(respTokens);
    const displaySet = new Set(displayTokens);
    const shorter = respSet.size <= displaySet.size ? respSet : displaySet;
    const longer = respSet.size <= displaySet.size ? displaySet : respSet;

    let allMatched = true;
    for (const token of shorter) {
      if (!longer.has(token)) {
        allMatched = false;
        break;
      }
    }
    if (allMatched) return true;
  }

  return false;
}
