
import React, {useState} from "react";
import {createRoot} from "react-dom/client";
import "@/styles.css";
import ParcelMapCanvas from "@/components/app/parcel-map";
import {normalizeParcelResponse} from "@/lib/parcels";
import {makeParcelScope} from "@/lib/parcel-scope";

const square = (x, y, dx, dy) => ({
  type: "Polygon",
  coordinates: [[[x,y],[x+dx,y],[x+dx,y+dy],[x,y+dy],[x,y]]],
});
const town = {type:"Feature", geometry:square(-71.4,42.54,0.10,0.12), properties:{id:56,name:"Chelmsford"}};
const geometry = square(-71.3505,42.5995,0.001,0.001);
const roads = [{
  type: "Feature",
  geometry: {type:"LineString",coordinates:[[-71.351,42.6003],[-71.349,42.6003]]},
  properties: {name:"MAIN STREET",roadClass:4},
}];
const parcel = normalizeParcelResponse({type:"FeatureCollection",features:[{
  type:"Feature", geometry, properties:{
    OBJECTID:1, TOWN_ID:56, LOC_ID:"QA_1", PROP_ID:"QA_1", USE_CODE:"101",
    YEAR_BUILT:1972, UNITS:1, RES_AREA:1470, OWNER1:"Recorded Owner",
    SITE_ADDR:'<img src="missing.png" onerror="window.parcelInjected=true">', CITY:"Chelmsford",
  },
}]}).collection;
const scope = makeParcelScope("address", "Fixture address", parcel);

function App() {
  const [selected,setSelected] = useState(null);
  const [locked,setLocked] = useState(false);
  const [filterBounds,setFilterBounds] = useState(null);
  const [mounted,setMounted] = useState(true);
  const [hover,setHover] = useState(null);
  const reset = () => { setLocked(false); setSelected(null); setFilterBounds(null); };
  return <div className="workspace-light">
    <div className="flex flex-wrap gap-2 p-3">
      <button onClick={() => setFilterBounds([-71.351,42.599,-71.349,42.601])}>Fit parcel</button>
      <button onClick={() => setLocked(true)}>Lock address</button>
      <button onClick={() => setMounted(x=>!x)}>Toggle map</button>
      <output aria-label="Selection">{selected ? "Selected parcel" : "No selection"}</output>
    </div>
    <div style={{height:"65dvh",minHeight:280}}>
      {mounted && <ParcelMapCanvas
        collection={parcel}
        municipalities={[town]}
        roads={roads}
        estimateStatus={{[parcel.features[0].properties.footprint]:"updated"}}
        parcelColors={{[parcel.features[0].properties.footprint]:"#b64a17"}}
        parcelFuels={{[parcel.features[0].properties.footprint]:"oil"}}
        onHoverParcel={setHover}
        crmPreview={hover ? {...hover,heatingType:"Hot water",records:[
          {id:"1",unit:"2",placement:"Pre-Lead",status:"Follow-Up Required",assignee:"Team Member"},
        ]} : undefined}
        selected={selected}
        focus={null}
        scope={locked ? scope : null}
        focusRequest={0}
        filterBounds={filterBounds}
        onBrowse={reset}
        onViewport={(bounds,zoom,filterFit)=>window.mapView={bounds,zoom,filterFit}}
        onPoint={(lng,lat)=>{
          window.parcelClicks=(window.parcelClicks||0)+1;
          window.lastParcelPoint=[lng,lat];
          setSelected(parcel.features[0]);
        }}
      />}
    </div>
  </div>;
}
createRoot(document.getElementById("root")).render(<App/>);
