# Urban Carbon Twin

**An interactive urban emissions intelligence prototype for Coimbatore, Tamil Nadu.**

Urban Carbon Twin brings a historical fossil-fuel CO₂ emissions inventory into an interactive 2D and 3D city interface, with machine-learning experiments, transparent forecasting benchmarks and a configurable mitigation simulator. The prototype runs locally on a standard laptop without a paid AI inference service.

Developed for the KAIROS 2027 online open-innovation qualification. This is an existing qualification prototype, not a claim of work completed during the on-site finale.

## Working prototype

### 3D city twin

![Working 3D city view of Gandhipuram, Coimbatore](docs/images/city-twin.webp)

*Actual local application screenshot. December 2024 ODIAC2025 grid-cell estimate; building geometry is a visual reference, not an estimate of emissions from individual buildings. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), via [OpenFreeMap](https://openfreemap.org/).*

### Interactive dashboard

![Working Coimbatore dashboard with simulated CO2 readings](docs/images/dashboard.webp)

*Actual screenshot of the simulated concentration demonstration. These ppm readings are fictional, not atmospheric sensor measurements. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).*

## Why this project?

Public emissions inventories are useful for research and planning, but working with geospatial data and interpreting model results can require specialist tools. Urban Carbon Twin provides an accessible way to compare sampled areas over time, explore relative hotspots and understand the assumptions behind a mitigation scenario.

## Features

- Interactive 2D neighbourhood map and 3D city model with month-by-month playback.
- 120 historical ODIAC2025 emissions estimates covering five sampled grid cells from January 2023 to December 2024.
- Comparative forecasting experiments using Ridge regression and three time-series baselines.
- Isolation Forest anomaly analysis alongside a separately defined relative hotspot threshold.
- What-if traffic reduction simulator with adjustable assumed traffic share and CSV export.
- Current weather-model estimates through Open-Meteo.
- A separate SQLite-backed demonstration containing 40 fictional CO₂ concentration readings.

## Architecture

```mermaid
flowchart LR
    O[ODIAC monthly inventory] --> CSV[Historical CSV]
    CSV --> API[FastAPI backend]
    CSV --> ML[Ridge and Isolation Forest]
    ML --> API
    W[Open-Meteo] --> API
    D[Simulated demo CSV] --> DB[(SQLite)]
    DB --> API
    API --> UI[React and Vite dashboard]
    UI --> GIS[Leaflet and MapLibre GL]
    UI --> S[What-if scenarios and CSV exports]
    MAP[OpenStreetMap and OpenFreeMap] --> GIS
```

| Layer | Technology |
| --- | --- |
| Frontend | React, Vite, JavaScript, CSS |
| Backend | Python, FastAPI, Uvicorn |
| Database | SQLite |
| Machine learning | NumPy, scikit-learn, Ridge regression, Isolation Forest |
| Geographic visualization | Leaflet, MapLibre GL JS |
| Data | ODIAC2025, Open-Meteo, OpenStreetMap, OpenFreeMap |

## Data and evaluation

The historical archive samples grid cells near Gandhipuram, Ukkadam, Peelamedu, Singanallur and RS Puram. Each cell is approximately 1 km in resolution. Values are in tonnes CO₂ per grid cell per month, converted from carbon mass using 44/12.

| Evaluation | Result |
| --- | --- |
| Historical inventory | 24 months, 5 cells, 120 records |
| Held-out forecast benchmark | 15 records, October–December 2024 |
| Ridge regression test MAE | 0.194 t CO₂/cell/month |
| Ridge regression test RMSE | 0.246 t CO₂/cell/month |
| Validation-selected seasonal growth baseline test MAE | 0.245 t CO₂/cell/month |
| Isolation Forest training | 30 year-over-year change examples |
| Controlled anomaly experiment | 15/15 separately injected +20% increases flagged; 0/15 original test records flagged |
| Local automated readiness check | 8 passed, 0 failed (22 Dec 2026) |

The seasonal growth baseline was selected on validation results; Ridge had lower error in the held-out test. The anomaly test uses synthetic perturbations, not independently labelled incidents. The small forecast errors may reflect common inventory modeling assumptions and do not establish accuracy against physical sensors.

## Run locally (Windows)

**Prerequisites:** Python, Node.js, npm, Git, an internet connection and a WebGL-capable browser for the 3D map.

In a CMD window, from the repository root:

```cmd
cd backend
python -m venv .venv
.venv\Scripts\activate
python -m pip install -r requirements.txt
python -m pip install numpy scikit-learn requests
python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Keep this terminal running. Ensure the backend includes the demo CSV, historical emissions CSV, forecast results and hotspot engine. The SQLite demo database is initialized from the demo CSV.

Open a second CMD window at the repository root:

```cmd
cd frontend
npm install
npm run dev -- --port 5173
```

Open http://localhost:5173 in your browser. The API is served at http://127.0.0.1:8000. Interactive API documentation is at http://127.0.0.1:8000/docs.

### Verify the system

With both servers running, open a third CMD window in the repository root and run:

```cmd
python verify_project.py
```

The readiness script checks the frontend HTTP response, local database, demonstration data and hotspot logic, weather API, all historical months, forecasting output and Isolation Forest API. It writes a local verification report.

The 2D map, 3D map, playback, charts, sliders and CSV exports also need manual browser checks. Internet-dependent weather and map services can occasionally be unavailable.

## Scientific boundaries

- ODIAC values are modeled historical fossil-fuel emissions, not live CO₂ concentrations, building-level measurements or a complete Coimbatore emissions inventory.
- Fictional ppm readings and weather-model estimates are presented separately.
- The January 2025 forecast is an unverified extrapolation beyond the historical archive; it is not a current live forecast.
- Hotspot thresholds are relative to the sampled cells, not regulatory or health thresholds.
- Scenario outcomes assume a traffic emission share and proportional reduction, while holding other sources constant. They are illustrative calculations, not verified intervention outcomes.

## Next steps

Expand the inventory to full city coverage, validate against additional independent observations and integrate verified transport-sector data. Improve deployment reliability and broaden evaluation across cities.

## Data sources and attribution

- [ODIAC fossil-fuel CO₂ emissions inventory, ODIAC2025](https://doi.org/10.17595/20170411.001), via the [U.S. Greenhouse Gas Center](https://us-ghg-center.github.io/ghgc-docs/user_data_notebooks/odiac-ffco2-monthgrid-v2025_User_Notebook.html). Sampled five locations, January 2023–December 2024; converted tonnes of carbon to tonnes of CO₂. Retain the source item IDs and URLs in the historical CSV and follow the source dataset's license.
- [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) — map data.
- [OpenFreeMap](https://openfreemap.org/) — vector map tiles and style.
- [Open-Meteo](https://open-meteo.com/) — weather-model estimates.

This project uses AI-assisted development. Third-party data, maps and libraries remain subject to their respective licenses and terms.
