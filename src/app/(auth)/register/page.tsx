"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  User,
} from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";

export default function RegisterPage() {
  const [formData, setFormData] = useState({
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const router = useRouter();

  const passwordMismatch =
    formData.confirmPassword.length > 0 && formData.password !== formData.confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const username = formData.username.trim();
    const email = formData.email.trim().toLowerCase();

    if (username.length < 3 || username.length > 30) {
      setError("Tên tài khoản phải có từ 3 đến 30 ký tự.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }

    if (formData.password.length < 8) {
      setError("Mật khẩu phải có tối thiểu 8 ký tự.");
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      setError("Mật khẩu xác nhận chưa khớp.");
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          email,
          password: formData.password,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setSuccess(true);
        setTimeout(() => router.push("/login?registered=1"), 1600);
      } else {
        setError(data.message || "Không thể tạo tài khoản. Vui lòng thử lại.");
      }
    } catch {
      setError("Lỗi kết nối máy chủ. Vui lòng thử lại.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      badge="Tạo tài khoản mới"
      headline="Mở khóa trải nghiệm đọc, nghe và dịch truyện thông minh."
      subtitle="Đăng ký nhanh trong vài giây để lưu tủ truyện cá nhân, tùy biến giọng đọc AI và dùng đầy đủ công cụ biên tập."
    >
      {success ? (
        <div className="w-full max-w-md mx-auto py-10 text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8 text-emerald-500" />
          </div>
          <h2 className="text-2xl font-extrabold tracking-tight">Đăng ký thành công</h2>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Tài khoản của bạn đã sẵn sàng. Đang chuyển tới trang đăng nhập...
          </p>
          <div className="pt-2 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-[#E91E8C]" />
          </div>
        </div>
      ) : (
        <div className="w-full max-w-md mx-auto space-y-5">
          <div className="space-y-1.5">
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Tạo tài khoản</h2>
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              Điền thông tin cơ bản bên dưới hoặc đăng ký nhanh bằng Google.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-2xl border text-sm bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label htmlFor="reg-username" className="block text-xs font-semibold">
                  Tên hiển thị
                </label>
                <div className="relative">
                  <User
                    className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ color: "var(--text-muted)" }}
                  />
                  <input
                    id="reg-username"
                    type="text"
                    autoComplete="username"
                    required
                    value={formData.username}
                    onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                    placeholder="vd: minhthu_26"
                    className="w-full min-h-[48px] pl-10 pr-3.5 py-3 rounded-2xl border text-sm font-medium outline-none transition-colors duration-200 focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/15"
                    style={{
                      backgroundColor: "var(--bg-input)",
                      borderColor: "var(--border-default)",
                      color: "var(--text-main)",
                    }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-email" className="block text-xs font-semibold">
                  Địa chỉ Email
                </label>
                <div className="relative">
                  <Mail
                    className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ color: "var(--text-muted)" }}
                  />
                  <input
                    id="reg-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="you@gmail.com"
                    className="w-full min-h-[48px] pl-10 pr-3.5 py-3 rounded-2xl border text-sm font-medium outline-none transition-colors duration-200 focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/15"
                    style={{
                      backgroundColor: "var(--bg-input)",
                      borderColor: "var(--border-default)",
                      color: "var(--text-main)",
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reg-password" className="block text-xs font-semibold">
                Mật khẩu
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: "var(--text-muted)" }}
                />
                <input
                  id="reg-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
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
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer transition-colors duration-150 hover:bg-[#E91E8C]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E91E8C]"
                  style={{ color: "var(--text-muted)" }}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <PasswordStrengthMeter password={formData.password} />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reg-confirm" className="block text-xs font-semibold">
                Xác nhận mật khẩu
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: "var(--text-muted)" }}
                />
                <input
                  id="reg-confirm"
                  type={showConfirm ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={formData.confirmPassword}
                  onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                  placeholder="Nhập lại mật khẩu"
                  className="w-full min-h-[48px] pl-10 pr-12 py-3 rounded-2xl border text-sm font-medium outline-none transition-colors duration-200 focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/15"
                  style={{
                    backgroundColor: "var(--bg-input)",
                    borderColor: passwordMismatch ? "#F43F5E" : "var(--border-default)",
                    color: "var(--text-main)",
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((prev) => !prev)}
                  aria-label={showConfirm ? "Ẩn mật khẩu xác nhận" : "Hiện mật khẩu xác nhận"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer transition-colors duration-150 hover:bg-[#E91E8C]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E91E8C]"
                  style={{ color: "var(--text-muted)" }}
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {passwordMismatch && (
                <p className="text-xs text-rose-500 font-medium">Mật khẩu xác nhận chưa khớp.</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isLoading || isGoogleLoading}
              className="w-full min-h-[48px] py-3.5 px-5 rounded-2xl bg-[#E91E8C] hover:bg-[#C01278] disabled:opacity-60 text-white font-bold text-sm lumina-press transition-colors duration-200 flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#E91E8C]"
              style={{ boxShadow: "0 10px 24px rgba(233, 30, 140, 0.24)" }}
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang tạo tài khoản...</span>
                </>
              ) : (
                <>
                  <span>Tạo tài khoản</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="relative py-1">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" style={{ borderColor: "var(--border-default)" }} />
            </div>
            <div className="relative flex justify-center">
              <span
                className="px-3 text-xs font-medium"
                style={{ backgroundColor: "var(--bg-card)", color: "var(--text-muted)" }}
              >
                Hoặc đăng ký nhanh
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setIsGoogleLoading(true);
              signIn("google", { callbackUrl: "/" });
            }}
            disabled={isLoading || isGoogleLoading}
            className="w-full min-h-[48px] flex items-center justify-center gap-3 py-3 px-4 rounded-2xl border font-semibold text-sm lumina-press transition-colors duration-200 cursor-pointer disabled:opacity-60 hover:border-[#E91E8C]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E91E8C]"
            style={{
              backgroundColor: "var(--bg-secondary)",
              borderColor: "var(--border-default)",
              color: "var(--text-main)",
            }}
          >
            {isGoogleLoading ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#E91E8C]" />
            ) : (
              <img
                src="https://authjs.dev/img/providers/google.svg"
                alt=""
                className="w-5 h-5"
              />
            )}
            <span>Tiếp tục với Google</span>
          </button>

          <p className="text-center text-sm pt-1" style={{ color: "var(--text-muted)" }}>
            Đã có tài khoản?{" "}
            <Link
              href="/login"
              className="font-bold text-[#E91E8C] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E91E8C] rounded"
            >
              Đăng nhập ngay
            </Link>
          </p>
        </div>
      )}
    </AuthShell>
  );
}
