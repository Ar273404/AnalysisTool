import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import AppLayout from "./layouts/AppLayout";

const Home = lazy(() => import("./pages/Home"));
const AnalysisTools = lazy(() => import("./pages/AnalysisTools"));
const DataReader = lazy(() => import("./pages/DataReader"));
const ReportGeneration = lazy(() => import("./pages/ReportGeneration"));
const UtilityTool = lazy(() => import("./pages/UtilityTool"));
const SummaryControl = lazy(() => import("./pages/SummaryControl"));
const PlotGeneration = lazy(() => import("./pages/PlotGeneration"));

function PageLoading() {
  return (
    <div
      role="status"
      className="flex min-h-[40vh] items-center justify-center text-sm font-medium text-slate-500">
      Loading workspace...
    </div>
  );
}

function NotFound() {
  return (
    <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h1 className="text-xl font-semibold text-slate-900">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600">
        Choose a workspace from the navigation bar.
      </p>
    </section>
  );
}

function App() {
  return (
    <AppLayout>
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/analysis" element={<AnalysisTools />} />
          <Route path="/data-reader" element={<DataReader />} />
          <Route path="/report-generation" element={<ReportGeneration />} />
          <Route path="/utility" element={<UtilityTool />} />
          <Route path="/summary" element={<SummaryControl />} />
          <Route path="/plot-generation" element={<PlotGeneration />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </AppLayout>
  );
}

export default App;
