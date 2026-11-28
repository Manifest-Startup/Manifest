import React from "react";

/**
 * Manifest's typed answers: paragraphs, "- " lists and **bold**, rendered as React text
 * (never as HTML, so nothing in an answer can inject markup).
 */

const inline = (text: string, key: string): React.ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={`${key}-${index}`}>{part.slice(2, -2)}</strong>
    ) : (
      <React.Fragment key={`${key}-${index}`}>{part}</React.Fragment>
    )
  );

const LIST_ITEM = /^\s*(?:[-*•]|\d+[.)])\s+/;

const AnswerText: React.FC<{ text: string }> = ({ text }) => {
  const blocks = text.trim().split(/\n{2,}/);
  return (
    <>
      {blocks.map((block, blockIndex) => {
        const lines = block.split("\n").filter((line) => line.trim());
        if (lines.length && lines.every((line) => LIST_ITEM.test(line))) {
          return (
            <ul key={blockIndex}>
              {lines.map((line, lineIndex) => (
                <li key={lineIndex}>{inline(line.replace(LIST_ITEM, ""), `${blockIndex}-${lineIndex}`)}</li>
              ))}
            </ul>
          );
        }
        return <p key={blockIndex}>{inline(lines.join(" "), String(blockIndex))}</p>;
      })}
    </>
  );
};

export default AnswerText;
