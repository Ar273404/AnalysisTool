import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import ScreenshotFrame from "./ScreenshotFrame";

function ScreenshotViewer({ screenshots = [] }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const wheelLock = useRef(false);
  const count = screenshots.length;
  const active = screenshots[activeIndex];

  const goPrevious = useCallback(
    () => setActiveIndex((index) => Math.max(0, index - 1)),
    [],
  );
  const goNext = useCallback(
    () => setActiveIndex((index) => Math.min(count - 1, index + 1)),
    [count],
  );

  useEffect(() => {
    setActiveIndex((index) => Math.min(index, Math.max(0, count - 1)));
  }, [count]);

  const handleWheel = (event) => {
    if (count < 2 || wheelLock.current) return;
    event.preventDefault();
    wheelLock.current = true;
    if (event.deltaY > 0) goNext();
    else goPrevious();
    window.setTimeout(() => {
      wheelLock.current = false;
    }, 350);
  };

  if (!active) return null;

  return (
    <section className="presentation-screenshot-viewer" aria-label="Application screenshot viewer" onWheel={handleWheel}>
      <div className="presentation-screenshot-viewer-heading">
        <div>
          <span>SCREEN {String(activeIndex + 1).padStart(2, "0")}</span>
          <h3>{active.title}</h3>
          <p>{active.description}</p>
        </div>
        {count > 1 && (
          <div className="presentation-screenshot-viewer-count">
            {activeIndex + 1} of {count}
          </div>
        )}
      </div>
      <ScreenshotFrame path={active.path} caption={active.description} />
      {count > 1 && (
        <div className="presentation-screenshot-viewer-controls">
          <button type="button" onClick={goPrevious} disabled={activeIndex === 0} aria-label="Previous screenshot">
            <ArrowLeft aria-hidden="true" /> Previous
          </button>
          <span>Scroll inside the viewer or use the arrows</span>
          <button type="button" onClick={goNext} disabled={activeIndex === count - 1} aria-label="Next screenshot">
            Next <ArrowRight aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}

export default ScreenshotViewer;
