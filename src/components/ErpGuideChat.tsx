import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertCircle,
  Bot,
  MessageCircle,
  Minus,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import type { SubModuleId } from '../types/erp';
import type { ERPUser } from '../utils/auth';
import {
  askErpGuideAssistant,
  buildInitialGreeting,
  clampBubblePosition,
  clearGuideChatSession,
  computeAdaptiveChatWindowRect,
  ERP_GUIDE_QUICK_CHIPS,
  GUIDE_DRAG_THRESHOLD_PX,
  isGuideSessionExpired,
  loadGuideBubblePosition,
  loadGuideChatSession,
  parseGuideBoldSegments,
  resolveRestingBubbleCoords,
  saveGuideBubblePosition,
  saveGuideChatSession,
  snapBubbleToEdge,
  type ErpGuideBubblePosition,
  type ErpGuideMessage,
  type ErpGuideSessionState,
} from '../utils/erpGuideAssistant';

interface ErpGuideChatProps {
  currentUser: ERPUser;
  activeSubModule: SubModuleId;
  visible: boolean;
}

interface ActiveDragState {
  pointerId: number;
  startX: number;
  startY: number;
  originLeft: number;
  originTop: number;
  maxDistance: number;
  lastLeft: number;
  lastTop: number;
}

function getViewportDimensions(): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800 };
  }
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

