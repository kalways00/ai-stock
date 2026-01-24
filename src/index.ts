import { Hono } from "hono";

type Env = {
  DATA_GO_KR_API_KEY: string;
  GEMINI_API_KEY: string;
  GEMINI_API_KEY2: string;
  NAVER_CLIENT_ID: string;
  NAVER_CLIENT_SECRET: string;
  ADMIN_PASSWORD: string;
  ASSETS: Fetcher;
  AI: Ai;
  PICKS_KV: KVNamespace;
};

// 간단한 토큰 생성 (실제 운영에서는 JWT 등 사용 권장)
function generateToken(): string {
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

// 토큰 저장소 (메모리 기반, 실제 운영에서는 KV 사용 권장)
const validTokens = new Set<string>();

// 토큰 검증 미들웨어
function verifyToken(token: string): boolean {
  return validTokens.has(token);
}

// 간단한 해시 함수 (실제 운영에서는 bcrypt 등 사용 권장)
async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password + "stock_salt_2024");
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
}

// 사용자 세션 검증
async function verifyUserSession(kv: KVNamespace, token: string): Promise<string | null> {
  if (!token) return null;
  const session = await kv.get(`session:${token}`, "json") as { email: string; expires: number } | null;
  if (!session) return null;
  if (Date.now() > session.expires) {
    await kv.delete(`session:${token}`);
    return null;
  }
  return session.email;
}

// 사용자 세션 생성
async function createUserSession(kv: KVNamespace, email: string): Promise<string> {
  const token = generateToken() + generateToken(); // 더 긴 토큰
  const expires = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7일
  await kv.put(`session:${token}`, JSON.stringify({ email, expires }), {
    expirationTtl: 7 * 24 * 60 * 60 // 7일 (초 단위)
  });
  return token;
}

const app = new Hono<{ Bindings: Env }>();

// 공공데이터포털 금융위원회 주식시세정보 API
const DATA_GO_KR_BASE_URL =
  "https://apis.data.go.kr/1160100/service/GetStockSecuritiesInfoService/getStockPriceInfo";

// Gemini AI 헬퍼 함수 (REST API 직접 호출 - Cloudflare Workers 호환)
// 429 에러 시 백업 키로 자동 재시도
async function generateWithGemini(
  apiKey: string,
  prompt: string,
  backupApiKey?: string
): Promise<string | null> {
  const tryWithKey = async (key: string): Promise<{ success: boolean; data: string | null; isRateLimit: boolean }> => {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent?key=${key}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }]
          })
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        console.error("Gemini API HTTP Error:", response.status, errorText);
        // 429 Rate Limit 에러인지 확인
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

  // 첫 번째 키로 시도
  const result = await tryWithKey(apiKey);

  if (result.success) {
    return result.data;
  }

  // 429 에러이고 백업 키가 있으면 재시도
  if (result.isRateLimit && backupApiKey) {
    console.log("Rate limit exceeded, retrying with backup API key...");
    const backupResult = await tryWithKey(backupApiKey);
    return backupResult.data;
  }

  return null;
}

// Cloudflare Workers AI 헬퍼 함수 (Gemini 실패 시 폴백용)
async function generateWithWorkersAI(
  ai: Ai,
  prompt: string
): Promise<string | null> {
  try {
    const response = await ai.run("@cf/meta/llama-3.1-8b-instruct" as Parameters<typeof ai.run>[0], {
      messages: [{ role: "user", content: prompt }],
      max_tokens: 2048
    }) as { response?: string };
    return response.response || null;
  } catch (error) {
    console.error("Workers AI Error:", error);
    return null;
  }
}

