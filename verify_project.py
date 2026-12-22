"""Smoke-test the locally running Urban Carbon Twin project."""
import json
import math
from pathlib import Path
from datetime import datetime
from urllib.request import urlopen

BASE = "http://127.0.0.1:8000"
lines = []
passed = failed = 0

def emit(message):
    print(message, flush=True)
    lines.append(message)

def get(path):
    with urlopen(BASE+path, timeout=30) as res:
        return json.load(res)

def test(name, check):
    global passed, failed
    try:
        check()
        passed += 1
        emit("[PASS] "+name)
    except Exception as error:
        failed += 1
        emit("[FAIL] "+name+" - "+(str(error) or type(error).__name__))

def frontend():
    with urlopen("http://localhost:5173/",timeout=10) as response:
        assert response.status==200, "Frontend not responding on port 5173"

def db():
    data=get("/api/database")
    assert data.get("storage")=="SQLite" and data.get("samples")==40, "SQLite demo records missing"

def readings():
    data=get("/api/readings")
    assert data.get("source")=="simulated" and len(data.get("places",[]))==5
    assert sum(len(r[1]) for r in data["places"])==40

def demo_hotspot():
    data=get("/api/hotspots?hour=18&percent=5")
    assert math.isclose(data["mean"],530) and math.isclose(data["cutoff"],556.5)
    assert data["flagged"]==["Gandhipuram"]

def current_weather():
    data=get("/api/weather")
    assert data.get("status")=="success" and data.get("time"), "Weather service did not return a valid result"
    assert isinstance(data.get("temperature"),(float,int))

def historical():
    amounts=[]
    for year in (2023,2024):
        for month in range(1,13):
            key=f"{year}-{month:02}"
            d=get("/api/emissions?month="+key)
            assert d["source"]=="ODIAC2025" and d["month"]==key and len(d["locations"])==5,key
            amounts.extend(float(r["tonnes_co2"]) for r in d["locations"])
    assert len(amounts)==120 and all(math.isfinite(v) and v>=0 for v in amounts)

def forecast():
    d=get("/api/forecast")
    assert d["source"]=="ODIAC2025" and d["projection_month"]=="2025-01"
    assert len(d["projections"])==5 and len(d["test_predictions"])==15
    assert d["selected_method"] in d["test_metrics"]
    for method,metrics in d["test_metrics"].items():
        errors=[abs(p["predictions"][method]-p["actual"]) for p in d["test_predictions"]]
        assert math.isclose(sum(errors)/len(errors),metrics["mae"],rel_tol=1e-6,abs_tol=1e-8)

def ml_hotspot():
    d=get("/api/hotspot-intelligence?month=2024-12&cutoff_percent=20")
    assert d["source"]=="ODIAC2025" and len(d["locations"])==5
    assert d["training_samples"]==30 and d["stress_test"]["samples"]==15
    assert [r["area"] for r in d["locations"] if r["relative_hotspot"]]==["Gandhipuram"]

if __name__=="__main__":
    emit("URBAN CARBON TWIN - LOCAL READINESS CHECK")
    emit(datetime.now().isoformat(timespec="seconds"))
    for name,check in [
        ("React development server",frontend),("SQLite archive",db),
        ("Simulated concentration samples",readings),("Demonstration hotspot logic",demo_hotspot),
        ("Current weather model API",current_weather),("24 months / 120 ODIAC estimates",historical),
        ("Forecast model and MAE calculation",forecast),("Isolation Forest hotspot analysis",ml_hotspot)]:
        test(name,check)
    emit(f"RESULT: {passed} passed, {failed} failed")
    emit("Manual browser checks still required: 2D map, 3D map, month playback, charts, scenario sliders and CSV exports.")
    report=Path(__file__).resolve().with_name("verification_report.txt")
    report.write_text("\n".join(lines)+"\n",encoding="utf-8")
    print("Saved:",report)
    raise SystemExit(1 if failed else 0)
