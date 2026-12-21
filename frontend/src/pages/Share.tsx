import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";
import { Copy, Download, Maximize2, X } from "lucide-react";
import Button from "../components/Button";
import { TextField } from "../components/Field";
import { platformFromSlug, slugOf } from "../components/PlatformIcon";
import PageHeading from "../components/PageHeading";
import PlatformPicker from "../components/PlatformPicker";
import type { Platform } from "../components/PlatformIcon";

const INK = "#0b3d33";

export default function Share() {
  const params = useParams();
  const [platform, setPlatform] = useState<Platform>(platformFromSlug(params.platform) ?? "TIKTOK");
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
    <section className="mx-auto max-w-[70rem] px-5 pb-6 pt-4 sm:px-10">
      <PageHeading title="Get a gift link">Put it in your bio, or show the QR code on a live. Anyone who opens it can send you a gift in their own currency.</PageHeading>

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-6 rounded-[2rem] bg-white p-5 sm:p-9">
          <PlatformPicker legend="Your platform" value={platform} onChange={setPlatform} />
          <TextField label="Your handle" placeholder="@username" autoCapitalize="none" autoCorrect="off" value={username} onChange={(e) => setUsername(e.target.value)} />

          <div>
            <p className="mb-2.5 text-sm font-bold">Your gift link</p>
            <div className="flex items-center gap-2 rounded-2xl border-2 border-line bg-white py-2 pl-4 pr-2">
              <span className="min-w-0 flex-1 truncate text-[0.95rem]">{valid ? url : "Enter your handle to get your link"}</span>
              <Button size="sm" onClick={copy} disabled={!valid} className="shrink-0"><Copy size={16} aria-hidden="true" />{copied ? "Copied" : "Copy link"}</Button>
            </div>
          </div>
        </div>

        <div className="rounded-[2rem] bg-pay p-5 text-center sm:p-9">
          <div className="mx-auto grid max-w-[20rem] place-items-center rounded-3xl bg-white p-5">
            {valid ? (
              <QRCodeSVG value={url} size={240} level="M" fgColor={INK} bgColor="#ffffff" marginSize={0} className="h-auto w-full" />
            ) : (
              <div className="grid aspect-square w-full place-items-center text-center text-bottle-soft">Enter your handle to see your QR code</div>
            )}
          </div>
          <p className="mt-5 text-lg font-bold">{valid ? `Scan to send @${handle} a gift` : "Your QR code appears here"}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Button onClick={() => setFull(true)} disabled={!valid}><Maximize2 size={17} aria-hidden="true" />Show on screen</Button>
            <Button variant="outline" onClick={download} disabled={!valid}><Download size={17} aria-hidden="true" />Save QR</Button>
          </div>
        </div>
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
            <p className="mt-8 text-3xl font-extrabold tracking-tight sm:text-5xl">Send @{handle} a gift</p>
            <p className="mt-2 text-lg font-semibold text-bottle/80">Scan with your phone camera. Pay in your own currency.</p>
          </div>
        </div>
      )}
    </section>
  );
}