import { afterEach, expect, it, vi } from "vitest";
import { fetchAssessorRecord, parseAssessorCard } from "./assessor.server";

const parcel = { townId: 160, propertyId: "010_055_12", address: "1 TEST ST" };
const url = "https://gis.vgsi.com/LowellMA/Parcel.aspx?pid=17";
const card = `
  <dl id="MainContent_rowLocation">
    <dt>Location</dt><dd><span id="MainContent_lblLocation">1 TEST ST</span></dd>
  </dl>
  <span id="MainContent_lblMblu">010/ 055/ 12/ /</span>
  <span id="MainContent_lblPid">17</span>
  <fieldset><legend>Building 1 : Section 1</legend>
    <table><caption>Building Attributes</caption>
      <tr><th>Field</th><th>Description</th></tr>
      <tr><td>Heat Fuel</td><td>Oil</td></tr>
      <tr><td>Heat Type:</td><td>Steam</td></tr>
      <tr><td>Exterior</td><td>Brick &amp; stone<script>ignore()</script></td></tr>
    </table>
    <a id="MainContent_1_imgPhotoLink" href="javascript:alert(1)">invalid</a>
    <a id="MainContent_1_imgSketchUrl" href="ParcelSketch.ashx?pid=17&amp;bid=21">layout</a>
  </fieldset>
  <fieldset><legend>Building 2 : Section 1</legend>
    <table><caption>Building Attributes</caption>
      <tr><td>Heating Fuel</td><td></td></tr>
      <tr><td>Heating Type</td><td>Electric Baseboard</td></tr>
    </table>
  </fieldset>
  <fieldset><legend>Ownership History</legend>
    <table><tr><th>Sale Price</th><th>Sale Date</th></tr>
      <tr><td>$123,456</td><td>01/01/2020</td></tr>
    </table>
  </fieldset>`;

afterEach(() => vi.unstubAllGlobals());

it("preserves building sections and source values without returning executable markup", () => {
  const record = parseAssessorCard(card, url, parcel, "17");
  expect(record?.heating).toEqual([
    { building: "Building 1 : Section 1", fuel: "Oil", type: "Steam" },
    { building: "Building 2 : Section 1", fuel: "", type: "Electric Baseboard" },
  ]);
  expect(record?.sections[1]?.rows).toContainEqual(["Exterior", "Brick & stone"]);
  expect(record?.sections.at(-1)).toEqual({
    title: "Ownership History",
    headers: ["Sale Price", "Sale Date"],
    rows: [["$123,456", "01/01/2020"]],
  });
  expect(record?.media).toEqual([
    {
      label: "Building sketch",
      url: "https://gis.vgsi.com/LowellMA/ParcelSketch.ashx?pid=17&bid=21",
    },
  ]);
});

it("rejects a changed card ID, municipal ID or unit even on the same parcel", () => {
  expect(parseAssessorCard(card, url, parcel, "18")).toBeUndefined();
  expect(
    parseAssessorCard(card, url, { ...parcel, propertyId: "10_055_12" }, "17"),
  ).toBeUndefined();
  expect(
    parseAssessorCard(card, url, { ...parcel, address: "1 TEST ST #2" }, "17"),
  ).toBeUndefined();
});

it("deduplicates simultaneous requests and chooses an exact assessment instead of a shared address", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        d: [
          { id: "18", value: parcel.address, mblu: "010/055/13" },
          { id: "17", value: parcel.address, mblu: "010/055/12" },
        ],
      }),
    )
    .mockResolvedValueOnce(new Response(card));
  vi.stubGlobal("fetch", fetch);
  const [first, second] = await Promise.all([
    fetchAssessorRecord(parcel),
    fetchAssessorRecord(parcel),
  ]);
  expect(first.status).toBe("found");
  expect(second).toEqual(first);
  expect(await fetchAssessorRecord(parcel)).toEqual(first);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(String(fetch.mock.calls[1]?.[0])).toBe(url);
});

it("stops on multiple exact IDs and handles an unavailable source", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        d: [
          { id: "17", value: "2 TEST ST", mblu: "010/055/12" },
          { id: "18", value: "2 TEST ST", mblu: "010/055/12" },
        ],
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetch);
  await expect(
    fetchAssessorRecord({ ...parcel, townId: 56, address: "2 TEST ST" }),
  ).resolves.toEqual({ status: "ambiguous" });
  expect(fetch).toHaveBeenCalledTimes(1);
  await expect(fetchAssessorRecord({ ...parcel, address: "3 TEST ST" })).resolves.toEqual({
    status: "unavailable",
  });
});

it("falls back to the street address but still requires the exact unit and ID", async () => {
  const unit = { ...parcel, address: "1 TEST ST  #B" };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ d: [] }))
    .mockResolvedValueOnce(
      Response.json({
        d: [
          { id: "18", value: "1 TEST ST #A", mblu: "010/055/12" },
          { id: "19", value: "1 TEST ST #B", mblu: "010/055/13" },
          { id: "17", value: "1 TEST ST #B", mblu: "010/055/12" },
        ],
      }),
    )
    .mockResolvedValueOnce(new Response(card.replace(">1 TEST ST<", ">1 TEST ST #B<")));
  vi.stubGlobal("fetch", fetch);
  await expect(fetchAssessorRecord(unit)).resolves.toMatchObject({
    status: "found",
    record: { url },
  });
  expect(fetch.mock.calls.slice(0, 2).map(([, init]) => JSON.parse(init.body).inVal)).toEqual([
    "1 TEST ST #B",
    "1 TEST ST",
  ]);
  expect(String(fetch.mock.calls[2]?.[0])).toBe(url);
});

it("reuses a saved assessor card after confirming its assessment identity", async () => {
  const updatedParcel = { ...parcel, address: "17 TEST ST" };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(card.replace(">1 TEST ST<", ">17 TEST ST<")));
  vi.stubGlobal("fetch", fetch);
  await expect(fetchAssessorRecord(updatedParcel, url)).resolves.toMatchObject({
    status: "found",
    record: { url },
  });
  expect(fetch).toHaveBeenCalledOnce();
  expect(String(fetch.mock.calls[0]?.[0])).toBe(url);
});

it("matches a Chelsea map and lot across the assessor's blank block segment", () => {
  const chelsea = { townId: 57, address: "1 TEST ST", propertyId: "80-89" };
  const source = card.replace("010/ 055/ 12/ /", "80/  /  89/  / ");
  expect(parseAssessorCard(source, url, chelsea, "17")).toBeDefined();
  expect(parseAssessorCard(source, url, { ...chelsea, propertyId: "80-90" }, "17")).toBeUndefined();
  expect(parseAssessorCard(source, url, { ...chelsea, townId: 160 }, "17")).toBeUndefined();
});
