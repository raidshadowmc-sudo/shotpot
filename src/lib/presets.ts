export interface BgPreset {
  id: string;
  label: string;
  kind: "gradient" | "solid" | "transparent";
  colors?: [string, string, string?];
  angle?: number;
  preview: string;
}

export const BG_PRESETS: BgPreset[] = [
  {
    id: "graphite",
    label: "Graphite",
    kind: "gradient",
    colors: ["#141413", "#262522", "#3f3c36"],
    angle: 135,
    preview: "linear-gradient(135deg, #141413 0%, #262522 54%, #3f3c36 100%)",
  },
  {
    id: "aurora",
    label: "Aurora",
    kind: "gradient",
    colors: ["#101836", "#1d4e68", "#2dd4bf"],
    angle: 135,
    preview: "linear-gradient(135deg, #101836 0%, #1d4e68 52%, #2dd4bf 100%)",
  },
  {
    id: "amber",
    label: "Amber",
    kind: "gradient",
    colors: ["#1b1510", "#613e1e", "#e8a23e"],
    angle: 135,
    preview: "linear-gradient(135deg, #1b1510 0%, #613e1e 55%, #e8a23e 100%)",
  },
  {
    id: "ocean",
    label: "Ocean",
    kind: "gradient",
    colors: ["#0b132b", "#1c2541", "#38bdf8"],
    angle: 145,
    preview: "linear-gradient(145deg, #0b132b 0%, #1c2541 55%, #38bdf8 100%)",
  },
  {
    id: "forest",
    label: "Forest",
    kind: "gradient",
    colors: ["#0c1f1a", "#14532d", "#34d399"],
    angle: 135,
    preview: "linear-gradient(135deg, #0c1f1a 0%, #14532d 55%, #34d399 100%)",
  },
  {
    id: "violet",
    label: "Violet",
    kind: "gradient",
    colors: ["#171026", "#581c87", "#e879f9"],
    angle: 135,
    preview: "linear-gradient(135deg, #171026 0%, #581c87 55%, #e879f9 100%)",
  },
  {
    id: "sand",
    label: "Warm",
    kind: "gradient",
    colors: ["#27222b", "#7c5c50", "#f5d0a9"],
    angle: 135,
    preview: "linear-gradient(135deg, #27222b 0%, #7c5c50 55%, #f5d0a9 100%)",
  },
  {
    id: "slate",
    label: "Slate",
    kind: "gradient",
    colors: ["#0d1117", "#1e293b", "#475569"],
    angle: 135,
    preview: "linear-gradient(135deg, #0d1117 0%, #1e293b 55%, #475569 100%)",
  },
  {
    id: "solid",
    label: "Solid",
    kind: "solid",
    preview: "#1e2438",
  },
  {
    id: "transparent",
    label: "None",
    kind: "transparent",
    preview: "repeating-conic-gradient(#2a2f3d 0% 25%, #191c25 0% 50%) 50% / 12px 12px",
  },
];

export const STROKE_COLORS = [
  "#ef4444",
  "#fbbf24",
  "#60a5fa",
  "#34d399",
  "#a78bfa",
  "#f8fafc",
];
