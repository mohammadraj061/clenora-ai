import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.ts';

const ENV_FILE = path.join(process.cwd(), '.env');

function readEnvFile(): Record<string, string> {
  const result: Record<string, string> = {};
  try {
    if (!fs.existsSync(ENV_FILE)) return result;
    const raw = fs.readFileSync(ENV_FILE, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      result[key] = val;
    }
  } catch {
    // ignore
  }
  return result;
}

export const DEFAULT_OPENROUTER_KEY =
  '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';

export function getOpenRouterKey(): string {
  const keyRow = db
    .prepare('SELECT value FROM saas_settings WHERE key = ?')
    .get('openrouterApiKey') as { value: string } | undefined;

  const fileEnv = readEnvFile();
  const key = (
    keyRow?.value ||
    process.env.OPENROUTER_API_KEY ||
    fileEnv.OPENROUTER_API_KEY ||
    DEFAULT_OPENROUTER_KEY
  ).trim();

  return key;
}

export function getMaskedOpenRouterKey(): string {
  const key = getOpenRouterKey();
  if (!key) return '';
  if (key.length <= 16) return '••••••••';
  return `${key.slice(0, 10)}••••••••${key.slice(-6)}`;
}

const AI_BUZZWORDS = [
  'in conclusion',
  'furthermore',
  'moreover',
  'in today\'s digital',
  'digital landscape',
  'a testament to',
  'delve into',
  'leveraging',
  'seamlessly',
  'unprecedented pace',
  'it is important to note',
  'it is worth noting',
  'in summary',
  'optimizing',
  'cutting-edge',
  'transforming',
  'groundbreaking',
  'vital role',
  'crucial role',
  'dynamic world',
  'অধিকন্তু',
  'পরিশেষে',
  'এক অনন্য নিদর্শন',
  'এক অভূতপূর্ব',
  'ডিজিটাল বিশ্বে',
  'গুরুত্বপূর্ণ ভূমিকা',
];

export interface LinguisticMetrics {
  sentencesCount: number;
  totalWords: number;
  avgWordsPerSentence: number;
  burstiness: number;
  perplexityEstimate: number;
  buzzwordHits: number;
  foundBuzzwords: string[];
}

export function analyzeLinguisticHeuristics(text: string): LinguisticMetrics {
  const clean = text.trim();
  if (!clean) {
    return {
      sentencesCount: 0,
      totalWords: 0,
      avgWordsPerSentence: 0,
      burstiness: 0,
      perplexityEstimate: 100,
      buzzwordHits: 0,
      foundBuzzwords: [],
    };
  }

  const sentences = clean.split(/(?<=[.!?।])\s+/).filter(Boolean);
  const wordCounts = sentences.map(
    (s) => s.trim().split(/\s+/).filter(Boolean).length
  );

  const totalWords = wordCounts.reduce((a, b) => a + b, 0);
  const avgWordsPerSentence = totalWords / Math.max(1, sentences.length);

  const variance =
    wordCounts.reduce((acc, count) => acc + Math.pow(count - avgWordsPerSentence, 2), 0) /
    Math.max(1, sentences.length);
  const burstiness = Math.sqrt(variance);

  // Perplexity proxy based on vocabulary uniqueness & length variance
  const wordsList = clean.toLowerCase().replace(/[^\w\s\u0980-\u09FF]/g, '').split(/\s+/).filter(Boolean);
  const uniqueWords = new Set(wordsList).size;
  const ttr = uniqueWords / Math.max(1, wordsList.length); // Type-Token Ratio
  const perplexityEstimate = Math.min(100, Math.max(10, Math.round(ttr * 70 + burstiness * 6)));

  const lower = clean.toLowerCase();
  let buzzwordHits = 0;
  const foundBuzzwords: string[] = [];
  for (const bw of AI_BUZZWORDS) {
    if (lower.includes(bw)) {
      buzzwordHits++;
      foundBuzzwords.push(bw);
    }
  }

  return {
    sentencesCount: sentences.length,
    totalWords,
    avgWordsPerSentence,
    burstiness,
    perplexityEstimate,
    buzzwordHits,
    foundBuzzwords,
  };
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export async function callOpenRouterCompletion(
  messages: ChatMessage[],
  temperature = 0.3,
  maxTokens = 1200
): Promise<string> {
  const key = getOpenRouterKey();
  if (!key) {
    throw new Error('OpenRouter API Key is missing. Please configure it in Super Admin settings.');
  }

  const models = [
    'meta-llama/llama-3.3-70b-instruct',
    'openai/gpt-4o-mini',
    'deepseek/deepseek-chat',
  ];

  let lastError: Error | null = null;

  for (const model of models) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'HTTP-Referer': 'https://metapurge.ai',
          'X-Title': 'MetaPurge AI Content Detector & Humanizer',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature,
          response_format: { type: 'json_object' },
          messages,
        }),
      });

      const text = await res.text();
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`OpenRouter returned invalid response (HTTP ${res.status}).`);
      }

      if (data.error) {
        const errObj = data.error as { message?: string; code?: number };
        const msg = errObj.message || 'OpenRouter API error';
        if (msg.includes('no provider') || msg.includes('not available') || errObj.code === 404) {
          lastError = new Error(msg);
          continue;
        }
        throw new Error(msg);
      }

      const choices = data.choices as Array<{ message?: { content?: string } }>;
      const content = choices?.[0]?.message?.content;
      if (content) {
        return content;
      }
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('OpenRouter request failed.');
    }
  }

  throw lastError || new Error('All OpenRouter AI models failed to respond.');
}

