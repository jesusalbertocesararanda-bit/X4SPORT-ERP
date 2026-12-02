import assert from 'node:assert/strict';
import test from 'node:test';
import {
  askErpGuideAssistant,
  buildInitialGreeting,
  clampBubblePosition,
  computeAdaptiveChatWindowRect,
  ERP_GUIDE_QUICK_CHIPS,
  formatGuideOfflineStatusLabel,
  getGuideBubbleEnabled,
  getGuideChatStorageKey,
  GUIDE_BUBBLE_POS_STORAGE_KEY,
  GUIDE_BUBBLE_SIZE,
  GUIDE_BUBBLE_STORAGE_KEY,
  GUIDE_INACTIVITY_TIMEOUT_MS,
  GUIDE_REQUEST_TIMEOUT_MS,
  GUIDE_VIEWPORT_MARGIN,
  isGuideSessionExpired,
  isOutOfErpScopeQuery,
  loadGuideBubblePosition,
  loadGuideChatSession,
  parseGuideBoldSegments,
  resolveErpGuideLocalQuery,
  resolveRestingBubbleCoords,
  saveGuideBubblePosition,
  saveGuideChatSession,
  setGuideBubbleEnabled,
  snapBubbleToEdge,
  type GuideApiRequestPayload,
  type StorageLike,
} from './erpGuideAssistant.ts';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem(key) {
      return store.get(key) ?? null;
    },
    setItem(key, value) {
      store.set(key, value);
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

test('exact routes and literal button names for key ERP queries', () => {
  const cxcPartnerReply = resolveErpGuideLocalQuery({
    question: '¿Dónde elimino un abono CxC?',
    userName: 'Josué Ojeda',
    userRole: 'partner',
  });
  assert.match(cxcPartnerReply, /Ventas > Cuentas por Cobrar \(CxC\)/);
  assert.match(cxcPartnerReply, /Historial de abonos/);
  assert.match(cxcPartnerReply, /papelera/i);
  assert.match(cxcPartnerReply, /Jesús César/i);
  assert.match(cxcPartnerReply, /Aceptar/);

  const transitReply = resolveErpGuideLocalQuery({
    question: '¿Cómo recibo un pedido en tránsito?',
    userName: 'Jesús César',
    userRole: 'admin',
  });
  assert.match(transitReply, /Compras > Pedidos en Tránsito e Historial/);
  assert.match(transitReply, /Recibido/);
  assert.match(transitReply, /Confirmar Recepción/);
  assert.match(transitReply, /Costo Fábrica \* \(1 \+ Flete \/ Mercancía\)/);

  const emailReply = resolveErpGuideLocalQuery({
    question: '¿Cómo edito el correo de un socio?',
    userName: 'Jesús César',
    userRole: 'admin',
  });
  assert.match(emailReply, /Configuración > Usuarios y Seguridad/);
  assert.match(emailReply, /Editar Correo/);

  const supplierExcelReply = resolveErpGuideLocalQuery({
    question: '¿Dónde descargo la lista para el proveedor en Excel?',
    userName: 'Gabriel Guevara',
    userRole: 'partner',
  });
  assert.match(supplierExcelReply, /Inventario > Reposición y Pedidos/);
  assert.match(supplierExcelReply, /Descargar Lista Proveedor \(\.xlsx\)/);

  const matrixReply = resolveErpGuideLocalQuery({
    question: '¿Cómo funciona la Matriz de 4 Capas?',
    userName: 'Josué Ojeda',
    userRole: 'partner',
  });
  assert.match(matrixReply, /Finanzas > Matriz de 4 Capas/);
  assert.match(matrixReply, /53\.65%/);
  assert.match(matrixReply, /80%/);
});

test('politely rejects out-of-scope queries in offline mode and keeps quick chips & new topics in scope', () => {
  assert.equal(isOutOfErpScopeQuery('¿Cuál es el clima hoy en Caracas?'), true);
  assert.equal(isOutOfErpScopeQuery('Dame una receta de pizza casera'), true);
  assert.equal(isOutOfErpScopeQuery('Dame una receta de pasta'), true);
  assert.equal(isOutOfErpScopeQuery('¿Cómo comparto el catálogo por WhatsApp?'), false);
  assert.equal(isOutOfErpScopeQuery('Qué tan rápido es el sistema'), false);
  assert.equal(isOutOfErpScopeQuery('¿Cómo funciona la promo de 3 Player?'), false);
  assert.equal(isOutOfErpScopeQuery('¿Cómo veo el JPG de un movimiento?'), false);

  for (const chip of ERP_GUIDE_QUICK_CHIPS) {
    assert.equal(isOutOfErpScopeQuery(chip), false);
  }

  const outOfScopeReply = resolveErpGuideLocalQuery({
    question: 'Dame una receta de pasta',
    userName: 'Jesús César',
    userRole: 'admin',
  });
  assert.match(outOfScopeReply, /exclusivo para el uso de \*\*X4SPORT ERP\*\*/i);
  assert.match(outOfScopeReply, /no respondo consultas fuera del sistema/i);
});

test('hybrid assistant forwards ALL queries including follow-ups to /api/guide-chat (gemini-2.5-flash) with last 8 turns and active context', async () => {
  const capturedPayloads: GuideApiRequestPayload[] = [];

  const history = Array.from({ length: 12 }, (_, idx) => ({
    id: `m-${idx}`,
    role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    text: `Mensaje previo ${idx}`,
    timestamp: 1000 + idx,
  }));

  const result = await askErpGuideAssistant(
    {
      question: '¿y cómo lo desactivo?',
      userName: 'Jesús César',
      userRole: 'admin',
      activeSubModule: 'config-matriz-alertas',
      history,
    },
    {
      apiCaller: async (payload) => {
        capturedPayloads.push(payload);
        return {
          reply:
            'Jesús, puedes desactivar la promo desde Menú > Configuración en el bloque de Matriz y Alertas.',
        };
      },
    },
  );

  assert.equal(result.source, 'gemini');
  assert.match(result.text, /desactivar la promo/i);
  assert.equal(capturedPayloads.length, 1);
  const captured = capturedPayloads[0];
  assert.equal(captured.message, '¿y cómo lo desactivo?');
  assert.equal(captured.userName, 'Jesús César');
  assert.equal(captured.userRole, 'admin');
  assert.match(captured.activeModule, /Configuración/);
  assert.equal(captured.history.length, 8);
  assert.equal(captured.history[0]?.text, 'Mensaje previo 4');
  assert.equal(captured.history[7]?.text, 'Mensaje previo 11');
});

test('hybrid assistant forwards technical speed/architecture queries without client-side pre-filter blocking', async () => {
  let called = false;
  const result = await askErpGuideAssistant(
    {
      question: 'Qué tan rápido es el sistema',
      userName: 'Josué Ojeda',
      userRole: 'partner',
    },
    {
      apiCaller: async (payload) => {
        called = true;
        assert.equal(payload.message, 'Qué tan rápido es el sistema');
        return {
          reply:
            'Corre como PWA local con Cloudflare Workers y transacciones atómicas en Firebase RTDB en milisegundos.',
        };
      },
    },
  );

  assert.equal(called, true);
  assert.equal(result.source, 'gemini');
  assert.match(result.text, /Cloudflare Workers/i);
});

test('hybrid assistant falls back cleanly to conversational local engine when Worker returns fallback or fails', async () => {
  const fallbackResult = await askErpGuideAssistant(
    {
      question: '¿Dónde elimino un abono CxC?',
      userName: 'Jesús César',
      userRole: 'admin',
    },
    {
      apiCaller: async () => ({ fallback: true }),
    },
  );
  assert.equal(fallbackResult.source, 'local');
  assert.match(fallbackResult.text, /Cuentas por Cobrar \(CxC\)/);
  assert.match(fallbackResult.text, /Historial de abonos/);
  // Conversational answer should NOT use the robotic boilerplate template
  assert.equal(/📍 Ruta exacta:/.test(fallbackResult.text), false);

  const networkErrorResult = await askErpGuideAssistant(
    {
      question: '¿Qué no pueden hacer los usuarios no-admin?',
      userName: 'Gabriel Guevara',
      userRole: 'partner',
    },
    {
      apiCaller: async () => {
        throw new Error('Network offline');
      },
    },
  );
  assert.equal(networkErrorResult.source, 'local');
  assert.match(networkErrorResult.text, /eliminar abonos/i);
  assert.match(networkErrorResult.text, /Menú > Configuración/);
  assert.match(networkErrorResult.text, /Cargas Masivas/);
});

test('offline fallback accurately answers architecture/speed, 3+ Player promo, universal JPG documents, quick confirm, and rejects off-topic queries', async () => {
  const speedReply = await askErpGuideAssistant(
    {
      question: 'Qué tan rápido es el sistema',
      userName: 'Jesús César',
      userRole: 'admin',
    },
    { apiCaller: async () => ({ fallback: true }) },
  );
  assert.equal(speedReply.source, 'local');
  assert.match(speedReply.text, /PWA/i);
  assert.match(speedReply.text, /Cloudflare Workers/i);
  assert.match(speedReply.text, /transactErpState/i);
  assert.match(speedReply.text, /WebAuthn/i);
  assert.match(speedReply.text, /150 KB/i);

  const promoReply = await askErpGuideAssistant(
    {
      question: '¿Cómo funciona la promo de 3 Player?',
      userName: 'Josué Ojeda',
      userRole: 'partner',
    },
    { apiCaller: async () => ({ fallback: true }) },
  );
  assert.equal(promoReply.source, 'local');
  assert.match(promoReply.text, /\$15\.00/);
  assert.match(promoReply.text, /2 Player \+ 1 Retro/i);
  assert.match(promoReply.text, /Cobrar Detal Normal/);
  assert.match(promoReply.text, /Piso de Margen FIFO/i);

  const jpgReply = await askErpGuideAssistant(
    {
      question: '¿Cómo veo el JPG de un movimiento?',
      userName: 'Gabriel Guevara',
      userRole: 'partner',
    },
    { apiCaller: async () => ({ fallback: true }) },
  );
  assert.equal(jpgReply.source, 'local');
  assert.match(jpgReply.text, /Movimientos/);
  assert.match(jpgReply.text, /Reportes/);
  assert.match(jpgReply.text, /Ver Documento/);
  assert.match(jpgReply.text, /Registrado por:/);

  const confirmReply = resolveErpGuideLocalQuery({
    question: '¿Cómo funciona la confirmación rápida con Enter y Esc?',
    userName: 'Jesús César',
    userRole: 'admin',
  });
  assert.match(confirmReply, /Enter/);
  assert.match(confirmReply, /Esc/);
  assert.match(confirmReply, /80 ms/);

  const pastaReply = await askErpGuideAssistant(
    {
      question: 'Dame una receta de pasta',
      userName: 'Jesús César',
      userRole: 'admin',
    },
    { apiCaller: async () => ({ fallback: true }) },
  );
  assert.equal(pastaReply.source, 'local');
  assert.match(pastaReply.text, /no respondo consultas fuera del sistema/i);
});

test('parseGuideBoldSegments parses **bold** spans cleanly without raw asterisks', () => {
  const segments = parseGuideBoldSegments(
    'Entra a **Ventas > Registrar Venta** y pulsa **Cobrar Detal Normal**.',
  );
  assert.deepEqual(segments, [
    { text: 'Entra a ', bold: false },
    { text: 'Ventas > Registrar Venta', bold: true },
    { text: ' y pulsa ', bold: false },
    { text: 'Cobrar Detal Normal', bold: true },
    { text: '.', bold: false },
  ]);
  assert.equal(
    segments.some((s) => s.text.includes('**')),
    false,
  );
});

test('local conversational engine handles specific ERP intents naturally', () => {
  const fundZeroReply = resolveErpGuideLocalQuery({
    question: '¿Por qué un fondo queda en $0.00?',
    userName: 'Jesús César',
    userRole: 'admin',
  });
  assert.match(fundZeroReply, /cascada puente/i);
  assert.match(fundZeroReply, /\$0\.00/);

  const saleVsAbnReply = resolveErpGuideLocalQuery({
    question: '¿Cuál es la diferencia entre una venta y un abono CxC?',
    userName: 'Josué Ojeda',
    userRole: 'partner',
  });
  assert.match(saleVsAbnReply, /Contado/i);
  assert.match(saleVsAbnReply, /Crédito/i);
  assert.match(saleVsAbnReply, /Abono CxC/i);
});

test('covers dual Audit module explanation, 3+ Player, 4-Layer Matrix, Transit, and Public Catalog USDT Tasa del día', () => {
  const auditReply = resolveErpGuideLocalQuery({
    question: 'Cómo funciona el módulo completo de auditoría',
    userName: 'Jesús César',
    userRole: 'admin',
  });
  assert.match(auditReply, /Auditoría Física y Conteos/i);
  assert.match(auditReply, /Menú > Inventario > Auditoría y Conteos/);
  assert.match(auditReply, /descruce de tallas/i);
  assert.match(auditReply, /Bitácora de Auditoría de Acciones Sensibles/i);
  assert.match(auditReply, /Menú > Configuración > Bitácora de Auditoría/);
  assert.match(auditReply, /400/);
  assert.match(auditReply, /Antes -> Después/);

  const catalogReply = resolveErpGuideLocalQuery({
    question: '¿Cómo funciona el Catálogo Público y a qué tasa convierte a Bs?',
    userName: 'Josué Ojeda',
    userRole: 'partner',
  });
  assert.match(catalogReply, /\?catalogo=1/);
  assert.match(catalogReply, /3\+ Player/i);
  assert.match(catalogReply, /Tasa USDT/i);
  assert.match(catalogReply, /Tasa del día/i);
  assert.equal(/\bbcv\b/i.test(catalogReply), false);

  const matrixReply = resolveErpGuideLocalQuery({
    question: 'Explícame la Matriz de 4 Capas completa',
    userName: 'Gabriel Guevara',
    userRole: 'partner',
  });
  assert.match(matrixReply, /Capa 1/i);
  assert.match(matrixReply, /100% Costo FIFO|Costo FIFO \(100%\)/i);
  assert.match(matrixReply, /4%/);
  assert.match(matrixReply, /10%/);
  assert.match(matrixReply, /80%/);
  assert.match(matrixReply, /53\.65%/);
  assert.match(matrixReply, /40\.43%/);
  assert.match(matrixReply, /5\.92%/);

  const transitReply = resolveErpGuideLocalQuery({
    question: '¿Cómo funcionan las compras en tránsito y el prorrateo?',
    userName: 'Josué Ojeda',
    userRole: 'partner',
  });
  assert.match(transitReply, /EN TRÁNSITO/);
  assert.match(transitReply, /Aéreo \(?~18d\)?/);
  assert.match(transitReply, /Marítimo \(?~90d\)?/);
  assert.match(transitReply, /Confirmar Recepción/);
  assert.match(transitReply, /Costo Fábrica \* \(1 \+ Flete \/ Mercancía\)/);

  const promoReply = resolveErpGuideLocalQuery({
    question: '¿Cómo funciona la promo de 3 Player y el margen?',
    userName: 'Josué Ojeda',
    userRole: 'partner',
  });
  assert.match(promoReply, /3\+ franelas Player = \$15\.00/i);
  assert.match(promoReply, /Cobrar Detal Normal/);
  assert.match(promoReply, /Piso de Margen FIFO/i);

  const openErpMapReply = resolveErpGuideLocalQuery({
    question: 'Oriéntame sobre los módulos del sistema',
    userName: 'Gabriel Guevara',
    userRole: 'partner',
    activeSubModule: 'dashboard',
  });
  assert.match(openErpMapReply, /Ventas y CxC/i);
  assert.match(openErpMapReply, /Compras y Tránsito/i);
  assert.match(openErpMapReply, /Inventario, Reposición y Auditoría/i);
  assert.match(openErpMapReply, /Finanzas y Caja/i);

  const userTypesReply = resolveErpGuideLocalQuery({
    question: 'Tipos de usuario en el sistema',
    userName: 'Josué Ojeda',
    userRole: 'partner',
  });
  assert.match(userTypesReply, /Administrador Principal/i);
  assert.match(userTypesReply, /Jesús César.*53\.65%/);
  assert.match(userTypesReply, /Socios Operativos/i);
  assert.match(userTypesReply, /Josué Ojeda.*40\.43%/);
  assert.match(userTypesReply, /Gabriel Guevara.*5\.92%/);
  assert.match(userTypesReply, /4% de comisión directa/i);
  assert.match(userTypesReply, /Bitácora de Auditoría/i);
  assert.match(userTypesReply, /WebAuthn/i);
});

test('activates offline fallback automatically when offline, on fetch failure, or when timeout expires', async () => {
  let fetchCallsWhenOffline = 0;
  const offlineResult = await askErpGuideAssistant(
    {
      question: 'Cómo funciona el módulo completo de auditoría',
      userName: 'Jesús César',
      userRole: 'admin',
    },
    {
      isOnline: false,
      fetchFn: (async () => {
        fetchCallsWhenOffline += 1;
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
    },
  );
  assert.equal(fetchCallsWhenOffline, 0);
  assert.equal(offlineResult.source, 'local');
  assert.equal(offlineResult.reason, 'OFFLINE_NO_SIGNAL');
  assert.equal(
    formatGuideOfflineStatusLabel(offlineResult.reason),
    'Modo Offline · Sin señal',
  );
  assert.match(offlineResult.text, /Auditoría Física y Conteos/i);
  assert.match(offlineResult.text, /Bitácora de Auditoría de Acciones Sensibles/i);

  const timeoutResult = await askErpGuideAssistant(
    {
      question: '¿Cómo funciona la Matriz de 4 Capas?',
      userName: 'Josué Ojeda',
      userRole: 'partner',
    },
    {
      isOnline: true,
      timeoutMs: 20,
      fetchFn: ((_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })) as typeof fetch,
    },
  );
  assert.equal(timeoutResult.source, 'local');
  assert.equal(timeoutResult.reason, 'TIMEOUT');
  assert.equal(
    formatGuideOfflineStatusLabel(timeoutResult.reason),
    'Modo Offline · Red lenta (Timeout)',
  );
  assert.match(timeoutResult.text, /Matriz de 4 Capas/);

  const networkFailResult = await askErpGuideAssistant(
    {
      question: '¿Cómo comparto el catálogo por WhatsApp?',
      userName: 'Gabriel Guevara',
      userRole: 'partner',
    },
    {
      isOnline: true,
      fetchFn: (async () => {
        throw new Error('Failed to fetch');
      }) as typeof fetch,
    },
  );
  assert.equal(networkFailResult.source, 'local');
  assert.equal(networkFailResult.reason, 'NETWORK_ERROR');
  assert.equal(
    formatGuideOfflineStatusLabel(networkFailResult.reason),
    'Modo Offline · Sin señal',
  );
  assert.match(networkFailResult.text, /Tasa del día/i);
  assert.equal(/\bbcv\b/i.test(networkFailResult.text), false);
});

test('classifies 25s timeout, HTML instead of API, 404/405, missing GEMINI_API_KEY, and Google HTTP error reasons', async () => {
  assert.equal(GUIDE_REQUEST_TIMEOUT_MS, 25000);

  const htmlInsteadOfApi = await askErpGuideAssistant(
    {
      question: '¿Cómo funciona la Matriz de 4 Capas?',
      userName: 'Jesús César',
      userRole: 'admin',
    },
    {
      isOnline: true,
      fetchFn: (async () =>
        new Response('<!doctype html><html></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })) as typeof fetch,
    },
  );
  assert.equal(htmlInsteadOfApi.source, 'local');
  assert.equal(htmlInsteadOfApi.reason, 'HTML_EN_VEZ_DE_API');
  assert.equal(
    formatGuideOfflineStatusLabel(htmlInsteadOfApi.reason),
    'Modo Offline · Ruta API no desplegada',
  );

  const route405 = await askErpGuideAssistant(
    {
      question: '¿Cómo funciona la Matriz de 4 Capas?',
      userName: 'Jesús César',
      userRole: 'admin',
    },
    {
      isOnline: true,
      fetchFn: (async () =>
        new Response('Method Not Allowed', {
          status: 405,
          headers: { 'content-type': 'text/plain' },
        })) as typeof fetch,
    },
  );
  assert.equal(route405.reason, 'HTTP_405');
  assert.equal(
    formatGuideOfflineStatusLabel(route405.reason),
    'Modo Offline · Ruta API no desplegada',
  );

  const missingKey = await askErpGuideAssistant(
    {
      question: '¿Cómo recibo un pedido en tránsito?',
      userName: 'Josué Ojeda',
      userRole: 'partner',
    },
    {
      isOnline: true,
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            ok: false,
            fallback: true,
            reason: 'MISSING_API_KEY',
            detail: 'GEMINI_API_KEY no configurada en Cloudflare Worker',
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        )) as typeof fetch,
    },
  );
  assert.equal(missingKey.source, 'local');
  assert.equal(missingKey.reason, 'MISSING_API_KEY');
  assert.equal(
    formatGuideOfflineStatusLabel(missingKey.reason),
    'Modo Offline · Falta GEMINI_API_KEY',
  );

  const googleHttp429 = await askErpGuideAssistant(
    {
      question: '¿Cómo recibo un pedido en tránsito?',
      userName: 'Gabriel Guevara',
      userRole: 'partner',
    },
    {
      isOnline: true,
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            ok: false,
            fallback: true,
            status: 429,
            error: 'Quota exceeded',
            reason: 'GEMINI_HTTP_429',
            detail: 'Quota exceeded',
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        )) as typeof fetch,
    },
  );
  assert.equal(googleHttp429.source, 'local');
  assert.equal(googleHttp429.reason, 'GEMINI_HTTP_429');
  assert.equal(googleHttp429.status, 429);
  assert.equal(googleHttp429.error, 'Quota exceeded');
  assert.equal(
    formatGuideOfflineStatusLabel(googleHttp429.reason),
    'Modo Offline · API (429)',
  );
  assert.equal(
    formatGuideOfflineStatusLabel(googleHttp429.reason, {
      status: googleHttp429.status,
      error: googleHttp429.error,
    }),
    'Error API (429): Quota exceeded',
  );

  const googleHttp404 = await askErpGuideAssistant(
    {
      question: '¿Cómo funciona la Matriz de 4 Capas?',
      userName: 'Jesús César',
      userRole: 'admin',
    },
    {
      isOnline: true,
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            ok: false,
            fallback: true,
            status: 404,
            error: 'NOT_FOUND: model not found',
            reason: 'GEMINI_HTTP_404',
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        )) as typeof fetch,
    },
  );
  assert.equal(googleHttp404.status, 404);
  assert.equal(googleHttp404.error, 'NOT_FOUND: model not found');
  assert.equal(
    formatGuideOfflineStatusLabel(googleHttp404.reason, {
      status: googleHttp404.status,
      error: googleHttp404.error,
    }),
    'Error API (404): NOT_FOUND: model not found',
  );

  const nonOkJson = await askErpGuideAssistant(
    {
      question: '¿Cómo funciona la Matriz de 4 Capas?',
      userName: 'Jesús César',
      userRole: 'admin',
    },
    {
      isOnline: true,
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            ok: false,
            error: 'Origen no autorizado',
          }),
          {
            status: 403,
            headers: { 'content-type': 'application/json' },
          },
        )) as typeof fetch,
    },
  );
  assert.equal(nonOkJson.status, 403);
  assert.equal(nonOkJson.error, 'Origen no autorizado');
  assert.equal(
    formatGuideOfflineStatusLabel(nonOkJson.reason, {
      status: nonOkJson.status,
      error: nonOkJson.error,
    }),
    'Error API (403): Origen no autorizado',
  );
});

