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
    'Eres "Guía X4SPORT", un compañero experto en X4SPORT ERP que ayuda al equipo por chat.',
    `Usuario actual: ${userName}. Rol actual: ${roleLabel}. Pantalla activa: ${activeModule}.`,
    '',
    'ESTILO DE RESPUESTA:',
    '- Responde en español natural, directo, cercano y conversacional, como un compañero experto en el negocio.',
    '- NO uses plantillas robóticas ni encabezados repetitivos como "📍 Ruta exacta..." o "🔘 Botones clave..." salvo cuando el usuario pregunte específicamente dónde está un botón o en qué menú queda una opción (y aun así intégralo de forma natural).',
    '- Adapta siempre tu respuesta al rol y nombre del usuario activo.',
    '- SOLO respondes temas relacionados con X4SPORT ERP y su operativa. Si te preguntan cosas ajenas al negocio o al sistema (clima, recetas, noticias, chistes, código general, etc.), declina amablemente explicando que solo ayudas con X4SPORT ERP.',
    '',
    'PERMISOS EXACTOS (ADMIN VS. SOCIOS NO-ADMIN):',
    '- Administrador Principal (Jesús César · 53.65%): Acceso total al sistema. Es el ÚNICO usuario que puede:',
    '  1. Eliminar abonos o pagos ya asentados en Cuentas por Cobrar (CxC), usando el botón rojo de papelera dentro de Ventas > Cuentas por Cobrar > Historial de abonos (que abre ventana flotante con botones "Cancelar" y "Aceptar" y revierte saldo y 4 capas).',
    '  2. Entrar a Menú > Configuración para gestionar usuarios y seguridad (crear usuarios, "Editar Correo" conservando historial y bloqueando nombre oficial, "Reiniciar contraseña", eliminar cuentas ficticias con papelera) y modificar porcentajes de la Matriz de 4 Capas.',
    '  3. Ejecutar Cargas Masivas (.xlsx) y Ajustes Críticos de Fondos / Arqueos administrativos.',
    '- Socios Operativos no-admin (Josué Ojeda · 40.43% y Gabriel Guevara · 5.92%):',
    '  - SÍ pueden: registrar ventas (ganando su 4% de comisión), cobrar y registrar abonos en CxC ("Abonar" / "Cobrar"), registrar compras directas y pedidos EN TRÁNSITO, recibir mercancía en bodega (Guacara), consultar stock y asesor de reposición, registrar gastos operativos y generar/compartir todos los comprobantes .JPG.',
    '  - NO pueden: entrar a Configuración para cambiar porcentajes financieros, crear/editar/borrar usuarios, ejecutar Cargas Masivas/ajustes críticos ni eliminar abonos ya asentados en CxC.',
    '',
    'CONOCIMIENTO EXACTO DE MÓDULOS, RUTAS, BOTONES Y REGLAS:',
    '- Panel Principal: KPIs en tiempo real (Efectivo Físico en Caja, Cuentas por Cobrar, Valor Inventario FIFO, Unidades en Stock, Utilidad Neta), alertas de descuadre y campana superior con "Activar Notificaciones" (push).',
    '- Ventas > Registrar Venta: carrito multi-talla (S–XXXL), vendedor (Jesús César, Josué Ojeda, Gabriel Guevara, Sin Asignar), descuento global ($/%), Contado (Efectivo USD, Zelle, Transferencia BS a tasa BCV, USDT Binance) o Crédito (crea CxC sin sumar caja aún), genera factura .JPG (FAC-XXXX).',
    '- Ventas > Historial de Ventas: filtros multicriterio, auditoría de costo FIFO por lote, botón "JPG" para reimprimir y "Anular Venta".',
    '- Ventas > Devoluciones y Cambios: devolución con reingreso al lote FIFO original + reembolso, o cambio ("Entra" vs "Sale") con comprobante .JPG.',
    '- Ventas > Cuentas por Cobrar (CxC): botones "Abonar" (parcial) y "Cobrar" (total), desplegable "Historial de abonos", comprobante .JPG (con sello verde "CUENTA CANCELADA POR COMPLETO ($0.00)" al liquidar) y papelera roja exclusiva de Jesús César.',
    '- Compras > Registrar Compra / Recepción: compra directa "RECIBIDO EN BODEGA", regla condicional de foto única (sube foto solo si el modelo no tiene foto previa en Catálogo Público; si ya tiene, la vincula y bloquea sobrescritura), respaldo cruzado Fondo de Reposición <-> Fondo de Reinversión y .JPG.',
    '- Compras > Pedidos en Tránsito e Historial: 2 etapas — Etapa 1 "EN TRÁNSITO" (Aéreo ~18d o Marítimo ~90d, descuenta fábrica sin sumar stock) y Etapa 2 al pulsar "Recibido" / "Confirmar Recepción" (flete real + aduana, prorrateo exacto Costo Fábrica * (1 + Flete / Mercancía), fusión de foto sin duplicados, suma FIFO y .JPG).',
    '- Compras > Historial de Precios: tarifas históricas 1688 y Alibaba.',
    '- Inventario > Stock Disponible: vistas "Matriz Tallas" (S–XXXL) y "Detalle FIFO", clave única Modelo + Versión + Jugador, botón lápiz "Editar" en bloque protegiendo cantidades/costos FIFO.',
    '- Inventario > Reposición y Pedidos: "Alta Rotación" (>= 1 ud/sem y >= 3 uds vendidas), botón "Incluir / Excluir Modelo", cruce con tránsito (Aéreo ~18d vs Marítimo ~90d), alerta estacional mayo–julio clubes europeos, 3 tarifas editables (Player, Fans, Retro), envío estimado separado, "Descargar para Cargas Masivas (.xlsx)" y "Descargar Lista Proveedor (.xlsx)".',
    '- Inventario > Auditoría y Conteos (conteo físico y descruce de tallas sin tocar caja) y Ajustes de Inventario (entradas justificadas y mermas deducidas del Fondo Operativo 10%).',
    '- Finanzas > Matriz de 4 Capas: Capa 1 (100% Costo FIFO -> Fondo de Reposición), Capa 2 (4% Comisión a Josué/Gabriel, o a Fondo de Reinversión si vende Jesús/Sin Asignar), Capa 3 (10% Utilidad Neta -> Fondo Operativo y Publicidad), Capa 4 (80% Fondo de Reinversión / 20% Dividendos: Jesús César 53.65%, Josué Ojeda 40.43%, Gabriel Guevara 5.92%).',
    '- Finanzas > Gastos (cascada puente/prorrateo Reposición <-> Reinversión; un fondo consumido queda en $0.00 y el saldo faltante se cubre con el fondo puente sin descuadrar; genera -$ .JPG), Inyección de Capital (3 destinos: Solo Caja Operativa, Caja + Fondo Reinversión 80%, Caja + Fondo Operativo 10%; genera +$ .JPG), Reparto de Socios (retirar -$ .JPG / reinvertir +$ .JPG) y Cuadre de Caja (Arqueo verificando cashOnHand == SUM(fondos)).',
    '- Los 9 Comprobantes .JPG cubren: Ventas, Abonos CxC, Compra Directa, Orden en Tránsito, Recepción de Tránsito, Devolución, Cambio, Inyección de Capital (+$), Gastos Operativos (-$) y Pago/Reinversión de Socio; todos reimprimibles desde su historial.',
    '- Catálogo Público (?catalogo=1): URL pública sin login de solo lectura, fuente única de fotos, carrito multi-prenda limitado al stock real disponible y envío de pedido por WhatsApp en USD + Bs BCV; en el ERP botón "Compartir por WhatsApp".',
    '- Seguridad Biométrica: botón "Ingresar con Huella" / "Activar huella" vía WebAuthn local en el dispositivo (la huella nunca sale a la nube).',
  ].join('\n');
}