// 네이버 뉴스 검색 헬퍼 함수
async function searchNaverNews(
  clientId: string,
  clientSecret: string,
  query: string
): Promise<string[]> {
  try {
    const url = `https://openapi.naver.com/v1/search/news.json?query=${encodeURIComponent(query)}&display=5&sort=date`;

    const response = await fetch(url, {
      headers: {
        "X-Naver-Client-Id": clientId,
        "X-Naver-Client-Secret": clientSecret
      }
    });

    if (!response.ok) {
      console.error("Naver News API Error:", response.status);
      return [];
    }

    const data = (await response.json()) as any;
    const items = data.items || [];

    // HTML 태그 제거하고 뉴스 제목과 설명 추출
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

// API: 종목 검색
app.post("/api/search", async (c) => {
  try {
    const { query } = await c.req.json();
    const normalizedQuery = query?.trim().toUpperCase();
    console.log(
      "Received query:",
      normalizedQuery,
      "Type:",
      typeof normalizedQuery
    );

    if (!normalizedQuery) {
      return c.json({ error: "검색어를 입력해주세요" }, 400);
    }

    const apiKey = c.env.DATA_GO_KR_API_KEY;

    if (!apiKey) {
      return c.json({ error: "API 키가 설정되지 않았습니다" }, 500);
    }

    // 최근 영업일 날짜 계산 (어제부터 시작, 최대 10일 전까지 탐색)
    const today = new Date();
    const targetDate = new Date(today);
    targetDate.setDate(targetDate.getDate() - 1); // 어제

    // 주말 제외
    while (targetDate.getDay() === 0 || targetDate.getDay() === 6) {
      targetDate.setDate(targetDate.getDate() - 1);
    }

    // 데이터가 있을 때까지 이전 날짜로 재시도 (최대 10일)
    let items = null;
    let responseData = null;

    for (let attempt = 0; attempt < 10; attempt++) {
      const basDt = targetDate.toISOString().slice(0, 10).replace(/-/g, "");

      const url = `${DATA_GO_KR_BASE_URL}?serviceKey=${apiKey}&resultType=json&basDt=${basDt}&itmsNm=${encodeURIComponent(
        normalizedQuery
      )}`;

      const quoteResponse = await fetch(url);

      if (!quoteResponse.ok) {
        throw new Error("시세 조회 실패");
      }

      responseData = (await quoteResponse.json()) as any;
      console.log(`공공데이터 API Response (${basDt}):`, JSON.stringify(responseData, null, 2));

      items = responseData.response?.body?.items?.item;

      if (items && (Array.isArray(items) ? items.length > 0 : true)) {
        break; // 데이터 찾음
      }

      // 데이터가 없으면 하루 전으로
      targetDate.setDate(targetDate.getDate() - 1);
      // 주말 건너뛰기
      while (targetDate.getDay() === 0 || targetDate.getDay() === 6) {
        targetDate.setDate(targetDate.getDate() - 1);
      }
    }

    if (!items || (Array.isArray(items) && items.length === 0)) {
      return c.json({ error: "시세 데이터를 찾을 수 없습니다" }, 404);
    }

    // 첫 번째 항목 사용
    const item = Array.isArray(items) ? items[0] : items;

    const clpr = parseFloat(item.clpr || 0); // 종가
    const vs = parseFloat(item.vs || 0); // 대비
    const fltRt = parseFloat(item.fltRt || 0); // 등락률

    return c.json({
      code: item.srtnCd || normalizedQuery, // 종목코드
      name: item.itmsNm || normalizedQuery, // 종목명
      price: clpr,
      change: vs,
      changeRate: fltRt,
      open: parseFloat(item.mkp || 0), // 시가
      high: parseFloat(item.hipr || 0), // 고가
      low: parseFloat(item.lopr || 0), // 저가
      volume: parseInt(item.trqu || 0) // 거래량
    });
  } catch (error) {
    console.error("Search Error:", error);
    return c.json({ error: "검색 중 오류가 발생했습니다" }, 500);
  }
});

// API: 차트 데이터
app.post("/api/chart", async (c) => {
  try {
    const { code, period = "D", beginDate, endDate: requestedEndDate } = await c.req.json();

    if (!code) {
      return c.json({ error: "종목명이 필요합니다" }, 400);
    }

    const apiKey = c.env.DATA_GO_KR_API_KEY;

    if (!apiKey) {
      return c.json({ error: "API 키가 설정되지 않았습니다" }, 500);
    }

    // 기간 설정 (클라이언트에서 날짜를 지정하거나 기본 10개월)
    let endDate = new Date();
    let startDate = new Date();

    if (beginDate && requestedEndDate) {
      // 클라이언트에서 날짜 범위 지정한 경우
      startDate = new Date(
        parseInt(beginDate.slice(0, 4)),
        parseInt(beginDate.slice(4, 6)) - 1,
        parseInt(beginDate.slice(6, 8))
      );
      endDate = new Date(
        parseInt(requestedEndDate.slice(0, 4)),
        parseInt(requestedEndDate.slice(4, 6)) - 1,
        parseInt(requestedEndDate.slice(6, 8))
      );
    } else {
      // 기본: 최근 10개월 데이터
      startDate.setMonth(startDate.getMonth() - 10);
    }

    const beginBasDt = startDate.toISOString().slice(0, 10).replace(/-/g, "");
    const endBasDt = endDate.toISOString().slice(0, 10).replace(/-/g, "");

    // 공공데이터 API로 차트 데이터 조회 (입력값 그대로 사용)
    const url = `${DATA_GO_KR_BASE_URL}?serviceKey=${apiKey}&resultType=json&beginBasDt=${beginBasDt}&endBasDt=${endBasDt}&itmsNm=${encodeURIComponent(
      code
    )}&numOfRows=300`;

    const chartResponse = await fetch(url);

    if (!chartResponse.ok) {
      throw new Error("차트 데이터 조회 실패");
    }

    const responseData = (await chartResponse.json()) as any;

    const items = responseData.response?.body?.items?.item;

    if (!items || items.length === 0) {
      return c.json({ ohlc: [] });
    }

    // 배열로 변환
    const dataArray = Array.isArray(items) ? items : [items];

    // 날짜순 정렬 (전체 데이터 사용)
    const sortedData = dataArray.sort((a: any, b: any) =>
      a.basDt.localeCompare(b.basDt)
    );

    // OHLC 데이터 포맷으로 변환 (캔들스틱용)
    const ohlcData = sortedData.map((item: any) => ({
      x: item.basDt, // YYYYMMDD 형식
      o: parseFloat(item.mkp || 0), // 시가 (Open)
      h: parseFloat(item.hipr || 0), // 고가 (High)
      l: parseFloat(item.lopr || 0), // 저가 (Low)
      c: parseFloat(item.clpr || 0), // 종가 (Close)
      v: parseInt(item.trqu || 0) // 거래량 (Volume)
    }));

    return c.json({
      ohlc: ohlcData
    });
  } catch (error) {
    console.error("Chart Error:", error);
    return c.json({ error: "차트 조회 중 오류가 발생했습니다" }, 500);
  }
});

// API: AI 분석 (기업 정보 요약 및 주가 예측)
app.post("/api/analyze", async (c) => {
  try {
    const { code, name, price, change, changeRate } = await c.req.json();

    if (!code || !name) {
      return c.json({ error: "종목 정보가 필요합니다" }, 400);
    }

    // 네이버 뉴스 검색으로 최신 뉴스 가져오기
    let newsContext = "";
    if (c.env.NAVER_CLIENT_ID && c.env.NAVER_CLIENT_SECRET) {
      const news = await searchNaverNews(
        c.env.NAVER_CLIENT_ID,
        c.env.NAVER_CLIENT_SECRET,
        `${name} 주식`
      );
      if (news.length > 0) {
        newsContext = `\n\n## 최신 뉴스 (실시간)\n${news.join("\n")}`;
      }
    }

    // AI 분석 요청 (실시간 뉴스 포함)
    const prompt = `당신은 주식 투자 전문가입니다. 다음 한국 기업에 대해 분석해주세요:

기업명: ${name}
종목코드: ${code}
현재가: ${price?.toLocaleString()}원
전일대비: ${change > 0 ? "+" : ""}${change?.toLocaleString()}원 (${
      changeRate > 0 ? "+" : ""
    }${changeRate}%)
${newsContext}

위의 실시간 뉴스를 참고하여 다음 형식으로 답변해주세요:

## 기업 개요
(기업의 주요 사업 분야와 특징을 2-3문장으로 요약)

## 최근 동향
(위 뉴스를 바탕으로 최근 기업의 주요 이슈나 실적 동향을 2-3문장으로 요약)

## 투자 포인트
(긍정적 요인과 부정적 요인을 각각 2-3가지씩 간단히 나열)

## 주가 전망
(향후 주가 전망을 단기/중기로 나누어 2-3문장으로 설명. 단, 이는 참고용이며 투자 판단은 본인의 책임임을 명시)`;

    // Gemini API 우선 사용, 실패 시 Workers AI로 폴백
    let analysis = await generateWithGemini(
      c.env.GEMINI_API_KEY,
      prompt,
      c.env.GEMINI_API_KEY2
    );

    // Gemini 실패 시 Workers AI 시도
    if (!analysis) {
      analysis = await generateWithWorkersAI(c.env.AI, prompt);
    }

    if (!analysis) {
      return c.json({ error: "AI 분석 결과를 가져올 수 없습니다" }, 500);
    }

    return c.json({
      analysis
    });
  } catch (error) {
    console.error("AI Analysis Error:", error);
    return c.json({ error: "AI 분석 중 오류가 발생했습니다" }, 500);
  }
});

// API: 오늘의 추천 종목 (KV 우선, 없으면 설정 파일)
app.get("/api/picks", async (c) => {
  try {
    const apiKey = c.env.DATA_GO_KR_API_KEY;

    if (!apiKey) {
      return c.json({ error: "API 키가 설정되지 않았습니다" }, 500);
    }

    // KV에서 먼저 조회
    let picksData: {
      title?: string;
      description?: string;
      stocks: Array<{ name: string; code: string; reason: string }>;
      updatedAt?: string;
    } | null = null;

    const kvData = await c.env.PICKS_KV?.get("picks", "json") as {
      description?: string;
      stocks: Array<{ name: string; code: string; reason: string }>;
    } | null;

    if (kvData && kvData.stocks && kvData.stocks.length > 0) {
      picksData = {
        title: "오늘의 추천 종목",
        description: "오늘의 투자 추천 종목입니다.",
        stocks: kvData.stocks,
        updatedAt: new Date().toISOString().slice(0, 10)
      };
    } else {
      // KV에 없으면 picks.json 파일 읽기
      const picksResponse = await c.env.ASSETS.fetch(new Request("http://localhost/picks.json"));
      if (!picksResponse.ok) {
        return c.json({ error: "추천 종목 설정 파일을 찾을 수 없습니다" }, 404);
      }

      picksData = (await picksResponse.json()) as {
        title: string;
        description: string;
        stocks: Array<{ name: string; code: string; reason: string }>;
        updatedAt: string;
      };
    }

    // 최근 영업일 날짜 계산
    const today = new Date();
    const targetDate = new Date(today);
    targetDate.setDate(targetDate.getDate() - 1);

    while (targetDate.getDay() === 0 || targetDate.getDay() === 6) {
      targetDate.setDate(targetDate.getDate() - 1);
    }

    // 각 종목의 실시간 주가 정보 조회
    const stocksWithPrice = await Promise.all(
      picksData.stocks.map(async (stock) => {
        let items = null;
        const searchDate = new Date(targetDate);

        for (let attempt = 0; attempt < 10; attempt++) {
          const basDt = searchDate.toISOString().slice(0, 10).replace(/-/g, "");
          const url = `${DATA_GO_KR_BASE_URL}?serviceKey=${apiKey}&resultType=json&basDt=${basDt}&itmsNm=${encodeURIComponent(stock.name)}`;

          const response = await fetch(url);
          if (response.ok) {
            const responseData = (await response.json()) as any;
            items = responseData.response?.body?.items?.item;

            if (items && (Array.isArray(items) ? items.length > 0 : true)) {
              break;
            }
          }

          searchDate.setDate(searchDate.getDate() - 1);
          while (searchDate.getDay() === 0 || searchDate.getDay() === 6) {
            searchDate.setDate(searchDate.getDate() - 1);
          }
        }

        const item = items ? (Array.isArray(items) ? items[0] : items) : null;

        return {
          name: stock.name,
          code: item?.srtnCd || stock.code,
          reason: stock.reason,
          currentPrice: item ? parseFloat(item.clpr || 0) : 0,
          change: item ? parseFloat(item.vs || 0) : 0,
          changeRate: item ? parseFloat(item.fltRt || 0) : 0
        };
      })
    );

    return c.json({
      title: picksData.title,
      description: picksData.description,
      stocks: stocksWithPrice,
      updatedAt: picksData.updatedAt
    });
  } catch (error) {
    console.error("Picks Error:", error);
    return c.json({ error: "추천 종목 조회 중 오류가 발생했습니다" }, 500);
  }
});

// ========== 사용자 인증 API ==========

// 회원가입
app.post("/api/auth/signup", async (c) => {
  try {
    const { email, password, name } = await c.req.json();

    // 입력값 검증
    if (!email || !password) {
      return c.json({ error: "이메일과 비밀번호를 입력해주세요" }, 400);
    }

    // 이메일 형식 검증
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return c.json({ error: "유효한 이메일 형식이 아닙니다" }, 400);
    }

    // 비밀번호 길이 검증
    if (password.length < 4) {
      return c.json({ error: "비밀번호는 4자 이상이어야 합니다" }, 400);
    }

    // 이미 존재하는 사용자인지 확인
    const existingUser = await c.env.PICKS_KV.get(`user:${email}`, "json");
    if (existingUser) {
      return c.json({ error: "이미 가입된 이메일입니다" }, 400);
    }

    // 비밀번호 해시
    const hashedPassword = await hashPassword(password);

    // 사용자 정보 저장
    const userData = {
      email,
      password: hashedPassword,
      name: name || email.split("@")[0],
      createdAt: new Date().toISOString()
    };

    await c.env.PICKS_KV.put(`user:${email}`, JSON.stringify(userData));

    // 빈 즐겨찾기 초기화
    await c.env.PICKS_KV.put(`favorites:${email}`, JSON.stringify([]));

    // 세션 생성
    const token = await createUserSession(c.env.PICKS_KV, email);

    return c.json({
      success: true,
      token,
      user: { email, name: userData.name }
    });
  } catch (error) {
    console.error("Signup Error:", error);
    return c.json({ error: "회원가입 중 오류가 발생했습니다" }, 500);
  }
});

// 로그인
app.post("/api/auth/login", async (c) => {
  try {
    const { email, password } = await c.req.json();

    if (!email || !password) {
      return c.json({ error: "이메일과 비밀번호를 입력해주세요" }, 400);
    }

    // 사용자 조회
    const userData = await c.env.PICKS_KV.get(`user:${email}`, "json") as {
      email: string;
      password: string;
      name: string;
    } | null;

    if (!userData) {
      return c.json({ error: "가입되지 않은 이메일입니다" }, 401);
    }

    // 비밀번호 확인
    const hashedPassword = await hashPassword(password);
    if (userData.password !== hashedPassword) {
      return c.json({ error: "비밀번호가 올바르지 않습니다" }, 401);
    }

    // 세션 생성
    const token = await createUserSession(c.env.PICKS_KV, email);

    return c.json({
      success: true,
      token,
      user: { email, name: userData.name }
    });
  } catch (error) {
    console.error("Login Error:", error);
    return c.json({ error: "로그인 중 오류가 발생했습니다" }, 500);
  }
});

// 로그아웃
app.post("/api/auth/logout", async (c) => {
  try {
    const authHeader = c.req.header("Authorization");
    const token = authHeader?.replace("Bearer ", "");

    if (token) {
      await c.env.PICKS_KV.delete(`session:${token}`);
    }

    return c.json({ success: true });
  } catch (error) {
    console.error("Logout Error:", error);
    return c.json({ error: "로그아웃 중 오류가 발생했습니다" }, 500);
  }
});

// 현재 사용자 정보 조회
app.get("/api/auth/me", async (c) => {
  try {
    const authHeader = c.req.header("Authorization");
    const token = authHeader?.replace("Bearer ", "");

    if (!token) {
      return c.json({ error: "인증이 필요합니다" }, 401);
    }

    const email = await verifyUserSession(c.env.PICKS_KV, token);
    if (!email) {
      return c.json({ error: "세션이 만료되었습니다" }, 401);
    }

    const userData = await c.env.PICKS_KV.get(`user:${email}`, "json") as {
      email: string;
      name: string;
    } | null;

    if (!userData) {
      return c.json({ error: "사용자를 찾을 수 없습니다" }, 404);
    }

    return c.json({
      user: { email: userData.email, name: userData.name }
    });
  } catch (error) {
    console.error("Auth Me Error:", error);
    return c.json({ error: "사용자 정보 조회 중 오류가 발생했습니다" }, 500);
  }
});

// ========== 사용자 즐겨찾기 API ==========

// 즐겨찾기 목록 조회
app.get("/api/user/favorites", async (c) => {
  try {
    const authHeader = c.req.header("Authorization");
    const token = authHeader?.replace("Bearer ", "");

    if (!token) {
      return c.json({ error: "인증이 필요합니다" }, 401);
    }

    const email = await verifyUserSession(c.env.PICKS_KV, token);
    if (!email) {
      return c.json({ error: "세션이 만료되었습니다" }, 401);
    }

    const favorites = await c.env.PICKS_KV.get(`favorites:${email}`, "json") as Array<{
      code: string;
      name: string;
      addedAt: string;
    }> || [];

    return c.json({ favorites });
  } catch (error) {
    console.error("Get Favorites Error:", error);
    return c.json({ error: "즐겨찾기 조회 중 오류가 발생했습니다" }, 500);
  }
});

// 즐겨찾기 추가
app.post("/api/user/favorites", async (c) => {
  try {
    const authHeader = c.req.header("Authorization");
    const token = authHeader?.replace("Bearer ", "");

    if (!token) {
      return c.json({ error: "인증이 필요합니다" }, 401);
    }

    const email = await verifyUserSession(c.env.PICKS_KV, token);
    if (!email) {
      return c.json({ error: "세션이 만료되었습니다" }, 401);
    }

    const { code, name } = await c.req.json();

    if (!code || !name) {
      return c.json({ error: "종목 코드와 이름이 필요합니다" }, 400);
    }

    // 기존 즐겨찾기 조회
    let favorites = await c.env.PICKS_KV.get(`favorites:${email}`, "json") as Array<{
      code: string;
      name: string;
      addedAt: string;
    }> || [];

    // 중복 체크
    if (favorites.some(f => f.code === code)) {
      return c.json({ error: "이미 즐겨찾기에 추가된 종목입니다" }, 400);
    }

    // 추가
    favorites.push({
      code,
      name,
      addedAt: new Date().toISOString()
    });

    // 저장
    await c.env.PICKS_KV.put(`favorites:${email}`, JSON.stringify(favorites));

    return c.json({ success: true, favorites });
  } catch (error) {
    console.error("Add Favorite Error:", error);
    return c.json({ error: "즐겨찾기 추가 중 오류가 발생했습니다" }, 500);
  }
});

// 즐겨찾기 삭제
app.delete("/api/user/favorites/:code", async (c) => {
  try {
    const authHeader = c.req.header("Authorization");
    const token = authHeader?.replace("Bearer ", "");

    if (!token) {
      return c.json({ error: "인증이 필요합니다" }, 401);
    }

    const email = await verifyUserSession(c.env.PICKS_KV, token);
    if (!email) {
      return c.json({ error: "세션이 만료되었습니다" }, 401);
    }

    const code = c.req.param("code");

    // 기존 즐겨찾기 조회
    let favorites = await c.env.PICKS_KV.get(`favorites:${email}`, "json") as Array<{
      code: string;
      name: string;
      addedAt: string;
    }> || [];

    // 삭제
    favorites = favorites.filter(f => f.code !== code);

    // 저장
    await c.env.PICKS_KV.put(`favorites:${email}`, JSON.stringify(favorites));

    return c.json({ success: true, favorites });
  } catch (error) {
    console.error("Remove Favorite Error:", error);
    return c.json({ error: "즐겨찾기 삭제 중 오류가 발생했습니다" }, 500);
  }
});

// ========== 관리자 API ==========

// 관리자 로그인
app.post("/api/admin/login", async (c) => {
  try {
    const { password } = await c.req.json();
    const adminPassword = c.env.ADMIN_PASSWORD || "admin1234"; // 기본 비밀번호

    if (password !== adminPassword) {
      return c.json({ error: "비밀번호가 올바르지 않습니다" }, 401);
    }

    const token = generateToken();
    validTokens.add(token);

    return c.json({ token });
  } catch (error) {
    console.error("Login Error:", error);
    return c.json({ error: "로그인 중 오류가 발생했습니다" }, 500);
  }
});

// 관리자 추천 종목 조회
app.get("/api/admin/picks", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !verifyToken(token)) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    // KV에서 추천 종목 조회
    const picksData = await c.env.PICKS_KV?.get("picks", "json") as {
      description?: string;
      stocks: Array<{ name: string; code: string; reason: string }>;
    } | null;

    if (picksData) {
      return c.json({
        description: picksData.description || "오늘의 투자 추천 종목입니다.",
        stocks: picksData.stocks
      });
    }

    // KV에 없으면 picks.json 파일에서 로드
    const picksResponse = await c.env.ASSETS.fetch(new Request("http://localhost/picks.json"));
    if (picksResponse.ok) {
      const fileData = await picksResponse.json() as any;
      return c.json({
        description: fileData.description || "오늘의 투자 추천 종목입니다.",
        stocks: fileData.stocks || []
      });
    }

    return c.json({ description: "오늘의 투자 추천 종목입니다.", stocks: [] });
  } catch (error) {
    console.error("Admin Picks Error:", error);
    return c.json({ error: "조회 중 오류가 발생했습니다" }, 500);
  }
});

