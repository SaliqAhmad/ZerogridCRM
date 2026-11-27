from pathlib import Path
import re
root=Path.cwd(); stage=root/"tmp/property-explorer-release"
for filename in ("package.json","bun.lock"):
 p=stage/filename
 text=p.read_text(encoding="utf-8")
 marker=re.search(r'(?m)^(\s*)"dependencies": \{\n',text)
 if '"fflate": "0.8.3"' not in text:
  point=marker.end()
  text=text[:point]+marker[1]+"  "+'"fflate": "0.8.3",\n'+text[point:]
 if filename=="bun.lock" and '"fflate": [' not in text:
  entry=next(line for line in (root/filename).read_text(encoding="utf-8").splitlines() if '"fflate": [' in line)
  text=text.replace('  "packages": {\n','  "packages": {\n'+entry+'\n',1)
 p.write_text(text,encoding="utf-8")
 assert '"fflate": "0.8.3"' in text
component="src/components/app/property-explorer.tsx"
source=(root/component).read_text(encoding="utf-8")
target=stage/component
live=target.read_text(encoding="utf-8")
def patch(old, new):
 global live
 if live.count(old)!=1: raise RuntimeError("Stage anchor doesn't match once: "+old[:100])
 live=live.replace(old,new)
patch("  getExactPropertyParcel,\n","  getExactPropertyParcel,\n  getSavedAssessmentParcel,\n")
start="  const selectedProperties"
end="  const mapFuel ="
patch(live[live.index("  const p = visibleSelected"):live.index(end)],source[source.index(start):source.index(end)])
start="                  {savedSelection.isFetching"
end='                  <section className="space-y-3 rounded-xl border border-border p-3">'
patch("                  <ParcelAssessorDetails orgId={orgId} parcel={p} query={selectedAssessor} />\n",source[source.index(start):source.index(end)])
target.write_text(live,encoding="utf-8")
