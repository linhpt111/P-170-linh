/* Markdown for assistant replies and notebook text cells. Raw HTML is not
 * rendered (react-markdown's default), so model output cannot inject markup. */

import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const LINK_PROPS = { target: "_blank", rel: "noreferrer noopener" };

export function Markdown({ children, components, className = "" }) {
  return (
    <div className={`wb-markdown ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node, ...props }) => <a {...props} {...LINK_PROPS} />,
          table: ({ node, ...props }) => (
            <div className="wb-markdown-table">
              <table {...props} />
            </div>
          ),
          ...components,
        }}
      >
        {children || ""}
      </ReactMarkdown>
    </div>
  );
}
