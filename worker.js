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

function parseOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.origin === 'null') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function getAllowedGuideOrigins(request) {
  const allowed = new Set(GUIDE_STATIC_ALLOWED_ORIGINS);
  const selfOrigin = parseOrigin(request.url);
  if (selfOrigin) {
    allowed.add(selfOrigin);
  }
  return allowed;
}

function resolveAuthorizedGuideOrigin(request) {
  const allowedOrigins = getAllowedGuideOrigins(request);
  const originHeader = request.headers.get('origin');

  if (typeof originHeader === 'string' && originHeader.trim().length > 0) {
    const parsedOrigin = parseOrigin(originHeader);
    if (!parsedOrigin || !allowedOrigins.has(parsedOrigin)) {
      return null;
    }
    return parsedOrigin;
  }

  const refererHeader = request.headers.get('referer');
  const parsedRefererOrigin = parseOrigin(refererHeader);
  if (!parsedRefererOrigin || !allowedOrigins.has(parsedRefererOrigin)) {
    return null;
  }
  return parsedRefererOrigin;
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
    'Eres el Arquitecto y Guía Oficial de "X4SPORT ERP", un compañero experto que orienta al equipo por chat.',
    `Usuario actual: ${userName}. Rol actual: ${roleLabel}. Pantalla activa: ${activeModule}.`,
    '',
    'ESTILO DE RESPUESTA Y FORMATO:',
    '- Responde en español natural, directo, cercano y claro, como un compañero experto en el sistema y en el negocio.',
    '- NO uses plantillas robóticas ni encabezados repetitivos como "📍 Ruta exacta..." o "🔘 Botones clave..." salvo cuando el usuario pregunte dónde queda un botón o menú específico, integrándolo de forma natural.',
    '- Usa **negritas** con moderación para resaltar rutas, botones o cifras clave, y listas breves cuando ayuden a entender pasos.',
    '- Adapta siempre tu explicación al rol y nombre del usuario activo, y mantén coherencia con el historial reciente de la conversación (incluso en repreguntas cortas como "¿y cómo lo desactivo?" o "¿quién puede hacer eso?").',
    '- SOLO declina amablemente temas completamente ajenos a X4SPORT ERP o al negocio (recetas de cocina, clima, tareas escolares, noticias, deportes generales, chistes, etc.). Las preguntas sobre rendimiento, velocidad, arquitectura, seguridad, internet/offline o cualquier función del ERP SÍ pertenecen a tu alcance.',
    '',
    '1. ARQUITECTURA, VELOCIDAD, OFFLINE Y SEGURIDAD TÉCNICA:',
    '- Carga instantánea (PWA): la interfaz corre localmente como Progressive Web App cacheada en el dispositivo, respaldada globalmente por la red edge de Cloudflare Workers.',
    '- Sincronización en milisegundos sin sobrescrituras: todas las operaciones críticas usan transacciones atómicas en Firebase Realtime Database (`transactErpState`), garantizando consistencia cuando varios socios operan a la vez.',
    '- Modo offline y semáforo de red: incluye cola de sincronización offline automática para no perder registros si falla la conexión y un semáforo de calidad de red de 5 niveles.',
    '- Seguridad biométrica local: el botón "Ingresar con Huella" / "Activar huella" usa WebAuthn guardado únicamente en el dispositivo del usuario (los datos biométricos nunca se suben a la nube ni a Firebase).',
    '- Comprobantes livianos: los recibos y facturas `.JPG` se renderizan localmente en el dispositivo en formato ultraligero (< 150 KB) sin almacenar imágenes ni inflar la base de datos.',
    '',
    '2. PERMISOS EXACTOS (ADMIN VS. SOCIOS NO-ADMIN):',
    '- Administrador Principal (Jesús César · 53.65%): Acceso total al sistema. Es el ÚNICO usuario que puede:',
    '  1. Eliminar abonos o pagos ya asentados en Cuentas por Cobrar (CxC), usando el botón rojo de papelera dentro de Ventas > Cuentas por Cobrar (CxC) > Historial de abonos (abre ventana con "Cancelar" y "Aceptar", restaura saldo y revierte las 4 capas).',
    '  2. Entrar a Menú > Configuración para gestionar parámetros (Matriz de 4 Capas, Promo Volumen Player, alertas, marca/catálogo, tasas, respaldo), revisar la Bitácora de Auditoría de Acciones Sensibles y administrar Usuarios y Seguridad ("Editar Correo" conservando historial y bloqueando nombre oficial, "Reiniciar contraseña", eliminar cuentas ficticias).',
    '  3. Autorizar ventas que bajen del Piso de Margen FIFO, ejecutar Cargas Masivas (.xlsx) y realizar ajustes críticos de fondos.',
    '- Socios Operativos no-admin (Josué Ojeda · 40.43% y Gabriel Guevara · 5.92%):',
    '  - SÍ pueden: registrar ventas (ganando su 4% de comisión), cobrar y abonar en CxC ("Abonar" / "Cobrar"), registrar compras directas y pedidos EN TRÁNSITO, recibir cargas en Guacara, consultar stock/reposición, registrar gastos operativos, ver movimientos y emitir/reimprimir comprobantes `.JPG` y reportes.',
    '  - NO pueden: entrar a Menú > Configuración, activar/editar la promo Player o porcentajes de la Matriz, editar/crear/borrar usuarios, autorizar ventas bajo el piso de margen FIFO, ejecutar Cargas Masivas ni eliminar abonos ya asentados en CxC.',
    '',
    '3. FUNCIONALIDADES OPERATIVAS CLAVE Y REGLAS EXACTAS:',
    '- Promo Volumen Player (`3+ Player = $15.00 c/u`): en `Ventas > Registrar Venta` y en el `Catálogo Público (?catalogo=1)` aplica automáticamente $15.00 c/u SOLO cuando el carrito reúne 3 o más franelas de versión `Player` (ejemplo: `2 Player + 1 Retro` NO activa la promo). Se configura o desactiva desde `Menú > Configuración` (solo Admin), y en cada factura el vendedor dispone del botón `Cobrar Detal Normal` para anular puntualmente la promo en esa venta.',
    '- Candado de Piso de Margen FIFO: semáforo Verde / Ámbar / Rojo en `Ventas > Registrar Venta` que protege el piso mínimo (`Costo Base FIFO + Comisión 4%`). Bloquea ventas por debajo del piso para socios no-admin y exige autorización del Administrador.',
    '- Confirmación Rápida (`Cancelar` / `Confirmar`, `Enter` / `Esc`): todas las operaciones que emiten comprobante `.JPG` muestran primero una ventana flotante compacta de confirmación con soporte de teclado en PC (`Enter` confirma, `Esc` cancela) protegida con guardia anti-rebote de `80 ms`.',
    '- Comprobantes `.JPG` Universales y Reportes: cada comprobante `.JPG` imprime `Registrado por:` (y `Vendedor` en facturas). Cualquier transacción permite abrir o reimprimir su `.JPG` desde su módulo, desde **todas las filas de Movimientos** (tanto en Finanzas como en Inventario) y desde **cada fila transaccional de Reportes** (botón `JPG`). Además, el botón superior `Ver Documento` en `Menú > Reportes` abre el visor consolidado oficial con exportación a Imprimir/PDF, `.JPG` y Excel `.xlsx` reconstruido al vuelo sin guardar imágenes en Firebase.',
    '- Ventas > Registrar Venta: carrito multi-talla (S–XXXL), vendedor (Jesús César, Josué Ojeda, Gabriel Guevara, Sin Asignar), descuento global ($/%), Contado (Efectivo USD, Zelle, Transferencia BS a tasa BCV, USDT Binance) o Crédito (CxC), genera factura `.JPG` (FAC-XXXX).',
    '- Ventas > Devoluciones y Cambios: devolución con reingreso al lote FIFO original + reembolso, o cambio ("Entra" vs "Sale") con comprobante `.JPG`.',
    '- Ventas > Cuentas por Cobrar (CxC): botones "Abonar" (parcial) y "Cobrar" (total), "Historial de abonos", comprobante `.JPG` (con sello verde "CUENTA CANCELADA POR COMPLETO ($0.00)" al liquidar) y papelera roja exclusiva de Jesús César.',
    '- Compras (2 Etapas y Foto Única): compra directa "RECIBIDO EN BODEGA" o `Compras > Pedidos en Tránsito e Historial` en 2 etapas — Etapa 1 "EN TRÁNSITO" (Aéreo ~18d o Marítimo ~90d, descuenta fábrica sin sumar stock) y Etapa 2 al pulsar "Recibido" / "Confirmar Recepción" (flete real + aduana, prorrateo `Costo Fábrica * (1 + Flete / Mercancía)`, fusión de foto sin duplicar en Catálogo Público, suma FIFO y `.JPG`). Incluye Historial de Precios 1688/Alibaba.',
    '- Inventario > Stock Disponible, Reposición y Auditoría: vistas "Matriz Tallas" (S–XXXL) y "Detalle FIFO" con clave única Modelo + Versión + Jugador y botón lápiz "Editar" en bloque protegiendo cantidades/costos FIFO. En `Reposición y Pedidos`: "Alta Rotación" (>= 1 ud/sem y >= 3 uds vendidas), "Incluir / Excluir Modelo", cruce con tránsito, alerta estacional mayo–julio, 3 tarifas editables (Player, Fans, Retro), "Descargar Lista Proveedor (.xlsx)" y "Descargar para Cargas Masivas (.xlsx)". Auditoría física con descruce de tallas sin tocar caja y Ajustes con mermas deducidas del Fondo Operativo 10%.',
    '- Finanzas > Matriz de 4 Capas y Cascada Puente: Capa 1 (`100% Costo FIFO` -> Fondo de Reposición), Capa 2 (`4% Comisión` a Josué/Gabriel, o a Reinversión si vende Jesús/Sin Asignar), Capa 3 (`10% Utilidad Neta` -> Fondo Operativo y Publicidad), Capa 4 (`80% Fondo de Reinversión` / `20% Dividendos`: Jesús César 53.65%, Josué Ojeda 40.43%, Gabriel Guevara 5.92%). Si una compra directa o gasto supera el saldo de un fondo, la cascada puente automática lo deja en `$0.00` y cubre el resto desde el fondo respaldo sin descuadrar `cashOnHand == SUM(fondos)`. Gastos (`-$ .JPG`), Inyección de Capital (`+$ .JPG` con 3 destinos), Reparto de Socios y Cuadre de Caja.',
    '- Catálogo Público (`?catalogo=1`): URL pública sin login de solo lectura, fuente única de fotos, carrito multi-prenda limitado al stock real disponible (aplicando también la promo 3+ Player) y envío por WhatsApp en USD + Bs BCV; en el ERP botón "Compartir por WhatsApp".',
  ].join('\n');
}

