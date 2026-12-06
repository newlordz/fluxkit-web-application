export type Direction = "video" | "audio"

export const convertedName = (name: string, extension: string) =>
  `${name.replace(/\.[^.]+$/, "") || "masterfilepro"}.${extension}`

export const directionForHash = (page: string): Direction =>
  page === "audio-to-video" ? "audio" : "video"
