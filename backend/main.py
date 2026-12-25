"""Local demo API. All concentrations are fictional."""
import csv, sqlite3
from contextlib import closing
from fastapi import HTTPException
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="Urban Carbon Twin")
app.add_middleware(CORSMiddleware, allow_origin_regex=r"http://(localhost|127\.0\.0\.1):[0-9]+",
                   allow_methods=["GET"])
hours = list(range(6,21,2))
areas = ["Gandhipuram","Ukkadam","Peelamedu","Singanallur","RS Puram"]

def read_csv():
    with Path(__file__).with_name("demo.csv").open(encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f)
        if next(reader,[]) != ["area"]+[f"{h:02}" for h in hours]:
            raise ValueError("Incorrect hours")
        rows = [[name, list(map(int,values))] for name,*values in reader]
    if [name for name,_ in rows] != areas or any(
        len(v)!=8 or any(x<400 or x>600 for x in v) for _,v in rows):
        raise ValueError("Expected five locations and eight readings from 400 to 600 ppm for this demo chart")
    return rows

DB = Path(__file__).resolve().with_name('carbon_demo.sqlite3')

# UCT_VERCEL_V1: writable, temporary demo storage on serverless instances.
import os as _uct_os
if _uct_os.environ.get('VERCEL') or _uct_os.environ.get('AWS_LAMBDA_FUNCTION_NAME'):
    DB = Path('/tmp/urban_carbon_twin_demo.sqlite3')