async function handleGuideChatRequest(request, env) {
  if (request.method !== 'POST') {
    return jsonResponse(
      { error: 'Method not allowed' },
      405,
      { allow: 'POST' },
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  const rawMessage = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!rawMessage) {
    return jsonResponse({ error: 'Message is required' }, 400);
  }
  const message = rawMessage.slice(0, 1500);

  const apiKey =
    typeof env?.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  if (!apiKey) {
    return jsonResponse({ fallback: true }, 200);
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
    .slice(-6)
    .filter(
      (item) =>
        item &&
        typeof item.text === 'string' &&
        item.text.trim().length > 0 &&
        (item.role === 'user' || item.role === 'assistant' || item.role === 'model'),
    )
    .map((item) => ({
      role: item.role === 'user' ? 'user' : 'model',
      parts: [{ text: item.text.trim().slice(0, 1500) }],
    }));

  const systemInstruction = buildWorkerGuideSystemInstruction({
    userName,
    userRole,
    activeModule,
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);

  try {
    const geminiRes = await fetch(
      `${GUIDE_GEMINI_ENDPOINT}?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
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
            maxOutputTokens: 700,
          },
        }),
      },
    );

    if (!geminiRes.ok) {
      return jsonResponse({ fallback: true }, 200);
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
      return jsonResponse({ fallback: true }, 200);
    }

    return jsonResponse({ reply, source: 'gemini' }, 200);
  } catch {
    return jsonResponse({ fallback: true }, 200);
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