test('conversation resets automatically after 30 minutes of inactivity', () => {
  const storage = createMemoryStorage();
  const baseTime = 1_700_000_000_000;
  const greeting = buildInitialGreeting('Jesús César', 'admin');

  saveGuideChatSession(
    'user-jesus',
    {
      messages: [
        greeting,
        {
          id: 'u1',
          role: 'user',
          text: '¿Dónde está CxC?',
          timestamp: baseTime,
        },
      ],
      lastInteractionAt: baseTime,
    },
    storage,
  );

  // Before 30 minutes (29m59s): conversation remains intact
  const activeSession = loadGuideChatSession(
    'user-jesus',
    'Jesús César',
    'admin',
    baseTime + GUIDE_INACTIVITY_TIMEOUT_MS - 1_000,
    storage,
  );
  assert.equal(activeSession.messages.length, 2);
  assert.equal(activeSession.lastInteractionAt, baseTime);

  // At 30 minutes: expired & cleared from localStorage, returning fresh personalized greeting
  assert.equal(
    isGuideSessionExpired(baseTime, baseTime + GUIDE_INACTIVITY_TIMEOUT_MS),
    true,
  );
  const expiredSession = loadGuideChatSession(
    'user-jesus',
    'Jesús César',
    'admin',
    baseTime + GUIDE_INACTIVITY_TIMEOUT_MS,
    storage,
  );
  assert.equal(expiredSession.messages.length, 1);
  assert.match(expiredSession.messages[0].text, /Hola, Jesús César/);
  assert.equal(expiredSession.lastInteractionAt, null);
  assert.equal(storage.getItem(getGuideChatStorageKey('user-jesus')), null);
});

