import { Component } from "react";

class RendererErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("The application renderer encountered an error.", error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6 text-slate-900">
        <section
          aria-live="assertive"
          className="w-full max-w-xl rounded-2xl border border-rose-200 bg-white p-8 shadow-xl">
          <h1 className="text-xl font-semibold">This page could not render</h1>
          <p className="mt-3 text-sm text-slate-600">
            The application encountered an unexpected error. Reload the page to
            try again. If it continues, check the application log.
          </p>
          <pre className="mt-4 max-h-40 overflow-auto rounded-lg bg-slate-100 p-3 text-xs text-rose-800">
            {this.state.error.message}
          </pre>
          <button
            type="button"
            className="mt-5 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
            onClick={() => window.location.reload()}>
            Reload application
          </button>
        </section>
      </main>
    );
  }
}

export default RendererErrorBoundary;
