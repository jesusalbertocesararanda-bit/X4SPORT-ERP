import type { SubModuleId } from '../types/erp';
import type { ERPUser } from './auth';
import { getBreadcrumbParts } from './navigation';

type UserRole = ERPUser['role'];

export const GUIDE_BUBBLE_STORAGE_KEY = 'x4sport_erp_guide_bubble_enabled';
export const GUIDE_BUBBLE_POS_STORAGE_KEY = 'x4sport_erp_guide_bubble_pos';
export const GUIDE_CHAT_STORAGE_KEY_PREFIX = 'x4sport_erp_guide_chat_v1';
export const GUIDE_INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutos
export const GUIDE_MODEL_NAME = 'gemini-2.5-flash';
export const GUIDE_CHAT_API_PATH = '/api/guide-chat';

export const GUIDE_BUBBLE_SIZE = 56;
export const GUIDE_VIEWPORT_MARGIN = 12;
export const GUIDE_DEFAULT_EDGE_OFFSET = 16;
export const GUIDE_DRAG_THRESHOLD_PX = 6;

export interface ErpGuideBubblePosition {
  side: 'left' | 'right';
  top: number;
}

export const ERP_GUIDE_QUICK_CHIPS: readonly string[] = [
  '¿Cómo recibo un pedido en tránsito?',
  '¿Dónde elimino un abono CxC?',
  '¿Cómo funciona la Matriz de 4 Capas?',
  '¿Cómo comparto el catálogo por WhatsApp?',
] as const;

export interface ErpGuideMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  source?: 'local' | 'gemini';
}

export interface ErpGuideSessionState {
  messages: ErpGuideMessage[];
  lastInteractionAt: number | null;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface TextFormatSegment {
  text: string;
  bold: boolean;
}

export function parseGuideBoldSegments(text: string): TextFormatSegment[] {
  if (!text) return [];
  const segments: TextFormatSegment[] = [];
  const boldRegex = /\*\*((?:(?!\*\*|\n).)+)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = boldRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: text.slice(lastIndex, match.index),
        bold: false,
      });
    }
    segments.push({
      text: match[1],
      bold: true,
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({
      text: text.slice(lastIndex),
      bold: false,
    });
  }

  return segments;
}

export interface ErpKnowledgeEntry {
  id: string;
  title: string;
  route: string;
  subModuleId?: SubModuleId;
  requiredRole?: 'all' | 'admin';
  buttons: string[];
  summary: string;
  steps: string[];
  keywords: string[];
  phrases: string[];
}

