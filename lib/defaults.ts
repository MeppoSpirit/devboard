import type { Tags } from "./types";

export const DEFAULT_TAGS: Tags = {
  types: [
    { id: "t-audio", name: "Audio", color: "#7cc4ff" },
    { id: "t-puzzle", name: "Puzzle", color: "#ff9fcf" },
    { id: "t-material", name: "Material", color: "#9be3b0" },
    { id: "t-level", name: "Level design", color: "#ffd56b" },
    { id: "t-blueprint", name: "Blueprint", color: "#b9a4ff" },
    { id: "t-anomaly", name: "Anomaly", color: "#ff8f70" },
    { id: "t-art", name: "Art / model", color: "#7fe0e0" },
    { id: "t-bug", name: "Bug", color: "#ff6b7d" },
  ],
  levels: [
    { id: "l-opening", name: "Opening", color: "#f2a65a" },
    { id: "l-0", name: "Level 0", color: "#e3c544" },
    { id: "l-exit8", name: "Exit 8", color: "#5aa9e6" },
  ],
};
