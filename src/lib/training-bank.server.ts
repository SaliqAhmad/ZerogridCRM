import { getTrainingCourse } from "./training-courses";

export type TrainingQuestionBankEntry = {
  id: string;
  moduleId: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
};

const MASS_SAVE_2026_POOL: TrainingQuestionBankEntry[] = [
  // m1
  {
    id: "Q01",
    moduleId: "m1",
    prompt: "Which of these is NOT a Mass Save Sponsor?",
    options: ["Eversource", "Cape Light Compact", "Xcel Energy", "Unitil"],
    correctIndex: 2,
    explanation:
      "The Sponsors are Berkshire Gas, Cape Light Compact, Eversource, Liberty, National Grid and Unitil.",
  },
  {
    id: "Q02",
    moduleId: "m1",
    prompt: "What is a top priority of the Mass Save 2025–2027 Energy Efficiency Plan?",
    options: [
      "Expanding natural gas service",
      "Electrification",
      "Rooftop solar installation",
      "Replacing windows statewide",
    ],
    correctIndex: 1,
    explanation: "The plan states that electrification is a top priority.",
  },
  // m2
  {
    id: "Q03",
    moduleId: "m2",
    prompt: "Residential heat pump rebates are only available when the heat pump is installed by:",
    options: [
      "Any Massachusetts-licensed HVAC contractor",
      "The homeowner, with a permit",
      "A contractor participating in the Mass Save Heat Pump Installer Network (HPIN)",
      "The utility's own installers",
    ],
    correctIndex: 2,
    explanation:
      "Residential heat pump rebates are only available for installs by HPIN contractors.",
  },
  {
    id: "Q04",
    moduleId: "m2",
    prompt: "To qualify for a 2026 residential rebate, the equipment must be installed:",
    options: [
      "Between January 1, 2026 and December 31, 2026",
      "Any time before February 28, 2027",
      "Between August 1, 2025 and July 31, 2026",
      "Within 12 months of the Home Energy Assessment",
    ],
    correctIndex: 0,
    explanation: "2026 rebates cover installations from January 1 through December 31, 2026.",
  },
  {
    id: "Q05",
    moduleId: "m2",
    prompt: "What is the deadline for a 2026 residential rebate submission?",
    options: [
      "December 31, 2026",
      "January 31, 2027",
      "February 28, 2027 (received digitally, or postmarked if mailed)",
      "90 days after installation",
    ],
    correctIndex: 2,
    explanation:
      "Rebate forms and documents must be received by February 28, 2027, or postmarked by then if mailed.",
  },
  {
    id: "Q06",
    moduleId: "m2",
    prompt:
      "For whole-home and partial-home rebates, the new heat pump must replace which primary heating fuel(s)?",
    options: [
      "Oil or propane only",
      "Oil, propane, natural gas or electric baseboard (resistance)",
      "Any heating system, including an existing heat pump",
      "Natural gas only",
    ],
    correctIndex: 1,
    explanation:
      "Equipment must replace oil, propane, natural gas or electric baseboard (resistance) as the primary heating system.",
  },
  {
    id: "Q07",
    moduleId: "m2",
    prompt: "A customer is planning a 650 sq ft addition. What should you tell them?",
    options: [
      "Apply for the whole-home rebate after construction",
      "They may qualify through Renovations and Additions, and must fill out the interest form before construction begins",
      "Additions are never eligible for incentives",
      "Only the basic $250/ton rebate applies",
    ],
    correctIndex: 1,
    explanation:
      "Additions of 500+ sq ft may qualify through Renovations and Additions. The interest form must be submitted before construction begins.",
  },
  {
    id: "Q08",
    moduleId: "m2",
    prompt:
      "A customer's summer cottage is empty from November through April. Which heat pump rebate could apply?",
    options: ["Whole-home", "Partial-home", "Basic ($250 per ton)", "Enhanced $16,000 rebate"],
    correctIndex: 2,
    explanation:
      "Whole- and partial-home rebates require full-time winter occupancy. Homes not occupied year-round fall under the basic rebate.",
  },
  // m3
  {
    id: "Q09",
    moduleId: "m3",
    prompt: "What is the 2026 whole-home air source heat pump rebate?",
    options: [
      "$3,000 per ton, up to $10,000",
      "$2,650 per ton, up to $8,500",
      "$1,125 per ton, up to $8,500",
      "$250 per ton",
    ],
    correctIndex: 1,
    explanation: "In 2026, whole-home ASHP rebates are $2,650 per ton, up to $8,500.",
  },
  {
    id: "Q10",
    moduleId: "m3",
    prompt: "How are tons calculated for rebate purposes?",
    options: [
      "Heating capacity at 5°F ÷ 10,000 BTU",
      "Square footage ÷ 500",
      "AHRI cooling capacity ÷ 12,000 BTU",
      "Number of indoor heads",
    ],
    correctIndex: 2,
    explanation: "Tons = AHRI cooling capacity divided by 12,000 BTU.",
  },
  {
    id: "Q11",
    moduleId: "m3",
    prompt:
      "A qualifying 3-ton whole-home air source heat pump is installed in 2026. What is the rebate?",
    options: ["$9,000", "$7,950", "$3,375", "$8,500"],
    correctIndex: 1,
    explanation: "3 tons × $2,650 = $7,950, which is under the $8,500 cap.",
  },
  {
    id: "Q12",
    moduleId: "m3",
    prompt:
      "A qualifying 2-ton partial-home air source heat pump is installed in 2026. What is the base rebate (before any bonuses)?",
    options: ["$2,500", "$500", "$2,250", "$5,300"],
    correctIndex: 2,
    explanation: "2 tons × $1,125 = $2,250.",
  },
  {
    id: "Q13",
    moduleId: "m3",
    prompt: "A 4-ton whole-home air source heat pump is installed in 2026. What is the rebate?",
    options: ["$10,600", "$10,000", "$8,500", "$12,000"],
    correctIndex: 2,
    explanation: "4 × $2,650 = $10,600, but the 2026 cap is $8,500.",
  },
  {
    id: "Q14",
    moduleId: "m3",
    prompt: "What is the 2026 whole-home ground source heat pump rebate?",
    options: ["$15,000 per home", "$13,500 per home", "$2,000 per ton", "$2,650 per ton"],
    correctIndex: 1,
    explanation: "Whole-home GSHP is a flat $13,500 per home in 2026 (down from $15,000 in 2025).",
  },
  // m4
  {
    id: "Q15",
    moduleId: "m4",
    prompt: "For a whole-home rebate, how must the heat pumps be sized?",
    options: [
      "To meet 90–120% of the total heating load at the outdoor design temperature (ACCA Manual J), throughout 100% of the conditioned space",
      "To cover at least 50% of the home's square footage",
      "To match the old boiler's BTU rating",
      "To meet 100% of the cooling load only",
    ],
    correctIndex: 0,
    explanation:
      "Whole-home systems must meet 90–120% of the total heating load per Manual J across 100% of the conditioned space.",
  },
  {
    id: "Q16",
    moduleId: "m4",
    prompt:
      "Which of these does NOT meet the whole-home requirement to remove or disconnect the pre-existing heating system?",
    options: [
      "The old system was disconnected from the panel",
      "The fuel line was disconnected and capped",
      "The old boiler stays connected but is turned off at the thermostat as a backup",
      "The thermostats were disconnected from both the system board and walls",
    ],
    correctIndex: 2,
    explanation:
      "The old system must be removed, disconnected from the panel, have its thermostats disconnected from board and walls, or have its fuel line capped. Turning it off is not enough.",
  },
  {
    id: "Q17",
    moduleId: "m4",
    prompt: "Which home meets the whole-home weatherization requirement?",
    options: [
      "Built in 1985 with no Home Energy Assessment",
      "Built in 2004",
      "Home Energy Assessment recommended $2,500 of weatherization that hasn't been done",
      "Weatherization recommendations from 2010 were completed",
    ],
    correctIndex: 1,
    explanation:
      "Homes built during or after 2000 qualify. Other paths: HEA recommends under $1,000 of work, or recommendations made in or after 2013 are completed.",
  },
  {
    id: "Q18",
    moduleId: "m4",
    prompt: "Who must sign the Whole-Home Heat Pump Verification Form?",
    options: [
      "The customer only",
      "The contractor only",
      "Both the customer and the contractor",
      "The utility inspector",
    ],
    correctIndex: 2,
    explanation: "The form must be completed and signed by both the customer and the contractor.",
  },
  {
    id: "Q19",
    moduleId: "m4",
    prompt: "Which is a whole-home rebate requirement?",
    options: [
      "The home must be individually metered and occupied full-time during the winter heating season",
      "The home must be at least 2,000 sq ft",
      "The customer must use the HEAT Loan",
      "The heat pumps must be ground source",
    ],
    correctIndex: 0,
    explanation:
      "Whole-home projects require individually metered homes occupied full-time in winter.",
  },
  // m5
  {
    id: "Q20",
    moduleId: "m5",
    prompt: "For a partial-home rebate, the heat pump must be used as:",
    options: [
      "The sole source of heat",
      "The primary heating source during the heating season",
      "A cooling-only system",
      "Backup heat only",
    ],
    correctIndex: 1,
    explanation:
      "Partial-home requires the heat pump to be the primary heating source. Sole source is the whole-home rule.",
  },
  {
    id: "Q21",
    moduleId: "m5",
    prompt:
      "A partial-home project leaves the oil boiler serving some zones. What else is required?",
    options: [
      "Nothing extra",
      "An integrated control from the Mass Save qualified list (ICQPL) for those zones",
      "A second outdoor unit",
      "Removing the oil tank",
    ],
    correctIndex: 1,
    explanation:
      "Integrated controls are required for zones where propane, oil or natural gas remain in use.",
  },
  {
    id: "Q22",
    moduleId: "m5",
    prompt: "To get the $500 weatherization bonus, when must the weatherization be installed?",
    options: [
      "Any time in the same calendar year",
      "No more than 6 months before or 12 months after the heat pump installation",
      "Only before the heat pump installation",
      "Within 30 days of the heat pump installation",
    ],
    correctIndex: 1,
    explanation:
      "The window is no more than 6 months before or 12 months after the heat pump install. The project must also exceed $1,000 and complete all HEA recommendations.",
  },
  {
    id: "Q23",
    moduleId: "m5",
    prompt: "Who receives the $500 weatherization bonus?",
    options: [
      "The contractor",
      "The weatherization vendor",
      "The customer directly",
      "It's applied to the HEAT Loan balance",
    ],
    correctIndex: 2,
    explanation: "The bonus is issued directly to the customer.",
  },
  {
    id: "Q24",
    moduleId: "m5",
    prompt: "What is required to receive the $500 sizing bonus on a partial-home installation?",
    options: [
      "Heat pumps sized to 90–120% of the home's total heating load (Manual J) covering 100% of the conditioned space, applied for together with the rebate",
      "Any system over 3 tons",
      "A Home Energy Assessment within the last year",
      "Installing a heat pump water heater as well",
    ],
    correctIndex: 0,
    explanation:
      "Size to 90–120% of total heating load across 100% of the conditioned space, and apply for the rebate and bonus together with the Manual J.",
  },
  {
    id: "Q25",
    moduleId: "m5",
    prompt: "Which project fits the basic $250-per-ton rebate?",
    options: [
      "Replacing an oil boiler as the home's only heat",
      "Replacing an existing, older heat pump",
      "A whole-home conversion from propane",
      "An income-eligible conversion through a CAP agency",
    ],
    correctIndex: 1,
    explanation:
      "The basic rebate covers projects that don't replace oil, propane, gas or electric resistance heat, such as replacing a heat pump.",
  },
  // m6
  {
    id: "Q26",
    moduleId: "m6",
    prompt:
      "As of January 1, 2026, which systems were removed from the Heat Pump Qualified Products List?",
    options: [
      "All ducted systems",
      "Systems with a GWP above 700, including those using R-410A",
      "All systems under 2 tons",
      "Systems made outside the U.S.",
    ],
    correctIndex: 1,
    explanation:
      "Residential and light commercial systems with GWP over 700, including R-410A systems, were removed.",
  },
  {
    id: "Q27",
    moduleId: "m6",
    prompt: "Which invoice item is required for partial-displacement projects specifically?",
    options: [
      "The integrated control model number(s)",
      "A photo of the outdoor unit",
      "The customer's income documentation",
      "The salesperson's signature",
    ],
    correctIndex: 0,
    explanation: "Integrated control model numbers are required for partial-displacement projects.",
  },
  {
    id: "Q28",
    moduleId: "m6",
    prompt:
      "How should costs that are NOT rebate or HEAT Loan eligible (like boiler removal) appear on the invoice?",
    options: [
      "Left off the invoice",
      "Combined into the heat pump line",
      "Itemized separately",
      "Listed on a separate invoice to the utility",
    ],
    correctIndex: 2,
    explanation: "Include itemized costs that are not HEAT Loan or rebate eligible.",
  },
  {
    id: "Q29",
    moduleId: "m6",
    prompt: "Which of these is NOT a way to filter heat pumps on the HPQPL?",
    options: ["AHRI number", "Brand", "Rebate type", "Installer name"],
    correctIndex: 3,
    explanation:
      "You can filter by rebate type, unit model number, AHRI number, brand and heating capacity.",
  },
  {
    id: "Q30",
    moduleId: "m6",
    prompt: "What does an integrated control do?",
    options: [
      "Lets the customer control the heat pump from a phone app",
      "Automatically switches between the heat pump and the fossil fuel system at a preset outdoor temperature",
      "Links several indoor heads to one outdoor unit",
      "Monitors refrigerant levels",
    ],
    correctIndex: 1,
    explanation:
      "Integrated controls switch between the heat pump and the fossil system at a preset (switchover) temperature.",
  },
  // m7
  {
    id: "Q31",
    moduleId: "m7",
    prompt: "A customer under 60% of area median income (or on fuel assistance) may receive:",
    options: [
      "100% of total install cost covered when delivered through a Community Action Program (CAP) agency",
      "A $16,000 enhanced rebate only",
      "A 50% discount",
      "The basic $250/ton rebate only",
    ],
    correctIndex: 0,
    explanation:
      "Income-eligible customers can get 100% of install costs covered through CAP agencies.",
  },
  {
    id: "Q32",
    moduleId: "m7",
    prompt: "What does the enhanced incentive (61–80% of state or area median income) offer?",
    options: [
      "0% financing only",
      "Turnkey no-cost electrification OR a $16,000 enhanced rebate, depending on weatherization",
      "$2,650 per ton with no cap",
      "A free heat pump water heater",
    ],
    correctIndex: 1,
    explanation:
      "Moderate-income customers can get turnkey, no-cost electrification or a $16,000 enhanced rebate, which depends on weatherization.",
  },
  {
    id: "Q33",
    moduleId: "m7",
    prompt:
      "A 4-person household earns $110,000 a year. Based on the 2025–2026 income table, they would fall under:",
    options: [
      "Income eligible",
      "Enhanced incentive",
      "Neither, they're over the limit",
      "Income eligible, but only with fuel assistance",
    ],
    correctIndex: 1,
    explanation: "For 4 people, income eligible is ≤ $99,573 and enhanced is $99,574–$132,764.",
  },
  {
    id: "Q34",
    moduleId: "m7",
    prompt: "Which customers are NOT eligible for enhanced heat pump rebates?",
    options: [
      "Customers who heat with oil",
      "Customers who heat with propane",
      "Customers who heat with natural gas",
      "Customers with electric baseboard heat",
    ],
    correctIndex: 2,
    explanation:
      "Customers heating with natural gas are not eligible for enhanced heat pump rebates.",
  },
  {
    id: "Q35",
    moduleId: "m7",
    prompt: "What does the 2026 HEAT Loan offer?",
    options: [
      "Up to $100,000 at low interest",
      "Up to $25,000 at 0% interest for qualifying customers",
      "Up to $10,000 at 2.99%",
      "Up to $16,000, forgivable",
    ],
    correctIndex: 1,
    explanation:
      "HEAT Loan: up to $25,000 (limit may vary by lender) at 0% interest for qualifying customers.",
  },
  {
    id: "Q36",
    moduleId: "m7",
    prompt: "Which is true about the Energy Saver Home Loan Program (ESHLP)?",
    options: [
      "It can't be combined with the HEAT Loan",
      "It's for households under 135% of area median income, loans of $10,000–$100,000, and can be used in addition to the HEAT Loan",
      "It requires a 50% energy reduction",
      "It is only for commercial customers",
    ],
    correctIndex: 1,
    explanation:
      "ESHLP: under 135% AMI, $10K–$100K, at least 20% energy reduction, and it can be combined with the HEAT Loan.",
  },
  // m8
  {
    id: "Q37",
    moduleId: "m8",
    prompt: "What is the instant discount on an eligible (non-split) heat pump water heater?",
    options: ["$250", "$750", "$1,500", "$2,650"],
    correctIndex: 1,
    explanation:
      "$750 instant discount. Split-system heat pump water heaters can get up to $1,500.",
  },
  {
    id: "Q38",
    moduleId: "m8",
    prompt: "Can ZeroGrid use the Mass Save logo in an ad?",
    options: [
      "Yes, any HPIN member can",
      "Only with the Sponsors' prior express written consent",
      "Yes, if the ad mentions rebates",
      "Only on social media",
    ],
    correctIndex: 1,
    explanation:
      "The Mass Save logo should not be used in promotions or advertising without the Sponsors' prior express written consent.",
  },
  {
    id: "Q39",
    moduleId: "m8",
    prompt:
      "A customer asks about the status of their residential rebate. Where do you direct them?",
    options: [
      "HVAC@MassSave.com",
      "MARebates@resource-innovations.com or 888-855-0340",
      "ResNewConstructionMA@icf.com",
      "Their gas utility's billing line",
    ],
    correctIndex: 1,
    explanation:
      "Residential rebate questions and status: MARebates@resource-innovations.com or 888-855-0340.",
  },
  {
    id: "Q40",
    moduleId: "m8",
    prompt: "Which of these is NOT listed as an additional Mass Save residential rebate?",
    options: [
      "Insulation and air sealing",
      "Windows",
      "Gas furnaces",
      "Battery-powered lawn equipment",
    ],
    correctIndex: 2,
    explanation:
      "Listed extras: insulation and air sealing, windows, dryers, washers, ENERGY STAR electric cooktops, dehumidifier recycling, battery lawn equipment and pool pumps.",
  },
];

