import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Circle,
  Database,
  Eye,
  Expand,
  FileText,
  Gauge,
  HardDriveDownload,
  Home,
  LayoutDashboard,
  LineChart,
  Minimize,
  Presentation,
  Radio,
  Workflow,
  Wrench,
} from "lucide-react";
import { presentationSlides } from "../presentation/presentationData.mjs";
import ScreenshotFrame from "../presentation/ScreenshotFrame";
import ScreenshotViewer from "../presentation/ScreenshotViewer";
import "../presentation/presentation.css";

function StatusPill({ status }) {
  const normalized = status.toLowerCase();
  const tone = normalized.includes("implement") || normalized.includes("complet")
    ? "complete"
    : normalized.includes("planned")
      ? "planned"
      : "progress";
  return <span className={`presentation-status presentation-status--${tone}`}>{status}</span>;
}

function BulletList({ items, className = "" }) {
  return (
    <ul className={`presentation-bullets ${className}`}>
      {items?.map((item) => (
        <li key={item}>
          <CheckCircle2 aria-hidden="true" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function SlideBody({ slide }) {
  if (slide.kind === "title" || slide.kind === "conclusion") {
    if (slide.kind === "title") {
      return (
        <div className="presentation-cover">
          <div className="presentation-cover-grid" />
          <div className="presentation-cover-glow" />
          <div className="presentation-radar" aria-hidden="true">
            <span className="presentation-radar-ring presentation-radar-ring--one" />
            <span className="presentation-radar-ring presentation-radar-ring--two" />
            <span className="presentation-radar-ring presentation-radar-ring--three" />
            <span className="presentation-radar-cross presentation-radar-cross--x" />
            <span className="presentation-radar-cross presentation-radar-cross--y" />
            <span className="presentation-radar-sweep" />
            <span className="presentation-radar-target presentation-radar-target--one" />
            <span className="presentation-radar-target presentation-radar-target--two" />
            <span className="presentation-radar-target presentation-radar-target--three" />
          </div>
          <div className="presentation-cover-gps" aria-hidden="true">
            <span>GPS</span>
            <i>26.7606° N / 83.3732° E</i>
            <b>WGS84 · ENU · UTC</b>
          </div>
          <div className="presentation-cover-copy">
            <p className="presentation-cover-kicker">{slide.suite}</p>
            <h1>{slide.title}</h1>
            <p className="presentation-cover-subtitle">{slide.subtitle}</p>
            <div className="presentation-cover-rule" />
            <p className="presentation-cover-eyebrow">{slide.eyebrow}</p>
            <p className="presentation-cover-summary">{slide.summary}</p>
          </div>
          <footer className="presentation-cover-details">
            <p>{slide.presenter}</p>
            <p>{slide.organization}</p>
            <p>{slide.date}</p>
          </footer>
        </div>
      );
    }

    return (
      <div className="presentation-hero presentation-hero--closing">
        <div className="presentation-orbit presentation-orbit--one" />
        <div className="presentation-orbit presentation-orbit--two" />
        <div className="presentation-brand-mark"><Presentation aria-hidden="true" /></div>
        <h1>{slide.title}</h1>
        <p className="presentation-hero-subtitle">{slide.subtitle}</p>
        <p className="presentation-hero-summary">{slide.summary}</p>
        <div className="presentation-tags">
          {slide.tags?.map((tag) => <span key={tag}>{tag}</span>)}
        </div>
      </div>
    );
  }

  const heading = (
    <header className="presentation-slide-heading">
      <div className="presentation-eyebrow">{slide.eyebrow}</div>
      <div className="presentation-title-row">
        <h1>{slide.title}</h1>
        {slide.status && <StatusPill status={slide.status} />}
      </div>
      {slide.summary && <p>{slide.summary}</p>}
    </header>
  );

  if (slide.kind === "introduction") {
    const icons = [Database, Eye, Radio, Activity];
    return (
      <div className="presentation-introduction">
        <div className="presentation-introduction-grid" aria-hidden="true" />
        <div className="presentation-introduction-radar" aria-hidden="true">
          <span />
          <span />
          <span />
          <i />
        </div>
        <header className="presentation-introduction-heading">
          <p>{slide.eyebrow}</p>
          <h1>{slide.title}</h1>
          <h2>{slide.subtitle}</h2>
        </header>
        <div className="presentation-introduction-copy">
          <p>{slide.summary}</p>
          <p>{slide.description}</p>
        </div>
        <div className="presentation-capability-grid">
          {slide.capabilities.map(([title, detail], index) => {
            const Icon = icons[index];
            return (
              <article key={title}>
                <div className="presentation-capability-icon"><Icon aria-hidden="true" /></div>
                <div>
                  <span>0{index + 1}</span>
                  <h3>{title}</h3>
                  <p>{detail}</p>
                </div>
              </article>
            );
          })}
        </div>
        <p className="presentation-introduction-note">{slide.note}</p>
      </div>
    );
  }

  if (slide.kind === "introduction-objectives") {
    return (
      <div className="presentation-intro-objectives">
        <div className="presentation-introduction-grid" aria-hidden="true" />
        <header>
          <p>{slide.eyebrow}</p>
          <h1>{slide.title}</h1>
        </header>
        <div className="presentation-intro-objectives-body">
          <section className="presentation-intro-copy-panel">
            <h2>Report Analysis Tool</h2>
            <p>{slide.summary}</p>
            {slide.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
            <small>{slide.note}</small>
          </section>
          <section className="presentation-objectives-panel">
            <div className="presentation-section-label">OBJECTIVES</div>
            <ol className="presentation-objectives-list">
              {slide.objectives.map(([title, detail], index) => {
                return (
                  <li key={title}>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <div>
                      <h3>{title}</h3>
                      <p>{detail}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      </div>
    );
  }

  if (slide.kind === "user-benefits") {
    const icons = [LayoutDashboard, Activity, LineChart, Workflow, HardDriveDownload, Gauge];
    return (
      <div className="presentation-user-benefits">
        <div className="presentation-introduction-grid" aria-hidden="true" />
        <header>
          <p>{slide.eyebrow}</p>
          <h1>{slide.title}</h1>
          <h2>{slide.subtitle}</h2>
        </header>
        <div className="presentation-benefit-grid">
          {slide.benefits.map(([title, detail], index) => {
            const Icon = icons[index];
            return (
              <article key={title}>
                <div className="presentation-benefit-icon"><Icon aria-hidden="true" /></div>
                <span>0{index + 1}</span>
                <h3>{title}</h3>
                <p>{detail}</p>
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  if (slide.kind === "objectives") {
    const icons = [LayoutDashboard, LineChart, Radio, HardDriveDownload, Workflow, FileText];
    return (
      <div className="presentation-objectives">
        <div className="presentation-objectives-grid-bg" aria-hidden="true" />
        <header>
          <p>{slide.eyebrow}</p>
          <h1>{slide.title}</h1>
          <h2>{slide.subtitle}</h2>
        </header>
        <div className="presentation-objective-cards">
          {slide.objectives.map(([title, detail], index) => {
            const Icon = icons[index];
            return (
              <article key={title}>
                <div className="presentation-objective-card-top">
                  <div><Icon aria-hidden="true" /></div>
                  <span>0{index + 1}</span>
                </div>
                <h3>{title}</h3>
                <p>{detail}</p>
                {index === slide.objectives.length - 1 && <small>Development objective</small>}
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  if (slide.kind === "application-overview") {
    const icons = [Home, Activity, Radio, FileText, Wrench, Gauge, BarChart3];
    return (
      <div className="presentation-app-overview">
        <div className="presentation-app-overview-grid" aria-hidden="true" />
        <header>
          <p>{slide.eyebrow}</p>
          <h1>{slide.title}</h1>
          <h2>{slide.summary}</h2>
        </header>
        <div className="presentation-hub-map">
          <div className="presentation-hub-core">
            <div className="presentation-hub-icon"><LayoutDashboard aria-hidden="true" /></div>
            <p>Engineering Analysis Suite</p>
            <h2>REPORT ANALYSIS TOOL</h2>
            <span>Radar · GPS · Visualization · Monitoring</span>
          </div>
          <svg className="presentation-hub-lines" viewBox="0 0 1000 490" aria-hidden="true">
            <path d="M500 245 L210 52 M500 245 L500 42 M500 245 L790 52 M500 245 L145 292 M500 245 L855 292 M500 245 L250 443 M500 245 L750 443" />
          </svg>
          {slide.modules.map((module, index) => {
            const Icon = icons[index];
            return (
              <article className={`presentation-hub-module presentation-hub-module--${index + 1}`} key={module.name}>
                <div className="presentation-hub-module-heading">
                  <div><Icon aria-hidden="true" /></div>
                  <StatusPill status={module.status} />
                </div>
                <h3>{module.name}</h3>
                <p>{module.detail}</p>
              </article>
            );
          })}
          <span className="presentation-data-packet presentation-data-packet--one">DATA / 07</span>
          <span className="presentation-data-packet presentation-data-packet--two">26.7606° N</span>
          <span className="presentation-data-packet presentation-data-packet--three">Δ / UTC</span>
        </div>
      </div>
    );
  }

  if (slide.kind === "home-dashboard") {
    return (
      <div className="presentation-home-dashboard">
        <header>
          <p>{slide.eyebrow}</p>
          <h1>{slide.title}</h1>
        </header>
        <div className="presentation-home-dashboard-main">
          <section className="presentation-home-details">
            <p className="presentation-home-overview">{slide.summary}</p>
            <div className="presentation-home-callout">
              <h2>Main navigation</h2>
              <p>Home · Analysis Tools · Data Reader · Report Generation · Utility Tool · Summary Control · Plot Generation</p>
            </div>
          </section>
          <section className="presentation-home-visual">
            <ScreenshotFrame path={slide.screenshot} caption={slide.caption} />
          </section>
        </div>
      </div>
    );
  }

  if (slide.kind === "home-dashboard-details") {
    return (
      <div className="presentation-home-dashboard-details">
        <header>
          <p>{slide.eyebrow}</p>
          <h1>{slide.title}</h1>
          <h2>{slide.summary}</h2>
        </header>
        <div className="presentation-home-details-grid">
          <section>
            <h2>Dashboard Components</h2>
            <div className="presentation-home-readable-components">
              {slide.components.map(([title, detail], index) => (
                <article key={title}>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <div><h3>{title}</h3><p>{detail}</p></div>
                </article>
              ))}
            </div>
          </section>
          <section>
            <h2>Working Process</h2>
            <ol>
              {slide.steps.map((step, index) => <li key={step}><span>{index + 1}</span>{step}</li>)}
            </ol>
            <h2>Key Features</h2>
            <ul>{slide.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
          </section>
        </div>
      </div>
    );
  }

  if (slide.kind === "analysis-overview") {
    return (
      <div className="presentation-analysis-section presentation-analysis-overview">
        <header className="presentation-analysis-heading">
          <p>{slide.eyebrow}</p>
          <h1>{slide.title}</h1>
        </header>
        <div className="presentation-analysis-overview-grid">
          <section className="presentation-analysis-copy">
            <p className="presentation-analysis-summary">{slide.summary}</p>
            <h2>Main Functions</h2>
            <div className="presentation-analysis-functions">
              {slide.functions.map(([title, detail], index) => (
                <article key={title}>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <div><h3>{title}</h3><p>{detail}</p></div>
                </article>
              ))}
            </div>
            <div className="presentation-parameter-notes">
              {slide.parameterNotes.map(([title, detail]) => (
                <article key={title}><h3>{title}</h3><p>{detail}</p></article>
              ))}
            </div>
          </section>
          <ScreenshotViewer screenshots={slide.screenshots} />
        </div>
      </div>
    );
  }

  if (slide.kind === "analysis-processing") {
    return (
      <div className="presentation-analysis-section presentation-analysis-processing">
        <header className="presentation-analysis-heading">
          <p>{slide.eyebrow}</p>
          <h1>{slide.title}</h1>
          <h2>{slide.summary}</h2>
        </header>
        <div className="presentation-analysis-processing-grid">
          <section>
            <h2>GPS Analysis Workflow</h2>
            <ol>{slide.gpsSteps.map((step, index) => <li key={step}><span>{index + 1}</span>{step}</li>)}</ol>
          </section>
          <section>
            <h2>Radar Analysis Workflow</h2>
            <ol>{slide.radarSteps.map((step, index) => <li key={step}><span>{index + 1}</span>{step}</li>)}</ol>
          </section>
          <ScreenshotViewer screenshots={slide.screenshots} />
        </div>
        <p className="presentation-analysis-parameters"><strong>Available Radar fields:</strong> {slide.radarParameters}</p>
      </div>
    );
  }

  if (slide.kind === "analysis-visualization") {
    return (
      <div className="presentation-analysis-section presentation-analysis-visualization">
        <header className="presentation-analysis-heading">
          <p>{slide.eyebrow}</p>
          <h1>{slide.title}</h1>
          <h2>{slide.summary}</h2>
        </header>
        <div className="presentation-analysis-visualization-grid">
          <section>
            <div className="presentation-analysis-plot-groups">
              {slide.plotGroups.map(([title, detail]) => <article key={title}><h3>{title}</h3><p>{detail}</p></article>)}
            </div>
            <h2>Key Benefits</h2>
            <ul>{slide.benefits.map((benefit) => <li key={benefit}>{benefit}</li>)}</ul>
          </section>
          <ScreenshotViewer screenshots={slide.screenshots} />
        </div>
      </div>
    );
  }

  if (slide.kind === "modules") {
    return (
      <>
        {heading}
        <div className="presentation-module-grid">
          {slide.modules.map((module) => (
            <article key={module.name}>
              <div className="presentation-module-top">
                <h2>{module.name}</h2>
                <StatusPill status={module.status} />
              </div>
              <p>{module.detail}</p>
            </article>
          ))}
        </div>
      </>
    );
  }

  if (slide.kind === "cards") {
    return (
      <>
        {heading}
        <div className="presentation-card-grid">
          {slide.cards.map(([title, detail], index) => (
            <article key={title}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <h2>{title}</h2>
              <p>{detail}</p>
            </article>
          ))}
        </div>
      </>
    );
  }

  if (slide.kind === "workflow") {
    return (
      <>
        {heading}
        <div className="presentation-workflow">
          {slide.steps.map(([number, title, detail]) => (
            <article key={`${number}-${title}`}>
              <span className="presentation-step-number">{number}</span>
              <h2>{title}</h2>
              <p>{detail}</p>
            </article>
          ))}
        </div>
        {slide.formula && <div className="presentation-formula">{slide.formula}</div>}
        <div className="presentation-workflow-footer">
          {slide.note && <p>{slide.note}</p>}
          {slide.screenshot && <ScreenshotFrame path={slide.screenshot} caption="GPS processing reference screenshot" compact />}
        </div>
      </>
    );
  }

  if (slide.kind === "channels") {
    return (
      <>
        {heading}
        <div className="presentation-channel-table" role="table" aria-label="Data Reader channels">
          <div className="presentation-channel-head" role="row">
            <span>Channel</span><span>Sender</span><span>Transport</span><span>Receiver</span>
          </div>
          {slide.channels.map(([channel, sender, receiver]) => (
            <div role="row" key={channel}>
              <strong>{channel}</strong><span>{sender}</span><span className="presentation-transport">UDP multicast</span><span>{receiver}</span>
            </div>
          ))}
        </div>
      </>
    );
  }

  if (slide.kind === "architecture") {
    return (
      <>
        {heading}
        <div className="presentation-architecture">
          {slide.nodes.map(([title, detail], index) => (
            <article key={title} className={`presentation-architecture-node presentation-architecture-node--${index + 1}`}>
              <h2>{title}</h2>
              <p>{detail}</p>
            </article>
          ))}
        </div>
      </>
    );
  }

  if (slide.kind === "compare" || slide.kind === "status") {
    return (
      <>
        {heading}
        <div className="presentation-compare">
          {slide.columns.map((column, index) => (
            <article key={column.title} className={index === 0 ? "presentation-column--positive" : ""}>
              <div className="presentation-compare-heading">
                <h2>{column.title}</h2>
                <StatusPill status={column.status} />
              </div>
              <BulletList items={column.items} />
            </article>
          ))}
        </div>
      </>
    );
  }

  if (slide.kind === "screenshot" || slide.kind === "visualization") {
    return (
      <>
        {heading}
        <div className="presentation-content-split">
          <BulletList items={slide.bullets} />
          <ScreenshotFrame path={slide.screenshot} caption={slide.caption} compact={slide.kind === "visualization"} />
        </div>
      </>
    );
  }

  return (
    <>
      {heading}
      <div className="presentation-content-split presentation-content-split--intro">
        <BulletList items={slide.bullets} />
        <aside>
          <div className="presentation-summary-card">
            <Circle aria-hidden="true" />
            <h2>Verified implementation</h2>
            <p>{slide.note}</p>
          </div>
        </aside>
      </div>
    </>
  );
}

function PresentationOverview() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const presentationRef = useRef(null);
  const activeSlide = presentationSlides[activeIndex];
  const progress = ((activeIndex + 1) / presentationSlides.length) * 100;

  const goPrevious = useCallback(
    () => setActiveIndex((current) => Math.max(0, current - 1)),
    [],
  );
  const goNext = useCallback(
    () => setActiveIndex((current) => Math.min(presentationSlides.length - 1, current + 1)),
    [],
  );

  useEffect(() => {
    const onKeyDown = (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
        event.preventDefault();
        goNext();
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        goPrevious();
      } else if (event.key === "Home") {
        setActiveIndex(0);
      } else if (event.key === "End") {
        setActiveIndex(presentationSlides.length - 1);
      } else if (event.key.toLowerCase() === "f") {
        document.fullscreenElement
          ? document.exitFullscreen()
          : presentationRef.current?.requestFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goNext, goPrevious]);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  const slideOptions = useMemo(
    () => presentationSlides.map((slide, index) => ({ id: slide.id, index, title: slide.title })),
    [],
  );

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else presentationRef.current?.requestFullscreen();
  };

  return (
    <section ref={presentationRef} className="presentation-shell" aria-label="Report Analysis Tool presentation">
      <div className="presentation-toolbar">
        <Link to="/" className="presentation-return" aria-label="Return to the main application">
          <Home aria-hidden="true" />
          Return to application
        </Link>
        <label className="presentation-jump">
          <span>Jump to slide</span>
          <select value={activeIndex} onChange={(event) => setActiveIndex(Number(event.target.value))}>
            {slideOptions.map(({ id, index, title }) => (
              <option key={id} value={index}>{String(index + 1).padStart(2, "0")} — {title}</option>
            ))}
          </select>
        </label>
        <button type="button" onClick={toggleFullscreen} className="presentation-icon-button">
          {isFullscreen ? <Minimize aria-hidden="true" /> : <Expand aria-hidden="true" />}
          <span>{isFullscreen ? "Exit full screen" : "Full screen"}</span>
          <kbd>F</kbd>
        </button>
      </div>

      <div className="presentation-stage" key={activeSlide.id}>
        <SlideBody slide={activeSlide} />
      </div>

      <footer className="presentation-controls">
        <button type="button" onClick={goPrevious} disabled={activeIndex === 0}>
          <ArrowLeft aria-hidden="true" />
          Previous
        </button>
        <div className="presentation-progress-block">
          <div className="presentation-progress-meta">
            <span>Slide {activeIndex + 1} of {presentationSlides.length}</span>
            <span>{Math.round(progress)}%</span>
          </div>
          <div className="presentation-progress" role="progressbar" aria-valuemin="1" aria-valuemax={presentationSlides.length} aria-valuenow={activeIndex + 1}>
            <span style={{ width: `${progress}%` }} />
          </div>
          <p>Use ← / → or Page Up / Page Down to navigate</p>
        </div>
        <button type="button" onClick={goNext} disabled={activeIndex === presentationSlides.length - 1}>
          Next
          <ArrowRight aria-hidden="true" />
        </button>
      </footer>
    </section>
  );
}

export default PresentationOverview;
