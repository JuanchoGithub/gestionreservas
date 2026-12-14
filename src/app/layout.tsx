import type { Metadata } from "next";
import "./globals.css";
import { APP_LOCALE } from "@/lib/i18n";

export const metadata: Metadata = {
  title: "GestionReservas · Sincronización de disponibilidad",
  description: "Sincronización bidireccional de disponibilidad entre Airbnb y Booking.com",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={APP_LOCALE}>
      <body>{children}</body>
    </html>
  );
}
