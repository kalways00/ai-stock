import { Hono } from "hono";

type Env = {
  DATA_GO_KR_API_KEY: string;
  GEMINI_API_KEY: string;
  GEMINI_API_KEY2: string;
  NAVER_CLIENT_ID: string;
  NAVER_CLIENT_SECRET: string;
  ASSETS: Fetcher;
  AI: Ai;
};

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
    const normalizedQuery = query?.trim();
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
    const { code, period = "D" } = await c.req.json();

    if (!code) {
      return c.json({ error: "종목명이 필요합니다" }, 400);
    }

    const apiKey = c.env.DATA_GO_KR_API_KEY;

    if (!apiKey) {
      return c.json({ error: "API 키가 설정되지 않았습니다" }, 500);
    }

    // 기간 설정 (최근 10개월 데이터)
    const endDate = new Date();
    const startDate = new Date();

    // 기간에 따라 시작 날짜 조정
    if (period === "W") {
      startDate.setMonth(startDate.getMonth() - 10); // 10개월
    } else if (period === "M") {
      startDate.setMonth(startDate.getMonth() - 10); // 10개월
    } else {
      startDate.setMonth(startDate.getMonth() - 10); // 10개월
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
      c: parseFloat(item.clpr || 0) // 종가 (Close)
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

    // Workers AI 사용 (Gemini 지역 제한 우회)
    const analysis = await generateWithWorkersAI(c.env.AI, prompt);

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
