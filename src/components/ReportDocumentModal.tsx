import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import type { AppState, BrandIdentityConfig } from '../types/erp';
import {
  DEFAULT_GENERAL_CONFIG,
  formatUSD,
  formatVES,
} from '../utils/finance';
import { convertGoogleDriveUrlToDirect } from '../utils/publicCatalog';
import { downloadJpgDataUrl, X4SPORT_LOGO_SRC } from '../utils/receiptJpg';
import {
  buildReportExcelSheetData,
  type ReportFilters,
  type ReportSummaryTotals,
  type ReportType,
} from '../utils/reports';

interface ReportDocumentModalProps {
  isOpen: boolean;
  reportType: ReportType;
  reportTitle: string;
  reportDescription: string;
  state: AppState;
  filters: ReportFilters;
  applicableFilters: (keyof ReportFilters)[];
  totals: ReportSummaryTotals;
  totalUnitsLabel: string;
  totalUsdLabel: string;
  currentUserName?: string;
  brandIdentity?: BrandIdentityConfig;
  onExportExcel: () => void;
  onClose: () => void;
}

const REPORT_JPG_QUALITY = 0.9;

function formatCellValue(header: string, raw: string | number, isTotals = false): string {
  if (raw === '' || raw === null || raw === undefined) {
    return isTotals ? '' : '—';
  }
  if (typeof raw === 'number') {
    const h = header.toLowerCase();
    if (h.includes('(bs)')) {
      return `Bs ${raw.toLocaleString('es-VE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    }
    if (
      h.includes('usdt') ||
      h.includes('precio') ||
      h.includes('costo') ||
      h.includes('flete') ||
      h.includes('total') && !h.includes('disponible') && !h.includes('unidades') ||
      h.includes('saldo') ||
      h.includes('caja') ||
      h.includes('valor') ||
      h.includes('diferencia')
    ) {
      return formatUSD(raw);
    }
    if (h.includes('tasa')) {
      return raw > 0 ? raw.toFixed(2) : 'N/D';
    }
    return String(raw);
  }
  return String(raw);
}

function isNumericHeader(header: string): boolean {
  const h = header.toLowerCase();
  return (
    h.includes('usdt') ||
    h.includes('(bs)') ||
    h.includes('precio') ||
    h.includes('costo') ||
    h.includes('flete') ||
    h.includes('cantidad') ||
    h.includes('cant.') ||
    h.includes('uds') ||
    h.includes('unidades') ||
    h.includes('stock') ||
    h.includes('variación') ||
    h.includes('saldo') ||
    h.includes('caja') ||
    h.includes('valor') ||
    h.includes('diferencia') ||
    h.includes('tasa') ||
    h.includes('compras (#)') ||
    h.includes('filas') ||
    h.includes('skus') ||
    h === 's' ||
    h === 'm' ||
    h === 'l' ||
    h === 'xl' ||
    h === 'xxl' ||
    h === 'total disponible'
  );
}

function buildActiveFilterSummary(
  filters: ReportFilters,
  applicable: (keyof ReportFilters)[],
): string {
  const parts: string[] = [];
  if (applicable.includes('dateFrom') && filters.dateFrom) {
    parts.push(`Desde: ${filters.dateFrom}`);
  }
  if (applicable.includes('dateTo') && filters.dateTo) {
    parts.push(`Hasta: ${filters.dateTo}`);
  }
  if (applicable.includes('search') && filters.search.trim()) {
    parts.push(`Búsqueda: "${filters.search.trim()}"`);
  }
  if (applicable.includes('size') && filters.size !== 'ALL') {
    parts.push(`Talla: ${filters.size}`);
  }
  if (applicable.includes('version') && filters.version !== 'ALL') {
    parts.push(`Versión: ${filters.version}`);
  }
  if (applicable.includes('customer') && filters.customer.trim()) {
    parts.push(`Cliente: ${filters.customer.trim()}`);
  }
  if (applicable.includes('city') && filters.city.trim()) {
    parts.push(`Ciudad: ${filters.city.trim()}`);
  }
  if (applicable.includes('seller') && filters.seller !== 'ALL') {
    parts.push(`Vendedor: ${filters.seller}`);
  }
  if (applicable.includes('paymentCondition') && filters.paymentCondition !== 'ALL') {
    parts.push(`Condición: ${filters.paymentCondition}`);
  }
  if (applicable.includes('shippingType') && filters.shippingType !== 'ALL') {
    parts.push(`Importación: ${filters.shippingType}`);
  }
  if (
    (applicable.includes('amountMin') && filters.amountMin.trim()) ||
    (applicable.includes('amountMax') && filters.amountMax.trim())
  ) {
    const min = filters.amountMin.trim() || '0';
    const max = filters.amountMax.trim() || '∞';
    parts.push(`Monto: $${min} - $${max}`);
  }

  return parts.length > 0
    ? parts.join(' · ')
    : 'Todos los registros vigentes (Sin filtros restrictivos)';
}

export function ReportDocumentModal({
  isOpen,
  reportType,
  reportTitle,
  reportDescription,
  state,
  filters,
  applicableFilters,
  totals,
  totalUnitsLabel,
  totalUsdLabel,
  currentUserName,
  brandIdentity,
  onExportExcel,
  onClose,
}: ReportDocumentModalProps) {
  const docRef = useRef<HTMLDivElement | null>(null);
  const [isExportingJpg, setIsExportingJpg] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);

  const brand = brandIdentity ?? DEFAULT_GENERAL_CONFIG.brandIdentity;
  const resolvedLogoSrc = useMemo(() => {
    const raw = brand.logoUrl?.trim();
    return raw ? convertGoogleDriveUrlToDirect(raw) : X4SPORT_LOGO_SRC;
  }, [brand.logoUrl]);

  useEffect(() => {
    if (!isOpen) return;
    setLogoFailed(false);
    setExportError(null);
    document.body.classList.add('erp-report-modal-open');

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.classList.remove('erp-report-modal-open');
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const sheetPayload = useMemo(
    () => buildReportExcelSheetData(reportType, state, filters),
    [reportType, state, filters],
  );

  const issuedAtDisplay = useMemo(
    () =>
      new Date().toLocaleString('es-VE', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [isOpen, reportType, filters],
  );

  const filterSummary = useMemo(
    () => buildActiveFilterSummary(filters, applicableFilters),
    [filters, applicableFilters],
  );

  if (!isOpen) return null;

  const storeName = brand.storeName?.trim() || 'X4SPORT';
  const storeSubtitle = brand.storeSubtitle?.trim() || 'INDUMENTARIA DEPORTIVA';
  const storeLocation =
    brand.storeLocation?.trim() || 'Guacara, Edo. Carabobo · Venezuela';
  const generatedBy = currentUserName?.trim() || 'Admin';
  const bcvRate = Number(state.exchangeRates?.bcv ?? 0);
  const usdtRate = Number(state.exchangeRates?.usdt ?? 0);
  const todayCompact = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const documentCode = `REP-${reportType.toUpperCase().slice(0, 5)}-${todayCompact}`;
  const jpgFilename = `X4SPORT_Documento_${reportType}_${new Date().toISOString().slice(0, 10)}.jpg`;

  const handleDownloadJpg = async () => {
    if (isExportingJpg) return;
    setIsExportingJpg(true);
    setExportError(null);
    try {
      if (!docRef.current) {
        throw new Error('No se encontró el lienzo del documento.');
      }
      const html2canvas = (await import('html2canvas')).default;
      const canvas = await html2canvas(docRef.current, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
        onclone: (clonedDoc) => {
          clonedDoc
            .querySelectorAll('style, link[rel="stylesheet"]')
            .forEach((node) => node.remove());
        },
      });
      const dataUrl = canvas.toDataURL('image/jpeg', REPORT_JPG_QUALITY);
      downloadJpgDataUrl(dataUrl, jpgFilename);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? `No se pudo generar la imagen .JPG: ${err.message}`
          : 'No se pudo generar la imagen .JPG del reporte.',
      );
    } finally {
      setIsExportingJpg(false);
    }
  };

  const handlePrint = () => {
    setExportError(null);
    window.print();
  };

  const modalContent = (
    <div
      id="report-document-print-portal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-document-modal-title"
      data-testid="report-document-modal"
      className="erp-admin-shell fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="report-modal-shell flex max-h-[95vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#0D1526] shadow-2xl">
        {/* Barra superior de control (no se imprime) */}
        <div className="no-print flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-500/35 bg-blue-500/15 text-blue-400">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="report-document-modal-title"
                className="font-display text-sm sm:text-base font-bold text-white truncate"
              >
                Visor de Documento Oficial · {reportTitle}
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {sheetPayload.rows.length} registro{sheetPayload.rows.length === 1 ? '' : 's'} auditado{sheetPayload.rows.length === 1 ? '' : 's'} · Listo para .JPG, Excel o Impresión / PDF
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar visor de documento"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-700 bg-[#080E1C] p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Lienzo con scroll horizontal en móvil y papel blanco oficial */}
        <div className="report-modal-scroll flex-1 overflow-auto bg-[#060B16] p-3 sm:p-5">
          <div className="mx-auto w-fit min-w-full flex justify-center">
            {/* Documento oficial con 100% estilos inline hex para captura html2canvas e impresión */}
            <div
              id="report-document-capture"
              ref={docRef}
              data-testid="report-document-sheet"
              style={{
                width: '920px',
                minWidth: '920px',
                maxWidth: '920px',
                boxSizing: 'border-box',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                fontFamily:
                  'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
                borderRadius: '12px',
                border: '1px solid #cbd5e1',
                padding: '28px',
                lineHeight: 1.4,
              }}
            >
              {/* Membrete oficial X4SPORT ERP */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                  paddingBottom: '16px',
                  borderBottom: '3px solid #0284c7',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
                  {!logoFailed ? (
                    <img
                      src={resolvedLogoSrc}
                      alt={storeName}
                      crossOrigin="anonymous"
                      onError={(e) => {
                        const imgEl = e.currentTarget;
                        if (
                          imgEl.src &&
                          !imgEl.src.endsWith(X4SPORT_LOGO_SRC) &&
                          resolvedLogoSrc !== X4SPORT_LOGO_SRC
                        ) {
                          imgEl.src = X4SPORT_LOGO_SRC;
                        } else {
                          setLogoFailed(true);
                        }
                      }}
                      style={{
                        width: '60px',
                        height: '60px',
                        borderRadius: '12px',
                        objectFit: 'cover',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#ffffff',
                        flexShrink: 0,
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: '60px',
                        height: '60px',
                        borderRadius: '12px',
                        backgroundColor: '#0f172a',
                        color: '#38bdf8',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 800,
                        fontSize: '20px',
                        flexShrink: 0,
                      }}
                    >
                      {storeName.slice(0, 2).toUpperCase() || 'X4'}
                    </div>
                  )}

                  <div>
                    <div
                      style={{
                        fontSize: '22px',
                        fontWeight: 800,
                        color: '#0f172a',
                        letterSpacing: '-0.02em',
                      }}
                    >
                      {storeName} ERP
                    </div>
                    <div
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#0284c7',
                        letterSpacing: '0.05em',
                        marginTop: '1px',
                      }}
                    >
                      {storeSubtitle} · REPORTE OFICIAL AUDITADO
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                      {storeLocation}
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    backgroundColor: '#f8fafc',
                    border: '1.5px solid #cbd5e1',
                    borderRadius: '10px',
                    padding: '10px 14px',
                    textAlign: 'right',
                    flexShrink: 0,
                  }}
                >
                  <div
                    style={{
                      fontSize: '9px',
                      fontWeight: 800,
                      color: '#0284c7',
                      textTransform: 'uppercase',
                      letterSpacing: '0.06em',
                    }}
                  >
                    DOCUMENTO OFICIAL
                  </div>
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: 800,
                      color: '#0f172a',
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      marginTop: '2px',
                    }}
                  >
                    {documentCode}
                  </div>
                  <div style={{ fontSize: '10px', color: '#475569', marginTop: '2px' }}>
                    Emitido: {issuedAtDisplay}
                  </div>
                </div>
              </div>

              {/* Título exacto del reporte */}
              <div
                style={{
                  marginTop: '16px',
                  backgroundColor: '#0f172a',
                  color: '#ffffff',
                  borderRadius: '10px',
                  padding: '12px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  borderBottom: '3px solid #38bdf8',
                }}
              >
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 800, letterSpacing: '0.02em' }}>
                    REPORTE OFICIAL DE {reportTitle.toUpperCase()}
                  </div>
                  <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '2px' }}>
                    {reportDescription}
                  </div>
                </div>
                <div
                  style={{
                    backgroundColor: '#1e293b',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    padding: '6px 10px',
                    textAlign: 'right',
                    flexShrink: 0,
                  }}
                >
                  <div style={{ fontSize: '9px', color: '#94a3b8', fontWeight: 700 }}>
                    GENERADO POR
                  </div>
                  <div style={{ fontSize: '12px', color: '#ffffff', fontWeight: 800 }}>
                    {generatedBy}
                  </div>
                </div>
              </div>

              {/* Metadatos de auditoría, filtros y tasas */}
              <div
                style={{
                  marginTop: '12px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '10px 14px',
                  fontSize: '11px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                  <div>
                    <span style={{ color: '#64748b', fontWeight: 700 }}>Período y Filtros: </span>
                    <span style={{ color: '#0f172a', fontWeight: 600 }}>{filterSummary}</span>
                  </div>
                  <div
                    style={{
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      fontWeight: 700,
                      color: '#0369a1',
                    }}
                  >
                    Tasa BCV: {bcvRate > 0 ? `Bs ${bcvRate.toFixed(2)}` : 'N/D'} · Tasa USDT:{' '}
                    {usdtRate > 0 ? `Bs ${usdtRate.toFixed(2)}` : 'N/D'}
                  </div>
                </div>
              </div>

              {/* Tarjetas de resumen ejecutivo */}
              <div
                style={{
                  marginTop: '14px',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: '12px',
                }}
              >
                <div
                  style={{
                    backgroundColor: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    borderRadius: '10px',
                    padding: '10px 14px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      color: '#64748b',
                      textTransform: 'uppercase',
                    }}
                  >
                    Registros Filtrados
                  </div>
                  <div
                    style={{
                      fontSize: '20px',
                      fontWeight: 800,
                      color: '#0f172a',
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      marginTop: '3px',
                    }}
                  >
                    {totals.filteredCount}
                  </div>
                </div>

                <div
                  style={{
                    backgroundColor: '#eff6ff',
                    border: '1px solid #93c5fd',
                    borderRadius: '10px',
                    padding: '10px 14px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      color: '#0369a1',
                      textTransform: 'uppercase',
                    }}
                  >
                    {totalUnitsLabel}
                  </div>
                  <div
                    style={{
                      fontSize: '20px',
                      fontWeight: 800,
                      color: '#1d4ed8',
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      marginTop: '3px',
                    }}
                  >
                    {totals.totalUnits} uds
                  </div>
                  {totals.extraNote && (
                    <div style={{ fontSize: '10px', color: '#1e40af', marginTop: '2px' }}>
                      {totals.extraNote}
                    </div>
                  )}
                </div>

                <div
                  style={{
                    backgroundColor: '#ecfdf5',
                    border: '1px solid #6ee7b7',
                    borderRadius: '10px',
                    padding: '10px 14px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      color: '#047857',
                      textTransform: 'uppercase',
                    }}
                  >
                    {totalUsdLabel}
                  </div>
                  <div
                    style={{
                      fontSize: '20px',
                      fontWeight: 800,
                      color: '#047857',
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      marginTop: '3px',
                    }}
                  >
                    {formatUSD(totals.totalUsd)} USDT
                  </div>
                  {bcvRate > 0 && totals.totalUsd !== 0 && (
                    <div
                      style={{
                        fontSize: '10px',
                        color: '#065f46',
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        marginTop: '2px',
                      }}
                    >
                      Ref. {formatVES(Math.abs(totals.totalUsd) * bcvRate)} BCV
                    </div>
                  )}
                </div>
              </div>

              {/* Tabla completa auditada */}
              <div
                style={{
                  marginTop: '16px',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  overflow: 'hidden',
                }}
              >
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: '10px',
                    textAlign: 'left',
                  }}
                >
                  <thead>
                    <tr style={{ backgroundColor: '#0f172a', color: '#ffffff' }}>
                      {sheetPayload.headers.map((header, hIdx) => (
                        <th
                          key={`${header}-${hIdx}`}
                          style={{
                            padding: '8px 7px',
                            fontWeight: 800,
                            fontSize: '9px',
                            textTransform: 'uppercase',
                            letterSpacing: '0.03em',
                            textAlign: isNumericHeader(header) ? 'right' : 'left',
                            borderBottom: '2px solid #38bdf8',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sheetPayload.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={sheetPayload.headers.length}
                          style={{
                            padding: '24px 12px',
                            textAlign: 'center',
                            color: '#64748b',
                            fontSize: '11px',
                          }}
                        >
                          No hay registros visibles para la combinación de filtros actual.
                        </td>
                      </tr>
                    ) : (
                      sheetPayload.rows.map((row, rIdx) => (
                        <tr
                          key={`doc-row-${rIdx}`}
                          style={{
                            backgroundColor: rIdx % 2 === 0 ? '#ffffff' : '#f8fafc',
                            borderTop: rIdx === 0 ? 'none' : '1px solid #e2e8f0',
                          }}
                        >
                          {row.map((cell, cIdx) => {
                            const header = sheetPayload.headers[cIdx] ?? '';
                            const numeric = isNumericHeader(header);
                            return (
                              <td
                                key={`doc-cell-${rIdx}-${cIdx}`}
                                style={{
                                  padding: '6px 7px',
                                  color: '#0f172a',
                                  fontWeight: cIdx === 0 || numeric ? 600 : 500,
                                  textAlign: numeric ? 'right' : 'left',
                                  fontFamily: numeric
                                    ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
                                    : 'inherit',
                                  verticalAlign: 'top',
                                  wordBreak: 'break-word',
                                }}
                              >
                                {formatCellValue(header, cell)}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                  {sheetPayload.rows.length > 0 && (
                    <tfoot>
                      <tr
                        style={{
                          backgroundColor: '#e0f2fe',
                          borderTop: '2px solid #0284c7',
                        }}
                      >
                        {sheetPayload.totalsRow.map((cell, cIdx) => {
                          const header = sheetPayload.headers[cIdx] ?? '';
                          const numeric = isNumericHeader(header);
                          return (
                            <td
                              key={`doc-total-${cIdx}`}
                              style={{
                                padding: '8px 7px',
                                color: '#0f172a',
                                fontWeight: 800,
                                fontSize: '10px',
                                textAlign: numeric ? 'right' : 'left',
                                fontFamily: numeric
                                  ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
                                  : 'inherit',
                              }}
                            >
                              {formatCellValue(header, cell, true)}
                            </td>
                          );
                        })}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>

              {/* Pie oficial del documento */}
              <div
                style={{
                  marginTop: '16px',
                  paddingTop: '12px',
                  borderTop: '1px solid #cbd5e1',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                  fontSize: '10px',
                  color: '#475569',
                }}
              >
                <span style={{ fontWeight: 700, color: '#0f172a' }}>
                  Documento Oficial Auditado · {storeName} ERP
                </span>
                <span>
                  Generado por {generatedBy} · {issuedAtDisplay}
                </span>
              </div>
            </div>
          </div>
        </div>

        {exportError && (
          <div className="no-print border-t border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-300">
            {exportError}
          </div>
        )}

        {/* Barra de acciones directas (no se imprime) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-lg border border-slate-700 bg-[#080E1C] px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
          >
            Cerrar
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="btn-report-doc-print"
              onClick={handlePrint}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-600 bg-[#080E1C] px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
              Imprimir / PDF
            </button>

            <button
              type="button"
              data-testid="btn-report-doc-excel"
              onClick={onExportExcel}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
              Exportar Excel (.xlsx)
            </button>

            <button
              type="button"
              data-testid="btn-report-doc-jpg"
              disabled={isExportingJpg}
              onClick={() => void handleDownloadJpg()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#38bdf8] px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-300 disabled:opacity-60"
            >
              {isExportingJpg ? (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              {isExportingJpg ? 'Generando .JPG...' : 'Descargar Imagen (.JPG)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') {
    return modalContent;
  }
  return createPortal(modalContent, document.body);
}
