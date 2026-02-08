// ========== 관리자 API ==========

import { Hono } from "hono";
import type { Env, PicksData } from "../types";
import { createAdminSession, verifyAdminToken } from "../helpers";

const admin = new Hono<{ Bindings: Env }>();

// 관리자 로그인
admin.post("/login", async (c) => {
  try {
    const { password } = await c.req.json();
    const adminPassword = c.env.ADMIN_PASSWORD || "admin1234";

    if (password !== adminPassword) {
      return c.json({ error: "비밀번호가 올바르지 않습니다" }, 401);
    }

    const token = await createAdminSession(c.env.PICKS_KV);

    return c.json({ token });
  } catch (error) {
    console.error("Login Error:", error);
    return c.json({ error: "로그인 중 오류가 발생했습니다" }, 500);
  }
});

// 추천 종목 조회
admin.get("/picks", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !(await verifyAdminToken(c.env.PICKS_KV, token))) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    const picksData = (await c.env.PICKS_KV?.get("picks", "json")) as PicksData | null;

    if (picksData) {
      return c.json({
        description: picksData.description || "오늘의 투자 추천 종목입니다.",
        stocks: picksData.stocks,
      });
    }

    const picksResponse = await c.env.ASSETS.fetch(
      new Request("http://localhost/picks.json")
    );
    if (picksResponse.ok) {
      const fileData = (await picksResponse.json()) as PicksData;
      return c.json({
        description: fileData.description || "오늘의 투자 추천 종목입니다.",
        stocks: fileData.stocks || [],
      });
    }

    return c.json({ description: "오늘의 투자 추천 종목입니다.", stocks: [] });
  } catch (error) {
    console.error("Admin Picks Error:", error);
    return c.json({ error: "조회 중 오류가 발생했습니다" }, 500);
  }
});

// 추천 메시지 수정
admin.put("/picks/description", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !(await verifyAdminToken(c.env.PICKS_KV, token))) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    const { description } = await c.req.json();

    if (!description || typeof description !== "string") {
      return c.json({ error: "메시지를 입력해주세요" }, 400);
    }

    let picksData = (await c.env.PICKS_KV?.get("picks", "json")) as PicksData | null;

    if (!picksData) {
      const picksResponse = await c.env.ASSETS.fetch(
        new Request("http://localhost/picks.json")
      );
      if (picksResponse.ok) {
        const fileData = (await picksResponse.json()) as PicksData;
        picksData = { stocks: fileData.stocks || [] };
      } else {
        picksData = { stocks: [] };
      }
    }

    picksData.description = description;
    await c.env.PICKS_KV?.put("picks", JSON.stringify(picksData));

    return c.json({ success: true, description });
  } catch (error) {
    console.error("Admin Update Description Error:", error);
    return c.json({ error: "메시지 수정 중 오류가 발생했습니다" }, 500);
  }
});

// 추천 종목 추가
admin.post("/picks", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !(await verifyAdminToken(c.env.PICKS_KV, token))) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    const { name, code, reason } = await c.req.json();

    if (!name || !code || !reason) {
      return c.json({ error: "종목명, 코드, 이유가 필요합니다" }, 400);
    }

    let picksData = (await c.env.PICKS_KV?.get("picks", "json")) as PicksData | null;

    if (!picksData) {
      const picksResponse = await c.env.ASSETS.fetch(
        new Request("http://localhost/picks.json")
      );
      if (picksResponse.ok) {
        const fileData = (await picksResponse.json()) as PicksData;
        picksData = { stocks: fileData.stocks || [] };
      } else {
        picksData = { stocks: [] };
      }
    }

    if (picksData.stocks.some((s) => s.code === code)) {
      return c.json({ error: "이미 추가된 종목입니다" }, 400);
    }

    picksData.stocks.unshift({ name, code, reason, addedAt: new Date().toISOString() });
    await c.env.PICKS_KV?.put("picks", JSON.stringify(picksData));

    return c.json({ success: true, stocks: picksData.stocks });
  } catch (error) {
    console.error("Admin Add Pick Error:", error);
    return c.json({ error: "추가 중 오류가 발생했습니다" }, 500);
  }
});

