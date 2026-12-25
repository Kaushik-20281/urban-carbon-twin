import { useState, useRef, useEffect } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'maplibre-gl/dist/maplibre-gl.css'

// UCT_VERCEL_V1: production uses same-origin routing.
const UCT_API_BASE = import.meta.env.DEV ? 'http://127.0.0.1:8000' : ''

// Approximate neighbourhood reference points, not instrument positions.
const pointsByName = {
  Gandhipuram: [11.021,76.9663],
  Ukkadam: [10.9859,76.9654],
  Peelamedu: [11.0266,77.0212],
  Singanallur: [11.0042,77.0243],
  'RS Puram': [11.0047,76.9463]
}
const bounds = Object.values(pointsByName)
function classify(value, mean, percent) {
  if (value * 100 >= mean * (100 + percent) - 1e-8) return 'Hotspot'
  return value > mean ? 'Above' : 'Baseline'
}

function exportReport(percent,places) {
  const rows = ['source,time_IST,area,co2_ppm,mean_ppm,delta_ppm,threshold_percent,cutoff_ppm,category']
  hours.forEach((hour,i)=>{
    const mean = places.reduce((sum,[,values])=>sum+values[i],0)/places.length
    places.forEach(([area,values])=>{
      const v=values[i]
      rows.push(['Simulated',hour+':00',area,v,mean.toFixed(1),(v-mean).toFixed(1),
        percent,(mean*(1+percent/100)).toFixed(3),classify(v,mean,percent)].join(','))
    })
  })
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([rows.join('\r\n')],{type:'text/csv;charset=utf-8'}))
  link.download='Coimbatore-simulated-'+percent+'percent.csv'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}

function CityMap({places,selected, select, time, mean, percent, setPercent}) {
  const cutoff=mean*(1+percent/100)
  const flagged=places.filter(([,values])=>classify(values[time],mean,percent)==='Hotspot')
  const category=classify(places[selected][1][time],mean,percent)
  const container = useRef(null)
  const mapRef = useRef(null)
  const [offline, setOffline] = useState(false)

  useEffect(() => {
    const map = L.map(container.current, {scrollWheelZoom:false,zoomSnap:0.25})
    mapRef.current = map
    const fit = () => map.fitBounds(bounds,{padding:[46,44],animate:false})
    fit()
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19, attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    })
    tiles.on('tileerror',()=>setOffline(true))
    tiles.addTo(map)
    const observer = new ResizeObserver(()=>{map.invalidateSize();fit()})
    observer.observe(container.current)
    return () => {
      observer.disconnect()
      tiles.off('tileerror')
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const group = L.layerGroup().addTo(map)
    places.forEach(([area, readings], id) => {
      const value = readings[time]
      const status = classify(value,mean,percent)
      const active = id === selected
      const marker = L.marker(pointsByName[area],{
        icon:L.divIcon({className:'reading '+status+(active?' chosen':''),html:String(value),iconSize:[44,32]}),
        title:area+' · '+value+' ppm · '+status,zIndexOffset:active?500:0
      }).addTo(group)
      marker.bindTooltip(area+' · '+value+' ppm · '+status,{direction:'top',offset:[0,-14]})
      marker.on('click',()=>select(id))
      marker.getElement().setAttribute('aria-label',area+' '+value+' ppm '+status)
      if(active) map.panInside(marker.getLatLng(),{padding:[32,32],animate:false})
    })
    return () => group.remove()
  },[selected,select,time,mean,percent,places])

  return <section className="geo">
    <div className="row maptop"><h2>Neighbourhood map</h2>
      <button className="link" onClick={()=>mapRef.current.fitBounds(bounds,{padding:[46,44]})}>Show all areas</button></div>
    <div ref={container} className="citymap" role="region" aria-label="Coimbatore sample locations"/>
    <div className="key">
      <span className="Hotspot">Hotspot</span><span className="Above">Above average</span>
      <span className="Baseline">At or below average</span>
    </div>
    <div className="setting">
      <label>Hotspot threshold <b>+{percent}%</b>
        <input type="range" min="1" max="15" value={percent} onChange={e=>setPercent(Number(e.target.value))}/>
      </label>
      <div aria-live="polite"><b>{flagged.length} of 5 flagged</b> at {Number(cutoff.toFixed(3))} ppm or higher<br/>
      {places[selected][0]} · {category==='Above'?'Above average':category==='Baseline'?'At or below average':category}</div>
    </div>
    {offline && <p>Some map tiles failed to load. Check your connection and refresh. The location list still works.</p>}
  </section>
}

// Fictional concentrations in ppm, sampled every two hours from 06:00 to 20:00.
const demo = [
  ['Gandhipuram', [449,508,548,520,498,532,582,545]],
  ['Ukkadam', [436,467,513,485,469,510,554,503]],
  ['Peelamedu', [438,451,471,479,453,475,509,481]],
  ['Singanallur', [442,475,498,475,460,490,528,490]],
  ['RS Puram', [429,440,461,452,445,458,477,450]]
]
const hours = ['06','08','10','12','14','16','18','20']

function WeatherPanel() {
  const [weather, setWeather] = useState(null)
  const [message, setMessage] = useState('Loading current weather…')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const timeout = setTimeout(() => controller.abort(), 22000)
    setWeather(null)
    setMessage('Loading current weather…')

    async function loadWeather() {
      try {
        let data
        try {
          const url = 'https://api.open-meteo.com/v1/forecast?latitude=11.0168&longitude=76.9558&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,surface_pressure,cloud_cover&timezone=Asia%2FKolkata&wind_speed_unit=kmh'
          const direct = await fetch(url, {signal: AbortSignal.any([controller.signal, AbortSignal.timeout(9000)])})
          if (!direct.ok) throw Error('Weather service unavailable')
          const result = await direct.json()
          const c = result.current
          if (!c?.time || !Number.isFinite(c.temperature_2m)) throw Error('Invalid weather data')
          data = {status:'success', source:'Open-Meteo', time:c.time,
            temperature:c.temperature_2m, humidity:c.relative_humidity_2m,
            wind_speed:c.wind_speed_10m, wind_direction:c.wind_direction_10m,
            pressure:c.surface_pressure, cloud_cover:c.cloud_cover}
        } catch {
          if (controller.signal.aborted) return
          const response = await fetch(UCT_API_BASE + '/api/weather', {signal:controller.signal,cache:'no-store'})
          if (!response.ok) throw Error('Weather service unavailable')
          data = await response.json()
        }
        if (data.status !== 'success' || !data.time) throw Error('Invalid weather response')
        if (active) {setWeather(data);setMessage('')}
      } catch {
        if (active) setMessage('Weather unavailable. The weather provider or connection may be temporarily unavailable. Try Refresh weather.')
      } finally {
        clearTimeout(timeout)
      }
    }

    loadWeather()
    return () => {
      active = false
      clearTimeout(timeout)
      controller.abort()
    }
  }, [refresh])

  const metrics = [
    ['Temperature', 'temperature', '°C'],
    ['Humidity', 'humidity', '%'],
    ['Wind speed', 'wind_speed', 'km/h'],
    ['Wind direction', 'wind_direction', '°'],
    ['Pressure', 'pressure', 'hPa'],
    ['Cloud cover', 'cloud_cover', '%']
  ]

  return (
    <section style={{borderBottom:'1px solid #c7cec5', padding:'20px 0'}}>
      <div className="row">
        <div>
          <h2>Current weather</h2>
          <small>COIMBATORE · OPEN-METEO</small>
        </div>
        <button className="link" onClick={() => setRefresh(n => n + 1)}>
          Refresh weather
        </button>
      </div>
      {weather ? (
        <>
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(145px,1fr))',gap:16,margin:'18px 0'}}>
            {metrics.map(([label,key,unit]) => (
              <div key={key}>
                <span style={{fontSize:13,color:'#52635a'}}>{label}</span>
                <div style={{fontSize:23,fontWeight:600}}>
                  {Number.isFinite(weather[key]) ? weather[key] + ' ' + unit : 'Unavailable'}
                </div>
              </div>
            ))}
          </div>
          <p style={{fontSize:13,color:'#52635a'}}>
            Weather model time: {weather.time.replace('T',' ')} IST · Model estimates, separate from simulated CO₂.
          </p>
        </>
      ) : <p role="status" style={{padding:'15px 0'}}>{message}</p>}
    </section>
  )
}

