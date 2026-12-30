export interface VoiceOption {
  id: string;
  name: string;
  accent: "en-GB" | "en-US";
  natural?: boolean;
}

export const voices: VoiceOption[] = [
  // British English (Primary for Zhongkao & Gaokao listening) — verified live
  { id: "en-GB-HollieNeural", name: "英音 · Hollie（自然明快女声 · 推荐）", accent: "en-GB", natural: true },
  { id: "en-GB-OliverNeural", name: "英音 · Oliver（自然亲切男声 · 推荐）", accent: "en-GB", natural: true },
  { id: "en-GB-SoniaNeural", name: "英音 · Sonia（标准考场女声）", accent: "en-GB", natural: true },
  { id: "en-GB-RyanNeural", name: "英音 · Ryan（标准考场男声）", accent: "en-GB", natural: true },
  { id: "en-GB-LibbyNeural", name: "英音 · Libby（轻快女声）", accent: "en-GB" },
  { id: "en-GB-ThomasNeural", name: "英音 · Thomas（沉稳男声）", accent: "en-GB" },
  // American English — verified live
  { id: "en-US-EmmaMultilingualNeural", name: "美音 · Emma（自然女声 · 推荐）", accent: "en-US", natural: true },
  { id: "en-US-AndrewMultilingualNeural", name: "美音 · Andrew（自然男声 · 推荐）", accent: "en-US", natural: true },
  { id: "en-US-AvaMultilingualNeural", name: "美音 · Ava（亲切女声 · 推荐）", accent: "en-US", natural: true },
  { id: "en-US-BrianMultilingualNeural", name: "美音 · Brian（沉稳男声）", accent: "en-US", natural: true },
  { id: "en-US-JennyNeural", name: "美音 · Jenny（标准女声）", accent: "en-US" },
  { id: "en-US-GuyNeural", name: "美音 · Guy（播音男声）", accent: "en-US" },
];

export const PITCH_OPTIONS = [
  { value: "-8Hz", label: "低沉稳重 (-8Hz)" },
  { value: "-4Hz", label: "柔和偏低 (-4Hz)" },
  { value: "+0Hz", label: "自然标准 (0Hz)" },
  { value: "+4Hz", label: "轻快微扬 (+4Hz · 推荐)" },
  { value: "+8Hz", label: "明朗活泼 (+8Hz)" },
];
