import "@fontsource-variable/geist/index.css";
import "@fontsource-variable/geist-mono/index.css";
import "./style.css";
export const metadata = {
  title: "Telegraph Intent Playground",
  description:
    "Explore live Intents, run a request, and see which miner answered.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
