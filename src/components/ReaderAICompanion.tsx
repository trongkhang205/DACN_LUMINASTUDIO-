"use client";

import { useState } from "react";
import { Sparkles, X, Send, Loader2 } from "lucide-react";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface ReaderAICompanionProps {
  chapterId: string;
  storyTitle: string;
  chapterTitle: string;
}

const QUICK_PROMPTS = [
  "Tóm tắt nhanh chương này trong 3 gạch đầu dòng",
  "Giải thích các thuật ngữ hoặc cảnh giới xuất hiện trong chương",
  "Nhân vật chính vừa đối mặt với tình huống gì?",
];

export function ReaderAICompanion({
  chapterId,
  storyTitle,
  chapterTitle,
}: ReaderAICompanionProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const nextMessages: Message[] = [...messages, { role: "user", content: trimmed }];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/reader/ai-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chapterId,
          userMessage: trimmed.slice(0, 500),
          history: messages.slice(-6),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages([
          ...nextMessages,
          { role: "assistant", content: data.message || "Vui lòng đăng nhập để sử dụng Trợ lý AI." },
        ]);
      } else {
        setMessages([...nextMessages, { role: "assistant", content: data.reply || "Không có phản hồi." }]);
      }
    } catch {
      setMessages([...nextMessages, { role: "assistant", content: "Lỗi kết nối tới Trợ lý AI." }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed bottom-24 right-5 z-50">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Trợ lý AI Đọc truyện"
          className="flex items-center gap-2 px-4 py-3 rounded-full bg-[#E91E8C] text-white shadow-lg hover:bg-[#C01278] transition-all cursor-pointer font-bold text-xs"
        >
          <Sparkles size={16} />
          <span className="hidden sm:inline">Trợ lý AI</span>
        </button>
      ) : (
        <div className="w-[340px] sm:w-[380px] max-h-[520px] flex flex-col rounded-3xl bg-white border border-pink-200 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 bg-[#E91E8C] text-white">
            <div className="flex items-center gap-2">
              <Sparkles size={16} />
              <span className="text-xs font-black uppercase tracking-wider">Lumina AI Companion</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1 rounded-full hover:bg-white/20 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[220px] max-h-[340px] text-sm">
            {messages.length === 0 ? (
              <div className="space-y-2">
                <p className="text-xs text-[#9D5E7B] font-medium">
                  Hỏi bất cứ điều gì về chương <strong>{chapterTitle}</strong>:
                </p>
                <div className="flex flex-col gap-1.5">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendMessage(q)}
                      className="text-left text-xs px-3 py-2 rounded-xl bg-[#FDF2F8] text-[#9D5E7B] hover:bg-pink-100 hover:text-[#E91E8C] transition-colors cursor-pointer"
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
                  className={`p-3 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-[#E91E8C] text-white ml-8"
                      : "bg-[#FDF2F8] text-[#1A0A14] mr-6 border border-pink-100"
                  }`}
                >
                  {m.content}
                </div>
              ))
            )}
            {loading && (
              <div className="flex items-center gap-2 text-xs text-[#9D5E7B]">
                <Loader2 size={14} className="animate-spin" /> AI đang phân tích chương truyện...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="flex items-center gap-2 p-3 border-t border-pink-100 bg-white"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Hỏi về tình tiết chương này..."
              className="flex-1 text-xs px-3 py-2 rounded-xl border border-pink-200 focus:outline-none focus:border-[#E91E8C]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="p-2 rounded-xl bg-[#E91E8C] text-white disabled:opacity-50 hover:bg-[#C01278] cursor-pointer"
            >
              <Send size={14} />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
