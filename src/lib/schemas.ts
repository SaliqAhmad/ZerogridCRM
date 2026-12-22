import { crmUuid } from "@/lib/validation";
import { z } from "zod";

export const SERVICE_TYPES = ["solar", "hvac", "roofing"] as const;
export const LEAD_STATUSES = ["new", "contacted", "qualified", "quoted", "won", "lost"] as const;
export const ORG_ROLES = ["admin", "sales"] as const;

export type ServiceType = (typeof SERVICE_TYPES)[number];
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export type OrgRole = (typeof ORG_ROLES)[number];

export const LEADS_PAGE_SIZE = 25;

/** Digits, spaces, +, -, (, ), . with 7–15 digits. */
const phoneField = z
  .string()
  .trim()
  .max(40, "Phone is too long")
  .optional()
  .refine(
    (v) =>
      !v ||
      (/^[+\d\s().-]+$/.test(v) &&
        (v.match(/\d/g)?.length ?? 0) >= 7 &&
        (v.match(/\d/g)?.length ?? 0) <= 15),
    {
      message: "Enter a valid phone number",
    },
  )
  .transform((v) => (v ? v : undefined));

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

const optionalProjectValue = z.preprocess(
  (value) => (value === "" || value === null ? undefined : value),
  z.coerce
    .number({ message: "Enter a number" })
    .min(0, "Value cannot be negative")
    .max(100_000_000, "Value is too large")
    .optional(),
);

const leadFields = z.object({
  name: z.string().trim().min(1, "Name is required").max(160),
  email: z.string().trim().email("Enter a valid email").optional().or(z.literal("")),
  phone: phoneField,
  address: optionalText(300),
  service_type: z.enum(SERVICE_TYPES).default("solar"),
  status: z.enum(LEAD_STATUSES).default("new"),
  source: optionalText(60),
  estimated_value: optionalProjectValue,
  notes: optionalText(4000),
  assigned_to: crmUuid().optional().or(z.literal("")),
});
const hasLeadContact = (lead: { email?: string | undefined; phone?: string | undefined }) =>
  Boolean(lead.email || lead.phone);
const leadContactIssue = {
  message: "Provide at least an email or a phone number",
  path: ["email"],
};

export const leadInputSchema = leadFields.refine(hasLeadContact, leadContactIssue);
export const manualLeadInputSchema = leadFields
  .omit({ service_type: true, status: true, source: true })
  .extend({ address: z.string().trim().min(1, "Enter the property address").max(300) })
  .refine(hasLeadContact, leadContactIssue);

export type LeadInput = z.infer<typeof leadInputSchema>;
export type ManualLeadInput = z.infer<typeof manualLeadInputSchema>;

export const publicLeadSchema = leadFields
  .omit({ status: true, assigned_to: true })
  .refine(hasLeadContact, leadContactIssue);

export const leadContactFields = z.object({
  email: z.string().trim().email("Enter a valid email").optional().or(z.literal("")),
  phone: phoneField,
});

/** Editable lead fields on the detail page. Must keep an email or phone (database rule). */
export const leadUpdateSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(160),
    ...leadContactFields.shape,
    address: optionalText(300),
    service_type: z.enum(SERVICE_TYPES),
    source: optionalText(60),
    estimated_value: optionalProjectValue,
    notes: optionalText(4000),
    assigned_to: crmUuid().optional().or(z.literal("")),
  })
  .refine((v) => (v.email && v.email.length > 0) || (v.phone && v.phone.length > 0), {
    message: "Keep at least an email or a phone number",
    path: ["email"],
  });

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid email"),
});

export const orgThemeSchema = z
  .object({
    primary: z.string().optional(),
    primary_foreground: z.string().optional(),
    accent: z.string().optional(),
    accent_foreground: z.string().optional(),
    background: z.string().optional(),
    foreground: z.string().optional(),
    card: z.string().optional(),
    card_foreground: z.string().optional(),
    sidebar: z.string().optional(),
    sidebar_foreground: z.string().optional(),
    sidebar_primary: z.string().optional(),
    sidebar_primary_foreground: z.string().optional(),
    sidebar_accent: z.string().optional(),
    sidebar_accent_foreground: z.string().optional(),
    sidebar_border: z.string().optional(),
    muted: z.string().optional(),
    muted_foreground: z.string().optional(),
    border: z.string().optional(),
    font_display: z.string().optional(),
    font_sans: z.string().optional(),
    logo_url: z.string().optional(),
    logo_dark_url: z.string().optional(),
    favicon_url: z.string().optional(),
    powered_by_servn: z.boolean().optional(),
  })
  .optional()
  .nullable();

export type OrgTheme = z.infer<typeof orgThemeSchema>;

export const orgSettingsSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(120),
  logo_url: z.string().trim().url("Enter a valid URL").max(500).optional().or(z.literal("")),
  theme: orgThemeSchema,
});

export const taskDescriptionSchema = z.string().trim().max(4000).nullish();

export const taskUpdateInputSchema = z.object({
  description: taskDescriptionSchema,
  title: z.string().trim().min(1, "Title is required").max(200),
  due_date: z.iso
    .date()
    .nullish()
    .transform((value) => value ?? null),
  assigned_to: crmUuid().optional().or(z.literal("")),
  assignee_ids: z.array(crmUuid()).min(1, "Choose at least one assignee.").max(50).optional(),
});

export const taskInputSchema = taskUpdateInputSchema.refine(
  (task) => Boolean(task.assignee_ids?.length || task.assigned_to),
  {
    message: "Choose at least one assignee.",
    path: ["assignee_ids"],
  },
);

export type LeadUpdate = z.infer<typeof leadUpdateSchema>;

export const leadNoteSchema = z.object({
  content: z.string().trim().min(1, "Note cannot be empty").max(4000),
});

export const organizationSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(48)
    .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/, "Lowercase letters, numbers and dashes only"),
  owner_email: z.string().trim().email("Enter a valid email"),
  owner_name: z.string().trim().min(1, "Name is required").max(120),
  logo_url: z.string().trim().url().optional().or(z.literal("")),
});

export const memberInviteSchema = z.object({
  email: z.string().trim().email("Enter a valid email"),
  full_name: z.string().trim().min(1, "Name is required").max(120),
  role: z.string().trim().min(1, "Select a role").default("sales"),
});

export const apiKeySchema = z.object({
  name: z.string().trim().min(1, "Give the key a name").max(80),
});

export const signInSchema = z.object({
  email: z.string().trim().email("Enter a valid email"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

export const setPasswordSchema = z
  .object({
    password: z.string().min(8, "Use at least 8 characters"),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, {
    message: "Passwords do not match",
    path: ["confirm"],
  });
