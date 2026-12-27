# Independent and Matched Plotting Modes Documentation

## Overview
Two independent processing modes for GPS + Radar combined plots provide flexible analysis options:
1. **Independent Trajectories** (Default) - Plot without timestamp matching
2. **Timestamp Matched** (±500ms) - Plot with time synchronization

## Mode 1: Independent Trajectories (No Timestamp Matching)

### Purpose
Analyze GPS and Radar trajectories independently without requiring time synchronization or overlapping time ranges.

### Key Characteristics
- ✅ **Complete Dataset:** Plot all GPS records and all Radar records independently
- ✅ **No Time Constraints:** GPS and Radar data don't need overlapping time ranges
- ✅ **Independent Coordinate Conversion:** Each trajectory converted to ENU independently
- ✅ **No Filtering:** No records discarded based on timestamp mismatches
- ✅ **Angular Value Inclusion:** Radar angular values included regardless of reference compatibility checks
- ✅ **Clear Labeling:** Plot titled "....(Independent Trajectories)"
- ✅ **No Sync Warnings:** Timestamp synchronization warnings not shown

### Use Cases
- Visualizing complete GPS trajectory separate from Radar measurements
- Analyzing Radar tracks that occur outside GPS time window
- Spatial coordinate conversion without time synchronization requirements
- Trajectory visualization for multi-track scenarios
- Independent sensor performance analysis

### Workflow
```
User Data → Load GPS NMEA → Load Radar CSV → Select Independent Mode → Plot All Records
         ↓                   ↓                ↓                        ↓
       Parse            Parse Tracks     Choose Mode             No Matching
       Records                               ↓                      ↓
                                        No Sync Checks        Output: Separate
                                                              Trajectories
```

### Warning Messages
- **Status:** "Independent Trajectory Plot – No Timestamp Matching. GPS records: X, Radar tracks: Y. All records plotted independently without time synchronization."

## Mode 2: Timestamp Matched (±500ms Tolerance)

### Purpose
Analyze GPS and Radar data with time synchronization and timestamp matching.

### Key Characteristics
- ✅ **UTC Timestamp Matching:** Match GPS and Radar records within 500ms tolerance
- ✅ **Common Time Window:** Automatically calculate GPS + Radar time window overlap
- ✅ **Matching Statistics:** Show matched, unmatched GPS, and unmatched Radar counts
- ✅ **Time-Based Comparison:** Comparisons only on valid matched pairs
- ✅ **Complete Preservation:** Original datasets never modified
- ✅ **Compatibility Validation:** Angular reference checks applied
- ✅ **Synchronization Info:** Show timestamp matching statistics and warnings

### Use Cases
- Comparing GPS-derived vs Radar-measured values
- Analyzing synchronized sensor measurements
- Validating time-critical observations
- Generating matched-pair datasets for statistical analysis
- Quality assurance on timestamp alignment

### Workflow
```
User Data → Load GPS NMEA → Load Radar CSV → Select Matched Mode → Match Timestamps
         ↓                   ↓                ↓                     ↓
       Parse            Parse Tracks     Choose Mode        Find Closest Records
       Records                               ↓               within 500ms
                                        Apply Matching        ↓
                                        Validation        Output: Matched +
                                                          Unmatched Stats
```

### Matching Algorithm
1. For each GPS record: find closest Radar record within 500ms tolerance
2. If multiple Radar records within tolerance: select the closest one
3. Report matching statistics:
   - Total GPS records
   - Total Radar records
   - Successfully matched records
   - Unmatched GPS records
   - Unmatched Radar records
   - Matching percentage

### Warning Messages
- **Synchronization Status:** "Timestamp matching (500 ms tolerance): X of Y GPS records matched with Radar. Total: X GPS, Y Radar. Unmatched: X GPS, Y Radar."
- **Partial Overlap:** "GPS and Radar time ranges overlap only partially. Timestamps are within range but not necessarily synchronized."

## UI Implementation

### Mode Selector
- **Visibility:** Appears only when GPS_RADAR_COMBINED mode is active
- **Control:** Two radio buttons
  - "Independent Trajectories (No Timestamp Matching)"
  - "Timestamp Matched (±500 ms)"
- **Default:** Independent mode
- **Location:** Below plot control buttons, in gray panel

### Code
```jsx
{activePlotMode === "GPS_RADAR_COMBINED" && (
  <div className="mt-3 flex gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
    <label className="flex items-center gap-2 text-sm">
      <input
        type="radio"
        name="plotMode"
        value="independent"
        checked={plotMode === "independent"}
        onChange={(e) => setPlotMode(e.target.value)}
      />
      <span>Independent Trajectories (No Timestamp Matching)</span>
    </label>
    <label className="flex items-center gap-2 text-sm">
      <input
        type="radio"
        name="plotMode"
        value="matched"
        checked={plotMode === "matched"}
        onChange={(e) => setPlotMode(e.target.value)}
      />
      <span>Timestamp Matched (±500 ms)</span>
    </label>
  </div>
)}
```

### Auto-Update
- Graphs and comparisons update automatically when mode changes
- useEffect triggers plot regeneration on plotMode change
- Existing plot results cleared and recalculated

