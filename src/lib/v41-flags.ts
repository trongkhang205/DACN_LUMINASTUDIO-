import "server-only";

export function personalMemoryEnabled() {
  return process.env.V41_PERSONAL_MEMORY === "1";
}
