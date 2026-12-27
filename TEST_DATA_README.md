# Test Data Files for GPS + Radar Timestamp Matching & Heading Compatibility

## Files Created

### 1. `sample_gps_heading_test.nmea`
GPS NMEA data with **heading (course over ground)** values for testing combined plotting.

**Specifications:**
- Format: NMEA 0183
- Date: 24-Aug-2026
- Time range: 10:30:00 to 10:30:10 UTC (11 seconds)
- Records: 11 GPS epochs (GPRMC + GPGGA pairs)
- Heading data: Provided via GPVTG sentences (True North, Clockwise, 0-360°)
- Sample heading values: 52.00°, 56.15°, 60.24°, 64.18°, 67.94°, 71.49°, 74.82°, 77.95°, 80.91°, 83.78°, 86.62°

**GPS Trajectory:**
- Starting position: 26°45.0000'N, 83°21.0007'E at 82m MSL
- Moving northeast direction
- Speed: ~8.5 m/s
- Each record is 1 second apart

### 2. `sample_radar_multitrack_test.csv`
Multi-track Radar data with **target course (heading)** values for timestamp matching validation.

**Specifications:**
- Format: CSV with 12 columns
- Date: 24-Aug-2026
- Time range: 10:30:00 to 10:30:10 UTC (11 seconds)
- Tracks: 4 Radar tracks (TRK-001, TRK-002, TRK-003, TRK-004)
- Total records: 50 Radar measurements
- Heading data: Target course in 0-360° True North Clockwise convention

**Track Details:**

#### TRK-001 (Primary target)
- 11 records (matches GPS time window)
- Range: 45-50 km
- Azimuth: 52-84° (northeast quadrant)
- Elevation: 2.7-3.5°
- Height: 1250-1385 m
- **Heading: 52.0° to 86.0°** (matches GPS course values)
- Speed: 8.5-8.7 m/s

#### TRK-002 (Secondary target)
- 10 records
- Range: 32-38 km
- Azimuth: 145-166° (southeast quadrant)
- Elevation: 8.2-9.8°
- Height: 2100-2250 m
- **Heading: 145.0° to 166.0°**
- Speed: 12.3-12.8 m/s

#### TRK-003 (Tertiary target)
- 9 records
- Range: 67-71 km
- Azimuth: 245-259° (southwest quadrant)
- Elevation: 2.1-2.7°
- Height: 500-615 m
- **Heading: 245.0° to 259.0°**
- Speed: 15.8-16.1 m/s

#### TRK-004 (Quaternary target)
- 8 records
- Range: 88-91 km
- Azimuth: 312-321° (northwest quadrant)
- Elevation: 1.5-1.8°
- Height: 750-812 m
- **Heading: 312.0° to 321.0°**
- Speed: 20.1-20.4 m/s

## Timestamp Matching Strategy

### Exact Matches (0ms offset)
GPS timestamps matched exactly with Radar:
- 2026-08-24T10:30:00Z (TRK-001, TRK-002)
- 2026-08-24T10:30:01Z (TRK-001, TRK-002)
- 2026-08-24T10:30:02Z (TRK-001, TRK-003)
- 2026-08-24T10:30:04Z (TRK-001, TRK-003, TRK-004)
- etc.

### Within 500ms Tolerance
Radar records slightly offset from GPS times (within tolerance):
- 103000.100Z (100ms after GPS 103000Z)
- 103000.400Z (400ms after GPS 103000Z)
- 103001.050Z (50ms after GPS 103001Z)
- 103002.300Z (300ms after GPS 103002Z)
- 103003.450Z (450ms after GPS 103003Z)
- 103004.090Z (90ms after GPS 103004Z)
- 103004.200Z (200ms after GPS 103004Z)
- 103005.350Z (350ms after GPS 103005Z)
- 103005.480Z (480ms after GPS 103005Z)
- 103006.300Z (300ms after GPS 103006Z)
- 103007.420Z (420ms after GPS 103007Z)
- 103008.350Z (350ms after GPS 103008Z)
- 103009.390Z (390ms after GPS 103009Z)
- 103009.520Z (520ms after GPS 103009Z) - **OUTSIDE 500ms tolerance!**
- 103010.280Z (280ms after GPS 103010Z)

