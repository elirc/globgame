export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export function object(value, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new InputError("Expected an object.");
  if (Object.keys(value).some((key) => !keys.includes(key)))
    throw new InputError("Unknown field.");
  return value;
}
export function text(value, max, label) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw new InputError(`${label} must contain 1–${max} characters.`);
  return value.trim();
}
export function dateString(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value < "2000-01-01" ||
    value > "2100-12-31"
  )
    throw new InputError("Date must be YYYY-MM-DD between 2000 and 2100.");
  const date = new Date(value + "T00:00:00.000Z");
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new InputError("Date is not a real calendar day.");
  return value;
}
export function localeValue(value) {
  if (typeof value !== "string" || !["en-US", "en-GB"].includes(value))
    throw new InputError("Locale must be en-US or en-GB.");
  return value;
}
export function versionValue(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value >= 2147483647)
    throw new InputError("Version must be a positive bounded integer.");
  return value;
}
export function puzzleDraft(value) {
  object(value, ["title", "date", "locale", "rootLabel", "categories"]);
  const title = text(value.title, 120, "Title"),
    date = dateString(value.date),
    locale = localeValue(value.locale),
    rootLabel = text(value.rootLabel, 80, "Root label");
  if (!Array.isArray(value.categories) || value.categories.length !== 4)
    throw new InputError("A mini puzzle requires exactly four categories.");
  const categories = value.categories.map((item) => {
    object(item, ["label", "hint", "members"]);
    const label = text(item.label, 80, "Category label");
    if (typeof item.hint !== "string" || item.hint.length > 16)
      throw new InputError("Hint must be text of at most 16 characters.");
    if (!Array.isArray(item.members) || item.members.length !== 4)
      throw new InputError("Each category requires four members.");
    return {
      label,
      hint: item.hint.trim(),
      members: item.members.map((member) => text(member, 60, "Member")),
    };
  });
  const unique = (values) =>
    new Set(values.map((v) => v.toLocaleLowerCase("en-US"))).size ===
    values.length;
  if (
    !unique(categories.map((c) => c.label)) ||
    !unique(categories.flatMap((c) => c.members))
  )
    throw new InputError(
      "Category labels and all sixteen members must be unique, ignoring case.",
    );
  return { title, date, locale, rootLabel, categories };
}
export function dailyFilters(params) {
  for (const key of params.keys()) {
    if (
      !["locale", "size", "date"].includes(key) ||
      params.getAll(key).length !== 1
    )
      throw new InputError("Unknown or repeated filter.");
  }
  const size = (params.get("size") ?? "mini").toLowerCase();
  if (!["mini", "big"].includes(size))
    throw new InputError("Size must be mini or big.");
  return {
    locale: localeValue(params.get("locale") ?? "en-US"),
    size,
    date: dateString(
      params.get("date") ?? new Date().toISOString().slice(0, 10),
    ),
  };
}
export function listFilters(params) {
  for (const key of params.keys()) {
    if (
      !["q", "page", "status"].includes(key) ||
      params.getAll(key).length !== 1
    )
      throw new InputError("Unknown or repeated filter.");
  }
  const raw = params.get("page") ?? "1";
  if (!/^[1-9]\d{0,4}$/.test(raw))
    throw new InputError("Page must be between 1 and 99999.");
  const q = params.get("q") ?? "";
  if (q.length > 120)
    throw new InputError("Search is limited to 120 characters.");
  const status = params.get("status") ?? "all";
  if (!["all", "draft", "published", "archived"].includes(status))
    throw new InputError("Unknown puzzle status.");
  return { q: q.trim(), page: Number(raw), status };
}
