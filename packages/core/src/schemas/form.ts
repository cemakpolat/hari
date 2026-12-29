import { z } from 'zod';
import { SelectOptionSchema } from './ambiguity';

// ─────────────────────────────────────────────────────────────────────────────
// Form Field Schemas
//
// When the agent needs structured input from the user, it emits FormField
// primitives. Unlike ambiguity controls (which refine agent interpretation),
// form fields collect *new information* the agent doesn't yet have.
//
// Examples:
//   - "I need your travel dates to search flights"
//   - "Configure these deployment parameters"
//   - "Provide authentication credentials"
//
// Form fields support validation, conditional visibility, help text, and
// the same safety/trust primitives as actions (e.g. sensitive data warnings).
// ─────────────────────────────────────────────────────────────────────────────

export const ValidationRuleSchema = z.object({
  type: z.enum(['required', 'email', 'url', 'min', 'max', 'pattern', 'custom']),
  message: z.string(),
  /** For min/max rules */
  value: z.union([z.number(), z.string()]).optional(),
  /** For pattern rules (regex string) */
  pattern: z.string().optional(),
});

export type ValidationRule = z.infer<typeof ValidationRuleSchema>;

export const BaseFieldSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
  /** Help text shown below the field */
  helpText: z.string().optional(),
  placeholder: z.string().optional(),
  required: z.boolean().default(false),
  disabled: z.boolean().default(false),
  /** Validation rules — omit or pass [] when no rules are needed */
  validation: z.array(ValidationRuleSchema).optional(),
  /** Default value */
  defaultValue: z.unknown().optional(),
  /** Whether this field contains sensitive data (passwords, API keys, etc.) */
  sensitive: z.boolean().optional(),
  /**
   * Conditional visibility rule.
   * Example: { dependsOn: 'deployment_type', value: 'production' }
   */
  conditionalVisibility: z
    .object({
      dependsOn: z.string(),
      value: z.unknown(),
    })
    .optional(),
});

// ─── Text Input ───────────────────────────────────────────────────────────────

export const TextInputFieldSchema = BaseFieldSchema.extend({
  type: z.literal('text'),
  multiline: z.boolean().optional(),
  rows: z.number().optional(),
  maxLength: z.number().optional(),
  autocomplete: z.string().optional(),
});

export type TextInputField = z.infer<typeof TextInputFieldSchema>;

// ─── Number Input ─────────────────────────────────────────────────────────────

export const NumberInputFieldSchema = BaseFieldSchema.extend({
  type: z.literal('number'),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  unit: z.string().optional(), // e.g., "ms", "$", "GB"
});

export type NumberInputField = z.infer<typeof NumberInputFieldSchema>;

// ─── Date/Time Input ──────────────────────────────────────────────────────────

export const DateTimeInputFieldSchema = BaseFieldSchema.extend({
  type: z.literal('datetime'),
  mode: z.enum(['date', 'time', 'datetime']).default('date'),
  minDate: z.string().optional(), // ISO 8601
  maxDate: z.string().optional(), // ISO 8601
});

export type DateTimeInputField = z.infer<typeof DateTimeInputFieldSchema>;

// ─── Select (Dropdown) ────────────────────────────────────────────────────────
// Note: Reusing SelectOptionSchema from ambiguity.ts for consistency

const FormSelectOptionSchema = SelectOptionSchema.extend({
  disabled: z.boolean().optional(),
});

export type FormSelectOption = z.infer<typeof FormSelectOptionSchema>;

export const SelectFieldSchema = BaseFieldSchema.extend({
  type: z.literal('select'),
  options: z.array(FormSelectOptionSchema),
  multiple: z.boolean().default(false),
  searchable: z.boolean().default(false),
});

export type SelectField = z.infer<typeof SelectFieldSchema>;

// ─── Checkbox ─────────────────────────────────────────────────────────────────

export const CheckboxFieldSchema = BaseFieldSchema.extend({
  type: z.literal('checkbox'),
  defaultValue: z.boolean().optional(),
});

export type CheckboxField = z.infer<typeof CheckboxFieldSchema>;

// ─── Radio Group ──────────────────────────────────────────────────────────────

export const RadioFieldSchema = BaseFieldSchema.extend({
  type: z.literal('radio'),
  options: z.array(FormSelectOptionSchema),
  layout: z.enum(['vertical', 'horizontal']).default('vertical'),
});

export type RadioField = z.infer<typeof RadioFieldSchema>;

// ─── File Upload ──────────────────────────────────────────────────────────────