const months = [2023,2024].flatMap(year =>
  Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0')))
const formatTonnes = n => n.toLocaleString('en-IN',{maximumFractionDigits:1})
function gridBounds(lat,lon) {
  const d=1/120
  const west=-180+Math.floor((lon+180)/d)*d
  const north=90-Math.floor((90-lat)/d)*d
  return [[north-d,west],[north,west+d]]
}
function emissionColor(value,max) {
  const ratio=max>0?value/max:0
  return ratio>=.75?'#ad3622':ratio>=.5?'#ca7828':ratio>=.25?'#b2a252':'#579b82'
}

function HistoricalMap({rows,selected,setSelected,max}) {
  const ref=useRef(null), mapRef=useRef(null)
  const [offline,setOffline]=useState(false)
  useEffect(()=>{
    const map=L.map(ref.current,{scrollWheelZoom:false})
    mapRef.current=map
    map.fitBounds(bounds,{padding:[38,38]})
    const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'})
    tiles.on('tileerror',()=>setOffline(true))
    tiles.addTo(map)
    const observer=new ResizeObserver(()=>map.invalidateSize())
    observer.observe(ref.current)
    return ()=>{observer.disconnect();map.remove()}
  },[])
  useEffect(()=>{
    const group=L.layerGroup().addTo(mapRef.current)
    rows.forEach(row=>{
      const chosen=row.area===selected
      const color=emissionColor(row.tonnes_co2,max)
      L.rectangle(gridBounds(row.latitude,row.longitude),{
        color:chosen?'#182d26':color,weight:chosen?3:1.5,fillColor:color,fillOpacity:.72
      }).addTo(group).bindTooltip(row.area+' · '+formatTonnes(row.tonnes_co2)+' t CO₂/cell/month')
        .on('click',()=>setSelected(row.area))
      L.marker([row.latitude,row.longitude],{
        icon:L.divIcon({className:'emissionPin',html:String(Math.round(row.tonnes_co2)),iconSize:[54,26]}),
        title:row.area+' '+formatTonnes(row.tonnes_co2)+' tonnes CO₂'
      }).addTo(group).on('click',()=>setSelected(row.area))
    })
    return ()=>group.remove()
  },[rows,selected,setSelected,max])
  return <>
    <div className="citymap" ref={ref} role="region" aria-label="Map of five ODIAC emissions grid cells"/>
    <div className="key emissionLegend">{[0,.25,.5,.75].map((f,i)=><span key={f} style={{display:'inline-flex',gap:5,alignItems:'center'}}><i style={{width:12,height:12,background:emissionColor(f,1)}}/> {formatTonnes(max*f)}–{formatTonnes(max*(i+1)/4)} t</span>)}</div>
    <p className="sourceNote">Fixed colour scale across 24 months. Each square represents one roughly 1 km grid cell. Unsampled cells are left uncoloured.</p>
    {offline&&<p>Street map tiles unavailable. Emissions grid cells and rankings remain available.</p>}
  </>
}

function HistoricalEmissions(){
  const [month,setMonth]=useState('2024-12')
  const [selected,setSelected]=useState('Gandhipuram')
  const [data,setData]=useState(null)
  const [status,setStatus]=useState('Loading ODIAC history…')
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    let active=true
    setData(null)
    setStatus('Loading ODIAC history…')
    const timer=setTimeout(()=>controller.abort(),20000)
    async function load(){
      try{
        const records={}
        const response = await fetch(UCT_API_BASE + '/api/emissions-history',{signal:controller.signal})
        if (!response.ok) throw Error('Historical archive unavailable')
        const archive = await response.json()
        if (archive.source!=='ODIAC2025'||!Array.isArray(archive.months)||archive.months.length!==months.length) throw Error('Invalid archive')
        for (const m of months) {
          const matches=archive.months.filter(row=>row.month===m)
          if(matches.length!==1) throw Error('Missing or duplicate month')
          const d=matches[0]
          if(d.source!=='ODIAC2025'||!Array.isArray(d.locations)||d.locations.length!==5||
             new Set(d.locations.map(a=>a.area)).size!==5||
             d.locations.some(a=>!pointsByName[a.area]||!Number.isFinite(a.latitude)||!Number.isFinite(a.longitude)||!Number.isFinite(a.tonnes_co2)||a.tonnes_co2<0))throw Error('Invalid emissions data')
          records[m]=d.locations
        }
        if(active){setData(records);setStatus('120 emissions estimates loaded')}
      }catch{
        controller.abort()
        if(active)setStatus('Historical data unavailable. Check /api/emissions and coimbatore_emissions.csv in the backend.')
      }finally{clearTimeout(timer)}
    }
    load()
    return ()=>{active=false;clearTimeout(timer);controller.abort()}
  },[retry])
  const rows=data?[...data[month]].sort((a,b)=>b.tonnes_co2-a.tonnes_co2):[]
  const max=data?Math.max(1,...Object.values(data).flatMap(a=>a.map(r=>r.tonnes_co2))):1
  const series=data?months.map(m=>data[m].find(r=>r.area===selected).tonnes_co2):[]
  const current=rows.find(r=>r.area===selected)
  return <section>
    <div className="row intro"><div><small>HISTORICAL FOSSIL-FUEL EMISSIONS</small><h1>Coimbatore</h1></div>
      <label>Month &nbsp;<select value={month} onChange={e=>setMonth(e.target.value)}>{months.map(m=><option key={m}>{m}</option>)}</select></label></div>
    {!data?<div className="historyStatus" role="status">{status} <button className="link" onClick={()=>setRetry(n=>n+1)}>Retry</button></div>:<>
      <div className="stats">
        <div>Five sampled cells · average<strong>{formatTonnes(rows.reduce((s,r)=>s+r.tonnes_co2,0)/5)} <em>t CO₂</em></strong></div>
        <div>Highest · {rows[0].area}<strong>{formatTonnes(rows[0].tonnes_co2)} <em>t CO₂</em></strong></div>
        <div>Lowest · {rows[4].area}<strong>{formatTonnes(rows[4].tonnes_co2)} <em>t CO₂</em></strong></div>
      </div>
      <div className="layout"><section><div className="row maptop"><h2>Emissions by grid cell</h2><span>{month} · tonnes CO₂</span></div>
        <HistoricalMap rows={rows} max={max} selected={selected} setSelected={setSelected}/>
      </section><aside>
        <div className="row maptop"><h2>Ranked locations</h2><span>t CO₂ / cell</span></div>
        {rows.map((r,i)=><button key={r.area} className="place" aria-pressed={r.area===selected} onClick={()=>setSelected(r.area)}>
          <span>0{i+1}</span>{r.area}<b style={{color:emissionColor(r.tonnes_co2,max)}}>{formatTonnes(r.tonnes_co2)}</b></button>)}
        <div className="trend"><small>24-MONTH TREND</small><h2>{selected}</h2>
          <p>{month} · <b>{formatTonnes(current.tonnes_co2)} t CO₂/cell</b></p>
          <svg viewBox="0 0 350 135" role="img" aria-label={selected+' monthly emissions: '+series.map((v,i)=>months[i]+' '+Math.round(v)+' tonnes').join(', ')}>
            {[0,.5,1].map(f=><g key={f}><path d={'M42 '+(106-90*f)+'H342'} stroke="#cbd4cd"/><text x="0" y={110-90*f} style={{fontSize:10}}>{Math.round(max*f)}</text></g>)}
            <polyline fill="none" stroke="#16644f" strokeWidth="2.5" points={series.map((v,i)=>(42+i*300/23)+','+(106-90*v/max)).join(' ')}/>
            <circle cx={42+months.indexOf(month)*300/23} cy={106-90*current.tonnes_co2/max} r="4" fill="#ad3622"/>
            <text x="42" y="126" style={{fontSize:11}}>Jan 2023</text><text x="342" y="126" textAnchor="end" style={{fontSize:11}}>Dec 2024</text>
          </svg>
        </div>
      </aside></div>
    </>}
    <footer><b role="status">{status}</b><p>Source: <a href="https://doi.org/10.17595/20170411.001" target="_blank" rel="noreferrer">ODIAC2025</a> (NIES, CC BY 4.0), U.S. GHG Center. Model-estimated monthly fossil-fuel CO₂ emissions; carbon mass converted to CO₂ mass using 44/12. Values describe sampled grid cells, not entire neighbourhoods, city totals, ground-level ppm or live sensor readings.</p></footer>
  </section>
}

