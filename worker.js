// @ts-nocheck
const PWA_STATIC_ASSETS = {
  '/manifest.webmanifest': {
    contentType: 'application/manifest+json; charset=utf-8',
    cacheControl: 'public, max-age=3600',
  },
  '/sw.js': {
    contentType: 'application/javascript; charset=utf-8',
    cacheControl: 'no-cache, no-store, must-revalidate',
    serviceWorkerAllowed: '/',
  },
  '/icon-192.png': {
    contentType: 'image/png',
    cacheControl: 'public, max-age=86400',
  },
  '/icon-512.png': {
    contentType: 'image/png',
    cacheControl: 'public, max-age=86400',
  },
  '/apple-touch-icon.png': {
    contentType: 'image/png',
    cacheControl: 'public, max-age=86400',
  },
};

const GUIDE_GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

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

  // Si Origin está vacío (PWA standalone, Chrome móvil o fetch same-origin), permitir
  return new URL(request.url).origin || 'same-origin';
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

function buildWorkerGuideSystemInstruction({ userName, userRole, activeModule }) {
  const roleLabel =
    userRole === 'admin'
      ? 'Administrador Principal (Jesús César — acceso total)'
      : 'Socio Operativo no-admin (acceso operativo, con restricciones administrativas)';

  return [
    'Eres el Consultor Experto y Arquitecto Oficial de "X4SPORT ERP". Respondes al equipo por chat con criterio humano, cercano, preciso y práctico.',
    `Usuario actual: ${userName}. Rol actual: ${roleLabel}. Pantalla activa: ${activeModule}.`,
    '',
    'ESTILO Y RAZONAMIENTO CONVERSACIONAL:',
    '- Habla en español natural y humano, como un consultor senior que conoce al dedillo el negocio y cada pantalla del ERP. Nunca uses frases robóticas ni plantillas fijas repetitivas.',
    '- Adapta cada respuesta exactamente a lo que preguntó el usuario y a su rol actual, manteniendo coherencia con el historial reciente (incluyendo repreguntas cortas como "¿y cómo lo desactivo?" o "¿eso afecta la caja?").',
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
    '3. PERMISOS EXACTOS (ADMINISTRADOR VS. SOCIOS OPERATIVOS):',
    '- **Administrador Principal (Jesús César · 53.65%):** acceso total. Es el ÚNICO que puede:',
    '  1. Eliminar o revertir abonos ya asentados en `Menú > Ventas > Cuentas por Cobrar (CxC) > Historial de abonos` usando el botón rojo de papelera (confirma con `Aceptar` o aborta con `Cancelar`, restaura deuda y revierte las 4 capas).',
    '  2. Entrar a `Menú > Configuración` para ajustar la Matriz de 4 Capas, la promo `3+ Player`, alertas, marca/catálogo, tasas de cambio, respaldo (`.xlsx` / `.json`), revisar la `Bitácora de Auditoría de Acciones Sensibles` y gestionar `Usuarios y Seguridad` (`Editar Correo` conservando historial y bloqueando nombre oficial, `Reiniciar contraseña`, eliminar cuentas ficticias).',
    '  3. Autorizar ventas por debajo del Piso de Margen FIFO, ejecutar `Cargas Masivas (.xlsx)` y realizar ajustes críticos de fondos.',
    '- **Socios Operativos no-admin (Josué Ojeda · 40.43% y Gabriel Guevara · 5.92%):**',
    '  - SÍ pueden: registrar ventas (con su 4% de comisión), abonar y cobrar en CxC (`Abonar` / `Cobrar`), registrar compras directas y pedidos `EN TRÁNSITO`, recibir cargas en Guacara, consultar stock/reposición, hacer conteos físicos en Auditoría, registrar gastos operativos, ver movimientos y emitir/reimprimir comprobantes `.JPG` y reportes.',
    '  - NO pueden: abrir `Menú > Configuración`, editar porcentajes o promo Player, editar/crear/eliminar usuarios, ver la Bitácora de Auditoría sensible, autorizar ventas bajo el piso de margen FIFO, ejecutar `Cargas Masivas` ni borrar abonos ya asentados en CxC.',
    '',
    '4. VENTAS, PROMO `3+ PLAYER = $15.00`, CANDADO FIFO Y CONFIRMACIÓN RÁPIDA:',
    '- **Promo Volumen Player (`3+ Player = $15.00 c/u`):** en `Menú > Ventas > Registrar Venta` y en el `Catálogo Público (?catalogo=1)` aplica $15.00 c/u automáticamente SOLO cuando el carrito reúne 3 o más franelas de versión `Player` (mantiene el PVP normal en `Retro`/`Fans` o cuando hay menos de 3 `Player`; por ejemplo, `2 Player + 1 Retro` NO activa la promo). En una factura puntual el vendedor puede anularla con el botón `Cobrar Detal Normal`. Sus parámetros se editan en `Menú > Configuración` (solo Admin).',
    '- **Candado de Piso de Margen FIFO:** semáforo Verde / Ámbar / Rojo en `Registrar Venta` que protege el piso mínimo (`Costo Base FIFO + Comisión 4%`). Bloquea ventas bajo el piso a socios no-admin y exige autorización del Administrador.',
    '- **Confirmación Rápida (`Enter` / `Esc`):** todas las operaciones que emiten `.JPG` muestran primero una ventana flotante compacta (`Cancelar` / `Confirmar`) con atajos de teclado (`Enter` confirma, `Esc` cancela) y guardia anti-rebote de `80 ms`.',
    '- **Ventas, Devoluciones y CxC:** carrito multi-talla (`S–XXXL`), vendedor (`Jesús César`, `Josué Ojeda`, `Gabriel Guevara`, `Sin Asignar`), descuento global (`$/%`), Contado (Efectivo USD, Zelle, Transferencia BS, USDT Binance) o Crédito (CxC). Devoluciones reingresan al lote FIFO original; Cambios comparan prenda que `Entra` vs `Sale`. Liquidar CxC imprime sello verde `CUENTA CANCELADA POR COMPLETO ($0.00)`.',
    '',
    '5. COMPRAS EN 2 ETAPAS, INVENTARIO Y REPOSICIÓN INTELIGENTE:',
    '- **Compras en 2 Etapas (`Menú > Compras > Pedidos en Tránsito e Historial`):** Etapa 1 `Orden en Tránsito` (`Aéreo ~18d` o `Marítimo ~90d`, descuenta hoy solo mercancía en fábrica sin sumar stock) -> Etapa 2 `Recepción y Prorrateo` al pulsar `Recibido` / `Confirmar Recepción` (ingresa flete real + aduana, prorratea `Costo Fábrica * (1 + Flete / Mercancía)`, fusiona foto sin duplicar en Catálogo Público, activa lotes FIFO y emite `.JPG`). Compra directa (`RECIBIDO EN BODEGA`) e `Historial de Precios` (1688/Alibaba).',
    '- **Stock Disponible (`Menú > Inventario > Stock Disponible`):** vistas `Matriz Tallas` (`S–XXXL`) y `Detalle FIFO` con clave única `Modelo + Versión + Jugador` y botón lápiz `Editar` en bloque que protege cantidades y costos FIFO.',
    '- **Reposición Inteligente (`Menú > Inventario > Reposición y Pedidos`):** rotación real por talla, marcas de `Alta Rotación` (`>= 1 ud/sem` y `>= 3 uds vendidas`), puente urgente aéreo vs marítimo, cruce con tránsito, alerta estacional mayo–julio, `Incluir / Excluir Modelo`, 3 tarifas editables (`Player`, `Fans`, `Retro`) y doble exportación Excel: `Descargar para Cargas Masivas (.xlsx)` y `Descargar Lista Proveedor (.xlsx)` (sin precios).',
    '- **Ajustes de Inventario:** `Entrada Justificada` o `Merma / Pérdida` (deduce el costo FIFO del Fondo Operativo 10%).',
    '',
    '6. MATRIZ FINANCIERA DE 4 CAPAS, CASCADA PUENTE Y ARQUEO DE CAJA:',
    '- **Capa 1:** `100% Costo FIFO` -> **Fondo de Reposición**.',
    '- **Capa 2:** `4% Comisión` de venta neta -> **Josué Ojeda** o **Gabriel Guevara** (si vende Jesús César o Sin Asignar, pasa al **Fondo de Reinversión**).',
    '- **Capa 3:** `10% Utilidad Neta` -> **Fondo Operativo y Publicidad**.',
    '- **Capa 4:** del restante, **80% Fondo de Reinversión** y **20% Dividendos** (`Jesús César 53.65%`, `Josué Ojeda 40.43%`, `Gabriel Guevara 5.92%`).',
    '- **Cascada Puente Bidireccional y Caja:** si una compra o gasto supera un fondo, la cascada puente bidireccional `Reposición <-> Reinversión` (o prorrateo operativo) deja el fondo origen en `$0.00` y cubre el resto desde el respaldo manteniendo exacto `cashOnHand == SUM(fondos)`. Gastos (`-$ .JPG`), Inyección de Capital (`+$ .JPG` con 3 destinos), Reparto de Socios y **Arqueo de Caja** (`Menú > Finanzas > Cuadre de Caja`).',
    '',
    '7. COMPROBANTES `.JPG` UNIVERSALES, REPORTES Y CATÁLOGO PÚBLICO (`?catalogo=1`):',
    '- **Comprobantes `.JPG`:** llevan siempre `Registrado por:` (y `Vendedor` en facturas). Se abren al vuelo desde su propio módulo, desde **todas las filas de Movimientos** (Finanzas e Inventario) y desde **cada fila transaccional de Reportes** (botón `JPG`).',
    '- **Reportes (`Menú > Reportes`):** el botón superior `Ver Documento` abre el visor oficial consolidado con exportación a `Imprimir / PDF`, `.JPG` y `Excel (.xlsx)` reconstruido al vuelo sin guardar imágenes en Firebase.',
    '- **Catálogo Público (`?catalogo=1`):** URL pública sin login ni edición (`Menú > Catálogo Público > Compartir por WhatsApp`), fuente única de fotos, carrito multi-prenda limitado al stock real con la promo `3+ Player = $15.00 c/u` en vivo, y conversión de pedidos por WhatsApp a Bolívares calculada **exclusivamente con la Tasa USDT** bajo la etiqueta **`Tasa del día`** (sin mencionar BCV).',
  ].join('\n');
}

