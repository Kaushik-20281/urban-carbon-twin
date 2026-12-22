"""Isolation Forest experiment on ODIAC2025 monthly inventory estimates."""
from pathlib import Path
import csv
import math

DATA = Path(__file__).resolve().with_name("coimbatore_emissions.csv")
AREAS = ["Gandhipuram","Ukkadam","Peelamedu","Singanallur","RS Puram"]
SCORE_MONTHS = [f"2024-{month:02}" for month in range(7,13)]


def analyse_hotspots(month="2024-12", cutoff_percent=20):
    import numpy as np
    from sklearn.ensemble import IsolationForest

    if month not in SCORE_MONTHS or not 1 <= cutoff_percent <= 100:
        raise ValueError("Choose July-December 2024 and cutoff from 1 to 100")
    samples = {}
    with DATA.open(encoding="utf-8-sig",newline="") as file:
        for row in csv.DictReader(file):
            key = (row["area"],row["month"])
            if row["source"] != "ODIAC2025" or key in samples:
                raise ValueError("Unexpected source or duplicate row")
            v = float(row["tonnes_co2_per_cell_month"])
            if not math.isfinite(v) or v <= 0:
                raise ValueError("Positive, finite emissions estimates required")
            samples[key] = {"value":v, "latitude":float(row["latitude"]),
                            "longitude":float(row["longitude"])}
    expected = {(a,f"{y}-{m:02}") for y in (2023,2024)
                for m in range(1,13) for a in AREAS}
    if set(samples) != expected:
        raise ValueError("Expected 120 historical emissions records")

    def feature(area, month, multiplier=1):
        current = samples[area,month]["value"]*multiplier
        prior = samples[area,"2023-"+month[-2:]]["value"]
        return 100*(current/prior-1)

    # Fixed training period before the displayed/test months.
    training = np.array([[feature(a,f"2024-{m:02}")]
                         for m in range(1,7) for a in AREAS])
    model = IsolationForest(n_estimators=128, contamination=0.10,
                            random_state=42, n_jobs=1).fit(training)
    median = float(np.median(training))

    def classify(growth):
        decision = float(model.decision_function([[growth]])[0])
        raw_flag = decision < 0
        # Prevent tiny changes caused by inventory rounding from receiving an alert.
        gap = abs(growth-median)
        return {"yoy_percent":float(growth),"decision_score":decision,
                "training_median_percent":median,"deviation_pp":float(gap),
                "model_flag":bool(raw_flag),
                "anomaly":bool(raw_flag and gap>=5)}

    mean = sum(samples[a,month]["value"] for a in AREAS)/len(AREAS)
    cutoff = mean*(1+cutoff_percent/100)
    locations = []
    for a in AREAS:
        row = samples[a,month]
        locations.append({"area":a,"latitude":row["latitude"],
                          "longitude":row["longitude"],"tonnes_co2":row["value"],
                          "prior_year_tonnes_co2":samples[a,"2023-"+month[-2:]]["value"],
                          "relative_hotspot":bool(row["value"]>=cutoff),
                          **classify(feature(a,month))})
    locations.sort(key=lambda r:r["tonnes_co2"],reverse=True)

    # Separate controlled stress test, not real-world anomaly ground truth.
    original_flags = injected_detected = 0
    for test_month in ["2024-10","2024-11","2024-12"]:
        for a in AREAS:
            original_flags += int(classify(feature(a,test_month))["anomaly"])
            injected_detected += int(classify(feature(a,test_month,1.20))["anomaly"])

    return {
        "source":"ODIAC2025","month":month,
        "unit":"tonnes CO2 per grid cell per month",
        "method":"Isolation Forest on year-over-year percentage change",
        "training_period":"2024-01 to 2024-06","training_samples":30,
        "relative_cutoff_percent":cutoff_percent,"cutoff_tonnes":cutoff,
        "mean_tonnes":mean,"locations":locations,
        "stress_test":{"period":"2024-10 to 2024-12","samples":15,
                       "injected_increase_percent":20,
                       "injected_detected":injected_detected,
                       "original_flagged":original_flags},
        "limitations":"Model flag requires negative Isolation Forest decision score and at least 5 percentage points from the training median. Relative hotspots compare five sampled grid cells. Stress-test increases are synthetic; original records have no independent anomaly labels. Inventory estimates are not street-level measurements."
    }


if __name__ == "__main__":
    import json
    print(json.dumps(analyse_hotspots(),indent=2))
