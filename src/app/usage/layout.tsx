import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Usage · AI Advisory Board",
  description: "Estimated tokens and cost per debate, member and round.",
};

export default function UsageLayout({ children }: { children: React.ReactNode }) {
  return children;
}
