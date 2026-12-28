"use client";

import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { AMBER, GREEN_DARK } from "@/lib/brand";
import { countOpensOn, currentStocktakeRound, groupByPhone, whatsAppReminderLink } from "@/lib/reminder";
import { Badge } from "../ui";
import type { StoreTableRow } from "./types";

/** Branches still to do the month-end count, with a ready-made WhatsApp message for each manager. */
export function CountReminders({ rows }: { rows: StoreTableRow[] }) {
  const round = currentStocktakeRound();
  // Which messages were opened, remembered on this device only: WhatsApp does not tell us if Send was tapped.
  const storageKey = round ? `count-reminders-${round.date}-${round.when}` : null;
  const [opened, setOpened] = useState<string[]>([]);
  useEffect(() => {
    try {
      if (storageKey) setOpened(JSON.parse(localStorage.getItem(storageKey) || "[]"));
    } catch {
      setOpened([]);
    }
  }, [storageKey]);

  if (!round || !storageKey) return null;

  const pending = rows.filter((r) => !r.lastStocktakeDate || r.lastStocktakeDate < countOpensOn(round.date));
  const { contacts, unreachable } = groupByPhone(pending.map((r) => r.store));

  function markOpened(phone: string) {
    const next = [...new Set([...opened, phone])];
    setOpened(next);
    try {
      localStorage.setItem(storageKey!, JSON.stringify(next));
    } catch {
      // Private browsing: the tick just isn't remembered.
    }
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden mb-4 print:hidden">
      <div className="px-4 py-3 border-b border-gray-100">
        <div className="font-semibold text-sm flex flex-wrap items-center gap-2">
          <MessageCircle size={15} style={{ color: GREEN_DARK }} /> Month-end stock count, {round.dateLabel}
          <Badge color={pending.length ? AMBER : GREEN_DARK}>
            {rows.length - pending.length} of {rows.length} counted
          </Badge>
        </div>
        {contacts.length > 0 && (
          <div className="text-xs text-gray-500 mt-1">
            Tap WhatsApp, then tap Send in WhatsApp. Branches with the same number get one message.
          </div>
        )}
      </div>
      <div className="divide-y divide-gray-50 max-h-96 overflow-y-auto">
        {contacts.map((c) => (
          <div key={c.phone} className="px-4 py-2.5 text-sm flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-medium">{c.stores.join(", ")}</div>
              <div className="text-gray-400 text-xs">+{c.phone}</div>
            </div>
            <a
              href={whatsAppReminderLink(c, round)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => markOpened(c.phone)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                opened.includes(c.phone) ? "text-gray-500 border-gray-300" : "text-white border-transparent"
              }`}
              style={opened.includes(c.phone) ? {} : { background: GREEN_DARK }}
            >
              {opened.includes(c.phone) ? "Opened ✓" : "WhatsApp"}
            </a>
          </div>
        ))}
        {pending.length === 0 && <div className="text-sm text-gray-400 py-6 text-center">All branches have counted.</div>}
      </div>
      {unreachable.length > 0 && (
        <div className="px-4 py-3 border-t border-gray-100 text-xs text-gray-500">
          <span className="font-semibold">No mobile number ({unreachable.length}): </span>
          {unreachable.map((u) => (u.phone ? `${u.name} (${u.phone})` : u.name)).join(", ")}
        </div>
      )}
    </div>
  );
}
