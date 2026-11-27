import { z } from "zod";
export function crmUuid(message = "Invalid uuid") { return z.string().uuid(message); }
