"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkles, X, Send, Loader2, Bot, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChatQuickAction,
  ChatStoryCard,
  StoryRecCards,
} from "@/components/chat/StoryRecCards";
import { FormattedChatText } from "@/components/chat/FormattedChatText";

interface Message {
  role: "user" | "assistant";
  content: string;
  recommendations?: ChatStoryCard[];
  quickActions?: ChatQuickAction[];
}

interface ReaderAICompanionProps {
  chapterId: string;
  storyTitle: string;
  chapterTitle: string;
  isManga?: boolean;
}

const NOVEL_PROMPTS = [
  "Tóm tắt nhanh chương này trong 3 gạch đầu dòng",
  "Giải thích thuật ngữ hoặc tình tiết quan trọng trong chương",
  "Gợi ý vài bộ tiểu thuyết cùng gu đang có trên web",
];

const MANGA_PROMPTS = [
  "Tóm tắt diễn biến chính trong chương truyện tranh này",
  "Giải thích nhân vật hoặc chiêu thức xuất hiện trong chương",
  "Gợi ý thêm vài bộ truyện tranh tương tự đang có trên web",
];

export function ReaderAICompanion({
  chapterId,
  storyTitle,
  chapterTitle,
  isManga = false,
}: ReaderAICompanionProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // ═══ [V18-GĐ3] AbortController + SeqID + In-Flight Lock cho ReaderAICompanion (chống câu trả lời chương 1 đè sang chương 2!) ═══
  const abortRef = useRef<AbortController | null>(null);
  const reqSeqRef = useRef(0);
  const inFlightRef = useRef(false);

  const cancelAndResetChat = () => {
    reqSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    inFlightRef.current = false;
    setLoading(false);
    setMessages([]);
    setInput("");
  };

  // Làm mới & hủy request đang chạy khi chuyển chương khác
  useEffect(() => {
    cancelAndResetChat();
    return () => {
      reqSeqRef.current += 1;
      abortRef.current?.abort();
    };
  }, [chapterId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading, open]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading || inFlightRef.current) return;

    inFlightRef.current = true;
    const seq = ++reqSeqRef.current;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    const nextMessages: Message[] = [...messages, { role: "user", content: trimmed }];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/reader/ai-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({
          chapterId,
          userMessage: trimmed.slice(0, 500),
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      if (seq !== reqSeqRef.current || ac.signal.aborted) return;
      const data = await res.json().catch(() => ({}));
      if (seq !== reqSeqRef.current || ac.signal.aborted) return;
      if (!res.ok) {
        setMessages([
          ...nextMessages,
          { role: "assistant", content: data.message || "Trợ lý AI hiện tạm bận, vui lòng thử lại." },
        ]);
      } else {
        setMessages([
          ...nextMessages,
          {
            role: "assistant",
            content: data.reply || "Không có phản hồi.",
            recommendations: Array.isArray(data.recommendations) ? data.recommendations : [],
          },
        ]);
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || seq !== reqSeqRef.current) return;
      setMessages([
        ...nextMessages,
        { role: "assistant", content: "Lỗi kết nối tới Trợ lý AI." },
      ]);
    } finally {
      if (seq === reqSeqRef.current) {
        inFlightRef.current = false;
        setLoading(false);
        if (abortRef.current === ac) abortRef.current = null;
      }
    }
  };

  const quickPrompts = isManga ? MANGA_PROMPTS : NOVEL_PROMPTS;

  return (
    <>
      {/* Trigger Button — [V18-MobileFix] Nâng lên bottom-28 trên điện thoại để không bị thanh AudioPlayer che mép dưới */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Mở Trợ lý AI Đọc truyện"
          className="fixed bottom-28 right-3.5 sm:bottom-24 sm:right-6 z-[940] flex items-center gap-2 px-3.5 py-3 sm:px-4 rounded-full bg-[#E91E8C] hover:bg-[#C01278] text-white lumina-press cursor-pointer font-bold text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#E91E8C]"
          style={{ boxShadow: "0 10px 28px rgba(233, 30, 140, 0.34)" }}
        >
          <Sparkles size={16} />
          <span className="hidden sm:inline">Trợ lý AI {isManga ? "Manga" : "Đọc truyện"}</span>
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

            {/* Responsive Panel: Mobile Full-Width Bottom Sheet | Desktop Floating Card */}
            <motion.div
              initial={{ opacity: 0, y: 18, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 14, scale: 0.98 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              role="dialog"
              aria-label="Trợ lý AI Đọc truyện"
              className="fixed inset-x-0 bottom-0 md:inset-x-auto md:bottom-24 md:right-6 z-[950] w-full md:w-[400px] h-[82dvh] md:h-[560px] flex flex-col rounded-t-3xl md:rounded-3xl border overflow-hidden"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border-medium)",
                color: "var(--text-main)",
                boxShadow: "var(--shadow-xl)",
              }}
            >
              {/* Mobile drag visual handle */}
              <div className="md:hidden flex justify-center pt-2.5 pb-1 bg-[#E91E8C]">
                <span className="w-10 h-1 rounded-full bg-white/40" />
              </div>

              {/* Header */}
              <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#E91E8C] text-white shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                    <Bot size={17} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold tracking-wide truncate">
                      Lumina AI · {isManga ? "Truyện tranh" : "Tiểu thuyết"}
                    </p>
                    <p className="text-[10px] text-white/85 truncate">
                      {storyTitle} · Gemini 2.5 Flash
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={cancelAndResetChat}
                      aria-label="Làm mới đoạn chat"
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

              {/* Messages */}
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
                      Xin chào! Mình đang theo dõi chương <strong>{chapterTitle}</strong>. Bạn có thể hỏi tóm tắt, giải thích tình tiết, hoặc nhờ mình gợi ý thêm truyện tương tự đang có trên web.
                    </div>
                    <div className="flex flex-col gap-2">
                      {quickPrompts.map((q) => (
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
                        className={`max-w-[88%] p-3.5 rounded-2xl text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap break-words ${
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
                    <span>Gemini 2.5 Flash đang phân tích chương...</span>
                  </div>
                )}
              </div>

              {/* Input Bar */}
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
                  placeholder="Hỏi tình tiết chương hoặc nhờ gợi ý truyện..."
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
                  aria-label="Gửi câu hỏi"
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