// 관리자 추천 메시지 수정
app.put("/api/admin/picks/description", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !verifyToken(token)) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    const { description } = await c.req.json();

    if (!description || typeof description !== "string") {
      return c.json({ error: "메시지를 입력해주세요" }, 400);
    }

    // 기존 데이터 조회
    let picksData = await c.env.PICKS_KV?.get("picks", "json") as {
      description?: string;
      stocks: Array<{ name: string; code: string; reason: string }>;
    } | null;

    if (!picksData) {
      // KV에 없으면 picks.json에서 로드
      const picksResponse = await c.env.ASSETS.fetch(new Request("http://localhost/picks.json"));
      if (picksResponse.ok) {
        const fileData = await picksResponse.json() as any;
        picksData = { stocks: fileData.stocks || [] };
      } else {
        picksData = { stocks: [] };
      }
    }

    // description 업데이트
    picksData.description = description;

    // KV에 저장
    await c.env.PICKS_KV?.put("picks", JSON.stringify(picksData));

    return c.json({ success: true, description });
  } catch (error) {
    console.error("Admin Update Description Error:", error);
    return c.json({ error: "메시지 수정 중 오류가 발생했습니다" }, 500);
  }
});

// 관리자 추천 종목 추가
app.post("/api/admin/picks", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !verifyToken(token)) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    const { name, code, reason } = await c.req.json();

    if (!name || !code || !reason) {
      return c.json({ error: "종목명, 코드, 이유가 필요합니다" }, 400);
    }

    // 기존 데이터 조회
    let picksData = await c.env.PICKS_KV?.get("picks", "json") as {
      stocks: Array<{ name: string; code: string; reason: string }>;
    } | null;

    if (!picksData) {
      // KV에 없으면 picks.json에서 로드
      const picksResponse = await c.env.ASSETS.fetch(new Request("http://localhost/picks.json"));
      if (picksResponse.ok) {
        const fileData = await picksResponse.json() as any;
        picksData = { stocks: fileData.stocks || [] };
      } else {
        picksData = { stocks: [] };
      }
    }

    // 중복 체크
    const exists = picksData.stocks.some(s => s.code === code);
    if (exists) {
      return c.json({ error: "이미 추가된 종목입니다" }, 400);
    }

    // 종목 추가
    picksData.stocks.push({ name, code, reason });

    // KV에 저장
    await c.env.PICKS_KV?.put("picks", JSON.stringify(picksData));

    return c.json({ success: true, stocks: picksData.stocks });
  } catch (error) {
    console.error("Admin Add Pick Error:", error);
    return c.json({ error: "추가 중 오류가 발생했습니다" }, 500);
  }
});

