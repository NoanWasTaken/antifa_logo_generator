"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import * as opentype from "opentype.js";
import { Menu } from "@base-ui/react/menu";
import { ChevronDown } from "lucide-react";
import type { LogoSettings } from "../LogoGenerator";
import {
  handleIncrement,
  handleLogoSubmitted,
  submitLogo,
} from "@/app/actions";
import { addCc0Metadata, CC0_URL } from "@/lib/cc0";
import {
  rasterizeSvg,
  triggerDownload,
  type DownloadFormat,
} from "@/lib/download";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/button";

const FLAG_RED_PATH =
  "M125.667,122.917c0,0,28,33.083,89.25,34.333c61.251,1.25,95.917-37.917,130.917-33.333s63,43.333,77.75,50.167L333,425.75c0,0-1.833,1.334-11,4.667s-11.333,4.333-11.333,4.333l40.25-122.917c0,0-38.75-32.687-73.75-35c-35.001-2.313-50.917,23.75-110.083,13.75C107.917,280.583,69.5,243.5,69.5,243.5s-1.415-21.067,14.5-59.833C99.914,144.902,125.667,122.917,125.667,122.917z";
const FLAG_BLACK_PATH =
  "M69.917,251.25c0,0,41.084,38.416,102.417,46.083c61.332,7.667,67.039-14.491,100.916-14.25c21.548,0.153,29.334,9.584,29.334,9.584l-53.506,149.67c0,0-4.18-0.044-10.092-0.692c-5.911-0.648-9.541-1.294-9.541-1.294L257,357.5c0,0-13.584-8.707-27.25-10.5c-13.668-1.793-21.042,3-46.5,2.5c-24.073-0.473-71.25-12.75-93.333-45.75S69.917,251.25,69.917,251.25z";

const SVG_SIZE = 500;
const SVG_CENTER = SVG_SIZE / 2;
const MAX_IMAGE_DIMENSION = 1024;

const RING_RADIUS = 225;
const FONT_URL =
  "https://cdn.jsdelivr.net/npm/@fontsource/inter@5.0.20/files/inter-latin-700-normal.woff";
function getCapCenterOffset(font: opentype.Font, fontSize: number): number {
  try {
    const box = font.charToGlyph("H").getPath(0, 0, fontSize).getBoundingBox();
    if (!isFinite(box.y1) || !isFinite(box.y2)) throw new Error("bad bbox");
    return (box.y1 + box.y2) / 2;
  } catch {
    return -fontSize * 0.35;
  }
}

function buildGlyphsOnArc(
  font: opentype.Font,
  text: string,
  isTopArc: boolean,
  fontSize: number,
  ringRadius: number,
): string {
  if (!text) return "";

  const glyphScale = fontSize / font.unitsPerEm;
  const arcDirection = isTopArc ? 1 : -1;
  const startAngle = isTopArc ? -Math.PI / 2 : Math.PI / 2;

  const capCenter = getCapCenterOffset(font, fontSize);
  const baselineRadius = isTopArc
    ? ringRadius + capCenter
    : ringRadius - capCenter;

  const glyphs = [...text].map((char) => font.charToGlyph(char));
  const totalTextWidth = glyphs.reduce(
    (sum, glyph) => sum + (glyph.advanceWidth || 500) * glyphScale,
    0,
  );

  let cursorOffset = -totalTextWidth / 2;
  let svgPaths = "";

  for (const glyph of glyphs) {
    const glyphWidth = (glyph.advanceWidth || 500) * glyphScale;
    const glyphCenter = cursorOffset + glyphWidth / 2;
    const angle = startAngle + arcDirection * (glyphCenter / ringRadius);
    const x = SVG_CENTER + baselineRadius * Math.cos(angle);
    const y = SVG_CENTER + baselineRadius * Math.sin(angle);
    const rotationDegrees = (angle * 180) / Math.PI + arcDirection * 90;

    const pathData = glyph.getPath(0, 0, fontSize).toPathData(2);
    if (pathData) {
      svgPaths += `<path d="${pathData}" transform="translate(${x.toFixed(2)},${y.toFixed(2)}) rotate(${rotationDegrees.toFixed(2)}) translate(${(-glyphWidth / 2).toFixed(2)},0)"/>`;
    }

    cursorOffset += glyphWidth;
  }

  return svgPaths;
}