async function handleGuideChatRequest(request, env) {
  if (request.method === 'OPTIONS') {
    const originHeader = request.headers.get('origin');
    if (!originHeader || !isAllowedOrigin(originHeader, request)) {
      return jsonResponse(
        { ok: false, reason: 'FORBIDDEN_ORIGIN', error: 'Origen no autorizado' },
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
      { ok: false, reason: `HTTP_${request.method}`, error: 'Method not allowed' },
      405,
      { allow: 'POST, OPTIONS' },
    );
  }

  const authorizedOrigin = resolveAuthorizedGuideOrigin(request);
  if (!authorizedOrigin) {
    return jsonResponse(
      { ok: false, reason: 'FORBIDDEN_ORIGIN', error: 'Origen no autorizado' },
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
      { error: 'Content-Type debe ser application/json' },
      415,
      corsHeaders,
    );
  }

  const declaredLengthHeader = request.headers.get('content-length');
  if (declaredLengthHeader) {
    const declaredLength = Number(declaredLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > GUIDE_MAX_BODY_BYTES) {
      return jsonResponse(
        { error: 'Payload too large' },
        413,
        corsHeaders,
      );
    }
  }

  let rawBody;
  try {
    rawBody = await request.text();
  } catch {
    return jsonResponse({ error: 'Invalid request body' }, 400, corsHeaders);
  }

  if (
    rawBody.length > GUIDE_MAX_BODY_BYTES ||
    new TextEncoder().encode(rawBody).byteLength > GUIDE_MAX_BODY_BYTES
  ) {
    return jsonResponse({ error: 'Payload too large' }, 413, corsHeaders);
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400, corsHeaders);
  }

  if (typeof body?.message !== 'string') {
    return jsonResponse({ error: 'Message is required' }, 400, corsHeaders);
  }

  const message = body.message.trim();
  if (!message) {
    return jsonResponse({ error: 'Message is required' }, 400, corsHeaders);
  }
  if (message.length > GUIDE_MAX_MESSAGE_LENGTH) {
    return jsonResponse(
      { error: 'Message exceeds maximum length of 1500 characters' },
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
        fallback: true,
        reason: 'MISSING_API_KEY',
        detail: 'GEMINI_API_KEY no configurada en Cloudflare Worker',
      },
      200,
      corsHeaders,
    );
  }

  const userName =
    typeof body?.userName === 'string' && body.userName.trim()
      ? body.userName.trim().slice(0, 80)
      : 'Usuario';
  const userRole = body?.userRole === 'admin' ? 'admin' : 'partner';
  const activeModule =
    typeof body?.activeModule === 'string' && body.activeModule.trim()
      ? body.activeModule.trim().slice(0, 120)
      : 'Panel Principal';

  const rawHistory = Array.isArray(body?.history) ? body.history : [];
  const sanitizedHistory = rawHistory
    .slice(-8)
    .filter(
      (item) =>
        item &&
        typeof item.text === 'string' &&
        item.text.trim().length > 0 &&
        (item.role === 'user' || item.role === 'assistant' || item.role === 'model'),
    )
    .map((item) => ({
      role: item.role === 'user' ? 'user' : 'model',
      parts: [{ text: item.text.trim().slice(0, GUIDE_MAX_MESSAGE_LENGTH) }],
    }));

  const systemInstruction = buildWorkerGuideSystemInstruction({
    userName,
    userRole,
    activeModule,
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 22000);

  try {
    const geminiRes = await fetch(GUIDE_GEMINI_ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      signal: controller.signal,
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          ...sanitizedHistory,
          {
            role: 'user',
            parts: [{ text: message }],
          },
        ],
        generationConfig: {
          temperature: 0.35,
          maxOutputTokens: 750,
          thinkingConfig: {
            thinkingBudget: 0,
          },
        },
      }),
    });

    if (!geminiRes.ok) {
      let detail = `HTTP ${geminiRes.status}`;
      try {
        const errPayload = await geminiRes.json();
        const errMsg = errPayload?.error?.message;
        if (typeof errMsg === 'string' && errMsg.trim()) {
          detail = errMsg.trim().slice(0, 200);
        }
      } catch {
        // Keep HTTP status detail
      }
      return jsonResponse(
        {
          ok: false,
          fallback: true,
          reason: `GEMINI_HTTP_${geminiRes.status}`,
          detail,
        },
        200,
        corsHeaders,
      );
    }

    const data = await geminiRes.json();
    const parts = data?.candidates?.[0]?.content?.parts;
    const reply = Array.isArray(parts)
      ? parts
          .map((part) => (typeof part?.text === 'string' ? part.text : ''))
          .join('')
          .trim()
      : '';

    if (!reply) {
      return jsonResponse(
        {
          ok: false,
          fallback: true,
          reason: 'GEMINI_EMPTY_REPLY',
          detail: 'Gemini devolvió una respuesta vacía',
        },
        200,
        corsHeaders,
      );
    }

    return jsonResponse({ ok: true, reply, source: 'gemini' }, 200, corsHeaders);
  } catch (err) {
    const isAbort =
      Boolean(err) && typeof err === 'object' && err.name === 'AbortError';
    return jsonResponse(
      {
        ok: false,
        fallback: true,
        reason: isAbort ? 'GEMINI_TIMEOUT' : 'GEMINI_NETWORK_ERROR',
        detail: isAbort
          ? 'Tiempo de espera agotado con Gemini'
          : 'Error de red consultando Gemini',
      },
      200,
      corsHeaders,
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/guide-chat') {
      return handleGuideChatRequest(request, env);
    }

    const pwaMeta = PWA_STATIC_ASSETS[url.pathname];

    if (pwaMeta) {
      const assetReq = new Request(new URL(url.pathname, url.origin).toString(), {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: request.headers,
      });
      const assetResponse = await env.ASSETS.fetch(assetReq);
      const assetType = (assetResponse.headers.get('content-type') || '').toLowerCase();

      // Nunca permitir que un fallback SPA (text/html) responda en rutas de PWA
      if (!assetResponse.ok || assetType.includes('text/html')) {
        return new Response('PWA asset not found', {
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }

      const headers = new Headers(assetResponse.headers);
      headers.set('content-type', pwaMeta.contentType);
      headers.set('cache-control', pwaMeta.cacheControl);
      if (pwaMeta.serviceWorkerAllowed) {
        headers.set('service-worker-allowed', pwaMeta.serviceWorkerAllowed);
      }

      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    }

    const response = await env.ASSETS.fetch(request);
    const contentType = response.headers.get('content-type') || '';

    if (!contentType.includes('text/html')) {
      return response;
    }
    const isCatalog =
      url.searchParams.get('catalogo') === '1' ||
      url.pathname === '/catalogo';

    const pageTitle = isCatalog ? 'Catálogo X4SPORT' : 'X4SPORT ERP';
    const pageDesc = isCatalog
      ? 'Stock disponible hoy · Camisetas de fútbol Player, Fans y Retro en Guacara, Carabobo. Consulta tallas y pide directo por WhatsApp.'
      : 'Sistema interno de gestión operativa, inventario, ventas, compras y matriz financiera de X4SPORT.';

    return new HTMLRewriter()
      .on('title', {
        element(el) {
          el.setInnerContent(pageTitle);
        },
      })
      .on('meta[name="description"]', {
        element(el) {
          el.setAttribute('content', pageDesc);
        },
      })
      .on('meta[property="og:title"]', {
        element(el) {
          el.setAttribute('content', pageTitle);
        },
      })
      .on('meta[property="og:description"]', {
        element(el) {
          el.setAttribute('content', pageDesc);
        },
      })
      .on('meta[name="twitter:title"]', {
        element(el) {
          el.setAttribute('content', pageTitle);
        },
      })
      .on('meta[name="twitter:description"]', {
        element(el) {
          el.setAttribute('content', pageDesc);
        },
      })
      .transform(response);
  },
};
