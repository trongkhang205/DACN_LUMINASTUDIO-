"use client";

import React from "react";

/**
 * Hiển thị chữ đậm (**bold**) an toàn bằng React JSX (không dùng dangerouslySetInnerHTML -> 0% XSS).
 */
export function FormattedChatText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return (
            <strong key={idx} className="font-extrabold">
              {part.slice(2, -2)}
            </strong>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </>
  );
}
