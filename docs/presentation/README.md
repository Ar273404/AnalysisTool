# Report Analysis Tool presentation

The 24-slide application overview is implemented separately from the existing
engineering modules.

## In-app presentation

Open **Report Analysis Tool Description** in the application navigation. The
route is `/#/description`.

Controls:

- Previous/Next buttons
- Left/Right arrows, Page Up/Page Down, or Space
- Home/End to jump to first/last slide
- `F` or the Full screen button
- Slide selector and progress indicator

## Editable PowerPoint

Generate the PowerPoint after changing presentation data or screenshots:

```bash
npm run presentation:generate
```

Output:

`docs/presentation/output/Report_Analysis_Tool_Overview.pptx`

Both outputs use `src/presentation/presentationData.mjs` as their content
source. See `screenshots/README.md` for image replacement.

## Independent removal

To remove the feature without affecting application modules, remove the
`/description` route, its navigation item, `src/pages/PresentationOverview.jsx`,
`src/presentation/`, `scripts/generate-presentation.mjs`, and
`docs/presentation/`.
