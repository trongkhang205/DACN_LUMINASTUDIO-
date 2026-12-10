"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Gauge,
  Loader2,
  Mic,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  X,
} from "lucide-react";
import {
  getLanguageMeta,
  PronunciationEvaluation,
} from "@/lib/translate-utils";

interface PronunciationCoachProps {
  text: string;
  lang: string;
  phonetic?: string;
  pronunciationTip?: string;
  onSpeak: (text: string, lang: string, speed: "normal" | "slow") => Promise<void>;
  speakingKey: string | null;
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "";
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const m of candidates) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return "";
}

// ═══ [V18-GĐ3] Phòng Luyện Phát Âm AI: Thu âm chuẩn MediaRecorder + Sóng âm trực tiếp + Chấm điểm Gemini Multimodal Audio ═══
export function PronunciationCoach({
  text,
  lang,
  phonetic,
  pronunciationTip,
  onSpeak,
  speakingKey,
}: PronunciationCoachProps) {
  const [isListening, setIsListening] = useState(false);
  const [isGrading, setIsGrading] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [finalTranscript, setFinalTranscript] = useState("");
  const [evaluation, setEvaluation] = useState<PronunciationEvaluation | null>(null);
  const [aiFeedback, setAiFeedback] = useState("");
  const [micError, setMicError] = useState("");
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [isPlayingMine, setIsPlayingMine] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordedUrlRef = useRef<string | null>(null);
  const myAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number>(0);
  const peakLevelRef = useRef<number>(0);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const maxDurationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startingRef = useRef(false);
  const mountedRef = useRef(true);
  const gradeAbortRef = useRef<AbortController | null>(null);
  const gradeSeqRef = useRef(0);

  const langMeta = getLanguageMeta(lang);

  const cleanupMeterAndTimers = () => {
    if (meterRafRef.current) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = 0;
    }
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (maxDurationTimerRef.current) {
      clearTimeout(maxDurationTimerRef.current);
      maxDurationTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicLevel(0);
  };

  const releaseRecordedUrl = () => {
    if (recordedUrlRef.current) {
      URL.revokeObjectURL(recordedUrlRef.current);
      recordedUrlRef.current = null;
    }
    setRecordedUrl(null);
  };

  const stopTracksOnly = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      streamRef.current = null;
    }
  };

  // Cleanup chỉ chạy khi component thực sự unmount (KHÔNG phụ thuộc recordedUrl để tránh tự cắt mic khi bấm Đọc lại!)
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      gradeSeqRef.current += 1;
      gradeAbortRef.current?.abort();
      cleanupMeterAndTimers();
      try {
        if (recorderRef.current && recorderRef.current.state !== "inactive") {
          recorderRef.current.onstop = null;
          recorderRef.current.stop();
        }
      } catch {}
      stopTracksOnly();
      if (myAudioRef.current) {
        myAudioRef.current.pause();
        myAudioRef.current = null;
      }
      if (recordedUrlRef.current) {
        URL.revokeObjectURL(recordedUrlRef.current);
        recordedUrlRef.current = null;
      }
    };
  }, []);

  // Reset kết quả khi đổi câu mục tiêu hoặc ngôn ngữ
  useEffect(() => {
    gradeSeqRef.current += 1;
    gradeAbortRef.current?.abort();
    setIsGrading(false);
    setEvaluation(null);
    setAiFeedback("");
    setFinalTranscript("");
    setMicError("");
    releaseRecordedUrl();
  }, [text, lang]);

  const gradeRecordingBlob = async (blob: Blob) => {
    const seq = ++gradeSeqRef.current;
    gradeAbortRef.current?.abort();
    const ac = new AbortController();
    gradeAbortRef.current = ac;

    setIsGrading(true);
    setMicError("");
    try {
      const form = new FormData();
      const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
      form.append("audio", blob, `speech.${ext}`);
      form.append("targetText", text.trim());
      form.append("lang", langMeta.code);

      const res = await fetch("/api/translate/pronunciation", {
        method: "POST",
        body: form,
        signal: ac.signal,
      });
      if (!mountedRef.current || seq !== gradeSeqRef.current) return;

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMicError(data?.message || "Không thể chấm điểm lúc này. Bạn vẫn có thể nghe lại bản thu của mình.");
        return;
      }

      if (data?.noSpeech || !data?.ok) {
        setMicError(
          data?.message || "Chưa nghe rõ giọng nói trong bản thu. Hãy kiểm tra Micro và thử đọc lại nhé!"
        );
        return;
      }

      setFinalTranscript(data.transcript || "");
      setEvaluation(data.evaluation || null);
      setAiFeedback(data.feedback || "");
    } catch (err: any) {
      if (err?.name === "AbortError" || !mountedRef.current || seq !== gradeSeqRef.current) return;
      setMicError("Lỗi kết nối tới AI chấm điểm. Bạn vẫn có thể nghe lại bản ghi âm bên dưới.");
    } finally {
      if (mountedRef.current && seq === gradeSeqRef.current) {
        setIsGrading(false);
      }
    }
  };

  const stopPractice = () => {
    cleanupMeterAndTimers();
    setIsListening(false);
    try {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        // Để recorder.onstop tự thu thập đủ chunk cuối, tạo Blob rồi mới tắt stream tracks!
        recorderRef.current.stop();
        return;
      }
    } catch {}
    stopTracksOnly();
  };

  const startPractice = async () => {
    if (!text.trim() || startingRef.current || isListening || isGrading) return;
    startingRef.current = true;
    gradeSeqRef.current += 1;
    gradeAbortRef.current?.abort();

    setMicError("");
    setEvaluation(null);
    setAiFeedback("");
    setFinalTranscript("");
    setRecordSeconds(0);
    peakLevelRef.current = 0;
    releaseRecordedUrl();

    if (myAudioRef.current) {
      myAudioRef.current.pause();
      setIsPlayingMine(false);
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMicError(
          "Trình duyệt này chưa hỗ trợ ghi âm Micro (cần mở qua HTTPS hoặc localhost trên Chrome/Edge/Safari)."
        );
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      chunksRef.current = [];

      // Thanh sóng âm lượng trực tiếp (AudioContext AnalyserNode) để xác nhận Micro đang bắt tiếng thật
      try {
        const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx: AudioContext = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const dataArr = new Uint8Array(analyser.frequencyBinCount);

          const tickMeter = () => {
            if (!audioCtxRef.current) return;
            analyser.getByteTimeDomainData(dataArr);
            let sum = 0;
            for (let i = 0; i < dataArr.length; i++) {
              const v = (dataArr[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / dataArr.length);
            const pct = Math.min(100, Math.round(rms * 380));
            if (pct > peakLevelRef.current) peakLevelRef.current = pct;
            setMicLevel(pct);
            meterRafRef.current = requestAnimationFrame(tickMeter);
          };
          meterRafRef.current = requestAnimationFrame(tickMeter);
        }
      } catch {}

      const mimeType = pickSupportedRecorderMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const recordedChunks = chunksRef.current.slice();
        const finalMime = recorder.mimeType || mimeType || "audio/webm";
        stopTracksOnly();
        cleanupMeterAndTimers();

        if (!mountedRef.current) return;
        setIsListening(false);

        if (recordedChunks.length === 0) {
          setMicError("Không thu được dữ liệu âm thanh từ Micro. Hãy kiểm tra quyền Micro và thử lại.");
          return;
        }

        const blob = new Blob(recordedChunks, { type: finalMime });
        if (blob.size < 400) {
          setMicError("Đoạn ghi âm quá ngắn. Hãy giữ nút ghi ít nhất 1 giây và đọc rõ câu mẫu.");
          return;
        }

        const url = URL.createObjectURL(blob);
        recordedUrlRef.current = url;
        setRecordedUrl(url);

        // Gửi thẳng bản ghi âm lên Gemini 2.5 Flash Multimodal Audio để chấm điểm!
        void gradeRecordingBlob(blob);
      };

      recorderRef.current = recorder;
      // Dùng timeslice = 250ms để đảm bảo luôn có dữ liệu chunk đầy đủ khi dừng trên mọi trình duyệt
      recorder.start(250);
      setIsListening(true);

      const startedAt = Date.now();
      recordTimerRef.current = setInterval(() => {
        setRecordSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }, 250);

      // Tự dừng an toàn sau 20 giây để không ghi âm vô hạn
      maxDurationTimerRef.current = setTimeout(() => {
        stopPractice();
      }, 20_000);
    } catch (err: any) {
      stopTracksOnly();
      cleanupMeterAndTimers();
      const name = String(err?.name || "");
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setMicError(
          "Trình duyệt đang chặn quyền Micro. Hãy bấm biểu tượng ổ khóa trên thanh địa chỉ → Cho phép Micro rồi thử lại."
        );
      } else if (name === "NotFoundError") {
        setMicError("Không tìm thấy thiết bị Micro trên máy. Hãy cắm tai nghe/Micro và thử lại.");
      } else {
        setMicError("Không thể khởi động Micro. Vui lòng kiểm tra quyền Micro trên trình duyệt và thử lại.");
      }
    } finally {
      startingRef.current = false;
    }
  };

  const playOwnRecording = () => {
    if (!recordedUrl) return;
    if (!myAudioRef.current) {
      myAudioRef.current = new Audio();
    }
    const audio = myAudioRef.current;
    if (isPlayingMine) {
      audio.pause();
      setIsPlayingMine(false);
      return;
    }
    audio.src = recordedUrl;
    audio.onended = () => setIsPlayingMine(false);
    audio.onerror = () => setIsPlayingMine(false);
    setIsPlayingMine(true);
    audio.play().catch(() => setIsPlayingMine(false));
  };

  const cleanText = text.trim();
  // [V18-GĐ3] Khớp đúng định dạng speakingKey từ TranslateView (`normal:...` / `slow:...`)
  const isNormalLoading = speakingKey === `normal:${cleanText}`;
  const isSlowLoading = speakingKey === `slow:${cleanText}`;

  return (
    <div
      className="rounded-3xl border p-5 sm:p-6 space-y-5"
      style={{
        backgroundColor: "var(--bg-card)",
        borderColor: "var(--border-default)",
        boxShadow: "var(--shadow-sm)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#E91E8C]">
            Phòng Luyện Phát Âm AI (Gemini Audio)
          </p>
          <h3 className="text-base sm:text-lg font-extrabold mt-0.5">
            Nghe mẫu &amp; đọc theo ({langMeta.label})
          </h3>
        </div>
        <span
          className="px-3 py-1 rounded-full text-xs font-semibold border"
          style={{
            backgroundColor: "var(--bg-input)",
            borderColor: "var(--border-default)",
            color: "var(--text-muted)",
          }}
        >
          Chuẩn âm: {langMeta.speechLocale}
        </span>
      </div>

      {/* Target Phrase */}
      <div
        className="p-4 sm:p-5 rounded-2xl border space-y-1.5"
        style={{
          backgroundColor: "var(--bg-secondary)",
          borderColor: "var(--border-default)",
        }}
      >
        <p className="text-lg sm:text-xl font-bold leading-relaxed break-words">
          {cleanText || "Nhập từ hoặc câu ở khung trên để bắt đầu luyện phát âm."}
        </p>
        {phonetic && (
          <p className="text-sm font-medium text-[#E91E8C]">{phonetic}</p>
        )}
        {pronunciationTip && (
          <p className="text-xs leading-relaxed pt-1" style={{ color: "var(--text-muted)" }}>
            Mẹo phát âm: {pronunciationTip}
          </p>
        )}
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={!cleanText || Boolean(speakingKey) || isListening}
          onClick={() => onSpeak(cleanText, langMeta.code, "normal")}
          className="min-h-[44px] px-4 py-2.5 rounded-xl border font-semibold text-xs sm:text-sm inline-flex items-center gap-2 lumina-press cursor-pointer disabled:opacity-50 hover:border-[#E91E8C]"
          style={{
            backgroundColor: "var(--bg-input)",
            borderColor: "var(--border-default)",
            color: "var(--text-main)",
          }}
        >
          {isNormalLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#E91E8C]" />
          ) : (
            <Volume2 className="w-4 h-4 text-[#E91E8C]" />
          )}
          <span>Nghe chuẩn (1.0x)</span>
        </button>

        <button
          type="button"
          disabled={!cleanText || Boolean(speakingKey) || isListening}
          onClick={() => onSpeak(cleanText, langMeta.code, "slow")}
          className="min-h-[44px] px-4 py-2.5 rounded-xl border font-semibold text-xs sm:text-sm inline-flex items-center gap-2 lumina-press cursor-pointer disabled:opacity-50 hover:border-[#E91E8C]"
          style={{
            backgroundColor: "var(--bg-input)",
            borderColor: "var(--border-default)",
            color: "var(--text-main)",
          }}
        >
          {isSlowLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#E91E8C]" />
          ) : (
            <Gauge className="w-4 h-4 text-[#E91E8C]" />
          )}
          <span>Nghe chậm tách âm (0.7x)</span>
        </button>

        <button
          type="button"
          disabled={!cleanText || isGrading}
          onClick={isListening ? stopPractice : startPractice}
          className={`min-h-[44px] px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm inline-flex items-center gap-2 lumina-press cursor-pointer disabled:opacity-50 text-white ${
            isListening
              ? "bg-rose-600 hover:bg-rose-700"
              : "bg-[#E91E8C] hover:bg-[#C01278]"
          }`}
          style={{ boxShadow: "0 8px 20px rgba(233, 30, 140, 0.24)" }}
        >
          {isGrading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>AI đang chấm điểm...</span>
            </>
          ) : isListening ? (
            <>
              <Square className="w-4 h-4 fill-current" />
              <span>Dừng &amp; Chấm điểm ({recordSeconds}s)</span>
            </>
          ) : (
            <>
              <Mic className="w-4 h-4" />
              <span>Bấm Micro đọc theo</span>
            </>
          )}
        </button>

        {recordedUrl && !isListening && (
          <button
            type="button"
            onClick={playOwnRecording}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border font-semibold text-xs sm:text-sm inline-flex items-center gap-2 lumina-press cursor-pointer hover:border-emerald-500"
            style={{
              backgroundColor: "rgba(16, 185, 129, 0.10)",
              borderColor: "rgba(16, 185, 129, 0.30)",
              color: "#10B981",
            }}
          >
            <Play className="w-4 h-4" />
            <span>{isPlayingMine ? "Đang phát giọng bạn..." : "Nghe lại giọng bạn"}</span>
          </button>
        )}
      </div>

      {/* Live Mic Level Meter */}
      {isListening && (
        <div
          role="status"
          className="p-4 rounded-2xl border space-y-2.5 bg-[#E91E8C]/10 border-[#E91E8C]/25"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E91E8C] animate-pulse shrink-0" />
              <p className="text-sm font-bold text-[#E91E8C]">
                Đang ghi âm giọng bạn ({recordSeconds}s) — đọc xong bấm &ldquo;Dừng &amp; Chấm điểm&rdquo;
              </p>
            </div>
            <span className="text-xs font-bold text-[#E91E8C] tabular-nums">
              {micLevel > 5 ? "Đang bắt tiếng tốt" : "Hãy nói to hơn chút..."}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-white/60 dark:bg-black/30 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#E91E8C] to-[#F472B6] transition-[width] duration-75"
              style={{ width: `${Math.max(4, micLevel)}%` }}
            />
          </div>
        </div>
      )}

      {isGrading && (
        <div
          role="status"
          className="p-3.5 rounded-2xl border flex items-center gap-3 bg-pink-500/10 border-pink-500/25"
        >
          <Loader2 className="w-4 h-4 animate-spin text-[#E91E8C] shrink-0" />
          <p className="text-xs sm:text-sm font-semibold text-[#E91E8C]">
            Gemini AI đang nghe trực tiếp bản ghi âm và phân tích từng âm tiết của bạn...
          </p>
        </div>
      )}

      {micError && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl border text-xs sm:text-sm flex items-start gap-2 bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-300"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{micError}</span>
        </div>
      )}

      {/* Evaluation Score & Word-by-Word Breakdown */}
      {evaluation && (
        <div
          className="p-4 sm:p-5 rounded-2xl border space-y-4 lumina-enter"
          style={{
            backgroundColor: "var(--bg-secondary)",
            borderColor: "var(--border-medium)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className="w-14 h-14 rounded-2xl flex items-center justify-center font-extrabold text-lg border"
                style={{
                  backgroundColor:
                    evaluation.score >= 85
                      ? "rgba(16, 185, 129, 0.14)"
                      : evaluation.score >= 62
                      ? "rgba(245, 158, 11, 0.14)"
                      : "rgba(244, 63, 94, 0.14)",
                  borderColor:
                    evaluation.score >= 85
                      ? "rgba(16, 185, 129, 0.35)"
                      : evaluation.score >= 62
                      ? "rgba(245, 158, 11, 0.35)"
                      : "rgba(244, 63, 94, 0.35)",
                  color:
                    evaluation.score >= 85
                      ? "#10B981"
                      : evaluation.score >= 62
                      ? "#D97706"
                      : "#E11D48",
                }}
              >
                {evaluation.score}%
              </div>
              <div>
                <p className="text-sm font-extrabold">{evaluation.level}</p>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  Khớp chuẩn {evaluation.matchedCount}/{evaluation.totalCount} âm tiết · AI nghe được: &ldquo;
                  {finalTranscript}&rdquo;
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={isListening || isGrading}
              onClick={startPractice}
              className="px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#E91E8C] disabled:opacity-50"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border-default)",
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Đọc lại</span>
            </button>
          </div>

          {aiFeedback && (
            <div className="p-3 rounded-xl bg-[#E91E8C]/8 border border-[#E91E8C]/20 flex items-start gap-2 text-xs sm:text-sm leading-relaxed">
              <Sparkles className="w-4 h-4 text-[#E91E8C] shrink-0 mt-0.5" />
              <span>{aiFeedback}</span>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {evaluation.tokens.map((tok, i) => {
              const isMatch = tok.status === "match";
              const isClose = tok.status === "close";
              return (
                <span
                  key={`${tok.word}-${i}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold border"
                  style={{
                    backgroundColor: isMatch
                      ? "rgba(16, 185, 129, 0.12)"
                      : isClose
                      ? "rgba(245, 158, 11, 0.12)"
                      : "rgba(244, 63, 94, 0.12)",
                    borderColor: isMatch
                      ? "rgba(16, 185, 129, 0.3)"
                      : isClose
                      ? "rgba(245, 158, 11, 0.3)"
                      : "rgba(244, 63, 94, 0.3)",
                    color: isMatch ? "#059669" : isClose ? "#B45309" : "#E11D48",
                  }}
                >
                  {isMatch ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : isClose ? (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  ) : (
                    <X className="w-3.5 h-3.5" />
                  )}
                  <span>{tok.word}</span>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
