// ========== 헬퍼 함수 ==========

import type { SessionData } from "./types";

// API URL
export const DATA_GO_KR_BASE_URL =
  "https://apis.data.go.kr/1160100/service/GetStockSecuritiesInfoService/getStockPriceInfo";

// ========== 토큰/세션 관리 ==========

export function generateToken(): string {
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

export async function createAdminSession(kv: KVNamespace): Promise<string> {
  const token = generateToken() + generateToken();
  const expires = Date.now() + 60 * 60 * 1000; // 1시간
  await kv.put(`admin_session:${token}`, JSON.stringify({ expires }), {
    expirationTtl: 3600,
  });
  return token;
}

export async function verifyAdminToken(kv: KVNamespace, token: string): Promise<boolean> {
  if (!token) return false;
  const data = await kv.get(`admin_session:${token}`, "json") as { expires: number } | null;
  if (!data) return false;
  if (Date.now() > data.expires) {
    await kv.delete(`admin_session:${token}`);
    return false;
  }
  return true;
}

export async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password + "stock_salt_2024");
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verifyUserSession(
  kv: KVNamespace,
  token: string
): Promise<string | null> {
  if (!token) return null;
  const session = (await kv.get(`session:${token}`, "json")) as SessionData | null;
  if (!session) return null;
  if (Date.now() > session.expires) {
    await kv.delete(`session:${token}`);
    return null;
  }
  return session.email;
}

export async function createUserSession(
  kv: KVNamespace,
  email: string
): Promise<string> {
  const token = generateToken() + generateToken();
  const expires = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7일
  await kv.put(`session:${token}`, JSON.stringify({ email, expires }), {
    expirationTtl: 7 * 24 * 60 * 60,
  });
  return token;
}

// ========== AI 헬퍼 ==========

export async function generateWithGemini(
  apiKey: string,
  prompt: string,
  backupApiKey?: string
): Promise<string | null> {
  const tryWithKey = async (
    key: string
  ): Promise<{ success: boolean; data: string | null; isRateLimit: boolean }> => {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent?key=${key}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
          }),
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        console.error("Gemini API HTTP Error:", response.status, errorText);
        return { success: false, data: null, isRateLimit: response.status === 429 };
      }

      const data = (await response.json()) as any;
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || null;
      return { success: true, data: text, isRateLimit: false };
    } catch (error) {
      console.error("Gemini API Error:", error);
      return { success: false, data: null, isRateLimit: false };
    }
  };

  const result = await tryWithKey(apiKey);

  if (result.success) {
    return result.data;
  }

  if (result.isRateLimit && backupApiKey) {
    console.log("Rate limit exceeded, retrying with backup API key...");
    const backupResult = await tryWithKey(backupApiKey);
    return backupResult.data;
  }

  return null;
}

export async function generateWithWorkersAI(
  ai: Ai,
  prompt: string
): Promise<string | null> {
  try {
    const response = (await ai.run(
      "@cf/meta/llama-3.1-8b-instruct" as Parameters<typeof ai.run>[0],
      {
        messages: [{ role: "user", content: prompt }],
        max_tokens: 2048,
      }
    )) as { response?: string };
    return response.response || null;
  } catch (error) {
    console.error("Workers AI Error:", error);
    return null;
  }
}

export async function searchNaverNews(
  clientId: string,
  clientSecret: string,
  query: string
): Promise<string[]> {
  try {
    const url = `https://openapi.naver.com/v1/search/news.json?query=${encodeURIComponent(
      query
    )}&display=5&sort=date`;

    const response = await fetch(url, {
      headers: {
        "X-Naver-Client-Id": clientId,
        "X-Naver-Client-Secret": clientSecret,
      },
    });

    if (!response.ok) {
      console.error("Naver News API Error:", response.status);
      return [];
    }

    const data = (await response.json()) as any;
    const items = data.items || [];

    return items.map((item: any) => {
      const title = item.title.replace(/<[^>]*>/g, "");
      const description = item.description.replace(/<[^>]*>/g, "");
      return `- ${title}: ${description}`;
    });
  } catch (error) {
    console.error("Naver News Search Error:", error);
    return [];
  }
}

// ========== 날짜 유틸 ==========

export function getRecentBusinessDate(): Date {
  const today = new Date();
  const targetDate = new Date(today);
  targetDate.setDate(targetDate.getDate() - 1);

  while (targetDate.getDay() === 0 || targetDate.getDay() === 6) {
    targetDate.setDate(targetDate.getDate() - 1);
  }

  return targetDate;
}

export function skipWeekends(date: Date): Date {
  while (date.getDay() === 0 || date.getDay() === 6) {
    date.setDate(date.getDate() - 1);
  }
  return date;
}

export function formatDateToYYYYMMDD(date: Date): string {
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}
