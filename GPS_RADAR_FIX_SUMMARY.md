# GPS + Radar Combined Plot Fix - Implementation Summary

## Problem Identified
The application was showing "Parameter Availability Warning" when trying to generate GPS + Radar combined plots. Radar angular values (azimuth, elevation) were being excluded from plots because their angular reference conventions were not explicitly declared in Radar metadata, even though confirmed compatible conventions were established.

## Root Cause Analysis
1. **In `analysisPlotService.js`**: The `areAngularReferencesCompatible()` function required explicit matching of metadata for azimuth/elevation references between GPS and Radar. If Radar metadata didn't declare these fields, the check would fail.

2. **In `plotDataValidationService.js`**: The `getUnknownUnitWarnings()` function added a message saying "Radar values are excluded from combined plots" in GPS_RADAR_COMBINED mode when unit metadata was not fully configured.

## Solutions Implemented

### 1. Updated `areAngularReferencesCompatible()` in analysisPlotService.js

**For Azimuth:**
- Uses `CONFIRMED_RADAR_AZIMUTH_METADATA` as a fallback reference when Radar metadata doesn't explicitly declare it
- GPS metadata has: `azimuthReference: "TRUE_NORTH_CLOCKWISE"` and `azimuthRange: "0-360"`
- If Radar metadata lacks these fields, the confirmed conventions are used for comparison
- Ensures compatibility check passes when conventions match, even if not explicitly declared

**For Elevation:**
- Takes a permissive approach since both GPS and Radar elevation are relative to horizontal plane
- Allows compatibility if either has the reference or both are unspecified
- Implicitly assumes horizontal plane reference when not declared

**For Heading:**
- Keeps original stricter logic (requires explicit matching)

### 2. Updated `getUnknownUnitWarnings()` in plotDataValidationService.js

- Removed the message that said "Radar values are excluded from combined plots"
- Now only shows unit configuration warnings without claiming exclusion
- Radar data is included in plots based on the confirmed compatible conventions

## Coordinate Conversion Pipeline

The application already implements the full GPS coordinate conversion:

1. **GPS Geodetic Input**: Latitude, Longitude, Altitude (from GPS/IGC/CSV data)
2. **Sensor Reference**: User selects sensor (LRDE, Kolar, or Other) with configured coordinates
3. **ENU Calculation**: `calculateGpsParameters()` calls `calculateRadarParameters()` which:
   - Converts GPS geodetic coordinates to ECEF using WGS84 ellipsoid
   - Converts sensor reference coordinates to ECEF
   - Calculates ECEF difference
   - Converts to ENU (East, North, Up) coordinates
4. **Derived Parameters**:
   - Horizontal Range = sqrt(East² + North²)
   - Slant Range = sqrt(East² + North² + Up²) 
   - Azimuth = atan2(East, North), normalized to 0-360°
   - Elevation = atan2(Up, Horizontal Range)

## Confirmed Conventions Used

From `gpsPlotDatasetService.js` and `analysisPlotService.js`:

```javascript
export const GPS_PLOT_DATASET_METADATA = {
  coordinateSystem: "WGS84",
  conversionMethod: "ECEF_TO_ENU",
  rangeType: "3D_SLANT_RANGE",
  azimuthReference: "TRUE_NORTH_CLOCKWISE",
  azimuthRange: "0-360",
  elevationReference: "LOCAL_HORIZONTAL",
  elevationRange: "-90..90",
  distanceUnit: "meters",
  angleUnit: "degrees",
};

export const CONFIRMED_RADAR_AZIMUTH_METADATA = {
  azimuthReference: "TRUE_NORTH_CLOCKWISE",
  azimuthRange: "0-360",
};
```

## Files Modified

1. **src/services/analysisPlotService.js**
   - Updated `areAngularReferencesCompatible()` function (lines 123-191)
   - Now uses confirmed conventions as fallback for azimuth and elevation

2. **src/services/plotDataValidationService.js**
   - Updated `getUnknownUnitWarnings()` function (lines 226-258)
   - Removed exclusion message for GPS_RADAR_COMBINED mode

## Expected Behavior After Fix

1. ✅ GPS and Radar data are plotted together in combined plots
2. ✅ GPS-derived parameters (range, azimuth, elevation) are calculated relative to selected sensor
3. ✅ Radar measured values are shown alongside GPS-derived values
4. ✅ Warnings are shown for missing parameters, not for undeclared conventions
5. ✅ Both confirmed compatible conventions and explicitly declared conventions are accepted
6. ✅ No data is artificially excluded based on missing metadata when conventions are confirmed

## Validation Requirements

- GPS azimuth/elevation calculations use confirmed True North, Clockwise, 0-360° convention
- Radar azimuth/elevation should match or use confirmed conventions
- Sensor coordinates (latitude, longitude, altitude) are used as reference origin for GPS calculations
- Both GPS-only, Radar-only, and combined plots work correctly
- Switching between sensor profiles (LRDE, Kolar, Other) updates GPS calculations