export const FileUploadFieldSchema = BaseFieldSchema.extend({
  type: z.literal('file'),
  accept: z.array(z.string()).optional(), // MIME types: ['image/*', '.pdf']
  multiple: z.boolean().default(false),
  maxSizeMB: z.number().optional(),
  /** Whether uploaded file should be displayed as preview */
  showPreview: z.boolean().default(true),
});

export type FileUploadField = z.infer<typeof FileUploadFieldSchema>;

// ─── Slider ───────────────────────────────────────────────────────────────────

export const SliderFieldSchema = BaseFieldSchema.extend({
  type: z.literal('slider'),
  min: z.number().default(0),
  max: z.number().default(100),
  step: z.number().default(1),
  showValue: z.boolean().default(true),
  minLabel: z.string().optional(),
  maxLabel: z.string().optional(),
});

export type SliderField = z.infer<typeof SliderFieldSchema>;

// ─── Hidden Field ─────────────────────────────────────────────────────────────

export const HiddenFieldSchema = BaseFieldSchema.extend({
  type: z.literal('hidden'),
  /** Hidden fields always have a value */
  defaultValue: z.unknown(),
});

export type HiddenField = z.infer<typeof HiddenFieldSchema>;

// ─── Color Picker ─────────────────────────────────────────────────────────────

export const ColorFieldSchema = BaseFieldSchema.extend({
  type: z.literal('color'),
  /** Optional preset swatches (hex strings) shown below the native picker. */
  swatches: z.array(z.string()).optional(),
});

export type ColorField = z.infer<typeof ColorFieldSchema>;

// ─── Date Range ───────────────────────────────────────────────────────────────

export const DateRangeFieldSchema = BaseFieldSchema.extend({
  type: z.literal('date_range'),
  minDate: z.string().optional(), // ISO 8601 date
  maxDate: z.string().optional(),
  startLabel: z.string().default('Start date'),
  endLabel: z.string().default('End date'),
});

export type DateRangeField = z.infer<typeof DateRangeFieldSchema>;

/** Value shape emitted by DateRange fields */
export interface DateRangeValue {
  start: string;
  end: string;
}

// ─── Autocomplete ─────────────────────────────────────────────────────────────

export const AutocompleteFieldSchema = BaseFieldSchema.extend({
  type: z.literal('autocomplete'),
  /** Static option list filtered client-side as the user types. */
  options: z.array(FormSelectOptionSchema),
  /** Minimum characters to type before suggestions appear. */
  minChars: z.number().default(1),
  /** Maximum number of suggestions to display at once. */
  maxSuggestions: z.number().default(8),
  /** Allow free-form text that doesn't match any option. */
  allowCustomValue: z.boolean().default(false),
});

export type AutocompleteField = z.infer<typeof AutocompleteFieldSchema>;

// ─── Voice Input ──────────────────────────────────────────────────────────────
// A microphone button that captures speech and populates a text field.
// Requires the Web Speech API (Chrome/Edge; graceful degradation elsewhere).

export const VoiceFieldSchema = BaseFieldSchema.extend({
  type: z.literal('voice'),
  /**
   * BCP-47 language tag sent to the SpeechRecognition engine.
   * @default 'en-US'
   */
  language: z.string().default('en-US'),
  /**
   * Whether to keep the microphone open for multiple utterances.
   * @default false
   */
  continuous: z.boolean().default(false),
  /**
   * Show interim (in-progress) transcripts as the user speaks.
   * @default true
   */
  interimResults: z.boolean().default(true),
  /**
   * How the transcript is merged with an existing value.
   * 'replace'      — replaces the current value
   * 'append-space' — appends with a leading space separator
   */
  appendMode: z.enum(['replace', 'append', 'append-space']).default('replace'),
  /**
   * Human-readable hint shown below the mic button describing what to say.
   * Example: 'Describe your symptoms in detail'
   */
  prompt: z.string().optional(),
  /**
   * Maximum recording duration in seconds before auto-stop.
   * @default 60
   */
  maxDurationSeconds: z.number().default(60),
});

export type VoiceField = z.infer<typeof VoiceFieldSchema>;

// ─── Rich Text Editor ─────────────────────────────────────────────────────────
// A textarea with a Markdown toolbar (Bold, Italic, Link, lists).
// The value stored is a Markdown string.

export const RichTextFieldSchema = BaseFieldSchema.extend({
  type: z.literal('rich_text'),
  /**
   * Which toolbar buttons to show.
   * @default ['bold', 'italic', 'link']
   */
  toolbar: z.array(z.enum(['bold', 'italic', 'underline', 'link', 'ordered-list', 'unordered-list']))
    .optional(),
  /** Visible row count of the underlying textarea. @default 5 */
  rows: z.number().optional(),
  /** Minimum character count for validation. */
  minLength: z.number().optional(),
  /** Maximum character count for validation. */
  maxLength: z.number().optional(),
});