function ForecastPanel(){
  const [data,setData]=useState(null), [method,setMethod]=useState('')
  const [area,setArea]=useState('Gandhipuram')
  const [message,setMessage]=useState('Training and evaluating models…')
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    let active=true
    const controller=new AbortController()
    const timer=setTimeout(()=>controller.abort(),30000)
    setData(null)
    setMessage('Training and evaluating models…')
    async function load(){
      try{
        const response=await fetch(UCT_API_BASE + '/api/forecast',{signal:controller.signal,cache:'no-store'})
        if(!response.ok) throw Error('Forecast API unavailable')
        const d=await response.json()
        const methods=Object.keys(d.test_metrics||{})
        const validMetric=v=>Number.isFinite(v)&&v>=0
        if(d.source!=='ODIAC2025'||d.projection_month!=='2025-01'||
          !methods.includes(d.selected_method)||methods.length!==4||
          !methods.every(m=>validMetric(d.test_metrics[m].mae)&&validMetric(d.test_metrics[m].rmse)&&validMetric(d.validation_metrics?.[m]?.mae))||
          !Array.isArray(d.projections)||d.projections.length!==5||new Set(d.projections.map(r=>r.area)).size!==5||
          d.projections.some(r=>!pointsByName[r.area]||!validMetric(r.december_2024)||!methods.every(m=>validMetric(r.method_predictions?.[m])))||
          !Array.isArray(d.test_predictions)||d.test_predictions.length!==15||
          d.test_predictions.some(r=>!pointsByName[r.area]||!validMetric(r.actual)||!methods.every(m=>validMetric(r.predictions?.[m])))||
          Object.keys(pointsByName).some(a=>['2024-10','2024-11','2024-12'].some(m=>d.test_predictions.filter(r=>r.area===a&&r.month===m).length!==1)))throw Error('Incomplete forecast response')
        if(active){setMethod(d.selected_method);setData(d)}
      }catch{
        if(active)setMessage('Forecast unavailable. Start Python and check the /api/forecast endpoint.')
      }finally{clearTimeout(timer)}
    }
    load()
    return()=>{active=false;clearTimeout(timer);controller.abort()}
  },[retry])
  const methods=data?Object.keys(data.test_metrics):[]
  const projections=data?[...data.projections].sort((a,b)=>b.method_predictions[method]-a.method_predictions[method]):[]
  const comparison=data?data.test_predictions.filter(r=>r.area===area).sort((a,b)=>a.month.localeCompare(b.month)):[]
  const metrics=data?.test_metrics[method]
  const projection=projections.find(r=>r.area===area)
  const max=Math.max(1,...comparison.flatMap(r=>[r.actual,r.predictions[method]]))
  return <section>
    <div className="row intro"><div><small>MODEL EVALUATION</small><h1>Forecast lab</h1></div>
      <button className="link" onClick={()=>setRetry(n=>n+1)}>Run evaluation again</button></div>
    {!data?<div className="historyStatus" role="status">{message}</div>:<>
      <p className="sourceNote">ODIAC2025 archive through December 2024. Rolling one-month-ahead test, October–December 2024. All errors in tonnes CO₂ per sampled cell per month.</p>
      <div className="row forecastControls">
        <label>Method &nbsp;<select value={method} onChange={e=>setMethod(e.target.value)}>{methods.map(m=><option key={m}>{m}</option>)}</select></label>
        <span>Validation selected: <b>{data.selected_method}</b></span>
      </div>
      <div className="stats"><div>Test MAE<strong>{metrics.mae.toFixed(3)} <em>t CO₂</em></strong></div>
        <div>Test RMSE<strong>{metrics.rmse.toFixed(3)} <em>t CO₂</em></strong></div><div>Held-out examples<strong>{data.test_examples}</strong></div></div>
      <div className="layout">
        <section><div className="row maptop"><h2>Model comparison</h2><span>Lower error is better</span></div>
          <div className="forecastTable"><table><thead><tr><th>Method</th><th>Validation MAE</th><th>Test MAE</th><th>Test RMSE</th></tr></thead>
          <tbody>{methods.map(m=><tr key={m} className={m===method?'activeMethod':''}><th><button onClick={()=>setMethod(m)}>{m}</button></th><td>{data.validation_metrics[m].mae.toFixed(3)}</td><td>{data.test_metrics[m].mae.toFixed(3)}</td><td>{data.test_metrics[m].rmse.toFixed(3)}</td></tr>)}</tbody></table></div>
          <div className="forecastNote">The choice of method was made using validation data. Best held-out test MAE: <b>{data.test_best_method}</b>.</div>
          <div className="row maptop"><h2>Observed inventory vs prediction</h2><select aria-label="Select area" value={area} onChange={e=>setArea(e.target.value)}>{projections.map(r=><option key={r.area}>{r.area}</option>)}</select></div>
          <div className="forecastLegend"><span>● ODIAC archive estimate</span><span>● Model prediction</span></div>
          <div className="comparisonChart" role="img" aria-label={area+' October to December comparison'}>
            {comparison.map(r=><div key={r.month} className="compareMonth"><b>{r.month}</b>
              <div><span style={{width:(r.actual/max*75)+'%',background:'#1e6650'}}/><small>{formatTonnes(r.actual)}</small></div>
              <div><span style={{width:(r.predictions[method]/max*75)+'%',background:'#c57735'}}/><small>{formatTonnes(r.predictions[method])}</small></div>
              <small>Absolute error: {Math.abs(r.actual-r.predictions[method]).toFixed(3)} t CO₂</small>
            </div>)}
          </div>
        </section>
        <aside><div className="row maptop"><h2>January 2025</h2><span>Unverified projection</span></div>
          {projections.map((r,i)=><button key={r.area} className="place" aria-pressed={r.area===area} onClick={()=>setArea(r.area)}>
            <span>{i+1}</span>{r.area}<b>{formatTonnes(r.method_predictions[method])}</b></button>)}
          <div className="forecastNote"><small>{area.toUpperCase()}</small>
            <h2>{formatTonnes(projection.method_predictions[method])} t CO₂</h2>
            <p>December 2024 estimate: {formatTonnes(projection.december_2024)} t CO₂/cell.</p>
            <p>January 2025 is a historical extrapolation beyond the dataset. It has no verified target value in this archive.</p>
          </div>
        </aside>
      </div>
      <footer><b>Evaluation boundaries</b><p>{data.limitations}</p><p>Very small errors may reflect shared inventory modeling assumptions. The experiment does not establish accuracy against independent physical sensors.</p></footer>
    </>}
  </section>
}

function makeEmissionFeatures(rows){
  return {type:'FeatureCollection',features:rows.map(r=>{
    const [[south,west],[north,east]]=gridBounds(r.latitude,r.longitude)
    return {type:'Feature',properties:{area:r.area,tonnes:r.tonnes_co2,height:r.tonnes_co2*.12},
      geometry:{type:'Polygon',coordinates:[[[west,south],[east,south],[east,north],[west,north],[west,south]]]}}
  })}
}

