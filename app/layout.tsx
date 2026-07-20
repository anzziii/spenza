import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  ),
  title: { default: "Spenza", template: "%s · Spenza" },
  description:
    "A calm, private balance and expense tracker for everyday money.",
  manifest: "/manifest.webmanifest",
  applicationName: "Spenza",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Spenza",
  },
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "Spenza · Your money, clearly",
    description: "A premium personal balance and expense tracker.",
    type: "website",
    images: [
      {
        url: "/spenza-app-icon-1024.png",
        width: 1024,
        height: 1024,
        alt: "Spenza app icon",
      },
    ],
  },
  twitter: { card: "summary", images: ["/spenza-app-icon-1024.png"] },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover" as const,
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0B0D0F" },
    { media: "(prefers-color-scheme: light)", color: "#F4F5F1" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full">{children}</body>
    </html>
  );
}
