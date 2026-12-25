import crypto from "crypto";
import nodemailer from "nodemailer";

export const OTP_TTL_MS = 10 * 60 * 1000; // 10 phút
export const MAX_OTP_ATTEMPTS = 5;

export interface PasswordResetChallengePayload {
  userId: string;
  email: string;
  exp: number;
  nonce: string;
  otpMac: string;
  sig: string;
}

interface AttemptRecord {
  count: number;
  exp: number;
}

interface ActiveNonceRecord {
  nonce: string;
  exp: number;
}

const gReset = globalThis as unknown as {
  __luminaOtpAttempts?: Map<string, AttemptRecord>;
  __luminaOtpActiveNonce?: Map<string, ActiveNonceRecord>;
};

const MAX_STORE_ENTRIES = 10_000;
const ATTEMPT_STORE: Map<string, AttemptRecord> =
  gReset.__luminaOtpAttempts ?? (gReset.__luminaOtpAttempts = new Map());
const ACTIVE_NONCE_STORE: Map<string, ActiveNonceRecord> =
  gReset.__luminaOtpActiveNonce ?? (gReset.__luminaOtpActiveNonce = new Map());

function escapeHtml(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getSigningSecret(): string {
  const secret = process.env.NEXTAUTH_SECRET || process.env.AI_SERVICE_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("Thiếu cấu hình NEXTAUTH_SECRET để ký mã khôi phục mật khẩu.");
  }
  return secret;
}