function TwinScene({rows,selected,setSelected,view}){
  const container=useRef(null), mapRef=useRef(null), libRef=useRef(null)
  const [ready,setReady]=useState(false),[message,setMessage]=useState('Loading 3D map…')
  useEffect(()=>{
    let active=true, map=null, observer=null, timeout=null
    setReady(false)
    async function init(){
      try{
        const module=await import('maplibre-gl')
        const lib=module.default||module
        libRef.current=lib
        if(!active) return
        map=new lib.Map({
          container:container.current,
          style:'https://tiles.openfreemap.org/styles/bright',
          center:[76.9663,11.021],zoom:15.7,pitch:58,bearing:-34,maxPitch:75,
          attributionControl:true
        })
        mapRef.current=map
        map.addControl(new lib.NavigationControl({visualizePitch:true}),'top-right')
        timeout=setTimeout(()=>{if(active)setMessage('Map is taking longer than expected. Check internet access or WebGL support.')},25000)
        map.on('error',()=>{if(active)setMessage('Some map resources are unavailable. Check your internet connection.')})
        map.on('load',()=>{
          if(!active)return
          try{
            const labelLayer=map.getStyle().layers.find(layer=>layer.type==='symbol')?.id
            const insert=layer=>map.addLayer(layer,labelLayer)
            const color=['step',['get','tonnes'],'#43846c',1000,'#bf872e',2000,'#b43e29']
            map.addSource('uct-cells',{type:'geojson',data:makeEmissionFeatures([])})
            insert({id:'uct-ground',type:'fill',source:'uct-cells',
              paint:{'fill-color':color,'fill-opacity':.19}})
            insert({id:'uct-outline',type:'line',source:'uct-cells',
              paint:{'line-color':color,'line-width':2.5}})
            if(map.getSource('openmaptiles')){
              insert({id:'uct-buildings',type:'fill-extrusion',source:'openmaptiles','source-layer':'building',minzoom:13,
                filter:['!=',['get','hide_3d'],true],
                layout:{visibility:'none'},
                paint:{'fill-extrusion-color':['interpolate',['linear'],['coalesce',['get','render_height'],0],0,'#dddacb',30,'#b6bbaa',90,'#81978d',200,'#526d65'],
                  'fill-extrusion-height':['coalesce',['get','render_height'],0],
                  'fill-extrusion-base':['coalesce',['get','render_min_height'],0],
                  'fill-extrusion-opacity':1,'fill-extrusion-vertical-gradient':true}})
            }
            insert({id:'uct-columns',type:'fill-extrusion',source:'uct-cells',
              paint:{
                'fill-extrusion-height':['get','height'],
                'fill-extrusion-color':['step',['get','tonnes'],'#43846c',1000,'#bf872e',2000,'#b43e29'],
                'fill-extrusion-opacity':.74,
                'fill-extrusion-base':0
              }})
            map.on('click','uct-columns',e=>{const name=e.features?.[0]?.properties?.area;if(name)setSelected(name)})
            map.on('click','uct-ground',e=>{const name=e.features?.[0]?.properties?.area;if(name)setSelected(name)})
            map.on('mouseenter','uct-columns',()=>{map.getCanvas().style.cursor='pointer'})
            map.on('mouseleave','uct-columns',()=>{map.getCanvas().style.cursor=''})
            clearTimeout(timeout);setMessage('');setReady(true)
          }catch{clearTimeout(timeout);setMessage('3D layers unavailable. The rankings remain accessible.')}
        })
        observer=new ResizeObserver(()=>map.resize())
        observer.observe(container.current)
      }catch{if(active)setMessage('3D rendering unavailable. Enable browser hardware acceleration and check MapLibre installation.')}
    }
    init()
    return()=>{active=false;clearTimeout(timeout);observer?.disconnect();map?.remove();mapRef.current=null}
  },[setSelected])
  useEffect(()=>{
    if(ready) mapRef.current?.getSource('uct-cells')?.setData(makeEmissionFeatures(rows))
  },[rows,ready])
  useEffect(()=>{
    if(!ready)return
    const lib=libRef.current,map=mapRef.current
    const markers=rows.map(r=>{
      const element=document.createElement('button')
      element.type='button'
      element.className='cityLabel'+(r.area===selected?' selectedCity':'')
      element.setAttribute('aria-label',r.area+' '+formatTonnes(r.tonnes_co2)+' tonnes per grid cell')
      const name=document.createElement('span');name.textContent=r.area
      const value=document.createElement('b');value.textContent=formatTonnes(r.tonnes_co2)+' t'
      element.append(name,value)
      element.addEventListener('click',e=>{e.stopPropagation();setSelected(r.area)})
      return new lib.Marker({element,anchor:'bottom'}).setLngLat([r.longitude,r.latitude]).addTo(map)
    })
    return()=>markers.forEach(marker=>marker.remove())
  },[rows,selected,ready,setSelected])
  useEffect(()=>{
    if(!ready)return
    const map=mapRef.current
    map.setLayoutProperty('uct-columns','visibility',view==='emissions'?'visible':'none')
    if(map.getLayer('uct-buildings'))map.setLayoutProperty('uct-buildings','visibility',view==='buildings'?'visible':'none')
    if(view==='buildings'){
      const [lat,lon]=pointsByName[selected]
      map.flyTo({center:[lon,lat],zoom:15.8,pitch:58,bearing:-34,duration:950})
    }
  },[view,selected,ready])
  useEffect(()=>{
    if(ready&&view==='emissions')mapRef.current?.easeTo({center:[76.985,11.011],zoom:11.8,pitch:50,bearing:-25,duration:700})
  },[view,ready])
  return <>
    <div className="twinScene" ref={container} role="region" aria-label="Interactive 3D Coimbatore map"/>
    {message&&<p role="status" className="sourceNote" style={{marginTop:8}}>{message}</p>}
    {ready&&<button className="link" onClick={()=>mapRef.current.easeTo({center:[76.985,11.011],zoom:11.7,pitch:48,bearing:-25,duration:500})}>Reset city overview</button>}
  </>
}

