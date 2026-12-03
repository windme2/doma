export type Colorway = {
  id: string;
  name: string;
  shell: string; // anodised aluminium
  leather: string; // cushions and headband
  accent: string; // status light
  backdrop: string; // studio sweep
  backdropHi: string; // lit centre of the sweep
};

export const COLORWAYS: Colorway[] = [
  { id: "graphite", name: "Graphite", shell: "#565a61", leather: "#222327", accent: "#ff7a3c", backdrop: "#b8bec4", backdropHi: "#e9ecee" },
  { id: "crimson", name: "Crimson", shell: "#9e1c28", leather: "#181214", accent: "#ffcc33", backdrop: "#c89b93", backdropHi: "#f3dbd6" },
  { id: "tide", name: "Tide", shell: "#28496a", leather: "#14263a", accent: "#8fdcff", backdrop: "#87abc6", backdropHi: "#d5e7f5" },
  { id: "arctic", name: "Arctic", shell: "#dde3ea", leather: "#15181d", accent: "#c8ff00", backdrop: "#8db5aa", backdropHi: "#d7eee7" },
];
