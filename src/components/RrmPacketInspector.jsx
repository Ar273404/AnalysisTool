import { useState } from "react";
import { reportApi } from "../services/reportWorkspaceClient";

const OPTIONAL_CHECKS = [
  { key: "expectedLength", label: "Expected UDP payload length", max: 65507 },
  { key: "headerOffset", label: "Header offset", max: 65507 },
  { key: "uSrcId", label: "Expected source ID", max: 255 },
  { key: "uDestId", label: "Expected destination ID", max: 255 },
  { key: "uCmdReqId", label: "Expected command ID", max: 65535 },
  { key: "uMsgUniqueId", label: "Expected unique ID", max: 65535 },
];

export default function RrmPacketInspector() {
  const [hex, setHex] = useState("");
  const [values, setValues] = useState({});
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const inspect = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const expectedHeader = {};
      OPTIONAL_CHECKS.slice(2).forEach(({ key }) => {
        if (values[key] !== undefined && values[key] !== "") expectedHeader[key] = Number(values[key]);
      });
      const payload = {
        hex,
        expectedHeader,
        ...(values.expectedLength !== undefined && values.expectedLength !== "" ? { expectedLength: Number(values.expectedLength) } : {}),
        ...(values.headerOffset !== undefined && values.headerOffset !== "" ? { headerOffset: Number(values.headerOffset) } : {}),
      };
      setResult(await reportApi("/api/rrm-live/inspect", {
        method: "POST",
        body: JSON.stringify(payload),
      }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950">
      <summary className="cursor-pointer font-semibold text-slate-900 dark:text-white">Inspect a captured UDP payload</summary>
      <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
        Local manual checks only. Header location, message ID, Dwell fields and LIVE validity remain unverified. Payload bytes are not saved.
      </p>
      <form onSubmit={inspect} className="mt-4 space-y-3">
        <label className="block text-xs text-slate-700 dark:text-slate-300">UDP payload (hexadecimal)
          <textarea aria-label="UDP payload hexadecimal" required value={hex} onChange={(event) => setHex(event.target.value)}
            rows={4} className="mt-1 w-full rounded border border-slate-300 bg-transparent p-2 font-mono dark:border-slate-700" />
        </label>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {OPTIONAL_CHECKS.map(({ key, label, max }) => (
            <label key={key} className="text-xs text-slate-700 dark:text-slate-300">{label} (optional)
              <input aria-label={label} type="number" min="0" max={max} step="1" value={values[key] ?? ""}
                onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
                className="mt-1 w-full rounded border border-slate-300 bg-transparent p-2 dark:border-slate-700" />
            </label>
          ))}
        </div>
        <button type="submit" disabled={busy || !hex.trim()}
          className="rounded bg-cyan-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">Inspect packet</button>
      </form>
      {error && <p role="alert" className="mt-3 text-sm text-rose-600">{error}</p>}
      {result && (
        <div className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300">
          <p>Unverified · {result.payloadLength} bytes · {result.warning}</p>
          {result.checks.map((check) => (
            <p key={check.field}>{check.field}: {check.matches ? "matches" : "does not match"} (expected {check.expected}, observed {check.actual})</p>
          ))}
          {result.header && <pre className="overflow-auto rounded bg-slate-100 p-3 text-xs dark:bg-slate-900">{JSON.stringify(result.header, null, 2)}</pre>}
        </div>
      )}
    </details>
  );
}