function DigitalTwin(){
  const [month,setMonth]=useState('2024-12')
  const [selected,setSelected]=useState('Gandhipuram')
  const [view,setView]=useState('buildings')
  const [playing,setPlaying]=useState(false)
  useEffect(()=>{
    if(!playing)return
    const timer=setInterval(()=>setMonth(m=>months[(months.indexOf(m)+1)%months.length]),2400)
    return()=>clearInterval(timer)
  },[playing])
  const [rows,setRows]=useState([])
  const [status,setStatus]=useState('')
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    let active=true
    const controller=new AbortController()
    const timer=setTimeout(()=>controller.abort(),15000)
    setRows([]);setStatus('Loading emissions…')
    async function load(){
      try{
        const response=await fetch(UCT_API_BASE + '/api/emissions?month='+month,{signal:controller.signal})
        if(!response.ok)throw Error()
        const d=await response.json()
        if(d.month!==month||d.source!=='ODIAC2025'||!Array.isArray(d.locations)||d.locations.length!==5||
          new Set(d.locations.map(r=>r.area)).size!==5||
          d.locations.some(r=>!pointsByName[r.area]||!Number.isFinite(r.latitude)||!Number.isFinite(r.longitude)||!Number.isFinite(r.tonnes_co2)||r.tonnes_co2<0))throw Error()
        if(active){setRows([...d.locations].sort((a,b)=>b.tonnes_co2-a.tonnes_co2));setStatus('')}
      }catch{if(active)setStatus('Emissions API unavailable. Start the Python backend and check your CSV.')}
      finally{clearTimeout(timer)}
    }
    load()
    return()=>{active=false;clearTimeout(timer);controller.abort()}
  },[month,retry])
  const current=rows.find(r=>r.area===selected)
  return <section>
    <div className="row intro"><div><small>SPATIAL EMISSIONS MODEL</small><h1>Explore Coimbatore</h1></div>
      <label>Month &nbsp;<select value={month} onChange={e=>setMonth(e.target.value)}>{months.map(m=><option key={m}>{m}</option>)}</select></label></div>
    <div className="row twinControls">
      <div className="twinSwitch"><button aria-pressed={view==='buildings'} onClick={()=>setView('buildings')}>City model</button><button aria-pressed={view==='emissions'} onClick={()=>setView('emissions')}>Emissions columns</button></div>
      <button className="export" onClick={()=>setPlaying(v=>!v)}>{playing?'❚❚ Pause history':'▶ Play history'}</button>
      <span>Drag to pan · Right-drag to rotate · Scroll to zoom</span>
    </div>
    <div className="layout improvedTwin">
      <section>
        <TwinScene rows={rows} selected={selected} setSelected={setSelected} view={view}/>
        {view==='emissions'?<>
          <div className="key emissionLegend"><span><i style={{background:'#43846c'}}/>Below 1,000 t</span><span><i style={{background:'#bf872e'}}/>1,000–1,999 t</span><span><i style={{background:'#b43e29'}}/>2,000 t or more</span></div>
          <p className="sourceNote">Column heights are a fixed visual scale (0.12 map metres per tonne CO₂), not physical structures or pollution plume heights. Values refer to the sampled grid cells.</p>
        </>:<p className="sourceNote">Choose a location to fly to it. Building footprints and render heights come from OpenStreetMap through OpenFreeMap; heights may be estimated and coverage varies. Tinted ground squares show the sampled emissions grid cells; individual building emissions are unknown.</p>}
      </section>
      <aside><div className="row maptop"><h2>Sampled grid cells</h2><span>t CO₂ / cell</span></div>
        {status&&<p role="status">{status} <button className="link" onClick={()=>setRetry(n=>n+1)}>Retry</button></p>}
        {rows.map((r,i)=><button className="place" key={r.area} aria-pressed={selected===r.area} onClick={()=>setSelected(r.area)}><span>0{i+1}</span>{r.area}<b>{formatTonnes(r.tonnes_co2)}</b></button>)}
        {current&&<div className="forecastNote"><small>{month} · ODIAC2025</small><h2>{current.area}</h2><p><b>{formatTonnes(current.tonnes_co2)} tonnes CO₂</b> per grid cell per month.</p><p>Historical model estimate. No live sensor reading.</p></div>}
      </aside>
    </div>
    <footer>Map: OpenFreeMap / OpenMapTiles / OpenStreetMap contributors. Emissions: <a href="https://doi.org/10.17595/20170411.001">ODIAC2025</a> (NIES, CC BY 4.0). Coverage is five sampled cells; surrounding streets and buildings provide geographical context.</footer>
  </section>
}

function calculateScenario(rows,scope,share,reduction){
  return rows.map(row=>{
    const affected=scope==='all'||scope===row.area
    const baseline=row.tonnes_co2
    const avoided=affected?baseline*(share/100)*(reduction/100):0
    return {...row,baseline,avoided,scenario:baseline-avoided}
  })
}

function exportScenario(rows,month,scope,share,reduction){
  const header='month,source,area,scope,assumed_traffic_share_percent,assumed_traffic_reduction_percent,baseline_tonnes_co2,scenario_tonnes_co2,avoided_tonnes_co2'
  const contents=[header,...rows.map(r=>[month,'ODIAC2025_hypothetical',r.area,scope,share,reduction,r.baseline.toFixed(6),r.scenario.toFixed(6),r.avoided.toFixed(6)].join(','))].join('\r\n')
  const url=URL.createObjectURL(new Blob([contents],{type:'text/csv;charset=utf-8'}))
  const link=document.createElement('a')
  link.href=url;link.download='coimbatore-scenario-'+month+'.csv';link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

function ScenarioLab(){
  const [month,setMonth]=useState('2024-12')
  const [scope,setScope]=useState('all')
  const [share,setShare]=useState(30)
  const [reduction,setReduction]=useState(20)
  const [data,setData]=useState([])
  const [status,setStatus]=useState('Loading baseline…')
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    let active=true
    const controller=new AbortController()
    setData([]);setStatus('Loading baseline…')
    const timer=setTimeout(()=>controller.abort(),15000)
    async function load(){
      try{
        const r=await fetch(UCT_API_BASE + '/api/emissions?month='+month,{signal:controller.signal})
        if(!r.ok)throw Error()
        const result=await r.json()
        if(result.source!=='ODIAC2025'||result.month!==month||!Array.isArray(result.locations)||result.locations.length!==5||
          new Set(result.locations.map(r=>r.area)).size!==5||
          result.locations.some(r=>!pointsByName[r.area]||!Number.isFinite(r.tonnes_co2)||r.tonnes_co2<0))throw Error()
        if(active){setData(result.locations);setStatus('')}
      }catch{
        if(active)setStatus('Historical baseline unavailable. Check the Python server and /api/emissions.')
      }finally{clearTimeout(timer)}
    }
    load()
    return()=>{active=false;clearTimeout(timer);controller.abort()}
  },[month,retry])
  const results=calculateScenario(data,scope,share,reduction)
  const included=results.filter(r=>scope==='all'||r.area===scope)
  const baseline=included.reduce((sum,r)=>sum+r.baseline,0)
  const projected=included.reduce((sum,r)=>sum+r.scenario,0)
  const avoided=included.reduce((sum,r)=>sum+r.avoided,0)
  const max=Math.max(1,...results.map(r=>r.baseline))
  return <section className="scenarioLab">
    <div className="row intro"><div><small>HYPOTHETICAL POLICY SCENARIO</small><h1>What-if simulator</h1></div>
      <label>Baseline month &nbsp;<select value={month} onChange={e=>setMonth(e.target.value)}>{months.map(m=><option key={m}>{m}</option>)}</select></label>
    </div>
    <p className="sourceNote">Explore a hypothetical road-traffic CO₂ reduction using ODIAC2025 grid-cell totals. The traffic share is an assumption you control, not a measured sector breakdown.</p>
    <div className="scenarioLayout">
      <section className="scenarioSettings">
        <h2>Scenario settings</h2>
        <label>Apply to<select value={scope} onChange={e=>setScope(e.target.value)}><option value="all">All five sampled cells</option>{Object.keys(pointsByName).map(a=><option key={a}>{a}</option>)}</select></label>
        <label>Assumed traffic share <b>{share}%</b><input type="range" min="0" max="100" value={share} onChange={e=>setShare(Number(e.target.value))}/><small>Share of baseline emissions attributed to road traffic.</small></label>
        <label>Traffic-related emissions reduction <b>{reduction}%</b><input type="range" min="0" max="100" value={reduction} onChange={e=>setReduction(Number(e.target.value))}/><small>Hypothetical reduction in that component.</small></label>
        <div className="scenarioPresets"><button className="link" onClick={()=>{setShare(30);setReduction(10)}}>10% cut</button><button className="link" onClick={()=>{setShare(30);setReduction(20)}}>20% cut</button><button className="link" onClick={()=>{setShare(30);setReduction(40)}}>40% cut</button></div>
        <div className="forecastNote"><b>Calculation</b><p>Avoided emissions = baseline × assumed traffic share × assumed traffic reduction.</p><p>Other emission sources remain unchanged.</p></div>
      </section>
      <section>
        {status?<div className="historyStatus" role="status">{status} <button className="link" onClick={()=>setRetry(n=>n+1)}>Retry</button></div>:<>
          <div className="row maptop"><h2>{scope==='all'?'All five sampled cells':scope}</h2><span>{month} · tonnes CO₂/month</span></div>
          <div className="stats scenarioStats">
            <div>ODIAC baseline<strong>{formatTonnes(baseline)}</strong></div>
            <div>Hypothetical remaining<strong>{formatTonnes(projected)}</strong></div>
            <div>Avoided emissions<strong>{formatTonnes(avoided)}</strong><small>{baseline>0?(avoided/baseline*100).toFixed(1):'0.0'}% of selected baseline</small></div>
          </div>
          <div className="row maptop"><h2>Location comparison</h2><button className="link" onClick={()=>exportScenario(results,month,scope,share,reduction)}>Export scenario CSV</button></div>
          <div className="forecastLegend"><span>● ODIAC baseline</span><span>● Hypothetical scenario</span></div>
          <div className="scenarioRows">{results.map(r=><div key={r.area} className="compareMonth">
            <div className="row"><b>{r.area}</b><span>{r.avoided>0?'−'+formatTonnes(r.avoided)+' t':'No change'}</span></div>
            {[['Baseline',r.baseline,'#1e6650'],['Scenario',r.scenario,'#c57735']].map(([label,v,c])=>
              <div key={label} className="scenarioBar"><span className="scenarioBarLabel">{label}</span><div className="barTrack"><i style={{width:(v/max*100)+'%',background:c}}/></div><b>{formatTonnes(v)} t</b></div>)}
          </div>)}</div>
        </>}
      </section>
    </div>
    <footer><b>Scenario boundaries</b><p>These are hypothetical changes to modeled monthly emissions for five sampled grid cells. They are not city-wide totals, measured reductions, predictions of atmospheric concentration, or independent estimates of traffic emissions. The model assumes a linear proportional reduction and does not model traffic redistribution, atmospheric dispersion or behavioural responses.</p></footer>
  </section>
}

