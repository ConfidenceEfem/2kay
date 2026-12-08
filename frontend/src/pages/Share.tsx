import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";
import { Copy, Download, Maximize2, X } from "lucide-react";
import Button from "../components/Button";
import { TextField } from "../components/Field";
import PlatformIcon, { PLATFORMS, platformFromSlug, slugOf } from "../components/PlatformIcon";
import type { Platform } from "../components/PlatformIcon";

const INK = "#0b3d33";

export default function Share() {
  const params = useParams();
  const [platform, setPlatform] = useState<Platform>(platformFromSlug(params.platform) ?? "TELEGRAM");
  const [username, setUsername] = useState(params.handle ?? "");
  const [full, setFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const canvasBox = useRef<HTMLDivElement>(null);

  const handle = username.replace(/^@/, "").trim().toLowerCase();
  const valid = /^[a-z0-9_.]{1,32}$/.test(handle);
  const url = valid ? `${window.location.origin}/to/${slugOf(platform)}/${handle}` : "";

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // clipboard blocked: the link is still shown on the page
    }
  }

  function download() {
    const canvas = canvasBox.current?.querySelector("canvas");
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `2kay-${handle}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  return (
    <section className="mx-auto grid max-w-5xl gap-10 px-6 pt-10 lg:grid-cols-2 lg:pt-14">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Get a gift link</h1>
          <p className="mt-2 text-bottle-soft">Share it in your bio, a post or a live stream. Anyone who opens it can send you a gift in their own currency.</p>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold">Your platform</legend>
          <div className="grid grid-cols-3 gap-2">
            {PLATFORMS.map((p) => (
              <label key={p.value} className={`flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 px-3 py-3 font-semibold transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-bottle ${platform === p.value ? "border-pay bg-pay" : "border-bottle/12 bg-white hover:border-pay"}`}>
                <input type="radio" name="platform" value={p.value} checked={platform === p.value} onChange={() => setPlatform(p.value)} className="sr-only" />
                <PlatformIcon platform={p.value} size={17} />
                {p.label}
              </label>
            ))}
          </div>
        </fieldset>

        <TextField label="Your handle" placeholder="@username" autoCapitalize="none" autoCorrect="off" value={username} onChange={(e) => setUsername(e.target.value)} />

        {valid && (
          <div className="rounded-2xl bg-mint px-4 py-3">
            <p className="break-all font-semibold">{url}</p>
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <Button onClick={copy} disabled={!valid}><Copy size={17} />{copied ? "Copied" : "Copy link"}</Button>
          <Button variant="outline" onClick={() => setFull(true)} disabled={!valid}><Maximize2 size={17} />Show on screen</Button>
          <Button variant="ghost" onClick={download} disabled={!valid}><Download size={17} />Save QR</Button>
        </div>
      </div>

      <div className="grid place-items-center rounded-[2.5rem] bg-pay p-8 sm:p-12">
        <div className="rounded-3xl bg-white p-6 shadow-[0_28px_26px_-20px_rgb(11_61_51/0.5)]">
          {valid ? (
            <QRCodeSVG value={url} size={220} level="M" fgColor={INK} bgColor="#ffffff" marginSize={0} />
          ) : (
            <div className="grid size-[220px] place-items-center text-center text-bottle-soft">Enter your handle to see your QR code</div>
          )}
        </div>
        <p className="mt-6 text-center font-semibold">{valid ? `Scan to send @${handle} a gift` : "Your QR code appears here"}</p>
      </div>

      {/* Hidden full-size canvas, used only for the PNG download */}
      <div ref={canvasBox} className="hidden" aria-hidden="true">
        {valid && <QRCodeCanvas value={url} size={1024} level="M" fgColor={INK} bgColor="#ffffff" marginSize={4} />}
      </div>

      {full && valid && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-pay p-6" role="dialog" aria-label="Gift QR code">
          <button type="button" onClick={() => setFull(false)} className="absolute right-5 top-5 grid size-12 place-items-center rounded-full bg-bottle text-white" aria-label="Close">
            <X size={22} />
          </button>
          <div className="text-center">
            <div className="mx-auto inline-block rounded-[2rem] bg-white p-6 sm:p-8">
              <QRCodeSVG value={url} size={Math.min(520, Math.floor(window.innerWidth * 0.75))} level="M" fgColor={INK} bgColor="#ffffff" marginSize={0} />
            </div>
            <p className="mt-8 font-display text-2xl font-bold sm:text-4xl">Send @{handle} a gift</p>
            <p className="mt-2 text-lg font-semibold text-bottle/80">Scan with your phone camera. Pay in your own currency.</p>
          </div>
        </div>
      )}
    </section>
  );
}