// 추천 종목 수정
admin.put("/picks/:index", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !(await verifyAdminToken(c.env.PICKS_KV, token))) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    const index = parseInt(c.req.param("index"));
    const { reason } = await c.req.json();

    if (!reason || typeof reason !== "string") {
      return c.json({ error: "추천 이유를 입력해주세요" }, 400);
    }

    let picksData = (await c.env.PICKS_KV?.get("picks", "json")) as PicksData | null;

    if (!picksData) {
      const picksResponse = await c.env.ASSETS.fetch(
        new Request("http://localhost/picks.json")
      );
      if (picksResponse.ok) {
        const fileData = (await picksResponse.json()) as PicksData;
        picksData = { stocks: fileData.stocks || [] };
      } else {
        picksData = { stocks: [] };
      }
    }

    if (index < 0 || index >= picksData.stocks.length) {
      return c.json({ error: "유효하지 않은 인덱스입니다" }, 400);
    }

    picksData.stocks[index].reason = reason;
    await c.env.PICKS_KV?.put("picks", JSON.stringify(picksData));

    return c.json({ success: true, stocks: picksData.stocks });
  } catch (error) {
    console.error("Admin Update Pick Error:", error);
    return c.json({ error: "수정 중 오류가 발생했습니다" }, 500);
  }
});

// 추천 종목 삭제
admin.delete("/picks/:index", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !(await verifyAdminToken(c.env.PICKS_KV, token))) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    const index = parseInt(c.req.param("index"));

    let picksData = (await c.env.PICKS_KV?.get("picks", "json")) as PicksData | null;

    if (!picksData) {
      const picksResponse = await c.env.ASSETS.fetch(
        new Request("http://localhost/picks.json")
      );
      if (picksResponse.ok) {
        const fileData = (await picksResponse.json()) as PicksData;
        picksData = { stocks: fileData.stocks || [] };
      } else {
        picksData = { stocks: [] };
      }
    }

    if (index < 0 || index >= picksData.stocks.length) {
      return c.json({ error: "유효하지 않은 인덱스입니다" }, 400);
    }

    picksData.stocks.splice(index, 1);
    await c.env.PICKS_KV?.put("picks", JSON.stringify(picksData));

    return c.json({ success: true, stocks: picksData.stocks });
  } catch (error) {
    console.error("Admin Delete Pick Error:", error);
    return c.json({ error: "삭제 중 오류가 발생했습니다" }, 500);
  }
});

// 추천 종목 순서 변경
admin.post("/picks/reorder", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !(await verifyAdminToken(c.env.PICKS_KV, token))) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    const { fromIndex, toIndex } = await c.req.json();

    let picksData = (await c.env.PICKS_KV?.get("picks", "json")) as PicksData | null;

    if (!picksData) {
      const picksResponse = await c.env.ASSETS.fetch(
        new Request("http://localhost/picks.json")
      );
      if (picksResponse.ok) {
        const fileData = (await picksResponse.json()) as PicksData;
        picksData = { stocks: fileData.stocks || [] };
      } else {
        picksData = { stocks: [] };
      }
    }

    if (
      fromIndex < 0 ||
      fromIndex >= picksData.stocks.length ||
      toIndex < 0 ||
      toIndex >= picksData.stocks.length
    ) {
      return c.json({ error: "유효하지 않은 인덱스입니다" }, 400);
    }

    const [item] = picksData.stocks.splice(fromIndex, 1);
    picksData.stocks.splice(toIndex, 0, item);

    await c.env.PICKS_KV?.put("picks", JSON.stringify(picksData));

    return c.json({ success: true, stocks: picksData.stocks });
  } catch (error) {
    console.error("Admin Reorder Pick Error:", error);
    return c.json({ error: "순서 변경 중 오류가 발생했습니다" }, 500);
  }
});

// 방문자 통계 조회
admin.get("/visitors", async (c) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "");

  if (!token || !(await verifyAdminToken(c.env.PICKS_KV, token))) {
    return c.json({ error: "인증이 필요합니다" }, 401);
  }

  try {
    const total = parseInt((await c.env.PICKS_KV?.get("visitors_total")) || "0");
    const today = new Date().toISOString().slice(0, 10);
    const todayCount = parseInt((await c.env.PICKS_KV?.get(`visitors_daily:${today}`)) || "0");

    // 최근 7일 데이터
    const dailyStats = [];
    for (let i = 0; i < 7; i++) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const dateStr = date.toISOString().slice(0, 10);
      const count = parseInt((await c.env.PICKS_KV?.get(`visitors_daily:${dateStr}`)) || "0");
      dailyStats.push({ date: dateStr, count });
    }

    return c.json({ total, today: todayCount, dailyStats });
  } catch (error) {
    console.error("Admin Visitors Error:", error);
    return c.json({ error: "방문자 통계 조회 중 오류가 발생했습니다" }, 500);
  }
});

export default admin;
