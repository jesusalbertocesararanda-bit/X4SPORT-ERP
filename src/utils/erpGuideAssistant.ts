import type { ERPUser } from './auth';

type UserRole = ERPUser['role'];

export const GUIDE_BUBBLE_STORAGE_KEY = 'x4sport_erp_guide_bubble_enabled';
export const GUIDE_BUBBLE_POS_STORAGE_KEY = 'x4sport_erp_guide_bubble_pos';
export const GUIDE_CHAT_STORAGE_KEY_PREFIX = 'x4sport_erp_guide_chat_v1';
export const GUIDE_INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutos
export const GUIDE_MODEL_NAME = 'gemini-3.5-flash-lite';
export const GUIDE_CHAT_API_PATH = '/api/guide-chat';
export const GUIDE_REQUEST_TIMEOUT_MS = 25000; // 25 segundos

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
  isError?: boolean;
  errorStatus?: number;
  retryQuestion?: string;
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
    text: `Hola, ${cleanName} 👋 Soy tu guía de X4SPORT ERP impulsada por IA Gemini. Pregúntame dónde está cualquier botón, ruta o cómo hacer una operación.${roleHint}`,
    timestamp: Date.now(),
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
            !m.isError &&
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
    const cleanMessages = session.messages
      .filter((m) => !m.isError)
      .slice(-40);
    storage.setItem(
      getGuideChatStorageKey(userId),
      JSON.stringify({
        messages: cleanMessages,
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

export interface GuideApiHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

export interface GuideApiRequestPayload {
  message: string;
  history: GuideApiHistoryTurn[];
}

export interface GuideApiResponse {
  ok?: boolean;
  reply?: string;
  status?: number;
  error?: string;
}

export type GuideApiResult =
  | { ok: true; reply: string }
  | { ok: false; status: number; error: string };

export type GuideApiCaller = (
  payload: GuideApiRequestPayload,
) => Promise<GuideApiResponse | null>;

export interface AskErpGuideOptions {
  history?: ErpGuideMessage[];
  apiCaller?: GuideApiCaller;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  isOnline?: boolean;
}

export function buildSanitizedGuidePayload(
  question: string,
  history: ErpGuideMessage[] = [],
): GuideApiRequestPayload {
  const cleanMessage = question.trim();

  const candidateMessages = history.filter(
    (msg) =>
      Boolean(msg) &&
      !msg.isError &&
      msg.id !== 'guide-greeting' &&
      typeof msg.text === 'string' &&
      msg.text.trim().length > 0,
  );

  // Evitar duplicar el mensaje actual si ya se agregó optimísticamente al final
  if (candidateMessages.length > 0) {
    const lastMsg = candidateMessages[candidateMessages.length - 1];
    if (lastMsg.role === 'user' && lastMsg.text.trim() === cleanMessage) {
      candidateMessages.pop();
    }
  }

  const sanitizedHistory: GuideApiHistoryTurn[] = candidateMessages
    .slice(-6)
    .map((msg) => ({
      role: msg.role === 'user' ? 'user' : 'model',
      text: msg.text.trim(),
    }));

  return {
    message: cleanMessage,
    history: sanitizedHistory,
  };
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
    return {
      ok: false,
      status: 0,
      error: 'Sin conexión a internet en el dispositivo.',
    };
  }

  const fetchImpl =
    options?.fetchFn ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) {
    return {
      ok: false,
      status: 0,
      error: 'Cliente HTTP fetch no disponible en este entorno.',
    };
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
      return {
        ok: false,
        status: res.status || 404,
        error:
          'El servidor devolvió HTML en lugar de JSON desde /api/guide-chat.',
      };
    }

    if (!contentType.includes('application/json')) {
      let rawText = '';
      try {
        rawText = (await res.text()).trim().slice(0, 300);
      } catch {
        // Ignore read error
      }
      return {
        ok: false,
        status: res.status,
        error:
          rawText ||
          `Respuesta no JSON del servidor (HTTP ${res.status}).`,
      };
    }

    let data: {
      ok?: unknown;
      reply?: unknown;
      status?: unknown;
      error?: unknown;
    };
    try {
      data = (await res.json()) as {
        ok?: unknown;
        reply?: unknown;
        status?: unknown;
        error?: unknown;
      };
    } catch {
      return {
        ok: false,
        status: res.status || 502,
        error: 'No se pudo parsear la respuesta JSON de /api/guide-chat.',
      };
    }

    const serverStatus =
      typeof data?.status === 'number' && Number.isFinite(data.status)
        ? data.status
        : res.status;
    const serverError =
      typeof data?.error === 'string' && data.error.trim()
        ? data.error.trim()
        : undefined;

    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        status: serverStatus || 500,
        error: serverError || `Error HTTP ${serverStatus || res.status}`,
      };
    }

    if (typeof data?.reply === 'string' && data.reply.trim().length > 0) {
      return { ok: true, reply: data.reply.trim() };
    }

    return {
      ok: false,
      status: 502,
      error: 'El servidor respondió sin texto de Gemini.',
    };
  } catch (err) {
    const isAbort =
      Boolean(controller?.signal?.aborted) ||
      (Boolean(err) &&
        typeof err === 'object' &&
        (err as { name?: string }).name === 'AbortError');
    if (isAbort) {
      return {
        ok: false,
        status: 408,
        error: `Tiempo de espera agotado (${Math.round(timeoutMs / 1000)}s) esperando respuesta de Gemini.`,
      };
    }
    const errMsg =
      err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message.trim()
        : '';
    return {
      ok: false,
      status: 0,
      error: errMsg || 'Error de red consultando /api/guide-chat.',
    };
  } finally {
    if (timeoutId !== null && typeof clearTimeout === 'function') {
      clearTimeout(timeoutId);
    }
  }
}

export async function askErpGuideAssistant(
  question: string,
  options?: AskErpGuideOptions,
): Promise<GuideApiResult> {
  const payload = buildSanitizedGuidePayload(question, options?.history ?? []);
  if (!payload.message) {
    return {
      ok: false,
      status: 400,
      error: 'La consulta no puede estar vacía.',
    };
  }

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
      response.ok === true &&
      typeof response.reply === 'string' &&
      response.reply.trim().length > 0
    ) {
      return { ok: true, reply: response.reply.trim() };
    }

    const status =
      typeof response?.status === 'number' && Number.isFinite(response.status)
        ? response.status
        : 500;
    const error =
      typeof response?.error === 'string' && response.error.trim()
        ? response.error.trim()
        : `Error HTTP ${status}`;

    return { ok: false, status, error };
  } catch (err) {
    const errMsg =
      err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message.trim()
        : '';
    return {
      ok: false,
      status: 0,
      error: errMsg || 'Error de red consultando /api/guide-chat.',
    };
  }
}
