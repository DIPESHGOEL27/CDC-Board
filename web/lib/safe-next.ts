/** Only same-site relative paths are allowed as a post-sign-in destination. */
export function safeNext(value: string | string[] | undefined): string {
  if (typeof value !== "string") return "/";
  const isRelative = value.startsWith("/") && !value.startsWith("//");
  const hasUnsafeChars = /[\\\u0000-\u001f\u007f]/.test(value);
  return isRelative && !hasUnsafeChars ? value : "/";
}
