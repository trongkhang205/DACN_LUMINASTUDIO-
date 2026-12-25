"use client";

import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { useSession } from "next-auth/react";
import { useState, useEffect } from "react";
import {
  Settings,
  User,
  Headphones,
  Type,
  Save,
  ShieldCheck,
  Zap,
  LayoutDashboard,
  Loader2,
  ChevronRight,
  Upload,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  KeyRound,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { loadReaderPrefs, saveReaderPrefs } from "@/components/ReaderSettingsPopover";

const VOICE_OPTIONS = [
  { id: "kokoro:ngoc_huyen", label: "Ngọc Huyền — Nữ miền Bắc (Kokoro 24kHz)" },
  { id: "kokoro:manh_dung", label: "Mạnh Dũng — Nam miền Bắc (Kokoro 24kHz)" },
  { id: "vi-VN-HoaiMyNeural", label: "Hoài My — Nữ Neural (Edge-TTS)" },
  { id: "vi-VN-NamMinhNeural", label: "Nam Minh — Nam Neural (Edge-TTS)" },
];

export default function SettingsPage() {
  const { data: session, status, update } = useSession();
  const [saving, setSaving] = useState(false);
  const [voice, setVoice] = useState("kokoro:ngoc_huyen");
  const [autoPlay, setAutoPlay] = useState(false);
  const [theme, setTheme] = useState("light");
  const [fontSize, setFontSize] = useState(18);
  const [username, setUsername] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Password & Security state
  const [hasPassword, setHasPassword] = useState<boolean>(true);
  const [provider, setProvider] = useState<number>(0);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [changingPwd, setChangingPwd] = useState(false);

  useEffect(() => {
    const savedVoice = localStorage.getItem("lumina_voice");
    const savedAutoPlay = localStorage.getItem("lumina_autoplay");
    const savedTheme = localStorage.getItem("lumina_theme");
    const savedFontSize = localStorage.getItem("lumina_fontsize");

    if (savedVoice) setVoice(savedVoice);
    if (savedAutoPlay) setAutoPlay(savedAutoPlay === "true");
    if (savedTheme) setTheme(savedTheme);
    if (savedFontSize) {
      const parsed = parseInt(savedFontSize, 10);
      if (!Number.isNaN(parsed)) setFontSize(parsed);
    }
  }, []);

  useEffect(() => {
    if (!session?.user) return;
    setUsername((prev) => prev || session.user?.name || "");
    setAvatarUrl((prev) => prev || (session.user as any)?.image || "");

    fetch("/api/user/change-password")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        if (typeof data.username === "string") setUsername(data.username);
        if (typeof data.avatar === "string" && data.avatar) setAvatarUrl(data.avatar);
        setHasPassword(Boolean(data.hasPassword));
        setProvider(Number(data.provider || 0));
      })
      .catch(() => {});

    // [V37-C10] Nạp cài đặt đọc truyện & giọng đọc đã đồng bộ trên SQL Server
    fetch("/api/user/settings")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const s = data?.settings;
        if (!s || typeof s !== "object") return;
        if (typeof s.ttsVoiceType === "string" && s.ttsVoiceType) {
          setVoice(s.ttsVoiceType);
        }
        if (typeof s.autoPlay === "boolean") {
          setAutoPlay(s.autoPlay);
        }
        if (typeof s.fontSize === "number" && s.fontSize >= 14 && s.fontSize <= 32) {
          setFontSize(s.fontSize);
        }
        if (typeof s.theme === "number") {
          const mappedTheme = s.theme === 0 ? "dark" : s.theme === 2 ? "system" : "light";
          setTheme(mappedTheme);
        }
      })
      .catch(() => {});
  }, [session]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error("Ảnh đại diện vượt quá giới hạn 5MB.");
      return;
    }

    setUploadingAvatar(true);
    const toastId = toast.loading("Đang tải ảnh đại diện lên máy chủ...");

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/user/upload-avatar", {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.url) {
        setAvatarUrl(data.url);
        toast.success("Tải ảnh thành công. Nhấn Lưu thay đổi để cập nhật hồ sơ.", { id: toastId });
      } else {
        toast.error(data.error || "Không thể tải ảnh đại diện.", { id: toastId });
      }
    } catch {
      toast.error("Lỗi kết nối máy chủ khi tải ảnh.", { id: toastId });
    } finally {
      setUploadingAvatar(false);
      e.target.value = "";
    }
  };

  const handleSave = async () => {
    setSaving(true);

    localStorage.setItem("lumina_voice", voice);
    localStorage.setItem("lumina_autoplay", autoPlay.toString());
    localStorage.setItem("lumina_theme", theme);
    localStorage.setItem("theme", theme);
    localStorage.setItem("lumina_fontsize", fontSize.toString());

    // [V37-C10] Đồng bộ trực tiếp với ReaderPrefs (trang đọc truyện đọc ngay lập tức)
    try {
      const currentPrefs = loadReaderPrefs();
      saveReaderPrefs({ ...currentPrefs, fontSize });
    } catch {
      // Ignore storage quota errors
    }

    const activeTheme =
      theme === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : theme;

    document.documentElement.setAttribute("data-theme", activeTheme);
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(activeTheme);
    document.documentElement.style.colorScheme = activeTheme;
    window.dispatchEvent(
      new CustomEvent("lumina-theme-change", { detail: { theme: activeTheme, activeTheme } })
    );

    if (!session?.user) {
      toast.success("Đã lưu tùy chọn hiển thị trên thiết bị này.");
      setSaving(false);
      return;
    }

    try {
      const payload: { avatar?: string; username?: string } = {};
      if (avatarUrl.trim()) payload.avatar = avatarUrl.trim();
      if (username.trim()) payload.username = username.trim();

      const themeCode = theme === "dark" ? 0 : theme === "system" ? 2 : 1;
      const [profileRes, settingsRes] = await Promise.all([
        fetch("/api/user/profile", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }),
        fetch("/api/user/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            theme: themeCode,
            fontSize,
            ttsVoiceType: voice,
            autoPlay,
          }),
        }),
      ]);

      const data = await profileRes.json().catch(() => ({}));
      const settingsData = await settingsRes.json().catch(() => ({}));

      if (profileRes.ok && settingsRes.ok) {
        await update({
          name: data.user?.username || username.trim(),
          image: data.user?.avatar || avatarUrl.trim(),
        });
        toast.success("Đã cập nhật hồ sơ và đồng bộ cài đặt lên tài khoản.");
      } else {
        toast.error(data.error || settingsData.error || "Không thể lưu đầy đủ cài đặt.");
      }
    } catch {
      toast.error("Lỗi kết nối máy chủ khi lưu hồ sơ.");
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasPassword && !currentPassword) {
      toast.error("Vui lòng nhập mật khẩu hiện tại.");
      return;
    }
    if (newPassword.length < 8) {
      toast.error("Mật khẩu mới phải có tối thiểu 8 ký tự.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Mật khẩu xác nhận chưa khớp.");
      return;
    }

    setChangingPwd(true);
    try {
      const res = await fetch("/api/user/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success(data.message || "Đã cập nhật mật khẩu thành công.");
        setHasPassword(true);
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      } else {
        toast.error(data.error || "Không thể đổi mật khẩu.");
      }
    } catch {
      toast.error("Lỗi kết nối máy chủ khi đổi mật khẩu.");
    } finally {
      setChangingPwd(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col relative">
      <Header />

      <main className="flex-1 pt-24 sm:pt-32 pb-24 sm:pb-20 relative z-10">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#E91E8C]/10 text-[#E91E8C] border border-[#E91E8C]/20 flex items-center justify-center shrink-0">
              <Settings className="w-6 h-6" />
            </div>
            <div>
              <h1
                className="text-2xl sm:text-3xl font-extrabold tracking-tight"
                style={{ color: "var(--text-main)" }}
              >
                Tài khoản &amp; Cài đặt
              </h1>
              <p className="text-sm mt-0.5" style={{ color: "var(--text-muted)" }}>
                Quản lý hồ sơ cá nhân, bảo mật mật khẩu và tùy chọn đọc truyện.
              </p>
            </div>
          </div>

          {status === "unauthenticated" && (
            <div
              className="p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border-default)",
              }}
            >
              <div>
                <p className="font-bold text-sm" style={{ color: "var(--text-main)" }}>
                  Bạn chưa đăng nhập
                </p>
                <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
                  Đăng nhập để chỉnh sửa hồ sơ, đồng bộ tủ truyện và quản lý mật khẩu.
                </p>
              </div>
              <Link
                href="/login"
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#E91E8C] hover:bg-[#C01278] text-white font-semibold text-sm lumina-press"
              >
                Đăng nhập ngay
              </Link>
            </div>
          )}

          {/* Profile Info */}
          {session?.user && (
            <section
              className="rounded-3xl p-5 sm:p-8 border space-y-6"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border-default)",
                boxShadow: "var(--shadow-sm)",
              }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <User className="w-5 h-5 text-[#E91E8C]" />
                  <h2 className="text-base font-bold" style={{ color: "var(--text-main)" }}>
                    Thông tin cá nhân
                  </h2>
                </div>
                {provider === 1 && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Liên kết Google
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-start gap-6">
                {/* Avatar */}
                <div className="flex flex-col items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => document.getElementById("avatar-upload")?.click()}
                    disabled={uploadingAvatar}
                    className={`w-24 h-24 rounded-2xl bg-[#E91E8C]/10 border flex items-center justify-center text-3xl font-extrabold text-[#E91E8C] overflow-hidden relative group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E91E8C] ${
                      uploadingAvatar ? "opacity-60" : ""
                    }`}
                    style={{ borderColor: "var(--border-medium)" }}
                    aria-label="Tải ảnh đại diện mới"
                  >
                    <input
                      id="avatar-upload"
                      type="file"
                      accept="image/png, image/jpeg, image/webp"
                      className="hidden"
                      onChange={handleAvatarUpload}
                      disabled={uploadingAvatar}
                    />
                    {avatarUrl ? (
                      <img src={avatarUrl} alt="Ảnh đại diện" className="w-full h-full object-cover" />
                    ) : (
                      (username || session.user.name || "U").charAt(0).toUpperCase()
                    )}
                    <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                      <Upload className="w-5 h-5 text-white mb-1" />
                      <span className="text-[11px] font-semibold text-white">Đổi ảnh</span>
                    </div>
                  </button>
                  <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    PNG/JPG/WEBP &le; 5MB
                  </span>
                </div>

                {/* Fields */}
                <div className="flex-1 w-full space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="settings-username" className="block text-xs font-semibold">
                        Tên hiển thị
                      </label>
                      <input
                        id="settings-username"
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Nhập tên hiển thị (3–30 ký tự)"
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-sm font-medium outline-none focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/15"
                        style={{
                          backgroundColor: "var(--bg-input)",
                          borderColor: "var(--border-default)",
                          color: "var(--text-main)",
                        }}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="settings-email" className="block text-xs font-semibold">
                        Email đăng ký
                      </label>
                      <input
                        id="settings-email"
                        type="email"
                        disabled
                        value={session.user.email || ""}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-sm font-medium opacity-70 cursor-not-allowed"
                        style={{
                          backgroundColor: "var(--bg-secondary)",
                          borderColor: "var(--border-default)",
                          color: "var(--text-muted)",
                        }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="settings-avatar-url" className="block text-xs font-semibold">
                      Hoặc dán đường dẫn ảnh đại diện (HTTPS)
                    </label>
                    <input
                      id="settings-avatar-url"
                      type="text"
                      value={avatarUrl}
                      onChange={(e) => setAvatarUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-sm outline-none focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/15"
                      style={{
                        backgroundColor: "var(--bg-input)",
                        borderColor: "var(--border-default)",
                        color: "var(--text-main)",
                      }}
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Security & Change Password */}
          {session?.user && (
            <section
              className="rounded-3xl p-5 sm:p-8 border space-y-5"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border-default)",
                boxShadow: "var(--shadow-sm)",
              }}
            >
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-5 h-5 text-[#E91E8C]" />
                <div>
                  <h2 className="text-base font-bold" style={{ color: "var(--text-main)" }}>
                    {hasPassword ? "Đổi mật khẩu" : "Thiết lập mật khẩu bổ sung"}
                  </h2>
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {hasPassword
                      ? "Cập nhật mật khẩu định kỳ để giữ an toàn cho tài khoản của bạn."
                      : "Tài khoản này đang dùng Google. Bạn có thể tạo thêm mật khẩu để đăng nhập bằng email bất cứ lúc nào."}
                  </p>
                </div>
              </div>

              <form onSubmit={handlePasswordChange} className="space-y-4">
                {hasPassword && (
                  <div className="space-y-1.5">
                    <label htmlFor="pwd-current" className="block text-xs font-semibold">
                      Mật khẩu hiện tại
                    </label>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        style={{ color: "var(--text-muted)" }}
                      />
                      <input
                        id="pwd-current"
                        type={showCurrentPwd ? "text" : "password"}
                        autoComplete="current-password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="Nhập mật khẩu hiện tại"
                        className="w-full min-h-[44px] pl-10 pr-11 py-2.5 rounded-xl border text-sm outline-none focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/15"
                        style={{
                          backgroundColor: "var(--bg-input)",
                          borderColor: "var(--border-default)",
                          color: "var(--text-main)",
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPwd((v) => !v)}
                        aria-label={showCurrentPwd ? "Ẩn mật khẩu hiện tại" : "Hiện mật khẩu hiện tại"}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {showCurrentPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="pwd-new" className="block text-xs font-semibold">
                      Mật khẩu mới
                    </label>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        style={{ color: "var(--text-muted)" }}
                      />
                      <input
                        id="pwd-new"
                        type={showNewPwd ? "text" : "password"}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Tối thiểu 8 ký tự"
                        className="w-full min-h-[44px] pl-10 pr-11 py-2.5 rounded-xl border text-sm outline-none focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/15"
                        style={{
                          backgroundColor: "var(--bg-input)",
                          borderColor: "var(--border-default)",
                          color: "var(--text-main)",
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPwd((v) => !v)}
                        aria-label={showNewPwd ? "Ẩn mật khẩu mới" : "Hiện mật khẩu mới"}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {showNewPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="pwd-confirm" className="block text-xs font-semibold">
                      Xác nhận mật khẩu mới
                    </label>
                    <input
                      id="pwd-confirm"
                      type={showNewPwd ? "text" : "password"}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Nhập lại mật khẩu mới"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-sm outline-none focus:border-[#E91E8C] focus:ring-2 focus:ring-[#E91E8C]/15"
                      style={{
                        backgroundColor: "var(--bg-input)",
                        borderColor: "var(--border-default)",
                        color: "var(--text-main)",
                      }}
                    />
                  </div>
                </div>

                <PasswordStrengthMeter password={newPassword} />

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <Link
                    href="/forgot-password"
                    className="text-xs font-semibold text-[#E91E8C] hover:underline"
                  >
                    Quên mật khẩu hiện tại? Khôi phục qua Email
                  </Link>
                  <button
                    type="submit"
                    disabled={changingPwd || !newPassword}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl border font-semibold text-sm lumina-press transition-colors duration-200 inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 hover:border-[#E91E8C]"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-medium)",
                      color: "var(--text-main)",
                    }}
                  >
                    {changingPwd ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-[#E91E8C]" />
                        <span>Đang cập nhật...</span>
                      </>
                    ) : (
                      <span>{hasPassword ? "Cập nhật mật khẩu" : "Lưu mật khẩu"}</span>
                    )}
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* Admin Portal Shortcut */}
          {(session?.user as any)?.role >= 1 && (
            <section
              className="rounded-3xl p-6 sm:p-8 border"
              style={{
                backgroundColor: "rgba(233, 30, 140, 0.08)",
                borderColor: "rgba(233, 30, 140, 0.25)",
              }}
            >
              <div className="flex items-center gap-3 mb-5">
                <div className="w-10 h-10 rounded-xl bg-[#E91E8C] text-white flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold" style={{ color: "var(--text-main)" }}>
                    Khu vực Quản trị viên
                  </h2>
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    Truy cập nhanh bảng điều khiển quản lý truyện và công cụ cào dữ liệu.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Link
                  href="/admin"
                  className="flex items-center justify-between p-4 rounded-2xl border lumina-card-hover transition-colors duration-200"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    borderColor: "var(--border-default)",
                  }}
                >
                  <div className="flex items-center gap-3">
                    <LayoutDashboard className="w-5 h-5 text-[#E91E8C]" />
                    <span className="font-semibold text-sm">Bảng điều khiển Admin</span>
                  </div>
                  <ChevronRight className="w-4 h-4" style={{ color: "var(--text-muted)" }} />
                </Link>
                <Link
                  href="/admin/scanner"
                  className="flex items-center justify-between p-4 rounded-2xl border lumina-card-hover transition-colors duration-200"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    borderColor: "var(--border-default)",
                  }}
                >
                  <div className="flex items-center gap-3">
                    <Zap className="w-5 h-5 text-[#E91E8C]" />
                    <span className="font-semibold text-sm">Trạm cào truyện AI</span>
                  </div>
                  <ChevronRight className="w-4 h-4" style={{ color: "var(--text-muted)" }} />
                </Link>
              </div>
            </section>
          )}

          {/* Reading & Audio Preferences */}
          <section
            className="rounded-3xl p-5 sm:p-8 border space-y-6"
            style={{
              backgroundColor: "var(--bg-card)",
              borderColor: "var(--border-default)",
              boxShadow: "var(--shadow-sm)",
            }}
          >
            <div className="flex items-center gap-2.5">
              <Headphones className="w-5 h-5 text-[#E91E8C]" />
              <h2 className="text-base font-bold" style={{ color: "var(--text-main)" }}>
                Giọng đọc AI &amp; Hiển thị
              </h2>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                Giọng đọc mặc định (Tiếng Việt)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {VOICE_OPTIONS.map((opt) => {
                  const selected = voice === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setVoice(opt.id)}
                      className="text-left px-4 py-3 rounded-xl border text-xs sm:text-sm font-semibold transition-colors duration-150 cursor-pointer flex items-center justify-between gap-2"
                      style={{
                        backgroundColor: selected ? "rgba(233, 30, 140, 0.10)" : "var(--bg-input)",
                        borderColor: selected ? "#E91E8C" : "var(--border-default)",
                        color: selected ? "#E91E8C" : "var(--text-main)",
                      }}
                    >
                      <span>{opt.label}</span>
                      {selected && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              className="flex items-center justify-between gap-4 p-4 rounded-2xl border"
              style={{
                backgroundColor: "var(--bg-secondary)",
                borderColor: "var(--border-default)",
              }}
            >
              <div>
                <p className="font-semibold text-sm">Tự động phát Audio khi sang chương mới</p>
                <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                  Tự động đọc tiếp mạch truyện mà không cần bấm lại nút phát.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoPlay}
                onClick={() => setAutoPlay((v) => !v)}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer ${
                  autoPlay ? "bg-[#E91E8C]" : "bg-pink-200 dark:bg-slate-700"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-200 ${
                    autoPlay ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div
                className="p-4 rounded-2xl border space-y-3"
                style={{
                  backgroundColor: "var(--bg-secondary)",
                  borderColor: "var(--border-default)",
                }}
              >
                <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                  <Type className="w-4 h-4 text-[#E91E8C]" />
                  <span>Giao diện hiển thị</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: "light", label: "Sáng" },
                    { id: "dark", label: "Tối" },
                    { id: "system", label: "Hệ thống" },
                  ].map((t) => {
                    const active = theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTheme(t.id)}
                        className="py-2.5 rounded-xl text-xs font-bold border transition-colors duration-150 cursor-pointer"
                        style={{
                          backgroundColor: active ? "#E91E8C" : "var(--bg-card)",
                          borderColor: active ? "#E91E8C" : "var(--border-default)",
                          color: active ? "#FFFFFF" : "var(--text-main)",
                        }}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="p-4 rounded-2xl border space-y-3"
                style={{
                  backgroundColor: "var(--bg-secondary)",
                  borderColor: "var(--border-default)",
                }}
              >
                <p className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                  Cỡ chữ đọc truyện mặc định
                </p>
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setFontSize(Math.max(14, fontSize - 2))}
                    className="w-10 h-10 rounded-xl border font-bold text-[#E91E8C] flex items-center justify-center cursor-pointer"
                    style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                    aria-label="Giảm cỡ chữ"
                  >
                    -
                  </button>
                  <div className="text-center">
                    <span className="text-xl font-extrabold text-[#E91E8C]">{fontSize}</span>
                    <span className="text-xs ml-1" style={{ color: "var(--text-muted)" }}>
                      px
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFontSize(Math.min(32, fontSize + 2))}
                    className="w-10 h-10 rounded-xl border font-bold text-[#E91E8C] flex items-center justify-center cursor-pointer"
                    style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                    aria-label="Tăng cỡ chữ"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          </section>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="w-full sm:w-auto min-h-[48px] px-8 py-3.5 rounded-2xl bg-[#E91E8C] hover:bg-[#C01278] disabled:opacity-60 text-white font-bold text-sm lumina-press transition-colors duration-200 inline-flex items-center justify-center gap-2 cursor-pointer"
              style={{ boxShadow: "0 10px 24px rgba(233, 30, 140, 0.24)" }}
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang lưu thay đổi...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Lưu thay đổi</span>
                </>
              )}
            </button>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