const VALUE_PROP_POOL: TrainingQuestionBankEntry[] = [
  // m1
  {
    id: "V01",
    moduleId: "m1",
    prompt: "How is Mass Save incentive funding supported?",
    options: [
      "State income taxes",
      "A charge on customers' natural gas and electricity bills",
      "Equipment manufacturers",
      "Federal grants only",
    ],
    correctIndex: 1,
    explanation:
      "Incentives are funded by a charge on customers' gas and electric bills and reinvested through energy efficiency.",
  },
  {
    id: "V02",
    moduleId: "m1",
    prompt: "Because of how it's funded, what must Mass Save rebate programs be?",
    options: [
      "Cost-effective",
      "Available only to new homes",
      "Limited to oil customers",
      "Run by contractors",
    ],
    correctIndex: 0,
    explanation: "The funding model requires rebate programs to be cost-effective.",
  },
  {
    id: "V03",
    moduleId: "m1",
    prompt: "Which statement about the Heat Pump Value Proposition training is true?",
    options: [
      "It replaces industry installation training",
      "It certifies you to install heat pumps",
      "It shares best practices for guiding customers toward heat pumps and is not meant to replace industry training",
      "It's required for the HEAT Loan",
    ],
    correctIndex: 2,
    explanation:
      "The course shares best practices for guiding customers and is not intended to replace industry training.",
  },
  {
    id: "V04",
    moduleId: "m1",
    prompt: "Which of these is NOT something the Heating & Cooling Program offers contractors?",
    options: [
      "Rebates and financing",
      "Marketing materials",
      "Technical resources",
      "Free equipment inventory",
    ],
    correctIndex: 3,
    explanation:
      "The program offers rebates and financing, marketing materials, technical resources and program support.",
  },
  // m2
  {
    id: "V05",
    moduleId: "m2",
    prompt: "What is the correct order of the four-step consultative approach?",
    options: [
      "Solution, Research, Commitment, Investigation",
      "Research, Investigation, Solution, Commitment",
      "Investigation, Research, Commitment, Solution",
      "Commitment, Solution, Investigation, Research",
    ],
    correctIndex: 1,
    explanation: "Research, then Investigation, then Solution, then Commitment.",
  },
  {
    id: "V06",
    moduleId: "m2",
    prompt: "In the consultative approach, what happens during the Investigation step?",
    options: [
      "Close the deal",
      "Inspect the home and ask questions to uncover the customer's needs",
      "Show a price sheet",
      "Submit the rebate",
    ],
    correctIndex: 1,
    explanation: "Investigation means inspecting the home and asking questions to uncover needs.",
  },
  {
    id: "V07",
    moduleId: "m2",
    prompt: "What is the goal of the Research step?",
    options: [
      "Determine the customer's motivations",
      "Measure the ductwork",
      "Pick the equipment brand",
      "Schedule the install",
    ],
    correctIndex: 0,
    explanation: "Research is about determining what motivates the customer.",
  },
  {
    id: "V08",
    moduleId: "m2",
    prompt: "Which of these is NOT one of the five customer decision factors?",
    options: [
      "Lower-cost heating and air conditioning",
      "Using one unit to heat and cool",
      "Increased control over home temperature",
      "Eliminating all maintenance",
    ],
    correctIndex: 3,
    explanation:
      "The five factors: lower cost, lower carbon, one unit to heat and cool, increased comfort, and increased control.",
  },
  {
    id: "V09",
    moduleId: "m2",
    prompt:
      "What share of customers who installed heat pumps to heat their homes are satisfied or very satisfied?",
    options: ["63%", "75%", "85%", "93%"],
    correctIndex: 3,
    explanation: "93% are satisfied or very satisfied with heat pump performance.",
  },
  {
    id: "V10",
    moduleId: "m2",
    prompt: "Which three words does the Sponsors' consumer campaign use for heat pumps?",
    options: [
      "Cheap, Fast, Easy",
      "Clean, Comfy, Quiet",
      "Smart, Safe, Simple",
      "Green, Warm, Cool",
    ],
    correctIndex: 1,
    explanation: "The Mass Save campaign uses Clean, Comfy, Quiet.",
  },
  {
    id: "V11",
    moduleId: "m2",
    prompt: "Which is one of the three potential challenges identified in the training?",
    options: [
      "Misconceptions about cold-climate performance",
      "Heat pumps are too loud",
      "Heat pumps can't cool",
      "There are no rebates",
    ],
    correctIndex: 0,
    explanation:
      "The challenges are lack of familiarity, upfront and installation costs, and misconceptions about cold-climate performance.",
  },
  {
    id: "V12",
    moduleId: "m2",
    prompt:
      "A customer says heat pumps don't work in New England winters. Which talking point addresses this?",
    options: [
      "Heat pumps are only for cooling",
      "Cold-climate heat pumps are ready to supply 100% of a home's heating load",
      "Keep your boiler, heat pumps can't handle winter",
      "Heat pumps only work above 40°F",
    ],
    correctIndex: 1,
    explanation:
      "A key talking point is that cold-climate heat pumps can supply 100% of a home's heating load.",
  },
  {
    id: "V13",
    moduleId: "m2",
    prompt: "How do the Sponsors describe the flexibility of heat pumps?",
    options: [
      "They require ductwork",
      "They can be installed with or without ductwork and can heat and cool one room or the whole home",
      "They only work in new construction",
      "They must replace the whole system at once",
    ],
    correctIndex: 1,
    explanation: "Heat pumps work with or without ducts and can serve one room or the whole home.",
  },
  // m3
  {
    id: "V14",
    moduleId: "m3",
    prompt: "In heating mode, where does a heat pump get most of its heat?",
    options: [
      "From burning a small amount of fuel",
      "From the outside air, heated by the sun, even when it's cold",
      "From electric resistance coils",
      "From the hot water tank",
    ],
    correctIndex: 1,
    explanation: "In heating mode, heat comes from the outside air, even when it's cold outside.",
  },
  {
    id: "V15",
    moduleId: "m3",
    prompt:
      "In the Sponsors' heating example, roughly what share of delivered heat comes from the outside air?",
    options: ["30%", "50%", "70%", "100%"],
    correctIndex: 2,
    explanation: "About 70% comes from the outside air and about 30% from electricity.",
  },
  {
    id: "V16",
    moduleId: "m3",
    prompt: "How does a heat pump cool a home?",
    options: [
      "It brings cold air in from outside",
      "It removes (pumps) heat from the inside air and moves it outside",
      "It uses ice storage",
      "It runs the furnace fan only",
    ],
    correctIndex: 1,
    explanation: "It isn't bringing in cold. It removes heat from inside the home.",
  },
  {
    id: "V17",
    moduleId: "m3",
    prompt:
      "Which of these is NOT one of the functions of a multi-functional heat pump unit listed in the training?",
    options: [
      "High-efficiency heating",
      "Dehumidification",
      "Air filtration",
      "Domestic hot water",
    ],
    correctIndex: 3,
    explanation:
      "The four listed are high-efficiency heating, high-efficiency air conditioning, dehumidification and air filtration.",
  },
  {
    id: "V18",
    moduleId: "m3",
    prompt: "What does installing multiple indoor units allow?",
    options: [
      "Room-by-room temperature control",
      "Lower electric rates",
      "Skipping the permit",
      "Removing the electrical panel",
    ],
    correctIndex: 0,
    explanation: "Multiple indoor units allow room-by-room temperature control.",
  },
  {
    id: "V19",
    moduleId: "m3",
    prompt:
      "A customer has a bedroom that never stays warm with their current system. What zoning benefit can you point to?",
    options: [
      "Zoning only helps with cooling",
      "Zoning can address deficiencies in the existing distribution system",
      "Zoning requires removing all ducts",
      "Zoning raises energy use",
    ],
    correctIndex: 1,
    explanation:
      "Zoning with heat pumps can address deficiencies in the existing distribution system.",
  },
  // m4
  {
    id: "V20",
    moduleId: "m4",
    prompt:
      "In the training's 60 million BTU cost comparison, which heating fuel had the HIGHEST annual estimate?",
    options: ["Oil", "Propane", "Electric resistance", "Heat pump"],
    correctIndex: 2,
    explanation:
      "Electric resistance was the most expensive (about $5,744/yr), versus about $2,100 for the heat pump.",
  },
  {
    id: "V21",
    moduleId: "m4",
    prompt: "The example heat pump has a COP of 1.8 at −15°F. What does that mean?",
    options: [
      "It stops heating below 0°F",
      "It delivers 1.8 units of heat for each unit of electricity, still more efficient than electric resistance",
      "It uses 1.8 times more electricity than baseboard heat",
      "It's 18% efficient",
    ],
    correctIndex: 1,
    explanation:
      "COP is heat delivered per unit of electricity. 1.8 means it delivers 1.8 times the energy it uses, better than electric resistance at a COP of 1.",
  },
  {
    id: "V22",
    moduleId: "m4",
    prompt:
      "Which Mass Save tool shows a customer how a high-efficiency system would affect their heating costs and carbon emissions?",
    options: [
      "The HPQPL",
      "The Heating Comparison Calculator (HCC)",
      "The HEAT Loan application",
      "The ICQPL",
    ],
    correctIndex: 1,
    explanation:
      "The Heating Comparison Calculator shows the impact on heating costs and carbon emissions.",
  },
  {
    id: "V23",
    moduleId: "m4",
    prompt:
      "In the training's four example homes, which existing heating fuel had the LOWEST estimated cost savings from switching to a heat pump?",
    options: ["Oil", "Propane", "Natural gas", "Electric resistance"],
    correctIndex: 2,
    explanation: "The gas example showed 0–15% estimated savings, the lowest of the four.",
  },
  {
    id: "V24",
    moduleId: "m4",
    prompt: "In the natural gas example, what happened with air source heat pumps?",
    options: [
      "They saved over $1,000 a year",
      "They cost more to operate than the gas furnace but still reduced emissions",
      "They increased emissions",
      "They were not eligible",
    ],
    correctIndex: 1,
    explanation:
      "Air source options showed negative savings (−$285 to −$708/yr) but still cut CO₂ by 1.3–2.2 tons.",
  },
  {
    id: "V25",
    moduleId: "m4",
    prompt: "In the oil-heated home example, which system had the largest annual savings?",
    options: [
      "New oil boiler",
      "Ducted air source heat pump",
      "Ground source (geothermal) heat pump",
      "Ductless air source heat pump (supplemental)",
    ],
    correctIndex: 2,
    explanation: "Ground source saved about $1,096/yr in the oil example.",
  },
  {
    id: "V26",
    moduleId: "m4",
    prompt:
      "What estimated annual cost savings range did the training show for a home heated with electric resistance?",
    options: ["0%–15%", "10%–47%", "30%–65%", "75%–90%"],
    correctIndex: 2,
    explanation: "The electric resistance example showed 30%–65% estimated savings.",
  },
  {
    id: "V27",
    moduleId: "m4",
    prompt: "Which is NOT one of the three cost considerations in the training?",
    options: [
      "Efficiency first",
      "Full vs. partial displacement",
      "Electric usage",
      "Brand of thermostat",
    ],
    correctIndex: 3,
    explanation:
      "The three cost considerations are efficiency first, full vs. partial displacement, and electric usage.",
  },
  {
    id: "V28",
    moduleId: "m4",
    prompt:
      "For which customer should you lead with comfort, cooling and emissions rather than bill savings?",
    options: [
      "A home heated with electric baseboard",
      "A home heated with propane",
      "A home heated with natural gas",
      "A home heated with oil",
    ],
    correctIndex: 2,
    explanation:
      "Gas customers see the smallest savings (0–15% in the example), so the strongest story is comfort, cooling and emissions.",
  },
  // m5
  {
    id: "V29",
    moduleId: "m5",
    prompt:
      "For a multi-split system, what is the maximum number of indoor heads per outdoor unit recommended in the training?",
    options: ["Two", "Three", "Five", "Eight"],
    correctIndex: 1,
    explanation: "Use no more than three indoor heads per outdoor unit to prevent short cycling.",
  },
  {
    id: "V30",
    moduleId: "m5",
    prompt: "Why limit the number of indoor heads on one outdoor unit?",
    options: [
      "To prevent short cycling",
      "To reduce the rebate",
      "To meet the noise code",
      "To fit the electrical panel",
    ],
    correctIndex: 0,
    explanation: "Limiting heads to three per outdoor unit prevents short cycling.",
  },
  {
    id: "V31",
    moduleId: "m5",
    prompt:
      "A home has a separate wing far from the main living area. What does the training recommend?",
    options: [
      "Run one long line set from the main unit",
      "The isolated wing will likely need its own heat pump",
      "Skip heating that wing",
      "Use only the existing boiler there",
    ],
    correctIndex: 1,
    explanation: "Isolated wings will likely need its own heat pump.",
  },
  {
    id: "V32",
    moduleId: "m5",
    prompt: "Where does the training suggest using supplemental heat?",
    options: [
      "Throughout the whole home",
      "In specific locations where needed, such as mud rooms",
      "Only in bedrooms",
      "Never",
    ],
    correctIndex: 1,
    explanation: "Use supplemental heat in specific locations where needed, such as mud rooms.",
  },
  {
    id: "V33",
    moduleId: "m5",
    prompt: "Which home is the best fit for a ductless (mini-split) heat pump?",
    options: [
      "A home with no existing ductwork",
      "A home that just installed new ducts",
      "A home replacing a central AC on existing ducts",
      "A home with no outdoor space",
    ],
    correctIndex: 0,
    explanation:
      "Ductless fits homes without ductwork, and homes with rooms that always seem too hot or too cold.",
  },
  {
    id: "V34",
    moduleId: "m5",
    prompt:
      "A customer wants to replace their old central air conditioner and furnace and already has ducts. Which system fits best?",
    options: [
      "Ductless mini-split only",
      "Ducted (central) air source heat pump",
      "Window AC units",
      "Electric baseboard",
    ],
    correctIndex: 1,
    explanation:
      "Ducted heat pumps are a natural replacement for a central AC or furnace in homes with ducts.",
  },
  {
    id: "V35",
    moduleId: "m5",
    prompt: "Besides ducts (existing or planned), what does a ground source heat pump need?",
    options: [
      "A gas line",
      "Sufficient outdoor space to accommodate the system",
      "A flat roof",
      "A basement boiler",
    ],
    correctIndex: 1,
    explanation: "Ground source systems need enough outdoor space for the ground loop.",
  },
  {
    id: "V36",
    moduleId: "m5",
    prompt: "What is the difference between displacement and replacement?",
    options: [
      "Displacement heats the entire home at full load. Replacement heats part of it.",
      "Displacement serves part of the home or load and keeps supplemental heat. Replacement heats the entire home at full load.",
      "They mean the same thing",
      "Displacement is only for cooling",
    ],
    correctIndex: 1,
    explanation: "Displacement = partial load. Replacement = full load for the entire home.",
  },
  {
    id: "V37",
    moduleId: "m5",
    prompt: "Why can a partial-home heat pump still be an effective primary heat source?",
    options: [
      "Most heating hours are above 15°F, especially in the shoulder seasons",
      "It runs on natural gas below 15°F",
      "Massachusetts winters rarely drop below 40°F",
      "It doesn't need electricity",
    ],
    correctIndex: 0,
    explanation:
      "Most heating hours are above 15°F, so partial-home systems can carry much of the load, and the old system stays as backup.",
  },
  // m6
  {
    id: "V38",
    moduleId: "m6",
    prompt:
      "What emissions goal is set by Massachusetts' 2021 Next Generation Roadmap climate law?",
    options: [
      "Net-zero greenhouse gas emissions by 2030",
      "Net-zero greenhouse gas emissions by 2050",
      "50% renewables by 2025",
      "Banning natural gas by 2035",
    ],
    correctIndex: 1,
    explanation:
      "Chapter 8 of the Acts of 2021 sets a goal of net-zero greenhouse gas emissions by 2050.",
  },
  {
    id: "V39",
    moduleId: "m6",
    prompt:
      "According to the training's emissions comparison, which heating option produces the LEAST CO₂?",
    options: [
      "Natural gas furnace",
      "Air source heat pump",
      "Ground source heat pump",
      "Electric resistance",
    ],
    correctIndex: 2,
    explanation:
      "Ground source heat pumps had the lowest emissions, followed by air source heat pumps.",
  },
  {
    id: "V40",
    moduleId: "m6",
    prompt: "Why will a heat pump's emissions keep falling over time?",
    options: [
      "Heat pumps get more efficient as they age",
      "The grid is becoming cleaner, and heat pumps can pair with renewable energy",
      "Refrigerant evaporates",
      "Natural gas prices drop",
    ],
    correctIndex: 1,
    explanation:
      "As the electric grid gets cleaner, and with renewables like solar, the emissions from running a heat pump go down.",
  },
  {
    id: "V41",
    moduleId: "m6",
    prompt: "Which is NOT one of the four primary benefits of heat pumps in this training?",
    options: ["Cost", "Flexibility", "Comfort & convenience", "Higher resale value"],
    correctIndex: 3,
    explanation:
      "The four primary benefits: Cost, Flexibility, Comfort & Convenience, and Greenhouse Gas Emissions.",
  },
  {
    id: "V42",
    moduleId: "m6",
    prompt: "How do you reach the Mass Save Heating and Cooling Program Team?",
    options: [
      "HVAC@MassSave.com or (833) 664-0348",
      "Your local utility's billing line",
      "MARebates@resource-innovations.com only",
      "The manufacturer's warranty line",
    ],
    correctIndex: 0,
    explanation: "The Heating and Cooling Program Team: HVAC@MassSave.com or (833) 664-0348.",
  },
];

