"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
} from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [email, setEmail] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [otpDigits, setOtpDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState("");
  const [infoMsg, setInfoMsg] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const requestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }

    setIsLoading(true);
    setError("");
    setInfoMsg("");

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.message || "Không thể gửi mã xác nhận lúc này.");
        return;
      }

      setChallengeToken(data.challengeToken || "");
      setOtpDigits(["", "", "", "", "", ""]);
      setResendCooldown(60);
      setInfoMsg(data.message || "Mã xác nhận 6 chữ số đã được gửi về email của bạn.");
      setStep(2);
      setTimeout(() => otpRefs.current[0]?.focus(), 100);
    } catch {
      setError("Lỗi kết nối máy chủ. Vui lòng thử lại.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleOtpChange = (index: number, value: string) => {
    const clean = value.replace(/\D/g, "");
    if (!clean) {
      const next = [...otpDigits];
      next[index] = "";
      setOtpDigits(next);
      return;
    }

    if (clean.length > 1) {
      const next = [...otpDigits];
      for (let i = 0; i < 6 && i < clean.length; i++) {
        next[i] = clean[i];
      }
      setOtpDigits(next);
      const focusIdx = Math.min(5, clean.length);
      otpRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...otpDigits];
    next[index] = clean[0];
    setOtpDigits(next);
    if (index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const otp = otpDigits.join("");
    if (!/^\d{6}$/.test(otp)) {
      setError("Vui lòng nhập đủ 6 chữ số mã xác nhận từ email.");
      return;
    }
    if (newPassword.length < 8) {
      setError("Mật khẩu mới phải có tối thiểu 8 ký tự.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Mật khẩu xác nhận chưa khớp.");
      return;
    }

    setIsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp,
          challengeToken,
          newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "Không thể đặt lại mật khẩu.");
        return;
      }

      setStep(3);
      setTimeout(() => router.push("/login?reset=1"), 1800);
    } catch {
      setError("Lỗi kết nối máy chủ. Vui lòng thử lại.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      badge="Khôi phục tài khoản"
      headline="Lấy lại quyền truy cập an toàn chỉ trong vài bước."
      subtitle="Chúng tôi gửi mã xác nhận 6 chữ số có hiệu lực 10 phút tới email đã đăng ký để bảo vệ tài khoản của bạn."
    >
      <div className="w-full max-w-md mx-auto space-y-6">
        {step === 3 ? (
          <div className="py-10 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8 text-emerald-500" />
            </div>
            <h2 className="text-2xl font-extrabold tracking-tight">Đã cập nhật mật khẩu</h2>
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              Mật khẩu mới đã được áp dụng. Đang chuyển về trang đăng nhập...
            </p>
            <div className="pt-2 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[#E91E8C]" />
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#E91E8C]">
                <KeyRound className="w-4 h-4" />
                <span>Bước {step} / 2</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                {step === 1 ? "Quên mật khẩu" : "Nhập mã & Mật khẩu mới"}
              </h2>
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                {step === 1
                  ? "Nhập email gắn với tài khoản Lumina của bạn để nhận mã xác nhận."
                  : `Nhập mã 6 chữ số đã gửi đến ${email} và thiết lập mật khẩu mới.`}
              </p>
            </div>

            {infoMsg && !error && (
              <div
                role="status"
                className="flex items-start gap-2.5 p-3.5 rounded-2xl border text-sm bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoMsg}</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-2xl border text-sm bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {step === 1 ? (
              <form onSubmit={requestOtp} className="space-y-4" noValidate>
                <div className="space-y-1.5">
                  <label htmlFor="forgot-email" className="block text-xs font-semibold">
                    Email tài khoản
                  </label>
                  <div className="relative">
                    <Mail
                      className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: "var(--text-muted)" }}
                    />
                    <input
                      id="forgot-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@gmail.com"
                      className="w-full min-h-[48px] pl-10 pr-4 py-3 rounded-2xl border text-sm font-medium outline-none transition-colors duration-200 focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/15"
                      style={{
                        backgroundColor: "var(--bg-input)",
                        borderColor: "var(--border-default)",
                        color: "var(--text-main)",
                      }}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full min-h-[48px] py-3.5 px-5 rounded-2xl bg-[#E91E8C] hover:bg-[#C01278] disabled:opacity-60 text-white font-bold text-sm lumina-press transition-colors duration-200 flex items-center justify-center gap-2 cursor-pointer"
                  style={{ boxShadow: "0 10px 24px rgba(233, 30, 140, 0.24)" }}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang gửi mã xác nhận...</span>
                    </>
                  ) : (
                    <>
                      <span>Gửi mã xác nhận</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetSubmit} className="space-y-4" noValidate>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold">Mã xác nhận 6 chữ số</label>
                    <button
                      type="button"
                      disabled={resendCooldown > 0 || isLoading}
                      onClick={() => requestOtp()}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#E91E8C] disabled:opacity-50 cursor-pointer hover:underline"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>
                        {resendCooldown > 0 ? `Gửi lại sau ${resendCooldown}s` : "Gửi lại mã"}
                      </span>
                    </button>
                  </div>

                  <div className="grid grid-cols-6 gap-2">
                    {otpDigits.map((digit, idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          otpRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        aria-label={`Chữ số OTP thứ ${idx + 1}`}
                        value={digit}
                        onChange={(e) => handleOtpChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        className="w-full h-12 sm:h-13 text-center text-lg font-extrabold rounded-xl border outline-none transition-colors duration-150 focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/20"
                        style={{
                          backgroundColor: "var(--bg-input)",
                          borderColor: "var(--border-default)",
                          color: "var(--text-main)",
                        }}
                      />
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reset-new-pwd" className="block text-xs font-semibold">
                    Mật khẩu mới
                  </label>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: "var(--text-muted)" }}
                    />
                    <input
                      id="reset-new-pwd"
                      type={showNewPwd ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Tối thiểu 8 ký tự"
                      className="w-full min-h-[48px] pl-10 pr-12 py-3 rounded-2xl border text-sm font-medium outline-none transition-colors duration-200 focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/15"
                      style={{
                        backgroundColor: "var(--bg-input)",
                        borderColor: "var(--border-default)",
                        color: "var(--text-main)",
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPwd((prev) => !prev)}
                      aria-label={showNewPwd ? "Ẩn mật khẩu mới" : "Hiện mật khẩu mới"}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer hover:bg-[#E91E8C]/10"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {showNewPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <PasswordStrengthMeter password={newPassword} />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reset-confirm-pwd" className="block text-xs font-semibold">
                    Xác nhận mật khẩu mới
                  </label>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: "var(--text-muted)" }}
                    />
                    <input
                      id="reset-confirm-pwd"
                      type={showConfirmPwd ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Nhập lại mật khẩu mới"
                      className="w-full min-h-[48px] pl-10 pr-12 py-3 rounded-2xl border text-sm font-medium outline-none transition-colors duration-200 focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/15"
                      style={{
                        backgroundColor: "var(--bg-input)",
                        borderColor: "var(--border-default)",
                        color: "var(--text-main)",
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPwd((prev) => !prev)}
                      aria-label={showConfirmPwd ? "Ẩn mật khẩu xác nhận" : "Hiện mật khẩu xác nhận"}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer hover:bg-[#E91E8C]/10"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {showConfirmPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setStep(1);
                      setError("");
                    }}
                    className="sm:w-auto min-h-[48px] px-4 py-3 rounded-2xl border text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-default)",
                      color: "var(--text-main)",
                    }}
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Đổi email</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="flex-1 min-h-[48px] py-3.5 px-5 rounded-2xl bg-[#E91E8C] hover:bg-[#C01278] disabled:opacity-60 text-white font-bold text-sm lumina-press transition-colors duration-200 flex items-center justify-center gap-2 cursor-pointer"
                    style={{ boxShadow: "0 10px 24px rgba(233, 30, 140, 0.24)" }}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Đang xác nhận...</span>
                      </>
                    ) : (
                      <>
                        <span>Đặt lại mật khẩu</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}

            <p className="text-center text-sm pt-2" style={{ color: "var(--text-muted)" }}>
              Nhớ lại mật khẩu rồi?{" "}
              <Link href="/login" className="font-bold text-[#E91E8C] hover:underline">
                Quay lại đăng nhập
              </Link>
            </p>
          </>
        )}
      </div>
    </AuthShell>
  );
}