function HotspotIntelligence(){
  const [month,setMonth]=useState('2024-12'),[cutoff,setCutoff]=useState(20)
  const [data,setData]=useState(null),[message,setMessage]=useState('Loading model…')
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    let active=true
    setData(null);setMessage('Evaluating historical emissions…')
    const deadline=setTimeout(()=>controller.abort(),30000)
    const timer=setTimeout(async()=>{
      try{
        const response=await fetch(UCT_API_BASE + '/api/hotspot-intelligence?month='+month+'&cutoff_percent='+cutoff,{signal:controller.signal})
        if(!response.ok)throw Error('API returned '+response.status)
        const d=await response.json()
        if(d.source!=='ODIAC2025'||d.month!==month||d.relative_cutoff_percent!==cutoff||
            d.locations?.length!==5||!d.locations.every(r=>pointsByName[r.area]&&Number.isFinite(r.tonnes_co2)&&Number.isFinite(r.yoy_percent)&&Number.isFinite(r.decision_score))||
            !d.stress_test||!Number.isFinite(d.cutoff_tonnes))throw Error('Incomplete API result')
        if(active)setData(d)
      }catch(error){if(active)setMessage('Hotspot intelligence unavailable. '+error.message+' Check the Python endpoint.')}
      finally{clearTimeout(deadline)}
    },200)
    return()=>{active=false;clearTimeout(timer);clearTimeout(deadline);controller.abort()}
  },[month,cutoff,retry])
  const rows=data?.locations||[]
  return <section>
    <div className="row intro"><div><small>HISTORICAL EMISSIONS ANALYSIS</small><h1>Hotspot intelligence</h1></div>
      <label>Month &nbsp;<select value={month} onChange={e=>setMonth(e.target.value)}>{months.slice(18).map(m=><option key={m}>{m}</option>)}</select></label></div>
    <p className="sourceNote">Relative emissions hotspots and unusual year-over-year changes are evaluated independently.</p>
    <div className="forecastNote">
      <label>Relative hotspot cutoff: at least <b>{cutoff}% above five-cell average</b>
        <input type="range" min="1" max="100" value={cutoff} onChange={e=>setCutoff(Number(e.target.value))} style={{display:'block',width:'100%',maxWidth:480,accentColor:'#175744',marginTop:8}}/>
      </label>{data&&<p>Cutoff: {formatTonnes(data.cutoff_tonnes)} tonnes CO₂/cell/month</p>}
    </div>
    {!data?<div className="historyStatus" role="status">{message} <button className="link" onClick={()=>setRetry(n=>n+1)}>Retry</button></div>:<>
      <div className="stats" style={{marginTop:18}}>
        <div>Relative hotspots<strong>{rows.filter(r=>r.relative_hotspot).length} <em>/ 5</em></strong></div>
        <div>Unusual year-over-year changes<strong>{rows.filter(r=>r.anomaly).length} <em>/ 5</em></strong></div>
        <div>Training records<strong>{data.training_samples}</strong></div>
      </div>
      <div className="layout"><section>
        <div className="row maptop"><h2>Location intelligence</h2><span>{month}</span></div>
        <div className="forecastTable"><table><thead><tr><th>Grid cell</th><th>t CO₂</th><th>YoY change</th><th>Relative hotspot</th><th>ML flag</th></tr></thead>
          <tbody>{rows.map(r=><tr key={r.area}><th>{r.area}</th><td>{formatTonnes(r.tonnes_co2)}</td><td>{r.yoy_percent.toFixed(2)}%</td><td style={{color:r.relative_hotspot?'#a33325':'#52635a'}}>{r.relative_hotspot?'Flagged':'Below cutoff'}</td><td>{r.anomaly?'Unusual':'No alert'}</td></tr>)}</tbody></table></div>
        <div className="forecastNote"><b>How the alert works</b><p>Isolation Forest evaluates year-over-year growth after training on January–June 2024. An alert also requires a deviation of at least five percentage points from the training median.</p><p>"No alert" means the model did not flag the change. It does not certify normal environmental conditions.</p></div>
      </section><aside>
        <div className="row maptop"><h2>Controlled stress test</h2></div>
        <div className="forecastNote"><small>SYNTHETIC TEST · OCT–DEC 2024</small><h2>{data.stress_test.injected_detected} of {data.stress_test.samples} detected</h2><p>Each of 15 held-out values was separately increased by {data.stress_test.injected_increase_percent}%.</p><p>{data.stress_test.original_flagged} original records flagged before injection.</p></div>
        <p className="sourceNote">This measures sensitivity to an artificial increase. There are no independent verified anomaly labels, so it is not a real-world accuracy or false-positive estimate.</p>
      </aside></div>
      <footer>{data.limitations}</footer>
    </>}
  </section>
}

