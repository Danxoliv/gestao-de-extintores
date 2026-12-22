import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  // Sem title aqui: cada tela põe o seu <title> (Tela e Marca), e haveria dois.
  description: "Consulta e controle de vencimentos de extintores",
  appleWebApp: { capable: true, title: "Extintores" },
};

export const viewport: Viewport = { themeColor: "#b91c1c", viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className="antialiased">
      <body>{children}</body>
    </html>
  );
}