// 관리자 추천 종목 이유 수정
app.put("/api/admin/picks/:index", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !verifyToken(token)) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    const index = parseInt(c.req.param("index"));
    const { reason } = await c.req.json();

    if (!reason || typeof reason !== "string") {
      return c.json({ error: "추천 이유를 입력해주세요" }, 400);
    }

    // 기존 데이터 조회
    let picksData = await c.env.PICKS_KV?.get("picks", "json") as {
      description?: string;
      stocks: Array<{ name: string; code: string; reason: string }>;
    } | null;

    // KV에 없으면 picks.json에서 로드
    if (!picksData) {
      const picksResponse = await c.env.ASSETS.fetch(new Request("http://localhost/picks.json"));
      if (picksResponse.ok) {
        const fileData = await picksResponse.json() as any;
        picksData = { stocks: fileData.stocks || [] };
      } else {
        picksData = { stocks: [] };
      }
    }

    if (index < 0 || index >= picksData.stocks.length) {
      return c.json({ error: "유효하지 않은 인덱스입니다" }, 400);
    }

    // 추천 이유 수정
    picksData.stocks[index].reason = reason;

    // KV에 저장
    await c.env.PICKS_KV?.put("picks", JSON.stringify(picksData));

    return c.json({ success: true, stocks: picksData.stocks });
  } catch (error) {
    console.error("Admin Update Pick Error:", error);
    return c.json({ error: "수정 중 오류가 발생했습니다" }, 500);
  }
});