function renderFormattedInlineText(
  text: string,
  keyPrefix: string,
  isUser: boolean,
) {
  const sanitizedText = text.replace(/\*\*([^*\n]+)\*\*/g, '**$1**');
  const codeParts = sanitizedText.split(/(`[^`\n]+`)/g);

  return codeParts.flatMap((part, codeIdx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={`${keyPrefix}-c-${codeIdx}`}
          className={
            isUser
              ? 'rounded bg-slate-950/15 px-1 py-0.5 font-mono text-[11px] font-semibold text-slate-950'
              : 'rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[11px] text-slate-900 dark:bg-slate-800/90 dark:text-sky-200'
          }
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    return parseGuideBoldSegments(part).map((segment, segIdx) => {
      const cleanSegmentText = segment.text.replace(/\*\*/g, '');
      return segment.bold ? (
        <strong
          key={`${keyPrefix}-b-${codeIdx}-${segIdx}`}
          className={
            isUser
              ? 'font-bold text-slate-950'
              : 'font-semibold text-slate-950 dark:text-white'
          }
        >
          {cleanSegmentText}
        </strong>
      ) : (
        <span key={`${keyPrefix}-t-${codeIdx}-${segIdx}`}>
          {cleanSegmentText}
        </span>
      );
    });
  });
}

function renderFormattedGuideMessage(
  text: string,
  msgId: string,
  isUser: boolean,
) {
  const lines = text.split(/\r?\n/);
  const blocks: Array<
    | { type: 'paragraph'; lines: string[] }
    | {
        type: 'list';
        items: Array<{ marker: string; content: string; nested: boolean }>;
      }
  > = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    const bulletMatch = rawLine.match(/^(\s*)(?:•|-|\*)\s+(.+)$/);
    const numberedMatch = rawLine.match(/^(\s*)(\d+\.)\s+(.+)$/);

    if (bulletMatch) {
      const nested = bulletMatch[1].length >= 2;
      const content = bulletMatch[2];
      const last = blocks[blocks.length - 1];
      if (last && last.type === 'list') {
        last.items.push({ marker: '•', content, nested });
      } else {
        blocks.push({
          type: 'list',
          items: [{ marker: '•', content, nested }],
        });
      }
      continue;
    }

    if (numberedMatch) {
      const nested = numberedMatch[1].length >= 2;
      const content = numberedMatch[3];
      const last = blocks[blocks.length - 1];
      if (last && last.type === 'list') {
        last.items.push({ marker: numberedMatch[2], content, nested });
      } else {
        blocks.push({
          type: 'list',
          items: [{ marker: numberedMatch[2], content, nested }],
        });
      }
      continue;
    }

    const last = blocks[blocks.length - 1];
    if (last && last.type === 'paragraph') {
      last.lines.push(trimmed);
    } else {
      blocks.push({ type: 'paragraph', lines: [trimmed] });
    }
  }

  if (blocks.length === 0) {
    return <span>{text}</span>;
  }

  return (
    <div className="space-y-2 break-words">
      {blocks.map((block, blockIdx) => {
        if (block.type === 'list') {
          return (
            <ul key={`${msgId}-ul-${blockIdx}`} className="space-y-1">
              {block.items.map((item, itemIdx) => (
                <li
                  key={`${msgId}-li-${blockIdx}-${itemIdx}`}
                  className={`flex items-start gap-1.5 ${item.nested ? 'pl-3' : ''}`}
                >
                  <span
                    className={`shrink-0 font-semibold ${
                      isUser ? 'text-slate-900' : 'text-[#38bdf8]'
                    }`}
                    aria-hidden="true"
                  >
                    {item.marker}
                  </span>
                  <span className="min-w-0 flex-1 leading-relaxed">
                    {renderFormattedInlineText(
                      item.content,
                      `${msgId}-li-${blockIdx}-${itemIdx}`,
                      isUser,
                    )}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={`${msgId}-p-${blockIdx}`} className="leading-relaxed">
            {block.lines.map((line, lineIdx) => (
              <span key={`${msgId}-p-${blockIdx}-l-${lineIdx}`}>
                {lineIdx > 0 && <br />}
                {renderFormattedInlineText(
                  line,
                  `${msgId}-p-${blockIdx}-l-${lineIdx}`,
                  isUser,
                )}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

export function ErpGuideChat({
  currentUser,
  activeSubModule: _activeSubModule,
  visible,
}: ErpGuideChatProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [isReplying, setIsReplying] = useState(false);
  const [lastErrorStatus, setLastErrorStatus] = useState<number | null>(null);
  const [session, setSession] = useState<ErpGuideSessionState>(() =>
    loadGuideChatSession(currentUser.id, currentUser.name, currentUser.role),
  );

  const [viewport, setViewport] = useState<{ width: number; height: number }>(
    () => getViewportDimensions(),
  );
  const [savedBubblePos, setSavedBubblePos] =
    useState<ErpGuideBubblePosition | null>(() => loadGuideBubblePosition());
  const [dragCoords, setDragCoords] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<ActiveDragState | null>(null);
  const suppressNextClickRef = useRef(false);

  // Limpiar estado de error al recuperar conexión
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setLastErrorStatus(null);
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Sincronizar / recargar sesión al cambiar de usuario
  useEffect(() => {
    setSession(
      loadGuideChatSession(currentUser.id, currentUser.name, currentUser.role),
    );
    setLastErrorStatus(null);
  }, [currentUser.id, currentUser.name, currentUser.role]);

  // Colapsar ventana si el sidebar oculta la burbuja
  useEffect(() => {
    if (!visible) {
      setIsOpen(false);
    }
  }, [visible]);

  // Mantener burbuja y chat dentro del viewport al rotar o redimensionar
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleResize = () => {
      const nextViewport = getViewportDimensions();
      setViewport(nextViewport);
      setSavedBubblePos((prev) => {
        if (!prev) return prev;
        const clamped = clampBubblePosition(
          prev.side === 'left' ? 12 : nextViewport.width - 68,
          prev.top,
          nextViewport.width,
          nextViewport.height,
        );
        if (clamped.top === prev.top) return prev;
        const updated: ErpGuideBubblePosition = {
          side: prev.side,
          top: clamped.top,
        };
        saveGuideBubblePosition(updated);
        return updated;
      });
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Limpieza automática tras 30 minutos de inactividad
  useEffect(() => {
    const checkExpiration = () => {
      setSession((prev) => {
        if (!isGuideSessionExpired(prev.lastInteractionAt, Date.now())) {
          return prev;
        }
        clearGuideChatSession(currentUser.id);
        return {
          messages: [buildInitialGreeting(currentUser.name, currentUser.role)],
          lastInteractionAt: null,
        };
      });
    };

    const intervalId = window.setInterval(checkExpiration, 30_000);
    return () => window.clearInterval(intervalId);
  }, [currentUser.id, currentUser.name, currentUser.role]);

  // Desplazar al mensaje más reciente
  useEffect(() => {
    if (!isOpen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [isOpen, session.messages, isReplying]);

  if (!visible) {
    return null;
  }

  const restingCoords = resolveRestingBubbleCoords(
    savedBubblePos,
    viewport.width,
    viewport.height,
  );
  const currentBubbleCoords = dragCoords ?? restingCoords;
  const adaptiveWindowRect = computeAdaptiveChatWindowRect(
    restingCoords,
    viewport.width,
    viewport.height,
  );

  const handleOpenChat = () => {
    setSession((prev) => {
      if (isGuideSessionExpired(prev.lastInteractionAt, Date.now())) {
        clearGuideChatSession(currentUser.id);
        return {
          messages: [buildInitialGreeting(currentUser.name, currentUser.role)],
          lastInteractionAt: null,
        };
      }
      return prev;
    });
    setIsOpen(true);
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
  };

  const handleBubblePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const originLeft = restingCoords.left;
    const originTop = restingCoords.top;

    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originLeft,
      originTop,
      maxDistance: 0,
      lastLeft: originLeft,
      lastTop: originTop,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable in synthetic test DOM
    }
  };

  const handleBubblePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current;
    if (!active || active.pointerId !== e.pointerId) return;

    const dx = e.clientX - active.startX;
    const dy = e.clientY - active.startY;
    const distance = Math.hypot(dx, dy);
    if (distance > active.maxDistance) {
      active.maxDistance = distance;
    }

    if (active.maxDistance > GUIDE_DRAG_THRESHOLD_PX) {
      const clamped = clampBubblePosition(
        active.originLeft + dx,
        active.originTop + dy,
        viewport.width,
        viewport.height,
      );
      active.lastLeft = clamped.left;
      active.lastTop = clamped.top;
      setIsDragging(true);
      setDragCoords(clamped);
    }
  };

  const handleBubblePointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current;
    if (!active || active.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture release errors
    }

    const dx = e.clientX - active.startX;
    const dy = e.clientY - active.startY;
    const endDistance = Math.hypot(dx, dy);
    const wasDrag =
      active.maxDistance > GUIDE_DRAG_THRESHOLD_PX ||
      endDistance > GUIDE_DRAG_THRESHOLD_PX;

    const finalLeft = active.lastLeft;
    const finalTop = active.lastTop;
    dragRef.current = null;
    setIsDragging(false);
    setDragCoords(null);

    suppressNextClickRef.current = true;
    window.setTimeout(() => {
      suppressNextClickRef.current = false;
    }, 300);

    if (wasDrag) {
      const snapped = snapBubbleToEdge(
        finalLeft,
        finalTop,
        viewport.width,
        viewport.height,
      );
      setSavedBubblePos(snapped);
      saveGuideBubblePosition(snapped);
      return;
    }

    handleOpenChat();
  };

  const handleBubblePointerCancel = (
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    const active = dragRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    dragRef.current = null;
    setIsDragging(false);
    setDragCoords(null);
  };

  const handleBubbleClick = () => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    handleOpenChat();
  };

  const executeQuestion = async (
    questionText: string,
    messagesBeforeCall: ErpGuideMessage[],
    appendUserMessage: boolean,
  ) => {
    const trimmed = questionText.trim();
    if (!trimmed || isReplying) return;

    const nowMs = Date.now();
    const workingMessages = appendUserMessage
      ? [
          ...messagesBeforeCall,
          {
            id: `user-${nowMs}`,
            role: 'user' as const,
            text: trimmed,
            timestamp: nowMs,
          },
        ]
      : messagesBeforeCall;

    const optimisticSession: ErpGuideSessionState = {
      messages: workingMessages,
      lastInteractionAt: nowMs,
    };

    setSession(optimisticSession);
    saveGuideChatSession(currentUser.id, optimisticSession);
    if (appendUserMessage) {
      setInputValue('');
    }
    setIsReplying(true);
    setLastErrorStatus(null);

    try {
      const result = await askErpGuideAssistant(trimmed, {
        history: messagesBeforeCall,
      });

      const replyTimestamp = Date.now();

      if (result.ok) {
        setLastErrorStatus(null);
        const assistantMessage: ErpGuideMessage = {
          id: `assistant-${replyTimestamp}`,
          role: 'assistant',
          text: result.reply,
          timestamp: replyTimestamp,
        };
        const nextSession: ErpGuideSessionState = {
          messages: [...optimisticSession.messages, assistantMessage],
          lastInteractionAt: replyTimestamp,
        };
        setSession(nextSession);
        saveGuideChatSession(currentUser.id, nextSession);
      } else {
        setLastErrorStatus(result.status);
        const errorMessage: ErpGuideMessage = {
          id: `error-${replyTimestamp}`,
          role: 'assistant',
          text: result.error,
          timestamp: replyTimestamp,
          isError: true,
          errorStatus: result.status,
          retryQuestion: trimmed,
        };
        const nextSession: ErpGuideSessionState = {
          messages: [...optimisticSession.messages, errorMessage],
          lastInteractionAt: replyTimestamp,
        };
        setSession(nextSession);
        saveGuideChatSession(currentUser.id, nextSession);
      }
    } finally {
      setIsReplying(false);
    }
  };

  const handleSendQuestion = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || isReplying) return;

    const nowMs = Date.now();
    const baseMessages = isGuideSessionExpired(session.lastInteractionAt, nowMs)
      ? [buildInitialGreeting(currentUser.name, currentUser.role)]
      : session.messages;

    await executeQuestion(trimmed, baseMessages, true);
  };

  const handleRetryFailedMessage = async (errorMsg: ErpGuideMessage) => {
    if (isReplying || !errorMsg.retryQuestion) return;

    const errorIdx = session.messages.findIndex((m) => m.id === errorMsg.id);
    const messagesWithoutThisError =
      errorIdx >= 0
        ? [
            ...session.messages.slice(0, errorIdx),
            ...session.messages.slice(errorIdx + 1),
          ]
        : session.messages.filter((m) => m.id !== errorMsg.id);

    await executeQuestion(
      errorMsg.retryQuestion,
      messagesWithoutThisError,
      false,
    );
  };

  const headerStatusText = isReplying
    ? 'IA Gemini · Pensando...'
    : lastErrorStatus !== null
      ? `IA Gemini · Error (${lastErrorStatus})`
      : 'IA Gemini · En línea';

  const isHeaderError = !isReplying && lastErrorStatus !== null;

  return (
    <div data-testid="erp-guide-container" className="print:hidden">
      {!isOpen ? (
        <button
          type="button"
          data-testid="erp-guide-bubble"
          onPointerDown={handleBubblePointerDown}
          onPointerMove={handleBubblePointerMove}
          onPointerUp={handleBubblePointerUp}
          onPointerCancel={handleBubblePointerCancel}
          onClick={handleBubbleClick}
          style={{
            left: `${currentBubbleCoords.left}px`,
            top: `${currentBubbleCoords.top}px`,
          }}
          aria-label="Abrir Guía X4SPORT ERP"
          title="Guía X4SPORT ERP (arrastra para mover)"
          className={`fixed z-40 flex h-14 w-14 touch-none select-none items-center justify-center rounded-full border border-[#38bdf8]/60 bg-[#0B1222] text-[#38bdf8] shadow-xl shadow-slate-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8] ${
            isDragging
              ? 'cursor-grabbing scale-105 border-[#38bdf8] bg-[#111C33] transition-none'
              : 'cursor-grab transition-all duration-200 ease-out hover:scale-105 hover:border-[#38bdf8] hover:bg-[#111C33]'
          }`}
        >
          <MessageCircle className="h-6 w-6" aria-hidden="true" />
        </button>
      ) : (
        <section
          data-testid="erp-guide-window"
          aria-label="Asistente Guía X4SPORT ERP"
          style={{
            left: `${adaptiveWindowRect.left}px`,
            top: `${adaptiveWindowRect.top}px`,
            width: `${adaptiveWindowRect.width}px`,
            height: `${adaptiveWindowRect.height}px`,
          }}
          className="fixed z-40 flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-700/80 dark:bg-[#0B1222] dark:text-slate-100"
        >
          {/* Messenger Header */}
          <header className="flex items-center justify-between border-b border-slate-800 bg-[#0B1222] px-3.5 py-2.5 text-white">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#38bdf8]/40 bg-[#38bdf8]/15 text-[#38bdf8]">
                <Bot className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold tracking-tight text-white">
                  Guía X4SPORT ·{' '}
                  <span className="font-medium text-slate-300">
                    {currentUser.role === 'admin' ? 'Admin' : 'Socio'}
                  </span>
                </p>
                <p
                  data-testid="erp-guide-status"
                  title={headerStatusText}
                  className={`flex items-center gap-1.5 truncate text-[11px] ${
                    isHeaderError ? 'text-rose-300' : 'text-sky-300'
                  }`}
                >
                  <span
                    className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
                      isReplying
                        ? 'animate-pulse bg-sky-400'
                        : isHeaderError
                          ? 'bg-rose-400'
                          : 'bg-emerald-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{headerStatusText}</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="erp-guide-minimize-btn"
              onClick={() => setIsOpen(false)}
              aria-label="Minimizar chat a burbuja"
              title="Minimizar a burbuja"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8]"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
          </header>

          {/* Messages Feed */}
          <div
            data-testid="erp-guide-messages"
            className="flex-1 space-y-2.5 overflow-y-auto px-3 py-3"
          >
            {session.messages.map((msg) => {
              const isUser = msg.role === 'user';
              if (msg.isError) {
                return (
                  <div key={msg.id} className="flex justify-start">
                    <div
                      data-testid="erp-guide-error-bubble"
                      className="max-w-[90%] space-y-2 rounded-2xl rounded-tl-sm border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/50 dark:text-rose-100"
                    >
                      <div className="flex items-start gap-2">
                        <AlertCircle
                          className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="font-semibold text-rose-800 dark:text-rose-200">
                            No se pudo obtener respuesta
                            {typeof msg.errorStatus === 'number'
                              ? ` (HTTP ${msg.errorStatus})`
                              : ''}
                          </p>
                          <p className="break-words font-mono text-[11px] leading-relaxed text-rose-700 dark:text-rose-200/90">
                            {msg.text}
                          </p>
                        </div>
                      </div>
                      {msg.retryQuestion && (
                        <button
                          type="button"
                          data-testid="erp-guide-retry-btn"
                          disabled={isReplying}
                          onClick={() => void handleRetryFailedMessage(msg)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-500/40 dark:bg-rose-900/50 dark:text-rose-100 dark:hover:bg-rose-900"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          <span>Reintentar</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                      isUser
                        ? 'rounded-tr-sm bg-[#38bdf8] font-medium text-slate-950'
                        : 'rounded-tl-sm border border-slate-200 bg-slate-100 text-slate-800 dark:border-slate-800 dark:bg-[#131F38] dark:text-slate-100'
                    }`}
                  >
                    {renderFormattedGuideMessage(msg.text, msg.id, isUser)}
                  </div>
                </div>
              );
            })}

            {isReplying && (
              <div className="flex justify-start">
                <div
                  data-testid="erp-guide-loading-bubble"
                  className="inline-flex items-center gap-1.5 rounded-2xl rounded-tl-sm border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#131F38] dark:text-slate-300"
                >
                  <Sparkles
                    className="h-3.5 w-3.5 animate-pulse text-[#38bdf8]"
                    aria-hidden="true"
                  />
                  <span>Consultando IA Gemini...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Quick Question Chips */}
          <div className="border-t border-slate-200/80 bg-slate-50/90 px-2.5 py-2 dark:border-slate-800/80 dark:bg-[#080E1C]">
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {ERP_GUIDE_QUICK_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={isReplying}
                  onClick={() => void handleSendQuestion(chip)}
                  className="shrink-0 rounded-full border border-sky-500/30 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-[#38bdf8] hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#0D1526] dark:text-sky-200 dark:hover:bg-sky-500/15 dark:hover:text-white"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          {/* Input Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendQuestion(inputValue);
            }}
            className="flex items-center gap-2 border-t border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-[#0B1222]"
          >
            <input
              ref={inputRef}
              type="text"
              data-testid="erp-guide-input"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Ej: ¿Dónde elimino un abono?"
              aria-label="Escribe tu consulta sobre X4SPORT ERP"
              className="h-10 min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#38bdf8] focus:outline-none dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <button
              type="submit"
              data-testid="erp-guide-send-btn"
              disabled={isReplying || !inputValue.trim()}
              aria-label="Enviar pregunta"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#38bdf8] text-slate-950 transition-colors hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8]"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
