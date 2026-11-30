import assert from 'node:assert/strict';
import test from 'node:test';
import {
  askErpGuideAssistant,
  buildInitialGreeting,
  clampBubblePosition,
  computeAdaptiveChatWindowRect,
  ERP_GUIDE_QUICK_CHIPS,
  getGuideBubbleEnabled,
  getGuideChatStorageKey,
  GUIDE_BUBBLE_POS_STORAGE_KEY,
  GUIDE_BUBBLE_SIZE,
  GUIDE_BUBBLE_STORAGE_KEY,
  GUIDE_INACTIVITY_TIMEOUT_MS,
  GUIDE_VIEWPORT_MARGIN,
  isGuideSessionExpired,
  isOutOfErpScopeQuery,
  loadGuideBubblePosition,
  loadGuideChatSession,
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

test('politely rejects out-of-scope queries and keeps quick chips in scope', () => {
  assert.equal(isOutOfErpScopeQuery('¿Cuál es el clima hoy en Caracas?'), true);
  assert.equal(isOutOfErpScopeQuery('Dame una receta de pizza casera'), true);
  assert.equal(isOutOfErpScopeQuery('¿Cómo comparto el catálogo por WhatsApp?'), false);

  for (const chip of ERP_GUIDE_QUICK_CHIPS) {
    assert.equal(isOutOfErpScopeQuery(chip), false);
  }

  const outOfScopeReply = resolveErpGuideLocalQuery({
    question: '¿Cómo hago una receta de pasta carbonara?',
    userName: 'Jesús César',
    userRole: 'admin',
  });
  assert.match(outOfScopeReply, /exclusivo para el uso de \*\*X4SPORT ERP\*\*/i);
  assert.match(outOfScopeReply, /no respondo consultas fuera del sistema/i);
});

test('hybrid assistant uses /api/guide-chat (gemini-2.5-flash) with last 6 turns and active context', async () => {
  const capturedPayloads: GuideApiRequestPayload[] = [];

  const history = Array.from({ length: 8 }, (_, idx) => ({
    id: `m-${idx}`,
    role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    text: `Mensaje previo ${idx}`,
    timestamp: 1000 + idx,
  }));

  const result = await askErpGuideAssistant(
    {
      question: '¿Qué no pueden hacer los usuarios no-admin?',
      userName: 'Josué Ojeda',
      userRole: 'partner',
      activeSubModule: 'ventas-cxc',
      history,
    },
    {
      apiCaller: async (payload) => {
        capturedPayloads.push(payload);
        return {
          reply:
            'Josué, como socio no-admin no puedes eliminar abonos en CxC ni entrar a Configuración para cambiar porcentajes o editar/borrar usuarios.',
        };
      },
    },
  );

  assert.equal(result.source, 'gemini');
  assert.match(result.text, /no puedes eliminar abonos en CxC/i);
  assert.equal(capturedPayloads.length, 1);
  const captured = capturedPayloads[0];
  assert.equal(captured.userName, 'Josué Ojeda');
  assert.equal(captured.userRole, 'partner');
  assert.match(captured.activeModule, /Cuentas por Cobrar/);
  assert.equal(captured.history.length, 6);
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
