# Automatic property evaluation proposal

Prepared 12 November 2026. Research and configuration draft for review.

## Recommended operating model

Evaluate Property should create or reopen the assessment, collect MassGIS and the matching municipal assessor record, select comparable building models, evaluate approved equipment packages, calculate ranges, and save the result. Staff can optionally improve the inputs later. An incomplete property still receives a saved screening result with its missing information identified. Its unsupported figures remain unavailable.

The first pilot should cover Lowell and Chelmsford single-family assessments. A separately assessed condominium can enter the pilot when its unit and unit-level area are explicit. Shared-building records need a building-level screening result unless unit-level information is available. A building's total floor area cannot establish an individual apartment's heating demand.

## Findings from the supplied proposal

The five-page Sabeeh Ehsan Option A proposal describes a 4-ton Custom Comfort CCOXHB24V48HP outdoor unit and CCOBCC4860C coil using an existing gas furnace. Its calculation inputs include 3,380 square feet of conditioned space, a Manual J heating load of 55,150 Btu/h at 9°F, and cooling load of 41,637 Btu/h at 88°F. The underlying Manual J report and utility bills were not supplied separately.

Its commercial breakdown is $11,850 equipment and controls, $7,100 installation including several materials, and $2,500 electrical work and permits. The $21,450 total becomes $19,305 after a 10% discount, then $14,805 after a $4,500 rebate.

Its reported $1,585 annual savings combines $1,183 heating and $402 cooling. Heating savings depend on approximately $1,216 of annual solar credits, a discounted gas tariff, and a winter heat-pump electricity rate. The proposal's no-solar comparison shows approximately $34 higher annual heating-related expenditure. Those account-specific benefits require evidence before being applied elsewhere.

The proposal is useful as a documented example and validation case. Its Custom Comfort models are absent from the bundled 74-item catalog. Organization-specific custom equipment and price overrides require a separate live configuration check.

Two reconciliation points need attention before reproducing its numbers automatically. The displayed 79% heating share, COP 2.59, and 856 heating therms at 80% efficiency imply approximately 6,122 heat-pump kWh, compared with its 6,082 figure. Unrounded or monthly calculations could explain the difference. Also, $14,805 divided by $1,183 heating savings is about 12.5 years, or 9.3 years using $1,585 combined savings. The displayed approximately 11-year heating payback requires an explicit escalation or other calculation basis. Save calculation assumptions and reproduce underlying calculations before using this as a financial benchmark.

Source supplied by the user is `C:/Users/imsal/Downloads/ZeroGrid_Proposal_Sabeeh_Ehsan_OptionA_DualFuel.pdf`.

## Building-demand model

Use a pinned ResStock 2025 Release 1 Massachusetts extract as the building-demand reference. Match on building type, available residential area, vintage, location/climate, and reported heating type/fuel. Unknown characteristics should be represented by a distribution across comparable homes. The ZIP income reference supplies financial context only.

The public dictionary includes annual delivered heating energy and the maximum hourly heating load, together with heating-system characteristics. The maximum hourly simulated load is useful for screening, while equipment sizing still requires local design conditions and the appropriate building-load assessment. Distribution losses must be treated consistently because the dictionary's delivered-load fields include HVAC distribution losses.

Proposed matching policy for review is to use survey weights, require at least 50 comparable simulated records and report the effective sample size, start with the local climate/area/vintage grouping, and expand geography or vintage when needed. Retain the residential building type. Report the weighted median and 10th–90th percentile scenario results. These are modeled population ranges. Their accuracy for individual addresses must be measured through validation.

Prioritize confirmed conditioned area, then a clearly defined assessor living-area field. MassGIS currently exposes `BLD_AREA` as buildingArea in the normalized parcel type. Adding `RES_AREA` and typed assessor area extraction would improve matching. Conflicting areas should generate alternative scenarios and lower confidence. Never multiply an assessor living area by the number of stories without checking what the source area represents.

Prepare a compact versioned extract offline. Runtime queries should use indexed or static prepared reference data, avoiding a full EnergyPlus run for each parcel. Package-specific savings require matched equipment performance curves. ResStock's generic upgrade savings should not be presented as a particular manufacturer's result.

