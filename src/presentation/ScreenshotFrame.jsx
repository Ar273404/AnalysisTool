import { Image, ImageOff } from "lucide-react";

const screenshotModules = import.meta.glob(
  "../../docs/presentation/screenshots/**/*.{png,jpg,jpeg,webp}",
  { eager: true, query: "?url", import: "default" },
);

export function resolveScreenshot(path) {
  if (!path) return null;
  const normalized = path.replaceAll("\\", "/");
  const match = Object.entries(screenshotModules).find(([key]) =>
    key.endsWith(`/docs/presentation/screenshots/${normalized}`) ||
    key.endsWith(`/screenshots/${normalized}`),
  );
  return match?.[1] || null;
}

function ScreenshotFrame({ path, caption, compact = false }) {
  const source = resolveScreenshot(path);
  return (
    <figure className={`presentation-screenshot ${compact ? "presentation-screenshot--compact" : ""}`}>
      <div className="presentation-screenshot-viewport">
        {source ? (
          <img src={source} alt={caption || "Application screenshot"} />
        ) : (
          <div className="presentation-placeholder">
            <ImageOff aria-hidden="true" />
            <strong>Screenshot placeholder</strong>
            <span>{path}</span>
          </div>
        )}
      </div>
      <figcaption>
        <Image aria-hidden="true" />
        {caption || "Add an actual application screenshot to replace this placeholder."}
      </figcaption>
    </figure>
  );
}

export default ScreenshotFrame;
