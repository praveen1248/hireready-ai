import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "HireReady AI | Your career, prepared",
    template: "%s | HireReady AI",
  },
  description: "Prepare smarter, interview better, and move your career forward with HireReady AI.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