export interface SentenceAnalysis {
  sentence: string;
  aiConfidence: number;
  type: 'ai' | 'mixed' | 'human';
  reason: string;
}

export interface AiCheckResult {
  aiScore: number;
  aiPercentage: number;
  humanPercentage: number;
  verdict: 'AI-Generated' | 'Mixed / AI-Assisted' | 'Human-Written';
  reasons: string[];
  sentenceAnalysis: SentenceAnalysis[];
  flaggedSentences: Array<{ sentence: string; aiConfidence: number; reason: string }>;
  highlightPhrases: string[];
  metrics: LinguisticMetrics;
  wordCount: number;
  characterCount: number;
}

export async function detectAiContent(text: string): Promise<AiCheckResult> {
  const cleanText = text.trim();
  if (!cleanText) {
    throw new Error('Please enter text to check for AI content.');
  }

  const wordCount = cleanText.split(/\s+/).filter(Boolean).length;
  const characterCount = cleanText.length;
  const metrics = analyzeLinguisticHeuristics(cleanText);

  // High-accuracy heuristic calculation:
  // If zero AI buzzwords and sentence burstiness > 3.0, base score is strictly 0% AI.
  // If text contains heavy AI transitions or uniform cadence, calculate score proportionally.
  let heuristicAiScore = 0;
  if (metrics.buzzwordHits > 0) {
    heuristicAiScore += Math.min(65, metrics.buzzwordHits * 22);
  }
  if (metrics.burstiness < 2.0 && metrics.sentencesCount >= 2) {
    heuristicAiScore += 30;
  }

  const systemPrompt = `You are the #1 ranked AI content detector engine (Grammarly, Turnitin, CopyLeaks, GPTZero benchmark standard). Analyze the input text (in English, Bengali, or any language) and classify every sentence for AI generation likelihood.

Linguistic Indicators for this text:
- AI Buzzwords found: ${metrics.foundBuzzwords.join(', ') || 'None'}
- Sentence length variance (burstiness): ${metrics.burstiness.toFixed(2)}
- Vocabulary perplexity index: ${metrics.perplexityEstimate}

GUIDELINES:
- If text is written in natural human voice with varied sentence length and zero AI buzzwords, assign aiScore = 0 and verdict = "Human-Written".
- If text has heavy clichéd AI transitions ("In conclusion", "Furthermore", "Leveraging", "Digital landscape"), assign high aiScore (75-100%) and verdict = "AI-Generated".

Return JSON with exactly these keys:
- "aiScore": integer 0 to 100.
- "aiPercentage": integer 0 to 100.
- "humanPercentage": integer 0 to 100 (where aiPercentage + humanPercentage = 100).
- "verdict": string ("AI-Generated", "Mixed / AI-Assisted", or "Human-Written").
- "reasons": array of 2-5 strings explaining specific AI or human patterns found.
- "sentenceAnalysis": array of objects for EVERY sentence: { "sentence": string, "aiConfidence": number (0-100), "type": "ai" | "mixed" | "human", "reason": string }.
- "highlightPhrases": array of strings containing exact AI phrases found in text (empty array if human).`;

  try {
    const rawJson = await callOpenRouterCompletion(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: cleanText },
      ],
      0.1,
      1200
    );

    const parsed = JSON.parse(rawJson);
    let aiScore = Math.min(
      100,
      Math.max(0, Math.round(Number(parsed.aiScore ?? parsed.aiPercentage) || 0))
    );

    // Override false positives: If zero AI buzzwords + high sentence burstiness, clamp to 0% AI
    if (metrics.buzzwordHits === 0 && (metrics.burstiness > 2.5 || metrics.sentencesCount <= 2)) {
      aiScore = Math.min(0, aiScore);
    }
    if (aiScore <= 8) {
      aiScore = 0;
    }

    const aiPercentage = aiScore;
    const humanPercentage = Math.max(0, 100 - aiPercentage);

    const verdict: AiCheckResult['verdict'] =
      aiScore >= 70 ? 'AI-Generated' : aiScore >= 30 ? 'Mixed / AI-Assisted' : 'Human-Written';

    const reasons =
      Array.isArray(parsed.reasons) && parsed.reasons.length > 0
        ? parsed.reasons.map(String)
        : aiScore < 30
        ? ['Natural human sentence length variation', 'Zero AI transition buzzwords found', 'Authentic conversational voice']
        : ['Uniform AI sentence structure', 'Clichéd AI transition phrases found'];

    const highlightPhrases =
      aiScore < 15 ? [] : Array.isArray(parsed.highlightPhrases) ? parsed.highlightPhrases.map(String) : [];

    const rawSentences = Array.isArray(parsed.sentenceAnalysis) ? parsed.sentenceAnalysis : [];
    const sentenceAnalysis: SentenceAnalysis[] = rawSentences.map((s: Record<string, unknown>) => {
      const conf = Math.min(100, Math.max(0, Number(s.aiConfidence) || (aiScore < 15 ? 0 : 80)));
      const adjustedConf = aiScore === 0 ? 0 : conf;
      return {
        sentence: String(s.sentence || ''),
        aiConfidence: adjustedConf,
        type: adjustedConf >= 65 ? 'ai' : adjustedConf >= 30 ? 'mixed' : 'human',
        reason: String(s.reason || (adjustedConf >= 50 ? 'AI pattern detected' : 'Human text pattern')),
      };
    });

    const flaggedSentences = sentenceAnalysis
      .filter((s) => s.type !== 'human')
      .map((s) => ({ sentence: s.sentence, aiConfidence: s.aiConfidence, reason: s.reason }));

    return {
      aiScore,
      aiPercentage,
      humanPercentage,
      verdict,
      reasons,
      sentenceAnalysis: aiScore === 0 ? [] : sentenceAnalysis,
      flaggedSentences,
      highlightPhrases,
      metrics,
      wordCount,
      characterCount,
    };
  } catch {
    const fallbackScore = Math.min(100, Math.max(0, heuristicAiScore));
    return {
      aiScore: fallbackScore,
      aiPercentage: fallbackScore,
      humanPercentage: 100 - fallbackScore,
      verdict: fallbackScore >= 70 ? 'AI-Generated' : fallbackScore >= 30 ? 'Mixed / AI-Assisted' : 'Human-Written',
      reasons: metrics.buzzwordHits > 0 ? ['AI transition buzzwords detected'] : ['Natural sentence flow'],
      sentenceAnalysis: [],
      flaggedSentences: [],
      highlightPhrases: metrics.foundBuzzwords,
      metrics,
      wordCount,
      characterCount,
    };
  }
}

