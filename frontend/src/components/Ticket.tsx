import { Gift } from "lucide-react";
import { formatNaira } from "../lib/money";
import PlatformIcon from "./PlatformIcon";
import type { Platform } from "./PlatformIcon";

interface TicketProps {
  payCode: string; // "USD"
  payAmount?: string; // "$3.25". Left out when the exact amount isn't known yet.
  handle: string; // without the @
  platform: Platform;
  naira: number;
  message?: string;
  from?: string;
  className?: string;
}

// The gift as a perforated ticket: what the sender pays on the left stub, what the handle receives on the right
export default function Ticket({ payCode, payAmount, handle, platform, naira, message, from, className = "" }: TicketProps) {
  return (
    <div className={`drop-shadow-[0_28px_26px_rgb(11_61_51/0.28)] ${className}`}>
      <div className="ticket relative grid grid-cols-[36%_1fr] bg-white text-bottle">
        {/* perforation */}
        <span className="pointer-events-none absolute inset-y-5 left-[36%] border-l-2 border-dashed border-bottle/25" aria-hidden="true" />

        <div className="flex flex-col justify-between gap-6 p-5 sm:p-6">
          <p className="text-sm font-medium text-bottle-soft">You pay</p>
          <div key={`${payCode}-${payAmount}`} className="animate-roll">
            <p className="font-display text-[1.35rem] font-bold leading-none tracking-tight sm:text-[1.7rem]">{payAmount ?? payCode}</p>
            <p className="mt-1.5 text-sm font-semibold text-bottle-soft">{payAmount ? payCode : "rate at checkout"}</p>
          </div>
        </div>

        <div className="relative flex flex-col gap-5 p-5 pl-7 sm:p-6 sm:pl-9">
          <span className="absolute right-4 top-4 grid size-9 place-items-center rounded-full bg-marigold text-bottle sm:right-5 sm:top-5" aria-hidden="true">
            <Gift size={18} strokeWidth={2.4} />
          </span>

          <p className="inline-flex max-w-[calc(100%-3rem)] items-center gap-2 text-sm font-semibold text-bottle-soft">
            <PlatformIcon platform={platform} size={16} />
            <span className="truncate">@{handle || "their_handle"}</span>
          </p>

          <div>
            <p className="text-sm font-medium text-bottle-soft">gets</p>
            <p className="font-display text-[2rem] font-extrabold leading-none tracking-tight sm:text-[2.6rem]">{formatNaira(naira)}</p>
          </div>

          {(message || from) && (
            <p className="line-clamp-2 border-t-2 border-dotted border-bottle/15 pt-3 text-sm italic text-bottle-soft">
              {message ? `“${message}”` : null}
              {from ? ` ${message ? "-" : "From"} ${from}` : null}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}