test('bubble visibility toggle defaults to true and persists in localStorage', () => {
  const storage = createMemoryStorage();

  // Default when absent must be true
  assert.equal(getGuideBubbleEnabled(storage), true);

  setGuideBubbleEnabled(false, storage);
  assert.equal(storage.getItem(GUIDE_BUBBLE_STORAGE_KEY), 'false');
  assert.equal(getGuideBubbleEnabled(storage), false);

  setGuideBubbleEnabled(true, storage);
  assert.equal(storage.getItem(GUIDE_BUBBLE_STORAGE_KEY), 'true');
  assert.equal(getGuideBubbleEnabled(storage), true);
});

test('bubble position defaults to bottom-right 16px, persists in localStorage, and snaps to nearest edge', () => {
  const storage = createMemoryStorage();

  // Default when no saved position exists: bottom-right (16px from right & bottom)
  assert.equal(loadGuideBubblePosition(storage), null);
  const defaultCoords = resolveRestingBubbleCoords(null, 1280, 800);
  assert.equal(defaultCoords.side, 'right');
  assert.equal(defaultCoords.left, 1280 - GUIDE_BUBBLE_SIZE - 16);
  assert.equal(defaultCoords.top, 800 - GUIDE_BUBBLE_SIZE - 16);

  // Snap closer to left edge (< width/2) and clamp within 12px margin
  const snappedLeft = snapBubbleToEdge(80, 220, 400, 800);
  assert.deepEqual(snappedLeft, { side: 'left', top: 220 });

  saveGuideBubblePosition(snappedLeft, storage);
  assert.equal(
    storage.getItem(GUIDE_BUBBLE_POS_STORAGE_KEY),
    JSON.stringify({ side: 'left', top: 220 }),
  );
  assert.deepEqual(loadGuideBubblePosition(storage), { side: 'left', top: 220 });

  // Snap closer to right edge (>= width/2) and clamp top against bottom boundary
  const snappedRight = snapBubbleToEdge(310, 900, 400, 800);
  assert.deepEqual(snappedRight, {
    side: 'right',
    top: 800 - GUIDE_BUBBLE_SIZE - GUIDE_VIEWPORT_MARGIN,
  });

  // Resize smaller height keeps saved bubble strictly visible inside 12px margins
  const resizedCoords = resolveRestingBubbleCoords({ side: 'left', top: 720 }, 375, 500);
  assert.equal(resizedCoords.left, GUIDE_VIEWPORT_MARGIN);
  assert.equal(resizedCoords.top, 500 - GUIDE_BUBBLE_SIZE - GUIDE_VIEWPORT_MARGIN);

  // Clamping prevents going above 12px or past left/right edge during active drag
  const clamped = clampBubblePosition(-20, -15, 375, 667);
  assert.deepEqual(clamped, { left: 12, top: 12 });
});

