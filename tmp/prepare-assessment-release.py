from pathlib import Path
root=Path.cwd()
stage=root/"tmp/property-explorer-release"
component="src/components/app/property-explorer.tsx"
source=(root/component).read_text(encoding="utf-8")
target=stage/component
live=target.read_text(encoding="utf-8")
def patch(before, after):
 global live
 if live.count(before)!=1: raise RuntimeError("Stage anchor doesn't match once: "+before[:100])
 live=live.replace(before,after)
patch("    setEntryParcel(feature);\n    setMapTownFocus(parcelBounds(feature));","    setEntryParcel(feature);\n    if (feature.properties.savedAssessment) {\n      setSelected(feature);\n      setPanelOpen(true);\n    }\n    setMapTownFocus(parcelBounds(feature));")
patch("  const coordinates = visibleSelected", "  const prepared = p?.savedAssessment;\n  const coordinates = visibleSelected")
start="                      Heating fuel:{"
end="                  {selectedEstimate && ("
patch(live[live.index(start):live.index(end)],source[source.index(start):source.index(end)])
start="                  {prepared?.massGis && ("
end="                  {!p.key && ("
patch(end,source[source.index(start):source.index(end)]+end)
target.write_text(live,encoding="utf-8")
for file in ("package.json","bun.lock"):
 p=stage/file
 txt=p.read_text(encoding="utf-8")
 import re
 if not re.search(r'"fflate": "0\.8\.3"',txt):
  txt=re.sub(r'(?m)^(\s*)("jspdf": "\^4\.2\.1",)$',r'\1"fflate": "0.8.3",\n\1\2',txt,count=1)
 p.write_text(txt,encoding="utf-8")