const COURSE_POOLS: Record<string, TrainingQuestionBankEntry[]> = {
  "masssave-2026-residential-rebates": MASS_SAVE_2026_POOL,
  "heat-pump-value-proposition": VALUE_PROP_POOL,
};

export function getCourseQuestionPool(courseId: string): TrainingQuestionBankEntry[] {
  const pool = COURSE_POOLS[courseId];
  if (!pool) throw new Error(`Unknown training course: ${courseId}`);
  return pool;
}

export function shuffleArray<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

export type AssignedQuizItem = {
  questionId: string;
  optionOrder: number[];
};

export function drawQuizQuestions(
  courseId: string,
  rng: () => number = Math.random,
): AssignedQuizItem[] {
  const course = getTrainingCourse(courseId);
  if (!course) throw new Error(`Unknown training course: ${courseId}`);
  const pool = getCourseQuestionPool(courseId);

  const selected: AssignedQuizItem[] = [];
  for (const mod of course.modules) {
    const moduleQuestions = shuffleArray(
      pool.filter((entry) => entry.moduleId === mod.id),
      rng,
    ).slice(0, mod.draw);
    for (const question of moduleQuestions) {
      selected.push({
        questionId: question.id,
        optionOrder: shuffleArray([0, 1, 2, 3], rng),
      });
    }
  }
  return selected.slice(0, course.questionsPerAttempt);
}