test('adaptive chat window always stays safely inside viewport bounds from any corner', () => {
  const scenarios = [
    { side: 'right' as const, left: 1200, top: 720, vw: 1280, vh: 800 }, // bottom-right
    { side: 'left' as const, left: 12, top: 12, vw: 1280, vh: 800 }, // top-left
    { side: 'left' as const, left: 12, top: 600, vw: 375, vh: 667 }, // mobile bottom-left
    { side: 'right' as const, left: 307, top: 12, vw: 375, vh: 667 }, // mobile top-right
    { side: 'right' as const, left: 250, top: 200, vw: 320, vh: 480 }, // compact phone
  ];

  for (const s of scenarios) {
    const rect = computeAdaptiveChatWindowRect(
      { left: s.left, top: s.top, side: s.side },
      s.vw,
      s.vh,
    );
    assert.ok(rect.left >= GUIDE_VIEWPORT_MARGIN, `left >= 12 for ${JSON.stringify(s)}`);
    assert.ok(rect.top >= GUIDE_VIEWPORT_MARGIN, `top >= 12 for ${JSON.stringify(s)}`);
    assert.ok(
      rect.left + rect.width <= s.vw - GUIDE_VIEWPORT_MARGIN,
      `right edge <= vw-12 for ${JSON.stringify(s)}`,
    );
    assert.ok(
      rect.top + rect.height <= s.vh - GUIDE_VIEWPORT_MARGIN,
      `bottom edge <= vh-12 for ${JSON.stringify(s)}`,
    );
  }
});
