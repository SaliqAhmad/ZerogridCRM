import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { z } from "zod";
import {
  assessorTown,
  type AssessorRecord,
  type AssessorResult,
  type AssessorSection,
} from "./assessor";
import type { ParcelProperties } from "./parcels";

type ParcelIdentity = Pick<ParcelProperties, "townId" | "propertyId" | "address">;
type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;
const children = (node: Node) => ("childNodes" in node ? node.childNodes : []);
const isElement = (node: Node): node is Element => "tagName" in node;
const attr = (node: Element, name: string) => node.attrs.find((a) => a.name === name)?.value;
const descendants = (node: Node): Element[] =>
  children(node).flatMap((child) => (isElement(child) ? [child, ...descendants(child)] : []));

function visibleText(node: Node): string {
  if (isElement(node) && ["script", "style", "template", "input"].includes(node.tagName)) return "";
  if (isElement(node) && node.tagName === "br") return " ";
  if ("value" in node) return node.value;
  return children(node).map(visibleText).join("");
}

const cleanText = (node: Node) => visibleText(node).replace(/\s+/g, " ").trim();
const fieldKey = (label: string) => label.toLowerCase().replace(/[^a-z]/g, "");

function addressKey(address: string) {
  return address
    .toUpperCase()
    .trim()
    .replace(/[.,]/g, "")
    .replace(/\s*(?:#|\b(?:APT|UNIT)\s+)\s*/g, " #")
    .replace(/\s+/g, " ");
}

function parcelIdKey(id: string) {
  return id
    .toUpperCase()
    .split(/\s*[/_-]\s*/)
    .map((part) => part.trim())
    .join("-")
    .replace(/-+$/, "");
}

function sameAssessment(mblu: string, parcel: ParcelIdentity) {
  if (!parcel.propertyId) return false;
  const expected = parcelIdKey(parcel.propertyId);
  if (parcelIdKey(mblu) === expected) return true;
  // Chelsea exports map-lot in MassGIS and leaves the intervening Vision block blank.
  const chelsea = parcel.townId === 57 && mblu.match(/^([^/]+)\/\s*\/([^/]+)\/\s*\/\s*$/);
  return Boolean(
    chelsea && `${chelsea[1]!.trim()}-${chelsea[2]!.trim()}`.toUpperCase() === expected,
  );
}
const sameAddress = (address: string, parcel: ParcelIdentity) =>
  Boolean(parcel.address && addressKey(address) === addressKey(parcel.address));

function legend(element: Element) {
  const label = children(element).find((child) => isElement(child) && child.tagName === "legend");
  return label ? cleanText(label) : "";
}

function enclosingSection(element: Element) {
  for (let node = element.parentNode; node && isElement(node); node = node.parentNode) {
    if (node.tagName === "fieldset") {
      const title = legend(node);
      if (title) return title;
    }
  }
  return "";
}

function tableSection(table: Element): AssessorSection | undefined {
  const caption = table.childNodes.find((node) => isElement(node) && node.tagName === "caption");
  const group = enclosingSection(table);
  const label = caption ? cleanText(caption) : "";
  const title = [...new Set([group, label].filter(Boolean))].join(" · ");
  if (!title) return;
  const rows: string[][] = [];
  let headers: string[] = [];
  for (const node of table.childNodes) {
    if (!isElement(node) || !["thead", "tbody", "tfoot"].includes(node.tagName)) continue;
    for (const row of node.childNodes) {
      if (!isElement(row) || row.tagName !== "tr") continue;
      const cells = row.childNodes.filter(
        (cell): cell is Element => isElement(cell) && ["th", "td"].includes(cell.tagName),
      );
      if (cells.some((cell) => descendants(cell).some((item) => item.tagName === "table")))
        continue;
      const values = cells.map(cleanText);
      if (!values.some(Boolean)) continue;
      if (!headers.length && !rows.length && cells.every((cell) => cell.tagName === "th")) {
        headers = values;
      } else {
        rows.push(values);
      }
    }
  }
  return rows.length ? { title, headers, rows } : undefined;
}

export function parseAssessorCard(
  html: string,
  url: string,
  parcel: ParcelIdentity,
  pid: string,
): AssessorRecord | undefined {
  const elements = descendants(parse(html));
  const field = (name: string) => {
    const node = elements.find((item) => attr(item, "id") === `MainContent_lbl${name}`);
    return node ? cleanText(node) : "";
  };
  if (
    field("Pid") !== pid ||
    !sameAssessment(field("Mblu"), parcel) ||
    !sameAddress(field("Location"), parcel)
  )
    return;

  const overview = elements
    .filter((item) => item.tagName === "dl" && attr(item, "id")?.startsWith("MainContent_"))
    .map((item) =>
      item.childNodes
        .filter((node) => isElement(node) && (node.tagName === "dt" || node.tagName === "dd"))
        .map(cleanText),
    )
    .filter((row) => row.length === 2 && row[0]);
  const sections = [
    { title: "Parcel summary", headers: [], rows: overview },
    ...elements
      .filter((item) => item.tagName === "table")
      .map(tableSection)
      .filter((section) => section !== undefined),
  ];
  if (sections.length < 2) throw new Error("Assessor card layout changed");

  const heating = sections
    .filter((section) => /building attributes/i.test(section.title))
    .map(({ title, rows }) => {
      const fields = new Map(rows.map(([label, value]) => [fieldKey(label ?? ""), value]));
      return {
        building: title.replace(/ · Building Attributes$/i, ""),
        fuel: fields.get("heatfuel") ?? fields.get("heatingfuel") ?? "",
        type: fields.get("heattype") ?? fields.get("heatingtype") ?? "",
      };
    });

  const card = new URL(url);
  const media = elements.flatMap((item) => {
    const id = attr(item, "id");
    const href = attr(item, "href");
    if (item.tagName !== "a" || !id || !href || !/_(imgPhotoLink|imgSketchUrl)$/.test(id))
      return [];
    try {
      const link = new URL(href, card);
      if (link.origin !== card.origin || link.username || link.password) return [];
      const label = id.endsWith("_imgPhotoLink") ? "Building photo" : "Building sketch";
      return [{ label, url: link.href }];
    } catch {
      return [];
    }
  });
  return { url, retrievedAt: new Date().toISOString(), heating, sections, media };
}

const addressResponse = z.object({
  d: z
    .array(
      z.object({
        id: z.string().regex(/^\d{1,12}$/),
        value: z.string(),
        mblu: z.string(),
      }),
    )
    .max(200),
});

async function readResponse(url: URL, signal: AbortSignal, limit: number, options?: RequestInit) {
  const response = await fetch(url, { ...options, signal, redirect: "error" });
  if (!response.ok || !response.body) throw new Error("Assessor source unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let output = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return output + decoder.decode();
      size += value.byteLength;
      if (size > limit) throw new Error("Assessor response too large");
      output += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function lookupAssessorRecord(
  base: string,
  parcel: ParcelIdentity,
  savedSource?: string | null,
): Promise<AssessorResult> {
  const signal = AbortSignal.timeout(8_000);
  const cardUrl = new URL("Parcel.aspx", base);
  if (savedSource) {
    try {
      const source = new URL(savedSource);
      const pid = source.searchParams.get("pid");
      if (
        source.origin === cardUrl.origin &&
        source.pathname.toLowerCase() === cardUrl.pathname.toLowerCase() &&
        pid &&
        /^\d{1,12}$/.test(pid)
      ) {
        const verifiedUrl = new URL(cardUrl);
        verifiedUrl.searchParams.set("pid", pid);
        const html = await readResponse(verifiedUrl, signal, 2_000_000, {
          headers: { Accept: "text/html" },
        });
        const record = parseAssessorCard(html, verifiedUrl.href, parcel, pid);
        if (record) return { status: "found", record };
      }
    } catch {
      // A stale assessor link can be recovered through the exact address lookup.
    }
  }
  const lookupAddress = async (address: string) => {
    const lookup = await readResponse(new URL("async.asmx/GetDataAddress", base), signal, 128_000, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ inVal: address, src: "i_address" }),
    });
    const { d: results } = addressResponse.parse(JSON.parse(lookup));
    return new Set(
      results
        .filter((row) => sameAssessment(row.mblu, parcel) && sameAddress(row.value, parcel))
        .map((row) => row.id),
    );
  };
  const address = parcel.address.trim().replace(/\s+/g, " ");
  const streetAddress = address.replace(/\s*(?:#\s*|\s+(?:APT|UNIT)\s+)[A-Z0-9-]+$/i, "");
  let matches = await lookupAddress(address);
  if (matches.size === 0 && streetAddress !== address) matches = await lookupAddress(streetAddress);
  if (matches.size !== 1) return { status: matches.size ? "ambiguous" : "unmatched" };
  const [pid] = matches;
  const url = new URL("Parcel.aspx", base);
  url.searchParams.set("pid", pid!);
  const html = await readResponse(url, signal, 2_000_000, { headers: { Accept: "text/html" } });
  const record = parseAssessorCard(html, url.href, parcel, pid!);
  return record ? { status: "found", record } : { status: "unmatched" };
}

const cache = new Map<string, { value: AssessorResult; expires: number }>();
const pending = new Map<string, Promise<AssessorResult>>();

export async function fetchAssessorRecord(
  parcel: ParcelIdentity,
  savedSource?: string | null,
): Promise<AssessorResult> {
  const town = assessorTown(parcel.townId);
  if (!town || !/^\d/.test(parcel.address.trim()) || !parcel.propertyId)
    return { status: "unmatched" };
  const key = JSON.stringify([
    parcel.townId,
    parcelIdKey(parcel.propertyId),
    addressKey(parcel.address),
  ]);
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  const existing = pending.get(key);
  if (existing) return existing;
  if (pending.size >= 5) return { status: "unavailable" };

  const request = lookupAssessorRecord(town.url, parcel, savedSource)
    .catch((): AssessorResult => ({ status: "unavailable" }))
    .then((value) => {
      cache.delete(key);
      const first = cache.keys().next();
      if (cache.size >= 128 && !first.done) cache.delete(first.value);
      const ttl = value.status === "found" ? 30 * 60_000 : 60_000;
      cache.set(key, { value, expires: Date.now() + ttl });
      return value;
    })
    .finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}
