import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import AppLayout from "./layouts/AppLayout";
import { beginApplicationSession } from "./services/applicationSession";

const pages = {
  "/": lazy(() => import("./pages/Home")),
  "/analysis": lazy(() => import("./pages/AnalysisTools")),
  "/data-reader": lazy(() => import("./pages/DataReader")),
  "/utility": lazy(() => import("./pages/UtilityTool")),
  "/report-generation": lazy(() => import("./pages/ReportGeneration")),
  "/summary": lazy(() => import("./pages/SummaryControl")),
  "/plot-generation": lazy(() => import("./pages/PlotGeneration")),
  "/description": lazy(() => import("./pages/PresentationOverview")),
};

function PageLoading() {
  return (
    <div role="status" className="flex min-h-[40vh] items-center justify-center text-sm font-medium text-slate-500">
      Loading workspace...
    </div>
  );
}

function RetainedWorkspace() {
  const { pathname } = useLocation();
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "").toLowerCase() : "/";
  const [visited, setVisited] = useState(() => new Set(pages[path] ? [path] : []));

  useEffect(() => {
    if (!pages[path]) return;
    setVisited((previous) => previous.has(path) ? previous : new Set([...previous, path]));
    const timer = window.setTimeout(() => window.dispatchEvent(new Event("resize")), 0);
    return () => window.clearTimeout(timer);
  }, [path]);

  return (
    <>
      {Object.entries(pages).map(([key, Page]) => visited.has(key) && (
        <div key={key} hidden={path !== key}>
          <Suspense fallback={<PageLoading />}><Page /></Suspense>
        </div>
      ))}
      {!pages[path] && (
        <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">Page not found</h1>
          <p className="mt-2 text-sm text-slate-600">Choose a workspace from the navigation bar.</p>
        </section>
      )}
    </>
  );
}

function App() {
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    beginApplicationSession().then(() => {
      if (active) setStatus("ready");
    }).catch((failure) => {
      if (active) {
        setError(failure.message);
        setStatus("error");
      }
    });
    return () => { active = false; };
  }, []);

  return (
    <AppLayout>
      {status === "loading" && <PageLoading />}
      {status === "ready" && <RetainedWorkspace />}
      {status === "error" && (
        <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-5 text-red-900">
          Could not initialize the application session: {error}. Refresh to retry.
        </div>
      )}
    </AppLayout>
  );
}

export default App;
