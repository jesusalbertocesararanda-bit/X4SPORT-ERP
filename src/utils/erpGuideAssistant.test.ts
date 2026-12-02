import assert from 'node:assert/strict';
import test from 'node:test';
import {
  askErpGuideAssistant,
  buildInitialGreeting,
  buildSanitizedGuidePayload,
  clampBubblePosition,
  computeAdaptiveChatWindowRect,
  getGuideBubbleEnabled,
  getGuideChatStorageKey,
  GUIDE_BUBBLE_POS_STORAGE_KEY,
  GUIDE_BUBBLE_SIZE,
  GUIDE_BUBBLE_STORAGE_KEY,
  GUIDE_INACTIVITY_TIMEOUT_MS,
  GUIDE_MODEL_NAME,
  GUIDE_REQUEST_TIMEOUT_MS,
  GUIDE_VIEWPORT_MARGIN,
  isGuideSessionExpired,
  loadGuideBubblePosition,
  loadGuideChatSession,
  parseGuideBoldSegments,
  resolveRestingBubbleCoords,
  saveGuideBubblePosition,
  saveGuideChatSession,
  setGuideBubbleEnabled,
  snapBubbleToEdge,
  type ErpGuideMessage,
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

test('buildSanitizedGuidePayload sends only { message, history } with max 6 valid user/model turns excluding errors and empty texts', () => {
  const history: ErpGuideMessage[] = [
    buildInitialGreeting('Jesús César', 'admin'),
    { id: 'u1', role: 'user', text: '  Primera pregunta  ', timestamp: 1 },
    { id: 'a1', role: 'assistant', text: 'Primera respuesta', timestamp: 2 },
    { id: 'empty', role: 'user', text: '   ', timestamp: 3 },
    {
      id: 'err1',
      role: 'assistant',
      text: 'PERMISSION_DENIED: API key invalid',
      timestamp: 4,
      isError: true,
      errorStatus: 403,
      retryQuestion: 'Primera pregunta',
    },
    { id: 'u2', role: 'user', text: 'Segunda pregunta', timestamp: 5 },
    { id: 'a2', role: 'assistant', text: 'Segunda respuesta', timestamp: 6 },
    { id: 'u3', role: 'user', text: 'Tercera pregunta', timestamp: 7 },
    { id: 'a3', role: 'assistant', text: 'Tercera respuesta', timestamp: 8 },
    { id: 'u4', role: 'user', text: 'Cuarta pregunta', timestamp: 9 },
    { id: 'a4', role: 'assistant', text: 'Cuarta respuesta', timestamp: 10 },
    { id: 'u5', role: 'user', text: '¿Cómo funciona CxC?', timestamp: 11 },
  ];

  const payload = buildSanitizedGuidePayload('  ¿Cómo funciona CxC?  ', history);

  assert.deepEqual(Object.keys(payload).sort(), ['history', 'message']);
  assert.equal(payload.message, '¿Cómo funciona CxC?');
  assert.equal(payload.history.length, 6);
  assert.deepEqual(payload.history, [
    { role: 'user', text: 'Segunda pregunta' },
    { role: 'model', text: 'Segunda respuesta' },
    { role: 'user', text: 'Tercera pregunta' },
    { role: 'model', text: 'Tercera respuesta' },
    { role: 'user', text: 'Cuarta pregunta' },
    { role: 'model', text: 'Cuarta respuesta' },
  ]);
});

test('uses gemini-3.5-flash-lite and 25000 ms timeout for online-only requests', async () => {
  assert.equal(GUIDE_MODEL_NAME, 'gemini-3.5-flash-lite');
  assert.equal(GUIDE_REQUEST_TIMEOUT_MS, 25000);

  const capturedPayloads: GuideApiRequestPayload[] = [];
  const result = await askErpGuideAssistant('¿Cómo funciona la Matriz de 4 Capas?', {
    history: [
      { id: 'u1', role: 'user', text: 'Hola', timestamp: 1 },
      { id: 'a1', role: 'assistant', text: 'Hola, ¿en qué te ayudo?', timestamp: 2 },
    ],
    apiCaller: async (payload) => {
      capturedPayloads.push(payload);
      return {
        ok: true,
        reply: 'La **Matriz de 4 Capas** reparte FIFO, 4% comisión, 10% operativo y 80/20.',
      };
    },
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.match(result.reply, /Matriz de 4 Capas/);
  }
  assert.equal(capturedPayloads.length, 1);
  assert.deepEqual(capturedPayloads[0], {
    message: '¿Cómo funciona la Matriz de 4 Capas?',
    history: [
      { role: 'user', text: 'Hola' },
      { role: 'model', text: 'Hola, ¿en qué te ayudo?' },
    ],
  });
});

test('returns real server/API error and status without inventing local fallback answers', async () => {
  const googleErrorRes = await askErpGuideAssistant('¿Cómo recibo un pedido?', {
    isOnline: true,
    fetchFn: (async () =>
      new Response(
        JSON.stringify({
          ok: false,
          status: 403,
          error: 'PERMISSION_DENIED: API key not valid',
        }),
        {
          status: 403,
          headers: { 'content-type': 'application/json' },
        },
      )) as typeof fetch,
  });

  assert.deepEqual(googleErrorRes, {
    ok: false,
    status: 403,
    error: 'PERMISSION_DENIED: API key not valid',
  });

  const htmlRes = await askErpGuideAssistant('¿Cómo recibo un pedido?', {
    isOnline: true,
    fetchFn: (async () =>
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })) as typeof fetch,
  });

  assert.equal(htmlRes.ok, false);
  if (!htmlRes.ok) {
    assert.match(htmlRes.error, /HTML en lugar de JSON/i);
  }

  const invalidJsonRes = await askErpGuideAssistant('¿Cómo recibo un pedido?', {
    isOnline: true,
    fetchFn: (async () =>
      new Response('not-json', {
        status: 502,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch,
  });

  assert.equal(invalidJsonRes.ok, false);
  if (!invalidJsonRes.ok) {
    assert.equal(invalidJsonRes.status, 502);
    assert.match(invalidJsonRes.error, /parsear la respuesta JSON/i);
  }

  const timeoutRes = await askErpGuideAssistant('¿Cómo recibo un pedido?', {
    isOnline: true,
    timeoutMs: 15,
    fetchFn: ((_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      })) as typeof fetch,
  });

  assert.equal(timeoutRes.ok, false);
  if (!timeoutRes.ok) {
    assert.equal(timeoutRes.status, 408);
    assert.match(timeoutRes.error, /Tiempo de espera agotado/i);
  }

  const offlineRes = await askErpGuideAssistant('¿Cómo recibo un pedido?', {
    isOnline: false,
  });
  assert.deepEqual(offlineRes, {
    ok: false,
    status: 0,
    error: 'Sin conexión a internet en el dispositivo.',
  });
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

test('conversation excludes error bubbles on save and resets automatically after 30 minutes of inactivity', () => {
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
        {
          id: 'err1',
          role: 'assistant',
          text: 'Error de prueba',
          timestamp: baseTime + 100,
          isError: true,
          errorStatus: 500,
          retryQuestion: '¿Dónde está CxC?',
        },
      ],
      lastInteractionAt: baseTime,
    },
    storage,
  );

  // Before 30 minutes (29m59s): valid messages remain intact and error bubbles are excluded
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

  assert.equal(loadGuideBubblePosition(storage), null);
  const defaultCoords = resolveRestingBubbleCoords(null, 1280, 800);
  assert.equal(defaultCoords.side, 'right');
  assert.equal(defaultCoords.left, 1280 - GUIDE_BUBBLE_SIZE - 16);
  assert.equal(defaultCoords.top, 800 - GUIDE_BUBBLE_SIZE - 16);

  const snappedLeft = snapBubbleToEdge(80, 220, 400, 800);
  assert.deepEqual(snappedLeft, { side: 'left', top: 220 });

  saveGuideBubblePosition(snappedLeft, storage);
  assert.equal(
    storage.getItem(GUIDE_BUBBLE_POS_STORAGE_KEY),
    JSON.stringify({ side: 'left', top: 220 }),
  );
  assert.deepEqual(loadGuideBubblePosition(storage), { side: 'left', top: 220 });

  const snappedRight = snapBubbleToEdge(310, 900, 400, 800);
  assert.deepEqual(snappedRight, {
    side: 'right',
    top: 800 - GUIDE_BUBBLE_SIZE - GUIDE_VIEWPORT_MARGIN,
  });

  const resizedCoords = resolveRestingBubbleCoords({ side: 'left', top: 720 }, 375, 500);
  assert.equal(resizedCoords.left, GUIDE_VIEWPORT_MARGIN);
  assert.equal(resizedCoords.top, 500 - GUIDE_BUBBLE_SIZE - GUIDE_VIEWPORT_MARGIN);

  const clamped = clampBubblePosition(-20, -15, 375, 667);
  assert.deepEqual(clamped, { left: 12, top: 12 });
});

test('adaptive chat window always stays safely inside viewport bounds from any corner', () => {
  const scenarios = [
    { side: 'right' as const, left: 1200, top: 720, vw: 1280, vh: 800 },
    { side: 'left' as const, left: 12, top: 12, vw: 1280, vh: 800 },
    { side: 'left' as const, left: 12, top: 600, vw: 375, vh: 667 },
    { side: 'right' as const, left: 307, top: 12, vw: 375, vh: 667 },
    { side: 'right' as const, left: 250, top: 200, vw: 320, vh: 480 },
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
