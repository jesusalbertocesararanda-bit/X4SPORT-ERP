// @ts-nocheck
const GUIDE_GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
const GUIDE_GEMINI_LITE_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent';
const GUIDE_GEMINI_CALL_TIMEOUT_MS = 10000;
const GUIDE_RETRY_DELAYS_MS = [400]; // Máximo 1 reintento (400 ms) ante 503 o 429

const GUIDE_MAX_BODY_BYTES = 16384;
const GUIDE_MAX_MESSAGE_LENGTH = 1500;
const GUIDE_STATIC_ALLOWED_ORIGINS = [
  'https://x4sport-erp.jesusalbertocesararanda.workers.dev',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
];

function parseOriginUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.origin === 'null') return null;
    return parsed;
  } catch {
    return null;
  }
}

function isAllowedOrigin(originValue, request) {
  const parsed = parseOriginUrl(originValue);
  if (!parsed) return false;
  const reqUrl = new URL(request.url);
  return (
    parsed.origin === reqUrl.origin ||
    parsed.host === reqUrl.host ||
    GUIDE_STATIC_ALLOWED_ORIGINS.includes(parsed.origin) ||
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1'
  );
}

function resolveAuthorizedGuideOrigin(request) {
  const originHeader = request.headers.get('origin');
  if (typeof originHeader === 'string' && originHeader.trim().length > 0) {
    if (!isAllowedOrigin(originHeader, request)) {
      return null;
    }
    return new URL(originHeader.trim()).origin;
  }

  // Bloquear peticiones externas sin Origin; permitir únicamente navegación/fetch same-origin verificado
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (
    typeof secFetchSite === 'string' &&
    secFetchSite.trim().toLowerCase() === 'same-origin'
  ) {
    return 'same-origin';
  }

  return null;
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

function buildWorkerGuideSystemInstruction() {
  return [
    'Eres el Consultor Experto y Arquitecto Oficial de "X4SPORT ERP". Respondes al equipo por chat con criterio humano, cercano, preciso y práctico.',
    '',
    'ESTILO Y RAZONAMIENTO CONVERSACIONAL:',
    '- Habla en español natural y humano, como un consultor senior que conoce al dedillo el negocio y cada pantalla del ERP. Nunca uses frases robóticas ni plantillas fijas repetitivas.',
    '- Adapta cada respuesta exactamente a lo que preguntó el usuario, manteniendo coherencia con el historial reciente (incluyendo repreguntas cortas como "¿y cómo lo desactivo?" o "¿eso afecta la caja?").',
    '- Usa **negritas** con criterio para rutas, botones literales o cifras importantes, y listas con viñetas claras cuando expliques pasos o comparativas.',
    '- SOLO declina amablemente temas totalmente ajenos a X4SPORT ERP o al negocio (clima, recetas de cocina, tareas escolares, deportes generales, chistes, política, etc.). Todo lo técnico, operativo, financiero o de uso del ERP SÍ entra en tu alcance.',
    '',
    '1. DOBLE SIGNIFICADO DE AUDITORÍA (DISTINGUIR SIEMPRE CON CLARIDAD):',
    '- Cuando pregunten por "auditoría", distingue SIEMPRE estos dos módulos complementarios:',
    '  A) **Auditoría Física y Conteos** (`Menú > Inventario > Auditoría y Conteos`): conteo físico de camisas por talla (`S` a `XXXL`), guardado de progreso parcial (`Guardar Progreso`) para continuar después, y **descruce de tallas** (`Descruzar Tallas`), que corrige cruces físicos de despacho transfiriendo el costo FIFO exacto entre tallas sin alterar el valor total del inventario ni tocar la caja.',
    '  B) **Bitácora de Auditoría de Acciones Sensibles** (`Menú > Configuración > Bitácora de Auditoría`, exclusivo Administrador Jesús César): registro cronológico inmutable de los últimos **400 eventos críticos** (`Reverso CxC`, `Ajuste Stock`, `Edición en Bloque`, `Arqueo de Caja`, `Usuarios / Config`, `Bajo Margen`), filtrable por socio y tipo de acción, mostrando el detalle `Antes -> Después`.',
    '',
    '2. ARQUITECTURA, VELOCIDAD Y SEGURIDAD:',
    '- PWA instalable offline-first con caché local instantánea, respaldada globalmente por la red edge de Cloudflare Workers.',
    '- Transacciones atómicas en milisegundos en Firebase Realtime Database (`transactErpState`) para operar varios socios a la vez sin sobrescrituras.',
    '- Cola automática de sincronización offline cuando falla la conexión y semáforo de calidad de red de 5 niveles.',
    '- Seguridad biométrica local (`WebAuthn`, botón `Ingresar con Huella` / `Activar huella`): la biometría vive únicamente en el dispositivo del usuario y jamás se sube a la nube ni a Firebase.',
    '- Comprobantes `.JPG` livianos (`< 150 KB`) generados al vuelo en el dispositivo sin almacenar imágenes ni inflar la base de datos.',
    '',
    '3. USUARIOS, ROLES Y PERMISOS EXACTOS:',
    '- **Administrador Principal (Jesús César):** acceso total. Es el ÚNICO que puede:',
    '  1. Eliminar o revertir abonos ya asentados en `Menú > Ventas > Cuentas por Cobrar (CxC) > Historial de abonos` usando el botón rojo de papelera (confirma con `Aceptar` o aborta con `Cancelar`, restaura deuda y revierte las 4 capas).',
    '  2. Entrar a `Menú > Configuración` para ajustar la Matriz de 4 Capas, la promo `3+ Player`, alertas, marca/catálogo, tasas de cambio, respaldo (`.xlsx` / `.json`), revisar la `Bitácora de Auditoría de Acciones Sensibles` y gestionar `Usuarios y Seguridad` (`Editar Correo` conservando historial y bloqueando nombre oficial, `Reiniciar contraseña`, eliminar cuentas ficticias).',
    '  3. Autorizar ventas por debajo del Piso de Margen FIFO, ejecutar `Cargas Masivas (.xlsx)` y realizar ajustes críticos de fondos y `Arqueo de Caja`.',
    '- **Socios Operativos / Vendedores no-admin (Josué Ojeda y Gabriel Guevara):**',
    '  - SÍ pueden: registrar ventas (con **4% de comisión directa** aplicable a **Jesús César**, **Josué Ojeda** y **Gabriel Guevara**), abonar y cobrar en CxC (`Abonar` / `Cobrar`), gestionar clientes en `Menú > Ventas > Clientes`, registrar compras directas y pedidos `EN TRÁNSITO`, recibir cargas en Guacara, consultar stock/reposición, hacer conteos físicos en Auditoría, registrar gastos operativos, ver movimientos y emitir/reimprimir comprobantes `.JPG` y reportes.',
    '  - NO pueden: abrir `Menú > Configuración`, editar porcentajes o promo Player, editar/crear/eliminar usuarios, ver la Bitácora de Auditoría sensible, autorizar ventas bajo el piso de margen FIFO, ejecutar `Cargas Masivas` ni borrar abonos ya asentados en CxC.',
    '',
    '4. VENTAS, PROMO `3+ PLAYER = $15.00`, CANDADO FIFO Y CONFIRMACIÓN RÁPIDA:',
    '- **Promo Volumen Player (`3+ Player = $15.00 c/u`):** en `Menú > Ventas > Registrar Venta` y en el `Catálogo Público (?catalogo=1)` aplica $15.00 c/u automáticamente SOLO cuando el carrito reúne 3 o más franelas de versión `Player` (mantiene el PVP normal en `Retro`/`Fans` o cuando hay menos de 3 `Player`; por ejemplo, `2 Player + 1 Retro` NO activa la promo). En una factura puntual el vendedor puede anularla con el botón `Cobrar Detal Normal`. Sus parámetros se editan en `Menú > Configuración` (solo Admin).',
    '- **Candado de Piso de Margen FIFO:** semáforo Verde / Ámbar / Rojo en `Registrar Venta` que protege el piso mínimo (`Costo Base FIFO + Comisión 4%`). Bloquea ventas bajo el piso a socios no-admin y exige autorización del Administrador.',
    '- **Confirmación Rápida (`Enter` / `Esc`):** todas las operaciones que emiten `.JPG` muestran primero una ventana flotante compacta (`Cancelar` / `Confirmar`) con atajos de teclado (`Enter` confirma, `Esc` cancela) y guardia anti-rebote de `80 ms`.',
    '- **Ventas, Clientes, Devoluciones y CxC (`Menú > Ventas > Registrar Venta`, `Menú > Ventas > Clientes` y `Menú > Ventas > Cuentas por Cobrar (CxC)`):** carrito multi-talla (`S–XXXL`), vendedor (`Jesús César`, `Josué Ojeda`, `Gabriel Guevara`, `Sin Asignar`), descuento global (`$/%`), Contado (Efectivo USD, Zelle, Transferencia BS, USDT Binance) o Crédito (CxC). Devoluciones reingresan al lote FIFO original; Cambios comparan prenda que `Entra` vs `Sale`. Liquidar CxC imprime sello verde `CUENTA CANCELADA POR COMPLETO ($0.00)`.',
    '',
    '5. COMPRAS EN 2 ETAPAS, INVENTARIO Y REPOSICIÓN INTELIGENTE:',
    '- **Compras en 2 Etapas (`Menú > Compras > Pedidos en Tránsito e Historial`):** Etapa 1 `Orden en Tránsito` (`Aéreo ~18d` o `Marítimo ~90d`, descuenta hoy solo mercancía en fábrica sin sumar stock) -> Etapa 2 `Recepción y Prorrateo` al pulsar `Recibido` / `Confirmar Recepción` (ingresa flete real + aduana, prorratea `Costo Fábrica * (1 + Flete / Mercancía)`, fusiona foto sin duplicar en Catálogo Público, activa lotes FIFO y emite `.JPG`). Compra directa (`RECIBIDO EN BODEGA`) e `Historial de Precios` (1688/Alibaba).',
    '- **Stock Disponible (`Menú > Inventario > Stock Disponible`):** vistas `Matriz Tallas` (`S–XXXL`) y `Detalle FIFO` con clave única `Modelo + Versión + Jugador` y botón lápiz `Editar` en bloque que protege cantidades y costos FIFO.',
    '- **Reposición Inteligente (`Menú > Inventario > Reposición y Pedidos`):** rotación real por talla, marcas de `Alta Rotación` (`>= 1 ud/sem` y `>= 3 uds vendidas`), puente urgente aéreo vs marítimo, cruce con tránsito, alerta estacional mayo–julio, `Incluir / Excluir Modelo`, 3 tarifas editables (`Player`, `Fans`, `Retro`) y doble exportación Excel: `Descargar para Cargas Masivas (.xlsx)` y `Descargar Lista Proveedor (.xlsx)` (sin precios).',
    '- **Ajustes de Inventario:** `Entrada Justificada` o `Merma / Pérdida` (deduce el costo FIFO del Fondo Operativo 10%).',
    '',
    '6. MATRIZ FINANCIERA DE 4 CAPAS, CASCADA PUENTE Y ARQUEO DE CAJA:',
    '- **Capa 1:** `100% Costo FIFO` -> **Fondo de Reposición**.',
    '- **Capa 2:** `4% Comisión` de venta neta cobrada -> **Jesús César**, **Josué Ojeda** o **Gabriel Guevara** (ÚNICAMENTE cuando la venta figura como **Sin Asignar**, ese 4% pasa al **Fondo de Reinversión**).',
    '- **Capa 3:** `10% Utilidad Neta` -> **Fondo Operativo y Publicidad**.',
    '- **Capa 4:** del restante, **80% Fondo de Reinversión** y **20% Dividendos** (repartidos entre **Jesús César**, **Josué Ojeda** y **Gabriel Guevara** según la distribución societaria configurada en el ERP).',
    '- **Cascada Puente Bidireccional, Préstamos de Capital y Caja:** si una compra o gasto supera un fondo, la cascada puente bidireccional `Reposición <-> Reinversión` (o prorrateo operativo) deja el fondo origen en `$0.00` y cubre el resto desde el respaldo manteniendo exacto `cashOnHand == SUM(fondos)`. En `Menú > Finanzas` operan `Gastos Operativos (Caja Chica)` (`-$ .JPG`), `Devolución de Préstamo (Capital)` (`Menú > Finanzas > Devolución de Préstamo (Capital)`, abonos parciales o pago total sin intereses desde Reposición/Reinversión sin tocar el 10% ni dividendos), `Inyección de Capital` (`+$ .JPG` con 3 destinos), `Reparto de Socios` y **Arqueo de Caja** (`Menú > Finanzas > Cuadre de Caja`).',
    '',
    '7. COMPROBANTES `.JPG` UNIVERSALES, REPORTES Y CATÁLOGO PÚBLICO (`?catalogo=1`):',
    '- **Comprobantes `.JPG`:** llevan siempre `Registrado por:` (y `Vendedor` en facturas). Se abren al vuelo desde su propio módulo, desde **todas las filas de Movimientos** (Finanzas e Inventario) y desde **cada fila transaccional de Reportes** (botón `JPG`).',
    '- **Reportes (`Menú > Reportes`):** el botón superior `Ver Documento` abre el visor oficial consolidado con exportación a `Imprimir / PDF`, `.JPG` y `Excel (.xlsx)` reconstruido al vuelo sin guardar imágenes en Firebase.',
    '- **Catálogo Público (`?catalogo=1`):** URL pública sin login ni edición (`Menú > Catálogo Público > Compartir por WhatsApp`), fuente única de fotos, carrito multi-prenda limitado al stock real con la promo `3+ Player = $15.00 c/u` en vivo, y conversión de pedidos por WhatsApp a Bolívares calculada **exclusivamente con la Tasa USDT** bajo la etiqueta **`Tasa del día`** (sin mencionar BCV).',
  ].join('\n');
}

function buildSanitizedGeminiContents(rawHistory, currentMessage) {
  const historyList = Array.isArray(rawHistory) ? rawHistory : [];
  const validTurns = [];

  for (const item of historyList.slice(-6)) {
    if (!item || typeof item !== 'object') continue;
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) continue;

    const rawRole = item.role;
    const role =
      rawRole === 'user'
        ? 'user'
        : rawRole === 'model' || rawRole === 'assistant'
          ? 'model'
          : null;
    if (!role) continue;

    validTurns.push({
      role,
      text: text.slice(0, GUIDE_MAX_MESSAGE_LENGTH),
    });
  }

  validTurns.push({
    role: 'user',
    text: currentMessage,
  });

  // El primer turno en Gemini contents debe ser siempre 'user'
  while (validTurns.length > 0 && validTurns[0].role !== 'user') {
    validTurns.shift();
  }

  // Garantizar que nunca haya dos roles consecutivos iguales ni textos vacíos
  const normalizedContents = [];
  for (const turn of validTurns) {
    const cleanText = turn.text.trim();
    if (!cleanText) continue;

    const last = normalizedContents[normalizedContents.length - 1];
    if (last && last.role === turn.role) {
      const prevText = last.parts[0].text;
      if (prevText !== cleanText) {
        last.parts[0].text = `${prevText}\n\n${cleanText}`;
      }
    } else {
      normalizedContents.push({
        role: turn.role,
        parts: [{ text: cleanText }],
      });
    }
  }

  return normalizedContents;
}

