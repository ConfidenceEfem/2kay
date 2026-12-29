import { useEffect, useRef, useState } from "react";
import { Camera, RefreshCw } from "lucide-react";
import Button from "./Button";

interface SelfieCaptureProps {
  value: string | null; // the photo taken, as a data URI
  onChange: (photo: string | null) => void;
}

const MAX_SIDE = 720; // pixels on the longest side: sharp enough for a face match, and a small upload

// Takes a selfie with the front camera. There is no "pick a file" option on purpose:
// a face match only means something if the photo was taken just now.
export default function SelfieCapture({ value, onChange }: SelfieCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState<"idle" | "starting" | "live" | "denied" | "unsupported">("idle");

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  // Switch the camera off when the page is left
  useEffect(() => stopCamera, []);

  async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState("unsupported");
      return;
    }
    setState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: MAX_SIDE }, height: { ideal: MAX_SIDE } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      setState("live");
    } catch {
      stopCamera();
      setState("denied");
    }
  }

  function takePhoto() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    onChange(canvas.toDataURL("image/jpeg", 0.85));
    stopCamera();
    setState("idle");
  }

  function retake() {
    onChange(null);
    void openCamera();
  }

  const showVideo = state === "live" || state === "starting";

  return (
    <div>
      <p className="text-[0.95rem] font-bold">Selfie</p>
      <div className="relative mt-2 aspect-[4/3] w-full overflow-hidden rounded-3xl bg-night">
        {/* The preview is mirrored, like a mirror, so it feels natural. The photo itself is not. */}
        <video ref={videoRef} playsInline muted className={`size-full -scale-x-100 object-cover ${showVideo ? "" : "hidden"}`} aria-label="Camera preview" />
        {value && <img src={value} alt="Your selfie" className="size-full -scale-x-100 object-cover" />}
        {!value && !showVideo && (
          <div className="grid size-full place-items-center p-6 text-center text-white/80">
            <div>
              <Camera className="mx-auto" size={34} aria-hidden="true" />
              <p className="mt-3 max-w-xs">
                {state === "denied"
                  ? "The camera is blocked. Allow it for this site in your browser settings, then try again."
                  : state === "unsupported"
                    ? "This browser can't open the camera. Try another browser or your phone."
                    : "Face the camera in good light, with no hat or glasses."}
              </p>
            </div>
          </div>
        )}
      </div>
      <div className="mt-3">
        {value ? (
          <Button type="button" variant="outline" onClick={retake}><RefreshCw size={18} aria-hidden="true" />Retake</Button>
        ) : state === "live" ? (
          <Button type="button" onClick={takePhoto}><Camera size={18} aria-hidden="true" />Take photo</Button>
        ) : (
          <Button type="button" variant="outline" onClick={openCamera} loading={state === "starting"}><Camera size={18} aria-hidden="true" />Open camera</Button>
        )}
      </div>
    </div>
  );
}