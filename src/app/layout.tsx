import './globals.css';
import { Providers } from './providers';
import { ThemeReactiveToaster } from '@/components/ThemeReactiveToaster';
import { PageTransitionShell } from '@/components/PageTransitionShell';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import { GlobalAIChatbot } from '@/components/GlobalAIChatbot';
import { GlobalAudioHost } from '@/components/GlobalAudioHost';

export const metadata = {
  title: 'Lumina Studio | Nền tảng đọc truyện & Dịch thuật AI',
  description: 'Trải nghiệm đọc truyện, dịch truyện tranh bằng Thị giác máy tính, TTS đa giọng và luyện phát âm AI.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Lumina Studio',
  },
};

export const viewport = {
  themeColor: '#E91E8C',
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
            <PageTransitionShell>{children}</PageTransitionShell>
            <GlobalAudioHost />
            <GlobalAIChatbot />
            <MobileBottomNav />
          </div>
          <ThemeReactiveToaster />
        </Providers>
      </body>
    </html>
  );
}