## Implementation Details

### File Changes

**src/pages/AnalysisTools.jsx:**
- Added `plotMode` state ("independent" or "matched")
- Updated `buildSelectedPlots()` call to pass `plotMode`
- Added mode selector UI with radio buttons
- Added useEffect to re-run plot when mode changes

**src/services/analysisPlotService.js:**
- Updated `buildSelectedPlots()` to accept `plotMode` parameter
- Added conditional logic:
  - Independent mode: skip timestamp checks, skip warnings
  - Matched mode: use existing matching logic
- Updated `makeSeriesPoints()` to accept `plotMode`
- In independent mode: `includeRadarAngularValues` always true
- In matched mode: check compatibility as before
- Updated plot titles to indicate mode

### Processing Logic

**Independent Mode:**
```javascript
const alignment = null; // Skip assessment
const timestampMatching = null; // Skip matching
const relativeGps = []; // Don't filter by timestamp
const timeAlignedGps = gpsRecords; // Use all GPS records
// Radar values always included, no compatibility checks
```

**Matched Mode:**
```javascript
const alignment = assessTimeAlignment(gpsRecords, radarTracks);
const timestampMatching = matchTimestamps(gpsRecords, radarTracks);
const relativeGps = gpsRecords.filter(record => comparableGpsTimestamp(record) === null);
const timeAlignedGps = relativeGps.length ? gpsRecords.filter(...) : gpsRecords;
// Compatibility checks applied
```

## Testing

### Test Coverage (4 new tests added)

1. **Independent Mode - Full Dataset:**
   - Plot all GPS records
   - Plot all Radar records (all tracks)
   - No filtering based on timestamp mismatches
   - Title contains "Independent Trajectories"
   - Status shows "Independent Trajectory Plot"

2. **Matched Mode - Matching Statistics:**
   - Both GPS records plotted
   - Radar records plotted with time-based filtering
   - Timestamp matching statistics displayed
   - Warning shows "Timestamp matching" info

3. **Independent Mode - Angular Value Handling:**
   - Radar angular values included even with incompatible references
   - No compatibility check restrictions applied
   - All records processed

4. **Matched Mode - Compatibility Enforcement:**
   - Radar excluded when references incompatible
   - Compatibility checks enforced
   - Proper warning messages shown

### All Tests Passing
- 41 total tests in analysisPlotService.test.js
- 4 new tests for mode functionality
- 37 existing tests (all passing)

## User Workflow

### Quick Start: Independent Mode
1. Click "Plot GPS + Radar"
2. Mode selector appears (default: Independent)
3. All GPS + Radar data plotted
4. No warnings about synchronization
5. Complete trajectories visible

### Quick Start: Matched Mode
1. Click "Plot GPS + Radar"
2. Mode selector appears
3. Click "Timestamp Matched (±500 ms)"
4. Plots regenerate with matching statistics
5. See how many records matched within tolerance

## Switching Between Modes

### How It Works
1. User selects different radio button
2. `plotMode` state changes
3. useEffect detects change
4. `runPlotMode("GPS_RADAR_COMBINED")` called
5. Plots regenerated with new mode

### Results Update
- Plot titles change to reflect mode
- Warning messages update
- Data series recalculated
- Graphs refresh with new data

## Important Guarantees

✅ **Timestamp Matching Never Mandatory**
- Independent mode available as default
- Both modes produce valid plots
- User chooses which mode to use

✅ **Coordinate Conversion Independence**
- Works in both modes identically
- Uses selected sensor reference
- No mode-dependent conversion

✅ **Spatial Association Separate from Temporal**
- Coordinate conversion: spatial only
- Timestamp matching: temporal only
- Can perform either independently

✅ **No False Synchronization Claims**
- Independent mode clearly labeled
- Matched mode shows statistics
- No automatic sync assumptions

✅ **UI Design Preserved**
- No duplicate plotting components
- Existing architecture unchanged
- Mode selector integrated cleanly

✅ **Original Architecture Maintained**
- buildSelectedPlots() enhanced, not redesigned
- makeSeriesPoints() uses mode parameter
- Existing validations preserved

## Edge Cases Handled

### Independent Mode
- GPS time window earlier than Radar: plots both separately
- Radar time window earlier than GPS: plots both separately
- No overlapping times: plots all records independently
- Multiple Radar tracks: each track plotted completely

### Matched Mode
- Partial time overlap: matches only overlapped portion
- No time overlap: shows 0% matching
- Multiple Radar tracks: matches each track independently
- Outside tolerance: records marked as unmatched

## Performance Considerations

### Independent Mode
- Faster: no matching algorithm needed
- Lower memory: processes all records once
- Suitable for large multi-track datasets

### Matched Mode
- Slower: O(GPS records × Radar records) for tolerance check
- Higher memory: maintains match statistics
- Suitable for analysis of synchronized measurements

## Future Enhancements

Potential additions:
- Configurable tolerance UI slider (not 500ms fixed)
- Match quality scoring (confidence levels)
- Statistical comparison report
- Kalman filter-based track matching
- Manual match override interface
- Export matched pairs to CSV