def initialise():
    with closing(sqlite3.connect(DB)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("""CREATE TABLE IF NOT EXISTS demo_readings (
            area TEXT NOT NULL,
            hour_ist INTEGER NOT NULL CHECK(hour_ist BETWEEN 6 AND 20 AND hour_ist % 2 = 0),
            ppm INTEGER NOT NULL CHECK(ppm BETWEEN 400 AND 600),
            PRIMARY KEY(area,hour_ist))""")
        if not db.execute("SELECT 1 FROM demo_readings LIMIT 1").fetchone():
            db.executemany("INSERT INTO demo_readings VALUES (?,?,?)",
                           [(name,h,v) for name,series in read_csv()
                            for h,v in zip(hours,series)])

def load():
    with closing(sqlite3.connect(DB)) as db:
        rows = db.execute("SELECT area,hour_ist,ppm FROM demo_readings").fetchall()
    data = {(a,h):v for a,h,v in rows}
    if set(data) != {(a,h) for a in areas for h in hours}:
        raise HTTPException(503,"Demo database is incomplete. Keep a backup and check the readings.")
    return [[a,[data[a,h] for h in hours]] for a in areas]

initialise()

@app.get("/api/database")
def database():
    rows = load()
    return dict(status="ok", storage="SQLite", source="simulated",
                locations=len(rows), samples=sum(len(series) for _,series in rows))

@app.get("/")
@app.get("/api/readings")
def readings():
    rows=load()
    return dict(status="ok", source="simulated", storage="SQLite", samples=40, places=rows)

@app.get("/api/hotspots")
def hotspots(hour:int=18, percent:int=5):
    if hour not in hours or not 1<=percent<=15:
        raise HTTPException(422,"Choose an even hour from 6 to 20 and a percentage from 1 to 15.")
    values={name:v[hours.index(hour)] for name,v in load()}
    total=sum(values.values())
    n=len(values)
    return dict(source="simulated",hour=hour,percent=percent,mean=total/n,
                cutoff=total*(100+percent)/(100*n),
                flagged=[name for name,v in values.items() if v*n*100>=total*(100+percent)])

# Forecast model (Ridge and seasonal baselines)

import json
import math
from pathlib import Path


DATA = Path(__file__).resolve().with_name("coimbatore_emissions.csv")
MONTHS = [f"{y}-{m:02}" for y in (2023, 2024) for m in range(1, 13)]
AREAS = ["Gandhipuram", "Ukkadam", "Peelamedu", "Singanallur", "RS Puram"]
METHODS = ["Ridge regression", "Previous month", "Same month last year",
           "Seasonal growth baseline"]


def load_series():
    import numpy as np
    data = {}
    with DATA.open(encoding="utf-8-sig", newline="") as file:
        for row in csv.DictReader(file):
            key = row["area"], row["month"]
            if row["source"] != "ODIAC2025" or key in data:
                raise ValueError("Unexpected source or duplicate record")
            value = float(row["tonnes_co2_per_cell_month"])
            if not math.isfinite(value) or value <= 0:
                raise ValueError("All emissions values must be positive and finite")
            data[key] = value
    if set(data) != {(a, m) for a in AREAS for m in MONTHS}:
        raise ValueError("Expected 120 records across five grid cells and 24 months")
    return {a: np.array([data[a,m] for m in MONTHS]) for a in AREAS}


def features(y, t):
    # At forecast origin t, all feature indices are strictly earlier than t.
    return [y[t-1] / y[t-13], y[t-2] / y[t-14]]


def fit(series, start, end):
    import numpy as np
    from sklearn.linear_model import Ridge
    X, targets = [], []
    for t in range(start, end):
        for y in series.values():
            X.append(features(y,t))
            targets.append(y[t] / y[t-12])
    # Fixed regularization; not optimized on the held-out months.
    return Ridge(alpha=1.0).fit(np.array(X), np.array(targets))


def predict(model, y, t):
    last_year = float(y[t-12])
    prediction_ratio = float(model.predict([features(y,t)])[0])
    return {
        METHODS[0]: max(0.0, prediction_ratio * last_year),
        METHODS[1]: float(y[t-1]),
        METHODS[2]: last_year,
        METHODS[3]: last_year * float(y[t-1] / y[t-13]),
    }


def evaluate(series, model, start, end):
    import numpy as np
    rows = []
    for t in range(start, end):
        for area, y in series.items():
            rows.append({"month":MONTHS[t], "area":area,
                         "actual":float(y[t]), "predictions":predict(model,y,t)})
    metrics = {}
    for method in METHODS:
        errors = np.array([r["predictions"][method] - r["actual"] for r in rows])
        metrics[method] = {
            "mae": float(np.mean(np.abs(errors))),
            "rmse": float(np.sqrt(np.mean(errors**2))),
        }
    return metrics, rows


def build_forecast():
    series = load_series()
    # Train Mar-Jun 2024 (20 examples); validation Jul-Sep (15 examples).
    # The final test uses Oct-Dec (15 examples) and is not used for selection.
    initial_model = fit(series,14,18)
    validation, _ = evaluate(series,initial_model,18,21)
    selected = min(METHODS,key=lambda method:validation[method]["mae"])

    test_model = fit(series,14,21)
    test, rows = evaluate(series,test_model,21,24)

    # After the evaluation is complete, refit with all available targets.
    archive_model = fit(series,14,24)
    projected = []
    for area,y in series.items():
        candidates = predict(archive_model,y,24)
        projected.append({
            "area":area,
            "december_2024":float(y[-1]),
            "projection":candidates[selected],
            "method_predictions":candidates
        })
    return {
        "source":"ODIAC2025",
        "unit":"tonnes CO2 per grid cell per month",
        "data_type":"modeled historical emissions",
        "model":"Ridge regression with lagged year-over-year ratios",
        "validation_period":"2024-07 to 2024-09",
        "test_period":"2024-10 to 2024-12",
        "test_examples":len(rows),
        "training_examples_before_validation":20,
        "validation_metrics":validation,
        "test_metrics":test,
        "selected_method":selected,
        "test_best_method":min(METHODS,key=lambda m:test[m]["mae"]),
        "test_predictions":rows,
        "projection_month":"2025-01",
        "projections":projected,
        "limitations":"One-month-ahead rolling evaluation using preceding known months. "
          "The five sites share inventory assumptions and are not independent sensor observations. "
          "January 2025 is beyond this archive, not a live forecast or a validated observation."
    }



@app.get("/api/emissions")
def emissions(month: str = "2024-12"):
    path = Path(__file__).with_name("coimbatore_emissions.csv")
    if not path.exists():
        raise HTTPException(503, "coimbatore_emissions.csv is missing")
    with path.open(encoding="utf-8-sig", newline="") as file:
        rows = [{"area": row["area"], "latitude": float(row["latitude"]),
                 "longitude": float(row["longitude"]),
                 "tonnes_co2": float(row["tonnes_co2_per_cell_month"])}
                for row in csv.DictReader(file) if row["month"] == month]
    if len(rows) != 5:
        raise HTTPException(404, "Expected five emissions records for this month")
    return {"source": "ODIAC2025", "type": "modeled fossil-fuel emissions",
            "month": month, "unit": "tonnes CO2 per grid cell per month",
            "locations": sorted(rows, key=lambda row: row["tonnes_co2"], reverse=True)}

@app.get("/api/weather")
def get_weather():
    import json
    from urllib.request import urlopen
    from urllib.parse import urlencode
    params = {"latitude": 11.0168, "longitude": 76.9558,
              "current": "temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,surface_pressure,cloud_cover",
              "timezone": "Asia/Kolkata"}
    try:
        with urlopen("https://api.open-meteo.com/v1/forecast?" + urlencode(params), timeout=15) as response:
            data = json.load(response)
        weather = data["current"]
        return {"status":"success","city":"Coimbatore","source":"Open-Meteo",
                "data_type":"weather_model","time":weather["time"],
                "temperature":weather["temperature_2m"],"humidity":weather["relative_humidity_2m"],
                "wind_speed":weather["wind_speed_10m"],"wind_direction":weather["wind_direction_10m"],
                "pressure":weather["surface_pressure"],"cloud_cover":weather["cloud_cover"],
                "units":data["current_units"]}
    except (OSError, KeyError, ValueError, TypeError) as error:
        raise HTTPException(502,"Unable to retrieve weather data") from error

@app.get("/api/forecast")
def forecast():
    try:
        return build_forecast()
    except ModuleNotFoundError as error:
        raise HTTPException(503, f"Missing Python module: {error.name}. Install scikit-learn in backend .venv.") from error
    except FileNotFoundError as error:
        raise HTTPException(503, "coimbatore_emissions.csv is missing in backend.") from error
    except (ValueError, KeyError) as error:
        raise HTTPException(422, f"Forecast dataset error: {error}") from error

from hotspot_ai import analyse_hotspots

@app.get("/api/hotspot-intelligence")
def hotspot_intelligence(
    month: str = "2024-12",
    cutoff_percent: int = 20
):
    return analyse_hotspots(month, cutoff_percent)
    

# Historical archive: one browser request instead of 24, cached per worker.
from functools import lru_cache as _uct_cache

@_uct_cache(maxsize=1)
def _uct_historical_archive():
    months = [f"{y}-{m:02}" for y in (2023, 2024) for m in range(1, 13)]
    records = [emissions(month=m) for m in months]
    return {"source": "ODIAC2025", "months": records}

@app.get("/api/emissions-history")
def uct_emissions_history():
    return _uct_historical_archive()


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app,host="127.0.0.1",port=8000)
