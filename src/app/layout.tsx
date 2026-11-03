import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Advisory Board",
  description: "Bring a problem to a board of seven AI advisors and watch them debate it live.",
};

export const viewport: Viewport = { themeColor: "#0b0d12", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script
          // Apply the saved theme before paint; dark is the default.
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("aab.theme");if(t==="light")document.documentElement.dataset.theme="light"}catch(e){}`,
          }}
        />
      </head>
      <body className="font-sans antialiased min-h-dvh">{children}</body>
    </html>
  );
}
