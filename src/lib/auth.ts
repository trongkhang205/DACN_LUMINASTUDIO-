import { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import CredentialsProvider from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcrypt";
import crypto from "crypto";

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
      async authorize(credentials) {
        if (!credentials?.username || !credentials?.password) {
          throw new Error("Vui lòng nhập đầy đủ thông tin");
        }

        const identifier = credentials.username.trim();
        const identifierLower = identifier.toLowerCase();

        const user = await prisma.user.findFirst({
          where: {
            OR: [
              { email: identifierLower },
              { email: identifier },
              { username: identifier },
            ],
          },
        });

        if (!user || !user.passwordHash) {
          throw new Error("Tài khoản không tồn tại hoặc đăng nhập bằng mạng xã hội.");
        }

        const isPasswordValid = await bcrypt.compare(credentials.password, user.passwordHash);

        if (!isPasswordValid) {
          throw new Error("Sai mật khẩu");
        }

        return {
          id: user.id,
          name: user.username,
          email: user.email,
          image: user.avatar,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "google") {
        if (!profile?.email) return false;

        const existingUser = await prisma.user.findUnique({
          where: { email: profile.email },
        });

        if (!existingUser) {
          await prisma.user.create({
            data: {
              email: profile.email,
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
    async jwt({ token, user, account, trigger, session: updatePayload }) {
      const ROLE_SYNC_INTERVAL_MS = 5 * 60 * 1000; // Đồng bộ quyền từ DB mỗi 5 phút

      if (trigger === "update" && updatePayload) {
        if (typeof updatePayload.name === "string" && updatePayload.name.trim()) {
          token.name = updatePayload.name.trim();
        }
        if (typeof updatePayload.image === "string") {
          token.image = updatePayload.image;
        }
      }

      if (user) {
        if (account?.provider === "google") {
          const dbUser = await prisma.user.findUnique({
            where: { email: user.email as string },
          });
          if (dbUser) {
            token.id = dbUser.id;
            token.name = dbUser.username;
            token.role = dbUser.role;
            token.image = dbUser.avatar;
            token.roleSyncedAt = Date.now();
          }
        } else {
          token.id = user.id;
          token.name = user.name;
          token.role = (user as any).role;
          token.image = (user as any).image;
          token.roleSyncedAt = Date.now();
        }
      } else if (
        token.id &&
        (!token.roleSyncedAt || Date.now() - Number(token.roleSyncedAt) > ROLE_SYNC_INTERVAL_MS)
      ) {
        try {
          const fresh = await prisma.user.findUnique({
            where: { id: String(token.id) },
            select: { role: true, avatar: true, username: true },
          });
          if (fresh) {
            token.role = fresh.role;
            token.image = fresh.avatar;
            token.name = fresh.username;
            token.roleSyncedAt = Date.now();
          } else {
            // Tài khoản đã bị xóa khỏi DB -> hạ quyền ngay lập tức
            token.role = 0;
            token.roleSyncedAt = Date.now();
          }
        } catch {
          // Giữ nguyên token nếu DB tạm bận
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.id) {
        (session.user as any).id = token.id;
        (session.user as any).role = token.role;
        (session.user as any).image = token.image;
        if (token.name) session.user.name = String(token.name);
      }
      return session;
    },
  },
};