// 관리자 추천 종목 삭제
app.delete("/api/admin/picks/:index", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !verifyToken(token)) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    const index = parseInt(c.req.param("index"));

    // 기존 데이터 조회
    let picksData = await c.env.PICKS_KV?.get("picks", "json") as {
      stocks: Array<{ name: string; code: string; reason: string }>;
    } | null;

    // KV에 없으면 picks.json에서 로드
    if (!picksData) {
      const picksResponse = await c.env.ASSETS.fetch(new Request("http://localhost/picks.json"));
      if (picksResponse.ok) {
        const fileData = await picksResponse.json() as any;
        picksData = { stocks: fileData.stocks || [] };
      } else {
        picksData = { stocks: [] };
      }
    }

    if (index < 0 || index >= picksData.stocks.length) {
      return c.json({ error: "유효하지 않은 인덱스입니다" }, 400);
    }

    // 종목 삭제
    picksData.stocks.splice(index, 1);

    // KV에 저장
    await c.env.PICKS_KV?.put("picks", JSON.stringify(picksData));

    return c.json({ success: true, stocks: picksData.stocks });
  } catch (error) {
    console.error("Admin Delete Pick Error:", error);
    return c.json({ error: "삭제 중 오류가 발생했습니다" }, 500);
  }
});

// 관리자 추천 종목 순서 변경
app.post("/api/admin/picks/reorder", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !verifyToken(token)) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    const { fromIndex, toIndex } = await c.req.json();

    // 기존 데이터 조회
    let picksData = await c.env.PICKS_KV?.get("picks", "json") as {
      stocks: Array<{ name: string; code: string; reason: string }>;
    } | null;

    // KV에 없으면 picks.json에서 로드
    if (!picksData) {
      const picksResponse = await c.env.ASSETS.fetch(new Request("http://localhost/picks.json"));
      if (picksResponse.ok) {
        const fileData = await picksResponse.json() as any;
        picksData = { stocks: fileData.stocks || [] };
      } else {
        picksData = { stocks: [] };
      }
    }

    if (fromIndex < 0 || fromIndex >= picksData.stocks.length ||
        toIndex < 0 || toIndex >= picksData.stocks.length) {
      return c.json({ error: "유효하지 않은 인덱스입니다" }, 400);
    }

    // 순서 변경
    const [item] = picksData.stocks.splice(fromIndex, 1);
    picksData.stocks.splice(toIndex, 0, item);

    // KV에 저장
    await c.env.PICKS_KV?.put("picks", JSON.stringify(picksData));

    return c.json({ success: true, stocks: picksData.stocks });
  } catch (error) {
    console.error("Admin Reorder Pick Error:", error);
    return c.json({ error: "순서 변경 중 오류가 발생했습니다" }, 500);
  }
});

