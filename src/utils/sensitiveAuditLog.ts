import type {
  MatrixConfigParams,
  SensitiveAuditActionType,
  SensitiveAuditEntry,
} from '../types/erp';

export const MAX_SENSITIVE_AUDIT_LOGS = 400;

export const SENSITIVE_AUDIT_PARTNER_OPTIONS = [
  'Todos',
  'Jesús César',
  'Josué Ojeda',
  'Gabriel Guevara',
] as const;

export type SensitiveAuditSeverity = 'red' | 'amber' | 'blue';

export interface SensitiveAuditActionMeta {
  type: SensitiveAuditActionType;
  label: string;
  severity: SensitiveAuditSeverity;
}

export const SENSITIVE_AUDIT_ACTION_META: Record<
  SensitiveAuditActionType,
  SensitiveAuditActionMeta
> = {
  REVERSO_ABONO_CXC: {
    type: 'REVERSO_ABONO_CXC',
    label: 'Reverso CxC',
    severity: 'red',
  },
  VENTA_BAJO_MARGEN: {
    type: 'VENTA_BAJO_MARGEN',
    label: 'Bajo Margen',
    severity: 'red',
  },
  AJUSTE_INVENTARIO: {
    type: 'AJUSTE_INVENTARIO',
    label: 'Ajuste Stock',
    severity: 'amber',
  },
  ARQUEO_CAJA: {
    type: 'ARQUEO_CAJA',
    label: 'Arqueo de Caja',
    severity: 'amber',
  },
  DEVOLUCION_PRESTAMO_CAPITAL: {
    type: 'DEVOLUCION_PRESTAMO_CAPITAL',
    label: 'Devolución Capital',
    severity: 'amber',
  },
  EDICION_BLOQUE_MODELO: {
    type: 'EDICION_BLOQUE_MODELO',
    label: 'Edición en Bloque',
    severity: 'blue',
  },
  GESTION_USUARIO_CONFIG: {
    type: 'GESTION_USUARIO_CONFIG',
    label: 'Usuarios / Config',
    severity: 'blue',
  },
  GESTION_ALMACEN: {
    type: 'GESTION_ALMACEN',
    label: 'Gestión de Almacenes',
    severity: 'amber',
  },
};

export interface CreateSensitiveAuditEntryInput {
  actionType: SensitiveAuditActionType;
  actorName?: string;
  actorRole?: 'admin' | 'partner' | 'system';
  summary: string;
  details: string;
  amountUsd?: number;
  timestamp?: string;
  id?: string;
}

