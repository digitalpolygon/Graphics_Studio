import { ViewTransition } from "react";

// Re-mounted on every navigation (unlike the layout), so each page fades and rises in (see globals.css: .page).
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="page" exit="page" default="none">
      <div>{children}</div>
    </ViewTransition>
  );
}
