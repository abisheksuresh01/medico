import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const title = "Sushruta Private Follow-up - Encrypted consultation prediction";
const description =
  "Compare two consultations and run a small neural network over CKKS-encrypted patient features.";

export async function generateMetadata(): Promise<Metadata> {
  const incomingHeaders = await headers();
  const host = incomingHeaders.get("x-forwarded-host") ?? incomingHeaders.get("host");
  const protocol = incomingHeaders.get("x-forwarded-proto") ?? "http";
  const origin = `${protocol}://${host ?? "localhost:3000"}`;
  const imageUrl = new URL("/og.png", origin).toString();

  return {
    title,
    description,
    applicationName: "Sushruta Private Follow-up",
    metadataBase: new URL(origin),
    keywords: [
      "homomorphic encryption",
      "CKKS",
      "confidential AI",
      "Microsoft SEAL",
      "encrypted inference",
    ],
    openGraph: {
      title,
      description,
      type: "website",
      images: [{ url: imageUrl, width: 1_792, height: 936 }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [imageUrl],
    },
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
