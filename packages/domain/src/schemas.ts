import { z } from "zod";
import { COUNTRY_CODES } from "./countries";
import { BUSINESS_PERMISSIONS, BUSINESS_ROLES } from "./permissions";

export const emailField = z.string().trim().toLowerCase().email("Enter a valid email address").max(254);
export const passwordField = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(200, "Password is too long")
  .refine((v) => /[a-zA-Z]/.test(v) && /[0-9]/.test(v), "Include at least one letter and one number");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD");
const url = z.string().trim().url("Enter a full URL including https://").max(500).refine(
  (v) => /^https?:\/\//i.test(v),
  "Only http(s) links are allowed",
);

export const registerSchema = z.object({
  email: emailField,
  password: passwordField,
  displayName: z.string().trim().min(2, "Name is too short").max(50),
  handle: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Handle must be at least 3 characters")
    .max(24, "Handle must be 24 characters or fewer")
    .regex(/^[a-z0-9_.]+$/, "Use letters, numbers, dots and underscores only"),
  birthDate: isoDate,
  country: z.enum(COUNTRY_CODES, { message: "Choose a supported country" }),
  acceptTerms: z.literal(true, { message: "You must accept the Terms and Privacy Policy" }),
  marketingOptIn: z.boolean().default(false),
  interests: z.array(z.string().max(40)).max(12).default([]),
  /** Personal accounts watch, enter and vote; business accounts run competitions in Studio. */
  accountType: z.enum(["personal", "business"]).default("personal"),
  /** The interface language the person picked before signing up. Without it, the country's main language is used. */
  locale: z.enum(["en", "ar", "he", "ur"]).optional(),
});
export type RegisterInput = z.input<typeof registerSchema>;

export const ACCOUNT_TYPES = ["personal", "business"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export const accountTypeSchema = z.object({ accountType: z.enum(ACCOUNT_TYPES) });

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Enter your password").max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(50).optional(),
  bio: z.string().trim().max(280).optional(),
  avatarUrl: url.nullable().optional(),
  privateAccount: z.boolean().optional(),
  interests: z.array(z.string().max(40)).max(12).optional(),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const createBusinessSchema = z.object({
  name: z.string().trim().min(2, "Business name is too short").max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Use at least 3 characters")
    .max(48)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens")
    .optional(),
  categorySlug: z.string().min(1, "Choose a category"),
  country: z.enum(COUNTRY_CODES, { message: "Choose a supported country" }),
  tagline: z.string().trim().max(120).optional(),
  description: z.string().trim().max(2000).optional(),
  websiteUrl: url.optional(),
  contactEmail: emailField.optional(),
});
export type CreateBusinessInput = z.infer<typeof createBusinessSchema>;

export const updateBusinessSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  categorySlug: z.string().min(1).optional(),
  tagline: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  websiteUrl: url.nullable().optional(),
  contactEmail: emailField.nullable().optional(),
  logoUrl: url.nullable().optional(),
  coverUrl: url.nullable().optional(),
  /** X3: curated city id (see CITIES), for local discovery. */
  city: z.string().max(40).nullable().optional(),
});
export type UpdateBusinessInput = z.infer<typeof updateBusinessSchema>;

const assignableRole = z.enum(BUSINESS_ROLES).exclude(["owner"]);
const overrides = z
  .object({
    grant: z.array(z.enum(BUSINESS_PERMISSIONS)).max(BUSINESS_PERMISSIONS.length).optional(),
    revoke: z.array(z.enum(BUSINESS_PERMISSIONS)).max(BUSINESS_PERMISSIONS.length).optional(),
  })
  .optional();

export const inviteMemberSchema = z.object({ email: emailField, role: assignableRole, permissionOverrides: overrides });
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

export const updateMemberSchema = z
  .object({ role: assignableRole.optional(), permissionOverrides: overrides })
  .refine((v) => v.role !== undefined || v.permissionOverrides !== undefined, "Nothing to update");
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;
