import { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import CredentialsProvider from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import bcrypt from "bcrypt";
import crypto from "crypto";
import net from "net";

function extractSanitizedAuthIp(req: unknown): string {
  if (process.env.TRUST_PROXY_HEADERS === "false") return "local";
  const headers = (req as { headers?: unknown })?.headers as
    | { get?: (name: string) => string | null }
    | Record<string, string | undefined>
    | undefined;
  if (!headers) return "unknown";
  const read = (k: string): string | undefined =>
    typeof (headers as { get?: unknown }).get === "function"
      ? ((headers as { get: (n: string) => string | null }).get(k) ?? undefined)
      : (headers as Record<string, string | undefined>)[k];

  const candidates = [
    read("cf-connecting-ip"),
    read("x-real-ip"),
    read("x-forwarded-for")?.split(",")[0],
  ];
  for (const raw of candidates) {
    const trimmed = raw?.trim().replace(/^\[|\]$/g, "");
    if (trimmed && trimmed.length <= 64 && net.isIP(trimmed) !== 0) {
      return trimmed;
    }
  }
  return "unknown";
}

export const authOptions: NextAuthOptions = {
  session: {
    strategy: "jwt",
    maxAge: 7 * 24 * 60 * 60, // 7 ngày thay vì 30 ngày mặc định
  },
  pages: {
    signIn: "/login",
  },
  secret: process.env.NEXTAUTH_SECRET,
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID || "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
    }),
    CredentialsProvider({
      name: "Tài khoản",
      credentials: {
        username: { label: "Tên đăng nhập / Email", type: "text" },
        password: { label: "Mật khẩu", type: "password" },
      },
      async authorize(credentials, req) {
        if (!credentials?.username || !credentials?.password) {
          throw new Error("Vui lòng nhập đầy đủ thông tin");
        }

        const identifier = credentials.username.trim();
        const identifierLower = identifier.toLowerCase();
        const ipStr = extractSanitizedAuthIp(req);

        const rlIp = checkRateLimit(`login-ip:${ipStr}`, 15, 15 * 60_000);
        const rlAcc = checkRateLimit(`login-acc:${identifierLower}`, 10, 15 * 60_000);
        if (!rlIp.allowed || !rlAcc.allowed) {
          const waitSec = Math.max(rlIp.retryAfterSec, rlAcc.retryAfterSec);
          throw new Error(`Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ${waitSec} giây.`);
        }

        const user = await prisma.user.findFirst({
          where: {
            OR: [
              { email: identifierLower },
              { email: identifier },
              { username: identifier },
            ],
          },
          select: {
            id: true,
            username: true,
            email: true,
            avatar: true,
            role: true,
            passwordHash: true,
            tokenVersion: true,
          },
        });

        if (!user || !user.passwordHash) {
          throw new Error("Tên đăng nhập hoặc mật khẩu không đúng.");
        }

        const isPasswordValid = await bcrypt.compare(credentials.password, user.passwordHash);

        if (!isPasswordValid) {
          throw new Error("Tên đăng nhập hoặc mật khẩu không đúng.");
        }

        return {
          id: user.id,
          name: user.username,
          email: user.email,
          image: user.avatar,
          role: user.role,
          tokenVersion: user.tokenVersion,
        } as any;
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "google") {
        // [V37-H04] Bắt buộc Google đã xác minh email trước khi tạo hoặc ghép tài khoản
        const emailVerified = (profile as { email_verified?: boolean } | undefined)?.email_verified;
        if (!profile?.email || emailVerified !== true) {
          return false;
        }
        const normalizedEmail = profile.email.trim().toLowerCase();

        const existingUser = await prisma.user.findUnique({
          where: { email: normalizedEmail },
        });

        if (!existingUser) {
          await prisma.user.create({
            data: {
              email: normalizedEmail,
              username:
                (profile.name?.replace(/\s+/g, "").toLowerCase().slice(0, 15) || "user") +
                "_" +
                crypto.randomBytes(4).toString("hex"),
              provider: 1,
              providerId: account.providerAccountId,
              avatar: (profile as any).picture || user.image,
              settings: {
                create: {
                  theme: 1,
                },
              },
            },
          });
        }
      }
      return true;
    },
    async jwt({ token, user, account, trigger }) {
      // [V37-H05/H06] Rút chu kỳ đồng bộ quyền & tokenVersion xuống 60s
      const ROLE_SYNC_INTERVAL_MS = 60 * 1000;

      if (user) {
        if (account?.provider === "google") {
          const normalizedEmail = String(user.email || "").trim().toLowerCase();
          const dbUser = await prisma.user.findUnique({
            where: { email: normalizedEmail },
            select: { id: true, username: true, role: true, avatar: true, tokenVersion: true },
          });
          if (dbUser) {
            token.id = dbUser.id;
            token.name = dbUser.username;
            token.role = dbUser.role;
            token.image = dbUser.avatar;
            token.tokenVersion = dbUser.tokenVersion;
            token.revoked = false;
            token.roleSyncedAt = Date.now();
          }
        } else {
          token.id = user.id;
          token.name = user.name;
          token.role = (user as any).role;
          token.image = (user as any).image;
          token.tokenVersion = Number((user as any).tokenVersion ?? 0);
          token.revoked = false;
          token.roleSyncedAt = Date.now();
        }
        return token;
      }

      if (token.revoked) {
        return token;
      }

      // [V37-M01] Khi client gọi session.update(), luôn đọc lại thông tin chuẩn từ DB thay vì tin payload client
      const shouldSync =
        Boolean(token.id) &&
        (trigger === "update" ||
          !token.roleSyncedAt ||
          Date.now() - Number(token.roleSyncedAt) > ROLE_SYNC_INTERVAL_MS);

      if (shouldSync) {
        try {
          const fresh = await prisma.user.findUnique({
            where: { id: String(token.id) },
            select: { role: true, avatar: true, username: true, tokenVersion: true },
          });
          if (!fresh || (token.tokenVersion !== undefined && fresh.tokenVersion !== Number(token.tokenVersion))) {
            // [V37-H05/H06] Tài khoản đã bị xóa HOẶC vừa đổi/reset mật khẩu -> thu hồi JWT tức thì!
            delete token.id;
            token.role = 0;
            token.revoked = true;
            token.roleSyncedAt = Date.now();
            return token;
          }
          token.role = fresh.role;
          token.image = fresh.avatar;
          token.name = fresh.username;
          token.tokenVersion = fresh.tokenVersion;
          token.roleSyncedAt = Date.now();
        } catch {
          // Fail-closed cho quyền quản trị nếu DB lỗi kéo dài (> 5 phút không đồng bộ được)
          if (Number(token.role || 0) >= 1 && Date.now() - Number(token.roleSyncedAt || 0) > 5 * 60_000) {
            token.role = 0;
          }
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (token.revoked || !token.id) {
        return { ...session, user: undefined } as any;
      }
      if (session.user) {
        (session.user as any).id = token.id;
        (session.user as any).role = token.role;
        (session.user as any).image = token.image;
        if (token.name) session.user.name = String(token.name);
      }
      return session;
    },
  },
};
