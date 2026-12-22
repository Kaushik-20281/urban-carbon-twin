"""Urban Carbon Twin: reproducible chronological forecast benchmark.

Source: ODIAC2025 modeled monthly grid-cell emissions. This is a
retrospective experiment on an archive ending December 2024.
"""
import csv
import json
import math
from pathlib import Path

import numpy as np
from sklearn.linear_model import Ridge

DATA = Path(__file__).resolve().with_name("coimbatore_emissions.csv")
MONTHS = [f"{y}-{m:02}" for y in (2023, 2024) for m in range(1, 13)]
AREAS = ["Gandhipuram", "Ukkadam", "Peelamedu", "Singanallur", "RS Puram"]
METHODS = ["Ridge regression", "Previous month", "Same month last year",
           "Seasonal growth baseline"]


def load_series():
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


if __name__ == "__main__":
    result = build_forecast()
    print("Validation-selected method:",result["selected_method"])
    print("Held-out test: October to December 2024")
    for name, values in result["test_metrics"].items():
        print(f"{name:28} MAE {values['mae']:.3f}  RMSE {values['rmse']:.3f}")
    print("Historical extrapolation: January 2025 (unverified)")
    for row in result["projections"]:
        print(f"{row['area']:15} {row['projection']:.2f}")
    output=Path(__file__).resolve().with_name("forecast_results.json")
    output.write_text(json.dumps(result,indent=2),encoding="utf-8")
    print("Saved",output)
