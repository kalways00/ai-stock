// ========== 주식 관련 API ==========

import { Hono } from "hono";
import type { Env, PicksData } from "../types";
import {
  DATA_GO_KR_BASE_URL,
  generateWithGemini,
  generateWithWorkersAI,
  searchNaverNews,
  getRecentBusinessDate,
  skipWeekends,
  formatDateToYYYYMMDD,
} from "../helpers";

const stock = new Hono<{ Bindings: Env }>();

// 종목 검색
stock.post("/search", async (c) => {
  try {
    const { query } = await c.req.json();
    const normalizedQuery = query?.trim().toUpperCase();
    console.log("Received query:", normalizedQuery, "Type:", typeof normalizedQuery);

    if (!normalizedQuery) {
      return c.json({ error: "검색어를 입력해주세요" }, 400);
    }

    const apiKey = c.env.DATA_GO_KR_API_KEY;
    if (!apiKey) {
      return c.json({ error: "API 키가 설정되지 않았습니다" }, 500);
    }

    const targetDate = getRecentBusinessDate();
    let items = null;

    for (let attempt = 0; attempt < 10; attempt++) {
      const basDt = formatDateToYYYYMMDD(targetDate);
      const url = `${DATA_GO_KR_BASE_URL}?serviceKey=${apiKey}&resultType=json&basDt=${basDt}&itmsNm=${encodeURIComponent(
        normalizedQuery
      )}`;

      const quoteResponse = await fetch(url);
      if (!quoteResponse.ok) {
        throw new Error("시세 조회 실패");
      }

      const responseData = (await quoteResponse.json()) as any;
      console.log(`공공데이터 API Response (${basDt}):`, JSON.stringify(responseData, null, 2));

      items = responseData.response?.body?.items?.item;
      if (items && (Array.isArray(items) ? items.length > 0 : true)) {
        break;
      }

      targetDate.setDate(targetDate.getDate() - 1);
      skipWeekends(targetDate);
    }

    if (!items || (Array.isArray(items) && items.length === 0)) {
      return c.json({ error: "시세 데이터를 찾을 수 없습니다" }, 404);
    }

    const item = Array.isArray(items) ? items[0] : items;

    return c.json({
      code: item.srtnCd || normalizedQuery,
      name: item.itmsNm || normalizedQuery,
      price: parseFloat(item.clpr || 0),
      change: parseFloat(item.vs || 0),
      changeRate: parseFloat(item.fltRt || 0),
      open: parseFloat(item.mkp || 0),
      high: parseFloat(item.hipr || 0),
      low: parseFloat(item.lopr || 0),
      volume: parseInt(item.trqu || 0),
    });
  } catch (error) {
    console.error("Search Error:", error);
    return c.json({ error: "검색 중 오류가 발생했습니다" }, 500);
  }
});

// 차트 데이터
stock.post("/chart", async (c) => {
  try {
    const { code, period = "D", beginDate, endDate: requestedEndDate } = await c.req.json();

    if (!code) {
      return c.json({ error: "종목명이 필요합니다" }, 400);
    }

    const apiKey = c.env.DATA_GO_KR_API_KEY;
    if (!apiKey) {
      return c.json({ error: "API 키가 설정되지 않았습니다" }, 500);
    }

    let endDate = new Date();
    let startDate = new Date();

    if (beginDate && requestedEndDate) {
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
      startDate.setMonth(startDate.getMonth() - 10);
    }

    const beginBasDt = formatDateToYYYYMMDD(startDate);
    const endBasDt = formatDateToYYYYMMDD(endDate);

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

    const dataArray = Array.isArray(items) ? items : [items];
    const sortedData = dataArray.sort((a: any, b: any) => a.basDt.localeCompare(b.basDt));

    const ohlcData = sortedData.map((item: any) => ({
      x: item.basDt,
      o: parseFloat(item.mkp || 0),
      h: parseFloat(item.hipr || 0),
      l: parseFloat(item.lopr || 0),
      c: parseFloat(item.clpr || 0),
      v: parseInt(item.trqu || 0),
    }));

    return c.json({ ohlc: ohlcData });
  } catch (error) {
    console.error("Chart Error:", error);
    return c.json({ error: "차트 조회 중 오류가 발생했습니다" }, 500);
  }
});

