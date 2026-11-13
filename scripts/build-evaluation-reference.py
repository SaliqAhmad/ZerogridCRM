"""Extract public, simulated Massachusetts homes without demographic fields.

Usage: python scripts/build-evaluation-reference.py path/to/MA_upgrade0.csv.gz
The source is a tar.gz archive despite its csv.gz filename. No archive paths
are extracted to disk. Only the selected energy-model columns are retained.
"""

import csv
import hashlib
import io
import json
import sys
import tarfile
from pathlib import Path

source = Path(sys.argv[1])
url = (
    "https://oedi-data-lake.s3.amazonaws.com/nrel-pds-building-stock/"
    "end-use-load-profiles-for-us-building-stock/2025/"
    "resstock_amy2018_release_1/metadata_and_annual_results/"
    "by_state/full/csv/state=MA/MA_upgrade0.csv.gz"
)
rows = []
with tarfile.open(source) as archive:
    members = [member for member in archive if member.isfile() and member.name.endswith('.csv')]
    if len(members) != 1:
        raise ValueError('Expected one baseline CSV')
    with io.TextIOWrapper(archive.extractfile(members[0])) as stream:
        for row in csv.DictReader(stream):
            if row['completed_status'] != 'Success':
                continue
            building = row['in.geometry_building_type_recs']
            if building not in ['Single-Family Detached', 'Single-Family Attached']:
                continue
            heat = float(row['out.load.heating.energy_delivered..kbtu'])
            peak = float(row['out.load.heating.peak..kbtu_per_hr'])
            area = float(row['in.sqft..ft2'])
            if min(heat, peak, area) <= 0:
                continue
            rows.append({
                'id': int(row['bldg_id']),
                'weight': round(float(row['weight']), 4),
                'county': row['in.county_name'],
                'attached': building == 'Single-Family Attached',
                'area': area,
                'vintage': row['in.vintage'],
                'fuel': row['in.heating_fuel'],
                'system': row['in.hvac_heating_efficiency'],
                'distribution': row['in.hvac_heating_type'],
                'heatKwh': round(heat / 3.412, 3),
                'peakBtu': round(peak * 1000),
                'electricKwh': round(sum(float(row[f'out.electricity.{end}.energy_consumption..kwh']) for end in ['heating', 'heating_hp_bkup', 'heating_fans_pumps', 'heating_hp_bkup_fa']), 3),
                **{fuel: round(sum(float(row[f'out.{fuel}.{end}.energy_consumption..kwh']) for end in ['heating', 'heating_hp_bkup']), 3) for fuel in ['natural_gas', 'fuel_oil', 'propane']},
            })
output = Path(__file__).resolve().parents[1] / 'src/data/ma-heating-reference.json'
output.write_text(json.dumps({
    'version': 'resstock-2025.1-amy2018-ma-v1',
    'source': url,
    'sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
    'scope': 'Simulated Massachusetts single-family homes; AMY2018 weather; stock circa 2018',
    'rows': rows,
}, separators=(',', ':')), encoding='utf-8')
print(f'Wrote {len(rows)} simulated homes to {output}')
