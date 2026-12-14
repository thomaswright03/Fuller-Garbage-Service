import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import Splash from "@/components/Splash";
import AskHost from "@/components/Ask";
import { cookies } from "next/headers";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: "The Garbage Service", template: "%s · The Garbage Service" },
  description: "Sign-ups, routes, payments and pay for a trash can curb service",
  appleWebApp: { capable: true, title: "The Garbage Service", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#15803d",
};

// Runs before first paint so there is no light flash: reads the saved choice (light, dark or auto).
const THEME_SCRIPT = `try{var t=localStorage.getItem("theme")||"auto";var d=t==="dark"||(t==="auto"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={inter.variable}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh"><Splash play={(await cookies()).has("splash")} />{children}<AskHost /></body>
    </html>
  );
}
