import './globals.css';
import { Providers } from './providers';
import { Toaster } from 'sonner';

export const metadata = {
  title: 'LuminaNovel | Nền tảng đọc truyện AI',
  description: 'Trải nghiệm đọc truyện đỉnh cao tích hợp trí tuệ nhân tạo, TTS đa giọng và phân tích cảm xúc.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var saved = localStorage.getItem('lumina_theme') || localStorage.getItem('theme') || 'light';
                var active = saved === 'system'
                  ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
                  : (saved === 'dark' ? 'dark' : 'light');
                var root = document.documentElement;
                root.setAttribute('data-theme', active);
                root.classList.remove('light', 'dark');
                root.classList.add(active);
                root.style.colorScheme = active;
              } catch (_) {}
            `,
          }}
        />
      </head>
      <body className="antialiased" style={{ fontFamily: 'var(--font-plus-jakarta), sans-serif' }}>
        <Providers>
          <div className="flex flex-col min-h-screen bg-mesh-pink">
            <div className="flex-1">
              {children}
            </div>
          </div>
          <Toaster position="top-center" richColors theme="light" />
        </Providers>
      </body>
    </html>
  );
}
