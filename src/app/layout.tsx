import type { Metadata, Viewport } from "next";
import { Archivo, Inter, JetBrains_Mono } from "next/font/google";
import { ToastProvider } from "@/components/ui/Toast";
import VisitTracker from "@/components/layout/VisitTracker";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";

// Served from our own site, so text looks right at once on a slow connection.
// Pages refer to these by name ('Inter', 'JetBrains Mono') in their styles.
const inter = Inter({ variable: "--font-inter", subsets: ["latin", "latin-ext"], display: "swap" });
const mono = JetBrains_Mono({ variable: "--font-mono", subsets: ["latin", "latin-ext"], display: "swap", preload: false });
const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  axes: ["wdth"], // headline type can be set wide, like road signs
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: '#1B4F8A',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://ooh-platform-xi.vercel.app'),
  title: { default: 'OOH Platform', template: '%s · OOH Platform' },
  description: 'Find billboards and outdoor advertising sites across Nigeria, with photos and locations. Send an enquiry and get a quotation.',
  keywords: ['OOH', 'outdoor advertising', 'billboard', 'Nigeria', 'Lagos', 'media planning'],
  authors: [{ name: 'OOH Platform' }],
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'OOH Platform',
  },
  openGraph: {
    title: 'OOH Platform',
    description: 'Find and book billboards across Nigeria.',
    type: 'website',
    locale: 'en_NG',
  },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${mono.variable} ${archivo.variable} h-full antialiased`}
    >
      <head>
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
      </head>
      <body className="min-h-full flex flex-col">
        <ToastProvider>
        {children}
        </ToastProvider>
        <VisitTracker />
        <script dangerouslySetInnerHTML={{ __html: `
          if ('serviceWorker' in navigator) {
            window.addEventListener('load', function() {
              navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(function() {});
            });
          }
        `}} />
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