function buildGridOverlay(): string {
  let gridLines = "";
  for (let i = 0; i <= SVG_SIZE; i += 50) {
    gridLines += `<line x1="${i}" y1="0" x2="${i}" y2="${SVG_SIZE}" stroke="rgba(204,0,0,0.5)" stroke-width="0.5"/>`;
    gridLines += `<line x1="0" y1="${i}" x2="${SVG_SIZE}" y2="${i}" stroke="rgba(204,0,0,0.5)" stroke-width="0.5"/>`;
  }
  gridLines += `<line x1="${SVG_CENTER}" y1="0" x2="${SVG_CENTER}" y2="${SVG_SIZE}" stroke="rgba(204,0,0,0.5)" stroke-width="1"/>`;
  gridLines += `<line x1="0" y1="${SVG_CENTER}" x2="${SVG_SIZE}" y2="${SVG_CENTER}" stroke="rgba(204,0,0,0.5)" stroke-width="1"/>`;
  return gridLines;
}

function applyRedBlackSplit(
  imageData: ImageData,
  splitPercentage: number,
): void {
  const { data, width, height } = imageData;
  const splitX = Math.round((splitPercentage / 100) * width);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixelIndex = (y * width + x) * 4;
      const isTransparent = data[pixelIndex + 3] === 0;
      if (isTransparent) continue;

      const isRedSide = x < splitX;
      data[pixelIndex] = isRedSide ? 0xcc : 0;
      data[pixelIndex + 1] = 0;
      data[pixelIndex + 2] = 0;
    }
  }
}

function processUploadedImage(
  dataURL: string,
  splitPercentage: number,
  customLogoColorEnabled: boolean,
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const { width: originalWidth, height: originalHeight } = img;
      if (originalWidth === 0 || originalHeight === 0) {
        resolve(dataURL);
        return;
      }

      let width = originalWidth;
      let height = originalHeight;
      if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
        const scaleFactor = Math.min(
          MAX_IMAGE_DIMENSION / width,
          MAX_IMAGE_DIMENSION / height,
        );
        width = Math.round(width * scaleFactor);
        height = Math.round(height * scaleFactor);
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0, width, height);

      const imageData = ctx.getImageData(0, 0, width, height);
      if (customLogoColorEnabled) {
        applyRedBlackSplit(imageData, splitPercentage);
      }
      ctx.putImageData(imageData, 0, 0);

      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(dataURL);
    img.src = dataURL;
  });
}

function buildSVG(
  font: opentype.Font | null,
  settings: LogoSettings,
  logoDataURL: string | null,
  showGrid: boolean,
): string {
  const centerGroup = logoDataURL
    ? buildLogoImageGroup(logoDataURL, settings)
    : buildDefaultFlagsGroup();

  const topTextPaths = font
    ? buildGlyphsOnArc(
        font,
        settings.topText,
        true,
        settings.fontSize,
        RING_RADIUS,
      )
    : "";
  const bottomTextPaths = font
    ? buildGlyphsOnArc(
        font,
        settings.bottomText,
        false,
        settings.fontSize,
        RING_RADIUS,
      )
    : "";
  const gridOverlay = showGrid ? buildGridOverlay() : "";

  return addCc0Metadata(`<?xml version="1.0" encoding="utf-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_SIZE} ${SVG_SIZE}" width="${SVG_SIZE}" height="${SVG_SIZE}">
  <circle cx="${SVG_CENTER}" cy="${SVG_CENTER}" r="225" stroke="#000" fill="#fff" stroke-width="50"/>
  ${centerGroup}
  <g fill="#fff">${topTextPaths}</g>
  <g fill="#fff">${bottomTextPaths}</g>
  <g stroke-linecap="round">${gridOverlay}</g>
</svg>`);
}

