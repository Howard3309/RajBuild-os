// An on-device text classifier. Nearest neighbours use TF-IDF learned from
// example questions. Answers can only come from pre-authorised project facts.
const examples = {
  schedule: [
    "finish date",
    "when is handover delayed",
    "when is the expected handover finish completion date forecast",
    "which tasks are late delayed overdue blocked or at risk",
    "what is causing a delay to the critical path schedule",
    "are we behind schedule and how many days",
  ],
  progress: [
    "how much physical work is complete compared to the plan",
    "is there a progress discrepancy between the dpr and official figures",
    "how far is actual progress behind planned progress",
  ],
  costs: [
    "how much have we spent on the project budget so far",
    "what is the cost performance index cpi and spi",
    "compare earned value ev versus planned value pv and actual cost ac",
    "show schedule performance index evm",
  ],
  profit: [
    "will we make a profit or a loss",
    "what is the estimated final margin at completion",
    "what is our forecast eac estimate at completion",
    "are we over budget and by how much",
  ],
  cash: [
    "how much cash is outstanding and how much have we paid",
    "what are the approved unpaid bills due payables and cash flow",
    "how much more money is required to finish",
  ],
  inventory: [
    "which materials will run out of stock",
    "show material shortages and procurement needs for the next month",
    "which inventory items are short and when do we need them",
  ],
  contractors: [
    "which contractor has the lowest performance score",
    "how do contractors compare on quality delivery and inspections",
    "who is performing poorly on site",
  ],
  orders: [
    "which purchase orders do not match the invoices",
    "show mismatched po receipts and delivery exceptions",
    "what bills are unmatched",
  ],
  reports: [
    "summarise the latest daily weekly report",
    "what was escalated in the last management summary",
    "give me a project briefing",
  ],
};
export type Topic = keyof typeof examples;
export type Answers = Partial<Record<Topic, string>>;
const noise = new Set(
  "the for do does that what are was with how can have has this from and much which when who our you about please tell show project give will there any".split(
    " ",
  ),
);
const tokens = (s: string) =>
  Array.from(
    new Set(
      (s.toLowerCase().match(/[a-z0-9]+/g) ?? [])
        .filter((w) => w.length > 1 && !noise.has(w))
        .map((w) => (w.length > 4 ? w.replace(/s$/, "") : w)),
    ),
  );
const corpus = Object.entries(examples).flatMap(([topic, items]) =>
  items.map((q) => ({ topic: topic as Topic, words: tokens(q) })),
);
const frequency = new Map<string, number>();
for (const row of corpus)
  for (const word of row.words)
    frequency.set(word, (frequency.get(word) ?? 0) + 1);
const weight = (w: string) =>
  Math.log((1 + corpus.length) / (1 + (frequency.get(w) ?? 0))) + 1;
const length = (words: string[]) =>
  Math.sqrt(words.reduce((n, w) => n + weight(w) ** 2, 0));
export function classify(question: string): Topic | null {
  const query = tokens(question.slice(0, 320)).filter((w) => frequency.has(w));
  if (!query.length) return null;
  let best = 0.16,
    topic: Topic | null = null;
  const norm = length(query);
  for (const doc of corpus) {
    const dot = doc.words.reduce(
      (n, w) => n + (query.includes(w) ? weight(w) ** 2 : 0),
      0,
    );
    const similarity = dot / (norm * length(doc.words));
    if (similarity > best) {
      best = similarity;
      topic = doc.topic;
    }
  }
  return topic;
}
export function answer(question: string, facts: Answers) {
  const topic = classify(question);
  return topic
    ? (facts[topic] ?? "No authorised figures are available for that question.")
    : "I could not identify a supported topic. Try one of the sample questions.";
}
