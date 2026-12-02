export type TrainingBlock =
  | { type: "lead"; text: string }
  | { type: "heading"; text: string }
  | { type: "paragraph"; text: string; muted?: boolean }
  | {
      type: "list";
      ordered?: boolean;
      listType?: "decimal" | "lower-alpha";
      muted?: boolean;
      items: string[];
    }
  | { type: "callout"; variant?: "info" | "warn"; title: string; text?: string; items?: string[] }
  | {
      type: "table";
      headers: string[];
      rows: {
        cells: (
          string | { text: string; highlight?: boolean; rowSpan?: number; colSpan?: number }
        )[];
      }[];
    }
  | { type: "examples"; items: { label: string; value: string }[] };

export type TrainingModule = {
  id: string;
  title: string;
  draw: number;
  blocks: TrainingBlock[];
};

export type TrainingCourse = {
  id: string;
  version: string;
  title: string;
  shortTitle: string;
  emailSubjectTitle: string;
  subtitle: string;
  description: string;
  estimatedMinutes: number;
  passPercent: number;
  questionsPerAttempt: number;
  poolSize: number;
  defaultNotify: string[];
  footerNote: string;
  modules: TrainingModule[];
};

export const TRAINING_COURSES: TrainingCourse[] = [
  {
    id: "masssave-2026-residential-rebates",
    version: "2026.1",
    title: "Mass Save 2026 Residential Heat Pump Rebates & Financing",
    shortTitle: "Mass Save 2026 Rebates",
    emailSubjectTitle: "Mass Save 2026 training",
    subtitle: "2026 Program Year Rules, Rates, Bonuses & Paperwork",
    description:
      "Master 2026 Mass Save whole-home, partial-home, and basic rebate amounts, eligibility checklists, HPQPL/ICQPL rules, income-based offers, and 0% financing.",
    estimatedMinutes: 20,
    passPercent: 80,
    questionsPerAttempt: 20,
    poolSize: 40,
    defaultNotify: ["sarah@zerogridhomes.com", "info@zerogridhomes.com"],
    footerNote:
      "Content based on the Mass Save 2025–2027 Residential Rebates training (2026 program year). Program details can change, so always confirm current terms at MassSave.com.",
    modules: [
      {
        id: "m1",
        title: "Mass Save at a glance",
        draw: 1,
        blocks: [
          { type: "lead", text: "Who runs the program and why heat pumps are front and center." },
          {
            type: "paragraph",
            text: "**Mass Save®** is run jointly by Massachusetts' electric and natural gas utilities and energy efficiency service provider, called the **Sponsors**:",
          },
          {
            type: "list",
            items: [
              "Berkshire Gas",
              "Cape Light Compact",
              "Eversource",
              "Liberty",
              "National Grid",
              "Unitil",
            ],
          },
          {
            type: "paragraph",
            text: "Their shared goal is to help Massachusetts residents and businesses save money and energy and move the state toward a clean, energy-efficient future.",
          },
          { type: "heading", text: "2025–2027 Energy Efficiency Plan" },
          {
            type: "paragraph",
            text: "The Sponsors created a **Three-Year Energy Efficiency Plan** to support the Commonwealth's carbon-reduction goals. **Electrification is a top priority of this plan.** That's why heat pump rebates, income-based offers and 0% financing are so strong.",
          },
          {
            type: "callout",
            title: "Why this matters in a sale",
            text: "Most of our customers can stack a heat pump rebate with 0% HEAT Loan financing, and income-qualified customers may pay little or nothing. Knowing the rules lets you quote accurately and avoid rebate denials.",
          },
          {
            type: "callout",
            variant: "warn",
            title: "2026 rates are lower than 2025",
            text: "Several heat pump rebate amounts dropped on January 1, 2026. Always quote the **2026** numbers in Module 3.",
          },
        ],
      },
      {
        id: "m2",
        title: "Who is eligible",
        draw: 3,
        blocks: [
          {
            type: "lead",
            text: "Check these before you quote any whole-home or partial-home rebate.",
          },
          {
            type: "list",
            ordered: true,
            items: [
              "**Sponsor territory:** residential customers in Massachusetts where Berkshire Gas, Cape Light Compact, Eversource, Liberty, National Grid or Unitil is the Sponsor.",
              "**Installer:** equipment must be installed by a contractor participating in the **Mass Save Heat Pump Installer Network (HPIN)**. Residential heat pump rebates are *only* available through HPIN contractors (MassSave.com/HPIN).",
              "**Install dates:** installed between **January 1, 2026 and December 31, 2026**.",
              "**Qualified equipment:** listed on the Mass Save Heat Pump Qualified Products List (MassSave.com/HPQPL).",
              "**What it replaces (whole-home & partial-home):** equipment must be new and installed to replace **oil, propane, natural gas, or electric baseboard (resistance)** as the primary heating system.",
              "**Occupancy (whole-home & partial-home):** the home must be **occupied full-time during the winter heating season**.",
              "**Deadline:** rebate form and documents must be received by **February 28, 2027** for digital submissions. Mailed submissions must be postmarked no later than that date.",
            ],
          },
          {
            type: "callout",
            title: "Discovery checklist for every lead",
            text: "Who is their electric (and gas) Sponsor? What heats the home today? Is it lived in full-time all winter? Is the work happening in 2026?",
          },
          { type: "heading", text: "New construction" },
          {
            type: "paragraph",
            text: "Rebates may be available through the **New Construction program**. Questions: ResNewConstructionMA@icf.com.",
          },
          { type: "heading", text: "Renovations and additions" },
          {
            type: "paragraph",
            text: "Extensive renovations covering **50% or more of the original home**, or additions of **at least 500 sq ft total floor area**, may qualify through the **Renovations and Additions program**.",
          },
          {
            type: "list",
            ordered: true,
            items: [
              "Fill out the interest form **__before construction begins__**",
              "Schedule a preliminary home visit",
              "Receive an energy report",
              "Schedule a final inspection and receive incentives",
            ],
          },
          {
            type: "paragraph",
            muted: true,
            text: "Questions: 866-527-SAVE (7283) or RenovateAddMA@icf.com. More at MassSave.com/NewBuildings.",
          },
        ],
      },
      {
        id: "m3",
        title: "2026 rebate amounts",
        draw: 3,
        blocks: [
          { type: "lead", text: "The numbers you'll quote most often." },
          {
            type: "table",
            headers: ["Equipment", "Rebate type", "2025", "2026"],
            rows: [
              {
                cells: [
                  { text: "Air source heat pumps", rowSpan: 3 },
                  "Basic",
                  { text: "$250 per ton*", colSpan: 2, highlight: true },
                ],
              },
              {
                cells: [
                  "Partial-home",
                  "$1,250/ton, up to $10,000",
                  { text: "$1,125/ton, up to $8,500", highlight: true },
                ],
              },
              {
                cells: [
                  "Whole-home",
                  "$3,000/ton, up to $10,000",
                  { text: "$2,650/ton, up to $8,500", highlight: true },
                ],
              },
              {
                cells: [
                  "Air-to-water heat pumps",
                  "Whole-home",
                  "$3,000/ton, up to $10,000",
                  { text: "$2,650/ton, up to $8,500", highlight: true },
                ],
              },
              {
                cells: [
                  { text: "Ground source heat pumps (ENERGY STAR® certified)", rowSpan: 2 },
                  "Whole-home",
                  "$15,000 per home",
                  { text: "$13,500 per home", highlight: true },
                ],
              },
              {
                cells: ["Partial-home", "$2,000/ton", { text: "$2,000/ton", highlight: true }],
              },
            ],
          },
          {
            type: "paragraph",
            muted: true,
            text: "*Basic rebate valid only where Cape Light Compact, Eversource, National Grid or Unitil is the **electric** Sponsor. Air source and air-to-water efficiency requirements: see MassSave.com/HPQPL.",
          },
          { type: "heading", text: "How tons are calculated" },
          {
            type: "paragraph",
            text: "**Tons = AHRI cooling capacity ÷ 12,000 BTU** (1 ton = 12,000 BTU). Example: an AHRI-rated cooling capacity of 36,000 BTU is 3 tons.",
          },
          { type: "heading", text: "Worked examples (2026)" },
          {
            type: "examples",
            items: [
              { label: "3-ton whole-home ASHP: 3 × $2,650", value: "$7,950" },
              { label: "4-ton whole-home ASHP: 4 × $2,650 = $10,600, capped", value: "$8,500" },
              { label: "2-ton partial-home ASHP: 2 × $1,125", value: "$2,250" },
              { label: "2-ton basic (e.g., replacing an old heat pump): 2 × $250", value: "$500" },
              { label: "Whole-home ground source heat pump", value: "$13,500 flat" },
            ],
          },
          {
            type: "callout",
            variant: "warn",
            title: "Natural gas customers",
            text: "Customers with pre-existing natural gas heating are **not eligible for enhanced (income-based) rebates**. Standard rebates may still apply.",
          },
        ],
      },
      {
        id: "m4",
        title: "Whole-home requirements",
        draw: 3,
        blocks: [
          {
            type: "lead",
            text: "The highest rebate has the strictest rules. Miss one and the rebate can be denied.",
          },
          { type: "heading", text: "1. Heat pumps are the sole source of heat" },
          {
            type: "list",
            items: [
              "Sized to meet **90–120% of the total heating load** at the outdoor design temperature, per **ACCA Manual J** design conditions, throughout **100% of the conditioned space**.",
              "Manual J and/or Manual D documentation is required upon request.",
            ],
          },
          { type: "heading", text: "2. Remove or disconnect the old heating system" },
          { type: "paragraph", text: "The project must include **one** of these:" },
          {
            type: "list",
            ordered: true,
            items: [
              "Pre-existing heating system has been removed",
              "Pre-existing heating system has been disconnected from the panel",
              "Pre-existing thermostat(s) have been disconnected from **both** the system board and walls",
              "Pre-existing fuel line has been disconnected and capped",
            ],
          },
          {
            type: "paragraph",
            muted: true,
            text: 'Simply turning the old system off or leaving it as "backup" does not meet the requirement.',
          },
          { type: "heading", text: "3. The home is sufficiently weatherized" },
          { type: "paragraph", text: "Satisfy **at least one**:" },
          {
            type: "list",
            ordered: true,
            listType: "lower-alpha",
            items: [
              "Home was built during or after **2000**",
              "Home Energy Assessment report recommends **less than $1,000** of weatherization",
              "Weatherization recommendations made during or after **2013** have been completed",
            ],
          },
          {
            type: "paragraph",
            muted: true,
            text: "Supporting documentation required upon request.",
          },
          { type: "heading", text: "4. Metering, occupancy and paperwork" },
          {
            type: "list",
            items: [
              "Home must be **individually metered** and **occupied full-time** during the winter heating season.",
              "The **Whole-Home Heat Pump Verification Form** must be completed and signed by **both the customer and the contractor**.",
            ],
          },
          {
            type: "callout",
            title: "Set expectations early",
            text: "Tell whole-home customers up front that the old system has to come out or be disconnected, and that a verification inspection may happen.",
          },
        ],
      },
      {
        id: "m5",
        title: "Partial-home, basic & bonuses",
        draw: 3,
        blocks: [
          {
            type: "lead",
            text: "Options when a customer keeps their existing system, or doesn't fit whole-home.",
          },
          { type: "heading", text: "Partial-home rebate requirements" },
          {
            type: "list",
            items: [
              "Heat pumps must be the **primary heating source** during the heating season.",
              "**Integrated controls** must be installed for heating zones where propane, oil or natural gas will remain in use. Qualified controls: MassSave.com/ICQPL.",
            ],
          },
          {
            type: "paragraph",
            muted: true,
            text: "Integrated controls automatically switch between the heat pump and the fossil fuel system at a preset outdoor (switchover) temperature. They're required for partial-home projects that are not zone-for-zone replacements.",
          },
          { type: "heading", text: "$500 weatherization bonus (partial-home)" },
          {
            type: "list",
            items: [
              "Weatherization project cost must have **exceeded $1,000** and satisfied **all** weatherization recommendations from a Home Energy Assessment.",
              "Weatherization installed **no more than 6 months before or 12 months after** the heat pump installation.",
              "Customers are recommended to submit the **Certificate of Completion (COC)** in the Additional Documentation field of the online rebate application.",
              "Bonus form is given to the customer during the Home Energy Assessment, and the bonus is **issued directly to the customer**.",
            ],
          },
          { type: "heading", text: "$500 sizing bonus (partial-home)" },
          {
            type: "list",
            items: [
              "For **partial-home installations on or after August 1, 2025**.",
              "Heat pumps sized to meet **90–120% of the home's total heating load** per ACCA Manual J, covering **100% of the conditioned space**.",
              "The rebate and sizing bonus must be **applied for at the same time**, with the Manual J heating load calculation submitted with the application.",
            ],
          },
          { type: "heading", text: "Basic heat pump rebate: $250 per ton" },
          {
            type: "paragraph",
            text: "For installations on or after August 1, 2025 that **do not replace** oil, propane, natural gas or electric resistance heating. Eligible projects include:",
          },
          {
            type: "list",
            items: [
              "Heat pumps replacing existing heat pumps",
              "Heat pumps in previously unconditioned spaces",
              "Homes not occupied year-round (e.g., vacation homes)",
              "Heat pumps that don't meet whole-home or partial-home requirements",
              "Heat pumps used for cooling only",
            ],
          },
          {
            type: "paragraph",
            muted: true,
            text: "Only where Cape Light Compact, Eversource, National Grid or Unitil is the **electric** Sponsor.",
          },
        ],
      },
      {
        id: "m6",
        title: "Equipment & paperwork",
        draw: 2,
        blocks: [
          {
            type: "lead",
            text: "Qualified equipment and a clean invoice are what get rebates paid.",
          },
          { type: "heading", text: "Heat Pump Qualified Products List (HPQPL)" },
          {
            type: "paragraph",
            text: "At MassSave.com/HPQPL, first select the equipment type (air source, air source high velocity, air-to-water, ground source/geothermal, VRF). Then use the search tool or download the spreadsheet to filter by **rebate type, unit model number, AHRI number, brand and heating capacity**.",
          },
          {
            type: "callout",
            variant: "warn",
            title: "Important HPQPL notices",
            items: [
              "As of **January 1, 2026**, residential and light commercial systems with a global warming potential (GWP) **above 700**, including systems using **R-410A** refrigerant, were removed from the HPQPL.",
              'Systems marked **"No - DS"** (dropped after an AHRI data change) only qualified if installed on or before March 31, 2026. They are **not eligible** for installs from April 1, 2026.',
            ],
          },
          {
            type: "paragraph",
            text: "**Air-to-water heat pumps (residential)** must have a minimum COP of 1.7 delivering 110°F water at 5°F outside, fully displace existing hydronic heating, and be at most 6 tons nominal capacity.",
          },
          { type: "heading", text: "Rebate invoice checklist" },
          {
            type: "paragraph",
            text: "A sample invoice is at MassSave.com/HPIN. The invoice must show:",
          },
          {
            type: "list",
            items: [
              "Installation **date** and installation **address**",
              "Contractor information, including the **HPIN Company ID**",
              "**Outdoor and indoor** model numbers (and AHRI certificate number)",
              "**Integrated control model number(s)**, required for partial-displacement projects",
              "**Total install cost for each system**",
              "Costs that aren't HEAT Loan or rebate eligible **itemized separately** (e.g., removal of the old boiler)",
              "Mass Save rebate amount and type (whole-home or partial-home), required if the contractor is the designated rebate payee",
            ],
          },
        ],
      },
      {
        id: "m7",
        title: "Income-based offers & financing",
        draw: 3,
        blocks: [
          {
            type: "lead",
            text: "For many customers, these make the project affordable. Always ask.",
          },
          {
            type: "table",
            headers: ["Income eligible", "Enhanced incentive (moderate income)"],
            rows: [
              {
                cells: [
                  "< 60% area median income, or receives fuel assistance",
                  "61%–80% state or area median income",
                ],
              },
              {
                cells: [
                  "No-cost electrification: **100% of total install cost** when delivered through Massachusetts **Community Action Program (CAP) agencies**",
                  "**Turnkey, no-cost electrification OR a $16,000 enhanced rebate** (enhanced rebate depends on weatherization). Verify eligibility at MassSave.com/Enhanced. Cape Light Compact customers call 800-797-6699.",
                ],
              },
            ],
          },
          {
            type: "callout",
            variant: "warn",
            title: "Gas heat is excluded",
            text: "Customers heating with natural gas are **not eligible for enhanced heat pump rebates**, or for heat pumps and pre-electrification barrier mitigation through the turnkey offering.",
          },
          { type: "heading", text: "Income limit examples (2025–2026 heating season)" },
          {
            type: "table",
            headers: ["Household members", "Income eligible", "Enhanced incentive"],
            rows: [
              { cells: ["1", "≤ $51,777", "$51,778 – $69,036"] },
              { cells: ["2", "≤ $67,709", "$67,710 – $90,279"] },
              { cells: ["3", "≤ $83,641", "$83,642 – $111,522"] },
              { cells: ["4", "≤ $99,573", "$99,574 – $132,764"] },
              { cells: ["5", "≤ $115,504", "$115,505 – $154,006"] },
              { cells: ["6", "≤ $131,436", "$131,437 – $175,248"] },
            ],
          },
          {
            type: "paragraph",
            muted: true,
            text: "Full table (up to 10 members) at MassSave.com/Income.",
          },
          { type: "heading", text: "No-cost turnkey delivery (moderate income)" },
          {
            type: "paragraph",
            text: "Up to a no-cost, fully managed home energy improvement package. It can include weatherization, pre-weatherization barrier mitigation (knob and tube, vermiculite, mold, etc.), air source heat pumps, and pre-electrification barrier mitigation such as electric panel upgrades.",
          },
          { type: "heading", text: "2026 HEAT Loan" },
          {
            type: "list",
            items: [
              "Up to **$25,000** for energy-efficient home upgrades (limit may vary by lender)",
              "**0% interest** for qualifying customers",
              "Contractor must participate in the **Heat Pump Installer Network** to offer it for heat pump installations. More at MassSave.com/HEATLoan.",
            ],
          },
          { type: "heading", text: "Energy Saver Home Loan Program (ESHLP)" },
          {
            type: "list",
            items: [
              "Low-interest financing from **$10,000 up to $100,000**",
              "Eligibility: **less than 135% of area median income**",
              "Project must achieve at least a **20% energy reduction**",
              "**Can be used in addition to the HEAT Loan**",
              "Contractors must be approved for the Energy Saver program (massclimatebank.com)",
            ],
          },
        ],
      },
      {
        id: "m8",
        title: "More incentives, HPIN & contacts",
        draw: 2,
        blocks: [
          {
            type: "lead",
            text: "Extra savings to mention, program rules for us as an installer, and who to call.",
          },
          { type: "heading", text: "Heat pump water heaters" },
          {
            type: "list",
            items: [
              "**$750 instant discount** on an eligible heat pump water heater",
              "**Up to $1,500** for an eligible split-system heat pump water heater",
              "Bought through a participating distributor or retailer to get the instant rebate. The new marketplace (HPWH.MassSave.com) offers instant discounts and an optional fixed-fee installation package.",
            ],
          },
          { type: "heading", text: "Other residential rebates" },
          {
            type: "paragraph",
            text: "Insulation and air sealing, windows, clothes dryers, clothes washers, ENERGY STAR electric cooktops, dehumidifier recycling, battery-powered lawn equipment and pool pumps. Window rebates require products on Mass Save's window qualified list.",
          },
          { type: "heading", text: "Heat Pump Installer Network (HPIN)" },
          {
            type: "paragraph",
            text: "HPIN membership gives contractors access to rebates and financing, leads and referrals, marketing support and technical resources.",
          },
          {
            type: "list",
            items: [
              "**Remaining active:** all installers must complete the assigned Cold Climate Heat Pump trainings in the Mass Save Heating & Cooling Learning Center (Heat Pump Basics, Integrated Controls 101, Weatherization 101, Mass Save Program Overview). The Learning Center is free and online 24/7 at MassSave.com/HCLC.",
              "**HPIN Office Hours:** the second Wednesday of every month, 8–9 a.m., online (link in the monthly newsletter).",
              "**Logos:** the HPIN logo is available to contractors who sign the Participation Agreement Addendum, and marketing using it must be reviewed and approved before distribution. The **Mass Save logo may not be used** in promotions or advertising without the Sponsors' prior express written consent.",
            ],
          },
          { type: "heading", text: "Commercial, good to know" },
          {
            type: "paragraph",
            text: "2026 commercial prescriptive rebates are $2,000/ton (ASHP), $2,800/ton (VRF) and $3,600/ton (ground source). Rebate Commitment Letters are valid up to six months. Refer commercial leads to MassSave.com/Commercial.",
          },
          { type: "heading", text: "Contacts" },
          {
            type: "table",
            headers: ["Need", "Contact"],
            rows: [
              { cells: ["General program questions", "HVAC@MassSave.com · 833-664-0348"] },
              {
                cells: [
                  "Residential rebate questions & status",
                  "MARebates@resource-innovations.com · 888-855-0340",
                ],
              },
              {
                cells: [
                  "Commercial rebate questions",
                  "MACommercialRebates@resource-innovations.com",
                ],
              },
            ],
          },
          {
            type: "paragraph",
            muted: true,
            text: "Resources: MassSave.com/HeatPump · /Enhanced · /HEATLoan · /HeatingCalculator · /HPQPL · /ICQPL · /HPIN · /HCLC",
          },
        ],
      },
    ],
  },
  {
    id: "heat-pump-value-proposition",
    version: "2026.1",
    title: "Heat Pump Value Proposition: Selling the Benefits",
    shortTitle: "Heat Pump Value Proposition",
    emailSubjectTitle: "Heat Pump Value Proposition",
    subtitle: "Consultative Selling, Convenience, Operating Costs & Emissions",
    description:
      "Learn how to position heat pumps with homeowners using Mass Save's 4-step consultative approach, convenience & zoning benefits, honest fuel-cost comparisons, and emissions facts.",
    estimatedMinutes: 20,
    passPercent: 80,
    questionsPerAttempt: 20,
    poolSize: 42,
    defaultNotify: ["sarah@zerogridhomes.com", "info@zerogridhomes.com"],
    footerNote:
      "Content based on the Mass Save Heat Pump Value Proposition training (August 2022). Cost and savings figures are examples from that training, so use the Mass Save Heating Comparison Calculator for current numbers.",
    modules: [
      {
        id: "m1",
        title: "The program & this training",
        draw: 2,
        blocks: [
          {
            type: "lead",
            text: "What the Mass Save Heating & Cooling Program does, how it's funded, and what this course is for.",
          },
          {
            type: "paragraph",
            text: "Mass Save® is run by the **Sponsors**: Berkshire Gas, Cape Light Compact, Eversource, Liberty, National Grid and Unitil. Their shared goal is to help Massachusetts residents and businesses save money and energy.",
          },
          { type: "heading", text: "The Heating & Cooling Program supports contractors with:" },
          {
            type: "list",
            items: [
              "Rebates and financing",
              "Marketing materials",
              "Technical resources",
              "Program support",
            ],
          },
          { type: "heading", text: "Where incentive funding comes from" },
          {
            type: "list",
            items: [
              "It's paid for by a **charge on customers' natural gas and electricity bills**.",
              "That money is **reinvested into our communities** through energy efficiency.",
              "Because of this, the Sponsors are **required to keep rebate programs cost-effective**.",
            ],
          },
          { type: "heading", text: "About this training" },
          {
            type: "paragraph",
            text: "This course shares **best practices for guiding customers toward heat pumps** as a heating and cooling solution. It is **not** meant to replace industry or technical training.",
          },
          { type: "paragraph", text: "Its goals are to:" },
          {
            type: "list",
            items: [
              "Share best practices the Sponsors have seen work",
              "Highlight the main factors in a customer's decision",
              "Take an in-depth look at the customer benefits of heat pumps",
            ],
          },
          {
            type: "callout",
            variant: "warn",
            title: "About the numbers in this course",
            text: "The source training is from August 2022. Fuel prices, savings examples and grid figures are from that time. Use them to understand the patterns, and run the Mass Save Heating Comparison Calculator for current numbers for a specific customer.",
          },
        ],
      },
      {
        id: "m2",
        title: "Customer motivation",
        draw: 4,
        blocks: [
          { type: "lead", text: "Start with what the customer cares about, not the equipment." },
          { type: "heading", text: "The consultative approach: four steps" },
          {
            type: "table",
            headers: ["Step", "What you do"],
            rows: [
              { cells: ["**1. Research**", "Determine the customer's motivations"] },
              {
                cells: [
                  "**2. Investigation**",
                  "Inspect the home and ask questions to uncover their needs",
                ],
              },
              { cells: ["**3. Solution**", "Demonstrate how heat pumps meet those needs"] },
              { cells: ["**4. Commitment**", "Close the deal and follow through"] },
            ],
          },
          { type: "heading", text: "Customer decision factors" },
          {
            type: "list",
            ordered: true,
            items: [
              "Lower-cost heating and air conditioning",
              "Lower-carbon heating and air conditioning",
              "Using one unit to heat and cool",
              "Increased comfort",
              "Increased control over home temperature",
            ],
          },
          {
            type: "paragraph",
            muted: true,
            text: "Every customer weighs these differently. Your Research and Investigation steps tell you which ones to lead with.",
          },
          { type: "heading", text: "Customers are happy with heat pumps" },
          {
            type: "paragraph",
            text: '**93%** of customers who installed heat pumps to heat their homes are **satisfied or very satisfied** with their performance. The words customers use most include "heat," "quiet," "works," "efficient," "comfortable" and "cooling."',
          },
          {
            type: "list",
            muted: true,
            items: [
              '"Major efficiency and savings achieved." (Millis, MA)',
              '"Looks good, lower heating costs, as well as adding A/C." (Plymouth, MA)',
              '"It\'s quieter and warmer than I expected!" (Lincoln, MA)',
            ],
          },
          { type: "heading", text: "How the Sponsors market heat pumps" },
          {
            type: "paragraph",
            text: "Their consumer campaign uses three words: **Clean, Comfy, Quiet**. It focuses on four benefits:",
          },
          {
            type: "list",
            items: [
              "**Cost:** compared with heating and cooling with oil, propane or electric baseboard (resistance), heat pumps can save money on energy bills.",
              "**Flexibility:** they can be installed with or without ductwork and can heat and cool a single room or the whole home.",
              "**Comfort & convenience:** heating, cooling and dehumidification in one system.",
              "**Greenhouse gas emissions:** heat pumps emit less, which is better for the environment.",
            ],
          },
          { type: "heading", text: "Potential challenges you'll hear" },
          {
            type: "list",
            items: [
              "Lack of familiarity with heat pumps",
              "Upfront and installation costs",
              "Misconceptions about cold-climate performance",
            ],
          },
          { type: "heading", text: "High-level talking points" },
          {
            type: "list",
            items: [
              "Tens of thousands of Massachusetts residents have already installed heat pumps.",
              "**Cold-climate heat pumps are ready to supply 100% of a home's heating load.**",
              "Heat pumps can dramatically improve comfort throughout the home.",
              "The Sponsors of Mass Save offer incentives and resources.",
            ],
          },
        ],
      },
      {
        id: "m3",
        title: "Leading with convenience",
        draw: 3,
        blocks: [
          {
            type: "lead",
            text: "One system that heats, cools, dehumidifies and filters, with control room by room.",
          },
          { type: "heading", text: "A heating system that also provides air conditioning" },
          {
            type: "paragraph",
            text: "**Heating mode:** the heat comes from the outside air, which is heated by the sun, even when it's cold outside. In the Sponsors' example, about **70% of the heat delivered comes from the outside air** and about **30% comes from electricity**.",
          },
          {
            type: "paragraph",
            text: "**Cooling mode:** the heat pump takes heat from the **inside air** and moves it outside. It isn't bringing in cold. It's removing (pumping) heat out of the home.",
          },
          {
            type: "callout",
            title: "Easy way to explain it",
            text: '"A heat pump doesn\'t burn anything to make heat. It moves heat that already exists: from outdoors into your home in winter, and from your home to outdoors in summer."',
          },
          { type: "heading", text: "Multi-functional units" },
          {
            type: "list",
            items: [
              "High-efficiency heating",
              "High-efficiency air conditioning",
              "Dehumidification",
              "Air filtration",
            ],
          },
          { type: "heading", text: "Increased control" },
          {
            type: "paragraph",
            text: "When installed with **multiple indoor units**, heat pumps allow **room-by-room temperature control**. Zoning also lets you **fix deficiencies in the existing distribution system**, like rooms the old system never heated or cooled well.",
          },
        ],
      },
      {
        id: "m4",
        title: "Cost & energy savings",
        draw: 5,
        blocks: [
          {
            type: "lead",
            text: "How heat pumps compare on operating cost, and how to set honest expectations.",
          },
          { type: "heading", text: "Heat pumps are highly cost-competitive" },
          {
            type: "paragraph",
            text: "The Sponsors compared yearly heating costs for a home using **60 million BTU per year**, with fossil fuel equipment at 82% efficiency (2022 prices):",
          },
          {
            type: "table",
            headers: ["Fuel", "Price used", "Annual estimate"],
            rows: [
              { cells: ["Electric resistance", "$0.28/kWh", "$5,744"] },
              { cells: ["Propane", "$3.90/gal", "$3,413"] },
              { cells: ["Oil", "$5.00/gal", "$2,906"] },
              {
                cells: [
                  { text: "Heat pump", highlight: true },
                  "$0.28/kWh",
                  { text: "$2,100", highlight: true },
                ],
              },
              { cells: ["Natural gas", "$1.77/therm", "$1,425"] },
            ],
          },
          {
            type: "paragraph",
            text: "Heat pump efficiency is measured by **coefficient of performance (COP)**: units of heat delivered per unit of electricity used. Electric resistance has a COP of 1. The heat pump in this example:",
          },
          {
            type: "table",
            headers: ["Outdoor temp", "−15°F", "5°F", "17°F", "47°F", "60°F"],
            rows: [{ cells: ["**COP**", "1.8", "2.02", "2.25", "3.74", "3.74"] }],
          },
          {
            type: "paragraph",
            muted: true,
            text: "COP drops as it gets colder, but even at −15°F this heat pump delivers 1.8 units of heat for every unit of electricity.",
          },
          { type: "heading", text: "Heating Comparison Calculator (HCC)" },
          {
            type: "paragraph",
            text: "Customers considering an upgrade can use the **Mass Save Heating Comparison Calculator** (masssave.com/saving/heating-comparison-calculator) to see how a high-efficiency system affects their **heating costs and carbon emissions**. It asks for ZIP code, square footage, existing heating system and fuel, annual fuel use, and existing cooling system.",
          },
          { type: "heading", text: "Four example homes (from the HCC, 2022)" },
          {
            type: "table",
            headers: ["Example", "Current heat", "Est. annual cost savings", "Est. emissions cut"],
            rows: [
              { cells: ["1,900 sq ft, Dedham", "Oil boiler (~$2,300/yr)", "10%–47%", "3–5 tons"] },
              {
                cells: [
                  "2,600 sq ft, Ludlow",
                  "Propane furnace (~$3,100/yr)",
                  "25%–65%",
                  "1.5–3.5 tons",
                ],
              },
              {
                cells: ["2,100 sq ft, Watertown", "Gas furnace (~$1,600/yr)", "0%–15%", "1–3 tons"],
              },
              {
                cells: [
                  "1,800 sq ft, Shrewsbury",
                  "Electric resistance (~$2,800/yr)",
                  "30%–65%",
                  "1–2.5 tons",
                ],
              },
            ],
          },
          {
            type: "list",
            items: [
              "**Oil:** a ground source heat pump saved the most ($1,096/yr). A ductless air source heat pump saved $515/yr, and a new oil boiler only $154/yr.",
              "**Propane:** ground source saved $2,006/yr and ductless air source $1,421/yr.",
              "**Gas:** air source heat pumps **cost more to run** than the gas furnace (−$285 to −$708/yr), but still cut emissions. Only ground source saved money ($234/yr).",
              "**Electric resistance:** air-to-water saved $1,736/yr, ground source $1,674/yr and ductless air source $1,311/yr.",
            ],
          },
          {
            type: "callout",
            variant: "warn",
            title: "Be honest with natural gas customers",
            text: "Savings depend heavily on the fuel being replaced. The strongest cost story is for electric resistance, propane and oil customers. For gas customers, lead with comfort, cooling and emissions, not bill savings.",
          },
          { type: "heading", text: "Cost considerations" },
          {
            type: "list",
            items: [
              "**Efficiency first:** weatherize the home so the heat pump has a smaller load to meet.",
              "**Full vs. partial displacement:** how much of the heating load the heat pump carries changes the savings.",
              "**Electric usage:** the customer's electric bill will go up even as their fuel bill goes down. Set that expectation up front.",
            ],
          },
        ],
      },
      {
        id: "m5",
        title: "Equipment flexibility",
        draw: 4,
        blocks: [
          {
            type: "lead",
            text: "There's no one-size-fits-all heat pump. Match the system to the home.",
          },
          { type: "heading", text: "Designing the system" },
          {
            type: "list",
            items: [
              "**Isolated wings** will likely need their own heat pump.",
              "**Multi-split max:** use no more than **three indoor heads per outdoor unit** to prevent short cycling.",
              "**Bedrooms:** make sure heat can reach each bedroom.",
              "**Right-sizing:** each zone must be right-sized.",
              "**Supplemental heat:** use it in specific spots where needed, such as mud rooms.",
            ],
          },
          { type: "heading", text: "Which system fits?" },
          {
            type: "table",
            headers: ["System", "Best for"],
            rows: [
              {
                cells: [
                  "**Ductless (mini-split) air source**",
                  "Homes without existing ductwork. Homes with rooms that always seem too hot or too cold.",
                ],
              },
              {
                cells: [
                  "**Ducted (central) air source**",
                  "Replacing a central air conditioner or furnace. Homes that already have ducts, or where the owner plans to install ductwork.",
                ],
              },
              {
                cells: [
                  "**Combination**",
                  "Mixing ducted and ductless units to fit the home's constraints. Mini-split flexibility can fit nearly any home's needs.",
                ],
              },
              {
                cells: [
                  "**Ground source (geothermal)**",
                  "Homes with ducts (or planned ductwork) **and enough outdoor space** for the ground loop.",
                ],
              },
            ],
          },
          { type: "heading", text: "Displacement vs. replacement" },
          {
            type: "table",
            headers: ["Displacement (partial load)", "Replacement (full load)"],
            rows: [
              {
                cells: [
                  "Heats only part of the home, or serves only part of the load. Leaves or creates supplemental heat.",
                  "Heats the entire home at full load.",
                ],
              },
            ],
          },
          { type: "heading", text: "Displacement strategy" },
          {
            type: "paragraph",
            text: "Some customers won't choose a whole-home system. Partial-home installs still have real benefits:",
          },
          {
            type: "list",
            items: [
              "**Most heating hours are above 15°F**, so a partial-home heat pump can still be an effective primary heat source, especially in the shoulder seasons.",
              "Customers keep their existing system as a **backup for redundancy**, which many find reassuring.",
            ],
          },
        ],
      },
      {
        id: "m6",
        title: "Environmental impact & wrap-up",
        draw: 2,
        blocks: [
          {
            type: "lead",
            text: "Why electrification matters for Massachusetts, and the four benefits to remember.",
          },
          { type: "heading", text: "Climate policy and goals" },
          {
            type: "paragraph",
            text: "In **March 2021**, Massachusetts signed into law **Chapter 8 of the Acts of 2021**, *An Act Creating a Next Generation Roadmap for Massachusetts Climate Policy*. It sets a goal of **net-zero greenhouse gas emissions by 2050**.",
          },
          { type: "heading", text: "Heat pumps are significantly less carbon intensive" },
          {
            type: "paragraph",
            text: "Comparing yearly emissions at each outdoor temperature, **ground source heat pumps produce the least CO₂**, followed by **air source heat pumps**. Electric resistance, oil, propane and natural gas all produce much more.",
          },
          { type: "heading", text: "The grid is getting cleaner" },
          {
            type: "paragraph",
            text: "The New England fuel mix shown in the training was 57% natural gas, 27% nuclear, 9% renewables, 6% hydro and 1% coal. The grid will become cleaner over time, and because heat pumps run on electricity, they can **pair with renewable energy** such as solar. That means a heat pump's emissions keep falling.",
          },
          { type: "heading", text: "The four primary benefits" },
          {
            type: "list",
            ordered: true,
            items: [
              "**Cost**",
              "**Flexibility**",
              "**Comfort & convenience**",
              "**Greenhouse gas emissions**",
            ],
          },
          { type: "heading", text: "Questions?" },
          {
            type: "paragraph",
            text: "Mass Save Heating and Cooling Program Team: **(833) 664-0348** · **HVAC@MassSave.com**",
          },
        ],
      },
    ],
  },
];

export function getTrainingCourse(courseId: string): TrainingCourse | undefined {
  return TRAINING_COURSES.find((course) => course.id === courseId);
}
