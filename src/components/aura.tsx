import { useEffect, useRef, useState } from "react";

/** 5 × 5 colours are all that's left of the photo. Stretched over a page, that's a soft glow. */
const COLOURS = 5;
const SATURATION = 1.9;

/** Done once per photo. A CSS blur would look the same, but is drawn again on every frame while scrolling. */
async function paintGlow(canvas: HTMLCanvasElement, photo: string) {
  const img = new Image();
  img.src = photo;
  await img.decode();
  const small = document.createElement("canvas");
  small.width = small.height = COLOURS;
  const ctx = small.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, COLOURS, COLOURS);
  const pixels = ctx.getImageData(0, 0, COLOURS, COLOURS);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const [r, g, b] = pixels.data.subarray(i, i + 3);
    const grey = 0.21 * r + 0.72 * g + 0.07 * b;
    [r, g, b].forEach((v, j) => (pixels.data[i + j] = grey + (v - grey) * SATURATION));
  }
  ctx.putImageData(pixels, 0, 0);
  const out = canvas.getContext("2d")!;
  out.imageSmoothingQuality = "high";
  out.drawImage(small, 0, 0, canvas.width, canvas.height);
}

/**
 * Light behind the glass. It comes from a person's photo, like a cover lights up a music player;
 * without one, from `--aura` (the chat's colour, or the app's green). The page underneath stays pure
 * black or white. Needs a positioned parent, and content above it.
 */
export function Aura({ photo, drift = false, className = "" }: { photo?: string | null; drift?: boolean; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [lit, setLit] = useState<string | null>(null);
  useEffect(() => {
    if (!photo || !canvas.current) return;
    let current = true;
    paintGlow(canvas.current, photo)
      .then(() => current && setLit(photo))
      .catch(() => {}); // the photo is missing: the colour stays
    return () => {
      current = false;
    };
  }, [photo]);
  return (
    <div aria-hidden className={`aura ${drift ? "aura-drift" : ""} ${className}`}>
      {photo && <canvas key={photo} ref={canvas} width={48} height={48} data-lit={lit === photo || undefined} />}
    </div>
  );
}