function roundAudit2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function normalizeSearchText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function createSensitiveAuditEntry(
  input: CreateSensitiveAuditEntryInput,
): SensitiveAuditEntry {
  const cleanActorName = input.actorName?.trim() || 'Jesús César';
  const cleanRole: 'admin' | 'partner' | 'system' =
    input.actorRole ?? 'admin';
  const cleanSummary = input.summary.replace(/\s+/g, ' ').trim();
  const cleanDetails = input.details.replace(/\s+/g, ' ').trim();
  const cleanTimestamp = input.timestamp?.trim() || new Date().toISOString();
  const cleanId =
    input.id?.trim() ||
    `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const entry: SensitiveAuditEntry = {
    id: cleanId,
    timestamp: cleanTimestamp,
    actionType: input.actionType,
    actorName: cleanActorName,
    actorRole: cleanRole,
    summary: cleanSummary,
    details: cleanDetails,
  };

  if (typeof input.amountUsd === 'number' && Number.isFinite(input.amountUsd)) {
    entry.amountUsd = roundAudit2(input.amountUsd);
  }

  return entry;
}

export function appendSensitiveAuditLog(
  existingLogs: SensitiveAuditEntry[] | undefined,
  newEntry: SensitiveAuditEntry,
  maxEntries: number = MAX_SENSITIVE_AUDIT_LOGS,
): SensitiveAuditEntry[] {
  const safeLimit = Math.max(1, Math.floor(maxEntries));
  const current = Array.isArray(existingLogs) ? existingLogs : [];
  return [newEntry, ...current].slice(0, safeLimit);
}

export interface SensitiveAuditFilterParams {
  actorName?: string;
  actionType?: 'Todas' | SensitiveAuditActionType;
  search?: string;
}

export function filterSensitiveAuditLogs(
  logs: SensitiveAuditEntry[] | undefined,
  filters: SensitiveAuditFilterParams = {},
): SensitiveAuditEntry[] {
  const list = Array.isArray(logs) ? [...logs] : [];
  list.sort((a, b) => {
    const tA = Date.parse(a.timestamp);
    const tB = Date.parse(b.timestamp);
    if (Number.isFinite(tA) && Number.isFinite(tB) && tA !== tB) {
      return tB - tA;
    }
    return b.timestamp.localeCompare(a.timestamp);
  });

  const actorFilter = filters.actorName?.trim() ?? 'Todos';
  const normActorFilter = normalizeSearchText(actorFilter);
  const filterByActor =
    actorFilter !== '' && normActorFilter !== 'todos';

  const actionFilter = filters.actionType ?? 'Todas';
  const filterByAction = actionFilter !== 'Todas';

  const searchQuery = normalizeSearchText(filters.search ?? '');

  return list.filter((entry) => {
    if (filterByActor) {
      const entryActorNorm = normalizeSearchText(entry.actorName);
      const firstToken = normActorFilter.split(/\s+/)[0] ?? '';
      const matchesActor =
        entryActorNorm === normActorFilter ||
        (firstToken.length > 0 && entryActorNorm === firstToken);
      if (!matchesActor) return false;
    }

    if (filterByAction && entry.actionType !== actionFilter) {
      return false;
    }

    if (searchQuery) {
      const actionLabel =
        SENSITIVE_AUDIT_ACTION_META[entry.actionType]?.label ??
        entry.actionType;
      const amountStr =
        typeof entry.amountUsd === 'number' ? entry.amountUsd.toFixed(2) : '';
      const haystack = normalizeSearchText(
        `${entry.summary} ${entry.details} ${entry.actorName} ${actionLabel} ${amountStr}`,
      );
      if (!haystack.includes(searchQuery)) return false;
    }

    return true;
  });
}

export function buildMatrixConfigAuditDetails(
  prev: MatrixConfigParams,
  next: MatrixConfigParams,
): string | null {
  const diffs: string[] = [];

  const checkPct = (label: string, before: number, after: number) => {
    const b = roundAudit2(before);
    const a = roundAudit2(after);
    if (Math.abs(b - a) > 0.001) {
      diffs.push(`${label}: ${b}% -> ${a}%`);
    }
  };

  const checkUsd = (label: string, before: number, after: number) => {
    const b = roundAudit2(before);
    const a = roundAudit2(after);
    if (Math.abs(b - a) > 0.001) {
      diffs.push(`${label}: $${b.toFixed(2)} -> $${a.toFixed(2)}`);
    }
  };

  checkPct('Comisión', prev.commissionPct, next.commissionPct);
  checkPct('Fondo Operativo', prev.operatingFundPct, next.operatingFundPct);
  checkPct(
    'Reinversión',
    prev.growthReinvestmentPct,
    next.growthReinvestmentPct,
  );
  checkPct('Dividendos', prev.dividendsPct, next.dividendsPct);
  checkPct(
    'Socio Jesús',
    prev.partnerSharesPct.Jesús,
    next.partnerSharesPct.Jesús,
  );
  checkPct(
    'Socio Josué',
    prev.partnerSharesPct.Josué,
    next.partnerSharesPct.Josué,
  );
  checkPct(
    'Socio Gabriel',
    prev.partnerSharesPct.Gabriel,
    next.partnerSharesPct.Gabriel,
  );
  checkUsd(
    'Mínimo Vital',
    prev.vitalReserveMinUsd ?? 150,
    next.vitalReserveMinUsd ?? 150,
  );
  checkPct(
    '% Aéreo',
    prev.airRotationSharePct ?? 50,
    next.airRotationSharePct ?? 50,
  );
  checkUsd(
    'Meta Marítimo',
    prev.maritimeGoalUsd ?? 1500,
    next.maritimeGoalUsd ?? 1500,
  );

  return diffs.length > 0 ? diffs.join(' · ') : null;
}

export function formatSensitiveAuditTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('es-VE', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}
