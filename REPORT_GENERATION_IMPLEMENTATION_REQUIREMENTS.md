# Report Generation: Remaining Source Requirements

The report workspace, selection UI, PDF/PPTX generation, preview, report history,
and module capture hooks are implemented. The following items are intentionally
not represented as complete because the current source code does not provide the
required live or presentation assets.

## Mandatory for complete LIVE Utility Tool reporting

1. **Verified RRM multicast protocol and transport**
   - Current source: `src/services/dwell/dwellMonitoringService.js` and
     `backend/multicast/`.
   - The backend can receive LIVE datagrams on the supplied group and port
     after an Ethernet interface is selected. LIVE payload decoding remains
     disabled until the sender's transmitted layout is verified.
   - See `RRM_LIVE_PROTOCOL_REQUIREMENTS.md` for missing sender and hardware details.

2. **Complete Utility Tool packet history**
   - Current source: `src/services/dwell/dwellMonitoringService.js`.
   - Opt-in debugging captures retain timestamped raw datagrams in an NDJSON
     file referenced by the report source. They cannot yet provide decoded
     per-Dwell histories; retention requirements remain to be defined.

## Required assets / optional presentation improvements

1. **Organization logo**
   - The Report Generation form exposes an Include Logo option, but no logo asset
     or approved image was provided. Supply a local PNG/JPEG/SVG asset and its
     required report placement/size to include it.

2. **Saved plot images**
   - In Analysis Tools, use Save PNG to download and save one rendered chart,
     or Save All Plots to store all rendered charts. New saved images are kept
     under `SavedPlots/<session>/<operation>/` and associated with individual
     plot IDs. Existing images in the legacy `Sessions` tree remain readable.
   - The saved-plots gallery selects individual images and supports report-only
     description edits. PDF and PowerPoint embed the same saved image without
     rebuilding the chart. Unsaved or missing images must be saved again or
     deselected before report generation.
   - Saving unchanged image bytes reuses the existing plot; a changed image
     creates a new plot ID and retains the previous image and metadata. Report
     history retains selected plot IDs and report-specific descriptions.
   - PDF pages and PowerPoint slides flow according to selected, available
     content. Charts share space when their rendered size remains readable;
     otherwise they are placed individually. Contents references use the final
     page or slide numbers. Summary-and-table-only reports do not include plot
     images or require them to be available.

3. **Workspace directory**
   - Defaults to `<Electron userData>/ReportWorkspace`; override with
     `REPORT_WORKSPACE_DIR` in the local `.env`. Use a local path with sufficient
     disk capacity for large analysis datasets and recordings.
   - In browser development, the renderer uses the local backend at
     `127.0.0.1:47831`. Restart the Electron app after backend changes so that
     the running backend supports the current Report Workspace API.

## Current capture boundaries

- **Analysis Tools:** successful GPS extraction, radar track extraction, and
  generated plot data are recorded as current-session operations. Raw uploads are
  represented by their file names; the original user-selected file is not copied.
- **Data Reader:** current-session per-channel recording metadata is indexed by
  the report catalog. The binary/log recording itself remains in the configured
  Data Reader output directory and is not duplicated into ReportWorkspace.
- **Utility Tool:** DEMO sessions include latest per-Dwell values and bounded
  displayed history. LIVE sessions include unclassified datagram counts; raw
  debugging history is optional. LIVE decoding awaits sender verification.
- Report selection is explicit. Unselected operations are not included.

## Session and report storage

- Temporary operations are isolated under `Runtime/Sessions/<session>/`.
  Navigation retains the current renderer state; refresh or application exit
  ends the session. On a new session, marker-owned stale runtime directories
  are removed. Unmarked or unrecognized directories are left untouched; a
  session owned by another live process prevents cleanup instead of being deleted.
- Intentionally saved plot PNGs remain under `SavedPlots/`. Recordings remain in
  the configured Data Reader output directory, and optional RRM raw captures
  remain under `Metadata/RRM/`.
- Generated PDF and PowerPoint files and their history remain under
  `Reports/PDF/` and `Reports/PPT/`. New reports have independent source and
  selected-image snapshots under `Reports/Assets/<report-id>/`, allowing
  history preview and regeneration after the temporary session is cleared.
- Legacy `Sessions/` records are hidden from the current-session catalog but
  retained: they may contain user-saved images and are needed to preview or
  regenerate older reports without snapshots. The original report file can
  still be opened when source records or a snapshot are unavailable.