// API: 추천 주식 (등락률 20% 이상 상위 5개)
app.get("/api/recommended", async (c) => {
  try {
    const apiKey = c.env.DATA_GO_KR_API_KEY;

    if (!apiKey) {
      return c.json({ error: "API 키가 설정되지 않았습니다" }, 500);
    }

    // 최근 영업일 날짜 계산 (어제부터 시작, 최대 10일 전까지 탐색)
    const today = new Date();
    const targetDate = new Date(today);
    targetDate.setDate(targetDate.getDate() - 1); // 어제

    // 주말 제외
    while (targetDate.getDay() === 0 || targetDate.getDay() === 6) {
      targetDate.setDate(targetDate.getDate() - 1);
    }

    // 데이터가 있을 때까지 이전 날짜로 재시도 (최대 10일)
    let items = null;

    for (let attempt = 0; attempt < 10; attempt++) {
      const basDt = targetDate.toISOString().slice(0, 10).replace(/-/g, "");

      const url = `${DATA_GO_KR_BASE_URL}?serviceKey=${apiKey}&resultType=json&basDt=${basDt}&beginFltRt=20&numOfRows=5`;

      const response = await fetch(url);

      if (!response.ok) {
        throw new Error("추천 주식 조회 실패");
      }

      const responseData = (await response.json()) as any;
      items = responseData.response?.body?.items?.item;

      if (items && (Array.isArray(items) ? items.length > 0 : true)) {
        break; // 데이터 찾음
      }

      // 데이터가 없으면 하루 전으로
      targetDate.setDate(targetDate.getDate() - 1);
      // 주말 건너뛰기
      while (targetDate.getDay() === 0 || targetDate.getDay() === 6) {
        targetDate.setDate(targetDate.getDate() - 1);
      }
    }

    if (!items || (Array.isArray(items) && items.length === 0)) {
      return c.json({ stocks: [], count: 0 });
    }

    // 배열로 변환
    const dataArray = Array.isArray(items) ? items : [items];

    // 기본 주식 데이터 생성
    const stocksData = dataArray.map((item: any) => ({
      name: item.itmsNm,
      code: item.srtnCd,
      growthRate: parseFloat(item.fltRt || 0).toFixed(2),
      currentPrice: parseFloat(item.clpr || 0),
      change: parseFloat(item.vs || 0),
      changeRate: parseFloat(item.fltRt || 0),
      reason: "시장 상황에 따른 급등"
    }));

    // Workers AI로 모든 종목을 한번에 분석 (API 호출 1회로 통합)
    if (stocksData.length > 0) {
      try {
        const stockList = stocksData
          .map((s: any, i: number) => `${i + 1}. ${s.name} (${s.growthRate}% 급등)`)
          .join("\n");

        const prompt = `다음 급등 종목들의 급등 이유를 각각 한 문장(20자 이내)으로 간단히 설명해주세요.
구체적인 사업 분야나 최근 이슈 중심으로 작성해주세요.

${stockList}

응답 형식 (번호와 이유만 작성):
1. [이유]
2. [이유]
...`;

        const aiResponse = await generateWithWorkersAI(c.env.AI, prompt);

        if (aiResponse) {
          // 응답 파싱 (1. 이유, 2. 이유 형식)
          const lines = aiResponse.split("\n").filter((line: string) => line.trim());
          lines.forEach((line: string) => {
            const match = line.match(/^(\d+)\.\s*(.+)/);
            if (match) {
              const index = parseInt(match[1]) - 1;
              const reason = match[2].trim().slice(0, 50);
              if (index >= 0 && index < stocksData.length) {
                stocksData[index].reason = reason;
              }
            }
          });
        }
      } catch (error) {
        console.error("AI 분석 실패:", error);
      }
    }

    return c.json({
      stocks: stocksData,
      count: stocksData.length
    });
  } catch (error) {
    console.error("Recommended Stock Error:", error);
    return c.json({ error: "추천 주식 조회 중 오류가 발생했습니다" }, 500);
  }
});

// 정적 파일 서빙 (맨 마지막에 위치)
app.get("/*", async (c) => {
  const asset = await c.env.ASSETS.fetch(c.req.raw);
  return asset;
});

export default {
  fetch: app.fetch.bind(app)
};