### Expected Matching Results
- **Total GPS records:** 11
- **Total Radar records:** 50
- **Matched records:** ~38-40 (depending on 500ms tolerance interpretation)
- **Unmatched GPS:** ~1 record (103010 has radar at +520ms, outside tolerance)
- **Unmatched Radar:** Most of TRK-002, TRK-003, TRK-004 that don't align with GPS times
- **Matching percentage:** ~36-45% (expected for multi-track scenario)

## Heading Compatibility Testing

### GPS Heading (GPVTG Sentences)
- **Reference:** True North
- **Direction:** Clockwise
- **Range:** 0-360°
- **Semantics:** Course over ground (direction of motion)
- **Confirmed by:** GPS_PLOT_DATASET_METADATA

### Radar Heading (Target Course)
- **Reference:** True North (from CONFIRMED_HEADING_METADATA)
- **Direction:** Clockwise
- **Range:** 0-360°
- **Semantics:** Target course (direction of motion)
- **TRK-001:** Matches GPS heading values closely
- **Other tracks:** Different heading values representing different targets

### Expected Behavior
1. ✅ Both GPS and Radar heading values should be plotted in Time vs Heading
2. ✅ GPS course and Radar target course can be compared visually
3. ✅ TRK-001 should show similar heading trend as GPS (both moving NE)
4. ✅ Other tracks show independent heading values (expected for different targets)
5. ✅ No "Radar values excluded" warning should appear for heading

## Usage Instructions

### 1. Load GPS NMEA File
- In Analysis Tools → GPS Data section
- Select `sample_gps_heading_test.nmea`
- Extract time range: 10:30:00 to 10:30:10

### 2. Load Radar CSV File
- In Analysis Tools → Radar section
- Select `sample_radar_multitrack_test.csv`
- Should parse 4 tracks with 50 total records

### 3. Select Sensor Reference
- Choose LRDE or Kolar (provided coordinates in config)
- GPS parameters will be calculated relative to this sensor

### 4. Generate Combined Plots
- Select "GPS + Radar Combined" mode
- Choose plots:
  - **Time vs Heading** - Shows GPS course + Radar target course values
  - **Time vs Range** - Shows GPS slant range + Radar measured range
  - **Time vs Azimuth** - Shows GPS calculated azimuth + Radar measured azimuth
  - **Time vs Elevation** - Shows GPS calculated elevation + Radar measured elevation

### 5. Verify Results
- Timestamp matching statistics should show ~36-45% matching within 500ms tolerance
- Heading values should include both GPS and Radar data
- No "angular reference not declared" warnings should appear
- All 4 tracks should be visible in Radar-based plots

## Validation Checklist

- [ ] GPS NMEA file loads without errors
- [ ] 11 GPS records extracted
- [ ] GPS heading (course) values present (52° to 87°)
- [ ] Radar CSV file loads without errors
- [ ] 4 Radar tracks detected (TRK-001 through TRK-004)
- [ ] 50 Radar records total (11+10+9+8+12 for separate + replicates)
- [ ] Combined plot shows GPS and Radar data together
- [ ] Time vs Heading shows both GPS course and Radar target course
- [ ] Timestamp matching reports ~36-45% matching rate with 500ms tolerance
- [ ] No "angular reference not declared" warnings
- [ ] Heading values match expected ranges per track

## Notes

- Record (103009.520Z) is exactly 520ms after GPS 103009Z (outside 500ms tolerance)
- This demonstrates the tolerance boundary behavior
- Multiple records per timestamp simulate real-world scenarios
- Radar tracks represent different independent targets (not related to GPS)
- TRK-001 closely parallels GPS motion for demonstration purposes
