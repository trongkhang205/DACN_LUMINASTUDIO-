"use client";

import { Suspense, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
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
} from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { resolveSafeAuthCallbackUrl } from "@/lib/vietnamese-search";

function LoginFormContent() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();

  const justRegistered = searchParams.get("registered") === "1";
  const justReset = searchParams.get("reset") === "1";
  const rawCallbackUrl = searchParams.get("callbackUrl") || "";
  const safeCallbackUrl = resolveSafeAuthCallbackUrl(
    rawCallbackUrl,
    typeof window !== "undefined" ? window.location.origin : null
  );
  const urlErrorCode = searchParams.get("error");
  const urlErrorMessage =
    urlErrorCode === "AccessDenied"
      ? "Bạn không có quyền truy cập khu vực này. Vui lòng đăng nhập bằng tài khoản phù hợp."
      : urlErrorCode === "OAuthAccountNotLinked"
      ? "Email này đã được đăng ký bằng phương thức khác. Vui lòng đăng nhập bằng mật khẩu."
      : urlErrorCode === "CredentialsSignin"
      ? "Tên đăng nhập, email hoặc mật khẩu không chính xác."
      : urlErrorCode
      ? "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại."
      : "";
  const displayedError = error || urlErrorMessage;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.");
      return;
    }

    setIsLoading(true);
    setError("");

    try {
      const result = await signIn("credentials", {
        redirect: false,
        username: username.trim(),
        password,
      });

      if (result?.error) {
        setError("Tên đăng nhập, email hoặc mật khẩu không chính xác.");
      } else {
        router.push(safeCallbackUrl);
        router.refresh();
      }
    } catch {
      setError("Không thể kết nối máy chủ. Vui lòng thử lại.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = () => {
    setIsGoogleLoading(true);
    signIn("google", { callbackUrl: safeCallbackUrl });
  };

  return (
    <div className="w-full max-w-md mx-auto space-y-6">
      <div className="space-y-1.5">
        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Đăng nhập</h2>
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
          Chào mừng trở lại. Nhập thông tin để tiếp tục đọc và dịch truyện.
        </p>
      </div>

      {justRegistered && !error && (
        <div
          role="status"
          className="flex items-start gap-2.5 p-3.5 rounded-2xl border text-sm bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Tạo tài khoản thành công. Bạn có thể đăng nhập ngay bây giờ.</span>
        </div>
      )}

      {justReset && !error && (
        <div
          role="status"
          className="flex items-start gap-2.5 p-3.5 rounded-2xl border text-sm bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Đặt lại mật khẩu thành công. Hãy đăng nhập bằng mật khẩu mới.</span>
        </div>
      )}

      {displayedError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3.5 rounded-2xl border text-sm bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{displayedError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <label htmlFor="login-identifier" className="block text-xs font-semibold">
            Tên đăng nhập hoặc Email
          </label>
          <div className="relative">
            <Mail
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--text-muted)" }}
            />
            <input
              id="login-identifier"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="name@example.com hoặc tên tài khoản"
              className="w-full min-h-[48px] pl-10 pr-4 py-3 rounded-2xl border text-sm font-medium outline-none transition-colors duration-200 focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/15"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-default)",
                color: "var(--text-main)",
              }}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="login-password" className="block text-xs font-semibold">
              Mật khẩu
            </label>
            <Link
              href="/forgot-password"
              className="text-xs font-semibold text-[#E91E8C] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E91E8C] rounded"
            >
              Quên mật khẩu?
            </Link>
          </div>
          <div className="relative">
            <Lock
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--text-muted)" }}
            />
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Nhập mật khẩu"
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
              <span>Đang đăng nhập...</span>
            </>
          ) : (
            <>
              <span>Đăng nhập</span>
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
            Hoặc tiếp tục với
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={handleGoogleSignIn}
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

      <p className="text-center text-sm pt-2" style={{ color: "var(--text-muted)" }}>
        Chưa có tài khoản?{" "}
        <Link
          href="/register"
          className="font-bold text-[#E91E8C] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E91E8C] rounded"
        >
          Đăng ký miễn phí
        </Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <AuthShell
      badge="Tài khoản đọc & dịch AI"
      headline="Tiếp tục hành trình đọc truyện không rào cản ngôn ngữ."
      subtitle="Đăng nhập để đồng bộ tủ sách, lịch sử đọc, giọng nghe AI yêu thích và các dự án dịch truyện tranh của bạn."
    >
      <Suspense fallback={<div className="h-96 lumina-shimmer rounded-2xl" />}>
        <LoginFormContent />
      </Suspense>
    </AuthShell>
  );
}