export default function App() {
  const [mode,setMode] = useState("historical")
  useEffect(()=>{document.title='Coimbatore | Urban Carbon Twin'},[])
  const [percent,setPercent] = useState(5)
  const [selected, select] = useState(0)
  const [time, setTime] = useState(6)
  const [places,setPlaces] = useState(demo)
  const [status,setStatus] = useState('Checking Python…')
  const [retry,refresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const timeout = setTimeout(()=>controller.abort(),5000)
    const get = async path => {
      const response = await fetch(UCT_API_BASE + '/api/'+path,{signal:controller.signal,cache:'no-store'})
      if(!response.ok) throw Error('API unavailable')
      return response.json()
    }
    async function sync(){
      try {
        const [data,check] = await Promise.all([get('readings'),get('hotspots?hour='+Number(hours[time])+'&percent='+percent)])
        if(data.source!=='simulated'||data.places.length!==5||!data.places.every(([name,values],i)=>
          name===demo[i][0] && values.length===8 && values.every(v=>Number.isInteger(v)&&v>=400&&v<=600))) throw Error('Invalid data')
        const avg=data.places.reduce((sum,[,v])=>sum+v[time],0)/5
        const expected=data.places.filter(([,v])=>classify(v[time],avg,percent)==='Hotspot').map(([a])=>a)
        if(check.mean!==avg || JSON.stringify(check.flagged)!==JSON.stringify(expected)) throw Error('Check failed')
        if(active){ setPlaces(data.places); setStatus('Python verified · 40 samples · '+check.flagged.length+' flagged') }
      } catch {
        if(active){ setPlaces(demo);setStatus('Python unavailable or check failed · Built-in demo') }
      } finally {clearTimeout(timeout)}
    }
    const timer=setTimeout(()=>{setStatus('Checking Python…');sync()},150)
    return ()=>{active=false;clearTimeout(timer);clearTimeout(timeout);controller.abort()}
  },[time,percent,retry])
  const [name, series] = places[selected]
  const ranked = places.map(([area, values], id) => ({
    area, id, value: values[time]
  })).sort((a,b) => b.value - a.value)
  const mean = ranked.reduce((sum, row) => sum + row.value, 0) / ranked.length
  const difference = series[time] - mean
  const x = i => 48 + 70*i
  const y = v => 214 - (v-400)
  const points = series.map((v,i) => [x(i),y(v)].join(',')).join(' ')

  return <main className="twin">
    <style>{styles}</style>
    <header className="row">
      <div className="brand"><svg width="38" height="38" viewBox="0 0 40 40" aria-hidden="true">
        <path d="M2 34V19L10 11V34ZM14 34V10L22 2V34ZM26 34V22L34 14V34Z" fill="#175744"/>
        <circle cx="31" cy="7" r="4" fill="#ce582d"/></svg>Urban Carbon Twin</div>
      <div className="tools"><span>{mode==="demo"?"Simulated data":"ODIAC estimates"}</span>{mode==="demo"&&<button className="export" onClick={()=>exportReport(percent,places)}>↓ &nbsp; Export CSV</button>}</div>
    </header>
    <nav className="viewTabs" aria-label="Data views"><button aria-pressed={mode==="historical"} onClick={()=>setMode("historical")}>Historical emissions</button><button aria-pressed={mode==="forecast"} onClick={()=>setMode("forecast")}>Forecast lab</button><button aria-pressed={mode==="twin"} onClick={()=>setMode("twin")}>3D city twin</button><button aria-pressed={mode==="hotspot"} onClick={()=>setMode("hotspot")}>Hotspot intelligence</button><button aria-pressed={mode==="scenario"} onClick={()=>setMode("scenario")}>What-if simulator</button><button aria-pressed={mode==="demo"} onClick={()=>setMode("demo")}>CO₂ simulation</button></nav>
    <WeatherPanel/>
    {mode==="historical"?<HistoricalEmissions/>:mode==="forecast"?<ForecastPanel/>:mode==="twin"?<DigitalTwin/>:mode==="hotspot"?<HotspotIntelligence/>:mode==="scenario"?<ScenarioLab/>:<>
    <div className="row intro">
      <div><small>TAMIL NADU &nbsp; / &nbsp; CO₂ MONITORING</small><h1>Coimbatore</h1></div>
      <label>Sample time &nbsp; <select value={time} onChange={e=>setTime(Number(e.target.value))}>
        {hours.map((h,i)=><option key={h} value={i}>{h}:00 IST</option>)}</select></label>
    </div>
    <div className="stats">
      <div>Five-location average<strong>{mean.toFixed(1)} <em>ppm</em></strong></div>
      <div>Highest · {ranked[0].area}<strong>{ranked[0].value} <em>ppm</em></strong></div>
      <div>Lowest · {ranked.at(-1).area}<strong>{ranked.at(-1).value} <em>ppm</em></strong></div>
    </div>
    <div className="layout">
      <CityMap places={places} mean={mean} percent={percent} setPercent={setPercent} selected={selected} select={select} time={time}/>
      <aside>
        <div className="row maptop"><h2>Locations</h2><span>CO₂ · ppm</span></div>
        {ranked.map(({area,id,value},i)=>
          <button key={area} className="place" aria-pressed={selected===id} onClick={()=>select(id)}>
            <span>0{i+1}</span>{area}<b className={classify(value,mean,percent)}>{value}</b>
          </button>)}
        <div className="trend"><small>DAILY TREND &nbsp; / &nbsp; IST</small><h2>{name}</h2>
        <svg viewBox="0 0 580 254" role="img" aria-label={name+' readings in ppm at two-hour intervals from 06:00 IST, '+series.join(', ')}>
          <defs><linearGradient id="shade" x2="0" y2="1">
            <stop stopColor="#16644f" stopOpacity=".32"/>
            <stop offset="1" stopColor="#16644f" stopOpacity="0"/>
          </linearGradient></defs>
          {[400,450,500,550,600].map(v=><g key={v}>
            <path d={'M48 '+y(v)+' h490'} stroke="#bccac2" strokeDasharray="4 4"/>
            <text x="5" y={y(v)+5}>{v}</text></g>)}
          <polygon points={'48,214 '+points+' 538,214'} fill="url(#shade)"/>
          <polyline points={points} fill="none" stroke="#16644f" strokeWidth="3"/>
          {series.map((v,i)=><g key={i}>
            <circle cx={x(i)} cy={y(v)} r={time===i?7:4} stroke="#16644f" strokeWidth="2" fill={time===i?'#16644f':'white'}/>
            <text x={x(i)} y="242" textAnchor="middle" fill={time===i?'#132d28':'#52625c'}>{hours[i]}:00</text>
          </g>)}
        </svg>
        <p aria-live="polite">At {hours[time]}:00, <b>{series[time]} ppm</b> is {difference===0?'equal to':Math.abs(difference).toFixed(1)+' ppm '+(difference>0?'above':'below')} the five-location average.</p></div>
      </aside>
    </div>
    <footer><div className="row"><b role="status">{status}</b><button className="link" onClick={()=>refresh(n=>n+1)}>Check Python</button></div>
      <p>These fictional samples use approximate locations. The threshold compares each point with the five-location average, without assessing health risks or estimating values between points.</p></footer>
    </>}
  </main>
}