Sources are [ResStock datasets](https://resstock.nlr.gov/datasets), [programmatic access examples](https://natlabrockies.github.io/ResStock.github.io/docs/resources/how-to-guides/Analyze_housing_stock_programmatically.html), and the [2025 data dictionary](https://oedi-data-lake.s3.amazonaws.com/nrel-pds-building-stock/end-use-load-profiles-for-us-building-stock/2025/resstock_amy2018_release_1/data_dictionary.tsv). The [2024.2 billing issue](https://natlabrockies.github.io/ResStock.github.io/docs/resources/explanations/Issue_2024_2_Electricity_and_Energy_Bills.html) supports recalculating costs with explicit rates.

## Equipment packages prepared for review

The following figures use the bundled catalog's acquisition costs, default 45% equipment margin and $125 per labor hour. Each equipment line is rounded through the existing pricing convention. These subtotals cover listed equipment and catalog labor. Full installation budgets also need the commercial allowances below. Live organization overrides take precedence after approval.

| Candidate | Exact equipment quantities | Catalog labor | Equipment and catalog labor subtotal |
| --- | --- | --- | --- |
| Bosch 12k supplemental wall unit | 1 × BMS500-AAS012-1CSXHD and 1 × BMS500-AAU012-1AHWXD | 10 hours | $4,817.28 |
| Bosch 18k supplemental wall unit | 1 × BMS500-AAS018-1CSXHD and 1 × BMS500-AAU018-1AHWXD | 10 hours | $6,064.55 |
| Fujitsu 18k two-zone candidate | 1 × AOUH18KWAH2 and 2 × ASUH09KPAS | 14 hours | $8,091.93 |
| Fujitsu 24k three-zone candidate | 1 × AOUH24KWAH3, 2 × ASUH09KPAS and 1 × ASUH07KPAS | 18 hours | $10,331.59 |
| Fujitsu 36k four-zone candidate | 1 × AOUH36KWAH4 and 4 × ASUH09KPAS | 22 hours | $13,848.17 |
| Bosch nominal 2-ton dual-fuel package with furnace replacement | 1 × BOHA-24MTB-M18S, 1 × BMAC2430BBTA and 1 × BGH97M060B3A | 21 hours | $11,560.53 |
| Bosch nominal 3-ton dual-fuel package with furnace replacement | 1 × BOHA-36MTB-M18S, 1 × BMAC3036BBTA and 1 × BGH97M080B3A | 21 hours | $12,506.00 |

Bosch's certification statement lists the 12k and 18k wall combinations under AHRI references 215223282 and 215223286. These references establish a documented combination, with current program eligibility requiring a separate check. Bosch's August 2026 Edge Max submittal lists the two central combinations. Its nominal 2-ton combination has 20,000 Btu/h capacity and COP 1.8 at 5°F. The nominal 3-ton combination has 36,000 Btu/h and COP 1.9 at 5°F. Use the full performance map when calculating consumption.

The Fujitsu outdoor and indoor families are documented as compatible, but the exact head combinations, connection limits, rating certificates and performance curves still need confirmation before activation. Zone layouts are package scenarios because assessor room counts do not establish how many indoor heads a home needs.

The furnace-replacement packages have explicit furnace models. Keeping an unknown existing furnace introduces unresolved blower, coil, controls and certification requirements. A separate retain-furnace scenario should remain conditional until those conditions are established. The catalog has no listed central BIVA air handlers and no BOHA-60MTB-M18S outdoor unit. Additional approved catalog entries are needed for central all-electric and larger central packages, including a counterpart to the proposal's nominal 4-ton installation.

Sources are [Bosch matched-system statement](https://www.bosch-homecomfort.com/us/media/country_pool/knowledge/manufacturers_certification_statement_cee_dry_454b.pdf), [current Edge Max submittal](https://www.bosch-homecomfort.com/us/media/country_pool/documents/engineering-submittal-sheets/ids_edge_max_series-condensing_unit_product_specification_en_08.2026.pdf), and [Fujitsu multi-zone family documentation](https://www.generalww.com/us/products/multi/r32-2-3-4rooms/kwah.html). The Fujitsu link currently redirects to the manufacturer's replacement website, so exact technical sheets should be saved with the approved package.

## Installation pricing defaults

Reuse proposal retail pricing, cost overrides, labor rates and add-ons. Load their version at generation time. Estimate total should sum equipment retail, installation labor, installation materials, electrical/permit allowances and any additional defined scope. Store each line's inclusion rules to prevent double counting.

The existing catalog labor defaults are 6 hours per ductless outdoor unit, 4 hours per wall unit, 8 hours per central outdoor unit, 3 hours per cased coil, and 10 hours per furnace. These are current application defaults and require business approval for automatic estimates.

The supplied proposal's $7,100 installation line includes labor, line set, pad, drain, refrigerant and startup. It cannot be converted directly into labor hours. Its $2,500 electrical/permit line is a useful proposed allowance for a comparable central installation, subject to team approval. Other packages need their own approved allowances for electrical work, permits, line-set length, drains, supports, controls, removal and commissioning. Current catalog costs for add-ons can supply components, but quantities require package rules.

Proposed commercial settings are a 0% automatic discount and no automatic financing. For each package, approve standard and complex installation scenarios with named included allowances. The numerical allowance ranges remain a business decision because one central proposal does not establish ductless or multi-zone installation costs. A complete installation price becomes available once these one-time package settings are approved.

## Operating costs and savings

For each comparable-home scenario, estimate heating delivered at each temperature bin, the share covered by the candidate equipment's actual capacity, electrical use at the applicable COP, and residual heat supplied by backup. Recalculate fuel use for the existing and proposed systems on the same heating scope. Include cooling as a separate result when its baseline is supported.

For bin energy Q measured in delivered kWh, heat-pump electricity is Q served / COP. Fuel input is residual delivered energy / applicable system efficiency, with compatible energy units. Sum bin energy costs using seasonal marginal rates and include separately accounted auxiliaries and standby energy. Avoid counting fan or defrost energy twice when performance data already includes it. The cost-optimal dual-fuel scenario compares heat-pump and backup cost per unit of delivered heat while respecting capacity and operating limits.

Annual savings equals baseline annual heating/cooling cost minus proposed annual heating/cooling cost. Retain increases and zero savings. Simple payback is net investment / positive annual savings. A ten-year projection should use a separately identified escalation scenario. Proposed base escalation is 0% real with all figures in a single stated year's dollars.

Rate preference should be a known applicable utility tariff, followed by an explicitly labeled Massachusetts reference rate. An address can have multiple suppliers or tariffs. In that case use a reference scenario and avoid claiming the customer's actual tariff. Reference electricity should use a trailing 12-month consumption-weighted residential value where available. Gas reference units need conversion from dollars per thousand cubic feet using the corresponding heat content. Oil and propane should use a dated heating-season weighted reference. EIA average prices include components that differ from marginal tariffs, so reference-based results carry lower confidence.

Use zero solar-credit offsets, zero discounted-tariff benefit and zero applied incentives until evidence supports them. Household income remains unknown until confirmed. A ZIP income range cannot establish incentive eligibility. Program illustrations can appear separately with installation-date rules. The current Mass Save page lists different 2026 and 2027 rates, so the proposal's rebate must not become a permanent constant.

Sources are [NEEP performance and sizing resources](https://neep.org/heating-electrification/ccashp-specification-product-list), [Massachusetts electricity data](https://www.eia.gov/electricity/monthly/epm_table_grapher.php?t=epmt_5_6_a), [Massachusetts gas data](https://www.eia.gov/dnav/ng/NG_PRI_SUM_DCU_SMA_M.htm), [heating oil and propane data](https://www.eia.gov/petroleum/heatingoilpropane/), and [Mass Save air-source heat pumps](https://www.masssave.com/residential/rebates-offers-services/heating-and-cooling/heat-pumps/air-source-heat-pumps).

## Ranking, missing data and saved output

Show a small comparison of compatible options, identifying the lowest estimated installed cost, lowest modeled operating cost and strongest modeled coverage when available. Explain ranking criteria. Unknown duct availability should produce conditional alternatives. Unknown heating fuel should produce separate baseline scenarios. Missing reliable unit/area data should produce an incomplete screening result automatically.

Save property/source snapshots, selected comparable models and weights, package IDs and quantities, inclusion rules, rates and effective dates, equipment-performance source/version, method version, result distributions and missing-data explanations. Preserve existing history. Reopening should display the saved version. Recalculation creates a new version with current approved data. Use organization-scoped identity and existing concurrency/retry protections.

The UI should display the modeled installation range, annual cost/savings range, nominal equipment and modeled cold-weather coverage, plus a concise explanation of assumptions. Optional corrections can recalculate the result. Existing manual estimates need their method ID retained for historical interpretation. The existing proposal-styled evaluation PDF can render the saved automatic output.

## Approval and implementation sequence

1. Approve the comparable-home model, initial geography, uncertainty display and incomplete-result behavior.
2. Approve candidate package families, catalog labor and margins, and the standard/complex installation allowances. Confirm the exact multi-zone combinations and any additional air handlers or larger outdoor units.
3. Prepare the Massachusetts reference extract and its sample counts. Validate area mapping, heating-load semantics and weighted ranges against actual Manual J and billing cases. One supplied proposal supports an initial check, with additional completed jobs needed to measure prediction error.
4. Add versioned equipment performance, tariff snapshots and package metadata. Keep package activation conditional on completed technical and commercial configuration.
5. Implement server calculations, automatic persistence and the shared one-click page flow from Property Explorer and Incoming Queries. Any schema extension should ship as additive SQL with the project's graceful-unavailable behavior.
6. Verify energy-unit conversions, scope comparisons, cold-weather shortfall, no-incentive baseline, negative savings, source outages, missing/ambiguous property data, duplicate prevention, concurrent recalculation, history and PDF output.

The draft package arithmetic has been checked against the bundled pricing formula. This research did not fit ResStock coefficients, validate full installation prices, or verify live organization overrides. Those are explicit readiness steps for activating the automatic model.
