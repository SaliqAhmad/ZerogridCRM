-- Run after migration 0050. This private seed contains internal destinations.
-- Do not commit it or run it against a different workspace.
do $bootstrap$
declare
  workspace_id uuid;
begin
  select id into strict workspace_id from public.organizations where slug = 'zerogrid' and status = 'active';
  insert into public.workspace_resources (org_id, links)
  values (workspace_id, $resource_seed$
[
  {
    "id": "00000000-0000-4000-8000-000000000001",
    "title": "New Brand kit",
    "description": "",
    "category": "Quick Links",
    "url": "https://drive.google.com/drive/folders/15aanxtWlmUmwG59ig9FZOVigdbbSu5Ml?usp=sharing",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000002",
    "title": "Logo Assets",
    "description": "",
    "category": "Quick Links",
    "url": "https://drive.google.com/drive/folders/1_9Wxx7seq4G__0OCuw8TjZpaaKJC4JA0?usp=sharing",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000003",
    "title": "Onboading PPT",
    "description": "",
    "category": "Quick Links",
    "url": "",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000004",
    "title": "Training Module",
    "description": "",
    "category": "Quick Links",
    "url": "",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000005",
    "title": "Mass Save Income Qual Link",
    "description": "",
    "category": "Quick Links",
    "url": "https://abodeem.jotform.com/240295069678065",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000006",
    "title": "Income Qual Chart",
    "description": "",
    "category": "Quick Links",
    "url": "https://www.masssave.com/en/residential/rebates-offers-services/income-based-offers/income-eligible-programs#eligibility",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000007",
    "title": "Meeting notes 10/29",
    "description": "",
    "category": "Quick Links",
    "url": "https://docs.google.com/document/d/1-UBmyp-r10A04SAjsiQy4BlcwbRs6MWIT88W6faZ5TQ/edit?usp=sharing",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000008",
    "title": "Mass save training",
    "description": "",
    "category": "Quick Links",
    "url": "https://masssave.com/HCLC",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000009",
    "title": "Map for Lowell",
    "description": "(download the HTML file and open it with browser)",
    "category": "Quick Links",
    "url": "https://drive.google.com/drive/folders/1uoU-zbyCBoJ1LoKi8eQrL1wc72iicKw0?usp=sharing",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000010",
    "title": "Map for Woburn",
    "description": "",
    "category": "Quick Links",
    "url": "https://drive.google.com/drive/folders/1Dqc0EnGvoNONvQ72dZGGhSwcA7WoIuQX?usp=sharing",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000011",
    "title": "Map for Boston",
    "description": "",
    "category": "Quick Links",
    "url": "https://drive.google.com/drive/folders/1EDdmOFZS2SoM2VuBQ_t0x1eZ9cnxDlq_?usp=drive_link",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000012",
    "title": "Map for Brockton",
    "description": "",
    "category": "Quick Links",
    "url": "https://drive.google.com/drive/folders/1263UwzJW2Vc_4anU_ZBPNdnZ47-Ovc-B?usp=sharing",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000013",
    "title": "Map for Worcester",
    "description": "",
    "category": "Quick Links",
    "url": "https://drive.google.com/drive/folders/16AU-iFHy1PcT_ImQmOwfTOE9UwKpIqiw?usp=sharing",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000014",
    "title": "Assessment link for COLT",
    "description": "Use for every sponsor of Mass save (Eversource, NG) utility except NG gas 857-465-5494",
    "category": "Quick Links",
    "url": "https://colt-scheduling-frontend-1084920944211.us-east1.run.app/ZeroGrid",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000015",
    "title": "Equity Zipcodes",
    "description": "",
    "category": "Quick Links",
    "url": "https://drive.google.com/file/d/11XHvjbFGmg8tChFxDSbeiYyGWusiMDX4/view?usp=sharing",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000016",
    "title": "CRM link",
    "description": "",
    "category": "Quick Links",
    "url": "https://zerogrid-crm-dev.vercel.app/auth",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000017",
    "title": "Training Handbook",
    "description": "",
    "category": "Quick Links",
    "url": "",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000018",
    "title": "Heat Loan Application",
    "description": "",
    "category": "Quick Links",
    "url": "https://www.myheatloan.com/landingpage",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000019",
    "title": "COSP number",
    "description": "Change of Service Provider (COSP) Call Abode Energy Management is 339-707-0918",
    "category": "Quick Links",
    "url": "",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000020",
    "title": "COLT CRM",
    "description": "Only admin access",
    "category": "Quick Links",
    "url": "https://airtable.com/app1daqbALNWtft0p/pagt7fbIgsIHsqlac?w9h1y%3Asort=eyJwZWxKNkJKMU85eGkyTXR6eiI6eyJjb2x1bW5JZCI6ImZsZFlNWHBLTXZrTEQ4VmVYIiwiYXNjZW5kaW5nIjp0cnVlfX0",
    "visibility": "internal",
    "adminOnly": true
  },
  {
    "id": "00000000-0000-4000-8000-000000000021",
    "title": "Turnkey Disclosure form",
    "description": "",
    "category": "Quick Links",
    "url": "https://drive.google.com/file/d/1EbvIkDtdk9d0xh7O3Wlxxat7z_-J1gIR/view?usp=sharing",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000022",
    "title": "Electrification agreement",
    "description": "",
    "category": "Quick Links",
    "url": "https://drive.google.com/file/d/1UZQsGNjz_f0IuKtljCn51kUF0_TzQGXp/view?usp=sharing",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000023",
    "title": "Mass Save QPL",
    "description": "",
    "category": "Quick Links",
    "url": "https://www.masssave.com/heat-pump-qualified-list",
    "visibility": "internal",
    "adminOnly": false
  },
  {
    "id": "00000000-0000-4000-8000-000000000024",
    "title": "COLT TURNKEY DRIVE",
    "description": "ONLY ADMINS (DONT OPEN)",
    "category": "Quick Links",
    "url": "https://docs.google.com/spreadsheets/d/1YZVWDR8GB75YOa3eXYchjvWvmi9nHNKOFqKy6CgRceE/edit?gid=355604868#gid=355604868",
    "visibility": "internal",
    "adminOnly": true
  }
]
$resource_seed$::jsonb)
  on conflict (org_id) do nothing;
end
$bootstrap$;
