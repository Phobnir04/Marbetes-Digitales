export type ExpirationStatus = 'expired' | 'soon' | 'ok';

export interface ExpirationEvaluation {
  status: ExpirationStatus;
  daysRemaining: number;
  label: string;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseLocalDate(dateStr: string): Date | null {
  const match = DATE_RE.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(year, month, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return dt;
}

export function getExpirationStatus(
  caducidad: string,
  soonThresholdDays = 30
): ExpirationEvaluation {
  const target = parseLocalDate(caducidad);
  if (!target) {
    return {
      status: 'ok',
      daysRemaining: Number.MAX_SAFE_INTEGER,
      label: '',
    };
  }

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = target.getTime() - today.getTime();
  const daysRemaining = Math.round(diffMs / 86_400_000);

  if (daysRemaining < 0) {
    return {
      status: 'expired',
      daysRemaining,
      label: 'Caducado',
    };
  }

  if (daysRemaining === 0) {
    return {
      status: 'soon',
      daysRemaining: 0,
      label: 'Vence hoy',
    };
  }

  if (daysRemaining <= soonThresholdDays) {
    return {
      status: 'soon',
      daysRemaining,
      label: `Vence en ${daysRemaining} d`,
    };
  }

  return {
    status: 'ok',
    daysRemaining,
    label: '',
  };
}

export function compareCaducidad(a: string, b: string): number {
  const dtA = parseLocalDate(a);
  const dtB = parseLocalDate(b);
  if (!dtA && !dtB) return a.localeCompare(b);
  if (!dtA) return 1;
  if (!dtB) return -1;
  return dtA.getTime() - dtB.getTime();
}
