"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Bot, Loader2, Send, Sparkles, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  ChatQuickAction,
  ChatStoryCard,
  StoryRecCards,
} from "@/components/chat/StoryRecCards";
import { FormattedChatText } from "@/components/chat/FormattedChatText";
import { useGlobalAudio } from "@/context/GlobalAudioContext";

interface AdvisorMessage {
  role: "user" | "assistant";
  content: string;
  recommendations?: ChatStoryCard[];
  quickActions?: ChatQuickAction[];
}

const HIDDEN_GLOBAL_CHAT_PREFIXES = [
  "/read/",
  "/studio",
  "/create",
  "/login",
  "/register",
  "/forgot-password",
  "/admin",
];

const STARTER_PROMPTS = [
  "Gợi ý 3 bộ truyện tranh hay nhất đang có trên web",
  "Có tiểu thuyết nào hấp dẫn để nghe Audio không?",
  "Hướng dẫn mình dịch ảnh và luyện phát âm trên Lumina",
];

export function GlobalAIChatbot() {
  const pathname = usePathname();
  const { isMiniPlayerVisible } = useGlobalAudio();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<AdvisorMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  const hidden = HIDDEN_GLOBAL_CHAT_PREFIXES.some((p) => pathname.startsWith(p));

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading, open]);

  // ═══ [V18-GĐ3] AbortController + SeqID + In-Flight Lock cho GlobalAIChatbot (chống spam & hồi sinh tin nhắn khi bấm Xóa) ═══
  const abortRef = useRef<AbortController | null>(null);
  const reqSeqRef = useRef(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (hidden) {
      reqSeqRef.current += 1;
      abortRef.current?.abort();
      inFlightRef.current = false;
      setLoading(false);
    }
  }, [hidden]);

  useEffect(() => {
    return () => {
      reqSeqRef.current += 1;
      abortRef.current?.abort();
    };
  }, []);

  if (hidden) return null;

  const handleClearChat = () => {
    reqSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    inFlightRef.current = false;
    setLoading(false);
    setMessages([]);
  };

  const sendMessage = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || loading || inFlightRef.current) return;

    inFlightRef.current = true;
    const seq = ++reqSeqRef.current;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    const nextMessages: AdvisorMessage[] = [
      ...messages,
      { role: "user", content: trimmed },
    ];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({
          userMessage: trimmed.slice(0, 500),
          currentPath: pathname,
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      if (seq !== reqSeqRef.current || ac.signal.aborted) return;
      const data = await res.json().catch(() => ({}));
      if (seq !== reqSeqRef.current || ac.signal.aborted) return;
      if (!res.ok) {
        setMessages([
          ...nextMessages,
          {
            role: "assistant",
            content: data.message || "Trợ lý Lumina đang bận, bạn vui lòng thử lại sau nhé.",
          },
        ]);
      } else {
        setMessages([
          ...nextMessages,
          {
            role: "assistant",
            content: data.reply || "Mình chưa tìm thấy thông tin phù hợp.",
            recommendations: Array.isArray(data.recommendations) ? data.recommendations : [],
            quickActions: Array.isArray(data.quickActions) ? data.quickActions : [],
          },
        ]);
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || seq !== reqSeqRef.current) return;
      setMessages([
        ...nextMessages,
        { role: "assistant", content: "Không thể kết nối tới Trợ lý Lumina lúc này." },
      ]);
    } finally {
      if (seq === reqSeqRef.current) {
        inFlightRef.current = false;
        setLoading(false);
        if (abortRef.current === ac) abortRef.current = null;
      }
    }
  };

  return (
    <>
      {/* Trigger Pill — sits cleanly above MobileBottomNav on phone, bottom-right on PC */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Mở Trợ lý tư vấn truyện Lumina AI"
          className={`fixed right-4 md:bottom-6 md:right-6 z-[920] inline-flex items-center gap-2 px-4 py-3 rounded-full bg-[#E91E8C] hover:bg-[#C01278] text-white font-bold text-xs lumina-press cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#E91E8C] transition-[bottom] duration-200 ${
            isMiniPlayerVisible ? "bottom-[152px]" : "bottom-[86px]"
          }`}
          style={{ boxShadow: "0 12px 30px rgba(233, 30, 140, 0.34)" }}
        >
          <Sparkles className="w-4 h-4" />
          <span className="hidden sm:inline">Tư vấn AI</span>
        </button>
      )}

      <AnimatePresence>
        {open && (
          <>
            {/* Mobile backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setOpen(false)}
              className="md:hidden fixed inset-0 bg-black/45 backdrop-blur-xs z-[945]"
              aria-hidden="true"
            />

            {/* Responsive Dialog: Mobile Full-Width Bottom Sheet | Desktop Floating Card */}
            <motion.div
              initial={{ opacity: 0, y: 18, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 14, scale: 0.98 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              role="dialog"
              aria-label="Trợ lý Tư vấn Lumina AI"
              className="fixed inset-x-0 bottom-0 md:inset-x-auto md:bottom-6 md:right-6 z-[950] w-full md:w-[410px] h-[82dvh] md:h-[580px] flex flex-col rounded-t-3xl md:rounded-3xl border overflow-hidden"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border-medium)",
                color: "var(--text-main)",
                boxShadow: "var(--shadow-xl)",
              }}
            >
              {/* Mobile handle */}
              <div className="md:hidden flex justify-center pt-2.5 pb-1 bg-[#E91E8C]">
                <span className="w-10 h-1 rounded-full bg-white/40" />
              </div>

              {/* Header */}
              <div className="flex items-center justify-between gap-2 px-4 py-3.5 bg-[#E91E8C] text-white shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                    <Bot size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold tracking-wide truncate">
                      Lumina AI Advisor
                    </p>
                    <p className="text-[10px] text-white/85 truncate">
                      Tư vấn truyện thực tế trên web · Gemini 2.5 Flash
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearChat}
                      aria-label="Xóa hội thoại"
                      className="w-8 h-8 rounded-xl hover:bg-white/20 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Đóng Trợ lý AI"
                    className="w-8 h-8 rounded-xl hover:bg-white/20 flex items-center justify-center cursor-pointer"
                  >
                    <X size={17} />
                  </button>
                </div>
              </div>

              {/* Body */}
              <div
                ref={scrollRef}
                className="flex-1 overflow-y-auto p-4 space-y-3 text-sm"
                style={{ backgroundColor: "var(--bg-secondary)" }}
              >
                {messages.length === 0 ? (
                  <div className="space-y-3">
                    <div
                      className="p-3.5 rounded-2xl border text-xs leading-relaxed"
                      style={{
                        backgroundColor: "var(--bg-card)",
                        borderColor: "var(--border-default)",
                      }}
                    >
                      Chào bạn! Hãy cho mình biết gu truyện bạn thích (hành động, tiên hiệp, ngôn tình, truyện tranh hay tiểu thuyết có Audio...). Mình sẽ tư vấn và gửi ngay <strong>link bấm vào đọc thẳng</strong> các bộ đang có trên Lumina!
                    </div>

                    <div className="flex flex-col gap-2">
                      {STARTER_PROMPTS.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => sendMessage(q)}
                          className="text-left text-xs font-semibold px-3.5 py-2.5 rounded-2xl border transition-colors duration-150 cursor-pointer hover:border-[#E91E8C] hover:text-[#E91E8C]"
                          style={{
                            backgroundColor: "var(--bg-card)",
                            borderColor: "var(--border-default)",
                            color: "var(--text-main)",
                          }}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((m, idx) => (
                    <div
                      key={idx}
                      className={m.role === "user" ? "flex justify-end" : "flex justify-start"}
                    >
                      <div
                        className={`max-w-[90%] p-3.5 rounded-2xl text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap break-words ${
                          m.role === "user"
                            ? "bg-[#E91E8C] text-white rounded-br-md"
                            : "border rounded-bl-md"
                        }`}
                        style={
                          m.role === "assistant"
                            ? {
                                backgroundColor: "var(--bg-card)",
                                borderColor: "var(--border-default)",
                                color: "var(--text-main)",
                              }
                            : undefined
                        }
                      >
                        <div>
                          <FormattedChatText text={m.content} />
                        </div>
                        {m.role === "assistant" && (
                          <StoryRecCards
                            recommendations={m.recommendations}
                            quickActions={m.quickActions}
                            onNavigate={() => setOpen(false)}
                          />
                        )}
                      </div>
                    </div>
                  ))
                )}

                {loading && (
                  <div
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-2xl border text-xs"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      borderColor: "var(--border-default)",
                      color: "var(--text-muted)",
                    }}
                  >
                    <Loader2 size={14} className="animate-spin text-[#E91E8C]" />
                    <span>Đang tìm truyện hợp gu trong kho Lumina...</span>
                  </div>
                )}
              </div>

              {/* Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage(input);
                }}
                className="flex items-center gap-2 p-3 border-t shrink-0 lumina-safe-bottom"
                style={{
                  backgroundColor: "var(--bg-card)",
                  borderColor: "var(--border-default)",
                }}
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Nhờ AI gợi ý truyện hoặc hỏi cách dùng..."
                  className="flex-1 min-h-[42px] text-xs sm:text-sm px-3.5 py-2 rounded-xl border outline-none focus:border-[#E91E8C]"
                  style={{
                    backgroundColor: "var(--bg-input)",
                    borderColor: "var(--border-default)",
                    color: "var(--text-main)",
                  }}
                />
                <button
                  type="submit"
                  disabled={loading || !input.trim()}
                  aria-label="Gửi tin nhắn"
                  className="w-10 h-10 rounded-xl bg-[#E91E8C] hover:bg-[#C01278] text-white disabled:opacity-45 flex items-center justify-center lumina-press cursor-pointer shrink-0"
                >
                  <Send size={15} />
                </button>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