function hmacHex(secret: string, data: string): string {
  return crypto.createHmac("sha256", secret).update(data).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

function cleanupExpiredAttempts(now: number) {
  for (const [k, v] of ATTEMPT_STORE.entries()) {
    if (v.exp <= now) ATTEMPT_STORE.delete(k);
  }
  for (const [k, v] of ACTIVE_NONCE_STORE.entries()) {
    if (v.exp <= now) ACTIVE_NONCE_STORE.delete(k);
  }
  if (ATTEMPT_STORE.size > MAX_STORE_ENTRIES) {
    let toRemove = ATTEMPT_STORE.size - Math.floor(MAX_STORE_ENTRIES * 0.8);
    for (const k of ATTEMPT_STORE.keys()) {
      ATTEMPT_STORE.delete(k);
      if (--toRemove <= 0) break;
    }
  }
  if (ACTIVE_NONCE_STORE.size > MAX_STORE_ENTRIES) {
    let toRemove = ACTIVE_NONCE_STORE.size - Math.floor(MAX_STORE_ENTRIES * 0.8);
    for (const k of ACTIVE_NONCE_STORE.keys()) {
      ACTIVE_NONCE_STORE.delete(k);
      if (--toRemove <= 0) break;
    }
  }
}

export function generateSixDigitOtp(): string {
  const num = crypto.randomInt(100000, 1000000);
  return String(num);
}

/**
 * Tạo challenge token không cần lưu bảng DB:
 * Gắn chặt với (userId + email + currentPasswordHash + exp + nonce).
 * Ngay khi mật khẩu được đổi, currentPasswordHash thay đổi -> mọi challenge cũ tự động vô hiệu!
 */
export function createPasswordResetChallenge(params: {
  userId: string;
  email: string;
  currentPasswordHash: string;
  now?: number;
  otpOverride?: string;
}): { otp: string; challengeToken: string; expiresAt: number } {
  const now = params.now ?? Date.now();
  const exp = now + OTP_TTL_MS;
  const otp = params.otpOverride ?? generateSixDigitOtp();
  const nonce = crypto.randomBytes(12).toString("hex");
  const secret = getSigningSecret();
  const normalizedEmail = params.email.trim().toLowerCase();

  const bindingKey = `${secret}|${params.currentPasswordHash}`;
  const otpMac = hmacHex(bindingKey, `otp|${params.userId}|${normalizedEmail}|${exp}|${nonce}|${otp}`);
  const sig = hmacHex(bindingKey, `sig|${params.userId}|${normalizedEmail}|${exp}|${nonce}|${otpMac}`);

  const payload: PasswordResetChallengePayload = {
    userId: params.userId,
    email: normalizedEmail,
    exp,
    nonce,
    otpMac,
    sig,
  };

  const challengeToken = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  // [V37-H06] Chỉ giữ 1 OTP đang hiệu lực mới nhất cho mỗi tài khoản
  cleanupExpiredAttempts(now);
  ACTIVE_NONCE_STORE.set(params.userId, { nonce, exp });
  return { otp, challengeToken, expiresAt: exp };
}

export type VerifyResetResult =
  | { ok: true; userId: string; email: string }
  | { ok: false; code: "INVALID_TOKEN" | "EXPIRED" | "LOCKED" | "INVALID_OTP"; message: string; remainingAttempts?: number };

export function verifyPasswordResetChallenge(params: {
  challengeToken: string;
  otp: string;
  expectedEmail: string;
  currentPasswordHash: string;
  now?: number;
}): VerifyResetResult {
  const now = params.now ?? Date.now();
  cleanupExpiredAttempts(now);

  let payload: PasswordResetChallengePayload;
  try {
    const raw = Buffer.from(params.challengeToken, "base64url").toString("utf8");
    payload = JSON.parse(raw) as PasswordResetChallengePayload;
  } catch {
    return { ok: false, code: "INVALID_TOKEN", message: "Phiên xác thực không hợp lệ. Vui lòng yêu cầu mã mới." };
  }

  if (
    !payload ||
    typeof payload.userId !== "string" ||
    typeof payload.email !== "string" ||
    typeof payload.exp !== "number" ||
    typeof payload.nonce !== "string" ||
    typeof payload.otpMac !== "string" ||
    typeof payload.sig !== "string"
  ) {
    return { ok: false, code: "INVALID_TOKEN", message: "Phiên xác thực không hợp lệ. Vui lòng yêu cầu mã mới." };
  }

  const normalizedEmail = params.expectedEmail.trim().toLowerCase();
  if (payload.email !== normalizedEmail) {
    return { ok: false, code: "INVALID_TOKEN", message: "Email không khớp với phiên khôi phục hiện tại." };
  }

  if (now > payload.exp) {
    return { ok: false, code: "EXPIRED", message: "Mã xác nhận đã hết hạn (10 phút). Vui lòng gửi lại mã mới." };
  }

  const secret = getSigningSecret();
  const bindingKey = `${secret}|${params.currentPasswordHash}`;
  const expectedSig = hmacHex(
    bindingKey,
    `sig|${payload.userId}|${payload.email}|${payload.exp}|${payload.nonce}|${payload.otpMac}`
  );
  if (!safeEqualHex(payload.sig, expectedSig)) {
    return {
      ok: false,
      code: "INVALID_TOKEN",
      message: "Mã khôi phục đã hết hiệu lực hoặc mật khẩu đã được thay đổi trước đó.",
    };
  }

  // [V37-H06] Nếu tài khoản vừa yêu cầu mã mới hơn, mã cũ lập tức bị vô hiệu
  const activeNonce = ACTIVE_NONCE_STORE.get(payload.userId);
  if (activeNonce && activeNonce.exp > now && activeNonce.nonce !== payload.nonce) {
    return {
      ok: false,
      code: "INVALID_TOKEN",
      message: "Mã xác nhận này đã bị thay thế bởi một mã mới hơn. Vui lòng dùng mã mới nhất.",
    };
  }

  const attemptKey = `${payload.userId}:${payload.nonce}`;
  const existingAttempt = ATTEMPT_STORE.get(attemptKey);
  if (existingAttempt && existingAttempt.count >= MAX_OTP_ATTEMPTS) {
    return {
      ok: false,
      code: "LOCKED",
      message: "Bạn đã nhập sai mã quá 5 lần. Vui lòng yêu cầu mã mới.",
      remainingAttempts: 0,
    };
  }

  const cleanOtp = params.otp.replace(/\s+/g, "");
  const expectedOtpMac = hmacHex(
    bindingKey,
    `otp|${payload.userId}|${payload.email}|${payload.exp}|${payload.nonce}|${cleanOtp}`
  );

  if (!/^\d{6}$/.test(cleanOtp) || !safeEqualHex(payload.otpMac, expectedOtpMac)) {
    const nextCount = (existingAttempt?.count ?? 0) + 1;
    ATTEMPT_STORE.set(attemptKey, { count: nextCount, exp: payload.exp });
    const remaining = Math.max(0, MAX_OTP_ATTEMPTS - nextCount);
    return {
      ok: false,
      code: remaining === 0 ? "LOCKED" : "INVALID_OTP",
      message:
        remaining === 0
          ? "Bạn đã nhập sai mã quá 5 lần. Vui lòng yêu cầu mã mới."
          : `Mã xác nhận không chính xác. Bạn còn ${remaining} lần thử.`,
      remainingAttempts: remaining,
    };
  }

  ATTEMPT_STORE.delete(attemptKey);
  ACTIVE_NONCE_STORE.delete(payload.userId);
  return { ok: true, userId: payload.userId, email: payload.email };
}

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendPasswordResetEmail(params: {
  to: string;
  username: string;
  otp: string;
}): Promise<{ sent: boolean; reason?: string }> {
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  if (!user || !pass) {
    return { sent: false, reason: "SMTP_NOT_CONFIGURED" };
  }

  const host = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT || 465);
  const secure = port === 465;
  const from = process.env.SMTP_FROM?.trim() || `Lumina Studio <${user}>`;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 12000,
  });

  const safeUsername = escapeHtml(params.username);
  const safeOtp = escapeHtml(params.otp);
  const html = `
    <div style="font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:520px;margin:0 auto;padding:28px;background:#FFF5F9;border-radius:20px;border:1px solid #FBCFE8;color:#1A0A14;">
      <div style="margin-bottom:20px;">
        <span style="display:inline-block;padding:6px 12px;border-radius:999px;background:#FCE7F3;color:#E91E8C;font-weight:700;font-size:12px;letter-spacing:0.06em;">LUMINA STUDIO</span>
      </div>
      <h2 style="margin:0 0 10px 0;font-size:22px;color:#1A0A14;">Mã xác nhận đặt lại mật khẩu</h2>
      <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#6B2D50;">
        Xin chào <strong>${safeUsername}</strong>,<br/>
        Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản Lumina Studio của bạn. Vui lòng nhập mã 6 chữ số bên dưới:
      </p>
      <div style="background:#FFFFFF;border:1px solid #FBCFE8;border-radius:16px;padding:18px;text-align:center;margin:20px 0;">
        <div style="font-size:32px;font-weight:800;letter-spacing:0.35em;color:#E91E8C;padding-left:0.35em;">${safeOtp}</div>
      </div>
      <p style="margin:0 0 8px 0;font-size:13px;color:#6B2D50;">
        Mã có hiệu lực trong <strong>10 phút</strong> và chỉ dùng được một lần.
      </p>
      <p style="margin:0;font-size:12px;color:#9D5E7B;">
        Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này — tài khoản của bạn vẫn an toàn.
      </p>
    </div>
  `;

  await transporter.sendMail({
    from,
    to: params.to,
    subject: `[Lumina Studio] Mã xác nhận đặt lại mật khẩu: ${params.otp}`,
    text: `Xin chào ${params.username}, mã xác nhận đặt lại mật khẩu Lumina Studio của bạn là: ${params.otp} (có hiệu lực 10 phút).`,
    html,
  });

  return { sent: true };
}
