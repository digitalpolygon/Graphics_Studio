import type { Metadata } from "next";
import { Inter } from "next/font/google";
import AppNav from "@/components/AppNav";
import Backdrop from "@/components/Backdrop";
import { QueueProvider } from "@/components/GenerationQueue";
import { UIProvider } from "@/components/ui";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Graphics Studio",
  description: "Make on-brand social graphics, blog headers, videos, merch and slides for any brand",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full font-sans">
        <Backdrop />
        <UIProvider>
          <QueueProvider>
            <AppNav />
            <main className="min-w-0 flex-1">{children}</main>
          </QueueProvider>
        </UIProvider>
      </body>
    </html>
  );
}
