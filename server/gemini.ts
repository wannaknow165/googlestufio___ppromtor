import { GoogleGenAI, Type } from '@google/genai';

const MODEL = 'gemini-4-hydrogen';

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface GeminiCallResult<T = string> {
  data: T;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  durationMs: number;
}

// Conservative reference pricing estimate per 1M tokens for reporting real metered usage
function estimateCostUsd(tokensIn: number, tokensOut: number): number {
  return Number(((tokensIn * 0.0000001) + (tokensOut * 0.0000004)).toFixed(6));
}

export async function generateStructuredJson<T>(
  systemInstruction: string,
  userPrompt: string,
  responseSchema: Record<string, unknown>,
): Promise<GeminiCallResult<T>> {
  const started = Date.now();
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: MODEL,
    contents: userPrompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: responseSchema as any,
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Gemini returned an empty structured response.');
  }

  const usage = response.usageMetadata;
  const tokensIn = usage?.promptTokenCount ?? 0;
  const tokensOut = usage?.candidatesTokenCount ?? 0;

  return {
    data: JSON.parse(text) as T,
    model: MODEL,
    tokensIn,
    tokensOut,
    costUsd: estimateCostUsd(tokensIn, tokensOut),
    durationMs: Date.now() - started,
  };
}

export async function generateText(
  systemInstruction: string,
  contents: string,
): Promise<GeminiCallResult<string>> {
  const started = Date.now();
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: MODEL,
    contents,
    config: {
      systemInstruction,
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }

  const usage = response.usageMetadata;
  const tokensIn = usage?.promptTokenCount ?? 0;
  const tokensOut = usage?.candidatesTokenCount ?? 0;

  return {
    data: text,
    model: MODEL,
    tokensIn,
    tokensOut,
    costUsd: estimateCostUsd(tokensIn, tokensOut),
    durationMs: Date.now() - started,
  };
}

export { Type, MODEL as GEMINI_MODEL };