export type RichTextField = z.infer<typeof RichTextFieldSchema>;

// ─── Discriminated Union ──────────────────────────────────────────────────────

export const FormFieldSchema = z.discriminatedUnion('type', [
  TextInputFieldSchema,
  NumberInputFieldSchema,
  DateTimeInputFieldSchema,
  SelectFieldSchema,
  CheckboxFieldSchema,
  RadioFieldSchema,
  FileUploadFieldSchema,
  SliderFieldSchema,
  HiddenFieldSchema,
  ColorFieldSchema,
  DateRangeFieldSchema,
  AutocompleteFieldSchema,
  VoiceFieldSchema,
  RichTextFieldSchema,
]);

export type FormField = z.infer<typeof FormFieldSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Form Section — grouping and organization
// ─────────────────────────────────────────────────────────────────────────────

/**
 * FormSection is a recursive type: a section may contain `subsections` which
 * are themselves FormSections.  We must declare the TypeScript interface first
 * so that the z.lazy() call below can reference it.
 */
export interface FormSection {
  id: string;
  title: string;
  description?: string;
  fields: FormField[];
  /** Nested sub-sections rendered indented below this section's fields. */
  subsections?: FormSection[];
  collapsible: boolean;
  defaultCollapsed: boolean;
  columns: 1 | 2 | 3;
}

// Note: `z.ZodType<FormSection>` would be ideal but Zod's `_input` type for
// fields with `.default()` differs from the output type, causing a type mismatch.
// We use a type assertion so the exported schema carries the correct output type
// without fighting TypeScript over input vs. output generics.
 
export const FormSectionSchema: z.ZodType<FormSection> = z.lazy(() =>
  z.object({
    id: z.string(),
    title: z.string(),
    description: z.string().optional(),
    fields: z.array(FormFieldSchema),
    /** Nested sub-sections rendered indented below this section's fields. */
    subsections: z.array(FormSectionSchema).optional(),
    /** Whether this section is collapsible */
    collapsible: z.boolean().default(false),
    /** Default collapsed state (only if collapsible) */
    defaultCollapsed: z.boolean().default(false),
    /**
     * Number of columns for the field grid in this section.
     * Fields are laid out left-to-right then wrapped into the next row.
     * @default 1
     */
    columns: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
  })
) as unknown as z.ZodType<FormSection>;

// ─────────────────────────────────────────────────────────────────────────────
// Wizard Step — groups sections into a named step for multi-step forms
// ─────────────────────────────────────────────────────────────────────────────

export const FormStepSchema = z.object({
  /** Stable identifier for this step. */
  id: z.string(),
  /** Display title shown in the step indicator. */
  title: z.string(),
  /** IDs of FormSections that belong to this step. */
  sectionIds: z.array(z.string()),
});

export type FormStep = z.infer<typeof FormStepSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Form Submission
//
// When user submits a form, this payload is sent to the agent.
// ─────────────────────────────────────────────────────────────────────────────

export const FormSubmissionSchema = z.object({
  event: z.literal('form_submission'),
  formId: z.string(),
  intentId: z.string().uuid(),
  values: z.record(z.string(), z.unknown()),
  timestamp: z.number(),
});

export type FormSubmission = z.infer<typeof FormSubmissionSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Form Validation Response
//
// Agent can respond with validation errors after submission.
// ─────────────────────────────────────────────────────────────────────────────

export const FieldErrorSchema = z.object({
  fieldId: z.string(),
  message: z.string(),
});

export type FieldError = z.infer<typeof FieldErrorSchema>;

export const FormValidationResponseSchema = z.object({
  event: z.literal('form_validation_response'),
  formId: z.string(),
  valid: z.boolean(),
  errors: z.array(FieldErrorSchema).default([]),
  /** Global form-level error message */
  globalError: z.string().optional(),
});

export type FormValidationResponse = z.infer<typeof FormValidationResponseSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Rate Limit Config
//
// Optional throttle on form submission frequency.  Pass this in the intent
// payload (or directly to FormRenderer) to prevent spam submissions.
//
// Example:
//   rateLimit: { maxAttempts: 3, windowMs: 60_000 }  // max 3 per minute
// ─────────────────────────────────────────────────────────────────────────────

export const FormRateLimitSchema = z.object({
  /** Maximum number of submissions allowed within the window. */
  maxAttempts: z.number().int().positive(),
  /** Rolling time window in milliseconds. */
  windowMs: z.number().int().positive(),
});

export type FormRateLimit = z.infer<typeof FormRateLimitSchema>;