// AI 분석
stock.post("/analyze", async (c) => {
  try {
    const { code, name, price, change, changeRate } = await c.req.json();

    if (!code || !name) {
      return c.json({ error: "종목 정보가 필요합니다" }, 400);
    }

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

    const prompt = `당신은 주식 투자 전문가입니다. 다음 한국 기업에 대해 분석해주세요:

기업명: ${name}
종목코드: ${code}
현재가: ${price?.toLocaleString()}원
전일대비: ${change > 0 ? "+" : ""}${change?.toLocaleString()}원 (${changeRate > 0 ? "+" : ""}${changeRate}%)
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

    let analysis = await generateWithGemini(
      c.env.GEMINI_API_KEY,
      prompt,
      c.env.GEMINI_API_KEY2
    );

    if (!analysis) {
      analysis = await generateWithWorkersAI(c.env.AI, prompt);
    }

    if (!analysis) {
      return c.json({ error: "AI 분석 결과를 가져올 수 없습니다" }, 500);
    }

    return c.json({ analysis });
  } catch (error) {
    console.error("AI Analysis Error:", error);
    return c.json({ error: "AI 분석 중 오류가 발생했습니다" }, 500);
  }
});

// 관심 종목
stock.get("/picks", async (c) => {
  try {
    const apiKey = c.env.DATA_GO_KR_API_KEY;
    if (!apiKey) {
      return c.json({ error: "API 키가 설정되지 않았습니다" }, 500);
    }

    let picksData: PicksData | null = null;

    const kvData = (await c.env.PICKS_KV?.get("picks", "json")) as PicksData | null;

    if (kvData && kvData.stocks && kvData.stocks.length > 0) {
      picksData = {
        title: "오늘의 추천 종목",
        description: "오늘의 투자 추천 종목입니다.",
        stocks: kvData.stocks,
        updatedAt: new Date().toISOString().slice(0, 10),
      };
    } else {
      const picksResponse = await c.env.ASSETS.fetch(
        new Request("http://localhost/picks.json")
      );
      if (!picksResponse.ok) {
        return c.json({ error: "추천 종목 설정 파일을 찾을 수 없습니다" }, 404);
      }
      picksData = (await picksResponse.json()) as PicksData;
    }

    const targetDate = getRecentBusinessDate();

    const stocksWithPrice = await Promise.all(
      picksData.stocks.map(async (stock) => {
        let items = null;
        const searchDate = new Date(targetDate);

        for (let attempt = 0; attempt < 10; attempt++) {
          const basDt = formatDateToYYYYMMDD(searchDate);
          const url = `${DATA_GO_KR_BASE_URL}?serviceKey=${apiKey}&resultType=json&basDt=${basDt}&itmsNm=${encodeURIComponent(
            stock.name
          )}`;

          const response = await fetch(url);
          if (response.ok) {
            const responseData = (await response.json()) as any;
            items = responseData.response?.body?.items?.item;
            if (items && (Array.isArray(items) ? items.length > 0 : true)) {
              break;
            }
          }

          searchDate.setDate(searchDate.getDate() - 1);
          skipWeekends(searchDate);
        }

        const item = items ? (Array.isArray(items) ? items[0] : items) : null;

        return {
          name: stock.name,
          code: item?.srtnCd || stock.code,
          reason: stock.reason,
          addedAt: stock.addedAt || null,
          currentPrice: item ? parseFloat(item.clpr || 0) : 0,
          change: item ? parseFloat(item.vs || 0) : 0,
          changeRate: item ? parseFloat(item.fltRt || 0) : 0,
        };
      })
    );

    return c.json({
      title: picksData.title,
      description: picksData.description,
      stocks: stocksWithPrice,
      updatedAt: picksData.updatedAt,
    });
  } catch (error) {
    console.error("Picks Error:", error);
    return c.json({ error: "추천 종목 조회 중 오류가 발생했습니다" }, 500);
  }
});

// 급등 종목
stock.get("/recommended", async (c) => {
  try {
    const apiKey = c.env.DATA_GO_KR_API_KEY;
    if (!apiKey) {
      return c.json({ error: "API 키가 설정되지 않았습니다" }, 500);
    }

    const targetDate = getRecentBusinessDate();
    let items = null;

    for (let attempt = 0; attempt < 10; attempt++) {
      const basDt = formatDateToYYYYMMDD(targetDate);
      const url = `${DATA_GO_KR_BASE_URL}?serviceKey=${apiKey}&resultType=json&basDt=${basDt}&beginFltRt=20&numOfRows=5`;

      const response = await fetch(url);
      if (!response.ok) {
        throw new Error("추천 주식 조회 실패");
      }

      const responseData = (await response.json()) as any;
      items = responseData.response?.body?.items?.item;

      if (items && (Array.isArray(items) ? items.length > 0 : true)) {
        break;
      }

      targetDate.setDate(targetDate.getDate() - 1);
      skipWeekends(targetDate);
    }

    if (!items || (Array.isArray(items) && items.length === 0)) {
      return c.json({ stocks: [], count: 0 });
    }

    const dataArray = Array.isArray(items) ? items : [items];

    const stocksData = dataArray.map((item: any) => ({
      name: item.itmsNm,
      code: item.srtnCd,
      growthRate: parseFloat(item.fltRt || 0).toFixed(2),
      currentPrice: parseFloat(item.clpr || 0),
      change: parseFloat(item.vs || 0),
      changeRate: parseFloat(item.fltRt || 0),
      reason: "시장 상황에 따른 급등",
    }));

    // AI로 급등 이유 분석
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

    return c.json({ stocks: stocksData, count: stocksData.length });
  } catch (error) {
    console.error("Recommended Stock Error:", error);
    return c.json({ error: "추천 주식 조회 중 오류가 발생했습니다" }, 500);
  }
});

// 방문자수
stock.get("/visitors", async (c) => {
  try {
    const shouldCount = c.req.query("count") !== "false";
    const current = parseInt((await c.env.PICKS_KV?.get("visitors_total")) || "0");
    const today = new Date().toISOString().slice(0, 10);
    const todayKey = `visitors_daily:${today}`;
    const todayCount = parseInt((await c.env.PICKS_KV?.get(todayKey)) || "0");

    if (shouldCount) {
      const updated = current + 1;
      const updatedToday = todayCount + 1;
      await c.env.PICKS_KV?.put("visitors_total", String(updated));
      await c.env.PICKS_KV?.put(todayKey, String(updatedToday), { expirationTtl: 86400 * 30 });
      return c.json({ total: updated, today: updatedToday });
    }

    return c.json({ total: current, today: todayCount });
  } catch (error) {
    console.error("Visitor Count Error:", error);
    return c.json({ error: "방문자수 조회 중 오류가 발생했습니다" }, 500);
  }
});

export default stock;
