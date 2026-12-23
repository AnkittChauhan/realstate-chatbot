"use client";

import React from "react";

/**
 * Lightweight, XSS-safe Markdown renderer supporting headings, bold, italic,
 * inline code, bullet/numbered lists, and paragraphs without dangerouslySetInnerHTML.
 */
function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|_[^_]+_)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={key++} className="font-semibold text-[#1b1734]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={key++}
          className="rounded-md bg-[#f1edff] px-1.5 py-0.5 font-mono text-[0.82em] text-[#4c3aa6]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else {
      parts.push(
        <em key={key++} className="italic text-[#4f4b68]">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function SimpleMarkdown({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let ordered = false;
  let blockKey = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    if (ordered) {
      blocks.push(
        <ol key={blockKey++} className="my-1.5 list-decimal space-y-1 pl-5 text-[13.5px] leading-relaxed text-[#2d2948]">
          {listItems.map((item, i) => (
            <li key={i}>{renderInline(item)}</li>
          ))}
        </ol>
      );
    } else {
      blocks.push(
        <ul key={blockKey++} className="my-1.5 list-disc space-y-1 pl-5 text-[13.5px] leading-relaxed text-[#2d2948]">
          {listItems.map((item, i) => (
            <li key={i}>{renderInline(item)}</li>
          ))}
        </ul>
      );
    }
    listItems = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }

    const bulletMatch = line.match(/^[-•*]\s+(.*)/);
    if (bulletMatch) {
      if (listItems.length > 0 && ordered) flushList();
      ordered = false;
      listItems.push(bulletMatch[1]);
      continue;
    }

    const numMatch = line.match(/^\d+\.\s+(.*)/);
    if (numMatch) {
      if (listItems.length > 0 && !ordered) flushList();
      ordered = true;
      listItems.push(numMatch[1]);
      continue;
    }

    flushList();

    const headingMatch = line.match(/^#{1,3}\s+(.*)/);
    if (headingMatch) {
      blocks.push(
        <p key={blockKey++} className="mt-2 mb-1 text-[13.5px] font-semibold text-[#1b1734]">
          {renderInline(headingMatch[1])}
        </p>
      );
      continue;
    }

    blocks.push(
      <p key={blockKey++} className="my-1 text-[13.5px] leading-relaxed text-[#2d2948]">
        {renderInline(line)}
      </p>
    );
  }
  flushList();

  return <div className="space-y-0.5">{blocks}</div>;
}