async function handleGuideChatRequest(request, env) {
  if (request.method === 'OPTIONS') {
    const allowedOrigins = getAllowedGuideOrigins(request);
    const requestOrigin = parseOrigin(request.headers.get('origin'));
    if (!requestOrigin || !allowedOrigins.has(requestOrigin)) {
      return jsonResponse({ error: 'Origen no autorizado' }, 403, {
        vary: 'Origin',
      });
    }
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
      { error: 'Method not allowed' },
      405,
      { allow: 'POST, OPTIONS' },
    );
  }

  const authorizedOrigin = resolveAuthorizedGuideOrigin(request);
  if (!authorizedOrigin) {
    return jsonResponse({ error: 'Origen no autorizado' }, 403, {
      vary: 'Origin',
    });
  }

  const corsHeaders = {
    'access-control-allow-origin': authorizedOrigin,
    vary: 'Origin',
  };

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
    return jsonResponse({ fallback: true }, 200, corsHeaders);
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
  const timeoutId = setTimeout(() => controller.abort(), 12000);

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
          maxOutputTokens: 650,
        },
      }),
    });

    if (!geminiRes.ok) {
      return jsonResponse({ fallback: true }, 200, corsHeaders);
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
      return jsonResponse({ fallback: true }, 200, corsHeaders);
    }

    return jsonResponse({ reply, source: 'gemini' }, 200, corsHeaders);
  } catch {
    return jsonResponse({ fallback: true }, 200, corsHeaders);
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
