import "./globals.css";
import type { ReactNode } from "react";

export const metadata = { title: "Plain Chat" };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body className="bg-stone-50 text-stone-900 antialiased">{children}</body></html>;
}