function buildLogoImageGroup(
  logoDataURL: string,
  settings: LogoSettings,
): string {
  const scaleFactor = settings.scale / 100;
  const size = 402;
  const inset = (512 - size) / 2 - 6; //56
  return `<g transform="translate(${settings.posX},${settings.posY}) translate(${SVG_CENTER},${SVG_CENTER}) scale(${scaleFactor}) translate(-${SVG_CENTER},-${SVG_CENTER})">
    <image href="${logoDataURL}" x="${inset}" y="${inset}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet"/>
  </g>`;
}

function buildDefaultFlagsGroup(): string {
  return `<g transform="translate(-9,-2)">
    <path d="${FLAG_RED_PATH}" fill="#cc0000"/>
    <path d="${FLAG_BLACK_PATH}" fill="#000"/>
  </g>`;
}

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

interface PreviewPanelProps {
  settings: LogoSettings;
}

export default function PreviewPanel({ settings }: PreviewPanelProps) {
  const [font, setFont] = useState<opentype.Font | null>(null);
  const [fontError, setFontError] = useState("");
  const [showGrid, setShowGrid] = useState(false);
  const [logoDataURL, setLogoDataURL] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [enableSharePopup, setEnableSharePopup] = useState<boolean>(false);
  const [submissionState, setSubmissionState] = useState<
    "idle" | "pending" | "success" | "error"
  >("idle");
  const [submissionError, setSubmissionError] = useState("");
  const [logoName, setLogoName] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  useEffect(() => {
    fetch(FONT_URL)
      .then((response) => response.arrayBuffer())
      .then((buffer) => setFont(opentype.parse(buffer)))
      .catch((error) => setFontError("Could not load font: " + error));
  }, []);

  useEffect(() => {
    const file = settings.logoFile;
    let cancelled = false;
    (async () => {
      if (!file) {
        if (!cancelled) setLogoDataURL(null);
        return;
      }
      const dataURL = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = (e) => resolve(e.target!.result as string);
        reader.readAsDataURL(file);
      });
      const processed = await processUploadedImage(
        dataURL,
        settings.rbSplit,
        settings.customLogoColorEnabled,
      );
      if (!cancelled) setLogoDataURL(processed);
    })();
    return () => {
      cancelled = true;
    };
  }, [settings.logoFile, settings.rbSplit, settings.customLogoColorEnabled]);

  const svgCode = useMemo(
    () => buildSVG(font, settings, logoDataURL, showGrid),
    [font, settings, logoDataURL, showGrid],
  );
  const dialogSvgCode = useMemo(
    () => buildSVG(font, settings, logoDataURL, false),
    [font, settings, logoDataURL],
  );
  const previewUrl = useMemo(() => svgToDataUrl(svgCode), [svgCode]);
  const dialogUrl = useMemo(() => svgToDataUrl(dialogSvgCode), [dialogSvgCode]);

  const handleDownload = async (format: DownloadFormat) => {
    try {
      const blob =
        format === "svg"
          ? new Blob([dialogSvgCode], { type: "image/svg+xml" })
          : await rasterizeSvg(dialogSvgCode, format);
      triggerDownload(
        blob,
        `antifa_logo.${format === "jpeg" ? "jpg" : format}`,
      );

      handleIncrement();
      setSubmissionState("idle");
      setSubmissionError("");
      setEnableSharePopup(true);
    } catch (error) {
      console.error("Download failed:", error);
    }
  };

  const handleShare = async () => {
    if (!acceptedTerms) {
      setSubmissionError("You must accept the Terms of Service.");
      setSubmissionState("error");
      return;
    }
    setSubmissionState("pending");
    setSubmissionError("");
    try {
      const result = await submitLogo(
        dialogSvgCode,
        logoName,
        settings.topText,
        settings.bottomText,
        acceptedTerms,
      );
      if (result.ok) {
        setSubmissionState("success");
        handleLogoSubmitted(dialogSvgCode);
      } else {
        setSubmissionError(result.error);
        setSubmissionState("error");
      }
    } catch (error) {
      console.error("Logo submission failed:", error);
      setSubmissionError("Something went wrong. Please try again.");
      setSubmissionState("error");
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(svgCode).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="pannel preview-box bg-darkgrey rounded-xl p-6 border border-half-darkgrey">
      <h2
        style={{
          fontSize: "1rem",
          fontWeight: 900,
          marginBottom: "0.5rem",
          color: "#ccc",
        }}
      >
        Live Preview
      </h2>

      {fontError && (
        <p
          style={{
            fontSize: "0.75rem",
            color: "#cc0000",
            marginBottom: "0.5rem",
          }}
        >
          {fontError}
        </p>
      )}

      <label
        className="flex! flex-row cursor-pointer items-center gap-3 [-webkit-tap-highlight-color:transparent]"
        htmlFor="showGrid"
      >
        <span className="relative block h-8 w-12 shrink-0" aria-hidden="true">
          <input
            id="showGrid"
            className="peer sr-only"
            type="checkbox"
            onChange={(e) => {
              setShowGrid(e.target.checked);
            }}
            name="showGrid"
            checked={showGrid}
          />
          <span
            className={`absolute inset-0 m-auto h-2 rounded-full transition duration-200 ${showGrid ? "bg-red" : "bg-[#1a1a1a]"}`}
          ></span>
          <span className="absolute inset-y-0 inset-s-0 m-auto size-6 rounded-full bg-stone-600 transition-all peer-checked:inset-s-6 peer-checked:*:scale-0 peer-focus-visible:ring-2 peer-focus-visible:ring-red">
            <span
              className={`absolute inset-0 m-auto size-4 rounded-full transition ${showGrid ? "bg-red" : "bg-[#1a1a1a]"}`}
            ></span>
          </span>
        </span>
        <span className="text-sm text-[#888] select-none">
          Show alignment grid
        </span>
      </label>

      <div
        style={{
          maxWidth: "100%",
          borderRadius: "8px",
          background: "#fff",
          maxHeight: "500px",
        }}
      >
        {previewUrl && (
          <img
            src={previewUrl}
            alt="Antifascist logo preview"
            className="block h-auto w-full"
          />
        )}
      </div>

      <details className="howto">
        <summary>How to use your logo</summary>
        <ul>
          <li>
            <strong>Print stickers</strong> - Export as SVG and upload to a
            sticker service like StickerApp or StickerMule. The solid black/red
            design works great at small sizes.
          </li>
          <li>
            <strong>Social media profile picture</strong> - Crop the logo to a
            square and resize to 400x400. The high-contrast colors keep it
            legible even as a small avatar.
          </li>
          <li>
            <strong>Flyers &amp; posters</strong> - Download the logo and place
            it on your flyer layout. The vector format scales to any size
            without losing quality.
          </li>
          <li>
            <strong>Merch (t-shirts, patches)</strong> - Convert the SVG to a
            single-color cut file for screen printing or embroidery. Ask your
            printer for their preferred format.
          </li>
          <li>
            <strong>Digital banners</strong> - The SVG works directly on
            websites and forums. Upload it as-is, no conversion needed.
          </li>
        </ul>
      </details>

      <Dialog
        open={enableSharePopup}
        onOpenChange={(open) => {
          setEnableSharePopup(open);
          if (!open) setAcceptedTerms(false);
        }}
      >
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-md">
          <DialogHeader className="min-h-0 overflow-y-auto overscroll-contain">
            <DialogTitle>
              Do you want to share your logo with the community ?
            </DialogTitle>
            <DialogDescription>
              By sharing your logo, you will contribute to the community and
              help others create their own antifascist logos. Your logo will be
              added to the gallery of logos that other users can browse and use
              as inspiration or download.{" "}
              <span className="font-bold text-red">
                Your logo will be reviewed before being added to the gallery.
              </span>
            </DialogDescription>

            <div className="max-w-full rounded-lg bg-white">
              {dialogUrl && (
                <img
                  src={dialogUrl}
                  alt="Antifascist logo preview"
                  className="mx-auto block h-auto max-h-[32dvh] w-auto max-w-full sm:max-h-[500px]"
                />
              )}
            </div>

            <label className="flex flex-col gap-1 text-left text-sm text-[#aaa]">
              Logo name (optional)
              <input
                type="text"
                value={logoName}
                onChange={(event) => setLogoName(event.target.value)}
                maxLength={60}
                placeholder="e.g. Antifascist ant"
                className="w-full rounded-md border border-half-darkgrey bg-[#1a1a1a] px-3 py-2 text-sm text-white placeholder:text-grey focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              />
              <span className="text-xs text-grey">
                Helps people find your logo in the gallery search. Leave empty
                to use your top and bottom text instead.
              </span>
            </label>

            <label className="flex! w-full cursor-pointer items-start gap-3 rounded-lg border border-half-darkgrey bg-[#222] p-3 text-left text-[0.82rem] leading-relaxed text-[#aaa] transition-colors hover:border-grey/60">
              <input
                type="checkbox"
                className="share-checkbox focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                checked={acceptedTerms}
                onChange={(event) => setAcceptedTerms(event.target.checked)}
              />
              <span>
                I have read and accept the{" "}
                <Link
                  className="text-red hover:text-red-300"
                  href="/cgu"
                  target="_blank"
                >
                  Terms of Service
                </Link>
                . I confirm that I hold the rights to this logo and release it
                under{" "}
                <a
                  className="text-red hover:text-red-300"
                  href={CC0_URL}
                  target="_blank"
                  rel="noopener"
                >
                  CC0 1.0
                </a>{" "}
                (section 6.3).
              </span>
            </label>

            {submissionState === "success" && (
              <p role="status" className="text-sm text-green-400">
                Submitted for review. Thank you!
              </p>
            )}
            {submissionState === "error" && (
              <p role="alert" className="text-sm text-red-300">
                {submissionError}
              </p>
            )}
          </DialogHeader>
          <DialogFooter className="shrink-0">
            <Button
              type="button"
              onClick={handleShare}
              disabled={
                !acceptedTerms ||
                submissionState === "pending" ||
                submissionState === "success"
              }
            >
              {submissionState === "pending" ? "Submitting…" : "Yes"}
            </Button>
            <DialogClose render={<Button type="button" variant="secondary" />}>
              {submissionState === "success" ? "Close" : "No"}
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="actions">
        <div className="download-split">
          <button className="btn-primary" onClick={() => handleDownload("png")}>
            Download PNG
          </button>
          <Menu.Root>
            <Menu.Trigger
              className="btn-primary split-trigger"
              aria-label="Choose download format"
            >
              <ChevronDown className="size-4" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner
                align="end"
                sideOffset={4}
                className="isolate z-50 outline-none"
              >
                <Menu.Popup className="min-w-36 rounded-lg bg-[#222] p-1 text-sm text-foreground shadow-md ring-1 ring-white/10 outline-none">
                  {(["png", "svg", "jpeg"] as const).map((format) => (
                    <Menu.Item
                      key={format}
                      onClick={() => handleDownload(format)}
                      className="cursor-pointer rounded-md px-3 py-2 outline-none select-none data-highlighted:bg-[#333]"
                    >
                      {format.toUpperCase()}
                    </Menu.Item>
                  ))}
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        </div>

        <button className="btn-secondary" onClick={handleCopy}>
          {copied ? "Copied!" : "Copy code"}
        </button>
      </div>
      <p className="mt-3 text-center text-sm text-red">
        This tool is free,{" "}
        <a
          href="https://ko-fi.com/Z8Z31XR0GH"
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:text-red-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          1€ is 1 month of hosting covered &lt;3
        </a>
      </p>
    </div>
  );
}