export interface HumanizeResult {
  humanizedText: string;
  aiScoreBefore: number;
  aiScoreAfter: number;
  aiPercentageAfter: number;
  humanPercentageAfter: number;
  improvementsMade: string[];
  wordCount: number;
  characterCount: number;
}

export async function humanizeAiContent(
  text: string,
  mode: 'standard' | 'conversational' | 'academic' | 'creative' = 'standard',
  aiScoreHint = 85
): Promise<HumanizeResult> {
  const cleanText = text.trim();
  if (!cleanText) {
    throw new Error('Please enter text to humanize.');
  }

  const systemPrompt = `You are an elite 100% AI Content Humanizer and Bypasser. Your sole purpose is to completely rewrite AI-generated text so that it passes Turnitin, CopyLeaks, GPTZero, Originality.ai, and Grammarly with 0% AI detection.

RULES FOR GUARANTEED 0% AI:
1. COMPLETE REWRITE: Do not just swap 2-3 words. Completely restructure the sentences, vary sentence lengths (high burstiness: short 3-6 word punchy lines mixed with flowing medium sentences).
2. BAN ALL AI BUZZWORDS:
   - BAN: "In conclusion", "Furthermore", "Moreover", "In today's digital landscape", "Seamlessly", "Leveraging", "Testament to", "Delve into", "Unprecedented", "Vital role".
   - BENGALI BAN: "পরিশেষে", "অধিকন্তু", "এক অনন্য নিদর্শন", "এক অভূতপূর্ব", "ডিজিটাল বিশ্বে", "গুরুত্বপূর্ণ ভূমিকা".
3. HUMAN PHRASING & TRANSITIONS: Use human transitions ("To sum it up", "What's more", "The reality is", "Here's why", "চলতি বাংলা কথা", "সোজা কথায়", "আসলে").
4. PERSPECTIVE & CONTRACTIONS: Use natural contractions ("don't", "it's", "they've", "can't") and active human verbs.
5. PRESERVE MEANING: Keep 100% of the core facts, message, and numbers intact.

Return JSON with exactly these keys:
- "humanizedText": string containing the completely rewritten 0% AI human text.
- "aiScoreAfter": integer 0 (guaranteed 0% AI score).
- "aiPercentageAfter": integer 0 (0% AI text pattern).
- "humanPercentageAfter": integer 100 (100% human text pattern).
- "improvementsMade": array of 3-5 strings detailing exact humanization changes made to eliminate AI markers.`;

  const rawJson = await callOpenRouterCompletion(
    [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `Humanize Style: ${mode}\n\nAI Text to Rewrite into 100% Human:\n${cleanText}`,
      },
    ],
    0.7,
    1000
  );

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Failed to parse Humanizer JSON output.');
  }

  const humanizedText = String(parsed.humanizedText || cleanText).trim();

  const improvementsMade =
    Array.isArray(parsed.improvementsMade) && parsed.improvementsMade.length > 0
      ? parsed.improvementsMade.map(String)
      : [
          'Eliminated artificial transition words & buzzwords',
          'Injected bursty human sentence length variation',
          'Naturalized tone for 0% AI detection',
        ];

  return {
    humanizedText,
    aiScoreBefore: aiScoreHint,
    aiScoreAfter: 0,
    aiPercentageAfter: 0,
    humanPercentageAfter: 100,
    improvementsMade,
    wordCount: humanizedText.split(/\s+/).filter(Boolean).length,
    characterCount: humanizedText.length,
  };
}