function getSafeLocalStorage(customStorage?: StorageLike): StorageLike | null {
  if (customStorage) return customStorage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getGuideBubbleEnabled(customStorage?: StorageLike): boolean {
  const storage = getSafeLocalStorage(customStorage);
  if (!storage) return true;
  try {
    const raw = storage.getItem(GUIDE_BUBBLE_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setGuideBubbleEnabled(
  enabled: boolean,
  customStorage?: StorageLike,
): void {
  const storage = getSafeLocalStorage(customStorage);
  if (!storage) return;
  try {
    storage.setItem(GUIDE_BUBBLE_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

export function loadGuideBubblePosition(
  customStorage?: StorageLike,
): ErpGuideBubblePosition | null {
  const storage = getSafeLocalStorage(customStorage);
  if (!storage) return null;
  try {
    const raw = storage.getItem(GUIDE_BUBBLE_POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ErpGuideBubblePosition>;
    if (
      (parsed.side === 'left' || parsed.side === 'right') &&
      typeof parsed.top === 'number' &&
      Number.isFinite(parsed.top)
    ) {
      return {
        side: parsed.side,
        top: Math.round(parsed.top),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveGuideBubblePosition(
  pos: ErpGuideBubblePosition,
  customStorage?: StorageLike,
): void {
  const storage = getSafeLocalStorage(customStorage);
  if (!storage) return;
  try {
    storage.setItem(
      GUIDE_BUBBLE_POS_STORAGE_KEY,
      JSON.stringify({
        side: pos.side,
        top: Math.round(pos.top),
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clampBubblePosition(
  left: number,
  top: number,
  viewportWidth: number,
  viewportHeight: number,
  bubbleSize: number = GUIDE_BUBBLE_SIZE,
  margin: number = GUIDE_VIEWPORT_MARGIN,
): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewportWidth - bubbleSize - margin);
  const maxTop = Math.max(margin, viewportHeight - bubbleSize - margin);
  return {
    left: Math.min(Math.max(margin, Math.round(left)), maxLeft),
    top: Math.min(Math.max(margin, Math.round(top)), maxTop),
  };
}

export function resolveRestingBubbleCoords(
  savedPos: ErpGuideBubblePosition | null,
  viewportWidth: number,
  viewportHeight: number,
  bubbleSize: number = GUIDE_BUBBLE_SIZE,
): { left: number; top: number; side: 'left' | 'right' } {
  if (!savedPos) {
    const defaultLeft = Math.max(
      GUIDE_VIEWPORT_MARGIN,
      viewportWidth - bubbleSize - GUIDE_DEFAULT_EDGE_OFFSET,
    );
    const defaultTop = Math.max(
      GUIDE_VIEWPORT_MARGIN,
      viewportHeight - bubbleSize - GUIDE_DEFAULT_EDGE_OFFSET,
    );
    return {
      left: defaultLeft,
      top: defaultTop,
      side: 'right',
    };
  }

  const edgeLeft =
    savedPos.side === 'left'
      ? GUIDE_VIEWPORT_MARGIN
      : Math.max(
          GUIDE_VIEWPORT_MARGIN,
          viewportWidth - bubbleSize - GUIDE_VIEWPORT_MARGIN,
        );
  const clamped = clampBubblePosition(
    edgeLeft,
    savedPos.top,
    viewportWidth,
    viewportHeight,
    bubbleSize,
    GUIDE_VIEWPORT_MARGIN,
  );
  return {
    left: clamped.left,
    top: clamped.top,
    side: savedPos.side,
  };
}

export function snapBubbleToEdge(
  currentLeft: number,
  currentTop: number,
  viewportWidth: number,
  viewportHeight: number,
  bubbleSize: number = GUIDE_BUBBLE_SIZE,
  margin: number = GUIDE_VIEWPORT_MARGIN,
): ErpGuideBubblePosition {
  const centerX = currentLeft + bubbleSize / 2;
  const side: 'left' | 'right' = centerX < viewportWidth / 2 ? 'left' : 'right';
  const clamped = clampBubblePosition(
    currentLeft,
    currentTop,
    viewportWidth,
    viewportHeight,
    bubbleSize,
    margin,
  );
  return {
    side,
    top: clamped.top,
  };
}

export function computeAdaptiveChatWindowRect(
  bubbleCoords: { left: number; top: number; side: 'left' | 'right' },
  viewportWidth: number,
  viewportHeight: number,
  bubbleSize: number = GUIDE_BUBBLE_SIZE,
  margin: number = GUIDE_VIEWPORT_MARGIN,
): { left: number; top: number; width: number; height: number } {
  const maxAvailableWidth = Math.max(200, viewportWidth - margin * 2);
  const width = Math.min(340, maxAvailableWidth);

  const maxAvailableHeight = Math.max(220, viewportHeight - margin * 2);
  const height = Math.min(
    450,
    Math.max(220, Math.floor(viewportHeight * 0.74)),
    maxAvailableHeight,
  );

  const idealLeft =
    bubbleCoords.side === 'left'
      ? margin
      : viewportWidth - width - margin;
  const maxLeft = Math.max(margin, viewportWidth - width - margin);
  const left = Math.min(Math.max(margin, idealLeft), maxLeft);

  const bubbleCenterY = bubbleCoords.top + bubbleSize / 2;
  const idealTop =
    bubbleCenterY >= viewportHeight / 2
      ? bubbleCoords.top + bubbleSize - height
      : bubbleCoords.top;
  const maxTop = Math.max(margin, viewportHeight - height - margin);
  const top = Math.min(Math.max(margin, idealTop), maxTop);

  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.round(width),
    height: Math.round(height),
  };
}

export function getGuideChatStorageKey(userId?: string): string {
  const safeId = (userId ?? 'anon').trim() || 'anon';
  return `${GUIDE_CHAT_STORAGE_KEY_PREFIX}_${safeId}`;
}

export function buildInitialGreeting(
  userName: string,
  userRole: UserRole = 'partner',
): ErpGuideMessage {
  const cleanName = userName.trim() || 'Usuario';
  const roleHint =
    userRole === 'admin'
      ? ' Tienes acceso de Administrador (incluye Configuración y reversos en CxC).'
      : ' Tienes acceso de Socio operativo (las acciones exclusivas de Admin te las indicaré con claridad).';

  return {
    id: 'guide-greeting',
    role: 'assistant',
    text: `Hola, ${cleanName} 👋 Soy tu guía de X4SPORT ERP. Pregúntame dónde está cualquier botón, ruta o cómo hacer una operación.${roleHint}`,
    timestamp: Date.now(),
    source: 'local',
  };
}

export function isGuideSessionExpired(
  lastInteractionAt: number | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (typeof lastInteractionAt !== 'number' || !Number.isFinite(lastInteractionAt)) {
    return false;
  }
  return nowMs - lastInteractionAt >= GUIDE_INACTIVITY_TIMEOUT_MS;
}

export function loadGuideChatSession(
  userId: string,
  userName: string,
  userRole: UserRole = 'partner',
  nowMs: number = Date.now(),
  customStorage?: StorageLike,
): ErpGuideSessionState {
  const greeting = buildInitialGreeting(userName, userRole);
  const storage = getSafeLocalStorage(customStorage);
  if (!storage) {
    return { messages: [greeting], lastInteractionAt: null };
  }

  const key = getGuideChatStorageKey(userId);
  try {
    const raw = storage.getItem(key);
    if (!raw) {
      return { messages: [greeting], lastInteractionAt: null };
    }
    const parsed = JSON.parse(raw) as Partial<ErpGuideSessionState>;
    if (isGuideSessionExpired(parsed.lastInteractionAt, nowMs)) {
      storage.removeItem(key);
      return { messages: [greeting], lastInteractionAt: null };
    }
    const validMessages = Array.isArray(parsed.messages)
      ? parsed.messages.filter(
          (m): m is ErpGuideMessage =>
            Boolean(m) &&
            typeof m.id === 'string' &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.text === 'string' &&
            typeof m.timestamp === 'number',
        )
      : [];

    if (validMessages.length === 0) {
      return { messages: [greeting], lastInteractionAt: null };
    }

    return {
      messages: validMessages,
      lastInteractionAt:
        typeof parsed.lastInteractionAt === 'number'
          ? parsed.lastInteractionAt
          : null,
    };
  } catch {
    return { messages: [greeting], lastInteractionAt: null };
  }
}

export function saveGuideChatSession(
  userId: string,
  session: ErpGuideSessionState,
  customStorage?: StorageLike,
): void {
  const storage = getSafeLocalStorage(customStorage);
  if (!storage) return;
  try {
    storage.setItem(
      getGuideChatStorageKey(userId),
      JSON.stringify({
        messages: session.messages.slice(-40),
        lastInteractionAt: session.lastInteractionAt,
      }),
    );
  } catch {
    // Ignore storage write failure
  }
}

export function clearGuideChatSession(
  userId: string,
  customStorage?: StorageLike,
): void {
  const storage = getSafeLocalStorage(customStorage);
  if (!storage) return;
  try {
    storage.removeItem(getGuideChatStorageKey(userId));
  } catch {
    // Ignore storage removal failure
  }
}

export const ERP_KNOWLEDGE_BASE: ErpKnowledgeEntry[] = [
  {
    id: 'dashboard',
    title: 'Panel Principal (KPIs y Notificaciones)',
    route: 'Menú > Panel Principal',
    subModuleId: 'dashboard',
    requiredRole: 'all',
    buttons: ['Activar Notificaciones', 'Sincronizar Tasas', 'Ver Stock', 'Ver CxC'],
    summary:
      'Muestra los indicadores en tiempo real: Efectivo Físico en Caja, Cuentas por Cobrar, Valor Inventario FIFO, Unidades en Stock, Utilidad Neta y alertas de descuadre.',
    steps: [
      'En el Panel Principal revisas la salud financiera y el estado de las tasas (BCV, Binance, Paralelo).',
      'En la barra superior derecha, toca la campana de alertas y pulsa "Activar Notificaciones" para recibir avisos push del sistema en tu dispositivo.',
    ],
    keywords: [
      'panel',
      'dashboard',
      'inicio',
      'kpi',
      'efectivo fisico',
      'notificaciones',
      'campana',
      'push',
      'descuadre',
      'alerta',
    ],
    phrases: ['panel principal', 'activar notificaciones', 'campana de alertas'],
  },
  {
    id: 'ventas-registrar',
    title: 'Registrar Venta (Contado y Crédito)',
    route: 'Menú > Ventas > Registrar Venta',
    subModuleId: 'ventas-registrar',
    requiredRole: 'all',
    buttons: ['Agregar al Carrito', 'Confirmar Venta', 'Factura .JPG'],
    summary:
      'Permite vender múltiples prendas y tallas (S–XXXL) en un solo carrito, elegir vendedor, aplicar descuento global ($ o %) y cobrar al Contado o a Crédito.',
    steps: [
      'Ve a Menú > Ventas > Registrar Venta.',
      'Agrega las camisas y tallas (S a XXXL) al carrito multi-talla.',
      'Selecciona el vendedor (Jesús César, Josué Ojeda, Gabriel Guevara o Sin Asignar) y aplica descuento global ($ o %) si corresponde.',
      'Elige modalidad Contado (Efectivo USD, Zelle, Transferencia BS a tasa BCV, USDT Binance) o Crédito (crea cuenta en CxC).',
      'Al confirmar, el sistema descuenta inventario FIFO, reparte la Matriz de 4 Capas y genera automáticamente la factura .JPG (FAC-XXXX).',
    ],
    keywords: [
      'venta',
      'vender',
      'registrar venta',
      'carrito',
      'talla',
      'descuento',
      'contado',
      'credito',
      'zelle',
      'binance',
      'transferencia',
      'bcv',
      'factura',
      'fac-',
      'vendedor',
    ],
    phrases: ['registrar venta', 'hacer una venta', 'venta a credito', 'vender prenda'],
  },
  {
    id: 'ventas-historial',
    title: 'Historial de Ventas y Reimpresión JPG',
    route: 'Menú > Ventas > Historial de Ventas',
    subModuleId: 'ventas-historial',
    requiredRole: 'all',
    buttons: ['JPG', 'Ver Detalle FIFO', 'Anular Venta'],
    summary:
      'Consulta todas las ventas registradas con filtros multicriterio, auditoría del costo FIFO por lote y reimpresión de factura gráfica.',
    steps: [
      'Entra en Menú > Ventas > Historial de Ventas.',
      'Filtra por fecha, cliente, vendedor, método de pago o número de factura.',
      'Pulsa el botón "JPG" en cualquier fila para reimprimir al instante el comprobante gráfico .JPG.',
    ],
    keywords: [
      'historial ventas',
      'reimprimir',
      'factura jpg',
      'auditoria fifo',
      'anular venta',
      'buscar venta',
    ],
    phrases: ['historial de ventas', 'reimprimir factura', 'buscar una venta'],
  },
  {
    id: 'ventas-devoluciones',
    title: 'Devoluciones y Cambios',
    route: 'Menú > Ventas > Devoluciones y Cambios',
    subModuleId: 'ventas-devoluciones',
    requiredRole: 'all',
    buttons: ['Procesar Devolución', 'Procesar Cambio', 'JPG'],
    summary:
      'Registra devoluciones con reingreso al lote FIFO original y reembolso, o cambios comparando prenda que Entra vs prenda que Sale.',
    steps: [
      'Ve a Menú > Ventas > Devoluciones y Cambios.',
      'Selecciona la venta original e indica si es Devolución (reingresa al lote FIFO original y devuelve monto) o Cambio (prenda que Entra vs prenda que Sale).',
      'Al confirmar se recalcula la diferencia y se genera el comprobante .JPG.',
    ],
    keywords: [
      'devolucion',
      'devoluciones',
      'cambio',
      'cambios',
      'entra',
      'sale',
      'reembolso',
      'reingreso',
    ],
    phrases: ['hacer una devolucion', 'cambiar talla', 'devoluciones y cambios'],
  },
  {
    id: 'ventas-cxc',
    title: 'Cuentas por Cobrar (CxC) y Eliminación de Abonos',
    route: 'Menú > Ventas > Cuentas por Cobrar (CxC)',
    subModuleId: 'ventas-cxc',
    requiredRole: 'all',
    buttons: [
      'Abonar',
      'Cobrar',
      'Historial de abonos',
      'Papelera roja (Eliminar abono — solo Admin)',
      'Cancelar',
      'Aceptar',
      'JPG',
    ],
    summary:
      'Gestiona deudas de clientes: registrar abonos parciales, cobrar saldo total (con sello verde CUENTA CANCELADA POR COMPLETO $0.00 en el .JPG) y revertir abonos (solo Administrador).',
    steps: [
      'Ve a Menú > Ventas > Cuentas por Cobrar (CxC).',
      'Para registrar un pago usa el botón "Abonar" (pago parcial) o "Cobrar" (liquidar deuda completa).',
      'Para eliminar/revertir un abono (EXCLUSIVO usuario Administrador Jesús César): despliega "Historial de abonos" dentro de la cuenta del cliente.',
      'Pulsa el botón rojo de papelera junto al abono que deseas revertir.',
      'Confirma en la ventana flotante pulsando "Aceptar" (o "Cancelar" para abortar). Esto restaura la deuda pendiente y revierte la distribución en las 4 capas financieras.',
    ],
    keywords: [
      'cxc',
      'cuentas por cobrar',
      'abono',
      'abonar',
      'cobrar',
      'eliminar abono',
      'borrar abono',
      'revertir pago',
      'papelera',
      'historial de abonos',
      'deuda',
      'cancelada por completo',
    ],
    phrases: [
      'eliminar un abono',
      'borrar abono',
      'cuentas por cobrar',
      'cobrar deuda',
      'historial de abonos',
    ],
  },
  {
    id: 'compras-registrar',
    title: 'Registrar Compra Directa / Recepción en Bodega',
    route: 'Menú > Compras > Registrar Compra / Recepción',
    subModuleId: 'compras-registrar',
    requiredRole: 'all',
    buttons: ['Registrar Compra', 'Subir Foto', 'JPG'],
    summary:
      'Registra compras recibidas directo en bodega (RECIBIDO EN BODEGA) usando respaldo cruzado Fondo de Reposición <-> Fondo de Reinversión y regla condicional de fotos.',
    steps: [
      'Ingresa a Menú > Compras > Registrar Compra / Recepción.',
      'Indica modelo, versión, talla, cantidad, costo de fábrica y flete.',
      'Regla de foto: si el modelo es nuevo sin foto previa en el Catálogo Público, puedes subirla aquí; si ya tiene foto cargada, el sistema la vincula automáticamente y bloquea sobrescribirla.',
      'Si el Fondo de Reposición no alcanza, el sistema aplica respaldo cruzado automático con el Fondo de Reinversión.',
      'Al guardar se crean lotes FIFO y se genera el comprobante .JPG.',
    ],
    keywords: [
      'registrar compra',
      'compra directa',
      'recibido en bodega',
      'respaldo cruzado',
      'foto modelo',
      'lote fifo',
      'bodega',
    ],
    phrases: ['registrar compra', 'compra directa', 'subir foto en compra'],
  },
  {
    id: 'compras-transito',
    title: 'Pedidos en Tránsito y Confirmación de Recepción',
    route: 'Menú > Compras > Pedidos en Tránsito e Historial',
    subModuleId: 'compras-transito',
    requiredRole: 'all',
    buttons: ['Registrar en Tránsito', 'Recibido', 'Confirmar Recepción', 'JPG'],
    summary:
      'Controla importaciones en 2 etapas: envío EN TRÁNSITO (Aéreo ~18d o Marítimo ~90d) y recepción final con prorrateo real de flete y aduana.',
    steps: [
      'Ve a Menú > Compras > Pedidos en Tránsito e Historial.',
      'Etapa 1 (EN TRÁNSITO): al crear el pedido aéreo (~18 días) o marítimo (~90 días), solo se descuenta el costo de fábrica sin sumar stock disponible.',
      'Etapa 2 (Recibir pedido): ubica el lote en tránsito y pulsa el botón "Recibido" / "Confirmar Recepción".',
      'Ingresa el flete real + aduana pagados; el sistema prorratea el costo unitario con la fórmula Costo Fábrica * (1 + Flete / Mercancía).',
      'Fusiona la foto sin duplicados en el Catálogo Público, suma el stock FIFO y genera el comprobante .JPG.',
    ],
    keywords: [
      'transito',
      'pedido en transito',
      'recibir pedido',
      'confirmar recepcion',
      'recibido',
      'aereo',
      'maritimo',
      'flete',
      'aduana',
      'prorrateo',
      'etapa 1',
      'etapa 2',
    ],
    phrases: [
      'pedido en transito',
      'recibo un pedido',
      'confirmar recepcion',
      'prorrateo de flete',
    ],
  },
  {
    id: 'compras-precios',
    title: 'Historial de Precios de Proveedores',
    route: 'Menú > Compras > Historial de Precios',
    subModuleId: 'compras-precios',
    requiredRole: 'all',
    buttons: ['Filtrar Proveedor', 'Exportar'],
    summary:
      'Consulta tarifas históricas compradas en 1688 o Alibaba para comparar costos de fábrica por modelo y versión.',
    steps: [
      'Abre Menú > Compras > Historial de Precios.',
      'Compara el costo histórico de fábrica en plataformas como 1688 o Alibaba antes de cotizar una nueva reposición.',
    ],
    keywords: ['historial precios', '1688', 'alibaba', 'tarifa proveedor', 'costo fabrica'],
    phrases: ['historial de precios', 'precios de 1688', 'precios alibaba'],
  },
  {
    id: 'inventario-stock',
    title: 'Stock Disponible (Matriz Tallas y Detalle FIFO)',
    route: 'Menú > Inventario > Stock Disponible',
    subModuleId: 'inventario-stock',
    requiredRole: 'all',
    buttons: ['Matriz Tallas', 'Detalle FIFO', 'Editar (Lápiz)'],
    summary:
      'Visualiza existencias por Matriz de Tallas (S–XXXL) o Detalle FIFO con clave única Modelo + Versión + Jugador y edición en bloque protegida.',
    steps: [
      'Ve a Menú > Inventario > Stock Disponible.',
      'Alterna entre las vistas "Matriz Tallas" (columnas S–XXXL) y "Detalle FIFO" (lotes y costos).',
      'La clave única de cada producto es Modelo + Versión + Jugador.',
      'Pulsa el botón del lápiz ("Editar") para modificar atributos del modelo en bloque sin alterar cantidades ni costos FIFO históricos.',
    ],
    keywords: [
      'stock',
      'stock disponible',
      'matriz tallas',
      'detalle fifo',
      'lapiz',
      'editar modelo',
      'clave unica',
      'jugador',
      'version',
    ],
    phrases: ['stock disponible', 'matriz de tallas', 'editar modelo en inventario'],
  },
  {
    id: 'inventario-reposicion',
    title: 'Reposición y Pedidos (Asesor y Descarga Excel)',
    route: 'Menú > Inventario > Reposición y Pedidos',
    subModuleId: 'inventario-reposicion',
    requiredRole: 'all',
    buttons: [
      'Incluir / Excluir Modelo',
      'Descargar para Cargas Masivas (.xlsx)',
      'Descargar Lista Proveedor (.xlsx)',
    ],
    summary:
      'Calcula necesidades de reposición cruzando Alta Rotación (>=1 ud/semana y >=3 uds vendidas) con pedidos en tránsito y tarifas Player, Fans y Retro.',
    steps: [
      'Entra en Menú > Inventario > Reposición y Pedidos.',
      'Revisa los modelos marcados como "Alta Rotación" (>= 1 ud/semana y >= 3 uds vendidas) y el cruce logístico con tránsito (Aéreo ~18d vs Marítimo ~90d).',
      'Ten en cuenta la alerta estacional de mayo a julio para clubes europeos.',
      'Usa "Incluir / Excluir Modelo" y ajusta las 3 tarifas editables (Player, Fans, Retro) más el envío estimado separado.',
      'Pulsa "Descargar Lista Proveedor (.xlsx)" para enviar el pedido al proveedor o "Descargar para Cargas Masivas (.xlsx)" para reimportarlo luego.',
    ],
    keywords: [
      'reposicion',
      'reponer',
      'asesor',
      'alta rotacion',
      'lista proveedor',
      'proveedor',
      'descargar',
      'descargo',
      'descargar excel',
      'excel',
      'cargas masivas',
      'player',
      'fans',
      'retro',
      'estacional',
      'mayo',
      'julio',
      'incluir',
      'excluir',
    ],
    phrases: [
      'lista proveedor',
      'lista para el proveedor',
      'descargar excel proveedor',
      'reposicion y pedidos',
      'alta rotacion',
    ],
  },
  {
    id: 'inventario-auditoria',
    title: 'Auditoría y Conteos Físicos',
    route: 'Menú > Inventario > Auditoría y Conteos',
    subModuleId: 'inventario-auditoria',
    requiredRole: 'all',
    buttons: ['Iniciar Auditoría', 'Guardar Progreso', 'Descruzar Tallas', 'Cerrar Conteo'],
    summary:
      'Permite realizar conteo físico por talla y ejecutar descruce de tallas cruzadas sin afectar la caja ni las finanzas.',
    steps: [
      'Ve a Menú > Inventario > Auditoría y Conteos.',
      'Registra el conteo físico real por talla y guarda el progreso si necesitas continuar después.',
      'Si hubo tallas intercambiadas al despachar, ejecuta el descruce de tallas sin afectar la caja financiera.',
    ],
    keywords: ['auditoria', 'conteo', 'conteos', 'descruce', 'tallas cruzadas', 'fisico'],
    phrases: ['auditoria y conteos', 'descruce de tallas', 'conteo fisico'],
  },
  {
    id: 'inventario-ajustes',
    title: 'Ajustes de Inventario (Entradas y Mermas)',
    route: 'Menú > Inventario > Ajustes de Inventario',
    subModuleId: 'inventario-ajustes',
    requiredRole: 'all',
    buttons: ['Registrar Ajuste', 'Entrada Justificada', 'Merma / Pérdida'],
    summary:
      'Registra entradas justificadas o mermas/pérdidas, deduciendo el costo de las mermas automáticamente del Fondo Operativo (10%).',
    steps: [
      'Entra a Menú > Inventario > Ajustes de Inventario.',
      'Selecciona Entrada Justificada o Merma y escribe el motivo obligatorio.',
      'Las mermas deducen su costo FIFO del Fondo Operativo (10%) manteniendo el cuadre de caja.',
    ],
    keywords: ['ajustes', 'ajuste de inventario', 'merma', 'perdida', 'entrada justificada'],
    phrases: ['ajuste de inventario', 'registrar merma', 'ajustar stock'],
  },
  {
    id: 'finanzas-matriz',
    title: 'Matriz de 4 Capas Financieras',
    route: 'Menú > Finanzas > Matriz de 4 Capas',
    subModuleId: 'finanzas-matriz',
    requiredRole: 'all',
    buttons: ['Sincronizar Fondos', 'Ver Desglose'],
    summary:
      'Explica y muestra cómo se distribuye cada dólar cobrado en 4 capas: Costo FIFO (100%), Comisión (4%), Fondo Operativo (10%) y Reinversión/Dividendos (80% / 20%).',
    steps: [
      'Ve a Menú > Finanzas > Matriz de 4 Capas.',
      'Capa 1 — Costo FIFO (100%): recupera el costo exacto del lote hacia el Fondo de Reposición.',
      'Capa 2 — Comisión (4%): 4% de la venta neta para Josué Ojeda o Gabriel Guevara (si vende Jesús César o Sin Asignar, pasa al Fondo de Reinversión).',
      'Capa 3 — Operativo (10%): 10% de la Utilidad Neta va al Fondo Operativo y Publicidad.',
      'Capa 4 — Capital y Socios: el restante se divide en 80% Fondo de Reinversión y 20% Dividendos (Jesús César 53.65%, Josué Ojeda 40.43%, Gabriel Guevara 5.92%).',
    ],
    keywords: [
      'matriz',
      '4 capas',
      'cuatro capas',
      'capa 1',
      'capa 2',
      'capa 3',
      'capa 4',
      'comision',
      '4%',
      '10%',
      '80%',
      '20%',
      '53.65',
      '40.43',
      '5.92',
      'dividendos',
      'reinversion',
      'reposicion',
      'operativo',
    ],
    phrases: ['matriz de 4 capas', 'como se reparten las ganancias', 'porcentaje socios'],
  },
  {
    id: 'finanzas-gastos-capital',
    title: 'Gastos e Inyección de Capital',
    route: 'Menú > Finanzas > Gastos (Operativos y Producción) / Inyección de Capital',
    subModuleId: 'finanzas-gastos',
    requiredRole: 'all',
    buttons: ['Registrar Gasto', 'Registrar Inyección', 'JPG'],
    summary:
      'Registra salidas de dinero con cascada puente/prorrateo (-$ .JPG) e inyecciones de capital con 3 destinos posibles (+$ .JPG).',
    steps: [
      'Para gastos: ve a Menú > Finanzas > Gastos (Operativos y Producción). Si el fondo elegido no cubre el gasto, se activa cascada puente/prorrateo y genera comprobante .JPG con monto negativo (-$).',
      'Para aportes: ve a Menú > Finanzas > Inyección de Capital y elige uno de los 3 destinos: Solo Caja Operativa, Caja + Fondo Reinversión 80%, o Caja + Fondo Operativo 10% (genera comprobante +$ .JPG).',
    ],
    keywords: [
      'gastos',
      'gasto operativo',
      'inyeccion',
      'capital',
      'cascada puente',
      'caja operativa',
      'publicidad',
    ],
    phrases: ['registrar un gasto', 'inyeccion de capital', 'aportar capital'],
  },
  {
    id: 'finanzas-socios-caja',
    title: 'Reparto de Socios y Cuadre de Caja',
    route: 'Menú > Finanzas > Reparto de Socios / Cuadre de Caja',
    subModuleId: 'finanzas-socios',
    requiredRole: 'all',
    buttons: ['Retirar Dividendos', 'Reinvertir Dividendos', 'Realizar Arqueo', 'JPG'],
    summary:
      'Permite liquidar o reinvertir dividendos/comisiones de socios y ejecutar el Arqueo de Caja verificando que Efectivo == Suma de Fondos.',
    steps: [
      'En Menú > Finanzas > Reparto de Socios puedes retirar dividendos (-$ .JPG) o reinvertirlos en el negocio (+$ .JPG).',
      'En Menú > Finanzas > Cuadre de Caja ejecutas el Arqueo de Caja validando la regla contable exacta: cashOnHand == SUM(fondos).',
    ],
    keywords: [
      'reparto socios',
      'retirar dividendos',
      'reinvertir',
      'cuadre de caja',
      'arqueo',
      'cashonhand',
    ],
    phrases: ['reparto de socios', 'cuadre de caja', 'arqueo de caja', 'retirar dividendos'],
  },
  {
    id: 'cargas-reportes-estadisticas',
    title: 'Cargas Masivas, Reportes y Estadísticas',
    route: 'Menú > Cargas Masivas / Reportes / Estadísticas',
    subModuleId: 'cargas',
    requiredRole: 'all',
    buttons: [
      'Descargar Plantilla',
      'Importar Excel',
      'Exportar PDF',
      'Exportar Excel',
    ],
    summary:
      'Carga masiva mediante 4 plantillas Excel, reportes contables (Libro Diario, valoración FIFO) y estadísticas de ventas por modelo y vendedor.',
    steps: [
      'En Menú > Cargas Masivas dispones de 4 plantillas Excel: Compras/Tránsito, Ventas, Ajustes y Gastos.',
      'En Menú > Reportes generas PDF/Excel, Libro Diario y valoración FIFO.',
      'En Menú > Estadísticas consultas Top productos y rendimiento por vendedor.',
    ],
    keywords: [
      'cargas masivas',
      'plantilla excel',
      'reportes',
      'libro diario',
      'pdf',
      'estadisticas',
      'top productos',
      'rendimiento',
    ],
    phrases: ['cargas masivas', 'plantillas excel', 'libro diario', 'estadisticas'],
  },
  {
    id: 'catalogo-publico',
    title: 'Catálogo Público y Enlace por WhatsApp',
    route: 'Menú > Catálogo Público (URL pública ?catalogo=1)',
    subModuleId: 'catalogo',
    requiredRole: 'all',
    buttons: ['Compartir por WhatsApp', 'Vista Previa', 'Agregar al Carrito', 'Enviar Pedido por WhatsApp'],
    summary:
      'Catálogo público sin inicio de sesión (solo lectura) en ?catalogo=1 con fuente única de fotos, carrito multi-prenda limitado al stock real, promo 3+ Player en vivo y conversión a Bolívares exclusivamente a Tasa USDT bajo la etiqueta Tasa del día.',
    steps: [
      'Abre Menú > Catálogo Público en el ERP para administrar las fotos y palabras clave.',
      'Pulsa "Compartir por WhatsApp" para enviar el enlace público directo sin login: https://x4sport-erp.jesusalbertocesararanda.workers.dev/?catalogo=1.',
      'Tus clientes arman su carrito multi-prenda (limitado al stock real y con la promo 3+ Player = $15.00 c/u aplicada en vivo) y envían el pedido por WhatsApp con total en USD y Bolívares calculado exclusivamente con la Tasa USDT bajo la etiqueta "Tasa del día".',
    ],
    keywords: [
      'catalogo',
      'catalogo publico',
      'whatsapp',
      'compartir',
      'enlace',
      'link',
      'url',
      'sin login',
      'fotos',
      'bs',
      'tasa del dia',
      'usdt',
    ],
    phrases: [
      'compartir el catalogo',
      'catalogo por whatsapp',
      'enlace del catalogo',
      'catalogo publico',
      'tasa del dia',
    ],
  },
  {
    id: 'configuracion',
    title: 'Configuración, Usuarios, Huella y Tasas',
    route: 'Menú > Configuración > Usuarios y Seguridad (y submódulos de Configuración)',
    subModuleId: 'config-usuarios-seguridad',
    requiredRole: 'admin',
    buttons: [
      'Editar Correo',
      'Reiniciar contraseña',
      'Eliminar usuario (papelera)',
      'Activar huella / Ingresar con Huella',
      'Sincronizar Tasas',
      'Exportar Respaldo (.xlsx / .json)',
    ],
    summary:
      'Módulo exclusivo para Administrador (Jesús César): parámetros de Matriz/Alertas, Marca/Catálogo, Usuarios/Seguridad, Tasas de Cambio y Respaldo.',
    steps: [
      'Menú > Configuración solo está disponible para el usuario Administrador (Jesús César).',
      'En Configuración > Usuarios y Seguridad usa "Editar Correo" para cambiar el email de un socio sin perder su historial (el nombre oficial queda bloqueado para proteger comisiones y dividendos).',
      'También puedes usar "Reiniciar contraseña", eliminar cuentas ficticias @x4sport.app, y configurar "Ingresar con Huella" (WebAuthn guardado localmente en ese teléfono).',
      'En los otros submódulos configuras Matriz y Alertas, Marca y Catálogo, Tasas de Cambio y Respaldo y Datos (.xlsx/.json).',
    ],
    keywords: [
      'configuracion',
      'usuarios',
      'seguridad',
      'editar correo',
      'correo',
      'email',
      'reiniciar contrasena',
      'contrasena',
      'huella',
      'face id',
      'biometrico',
      'webauthn',
      'respaldo',
      'backup',
      'tasas',
      'marca',
      'bitacora',
      'auditoria sensible',
      '@x4sport.app',
    ],
    phrases: [
      'editar correo',
      'cambiar correo',
      'cambiar contrasena',
      'activar huella',
      'ingresar con huella',
      'configuracion de usuarios',
      'respaldo de datos',
      'bitacora de auditoria',
    ],
  },
  {
    id: 'ventas-promo-player-margen',
    title: 'Promo Volumen Player (3+ = $15) y Candado de Margen FIFO',
    route: 'Menú > Ventas > Registrar Venta (configurable en Menú > Configuración)',
    subModuleId: 'ventas-registrar',
    requiredRole: 'all',
    buttons: ['Cobrar Detal Normal', 'Confirmar Venta', 'Configuración > Matriz y Alertas'],
    summary:
      'Descuento automático por volumen exclusivo para versión Player (3+ franelas Player = $15.00 c/u) en Ventas y Catálogo Público (?catalogo=1), más el Candado de Piso de Margen FIFO.',
    steps: [
      'En Ventas > Registrar Venta y en el Catálogo Público (?catalogo=1), al reunir 3 o más franelas de versión Player en el carrito el precio baja automáticamente a $15.00 c/u (combinaciones como 2 Player + 1 Retro NO activan la promo).',
      'Si el cliente no debe recibir la promo en esa factura puntual, usa el botón "Cobrar Detal Normal" dentro del carrito de Ventas.',
      'Solo el Administrador (Jesús César) puede activar, desactivar o ajustar los parámetros de esta promoción en Menú > Configuración.',
      'El Candado de Piso de Margen FIFO muestra un semáforo Verde/Ámbar/Rojo protegiendo el piso (Costo Base FIFO + Comisión 4%) y bloquea ventas por debajo del piso para socios no-admin sin autorización del Administrador.',
    ],
    keywords: [
      'promo',
      'promocion',
      '3 player',
      'tres player',
      '15.00',
      '$15',
      'volumen',
      'detal normal',
      'cobrar detal normal',
      'piso de margen',
      'candado',
      'margen fifo',
    ],
    phrases: [
      'promo de 3 player',
      'promocion player',
      '3 player a 15',
      'cobrar detal normal',
      'piso de margen',
      'candado de margen',
    ],
  },
  {
    id: 'confirmacion-rapida-operaciones',
    title: 'Ventana Flotante de Confirmación Rápida (Enter / Esc)',
    route: 'Operaciones con emisión de comprobante .JPG en Ventas, CxC, Compras y Finanzas',
    requiredRole: 'all',
    buttons: ['Confirmar', 'Cancelar'],
    summary:
      'Antes de asentar cualquier operación que genera comprobante .JPG se abre una ventana compacta de confirmación con atajos de teclado Enter/Esc y guardia anti-rebote de 80 ms.',
    steps: [
      'Al confirmar una venta, abono CxC, devolución/cambio, compra, recepción, gasto o movimiento de socio, aparece una ventana flotante compacta con botones "Cancelar" y "Confirmar".',
      'En PC puedes presionar Enter para confirmar al instante o Esc para cancelar sin soltar el teclado; además cuenta con una guardia anti-rebote de 80 ms para evitar disparos accidentales al abrir la ventana.',
    ],
    keywords: [
      'confirmacion rapida',
      'enter',
      'esc',
      'escape',
      'anti-rebote',
      'antirebote',
      '80 ms',
      '80ms',
      'ventana flotante',
    ],
    phrases: [
      'confirmacion rapida',
      'enter y esc',
      'confirmar con enter',
      'cancelar con esc',
    ],
  },
  {
    id: 'comprobantes-movimientos-reportes',
    title: 'Comprobantes .JPG Universales en Movimientos y Reportes',
    route: 'Menú > Finanzas / Inventario (Movimientos) y Menú > Reportes',
    subModuleId: 'reportes',
    requiredRole: 'all',
    buttons: ['JPG', 'Ver Documento', 'Imprimir / PDF', 'Exportar Excel (.xlsx)'],
    summary:
      'Cualquier transacción permite abrir al vuelo su comprobante .JPG oficial desde Movimientos o Reportes, junto al visor consolidado Ver Documento.',
    steps: [
      'Cada comprobante .JPG incluye quién registró la operación ("Registrado por:") y el Vendedor en facturas.',
      'Para ver el .JPG de cualquier movimiento, entra en Finanzas o Inventario (pestaña Movimientos) o directamente en Menú > Reportes y pulsa el botón "JPG" en la fila deseada.',
      'En Menú > Reportes también tienes el botón superior "Ver Documento" para abrir el reporte consolidado oficial listo para Imprimir/PDF, descargar en .JPG o exportar a Excel (.xlsx), reconstruido al vuelo sin guardar imágenes en Firebase.',
    ],
    keywords: [
      'movimiento',
      'movimientos',
      'ver documento',
      'reporte',
      'reportes',
      'comprobante',
      'jpg',
      'registrado por',
      'pdf',
      'reconstruido',
    ],
    phrases: [
      'jpg de un movimiento',
      'ver documento',
      'comprobante en reportes',
      'comprobante en movimientos',
    ],
  },
  {
    id: 'arquitectura-velocidad-seguridad',
    title: 'Arquitectura, Velocidad, Offline y Seguridad de X4SPORT ERP',
    route: 'Plataforma X4SPORT ERP (PWA + Cloudflare Workers + Firebase RTDB)',
    subModuleId: 'dashboard',
    requiredRole: 'all',
    buttons: ['Semáforo de Red', 'Ingresar con Huella', 'Sincronizar'],
    summary:
      'Diseñado para operar en milisegundos con PWA local cacheada, Cloudflare Workers, transacciones atómicas en Firebase RTDB, cola offline y biometría local.',
    steps: [
      'Velocidad y carga instantánea: la app corre como PWA local cacheada en tu dispositivo y se sirve globalmente desde Cloudflare Workers.',
      'Sincronización atómica en milisegundos: las operaciones usan transactErpState en Firebase Realtime Database para evitar sobrescrituras cuando varios socios trabajan al mismo tiempo.',
      'Resiliencia offline: incluye cola de sincronización automática y semáforo de calidad de red de 5 niveles.',
      'Seguridad y peso ligero: el acceso biométrico WebAuthn ("Ingresar con Huella") guarda tu huella solo en el dispositivo, y los comprobantes .JPG (< 150 KB) se generan al vuelo en tu equipo sin inflar la base de datos.',
    ],
    keywords: [
      'velocidad',
      'rapido',
      'rapida',
      'lento',
      'rendimiento',
      'arquitectura',
      'infraestructura',
      'cloudflare',
      'firebase',
      'rtdb',
      'transacterpstate',
      'atomica',
      'pwa',
      'offline',
      'internet',
      'conexion',
      'semaforo',
      'sincronizacion',
      'ligero',
      'liviano',
      'concurrente',
      'simultaneo',
    ],
    phrases: [
      'que tan rapido es',
      'velocidad del sistema',
      'como funciona sin internet',
      'arquitectura del sistema',
      'seguridad del sistema',
    ],
  },
];

const ERP_DOMAIN_KEYWORDS = [
  'x4sport',
  'erp',
  'sistema',
  'panel',
  'dashboard',
  'venta',
  'ventas',
  'carrito',
  'vender',
  'factura',
  'fac',
  'compra',
  'compras',
  'transito',
  'tránsito',
  'recibir',
  'recepcion',
  'recepción',
  'recibido',
  'flete',
  'aduana',
  'prorrateo',
  'aereo',
  'aéreo',
  'maritimo',
  'marítimo',
  'bodega',
  'inventario',
  'stock',
  'fifo',
  'talla',
  'tallas',
  'reposicion',
  'reposición',
  'proveedor',
  'excel',
  'xlsx',
  'rotacion',
  'rotación',
  'auditoria',
  'auditoría',
  'conteo',
  'descruce',
  'ajuste',
  'ajustes',
  'merma',
  'finanzas',
  'matriz',
  'capa',
  'capas',
  'comision',
  'comisión',
  'dividendo',
  'dividendos',
  'reinversion',
  'reinversión',
  'reparto',
  'socio',
  'socios',
  'gasto',
  'gastos',
  'inyeccion',
  'inyección',
  'capital',
  'caja',
  'arqueo',
  'cuadre',
  'cxc',
  'cobrar',
  'abono',
  'abonos',
  'abonar',
  'deuda',
  'devolucion',
  'devolución',
  'devoluciones',
  'cambio',
  'carga',
  'cargas',
  'masiva',
  'masivas',
  'plantilla',
  'reporte',
  'reportes',
  'movimiento',
  'movimientos',
  'documento',
  'libro',
  'estadistica',
  'estadísticas',
  'catalogo',
  'catálogo',
  'whatsapp',
  'compartir',
  'foto',
  'fotos',
  'configuracion',
  'configuración',
  'usuario',
  'usuarios',
  'correo',
  'email',
  'contrasena',
  'contraseña',
  'clave',
  'huella',
  'biometrico',
  'biométrico',
  'face id',
  'webauthn',
  'tasa',
  'tasas',
  'bcv',
  'binance',
  'usdt',
  'zelle',
  'respaldo',
  'backup',
  'boton',
  'botón',
  'ruta',
  'modulo',
  'módulo',
  'submodulo',
  'submódulo',
  'notificacion',
  'notificación',
  'notificaciones',
  'campana',
  'push',
  'jpg',
  'comprobante',
  '1688',
  'alibaba',
  'player',
  'fans',
  'retro',
  'promo',
  'promocion',
  'promoción',
  'volumen',
  'detal',
  'margen',
  'piso',
  'candado',
  'confirmacion',
  'confirmación',
  'confirmar',
  'enter',
  'esc',
  'bitacora',
  'bitácora',
  'registrado por',
  'jesus',
  'jesús',
  'josue',
  'josué',
  'gabriel',
  'admin',
  'administrador',
  'precio',
  'precios',
  '15.00',
  '$15',
  'permiso',
  'permisos',
  'papelera',
  'descuento',
  'fondo',
  'fondos',
  'saldo',
  'cero',
  '0.00',
  'cascada',
  'puente',
  'diferencia',
  'restringido',
  'restriccion',
  'restricciones',
  'no-admin',
  'no admin',
  'eliminar',
  'borrar',
  'editar',
  'guacara',
  'pantalla',
  'cuenta',
  'cliente',
  'producto',
  'camisa',
  'camiseta',
  'camisetas',
  'modelo',
  'modelos',
  'vendedor',
  'reimprimir',
  'sesion',
  'lote',
  'lotes',
  'envio',
  'envío',
  'devolver',
  'cambiar',
  'pagar',
  'pago',
  'pagos',
  'inversion',
  'inversión',
  'retiro',
  'retirar',
  'ganancia',
  'ganancias',
  'utilidad',
  'costo',
  'velocidad',
  'rapido',
  'rápido',
  'rapidez',
  'lento',
  'rendimiento',
  'arquitectura',
  'seguridad',
  'firebase',
  'cloudflare',
  'internet',
  'offline',
  'semaforo',
  'semáforo',
  'sincronizacion',
  'sincronización',
  'sincronizar',
  'pwa',
  'transaccion',
  'transacción',
  'transacciones',
  'sensible',
  'sensibles',
  'reverso',
  'bloque',
  'tasa del dia',
  'tasa del día',
  'orientame',
  'oriéntame',
  'explicame',
  'explícame',
  'guia',
  'guía',
  'modulos',
  'módulos',
  'resumen',
  'ayuda',
  'rol',
  'roles',
  'tipo de usuario',
  'tipos de usuario',
];

const OUT_OF_SCOPE_PATTERNS: RegExp[] = [
  /\b(clima|temperatura|lluvia|pronostico del tiempo|va a llover)\b/i,
  /\b(receta|cocinar|ingredientes|pizza|pasta|hamburguesa|pastel|almuerzo|cena)\b/i,
  /\b(chiste|poema|cancion|horoscopo|zodiaco|tarot)\b/i,
  /\b(quien gano el partido|resultado del partido|marcador|champions|mundial|la liga)\b/i,
  /\b(noticias|politica|presidente|elecciones|guerra)\b/i,
  /\b(capital de |traduce |codigo en python|programa en java|ecuacion|derivada|integral)\b/i,
  /\b(sintoma|medicina|dolor de cabeza|doctor|enfermedad)\b/i,
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isOutOfErpScopeQuery(question: string): boolean {
  const norm = normalizeText(question);
  if (!norm) return false;

  if (OUT_OF_SCOPE_PATTERNS.some((pattern) => pattern.test(norm))) {
    return true;
  }

  const hasErpKeyword = ERP_DOMAIN_KEYWORDS.some((kw) =>
    norm.includes(normalizeText(kw)),
  );
  if (hasErpKeyword) return false;

  // If no ERP keyword matches at all and it's not a simple greeting/help request
  const isGreetingOrHelp =
    /^(hola|buenos dias|buenas tardes|buenas noches|ayuda|que puedes hacer|que haces|gracias|ok|menu)\b/.test(
      norm,
    );
  return !isGreetingOrHelp;
}

export function buildOutOfScopeResponse(userName?: string): string {
  const prefix = userName?.trim() ? `${userName.trim()}, soy` : 'Soy';
  return (
    `${prefix} el asistente guía exclusivo para el uso de **X4SPORT ERP**, por lo que no respondo consultas fuera del sistema.\n\n` +
    `Puedo indicarte rutas exactas, botones literales y reglas de operación, por ejemplo:\n` +
    `• ¿Cómo recibo un pedido en tránsito?\n` +
    `• ¿Dónde elimino un abono CxC?\n` +
    `• ¿Cómo funciona la Matriz de 4 Capas?`
  );
}

const QUERY_STOPWORDS = new Set([
  'como',
  'donde',
  'cual',
  'para',
  'por',
  'con',
  'sin',
  'una',
  'uno',
  'unos',
  'unas',
  'que',
  'del',
  'los',
  'las',
  'esta',
  'este',
  'estos',
  'estas',
  'puedo',
  'hago',
  'hacer',
  'sobre',
]);

function scoreEntry(normQuery: string, entry: ErpKnowledgeEntry): number {
  let score = 0;
  const queryTokens = normQuery
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 3 && !QUERY_STOPWORDS.has(tok));

  for (const phrase of entry.phrases) {
    const normPhrase = normalizeText(phrase);
    if (normQuery.includes(normPhrase)) {
      score += 14;
    }
  }

  for (const kw of entry.keywords) {
    const normKw = normalizeText(kw);
    if (normQuery.includes(normKw)) {
      score += normKw.includes(' ') ? 8 : 4;
    } else if (normKw.includes(' ')) {
      const kwTokens = normKw.split(/\s+/);
      const matchedCount = kwTokens.filter((kt) =>
        queryTokens.some((qt) => qt === kt || (qt.length >= 5 && kt.startsWith(qt.slice(0, 5)))),
      ).length;
      if (matchedCount >= 2) {
        score += matchedCount * 3;
      }
    }
  }

  const normTitle = normalizeText(entry.title);
  if (normQuery.includes(normTitle)) score += 12;

  return score;
}

function formatConversationalEntry(
  entry: ErpKnowledgeEntry,
  userRole: UserRole,
  userName?: string,
): string {
  const cleanName = userName?.trim() || 'compañero';
  const parts: string[] = [];

  if (entry.requiredRole === 'admin' && userRole !== 'admin') {
    parts.push(
      `${cleanName}, esta sección (**${entry.route}**) está reservada exclusivamente para el Administrador Principal (**Jesús César**). Como socio operativo puedes operar el día a día, pero no modificar estos parámetros ni administrar usuarios.`,
    );
  } else {
    parts.push(
      `**${entry.title}** — Ruta: **${entry.route}**\n${entry.summary}`,
    );
  }

  if (entry.steps.length > 0) {
    parts.push(entry.steps.map((step) => `• ${step}`).join('\n'));
  }

  if (entry.buttons.length > 0) {
    parts.push(`**Botones clave:** ${entry.buttons.join(' · ')}`);
  }

  if (entry.id === 'ventas-cxc' && userRole !== 'admin') {
    parts.push(
      'Nota para tu rol: puedes usar **Abonar**, **Cobrar** y revisar el **Historial de abonos**, pero eliminar un abono ya asentado con la papelera roja es exclusivo de Jesús César.',
    );
  }

  return parts.join('\n\n');
}

export interface GuideQueryContext {
  question: string;
  userName: string;
  userRole?: UserRole;
  activeSubModule?: SubModuleId;
  history?: ErpGuideMessage[];
}

export function buildErpGuideMapResponse(
  userName: string,
  userRole: UserRole = 'partner',
  activeSubModule?: SubModuleId,
): string {
  const cleanName = userName.trim() || 'compañero';
  const activeRoute = activeSubModule
    ? getBreadcrumbParts(activeSubModule)
    : null;
  const whereNow = activeRoute
    ? ` Ahora mismo estás en **${activeRoute.moduleLabel} > ${activeRoute.subModuleLabel}**.`
    : '';
  const configNote =
    userRole === 'admin'
      ? '• **Configuración y Bitácora (Admin):** en **Menú > Configuración** ajustas la Matriz de 4 Capas, la promo `3+ Player`, tasas, usuarios/huella y la **Bitácora de Auditoría de Acciones Sensibles**.'
      : '• **Configuración (solo Admin):** los parámetros de la Matriz, la promo `3+ Player`, usuarios y la Bitácora de Auditoría están reservados a **Jesús César**.';

  return (
    `${cleanName}, aquí tienes el mapa rápido de **X4SPORT ERP** para ubicarte de inmediato:${whereNow}\n\n` +
    '• **Ventas y CxC:** registra ventas con carrito multi-talla, promo **3+ Player = $15.00 c/u**, Candado de Margen FIFO, devoluciones/cambios y cobros o abonos en **Cuentas por Cobrar (CxC)**.\n' +
    '• **Compras y Tránsito:** registra compras directas o pedidos en 2 etapas (**EN TRÁNSITO** Aéreo/Marítimo -> **Recepción y Prorrateo** de flete).\n' +
    '• **Inventario, Reposición y Auditoría:** consulta **Stock Disponible** (`Matriz Tallas` / `Detalle FIFO`), planifica pedidos en **Reposición y Pedidos** (Excel proveedor y Cargas Masivas) y haz conteos o descruce de tallas en **Auditoría y Conteos**.\n' +
    '• **Finanzas y Caja:** revisa la **Matriz de 4 Capas**, cascada puente `Reposición <-> Reinversión`, gastos, inyecciones, reparto de socios y **Cuadre / Arqueo de Caja**.\n' +
    '• **Reportes, .JPG y Catálogo Público:** abre comprobantes `.JPG` desde **Movimientos** o **Reportes** (`Ver Documento`), y comparte el **Catálogo Público (`?catalogo=1`)** a **Tasa del día (USDT)** por WhatsApp.\n' +
    `${configNote}\n\n` +
    '¿Qué te gustaría revisar primero? Puedes preguntarme por ejemplo:\n' +
    '• ¿Cómo funciona el módulo completo de auditoría?\n' +
    '• ¿Cómo se reparte la Matriz de 4 Capas?\n' +
    '• ¿Cómo recibo un pedido en tránsito?'
  );
}

function resolveIntentSpecificAnswer(
  norm: string,
  userName: string,
  userRole: UserRole,
): string | null {
  const cleanName = userName.trim() || 'compañero';

  // 0. Auditoría (distinción obligatoria entre Auditoría Física/Conteos y Bitácora de Acciones Sensibles)
  if (/(auditoria|bitacora|conteo|descruce)/.test(norm)) {
    const bitacoraAccessNote =
      userRole === 'admin'
        ? 'Como Administrador (**Jesús César**) tienes acceso completo para consultarla y filtrarla en todo momento.'
        : 'Su acceso y revisión en **Menú > Configuración** es exclusivo del Administrador (**Jesús César**), aunque tú sí puedes ejecutar conteos físicos en Inventario.';
    return (
      `${cleanName}, en **X4SPORT ERP** el concepto de **Auditoría** abarca dos herramientas distintas y complementarias:\n\n` +
      '• **1. Auditoría Física y Conteos (`Menú > Inventario > Auditoría y Conteos`):**\n' +
      '  - Sirve para hacer el conteo físico real de franelas por talla (`S` a `XXXL`), guardar progreso parcial (`Guardar Progreso`) si no terminas en una sola sesión y validar diferencias contra el sistema.\n' +
      '  - Incluye el **descruce de tallas** (`Descruzar Tallas`), que corrige cruces físicos ocurridos al despachar transfiriendo el costo FIFO exacto de una talla a otra **sin alterar el valor total del inventario ni tocar la caja**.\n\n' +
      '• **2. Bitácora de Auditoría de Acciones Sensibles (`Menú > Configuración > Bitácora de Auditoría`):**\n' +
      '  - Es el registro cronológico inmutable de los últimos **400 eventos críticos** del ERP: `Reverso CxC`, `Ajuste Stock`, `Edición en Bloque`, `Arqueo de Caja`, `Usuarios / Config` y `Bajo Margen`.\n' +
      `  - Se filtra por socio y tipo de acción mostrando el cambio exacto \`Antes -> Después\`. ${bitacoraAccessNote}`
    );
  }

  // 1. Usuarios, tipos de usuario, roles, socios, permisos, contraseñas y huella biométrica
  const asksEditEmail =
    /(correo|email)/.test(norm) &&
    /(editar|cambi|actualiz|socio|usuario)/.test(norm);
  const asksUsersRolesPermissions =
    !asksEditEmail &&
    (/(tipo[s]? de usuario|usuario[s]?|rol|roles|permiso[s]?|contrasena|huella|face id|biometric|webauthn|no[- ]?admin|no pueden|no puedo|restricci|que puede|que no puede|solo admin|exclusivo|bloquead)/.test(
      norm,
    ) ||
      (/\bsocio[s]?\b/.test(norm) &&
        !/(reparto|retirar|dividendo|reinvertir|matriz|4 capas|porcentaje)/.test(
          norm,
        ))) &&
    !/(abono|cxc|papelera|audit|bitacora|promo|player|margen|piso)/.test(norm);

  if (asksUsersRolesPermissions) {
    const roleBanner =
      userRole === 'admin'
        ? `${cleanName}, tu sesión actual tiene perfil de **Administrador Principal** (acceso total).`
        : `${cleanName}, tu sesión actual tiene perfil de **Socio Operativo / Vendedor** (acceso operativo diario).`;

    return (
      `${roleBanner} En **X4SPORT ERP** existen dos niveles de usuario y acceso biométrico:\n\n` +
      '• **1. Administrador Principal (`Jesús César` · 53.65%):**\n' +
      '  - Acceso total al sistema. Es el único habilitado para entrar a **Menú > Configuración** (modificar parámetros de la **Matriz de 4 Capas** y promo `3+ Player`, gestionar usuarios/correos y usar `Reiniciar contraseña`), ejecutar **Cargas Masivas (.xlsx)**, realizar **Arqueo de Caja**, **eliminar abonos** ya asentados en CxC (papelera roja), autorizar excepcionalmente ventas bajo el **piso FIFO** y consultar la **Bitácora de Auditoría**.\n\n' +
      '• **2. Socios Operativos / Vendedores (`Josué Ojeda` · 40.43% y `Gabriel Guevara` · 5.92%):**\n' +
      '  - **Sí pueden:** registrar ventas (devengando **4% de comisión directa**), registrar abonos en **CxC**, crear compras directas y pedidos **en tránsito**, hacer recepciones con prorrateo, devoluciones/cambios, gastos operativos, consultas de stock/reportes y emitir comprobantes `.JPG`.\n' +
      '  - **No pueden:** eliminar abonos CxC, editar usuarios o porcentajes, entrar a **Menú > Configuración**, ejecutar **Cargas Masivas** ni vender bajo el **piso FIFO** en rojo.\n\n' +
      '• **3. Acceso Biométrico (`WebAuthn`) y Contraseñas:**\n' +
      '  - Cada socio puede vincular su huella dactilar o Face ID localmente en su teléfono con **Ingresar con Huella** / **Activar huella** (guardado en `localStorage` del dispositivo mediante **WebAuthn**, sin subir datos biométricos a la nube), manteniendo siempre su correo y contraseña en **Configuración > Usuarios y Seguridad**.'
    );
  }

  // 2. Por qué un fondo queda en $0.00 / Cascada Puente
  const asksFundZero =
    /(fondo|reposicion|reinversion|operativo)/.test(norm) &&
    /(0\.00|\$0|cero|vacio|agot|cascada|puente|alcanza|cubr)/.test(norm);
  if (asksFundZero) {
    return (
      'Cuando un fondo aparece en **$0.00** es porque una compra directa o un gasto superó su saldo disponible y el sistema activó la **cascada puente** bidireccional automática (`Reposición <-> Reinversión`, o prorrateo operativo).\n\n' +
      '• El fondo origen se consume hasta quedar exactamente en **$0.00** (nunca en negativo).\n' +
      '• El monto restante se cubre automáticamente desde el fondo respaldo para mantener exacta la regla contable `cashOnHand == SUM(fondos)`.\n' +
      '• Puedes comprobar el desglose en **Finanzas > Matriz de 4 Capas** o ejecutar el arqueo en **Finanzas > Cuadre de Caja**.'
    );
  }

  // 3. Matriz de 4 Capas financiera
  if (
    /(matriz|4 capas|cuatro capas|capa 1|capa 2|capa 3|capa 4|dividendos|porcentaje.*socio|como se reparten)/.test(
      norm,
    )
  ) {
    return (
      'La **Matriz de 4 Capas** (en **Menú > Finanzas > Matriz de 4 Capas**) distribuye automáticamente cada dólar cobrado en ventas de contado o abonos CxC así:\n\n' +
      '• **Capa 1 — Costo FIFO (100%):** recupera el costo exacto del lote hacia el **Fondo de Reposición**.\n' +
      '• **Capa 2 — Comisión (4%):** 4% de la venta neta para **Josué Ojeda** o **Gabriel Guevara** (si vende Jesús César o Sin Asignar, pasa directo al **Fondo de Reinversión**).\n' +
      '• **Capa 3 — Operativo (10%):** 10% de la Utilidad Neta va al **Fondo Operativo y Publicidad**.\n' +
      '• **Capa 4 — Capital y Dividendos:** el restante se reparte **80% Fondo de Reinversión** y **20% Dividendos** (`Jesús César 53.65%`, `Josué Ojeda 40.43%`, `Gabriel Guevara 5.92%`).\n\n' +
      'Además cuenta con **cascada puente bidireccional** (`Reposición <-> Reinversión`) y validación constante `cashOnHand == SUM(fondos)` en **Arqueo de Caja**.'
    );
  }

  // 4. Catálogo Público (?catalogo=1) y tasa del día USDT
  if (
    /(catalogo|whatsapp|tasa del dia|sin login)/.test(norm) &&
    !/(marca|logo|configuracion)/.test(norm)
  ) {
    return (
      'El **Catálogo Público (`?catalogo=1`)** permite a tus clientes ver el stock real disponible sin iniciar sesión ni poder editar nada:\n\n' +
      '• **Cómo compartirlo:** entra a **Menú > Catálogo Público** y pulsa **Compartir por WhatsApp** para enviar el enlace público (`https://x4sport-erp.jesusalbertocesararanda.workers.dev/?catalogo=1`).\n' +
      '• **Carrito y Promo `3+ Player` en vivo:** el cliente selecciona tallas disponibles limitadas al stock real y recibe automáticamente la promo **3+ Player = $15.00 c/u** si reúne 3 o más franelas `Player`.\n' +
      '• **Conversión a Bolívares:** todos los montos equivalentes en Bs. del Catálogo Público y del mensaje de pedido por WhatsApp se calculan **exclusivamente con la Tasa USDT** configurada en el ERP bajo la etiqueta **Tasa del día**.'
    );
  }

  // 5. Diferencia entre Venta y Abono CxC
  const asksSaleVsCxc =
    /diferencia/.test(norm) &&
    /venta/.test(norm) &&
    /(abono|cxc|cobrar|credito)/.test(norm);
  if (asksSaleVsCxc) {
    return (
      'La diferencia clave está en cuándo entra el dinero a caja y se reparte en la **Matriz de 4 Capas**:\n\n' +
      '• **Venta (`Ventas > Registrar Venta`):** siempre descuenta las unidades del inventario FIFO al momento. Si es de **Contado**, el dinero entra enseguida a caja, reparte las 4 capas y genera factura `.JPG` (`FAC-XXXX`). Si es a **Crédito**, sale la mercancía pero la caja no suma nada todavía: pasa como deuda pendiente a CxC.\n' +
      '• **Abono CxC (`Ventas > Cuentas por Cobrar (CxC)`):** con los botones **Abonar** o **Cobrar** no se vuelve a descontar inventario; simplemente cobra parcial o totalmente esa deuda y distribuye proporcionalmente ese cobro en las 4 capas, emitiendo su comprobante `.JPG` (con sello verde `CUENTA CANCELADA POR COMPLETO ($0.00)` al saldarla).'
    );
  }

  // 6. Eliminar abono CxC (pregunta directa sobre CxC / borrar abono)
  if (
    /(cxc|abono|abonar|cobrar)/.test(norm) &&
    /(elimin|borr|revert|anular|papelera|quitar)/.test(norm)
  ) {
    const roleNote =
      userRole === 'admin'
        ? `${cleanName}, como Administrador Principal eres el único habilitado para hacerlo.`
        : `${cleanName}, ten en cuenta que esta acción es exclusiva del Administrador (**Jesús César**); como Socio Operativo no podrás ejecutar el borrado.`;
    return (
      `Para eliminar o revertir un abono ya asentado ve a **Ventas > Cuentas por Cobrar (CxC)**, abre la cuenta del cliente y despliega **Historial de abonos**. ${roleNote}\n\n` +
      '• Junto al pago verás el botón rojo de **papelera**: al pulsarlo se abrirá la ventana flotante de confirmación con **Cancelar** y **Aceptar**.\n' +
      '• Al confirmar con **Aceptar**, el sistema restaura la deuda pendiente, revierte las 4 capas financieras y deja el registro en la **Bitácora de Auditoría**.'
    );
  }

  // 7. Recibir mercancía / pedido en tránsito (Compras en 2 etapas)
  if (
    /(transito|mercancia en camino|pedido en camino|compras? en 2 etapas|dos etapas)/.test(
      norm,
    ) ||
    (/prorrateo/.test(norm) && /(flete|aduana|compra|transito)/.test(norm))
  ) {
    return (
      'Las importaciones trabajan en **2 etapas** dentro de **Compras > Pedidos en Tránsito e Historial**:\n\n' +
      '• **Etapa 1 — Orden en Tránsito:** al registrar un envío **Aéreo (~18d)** o **Marítimo (~90d)** como `EN TRÁNSITO`, se descuenta únicamente el costo de fábrica sin sumar camisas al stock disponible todavía.\n' +
      '• **Etapa 2 — Recepción y Prorrateo:** al llegar la carga a Guacara, ubica el pedido y pulsa **Recibido** (o **Confirmar Recepción**). Ingresas el flete real + aduana pagados y el sistema prorratea el costo unitario con `Costo Fábrica * (1 + Flete / Mercancía)`, fusiona la foto sin duplicar en el Catálogo Público, suma los lotes al inventario FIFO y emite el comprobante `.JPG`.'
    );
  }

  // 8. Editar correo de un socio sin perder historial
  if (
    /(correo|email)/.test(norm) &&
    /(editar|cambi|actualiz|socio|usuario)/.test(norm)
  ) {
    const adminPrefix =
      userRole === 'admin'
        ? 'Como Administrador puedes cambiarlo en segundos'
        : 'Esta gestión solo puede realizarla el Administrador (**Jesús César**)';
    return (
      `${adminPrefix} entrando en **Configuración > Usuarios y Seguridad** y pulsando **Editar Correo** sobre la cuenta del socio.\n\n` +
      '• El nombre oficial (`Jesús César`, `Josué Ojeda` o `Gabriel Guevara`) queda bloqueado intencionalmente para proteger sus comisiones del 4% y dividendos.\n' +
      '• El correo de acceso se actualiza al instante sin borrar ni alterar ningún historial.'
    );
  }

  // 9. Reposición inteligente y exportación doble Excel
  if (
    /(reposicion|reponer|alta rotacion|puente urgente|lista proveedor)/.test(norm) ||
    (/(proveedor|excel|xlsx)/.test(norm) && /(descarg|lista|reposicion|cargas)/.test(norm))
  ) {
    return (
      'En **Menú > Inventario > Reposición y Pedidos** planificas exactamente qué pedir según la demanda real:\n\n' +
      '• **Rotación real por talla y Alta Rotación:** identifica automáticamente modelos con `>= 1 ud/semana` y `>= 3 uds vendidas`, cruza lo que ya viene en tránsito (**Aéreo ~18d** vs **Marítimo ~90d**), sugiere puente urgente aéreo si hace falta y muestra la alerta estacional de mayo a julio.\n' +
      '• **Tarifas y filtros:** usa **Incluir / Excluir Modelo** y ajusta las 3 tarifas editables (`Player`, `Fans`, `Retro`).\n' +
      '• **Doble exportación Excel:** pulsa **Descargar Lista Proveedor (.xlsx)** (sin precios, listo para enviar al proveedor) o **Descargar para Cargas Masivas (.xlsx)** para reimportar el pedido al sistema luego.'
    );
  }

  // 10. Huella biométrica (cubierta arriba; respaldo directo si incluyó alguna palabra excluida)
  if (/(huella|face id|biometric|webauthn)/.test(norm)) {
    return (
      'Puedes activar el acceso rápido con **Ingresar con Huella** desde el aviso al entrar al sistema o en **Configuración > Usuarios y Seguridad**.\n\n' +
      '• Usa **WebAuthn** guardado localmente en ese dispositivo (`localStorage`): ningún dato biométrico se sube a la nube ni a Firebase.\n' +
      '• Siempre conservas tu inicio de sesión tradicional con correo y contraseña.'
    );
  }

  // 11. Promo Volumen Player (3+ Player = $15.00) y Candado de Piso de Margen FIFO
  if (
    /(promo|promocion|3\s*player|tres\s*player|15\.00|\$15|detal\s*normal|volumen)/.test(
      norm,
    ) ||
    /(piso de margen|candado.*margen|margen.*fifo|semaforo.*margen)/.test(norm)
  ) {
    const configHint =
      userRole === 'admin'
        ? 'Como Administrador puedes activarla, desactivarla o ajustar sus parámetros desde **Menú > Configuración**.'
        : 'Su activación o ajuste en **Menú > Configuración** es exclusivo del Administrador (**Jesús César**), aunque en cada factura tú puedes anularla puntualmente.';
    return (
      'La regla promocional aplica automáticamente **3+ franelas Player = $15.00 c/u** tanto en **Ventas > Registrar Venta** como en el **Catálogo Público (`?catalogo=1`)**:\n\n' +
      '• **Condición exacta:** solo se activa cuando el carrito reúne **3 o más franelas de versión `Player`** (por ejemplo, `2 Player + 1 Retro` **no** activa la promo; `Retro` y `Fans` conservan siempre su PVP normal).\n' +
      '• **Control en factura:** si no deseas aplicar la promo en una venta puntual, pulsa el botón **Cobrar Detal Normal** dentro del carrito.\n' +
      `• **Piso de Margen FIFO y Configuración:** ${configHint} Además, el **Candado de Piso de Margen FIFO** (semáforo Verde/Ámbar/Rojo) protege \`Costo Base FIFO + Comisión 4%\` y bloquea ventas por debajo del piso para socios no-admin sin autorización del Administrador.`
    );
  }

  // 12. Ventana flotante de Confirmación Rápida (Enter / Esc y guardia 80 ms)
  if (
    /(confirmacion rapida|confirmar.*enter|enter.*esc|esc.*cancelar|80\s*ms|anti[- ]?rebote|ventana.*confirmar)/.test(
      norm,
    )
  ) {
    return (
      'Antes de asentar cualquier operación que genera comprobante **.JPG** (Ventas, Abonos CxC, Devoluciones/Cambios, Compras, Recepciones, Gastos, Inyecciones y Reparto a Socios), se abre una ventana flotante compacta con **Cancelar** y **Confirmar**.\n\n' +
      '• En PC puedes presionar **Enter** para confirmar al instante o **Esc** para cancelar.\n' +
      '• Incluye una guardia anti-rebote de **80 ms** para evitar confirmaciones accidentales justo al abrirse la ventana.'
    );
  }

  // 13. Velocidad, rendimiento, arquitectura, offline y seguridad técnica
  if (
    /(velocidad|rapido|rapida|rapidez|lento|rendimiento|arquitectura|cloudflare|pwa|offline|sin internet|semaforo|sincroniz|concurrente|simultaneo|sobrescri|liviano|ligero|150\s*kb)/.test(
      norm,
    ) ||
    (/(segur|datos|firebase|tiempo real)/.test(norm) &&
      !/(usuario|correo|contrasena|abono|venta|compra)/.test(norm))
  ) {
    return (
      `${cleanName}, **X4SPORT ERP** está diseñado para responder en milisegundos incluso en conexiones móviles:\n\n` +
      '• **PWA local + Cloudflare Workers:** la interfaz corre como PWA instalable cacheada en tu dispositivo y se entrega desde la red edge global de Cloudflare.\n' +
      '• **Transacciones atómicas en Firebase RTDB (`transactErpState`):** cada venta, compra o abono se sincroniza en milisegundos sin sobrescrituras cuando varios socios operan al mismo tiempo.\n' +
      '• **Modo offline y semáforo de red:** incluye cola automática de sincronización offline y un semáforo de calidad de red de 5 niveles.\n' +
      '• **Seguridad biométrica y peso ligero:** el acceso con huella (WebAuthn) nunca sale de tu teléfono y los comprobantes **.JPG** (`< 150 KB`) se generan localmente al vuelo sin inflar la base de datos.'
    );
  }

  // 14. Comprobantes .JPG universales en Movimientos, Reportes y Ver Documento
  if (
    (/(jpg|comprobante|factura|recibo|reimprimir|ver documento|movimiento)/.test(
      norm,
    ) ||
      (/reporte/.test(norm) &&
        /(documento|jpg|comprobante|pdf|excel|ver|descarg|abr)/.test(norm))) &&
    !/(registrar venta|hacer una venta|venta a credito|vender|libro diario)/.test(
      norm,
    )
  ) {
    return (
      'Todas las operaciones clave generan comprobantes **.JPG** livianos reconstruidos al vuelo (con el campo **Registrado por:** en todo comprobante y **Vendedor** en facturas), sin guardar imágenes en Firebase:\n\n' +
      '• **Desde Movimientos:** entra en la pestaña **Movimientos** (tanto en **Finanzas** como en **Inventario**) y pulsa el botón **JPG** en cualquier fila.\n' +
      '• **Desde Reportes:** en **Menú > Reportes** cada fila transaccional tiene su botón **JPG** individual, y el botón superior **Ver Documento** abre el visor oficial consolidado para **Imprimir / PDF**, descargar en **.JPG** o exportar a **Excel (.xlsx)**.'
    );
  }

  return null;
}

export function resolveErpGuideLocalQuery(context: GuideQueryContext): string {
  const { question, userName, userRole = 'partner', activeSubModule } = context;
  const norm = normalizeText(question);

  if (
    /^(hola|buenos dias|buenas tardes|buenas noches|ayuda|que puedes hacer|que haces)\b/.test(
      norm,
    )
  ) {
    const activeRoute = activeSubModule
      ? getBreadcrumbParts(activeSubModule)
      : null;
    const currentWhere = activeRoute
      ? ` Veo que estás en **${activeRoute.moduleLabel} > ${activeRoute.subModuleLabel}**.`
      : '';
    return (
      `¡Hola, ${userName.trim() || 'Usuario'}! Estoy aquí para ayudarte con **X4SPORT ERP**.${currentWhere}\n\n` +
      'Pregúntame cómo usar cualquier módulo, los permisos de tu rol, cómo funciona la **Matriz de 4 Capas**, la promo **3+ Player**, las **Auditorías** (física y bitácora), los comprobantes **.JPG** o la velocidad del sistema.'
    );
  }

  if (isOutOfErpScopeQuery(question)) {
    return buildOutOfScopeResponse(userName);
  }

  const intentAnswer = resolveIntentSpecificAnswer(norm, userName, userRole);
  if (intentAnswer) {
    return intentAnswer;
  }

  let bestEntry: ErpKnowledgeEntry | null = null;
  let bestScore = 0;

  for (const entry of ERP_KNOWLEDGE_BASE) {
    const score = scoreEntry(norm, entry);
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  if (!bestEntry || bestScore < 3) {
    return buildErpGuideMapResponse(userName, userRole, activeSubModule);
  }

  return formatConversationalEntry(bestEntry, userRole, userName);
}

export interface GuideApiRequestPayload {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  userName: string;
  userRole: UserRole;
  activeModule: string;
}

export const GUIDE_REQUEST_TIMEOUT_MS = 25000;

export interface GuideApiResponse {
  ok?: boolean;
  reply?: string;
  fallback?: boolean;
  status?: number;
  error?: string;
  reason?: string;
  detail?: string;
}

export interface GuideErrorInfo {
  status?: number;
  error?: string;
}

export type GuideApiCaller = (
  payload: GuideApiRequestPayload,
) => Promise<GuideApiResponse | null>;

export interface AskErpGuideOptions {
  apiCaller?: GuideApiCaller;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  isOnline?: boolean;
}

export function formatGuideOfflineStatusLabel(
  reason?: string,
  errorInfo?: GuideErrorInfo | string,
): string {
  const normalizedError =
    typeof errorInfo === 'string'
      ? errorInfo.trim()
      : typeof errorInfo?.error === 'string'
        ? errorInfo.error.trim()
        : '';
  const normalizedStatus =
    typeof errorInfo === 'object' &&
    errorInfo !== null &&
    typeof errorInfo.status === 'number' &&
    Number.isFinite(errorInfo.status)
      ? errorInfo.status
      : undefined;

  if (reason === 'MISSING_API_KEY') {
    return 'Modo Offline · Falta GEMINI_API_KEY';
  }

  if (
    reason === 'HTML_EN_VEZ_DE_API' ||
    reason === 'HTTP_404' ||
    reason === 'HTTP_405'
  ) {
    return 'Modo Offline · Ruta API no desplegada';
  }

  if (normalizedError) {
    if (normalizedStatus !== undefined) {
      return `Error API (${normalizedStatus}): ${normalizedError}`;
    }
    const statusMatch = reason?.match(/^(?:GEMINI_)?HTTP_(\d+)$/);
    if (statusMatch) {
      return `Error API (${statusMatch[1]}): ${normalizedError}`;
    }
    return `Error API: ${normalizedError}`;
  }

  if (!reason) {
    return 'Modo Offline · Guía Automática';
  }
  if (
    reason === 'OFFLINE_NO_SIGNAL' ||
    reason === 'NETWORK_ERROR' ||
    reason === 'GEMINI_NETWORK_ERROR'
  ) {
    return 'Modo Offline · Sin señal';
  }
  if (reason === 'TIMEOUT' || reason === 'GEMINI_TIMEOUT') {
    return 'Modo Offline · Red lenta (Timeout)';
  }
  const geminiHttpMatch = reason.match(/^GEMINI_HTTP_(\d+)$/);
  if (geminiHttpMatch) {
    return `Modo Offline · API (${geminiHttpMatch[1]})`;
  }
  const genericHttpMatch = reason.match(/^HTTP_(\d+)$/);
  if (genericHttpMatch) {
    return `Modo Offline · API (${genericHttpMatch[1]})`;
  }
  if (normalizedStatus !== undefined) {
    return `Error API (${normalizedStatus})`;
  }
  return 'Modo Offline · Guía Automática';
}

async function defaultWorkerGuideApiCaller(
  payload: GuideApiRequestPayload,
  options?: Pick<AskErpGuideOptions, 'fetchFn' | 'timeoutMs' | 'isOnline'>,
): Promise<GuideApiResponse> {
  const navigatorOnline =
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true;
  const isOnline = options?.isOnline ?? navigatorOnline;
  if (!isOnline) {
    return { ok: false, fallback: true, reason: 'OFFLINE_NO_SIGNAL' };
  }

  const fetchImpl =
    options?.fetchFn ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) {
    return { ok: false, fallback: true, reason: 'NETWORK_ERROR' };
  }

  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : GUIDE_REQUEST_TIMEOUT_MS;

  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId =
    controller && typeof setTimeout === 'function'
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const res = await fetchImpl(GUIDE_CHAT_API_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      ...(controller ? { signal: controller.signal } : {}),
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      return { ok: false, fallback: true, reason: 'HTML_EN_VEZ_DE_API' };
    }

    if (!contentType.includes('application/json')) {
      if (res.status === 404 || res.status === 405) {
        return { ok: false, fallback: true, reason: `HTTP_${res.status}` };
      }
      let rawError = '';
      try {
        rawError = (await res.text()).trim().slice(0, 200);
      } catch {
        // Ignore body read error
      }
      return {
        ok: false,
        fallback: true,
        status: res.status,
        ...(rawError ? { error: rawError } : {}),
        reason: res.ok ? 'INVALID_CONTENT_TYPE' : `GEMINI_HTTP_${res.status}`,
      };
    }

    const data = (await res.json()) as {
      ok?: unknown;
      reply?: unknown;
      fallback?: unknown;
      status?: unknown;
      error?: unknown;
      reason?: unknown;
      detail?: unknown;
    };

    const serverStatus =
      typeof data?.status === 'number' && Number.isFinite(data.status)
        ? data.status
        : !res.ok
          ? res.status
          : undefined;
    const serverError =
      typeof data?.error === 'string' && data.error.trim()
        ? data.error.trim()
        : typeof data?.detail === 'string' && data.detail.trim()
          ? data.detail.trim()
          : undefined;

    if (!res.ok) {
      const reason =
        typeof data?.reason === 'string' && data.reason
          ? data.reason
          : serverStatus !== undefined
            ? `GEMINI_HTTP_${serverStatus}`
            : `GEMINI_HTTP_${res.status}`;
      return {
        ok: false,
        fallback: true,
        status: serverStatus ?? res.status,
        error: serverError || `HTTP ${res.status}`,
        reason,
        detail: serverError,
      };
    }

    if (data?.fallback === true || data?.ok === false) {
      return {
        ok: false,
        fallback: true,
        ...(serverStatus !== undefined ? { status: serverStatus } : {}),
        ...(serverError ? { error: serverError } : {}),
        reason:
          typeof data?.reason === 'string' && data.reason
            ? data.reason
            : serverStatus !== undefined
              ? `GEMINI_HTTP_${serverStatus}`
              : 'UNKNOWN',
        detail: serverError,
      };
    }

    if (typeof data?.reply === 'string' && data.reply.trim().length > 0) {
      return { ok: true, reply: data.reply.trim() };
    }

    return {
      ok: false,
      fallback: true,
      status: 502,
      error: 'Gemini devolvió una respuesta vacía',
      reason: 'GEMINI_EMPTY_REPLY',
    };
  } catch (err) {
    const isAbort =
      Boolean(controller?.signal?.aborted) ||
      (Boolean(err) &&
        typeof err === 'object' &&
        (err as { name?: string }).name === 'AbortError');
    return {
      ok: false,
      fallback: true,
      reason: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
    };
  } finally {
    if (timeoutId !== null && typeof clearTimeout === 'function') {
      clearTimeout(timeoutId);
    }
  }
}

export async function askErpGuideAssistant(
  context: GuideQueryContext,
  options?: AskErpGuideOptions,
): Promise<{
  text: string;
  source: 'local' | 'gemini';
  reason?: string;
  status?: number;
  error?: string;
}> {
  const activeRoute = context.activeSubModule
    ? getBreadcrumbParts(context.activeSubModule)
    : null;
  const activeModule = activeRoute
    ? `${activeRoute.moduleLabel} > ${activeRoute.subModuleLabel}`
    : 'Panel Principal';

  const rawHistory = context.history ?? [];
  const trimmedHistory = rawHistory.filter(
    (msg, index) =>
      !(
        index === rawHistory.length - 1 &&
        msg.role === 'user' &&
        msg.text.trim() === context.question.trim()
      ),
  );

  const payload: GuideApiRequestPayload = {
    message: context.question.trim(),
    history: trimmedHistory.slice(-8).map((msg) => ({
      role: msg.role,
      text: msg.text,
    })),
    userName: context.userName,
    userRole: context.userRole ?? 'partner',
    activeModule,
  };

  let fallbackReason: string | undefined;
  let fallbackStatus: number | undefined;
  let fallbackError: string | undefined;

  try {
    const response = options?.apiCaller
      ? await options.apiCaller(payload)
      : await defaultWorkerGuideApiCaller(payload, {
          fetchFn: options?.fetchFn,
          timeoutMs: options?.timeoutMs,
          isOnline: options?.isOnline,
        });
    if (
      response &&
      !response.fallback &&
      response.ok !== false &&
      typeof response.reply === 'string' &&
      response.reply.trim().length > 0
    ) {
      return { text: response.reply.trim(), source: 'gemini' };
    }
    if (typeof response?.reason === 'string' && response.reason) {
      fallbackReason = response.reason;
    }
    if (typeof response?.status === 'number' && Number.isFinite(response.status)) {
      fallbackStatus = response.status;
    }
    if (typeof response?.error === 'string' && response.error.trim()) {
      fallbackError = response.error.trim();
    } else if (typeof response?.detail === 'string' && response.detail.trim()) {
      fallbackError = response.detail.trim();
    }
  } catch {
    fallbackReason = 'NETWORK_ERROR';
  }

  return {
    text: resolveErpGuideLocalQuery(context),
    source: 'local',
    ...(fallbackReason ? { reason: fallbackReason } : {}),
    ...(fallbackStatus !== undefined ? { status: fallbackStatus } : {}),
    ...(fallbackError ? { error: fallbackError } : {}),
  };
}