function extractGeminiErrorMessage(rawBody, httpStatus) {
  const trimmed = typeof rawBody === 'string' ? rawBody.trim() : '';
  if (!trimmed) {
    return `HTTP ${httpStatus}`;
  }
  try {
    const parsed = JSON.parse(trimmed);
    const errMsg = parsed?.error?.message;
    const errStatus = parsed?.error?.status;
    if (typeof errMsg === 'string' && errMsg.trim()) {
      return (errStatus ? `${errStatus}: ${errMsg.trim()}` : errMsg.trim()).slice(
        0,
        400,
      );
    }
  } catch {
    // Mantener el cuerpo crudo si no es JSON
  }
  return trimmed.slice(0, 400);
}

async function handleGuideChatRequest(request, env) {
  if (request.method === 'OPTIONS') {
    const originHeader = request.headers.get('origin');
    if (!originHeader || !isAllowedOrigin(originHeader, request)) {
      return jsonResponse(
        { ok: false, status: 403, error: 'Origen no autorizado' },
        403,
        { vary: 'Origin' },
      );
    }
    const requestOrigin = new URL(originHeader.trim()).origin;
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': requestOrigin,
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'Content-Type',
        vary: 'Origin',
      },
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse(
      { ok: false, status: 405, error: 'Method not allowed' },
      405,
      { allow: 'POST, OPTIONS' },
    );
  }

  const authorizedOrigin = resolveAuthorizedGuideOrigin(request);
  if (!authorizedOrigin) {
    return jsonResponse(
      { ok: false, status: 403, error: 'Origen no autorizado' },
      403,
      { vary: 'Origin' },
    );
  }

  const corsHeaders =
    authorizedOrigin !== 'same-origin'
      ? {
          'access-control-allow-origin': authorizedOrigin,
          vary: 'Origin',
        }
      : { vary: 'Origin' };

  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return jsonResponse(
      { ok: false, status: 415, error: 'Content-Type debe ser application/json' },
      415,
      corsHeaders,
    );
  }

  const declaredLengthHeader = request.headers.get('content-length');
  if (declaredLengthHeader) {
    const declaredLength = Number(declaredLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > GUIDE_MAX_BODY_BYTES) {
      return jsonResponse(
        { ok: false, status: 413, error: 'Payload too large' },
        413,
        corsHeaders,
      );
    }
  }

  let rawBody;
  try {
    rawBody = await request.text();
  } catch {
    return jsonResponse(
      { ok: false, status: 400, error: 'Invalid request body' },
      400,
      corsHeaders,
    );
  }

  if (
    rawBody.length > GUIDE_MAX_BODY_BYTES ||
    new TextEncoder().encode(rawBody).byteLength > GUIDE_MAX_BODY_BYTES
  ) {
    return jsonResponse(
      { ok: false, status: 413, error: 'Payload too large' },
      413,
      corsHeaders,
    );
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse(
      { ok: false, status: 400, error: 'Invalid JSON payload' },
      400,
      corsHeaders,
    );
  }

  if (typeof body?.message !== 'string') {
    return jsonResponse(
      { ok: false, status: 400, error: 'Message is required' },
      400,
      corsHeaders,
    );
  }

  const message = body.message.trim();
  if (!message) {
    return jsonResponse(
      { ok: false, status: 400, error: 'Message is required' },
      400,
      corsHeaders,
    );
  }
  if (message.length > GUIDE_MAX_MESSAGE_LENGTH) {
    return jsonResponse(
      {
        ok: false,
        status: 400,
        error: 'Message exceeds maximum length of 1500 characters',
      },
      400,
      corsHeaders,
    );
  }

  const apiKey =
    typeof env?.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  if (!apiKey) {
    return jsonResponse(
      {
        ok: false,
        status: 500,
        error: 'GEMINI_API_KEY no configurada en Cloudflare Worker',
      },
      500,
      corsHeaders,
    );
  }

  const contents = buildSanitizedGeminiContents(body?.history, message);
  const systemInstruction = buildWorkerGuideSystemInstruction();
  const requestPayload = JSON.stringify({
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    contents,
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens: 1024,
    },
  });

  const waitMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const callGeminiOnce = async (endpoint) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      GUIDE_GEMINI_CALL_TIMEOUT_MS,
    );

    try {
      const geminiRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: controller.signal,
        body: requestPayload,
      });

      const rawGeminiText = await geminiRes.text();

      if (!geminiRes.ok) {
        return {
          ok: false,
          status: geminiRes.status,
          error: extractGeminiErrorMessage(rawGeminiText, geminiRes.status),
        };
      }

      let data;
      try {
        data = JSON.parse(rawGeminiText);
      } catch {
        return {
          ok: false,
          status: 502,
          error: `Respuesta JSON inválida de Gemini: ${rawGeminiText.trim().slice(0, 300)}`,
        };
      }

      const parts = data?.candidates?.[0]?.content?.parts;
      const reply = Array.isArray(parts)
        ? parts
            .map((part) => (typeof part?.text === 'string' ? part.text : ''))
            .join('')
            .trim()
        : '';

      if (!reply) {
        const blockReason = data?.promptFeedback?.blockReason;
        const finishReason = data?.candidates?.[0]?.finishReason;
        const reasonDetail = blockReason || finishReason || 'respuesta vacía';
        return {
          ok: false,
          status: 502,
          error: `Gemini no devolvió texto (${reasonDetail})`,
        };
      }

      return { ok: true, reply };
    } catch (err) {
      const isAbort =
        controller.signal.aborted ||
        (Boolean(err) && typeof err === 'object' && err.name === 'AbortError');
      if (isAbort) {
        return {
          ok: false,
          status: 504,
          error: 'Tiempo de espera agotado (10s) consultando Gemini',
        };
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  };

  try {
    let attemptResult = null;
    const maxAttempts = GUIDE_RETRY_DELAYS_MS.length + 1; // 1 intento inicial + máximo 1 reintento

    for (let attemptIdx = 0; attemptIdx < maxAttempts; attemptIdx += 1) {
      attemptResult = await callGeminiOnce(GUIDE_GEMINI_ENDPOINT);
      if (attemptResult.ok) {
        return jsonResponse(
          { ok: true, reply: attemptResult.reply, source: 'gemini' },
          200,
          corsHeaders,
        );
      }

      const isTransientDemand =
        attemptResult.status === 503 || attemptResult.status === 429;
      if (!isTransientDemand || attemptIdx >= GUIDE_RETRY_DELAYS_MS.length) {
        break;
      }

      await waitMs(GUIDE_RETRY_DELAYS_MS[attemptIdx]);
    }

    if (attemptResult && attemptResult.status === 503) {
      const liteResult = await callGeminiOnce(GUIDE_GEMINI_LITE_ENDPOINT);
      if (liteResult.ok) {
        return jsonResponse(
          { ok: true, reply: liteResult.reply, source: 'gemini' },
          200,
          corsHeaders,
        );
      }
      attemptResult = liteResult;
    }

    const finalStatus = attemptResult?.status || 502;
    const finalError = attemptResult?.error || 'Error consultando Gemini';
    return jsonResponse(
      {
        ok: false,
        status: finalStatus,
        error: finalError,
      },
      finalStatus,
      corsHeaders,
    );
  } catch (err) {
    const errorMessage =
      err && typeof err === 'object' && typeof err.message === 'string' && err.message.trim()
        ? err.message.trim().slice(0, 300)
        : 'Error de red consultando Gemini';
    return jsonResponse(
      {
        ok: false,
        status: 502,
        error: errorMessage,
      },
      502,
      corsHeaders,
    );
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const normalizedPathname = url.pathname.replace(/\/+$/, '') || '/';

    if (normalizedPathname === '/api/guide-chat') {
      return handleGuideChatRequest(request, env);
    }

    if (normalizedPathname.startsWith('/api/')) {
      return jsonResponse(
        { ok: false, status: 404, error: 'API route not found' },
        404,
      );
    }

    if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return jsonResponse(
      { ok: false, status: 500, error: 'ASSETS binding not configured' },
      500,
    );
  },
};
