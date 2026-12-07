"use client";

import { useState } from "react";
import { Mail, Printer } from "lucide-react";
import { EmailPanel, type ListFile } from "./email-panel";

/** Title bar with Print and Email, shown above a manager list. Not part of the printout. */
export function ListToolbar({
  title,
  headers,
  rows,
  file,
  note,
}: {
  title: string;
  headers: string[];
  rows: string[][];
  file?: ListFile;
  note?: React.ReactNode;
}) {
  const [emailOpen, setEmailOpen] = useState(false);
  const button =
    "flex items-center gap-1.5 border border-gray-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-50";

  return (
    <>
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden print:hidden">
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="font-semibold text-sm">
            {title} {note}
          </span>
          <div className="flex gap-2">
            <button onClick={() => window.print()} className={button}>
              <Printer size={14} /> Print
            </button>
            <button onClick={() => setEmailOpen((open) => !open)} className={button}>
              <Mail size={14} /> Email
            </button>
          </div>
        </div>
        {emailOpen && <EmailPanel title={title} headers={headers} rows={rows} file={file} />}
      </div>
      <div className="hidden print:block font-semibold text-sm">{title}</div>
    </>
  );
}