const styles = `
body{margin:0;background:#f8f8f3}
.twin{color:#192e27;max-width:1460px;margin:auto;padding:0 5% 36px;font:15px/1.45 "Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
.twin h1,.twin h2,.twin p{margin:0}
.twin button,.twin select{font:inherit;color:inherit;cursor:pointer}
.twin button{background:none;border:none}
.twin button:focus-visible,.twin select:focus-visible{outline:3px solid #be5826;outline-offset:2px}
.row,.tools,.brand,.key,.setting{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.row,.setting{justify-content:space-between}
.twin header{padding:18px 0;border-bottom:1px solid #c7cec5}
.brand{font-size:21px;letter-spacing:-.7px;font-weight:700;gap:8px}
.tools span{color:#89401b;font-size:14px}
.twin .export{background:#154e3e;color:white;padding:10px 17px;border-radius:5px;font-weight:600}
.twin .export:hover{background:#246951}
.intro{padding:30px 0 24px;align-items:end}
.twin small{font-size:11px;letter-spacing:1.6px;font-weight:700;color:#50675c}
.twin h1{font:normal clamp(43px,5vw,68px)/1.08 Georgia,serif;letter-spacing:-2px}
.twin select{background:white;padding:10px 14px;border:1px solid #b8c6bd;border-radius:5px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);border-top:2px solid #29493c;border-bottom:1px solid #c7cec5;padding:18px 0;color:#51605a}
.stats div+div{border-left:1px solid #ccd2c8;padding-left:9%}
.stats strong{display:block;font-size:clamp(25px,3vw,39px);font-weight:550;letter-spacing:-1.4px;color:#17372d}
.stats em{font:15px "Segoe UI",sans-serif;letter-spacing:0;color:#596960}
.layout{display:grid;grid-template-columns:1.95fr 1fr;gap:3.5%;margin-top:16px}
.geo,aside{min-width:0}
.maptop{min-height:58px}
.twin h2{font-size:21px;letter-spacing:-.55px;font-weight:620}
.twin .link{color:#185341;text-decoration:underline;text-underline-offset:4px;font-size:14px;padding:6px 0}
.citymap{height:clamp(390px,51vh,540px);isolation:isolate;background:#e0e5dc;border:1px solid #cdd3cb;border-radius:6px}
.citymap .leaflet-tile-pane{filter:saturate(.53)}
.Hotspot{--tone:#b83622}.Above{--tone:#925200}.Baseline{--tone:#246381}
.citymap .reading{background:var(--tone);border-radius:18px;border:2px solid white;box-shadow:0 2px 6px #18291e55;color:white;text-align:center;font:bold 14px/28px "Segoe UI",sans-serif}
.citymap .Hotspot{box-shadow:0 0 0 12px #bd3e212e}
.citymap .chosen,.citymap .reading:focus-visible{outline:3px solid #142d24;outline-offset:2px}
.key{gap:8px 20px;padding:15px 0;font-size:13px}
.key span:before,.place b:before{content:'';display:inline-block;width:9px;height:9px;background:var(--tone);border-radius:50%;margin-right:8px}
.setting{border-top:1px solid #ccd2c8;padding-top:16px;font-size:14px}
.setting label{flex:1;min-width:min(220px,100%)}
.setting input{display:block;width:94%;margin-top:8px;accent-color:#195c48;cursor:pointer}
.twin .place{display:grid;grid-template-columns:34px 1fr auto;width:100%;text-align:left;border-top:1px solid #d7ddd5;padding:12px 10px;align-items:center}
.place span,.maptop span{font-size:13px;color:#5f7067}
.twin .place:hover{background:#eaeee7}
.twin .place[aria-pressed=true]{background:#dfece3;box-shadow:inset 3px 0 #185a44;font-weight:650}
.trend{border-top:1px solid #bdc9bf;padding-top:18px}
.trend svg{display:block;width:100%;max-height:215px;margin:14px 0;fill:#56695f;font-size:18px}
.trend p,footer{font-size:14px;color:#52635a}
.twin footer{border-top:1px solid #c7cec5;margin-top:26px;padding-top:14px}
.twin footer p{margin-top:8px}
@media(max-width:900px){.layout{grid-template-columns:1fr;gap:20px}.citymap{height:370px}.stats{font-size:13px}}
@media(max-width:620px){.stats{display:block;padding:8px 0}.stats div,.stats div+div{display:flex;align-items:center;justify-content:space-between;padding:3px 0;border:0}.stats strong{font-size:21px}.brand{font-size:19px}.intro{padding:18px 0}.tools{width:100%;justify-content:space-between}.maptop{padding:10px 0}.twin h2{font-size:18px}.twin .place{min-height:46px}.trend svg{font-size:19px}}

.viewTabs{display:flex;gap:24px;padding-top:12px;border-bottom:1px solid #c7cec5;flex-wrap:wrap}
.twin .viewTabs button{padding:12px 2px;border-bottom:3px solid transparent;color:#52635a}
.twin .viewTabs button[aria-pressed=true]{border-color:#175744;color:#174a39;font-weight:650}
.emissionLegend span:before{display:none}
.emissionPin{color:white;background:#223e34;border:1px solid white;border-radius:4px;font:600 12px/24px "Segoe UI",sans-serif;text-align:center}
.sourceNote{font-size:13px;color:#52635a}
.historyStatus{padding:25px;background:#eeeade;border:1px solid #c7cec5}
.forecastControls{padding:16px 0}
.forecastTable{overflow-x:auto}
.forecastTable table{border-collapse:collapse;width:100%;font-size:14px}
.forecastTable th,.forecastTable td{padding:12px 8px;border-bottom:1px solid #d7ddd5;text-align:right;white-space:nowrap}
.forecastTable th:first-child{text-align:left}
.forecastTable th button{text-align:left;padding:0}
.forecastTable .activeMethod{background:#dfece3}
.forecastNote{margin-top:16px;padding:14px 16px;background:#eeeee4;border-left:3px solid #185a44;font-size:14px}
.forecastNote p{margin-top:9px}
.forecastLegend{display:flex;gap:12px;flex-wrap:wrap;font-size:13px;color:#1e6650}
.forecastLegend span+span{color:#a55d27}
.compareMonth{margin:15px 0;padding-bottom:10px;border-bottom:1px solid #d7ddd5}
.compareMonth div{display:flex;align-items:center;gap:7px;margin:5px 0}
.compareMonth div span{height:13px;display:block;max-width:75%}
.compareMonth div small{font-size:12px;letter-spacing:0;white-space:nowrap}

.twinScene{height:clamp(400px,61vh,690px);border:1px solid #c7cec5;border-radius:6px;background:#e1e7df;overflow:hidden}
.twinControls{border-bottom:1px solid #c7cec5;padding:0 0 15px;font-size:13px;color:#52635a}
.twinSwitch{display:flex;border:1px solid #c7cec5;border-radius:5px;overflow:hidden}
.twin .twinSwitch button{padding:9px 15px}
.twin .twinSwitch button[aria-pressed=true]{background:#154e3e;color:white}
.emissionLegend i{display:inline-block;width:10px;height:10px;margin-right:5px}
.twin .maplibregl-ctrl button{padding:0}
@media(max-width:620px){.twinScene{height:380px}}

.improvedTwin{grid-template-columns:minmax(0,2.6fr) minmax(230px,1fr);gap:24px}
.improvedTwin .twinScene{height:clamp(450px,66vh,760px);box-shadow:0 12px 36px #1c3a2714}
.twin .cityLabel{display:flex;flex-direction:column;align-items:center;background:#f8f8f3;border:1px solid #547265;border-radius:5px;box-shadow:0 3px 9px #193a3655;padding:6px 9px;gap:0;color:#203d32;white-space:nowrap;cursor:pointer}
.twin .cityLabel span{font-size:11px;line-height:1.25}
.twin .cityLabel b{font-size:14px;line-height:1.25}
.twin .cityLabel.selectedCity{background:#163f32;color:white;border-color:#f8f8f3}
@media(max-width:900px){.improvedTwin{grid-template-columns:1fr}}
@media(max-width:620px){.improvedTwin .twinScene{height:390px}}

.twin{box-sizing:border-box;width:100%;min-width:0}
.twin .layout>section,.twin aside{min-width:0;max-width:100%}
.twin .place{grid-template-columns:28px minmax(0,1fr) auto;overflow-wrap:anywhere}
.twin .forecastNote{overflow-wrap:anywhere}
.twinScene{max-width:100%}
.scenarioLayout{display:grid;grid-template-columns:minmax(220px,1fr) minmax(0,2.4fr);gap:28px;margin-top:24px}
.scenarioSettings{background:#eef0e9;padding:22px;border:1px solid #d5dbd0;border-radius:8px}
.scenarioSettings label{display:block;margin-top:20px;font-size:14px}
.scenarioSettings label b{float:right;color:#154e3e}
.scenarioSettings select{display:block;width:100%;margin-top:8px;max-width:100%}
.scenarioSettings input{display:block;width:100%;accent-color:#154e3e;margin:12px 0 5px}
.scenarioSettings label small{letter-spacing:0;font-weight:400;font-size:12px}
.scenarioPresets{display:flex;justify-content:space-between;gap:8px;margin-top:10px;flex-wrap:wrap}
.scenarioStats strong{font-size:clamp(20px,2.5vw,34px)}
.scenarioRows .scenarioBar{display:grid;grid-template-columns:70px minmax(0,1fr) 110px;gap:10px;align-items:center}
.scenarioBarLabel{font-size:12px;color:#52635a}
.scenarioRows .barTrack{display:block;background:#e1e7dd;height:12px;border-radius:2px;overflow:hidden}
.barTrack i{display:block;height:100%}
.scenarioBar b{text-align:right;font-size:13px;font-weight:500}
@media(max-width:1050px){.improvedTwin{grid-template-columns:1fr}.scenarioLayout{grid-template-columns:1fr}}
@media(max-width:620px){.scenarioStats div{display:flex;flex-wrap:wrap}.scenarioRows .scenarioBar{grid-template-columns:56px minmax(0,1fr) 85px;gap:5px}}
`
