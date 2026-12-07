"use client";

import { useState } from "react";
import { GREEN } from "@/lib/brand";
import { emailList } from "@/app/actions/manager";

/** A fuller list sent along as a spreadsheet file, when it is too long for the email itself. */
export type ListFile = { name: string; headers: string[]; rows: string[][] };

/** "Send this list to ..." row shown under a manager list when Email is pressed. */
export function EmailPanel({
  title,
  headers,
  rows,
  file,
  children,
}: {
  title: string;
  headers: string[];
  rows: string[][];
  file?: ListFile;
  children?: React.ReactNode;
}) {
  const [to, setTo] = useState("info@pure-nutritions.com");
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState("");

  async function send() {
    setSending(true);
    setNote("");
    const res = await emailList(to, title, headers, rows, file);
    setSending(false);
    setNote(res.ok ? "Sent ✓" : res.error);
  }

  return (
    <div className="px-4 py-3 border-b border-gray-100 bg-gray-50 flex items-center gap-2 flex-wrap text-xs print:hidden">
      <span className="font-semibold text-gray-600">Send this list to</span>
      <input
        type="email"
        value={to}
        onChange={(e) => {
          setTo(e.target.value);
          setNote("");
        }}
        className="border border-gray-300 rounded-lg px-3 py-1.5 text-xs w-60 bg-white"
      />
      {children}
      <button
        onClick={send}
        disabled={sending || rows.length === 0}
        className="px-3 py-1.5 rounded-lg text-white font-semibold disabled:opacity-60"
        style={{ background: GREEN }}
      >
        {sending ? "Sending…" : "Send"}
      </button>
      {note && <span className="text-gray-600">{note}</span>}
    </div>
  );
}
