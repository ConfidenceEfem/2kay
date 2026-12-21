import PlatformIcon, { PLATFORMS } from "./PlatformIcon";
import type { Platform } from "./PlatformIcon";

interface PlatformPickerProps {
  legend: string;
  value: Platform;
  onChange: (value: Platform) => void;
  variant?: "pills" | "cards";
}

const NOTES: Record<Platform, string> = {
  TIKTOK: "Log in with TikTok",
  X: "Log in with X",
  TELEGRAM: "Log in with Telegram",
};

// One way to choose where a person is: three pills in a row, or three large cards in a column
export default function PlatformPicker({ legend, value, onChange, variant = "pills" }: PlatformPickerProps) {
  const focus = "has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pay";
  return (
    <fieldset>
      <legend className="mb-2.5 text-sm font-bold">{legend}</legend>
      <div className={variant === "pills" ? "grid grid-cols-3 gap-2.5" : "flex flex-col gap-3"}>
        {PLATFORMS.map((p) => {
          const active = value === p.value;
          return (
            <label
              key={p.value}
              className={`flex cursor-pointer items-center border-2 transition-colors ${focus} ${active ? "border-bottle bg-bottle text-white" : "border-line bg-white hover:border-bottle"} ${
                variant === "pills" ? "h-[3.25rem] min-w-0 justify-center gap-1.5 rounded-2xl px-2 text-[0.95rem] font-bold sm:gap-2 sm:px-3 sm:text-base" : "justify-between gap-4 rounded-3xl px-5 py-4"
              }`}
            >
              <input type="radio" name={legend} value={p.value} checked={active} onChange={() => onChange(p.value)} className="sr-only" />
              {variant === "pills" ? (
                <>
                  <PlatformIcon platform={p.value} size={17} />
                  {p.label}
                </>
              ) : (
                <>
                  <span className="flex items-center gap-3">
                    <PlatformIcon platform={p.value} size={22} />
                    <span className="leading-tight">
                      <strong className="block text-lg">{p.label}</strong>
                      <span className={`text-sm ${active ? "text-white/75" : "text-bottle-soft"}`}>{NOTES[p.value]}</span>
                    </span>
                  </span>
                  <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full border-2 ${active ? "border-pay bg-pay" : "border-bottle/25 bg-white"}`}>
                    {active && <span className="size-2 rounded-full bg-bottle" />}
                  </span>
                </>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}