export type GradedQuestionResult = {
  questionId: string;
  moduleId: string;
  moduleTitle: string;
  prompt: string;
  selectedAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  explanation: string;
};

export type GradedModuleResult = {
  moduleId: string;
  title: string;
  correct: number;
  total: number;
};

export type GradedAttemptResult = {
  correct: number;
  total: number;
  percent: number;
  passPercent: number;
  passed: boolean;
  moduleResults: GradedModuleResult[];
  questions: GradedQuestionResult[];
  reviewModules: string[];
};

export function gradeQuizAttempt(
  courseId: string,
  assigned: AssignedQuizItem[],
  answers: Record<string, number>,
): GradedAttemptResult {
  const course = getTrainingCourse(courseId);
  if (!course) throw new Error(`Unknown training course: ${courseId}`);
  const pool = getCourseQuestionPool(courseId);
  const byId = new Map(pool.map((q) => [q.id, q]));
  const modTitleById = new Map(course.modules.map((m) => [m.id, m.title]));

  const questions: GradedQuestionResult[] = assigned.map((item) => {
    const entry = byId.get(item.questionId);
    if (!entry) throw new Error(`Missing question ${item.questionId} in course ${courseId}`);
    const picked = answers[item.questionId];
    if (typeof picked !== "number" || !Number.isInteger(picked) || picked < 0 || picked > 3) {
      throw new Error(`Please answer all questions before submitting.`);
    }
    const isCorrect = picked === entry.correctIndex;
    return {
      questionId: entry.id,
      moduleId: entry.moduleId,
      moduleTitle: modTitleById.get(entry.moduleId) ?? entry.moduleId,
      prompt: entry.prompt,
      selectedAnswer: entry.options[picked] ?? "",
      correctAnswer: entry.options[entry.correctIndex] ?? "",
      isCorrect,
      explanation: entry.explanation,
    };
  });

  const correct = questions.filter((q) => q.isCorrect).length;
  const total = questions.length;
  const percent = total > 0 ? Math.round((correct / total) * 100) : 0;
  const passed = percent >= course.passPercent;

  const moduleResults: GradedModuleResult[] = course.modules.map((mod) => {
    const modQuestions = questions.filter((q) => q.moduleId === mod.id);
    return {
      moduleId: mod.id,
      title: mod.title,
      correct: modQuestions.filter((q) => q.isCorrect).length,
      total: modQuestions.length,
    };
  });

  const reviewModules = passed
    ? []
    : [...new Set(questions.filter((q) => !q.isCorrect).map((q) => q.moduleId))];

  return {
    correct,
    total,
    percent,
    passPercent: course.passPercent,
    passed,
    moduleResults,
    questions,
    reviewModules,
  };
}
