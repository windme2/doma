import type { Metadata, Viewport } from "next";
import "@fontsource-variable/anybody/wdth.css";
import "@fontsource-variable/instrument-sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "Doma One | Wireless headphones, taken apart",
  description:
    "An interactive 3D product showcase for a concept pair of wireless over-ear headphones. Built with Next.js, React Three Fiber and GSAP.",
  // the image itself comes from app/opengraph-image.jpg; X reuses it as a large card
  openGraph: { type: "website", siteName: "Doma" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
