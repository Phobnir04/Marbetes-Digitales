export type ExpirationStatus = 'expired' | 'soon' | 'ok';

export interface ExpirationEvaluation {
  status: ExpirationStatus;
  daysRemaining: number;
  label: string;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_YEAR_RE = /^(0[1-9]|1[0-2])\/(\d{4})$/;
const YEAR_MONTH_RE = /^(\d{4})[/-](0?[1-9]|1[0-2])$/;
const FLEX_MONTH_YEAR_RE = /^(0?[1-9]|1[0-2])[/-](\d{4})$/;

function lastDayOfMonth(year: number, month1Based: number): number {
  return new Date(year, month1Based, 0).getDate();
}

export function formatCaducidadInputMask(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 6);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export function normalizeCaducidadMonthYear(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const isoFull = DATE_RE.exec(trimmed);
  if (isoFull) return trimmed;

  const ym = YEAR_MONTH_RE.exec(trimmed);
  if (ym) {
    const year = Number(ym[1]);
    const month = Number(ym[2]);
    if (year >= 1900 && year <= 2199) {
      const day = lastDayOfMonth(year, month);
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const my = FLEX_MONTH_YEAR_RE.exec(trimmed);
  if (my) {
    const month = Number(my[1]);
    const year = Number(my[2]);
    if (year >= 1900 && year <= 2199) {
      const day = lastDayOfMonth(year, month);
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return trimmed;
}

export function formatCaducidadDisplay(caducidad: string): string {
  const trimmed = (caducidad ?? '').trim();
  if (!trimmed) return '';

  const iso = DATE_RE.exec(trimmed);
  if (iso) {
    return `${iso[2]}/${iso[1]}`;
  }

  const my = FLEX_MONTH_YEAR_RE.exec(trimmed);
  if (my) {
    return `${my[1].padStart(2, '0')}/${my[2]}`;
  }

  const ym = YEAR_MONTH_RE.exec(trimmed);
  if (ym) {
    return `${ym[2].padStart(2, '0')}/${ym[1]}`;
  }

  return trimmed;
}

function parseLocalDate(dateStr: string): Date | null {
  const trimmed = dateStr.trim();
  const match = DATE_RE.exec(trimmed);
  if (match) {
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

  const my = MONTH_YEAR_RE.exec(trimmed);
  if (my) {
    const month = Number(my[1]);
    const year = Number(my[2]);
    const day = lastDayOfMonth(year, month);
    return new Date(year, month - 1, day);
  }

  return null;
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
