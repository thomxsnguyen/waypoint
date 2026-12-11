import { DepartureLocation } from "@/components/departure-location";
import type { Metadata } from "next";
import "./globals.css";
import { PublicAssistant } from "@/components/assistant-entry";
export const metadata: Metadata = {
  title: "Waypoint — Your personal trip planner",
  description:
    "Save places and put your next trip together, one day at a time.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <DepartureLocation>
          {children}
          <PublicAssistant />
        </DepartureLocation>
      </body>
    </html>
  );
}
