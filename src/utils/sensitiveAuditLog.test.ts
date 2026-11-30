import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { MatrixConfigParams, SensitiveAuditEntry } from '../types/erp.ts';
import {
  appendSensitiveAuditLog,
  buildMatrixConfigAuditDetails,
  createSensitiveAuditEntry,
  filterSensitiveAuditLogs,
  MAX_SENSITIVE_AUDIT_LOGS,
} from './sensitiveAuditLog.ts';

describe('sensitiveAuditLog', () => {
  it('crea entradas con valores Antes -> Después, marca ISO y monto opcional redondeado', () => {
    const entry = createSensitiveAuditEntry({
      actionType: 'REVERSO_ABONO_CXC',
      actorName: 'Jesús César',
      actorRole: 'admin',
      summary: 'Reverso de abono CxC (#0042 · Carlos Pérez)',
      details: 'Saldo pendiente: $15.00 -> $45.00',
      amountUsd: 30.004,
      timestamp: '2026-11-30T10:15:00.000Z',
    });

    assert.match(entry.id, /^audit-/);
    assert.equal(entry.actionType, 'REVERSO_ABONO_CXC');
    assert.equal(entry.actorName, 'Jesús César');
    assert.equal(entry.actorRole, 'admin');
    assert.equal(entry.amountUsd, 30);
    assert.equal(entry.details, 'Saldo pendiente: $15.00 -> $45.00');
  });

  it('mantiene el límite FIFO estricto de 400 registros conservando los más recientes', () => {
    let logs: SensitiveAuditEntry[] = [];
    for (let i = 1; i <= MAX_SENSITIVE_AUDIT_LOGS + 25; i++) {
      const entry = createSensitiveAuditEntry({
        id: `audit-${i}`,
        actionType: 'AJUSTE_INVENTARIO',
        actorName: 'Jesús César',
        actorRole: 'admin',
        summary: `Ajuste #${i}`,
        details: `Stock: ${i - 1} -> ${i}`,
        timestamp: new Date(Date.UTC(2026, 10, 1, 0, i, 0)).toISOString(),
      });
      logs = appendSensitiveAuditLog(logs, entry);
    }

    assert.equal(logs.length, MAX_SENSITIVE_AUDIT_LOGS);
    assert.equal(logs[0].id, `audit-${MAX_SENSITIVE_AUDIT_LOGS + 25}`);
    assert.equal(logs[logs.length - 1].id, 'audit-26');
  });

  it('filtra cronológicamente por socio, tipo de acción y búsqueda libre', () => {
    const sampleLogs: SensitiveAuditEntry[] = [
      createSensitiveAuditEntry({
        id: 'a-old',
        timestamp: '2026-11-28T09:00:00.000Z',
        actionType: 'ARQUEO_CAJA',
        actorName: 'Jesús César',
        actorRole: 'admin',
        summary: 'Arqueo de caja con ajuste (Faltante $5.00)',
        details: 'Caja sistema: $320.00 -> Caja física: $315.00',
        amountUsd: 5,
      }),
      createSensitiveAuditEntry({
        id: 'a-mid',
        timestamp: '2026-11-29T14:30:00.000Z',
        actionType: 'EDICION_BLOQUE_MODELO',
        actorName: 'Josué Ojeda',
        actorRole: 'partner',
        summary: 'Edición en bloque: Real Madrid Local 26/27',
        details: 'PVP: $30.00 -> $32.00',
        amountUsd: 32,
      }),
      createSensitiveAuditEntry({
        id: 'a-new',
        timestamp: '2026-11-30T11:00:00.000Z',
        actionType: 'VENTA_BAJO_MARGEN',
        actorName: 'Gabriel Guevara',
        actorRole: 'partner',
        summary: 'Venta con bajo margen (#0088 · Cliente VIP)',
        details: 'Margen: 9.5% (Costo $18.10 -> Venta $20.00)',
        amountUsd: 20,
      }),
    ];

    const allOrdered = filterSensitiveAuditLogs(sampleLogs, {
      actorName: 'Todos',
      actionType: 'Todas',
    });
    assert.deepEqual(
      allOrdered.map((e) => e.id),
      ['a-new', 'a-mid', 'a-old'],
    );

    const byPartner = filterSensitiveAuditLogs(sampleLogs, {
      actorName: 'Josué Ojeda',
    });
    assert.deepEqual(
      byPartner.map((e) => e.id),
      ['a-mid'],
    );

    const byAction = filterSensitiveAuditLogs(sampleLogs, {
      actionType: 'ARQUEO_CAJA',
    });
    assert.deepEqual(
      byAction.map((e) => e.id),
      ['a-old'],
    );

    const bySearch = filterSensitiveAuditLogs(sampleLogs, {
      search: 'real madrid',
    });
    assert.deepEqual(
      bySearch.map((e) => e.id),
      ['a-mid'],
    );
  });

  it('detecta diferencias exactas en parámetros de la Matriz de 4 Capas', () => {
    const base: MatrixConfigParams = {
      commissionPct: 4,
      operatingFundPct: 10,
      growthReinvestmentPct: 80,
      dividendsPct: 20,
      partnerSharesPct: { Jesús: 53.65, Josué: 40.43, Gabriel: 5.92 },
      vitalReserveMinUsd: 150,
      airRotationSharePct: 50,
      maritimeGoalUsd: 1500,
    };

    assert.equal(buildMatrixConfigAuditDetails(base, { ...base }), null);

    const changed = buildMatrixConfigAuditDetails(base, {
      ...base,
      commissionPct: 5,
      vitalReserveMinUsd: 200,
    });
    assert.ok(changed !== null);
    assert.match(changed, /Comisión: 4% -> 5%/);
    assert.match(changed, /Mínimo Vital: \$150\.00 -> \$200\.00/);
  });
});
