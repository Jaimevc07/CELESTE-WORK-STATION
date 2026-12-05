/** Models offered when creating a chat (before a Claude session exists to list them). */
export const MODEL_CHOICES = [
  { value: "claude-opus-5-5", label: "Opus 5.5", hint: "El más capaz para trabajo complejo" },
  { value: "claude-fable-5-2", label: "Fable 5.2", hint: "Para los retos más difíciles" },
  { value: "claude-sonnet-5-5", label: "Sonnet 5.5", hint: "Rápido y eficiente" },
  { value: "claude-haiku-5-5", label: "Haiku 5.5", hint: "El más rápido para tareas simples" },
];

export const EFFORTS = [
  { value: "low", label: "Bajo" },
  { value: "medium", label: "Medio" },
  { value: "high", label: "Alto" },
  { value: "xhigh", label: "Muy alto" },
  { value: "max", label: "Máximo" },
];

export const DEFAULT_MODEL = "claude-opus-5-5";
export const DEFAULT_EFFORT = "medium";

export const modelName = (v?: string | null) => MODEL_CHOICES.find((m) => m.value === v)?.label;
export const effortName = (v?: string | null) => EFFORTS.find((e) => e.value === v)?.label;
